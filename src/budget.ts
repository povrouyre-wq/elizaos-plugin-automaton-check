/**
 * In-process daily spend budget (UTC day). Counts every payment the plugin
 * signs and sends, whether or not the server ends up settling it, so it can
 * only over-count, never under-count.
 */
export class DailyBudget {
  private day = "";
  private spent = 0n;
  constructor(private readonly now: () => Date = () => new Date()) {}

  private roll(): void {
    const d = this.now().toISOString().slice(0, 10);
    if (d !== this.day) {
      this.day = d;
      this.spent = 0n;
    }
  }

  spentToday(): bigint {
    this.roll();
    return this.spent;
  }

  /** Give back a reservation for a payment the service explicitly rejected (never settled). */
  release(amount: bigint): void {
    this.roll();
    this.spent = this.spent > amount ? this.spent - amount : 0n;
  }

  /** Reserve `amount` if it fits under `limit`; returns false (and reserves nothing) otherwise. */
  tryReserve(amount: bigint, limit: bigint): boolean {
    this.roll();
    if (this.spent + amount > limit) return false;
    this.spent += amount;
    return true;
  }
}
