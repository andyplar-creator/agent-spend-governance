import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { BudgetTracker } from "../src/policy/budget-tracker.js";
import { LedgerStore } from "../src/ledger/store.js";
import { LedgerQueries } from "../src/ledger/queries.js";
import { LedgerLogger } from "../src/ledger/logger.js";
import type { PaymentRequest } from "../src/adapter/interface.js";
import { unlinkSync, existsSync } from "node:fs";

const TEST_DB = "./data/test-budget.db";

function makeRequest(overrides: Partial<PaymentRequest> = {}): PaymentRequest {
  return {
    agentId: "agent_budget",
    endpoint: "localhost:3402/api/data",
    amount: 0.01,
    recipient: "0x1234abcd",
    network: "mock",
    purpose: "test",
    taskId: "task_001",
    rawPaymentSpec: {},
    ...overrides,
  };
}

describe("BudgetTracker", () => {
  let store: LedgerStore;
  let queries: LedgerQueries;
  let tracker: BudgetTracker;
  let ledgerLogger: LedgerLogger;

  beforeEach(() => {
    if (existsSync(TEST_DB)) unlinkSync(TEST_DB);
    store = new LedgerStore(TEST_DB);
    queries = new LedgerQueries(TEST_DB);
    tracker = new BudgetTracker(queries);
    ledgerLogger = new LedgerLogger(store);
  });

  afterEach(() => {
    store.close();
    queries.close();
    if (existsSync(TEST_DB)) unlinkSync(TEST_DB);
  });

  it("returns 0 when no transactions exist", () => {
    expect(tracker.getSpent("day")).toBe(0);
    expect(tracker.getSpent("week")).toBe(0);
    expect(tracker.getSpent("month")).toBe(0);
  });

  it("correctly sums spending in day window", () => {
    ledgerLogger.logTransaction(makeRequest({ amount: 0.05 }), {
      success: true,
      txHash: "0xA",
      rail: "mock",
    });
    ledgerLogger.logTransaction(makeRequest({ amount: 0.03 }), {
      success: true,
      txHash: "0xB",
      rail: "mock",
    });

    const spent = tracker.getSpent("day");
    expect(spent).toBeCloseTo(0.08, 5);
  });

  it("correctly sums per-endpoint spending", () => {
    ledgerLogger.logTransaction(
      makeRequest({ amount: 0.05, endpoint: "localhost:3402/api/data" }),
      { success: true, txHash: "0xC", rail: "mock" }
    );
    ledgerLogger.logTransaction(
      makeRequest({ amount: 0.02, endpoint: "api.other.com/data" }),
      { success: true, txHash: "0xD", rail: "mock" }
    );

    const endpointSpent = tracker.getSpentForEndpoint(
      "localhost:3402/*",
      "day"
    );
    expect(endpointSpent).toBeCloseTo(0.05, 5);
  });

  it("wouldExceed detects limit breach", () => {
    ledgerLogger.logTransaction(makeRequest({ amount: 9.5 }), {
      success: true,
      txHash: "0xE",
      rail: "mock",
    });

    expect(tracker.wouldExceed(0.6, "day", 10.0)).toBe(true);
    expect(tracker.wouldExceed(0.4, "day", 10.0)).toBe(false);
  });

  it("utilization returns correct ratio", () => {
    ledgerLogger.logTransaction(makeRequest({ amount: 5.0 }), {
      success: true,
      txHash: "0xF",
      rail: "mock",
    });

    expect(tracker.utilization("day", 10.0)).toBeCloseTo(0.5, 5);
  });

  it("utilization returns 0 for zero limit", () => {
    expect(tracker.utilization("day", 0)).toBe(0);
  });
});
