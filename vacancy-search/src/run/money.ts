// Sums of money for people.

/** Cents, rounded up: a maximum must not look lower than it is. */
export function usd(amount: number): string {
  return (Math.ceil(amount * 100 - 1e-6) / 100).toFixed(2);
}
