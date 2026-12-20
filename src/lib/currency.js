// Shared by the product editor (browser). Converts a euro amount to whole pounds.
export function eurToWholePounds(amountEur, rate) {
  if (amountEur === '' || amountEur === null || amountEur === undefined) return null;
  const amount = Number(amountEur);
  if (!Number.isFinite(amount) || amount < 0 || !Number.isFinite(rate) || rate <= 0) return null;
  return Math.round(amount * rate);
}
