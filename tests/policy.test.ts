import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { PolicyEngine, normalizeEndpoint } from "../src/policy/engine.js";
import { BudgetTracker } from "../src/policy/budget-tracker.js";
import { LedgerStore } from "../src/ledger/store.js";
import { LedgerQueries } from "../src/ledger/queries.js";
import { LedgerLogger } from "../src/ledger/logger.js";
import type { PolicyConfig } from "../src/policy/types.js";
import type { PaymentRequest } from "../src/adapter/interface.js";
import { unlinkSync, existsSync } from "node:fs";

const TEST_DB = "./data/test-policy.db";

function makeConfig(overrides: Partial<PolicyConfig> = {}): PolicyConfig {
  return {
    version: 1,
    global: {
      daily_limit_usdc: 10.0,
      weekly_limit_usdc: 50.0,
      monthly_limit_usdc: 150.0,
      max_single_tx_usdc: 2.0,
      approval_required_above_usdc: 1.5,
      kill_switch: false,
      ...overrides.global,
    },
    allowed_endpoints: overrides.allowed_endpoints ?? [
      {
        pattern: "localhost:3402/*",
        max_per_request_usdc: 0.05,
        daily_limit_usdc: 5.0,
        category: "test",
      },
      {
        pattern: "api.example.com/*",
        max_per_request_usdc: 1.0,
        daily_limit_usdc: 5.0,
        category: "api",
      },
    ],
    blocked_endpoints: overrides.blocked_endpoints ?? [
      { pattern: "*.gambling.*" },
      { pattern: "*.adult.*" },
    ],
    blocked_addresses: overrides.blocked_addresses ?? [
      {
        address: "0x0000000000000000000000000000000000000000",
        reason: "zero address",
      },
    ],
    alerts: overrides.alerts ?? {
      on_policy_fail: true,
      on_daily_limit_80pct: true,
      on_unknown_endpoint: true,
      channels: [{ type: "console" }],
    },
  };
}

function makeRequest(overrides: Partial<PaymentRequest> = {}): PaymentRequest {
  return {
    agentId: "agent_policy",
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

describe("PolicyEngine", () => {
  let store: LedgerStore;
  let queries: LedgerQueries;
  let tracker: BudgetTracker;

  beforeEach(() => {
    if (existsSync(TEST_DB)) unlinkSync(TEST_DB);
    store = new LedgerStore(TEST_DB);
    queries = new LedgerQueries(TEST_DB);
    tracker = new BudgetTracker(queries);
  });

  afterEach(() => {
    store.close();
    queries.close();
    if (existsSync(TEST_DB)) unlinkSync(TEST_DB);
  });

  it("1. Kill switch blocks everything", () => {
    const config = makeConfig({
      global: {
        daily_limit_usdc: 10,
        weekly_limit_usdc: 50,
        monthly_limit_usdc: 150,
        max_single_tx_usdc: 2,
        approval_required_above_usdc: 1.5,
        kill_switch: true,
      },
    });
    const engine = new PolicyEngine(config, tracker);
    const result = engine.check(makeRequest());

    expect(result.allowed).toBe(false);
    expect(result.reason).toBe("kill_switch_active");
    expect(result.checks).toContain("kill_switch");
  });

  it("2. Blocked endpoint → DENY", () => {
    const engine = new PolicyEngine(makeConfig(), tracker);
    const result = engine.check(
      makeRequest({ endpoint: "www.gambling.com" })
    );

    expect(result.allowed).toBe(false);
    expect(result.reason).toBe("endpoint_blocked");
  });

  it("3. Blocked address → DENY", () => {
    const engine = new PolicyEngine(makeConfig(), tracker);
    const result = engine.check(
      makeRequest({
        recipient: "0x0000000000000000000000000000000000000000",
      })
    );

    expect(result.allowed).toBe(false);
    expect(result.reason).toBe("address_blocked");
  });

  it("4. Amount > max_single_tx → DENY", () => {
    const engine = new PolicyEngine(makeConfig(), tracker);
    const result = engine.check(
      makeRequest({ amount: 3.0, endpoint: "api.example.com/data" })
    );

    expect(result.allowed).toBe(false);
    expect(result.reason).toBe("exceeds_max_single_tx");
  });

  it("5. Unknown endpoint → DENY", () => {
    const engine = new PolicyEngine(makeConfig(), tracker);
    const result = engine.check(
      makeRequest({ endpoint: "unknown.api.com/data" })
    );

    expect(result.allowed).toBe(false);
    expect(result.reason).toBe("endpoint_not_allowed");
  });

  it("6. Amount > per-endpoint max → DENY", () => {
    const engine = new PolicyEngine(makeConfig(), tracker);
    const result = engine.check(
      makeRequest({ amount: 0.06, endpoint: "localhost:3402/api/data" })
    );

    expect(result.allowed).toBe(false);
    expect(result.reason).toBe("exceeds_endpoint_max");
  });

  it("7. Endpoint daily limit exceeded → DENY", () => {
    // Pre-fill ledger with spending close to endpoint daily limit
    const ledgerLogger = new LedgerLogger(store);
    for (let i = 0; i < 100; i++) {
      ledgerLogger.logTransaction(
        makeRequest({ amount: 0.05, endpoint: "localhost:3402/api/data" }),
        { success: true, txHash: `0xMOCK_${i}`, rail: "mock" }
      );
    }

    const engine = new PolicyEngine(makeConfig(), tracker);
    const result = engine.check(
      makeRequest({ amount: 0.05, endpoint: "localhost:3402/api/data" })
    );

    expect(result.allowed).toBe(false);
    expect(result.reason).toBe("endpoint_daily_limit");
  });

  it("8. Global daily limit exceeded → DENY", () => {
    const config = makeConfig({
      global: {
        daily_limit_usdc: 0.02,
        weekly_limit_usdc: 50,
        monthly_limit_usdc: 150,
        max_single_tx_usdc: 2,
        approval_required_above_usdc: 1.5,
        kill_switch: false,
      },
      allowed_endpoints: [
        {
          pattern: "localhost:3402/*",
          max_per_request_usdc: 0.05,
          daily_limit_usdc: 50.0,
          category: "test",
        },
      ],
    });

    const ledgerLogger = new LedgerLogger(store);
    ledgerLogger.logTransaction(
      makeRequest({ amount: 0.02, endpoint: "localhost:3402/api/data" }),
      { success: true, txHash: "0xMOCK_daily", rail: "mock" }
    );

    const engine = new PolicyEngine(config, tracker);
    const result = engine.check(
      makeRequest({ amount: 0.01, endpoint: "localhost:3402/api/data" })
    );

    expect(result.allowed).toBe(false);
    expect(result.reason).toBe("global_daily_limit");
  });

  it("9. Weekly limit exceeded → DENY", () => {
    const config = makeConfig({
      global: {
        daily_limit_usdc: 100,
        weekly_limit_usdc: 0.02,
        monthly_limit_usdc: 150,
        max_single_tx_usdc: 2,
        approval_required_above_usdc: 1.5,
        kill_switch: false,
      },
      allowed_endpoints: [
        {
          pattern: "localhost:3402/*",
          max_per_request_usdc: 0.05,
          daily_limit_usdc: 100,
          category: "test",
        },
      ],
    });

    const ledgerLogger = new LedgerLogger(store);
    ledgerLogger.logTransaction(
      makeRequest({ amount: 0.02, endpoint: "localhost:3402/api/data" }),
      { success: true, txHash: "0xMOCK_weekly", rail: "mock" }
    );

    const engine = new PolicyEngine(config, tracker);
    const result = engine.check(
      makeRequest({ amount: 0.01, endpoint: "localhost:3402/api/data" })
    );

    expect(result.allowed).toBe(false);
    expect(result.reason).toBe("global_weekly_limit");
  });

  it("10. Monthly limit exceeded → DENY", () => {
    const config = makeConfig({
      global: {
        daily_limit_usdc: 100,
        weekly_limit_usdc: 100,
        monthly_limit_usdc: 0.02,
        max_single_tx_usdc: 2,
        approval_required_above_usdc: 1.5,
        kill_switch: false,
      },
      allowed_endpoints: [
        {
          pattern: "localhost:3402/*",
          max_per_request_usdc: 0.05,
          daily_limit_usdc: 100,
          category: "test",
        },
      ],
    });

    const ledgerLogger = new LedgerLogger(store);
    ledgerLogger.logTransaction(
      makeRequest({ amount: 0.02, endpoint: "localhost:3402/api/data" }),
      { success: true, txHash: "0xMOCK_monthly", rail: "mock" }
    );

    const engine = new PolicyEngine(config, tracker);
    const result = engine.check(
      makeRequest({ amount: 0.01, endpoint: "localhost:3402/api/data" })
    );

    expect(result.allowed).toBe(false);
    expect(result.reason).toBe("global_monthly_limit");
  });

  it("11. Amount > approval threshold → APPROVAL_REQUIRED", () => {
    const config = makeConfig({
      allowed_endpoints: [
        {
          pattern: "api.example.com/*",
          max_per_request_usdc: 2.0,
          daily_limit_usdc: 50.0,
          category: "api",
        },
      ],
    });
    const engine = new PolicyEngine(config, tracker);
    const result = engine.check(
      makeRequest({ amount: 1.8, endpoint: "api.example.com/data" })
    );

    expect(result.allowed).toBe(false);
    expect(result.requiresApproval).toBe(true);
    expect(result.reason).toBe("approval_required");
  });

  it("12. 80%+ daily budget → ALLOW + warning", () => {
    const config = makeConfig({
      global: {
        daily_limit_usdc: 0.1,
        weekly_limit_usdc: 50,
        monthly_limit_usdc: 150,
        max_single_tx_usdc: 2,
        approval_required_above_usdc: 1.5,
        kill_switch: false,
      },
      allowed_endpoints: [
        {
          pattern: "localhost:3402/*",
          max_per_request_usdc: 0.05,
          daily_limit_usdc: 50,
          category: "test",
        },
      ],
    });

    // Spend >80% of daily limit (0.085/0.1 = 0.85)
    const ledgerLogger = new LedgerLogger(store);
    ledgerLogger.logTransaction(
      makeRequest({ amount: 0.085, endpoint: "localhost:3402/api/data" }),
      { success: true, txHash: "0xMOCK_80pct", rail: "mock" }
    );

    const engine = new PolicyEngine(config, tracker);
    const result = engine.check(
      makeRequest({ amount: 0.01, endpoint: "localhost:3402/api/data" })
    );

    expect(result.allowed).toBe(true);
    expect(result.reason).toBe("budget_warning_80pct");
  });

  it("13. Normal request within limits → ALLOW", () => {
    const engine = new PolicyEngine(makeConfig(), tracker);
    const result = engine.check(makeRequest());

    expect(result.allowed).toBe(true);
    expect(result.reason).toBe("allowed");
    expect(result.checks.length).toBeGreaterThan(0);
  });

  it("14. URL variants normalize to the same allowed endpoint", () => {
    const engine = new PolicyEngine(makeConfig(), tracker);
    const variants = [
      "localhost:3402/api/data",
      "http://localhost:3402/api/data",
      "http://localhost:3402/api/data?foo=bar",
    ];

    for (const endpoint of variants) {
      expect(normalizeEndpoint(endpoint)).toBe("localhost:3402/api/data");

      const result = engine.check(makeRequest({ endpoint }));
      expect(result.allowed).toBe(true);
      expect(result.reason).toBe("allowed");
    }
  });
});
