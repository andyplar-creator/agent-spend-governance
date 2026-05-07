import type { LedgerQueries } from "../ledger/queries.js";

export class BudgetTracker {
  constructor(private queries: LedgerQueries) {}

  getSpent(window: "day" | "week" | "month"): number {
    const mapped = window === "day" ? "24h" : window === "week" ? "7d" : "30d";
    return this.queries.spentInWindow(mapped);
  }

  getSpentForEndpoint(pattern: string, window: "day"): number {
    return this.queries.spentInWindow("24h", pattern);
  }

  wouldExceed(amount: number, window: "day" | "week" | "month", limit: number): boolean {
    return this.getSpent(window) + amount > limit;
  }

  utilization(window: "day" | "week" | "month", limit: number): number {
    if (limit <= 0) return 0;
    return this.getSpent(window) / limit;
  }
}
