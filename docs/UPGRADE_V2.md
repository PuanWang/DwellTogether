# Stage 1 archive and v2 upgrade

The owner authorized a stage archive, implementation of all expanded features and removal of the original test data. The administrator account `puanwang2025@gmail.com` retains its name, ID, password hash and administrator role. Its household and old sessions are not carried over. No ordinary test accounts, households, chores or ledger records are copied into v2.

## Protected archive

Git stage tag: `stage1-before-collaboration-v2`, source commit `b2ae69d`.

Root-only directory: `/var/backups/dwelltogether-stage1/` (mode 0700, files 0600):

- `source.tar.gz`: tracked source at the stage tag.
- `repository.bundle`: complete local Git repository history.
- `database.dump`: PostgreSQL custom-format stage 1 database.
- `database-at-cutover.dump`: final stage 1 snapshot immediately before switching databases.
- `frontend-dist.tar.gz`: exact stage 1 frontend for a fast rollback; an unpacked copy is also retained.
- `environment.env`: production configuration/secrets.
- `nginx.conf`, `dwelltogether.service`: hosting configuration.
- `test-environment.env`: original isolated test configuration.
- `SHA256SUMS`: archive integrity checks.

Keep this directory private: the environment and dump contain credentials/personal test data. It is outside the web root and Git repository. The normal 14-day backup retention job does not clean this stage directory. The retained `dwelltogether_stage1_data` database supplies a fast rollback copy after cutover. The archive dump is an independent recovery source.

## Preparation and cutover

V2 is a replacement schema, not an in-place migration. Backend startup refuses a database with the legacy static-invite column. Develop and test against `dwelltogether_v2_test`, building to `/tmp/dwell-v2-dist` so the stage 1 site keeps its compatible frontend until cutover.

1. Create an empty `dwelltogether_v2` database owned by `dwell`.
2. Run `node --env-file=/etc/dwelltogether.env deploy/prepare-v2.mjs puanwang2025@gmail.com`. This installs the schema and copies only the explicitly authorized active administrator. It refuses a nonempty target and never changes the live source database. No plaintext password or hash is printed.
3. Complete the test suite and production build. Stop `dwelltogether.service` before replacing the live frontend or renaming databases.
4. With connections closed, rename `dwelltogether` to `dwelltogether_stage1_data`, then `dwelltogether_v2` to `dwelltogether`. Retain the original database ownership.
5. Copy the verified frontend build to `/srv/DwellTogether/dist`, restart `dwelltogether.service`, and verify HTTPS health, the admin route's auth restriction, schema version and the single retained administrator.
6. Run a fresh normal backup and verify its table of contents. Production configuration and the normal backup script continue targeting `dwelltogether`.

All source commits stay local until the owner separately authorizes a remote push. No sample records are seeded into production.

## Rollback

Rollback requires restoring matching stage 1 **code and database** together. Do not run v2 against the stage 1 schema or stage 1 against the v2 schema.

1. Stop `dwelltogether.service`. Preserve the current v2 database under a new timestamped name and take a current dump if v2 has received real data. Do not discard post-upgrade activity.
2. Rename `dwelltogether_stage1_data` back to `dwelltogether` after freeing that name. Alternatively restore `database.dump` into a new empty database owned by `dwell`, verify it, then name it `dwelltogether`.
3. Restore the stage 1 source from the Git tag or archive into a separate directory, install its locked dependencies and build its frontend. Copy the matching source/build into the service working directory after preserving v2 source; do not blindly reset an uncommitted worktree.
4. Confirm the service/environment/nginx configuration against the archived copies. Existing secrets need not change because the database name is restored.
5. Start the service and verify HTTPS health, login, household, chores and ledger. Stage 1 static invitation codes and immediate ledger semantics return with its old dataset; v2 features will be unavailable.

Archive integrity: run `sha256sum -c SHA256SUMS` inside the protected directory. Inspect a dump without loading it using `pg_restore --list database.dump`. Never print the environment files or password hashes into logs.

## Completed deployment

Cutover completed October 28, 2026. Production `dwelltogether` now uses v2. `dwelltogether_stage1_data` retains the former database. The single authorized administrator retains the original password, while former test sessions and business records are absent from the live database. HTTPS and bilingual browser smoke checks passed; the new production backup was verified.
