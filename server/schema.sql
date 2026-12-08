CREATE TABLE IF NOT EXISTS households(id SERIAL PRIMARY KEY,name TEXT NOT NULL,archived_at TIMESTAMPTZ,timezone TEXT NOT NULL DEFAULT 'America/Chicago');
CREATE TABLE IF NOT EXISTS users(id SERIAL PRIMARY KEY,name TEXT NOT NULL,email TEXT UNIQUE NOT NULL,password_hash TEXT NOT NULL,household_id INTEGER REFERENCES households(id),created_at TIMESTAMPTZ NOT NULL DEFAULT now(),is_admin BOOLEAN NOT NULL DEFAULT false,disabled BOOLEAN NOT NULL DEFAULT false,deleted_at TIMESTAMPTZ,session_version INTEGER NOT NULL DEFAULT 0,must_change_password BOOLEAN NOT NULL DEFAULT false,muted_until TIMESTAMPTZ);
CREATE TABLE IF NOT EXISTS memberships(id SERIAL PRIMARY KEY,user_id INTEGER NOT NULL REFERENCES users(id),household_id INTEGER NOT NULL REFERENCES households(id),joined_at TIMESTAMPTZ NOT NULL DEFAULT now(),left_at TIMESTAMPTZ);
CREATE UNIQUE INDEX IF NOT EXISTS one_active_membership ON memberships(user_id) WHERE left_at IS NULL;
CREATE TABLE IF NOT EXISTS invitations(id SERIAL PRIMARY KEY,household_id INTEGER NOT NULL REFERENCES households(id),created_by INTEGER NOT NULL REFERENCES users(id),code TEXT UNIQUE NOT NULL,created_at TIMESTAMPTZ NOT NULL DEFAULT now(),expires_at TIMESTAMPTZ NOT NULL,used_at TIMESTAMPTZ,used_by INTEGER REFERENCES users(id),revoked_at TIMESTAMPTZ);
CREATE TABLE IF NOT EXISTS chore_series(id SERIAL PRIMARY KEY,household_id INTEGER NOT NULL REFERENCES households(id),title TEXT NOT NULL,notes TEXT NOT NULL DEFAULT '',assignee_id INTEGER REFERENCES users(id),every_weeks INTEGER NOT NULL CHECK(every_weeks BETWEEN 1 AND 52),next_due DATE NOT NULL,active BOOLEAN NOT NULL DEFAULT true,created_by INTEGER NOT NULL REFERENCES users(id));
CREATE TABLE IF NOT EXISTS chores(id SERIAL PRIMARY KEY,household_id INTEGER NOT NULL REFERENCES households(id),title TEXT NOT NULL,notes TEXT NOT NULL DEFAULT '',assignee_id INTEGER REFERENCES users(id),due_date DATE NOT NULL,completed_at TIMESTAMPTZ,completed_by INTEGER REFERENCES users(id),created_by INTEGER NOT NULL REFERENCES users(id),created_at TIMESTAMPTZ NOT NULL DEFAULT now(),deleted_at TIMESTAMPTZ,series_id INTEGER REFERENCES chore_series(id),occurrence_date DATE,UNIQUE(series_id,occurrence_date));
CREATE TABLE IF NOT EXISTS expenses(id SERIAL PRIMARY KEY,household_id INTEGER NOT NULL REFERENCES households(id),title TEXT NOT NULL,amount INTEGER NOT NULL CHECK(amount>0),payer_id INTEGER NOT NULL REFERENCES users(id),split_mode TEXT NOT NULL,created_by INTEGER NOT NULL REFERENCES users(id),created_at TIMESTAMPTZ NOT NULL DEFAULT now(),voided_at TIMESTAMPTZ,void_reason TEXT);
CREATE TABLE IF NOT EXISTS expense_shares(expense_id INTEGER REFERENCES expenses(id),user_id INTEGER REFERENCES users(id),amount INTEGER NOT NULL CHECK(amount>=0),status TEXT NOT NULL CHECK(status IN ('pending','accepted','rejected','withdrawn')),decided_at TIMESTAMPTZ,reason TEXT NOT NULL DEFAULT '',PRIMARY KEY(expense_id,user_id));
CREATE TABLE IF NOT EXISTS repayments(id SERIAL PRIMARY KEY,household_id INTEGER NOT NULL REFERENCES households(id),from_id INTEGER NOT NULL REFERENCES users(id),to_id INTEGER NOT NULL REFERENCES users(id),amount INTEGER NOT NULL CHECK(amount>0),created_by INTEGER NOT NULL REFERENCES users(id),created_at TIMESTAMPTZ NOT NULL DEFAULT now(),status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','accepted','rejected','void')),decided_at TIMESTAMPTZ,reason TEXT NOT NULL DEFAULT '',CHECK(from_id<>to_id));
CREATE TABLE IF NOT EXISTS ledger_events(id SERIAL PRIMARY KEY,household_id INTEGER NOT NULL REFERENCES households(id),actor_id INTEGER NOT NULL REFERENCES users(id),kind TEXT NOT NULL,expense_id INTEGER REFERENCES expenses(id),repayment_id INTEGER REFERENCES repayments(id),data JSONB NOT NULL DEFAULT '{}',created_at TIMESTAMPTZ NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS notifications(id SERIAL PRIMARY KEY,user_id INTEGER NOT NULL REFERENCES users(id),household_id INTEGER REFERENCES households(id),kind TEXT NOT NULL,data JSONB NOT NULL DEFAULT '{}',created_at TIMESTAMPTZ NOT NULL DEFAULT now(),read_at TIMESTAMPTZ);
CREATE TABLE IF NOT EXISTS messages(id SERIAL PRIMARY KEY,household_id INTEGER NOT NULL REFERENCES households(id),author_id INTEGER NOT NULL REFERENCES users(id),chore_id INTEGER REFERENCES chores(id),body TEXT NOT NULL,anonymous BOOLEAN NOT NULL DEFAULT false,created_at TIMESTAMPTZ NOT NULL DEFAULT now(),hidden_at TIMESTAMPTZ,hidden_reason TEXT);
CREATE TABLE IF NOT EXISTS reports(id SERIAL PRIMARY KEY,message_id INTEGER NOT NULL REFERENCES messages(id),reporter_id INTEGER NOT NULL REFERENCES users(id),reason TEXT NOT NULL,snapshot TEXT NOT NULL,created_at TIMESTAMPTZ NOT NULL DEFAULT now(),status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open','resolved','dismissed')),resolution TEXT,handled_by INTEGER REFERENCES users(id),handled_at TIMESTAMPTZ,UNIQUE(message_id,reporter_id));
CREATE TABLE IF NOT EXISTS admin_audit(id SERIAL PRIMARY KEY,actor_id INTEGER REFERENCES users(id),action TEXT NOT NULL,target_type TEXT NOT NULL,target_id INTEGER NOT NULL,details JSONB NOT NULL DEFAULT '{}',created_at TIMESTAMPTZ NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS site_settings(id INTEGER PRIMARY KEY CHECK(id=1),registration_enabled BOOLEAN NOT NULL DEFAULT true,allowed_email_domains TEXT[] NOT NULL DEFAULT '{}');
INSERT INTO site_settings(id) VALUES(1) ON CONFLICT DO NOTHING;
CREATE INDEX IF NOT EXISTS chores_household ON chores(household_id);
CREATE INDEX IF NOT EXISTS expenses_household ON expenses(household_id);
CREATE INDEX IF NOT EXISTS repayments_household ON repayments(household_id);
CREATE INDEX IF NOT EXISTS messages_household ON messages(household_id,id);
CREATE INDEX IF NOT EXISTS notifications_user ON notifications(user_id,id);
CREATE INDEX IF NOT EXISTS membership_history ON memberships(household_id,user_id);

-- Optional client-generated idempotency keys preserve compatibility with older clients.
ALTER TABLE messages ADD COLUMN IF NOT EXISTS client_id UUID;
CREATE UNIQUE INDEX IF NOT EXISTS messages_client_id ON messages(author_id,client_id);
CREATE INDEX IF NOT EXISTS messages_conversation ON messages(household_id,chore_id,id);
CREATE OR REPLACE FUNCTION notify_chat_change() RETURNS trigger AS $$
BEGIN
  PERFORM pg_notify('dwell_chat', json_build_object(
    'household_id',NEW.household_id,'chore_id',NEW.chore_id,
    'kind',CASE WHEN TG_OP='INSERT' THEN 'insert' ELSE 'update' END
  )::text);
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE OR REPLACE TRIGGER messages_changed AFTER INSERT OR UPDATE ON messages
FOR EACH ROW EXECUTE FUNCTION notify_chat_change();

-- Preserve existing weekly schedules while allowing an interval in days.
ALTER TABLE chore_series ADD COLUMN IF NOT EXISTS every_days INTEGER CHECK(every_days BETWEEN 1 AND 365);
ALTER TABLE chore_series ALTER COLUMN every_weeks DROP NOT NULL;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='chore_series'::regclass AND conname='chore_series_repeat_unit') THEN
    ALTER TABLE chore_series ADD CONSTRAINT chore_series_repeat_unit
      CHECK ((every_weeks IS NOT NULL) <> (every_days IS NOT NULL));
  END IF;
END $$;

-- Existing schedules keep a fixed assignee. In rotation mode assignee_id is
-- the next turn; generated occurrences retain their individual assignees.
ALTER TABLE chore_series ADD COLUMN IF NOT EXISTS assignment_mode TEXT NOT NULL DEFAULT 'fixed'
  CHECK(assignment_mode IN ('fixed','rotation'));

-- Optimistic concurrency for completion and undo, independent of schedule edits.
ALTER TABLE chores ADD COLUMN IF NOT EXISTS completion_version INTEGER NOT NULL DEFAULT 0;
UPDATE chore_series s SET active=false,assignee_id=NULL
WHERE s.assignment_mode='fixed' AND s.active AND NOT EXISTS (
  SELECT 1 FROM users u WHERE u.id=s.assignee_id AND u.household_id=s.household_id
    AND NOT u.disabled AND u.deleted_at IS NULL
);
CREATE INDEX IF NOT EXISTS active_schedules ON chore_series(household_id,next_due) WHERE active;

-- A key identifies one deliberate submission. Retries cannot produce another
-- financial record or another set of events and notifications.
CREATE TABLE IF NOT EXISTS financial_requests(
  user_id INTEGER NOT NULL REFERENCES users(id),
  client_id UUID NOT NULL,
  fingerprint TEXT NOT NULL,
  expense_id INTEGER REFERENCES expenses(id),
  repayment_id INTEGER REFERENCES repayments(id),
  PRIMARY KEY(user_id,client_id),
  CHECK ((expense_id IS NOT NULL) <> (repayment_id IS NOT NULL))
);
