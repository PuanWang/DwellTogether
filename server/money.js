export function cents(value) {
  if (typeof value !== "string" && typeof value !== "number")
    throw new Error("Invalid amount.");
  const s = String(value);
  if (!/^\d{1,7}(\.\d{1,2})?$/.test(s))
    throw new Error("Enter a valid amount with up to two decimal places.");
  const [whole, decimal = ""] = s.split(".");
  return Number(whole) * 100 + Number(decimal.padEnd(2, "0"));
}
export function splitEqual(total, ids) {
  return ids.map((id, i) => ({
    user_id: id,
    amount: Math.floor(total / ids.length) + (i < total % ids.length ? 1 : 0),
  }));
}
export function transfers(balances) {
  const debtors = balances
    .filter((b) => b.balance < 0)
    .map((b) => ({ ...b, amount: -b.balance }));
  const creditors = balances
    .filter((b) => b.balance > 0)
    .map((b) => ({ ...b, amount: b.balance }));
  const result = [];
  let i = 0,
    j = 0;
  while (i < debtors.length && j < creditors.length) {
    const amount = Math.min(debtors[i].amount, creditors[j].amount);
    result.push({ from_id: debtors[i].id, to_id: creditors[j].id, amount });
    debtors[i].amount -= amount;
    creditors[j].amount -= amount;
    if (!debtors[i].amount) i++;
    if (!creditors[j].amount) j++;
  }
  return result;
}
