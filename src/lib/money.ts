/** Money math and Naira formatting for FixBook. All amounts are whole Naira. */

/** balance = Math.max(0, price_ngn - deposit_ngn) */
export function calculateBalance(priceNgn: number, depositNgn: number): number {
  const price = Number.isFinite(priceNgn) ? priceNgn : 0;
  const deposit = Number.isFinite(depositNgn) ? depositNgn : 0;
  return Math.max(0, price - deposit);
}

/** Format an amount as Naira with thousands separators, e.g. ₦45,000. */
export function formatNaira(amount: number): string {
  const safe = Number.isFinite(amount) ? Math.round(amount) : 0;
  const sign = safe < 0 ? '-' : '';
  return `${sign}₦${Math.abs(safe).toLocaleString('en-NG')}`;
}

/** Parse a form text/number value into a non-negative whole Naira amount. */
export function parseNairaInput(value: string): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : 0;
}
