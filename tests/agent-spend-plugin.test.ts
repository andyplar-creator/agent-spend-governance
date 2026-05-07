import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { existsSync, unlinkSync } from "node:fs";
import { PaymentManager } from "../src/adapter/manager.js";
import { MockRail } from "../src/adapter/rails/mock.js";
import { AlertNotifier } from "../src/alerts/notifier.js";
import { AlertStore } from "../src/alerts/store.js";
import { ApprovalQueries } from "../src/approvals/queries.js";
import { ApprovalService } from "../src/approvals/service.js";
import { ApprovalStore } from "../src/approvals/store.js";
import { LedgerQueries } from "../src/ledger/queries.js";
import { LedgerLogger } from "../src/ledger/logger.js";
import { LedgerStore } from "../src/ledger/store.js";
import { BudgetTracker } from "../src/policy/budget-tracker.js";
import { PolicyEngine } from "../src/policy/engine.js";
import type { PolicyConfig } from "../src/policy/types.js";
import { AgentSpendPlugin } from "../src/plugin/plugin.js";

const TEST_DB = "./data/test-agent-spend-plugin.db";

function makeConfig(): PolicyConfig {
  return {
    version: 1,
    global: {
      daily_limit_usdc: 20,
      weekly_limit_usdc: 50,
      monthly_limit_usdc: 150,
      max_single_tx_usdc: 5,
      approval_required_above_usdc: 1.5,
      kill_switch: false,
    },
    allowed_endpoints: [
      {
        pattern: "localhost:3402/*",
        max_per_request_usdc: 5,
        daily_limit_usdc: 20,
        category: "test",
      },
    ],
    blocked_endpoints: [{ pattern: "*.gambling.*" }],
    blocked_addresses: [],
    alerts: {
      on_policy_fail: true,
      on_daily_limit_80pct: true,
      on_unknown_endpoint: true,
      channels: [{ type: "console" }],
    },
  };
}

function makeMock402(overrides: Record<string, unknown> = {}) {
  return {
    status: 402,
    data: {
      mock: true,
      amount: 0.75,
      recipient: "0xagent-spend-plugin-seller",
      endpoint: "http://localhost:3402/api/data?foo=bar",
      ...overrides,
    },
  };
}

describe("AgentSpendPlugin", () => {
  let alertStore: AlertStore;
  let approvalStore: ApprovalStore;
  let approvalQueries: ApprovalQueries;
  let approvalService: ApprovalService;
  let ledgerStore: LedgerStore;
  let ledgerQueries: LedgerQueries;
  let plugin: AgentSpendPlugin;

  beforeEach(() => {
    if (existsSync(TEST_DB)) unlinkSync(TEST_DB);
    alertStore = new AlertStore(TEST_DB);
    approvalStore = new ApprovalStore(TEST_DB);
    approvalQueries = new ApprovalQueries(TEST_DB);
    ledgerStore = new LedgerStore(TEST_DB);
    ledgerQueries = new LedgerQueries(TEST_DB);

    const notifier = new AlertNotifier(alertStore);
    const tracker = new BudgetTracker(ledgerQueries);
    const config = makeConfig();
    const engine = new PolicyEngine(config, tracker);
    approvalService = new ApprovalService(
      approvalStore,
      approvalQueries,
      notifier,
      { defaultTtlMinutes: 60 }
    );

    const manager = new PaymentManager(
      engine,
      config,
      new LedgerLogger(ledgerStore),
      notifier,
      tracker,
      approvalService
    );
    manager.registerRail(new MockRail());

    plugin = new AgentSpendPlugin({
      paymentManager: manager,
      approvalQueries,
    });
  });

  afterEach(() => {
    alertStore.close();
    approvalStore.close();
    approvalQueries.close();
    ledgerStore.close();
    ledgerQueries.close();
    if (existsSync(TEST_DB)) unlinkSync(TEST_DB);
  });

  it("returns paid result cleanly and propagates agent context to ledger", async () => {
    const result = await plugin.requestPurchase({
      agentId: "agent_paid",
      taskId: "task_paid",
      purpose: "weather_data",
      costCenter: "ops",
      endpointContext: {
        endpointHint: "http://localhost:3402/api/data?foo=bar",
      },
      httpResponse: makeMock402(),
    });

    expect(result.status).toBe("paid");
    if (result.status !== "paid") {
      throw new Error("expected paid result");
    }

    expect(result.rail).toBe("mock");
    expect(result.normalizedEndpoint).toBe("localhost:3402/api/data");

    const records = ledgerStore.query({ taskId: "task_paid" });
    expect(records).toHaveLength(1);
    expect(records[0]!.agentId).toBe("agent_paid");
    expect(records[0]!.costCenter).toBe("ops");
  });

  it("returns denied result cleanly", async () => {
    const result = await plugin.requestPurchase({
      agentId: "agent_denied",
      taskId: "task_denied",
      purpose: "bad_purchase",
      httpResponse: makeMock402({
        endpoint: "http://www.gambling.site/high",
      }),
    });

    expect(result).toMatchObject({
      status: "denied",
      policyReason: "endpoint_blocked",
    });
  });

  it("returns approval_required and exposes pending approvals per agent", async () => {
    const result = await plugin.requestPurchase({
      agentId: "agent_approval",
      taskId: "task_approval",
      purpose: "high_value_data",
      paymentRequiredContext: makeMock402({
        amount: 1.8,
        endpoint: "http://localhost:3402/api/high",
      }),
    });

    expect(result.status).toBe("approval_required");
    if (result.status !== "approval_required") {
      throw new Error("expected approval_required result");
    }

    expect(result.approvalRequestId).toMatch(/^apr_/);

    const pending = plugin.getPendingApprovalsForAgent("agent_approval");
    expect(pending).toHaveLength(1);
    expect(pending[0]!.approvalRequestId).toBe(result.approvalRequestId);
    expect(pending[0]!.taskId).toBe("task_approval");
  });

  it("executes an approved request through the plugin helper", async () => {
    const initial = await plugin.requestPurchase({
      agentId: "agent_execute",
      taskId: "task_execute",
      purpose: "high_value_data",
      paymentRequiredContext: makeMock402({
        amount: 1.8,
        endpoint: "http://localhost:3402/api/high",
      }),
    });

    if (initial.status !== "approval_required") {
      throw new Error("expected approval_required result");
    }

    await approvalService.approveRequest(initial.approvalRequestId, {
      decisionBy: "ops-reviewer",
    });

    const executed = await plugin.executeApprovalForAgent({
      agentId: "agent_execute",
      approvalRequestId: initial.approvalRequestId,
    });

    expect(executed.status).toBe("paid");
    if (executed.status !== "paid") {
      throw new Error("expected paid execution result");
    }

    expect(executed.txHash).toMatch(/^0xMOCK_/);

    const records = ledgerStore.query({ agentId: "agent_execute" });
    expect(records.some((record) => record.status === "approval_pending")).toBe(
      true
    );
    expect(records.some((record) => record.status === "confirmed")).toBe(true);
  });

  it("does not leak raw exceptions through the public contract", async () => {
    const explodingPlugin = new AgentSpendPlugin({
      paymentManager: {
        async handlePaymentRequired() {
          throw new Error("boom");
        },
        async executeApprovedRequest() {
          throw new Error("boom");
        },
      },
      approvalQueries: {
        getByApprovalId() {
          return undefined;
        },
        pendingApprovals() {
          return [];
        },
      },
    });

    const result = await explodingPlugin.requestPurchase({
      agentId: "agent_failed",
      taskId: "task_failed",
      purpose: "failing_flow",
      httpResponse: makeMock402(),
    });

    expect(result).toMatchObject({
      status: "failed",
      code: "internal_error",
      error: "boom",
    });
  });
});
