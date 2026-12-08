import React from "react";
import {
  ArrowRight,
  ArrowUpRight,
  Plus,
  CheckCheck,
  Receipt,
  ListChecks,
  Wallet,
  Sun,
} from "lucide-react";
import { t, locale } from "./i18n.jsx";
import { cash } from "./Community.jsx";

export default function Dashboard({
  data,
  user,
  ChoreRow,
  ExpenseRow,
  navigate,
  onAdd,
}) {
  const mine = data.chores.filter(
    (c) => c.assignee_id === user.id && !c.completed_at,
  );
  const pendingExpenses = data.expenses.filter(
    (e) =>
      !e.voided_at &&
      e.shares.some((s) => s.user_id === user.id && s.status === "pending"),
  );
  const pendingPayments = data.repayments.filter(
    (p) => p.to_id === user.id && p.status === "pending",
  );
  const pending = pendingExpenses.length + pendingPayments.length;
  const outgoing = data.transfers.filter((p) => p.from_id === user.id);
  const incoming = data.transfers.filter((p) => p.to_id === user.id);
  const total = (items) => items.reduce((sum, item) => sum + item.amount, 0);
  const name = (id) =>
    data.members.find((m) => m.id === id)?.name || t("Former member");
  const expenses = data.expenses.filter((e) => !e.voided_at).slice(0, 3);
  const active = data.members.filter((m) => m.active);
  return (
    <div className="today-page">
      <div className="page-heading today-heading">
        <div>
          <div className="eyebrow">
            <Sun size={15} />
            {new Date().toLocaleDateString(locale(), {
              weekday: "long",
              timeZone: data.household.timezone,
              month: "long",
              day: "numeric",
            })}
          </div>
          <h1>
            {t("Hey,") +
              (locale() === "zh-CN" ? "" : " ") +
              user.name.split(" ")[0]}
            <span className="greeting-dot">.</span>
          </h1>
          <p>{t("A clear day starts here.")}</p>
        </div>
        <div className="quick-actions">
          <button className="button secondary" onClick={() => onAdd("chore")}>
            <Plus size={18} />
            {t("Add a chore")}
          </button>
          <button className="button primary" onClick={() => onAdd("expense")}>
            <Plus size={18} />
            {t("Record expense")}
          </button>
        </div>
      </div>

      {pending > 0 && (
        <button
          className="attention-card"
          onClick={() => navigate("expenses", "review")}
        >
          <span className="attention-icon">
            <Receipt size={22} />
          </span>
          <span>
            <strong>{t("{0} waiting for your review", [pending])}</strong>
            <small>{t("Review shared expenses and confirm payments.")}</small>
          </span>
          <ArrowRight size={20} />
        </button>
      )}

      <div className="today-grid">
        <section className="panel today-chores">
          <div className="panel-heading">
            <div>
              <span className="section-kicker">{t("A LITTLE CARE")}</span>
              <h2>
                {t("On your list")} <span className="count">{mine.length}</span>
              </h2>
            </div>
            <button
              className="text-button"
              onClick={() => navigate("chores", "mine")}
            >
              {t("View all")}
              <ArrowRight size={16} />
            </button>
          </div>
          {mine.length ? (
            mine.slice(0, 4).map((c) => <ChoreRow key={c.id} chore={c} />)
          ) : (
            <div className="calm-empty">
              <span>
                <CheckCheck size={26} />
              </span>
              <div>
                <h3>{t("A little breathing room")}</h3>
                <p>{t("You have no open chores. Enjoy your space.")}</p>
              </div>
            </div>
          )}
          <button className="panel-add" onClick={() => onAdd("chore")}>
            <Plus size={17} />
            {t("Add a chore")}
          </button>
        </section>

        <section className="balance-card">
          <div className="panel-heading">
            <div>
              <span className="section-kicker">{t("SHARED, FAIRLY")}</span>
              <h2>{t("Your household balance")}</h2>
            </div>
            <Wallet size={22} />
          </div>
          <div className="balance-totals">
            <div>
              <span>{t("You owe")}</span>
              <strong>{cash(total(outgoing))}</strong>
            </div>
            <div>
              <span>{t("You are owed")}</span>
              <strong>{cash(total(incoming))}</strong>
            </div>
          </div>
          <div className="balance-people">
            {[...outgoing, ...incoming].slice(0, 3).map((p) => (
              <div key={`${p.from_id}:${p.to_id}`}>
                <span>
                  {p.from_id === user.id
                    ? t("To {0}", [name(p.to_id)])
                    : t("From {0}", [name(p.from_id)])}
                </span>
                <strong>{cash(p.amount)}</strong>
              </div>
            ))}
            {!outgoing.length && !incoming.length && (
              <p>
                <CheckCheck size={16} />
                {t("All settled up. Looking good!")}
              </p>
            )}
          </div>
          <button className="balance-link" onClick={() => navigate("expenses")}>
            {t("Open ledger")}
            <ArrowUpRight size={19} />
          </button>
        </section>

        <section className="panel today-expenses">
          <div className="panel-heading">
            <div>
              <span className="section-kicker">{t("THE EVERYDAY THINGS")}</span>
              <h2>{t("Recent expenses")}</h2>
            </div>
            <button
              className="text-button"
              onClick={() => navigate("expenses")}
            >
              {t("View all")}
              <ArrowRight size={16} />
            </button>
          </div>
          {expenses.length ? (
            expenses.map((e) => <ExpenseRow key={e.id} expense={e} />)
          ) : (
            <div className="calm-empty">
              <span>
                <Receipt size={24} />
              </span>
              <div>
                <h3>{t("Start with a shared purchase")}</h3>
                <p>
                  {t("Soap, snacks, or trash bags — keep it all in one place.")}
                </p>
              </div>
            </div>
          )}
        </section>

        <section className="together-card">
          <span className="section-kicker">{t("BETTER TOGETHER")}</span>
          <div className="roommate-stack" aria-hidden="true">
            {active.slice(0, 5).map((m, i) => (
              <span className={`avatar color-${i % 5}`} key={m.id}>
                {Array.from(m.name)[0]}
              </span>
            ))}
          </div>
          <h2>{t("Small things. Shared.")}</h2>
          <p>{t("{0} roommates, one place to call home.", [active.length])}</p>
          <button className="text-button" onClick={() => navigate("household")}>
            {t("Meet your household")}
            <ArrowRight size={16} />
          </button>
          <div className="together-progress">
            <ListChecks size={17} />
            <span>
              {t("{0} chores completed together", [
                data.chores.filter((c) => c.completed_at).length,
              ])}
            </span>
          </div>
        </section>
      </div>
    </div>
  );
}
