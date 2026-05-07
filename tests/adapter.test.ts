import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { PaymentManager } from "../src/adapter/manager.js";
import { MockRail } from "../src/adapter/rails/mock.js";
import { PolicyEngine } from "../src/policy/engine.js";
import { BudgetTracker } from "../src/policy/budget-tracker.js";
import { LedgerStore } from "../src/ledger/store.js";
import { LedgerLogger } from "../src/ledger/logger.js";
import { LedgerQueries } from "../src/ledger/queries.js";
import { AlertNotifier } from "../src/alerts/notifier.js";
import type { PolicyConfig } from "../src/policy/types.js";
import {
  NoCompatibleRailError,
  PolicyDeniedError,
} from "../src/errors.js";
import { unlinkSync, existsSync } from "node:fs";

const TEST_DB = "./data/test-adapter.db";

function makeConfig(): PolicyConfig {
  return {
    version: 1,
    global: {
      daily_limit_usdc: 10.0,
      weekly_limit_usdc: 50.0,
      monthly_limit_usdc: 150.0,
      max_single_tx_usdc: 2.0,
      approval_required_above_usdc: 1.5,
      kill_switch: false,
    },
    allowed_endpoints: [
      {
        pattern: "localhost:3402/*",
        max_per_request_usdc: 0.05,
        daily_limit_usdc: 5.0,
        category: "test",
      },
    ],
    blocked_endpoints: [{ pattern: "*.gambling.*" }],
    blocked_addresses: [
      {
        address: "0x0000000000000000000000000000000000000000",
        reason: "zero address",
      },
    ],
    alerts: {
      on_policy_fail: true,
      on_daily_limit_80pct: true,
      on_unknown_endpoint: true,
      channels: [{ type: "console" }],
    },
  };
}

function makeMock402(overrides: Record<string, any> = {}) {
  return {
    status: 402,
    data: {
      mock: true,
      amount: 0.01,
      recipient: "0x1234seller",
      endpoint: "localhost:3402/api/data",
      ...overrides,
    },
  };
}

describe("PaymentManager", () => {
  let store: LedgerStore;
  let queries: LedgerQueries;
  let manager: PaymentManager;

  beforeEach(() => {
    if (existsSync(TEST_DB)) unlinkSync(TEST_DB);
    store = new LedgerStore(TEST_DB);
    queries = new LedgerQueries(TEST_DB);
    const tracker = new BudgetTracker(queries);
    const engine = new PolicyEngine(makeConfig(), tracker);
    const ledgerLogger = new LedgerLogger(store);
    const alertNotifier = new AlertNotifier();

    manager = new PaymentManager(engine, makeConfig(), ledgerLogger, alertNotifier, tracker);
    manager.registerRail(new MockRail());
  });

  afterEach(() => {
    store.close();
    queries.close();
    if (existsSync(TEST_DB)) unlinkSync(TEST_DB);
  });

  it("Mock rail correctly handles mock 402 response", async () => {
    const result = await manager.handlePaymentRequired(
      makeMock402(),
      "test_purchase",
      "task_001"
    );

    expect(result.success).toBe(true);
    expect(result.rail).toBe("mock");
    expect(result.txHash).toMatch(/^0xMOCK_/);
  });

  it("Unknown response type → NoCompatibleRailError", async () => {
    const unknownResponse = { status: 200, data: { foo: "bar" } };

    await expect(
      manager.handlePaymentRequired(unknownResponse, "test", "task_001")
    ).rejects.toThrow(NoCompatibleRailError);
  });

  it("Policy deny → PolicyDeniedError + log in ledger", async () => {
    const response = makeMock402({ endpoint: "www.gambling.site" });

    await expect(
      manager.handlePaymentRequired(response, "test", "task_001")
    ).rejects.toThrow(PolicyDeniedError);

    // Verify it was logged
    const records = store.query({ limit: 10 });
    expect(records.length).toBeGreaterThan(0);
    expect(records[0]!.policyResult).toBe("denied");
  });

  it("Success → single ledger row updated with txHash", async () => {
    await manager.handlePaymentRequired(
      makeMock402(),
      "test_purchase",
      "task_001"
    );

    const records = store.query({ limit: 10 });
    // Should be exactly 1 row — policy check created it, finalizeTransaction updated it
    expect(records.length).toBe(1);
    expect(records[0]!.status).toBe("confirmed");
    expect(records[0]!.txHash).toMatch(/^0xMOCK_/);
    expect(records[0]!.rail).toBe("mock");
  });

  it("Full URL input is normalized before policy and ledger persistence", async () => {
    await manager.handlePaymentRequired(
      makeMock402({ endpoint: "http://localhost:3402/api/data?foo=bar" }),
      "test_purchase",
      "task_001"
    );

    const records = store.query({ limit: 10 });
    expect(records.length).toBe(1);
    expect(records[0]!.endpoint).toBe("localhost:3402/api/data");
  });
});
