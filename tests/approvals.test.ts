import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { existsSync, unlinkSync } from "node:fs";
import { AlertNotifier } from "../src/alerts/notifier.js";
import { AlertStore } from "../src/alerts/store.js";
import { ApprovalQueries } from "../src/approvals/queries.js";
import { ApprovalService } from "../src/approvals/service.js";
import { ApprovalStore } from "../src/approvals/store.js";
import { PaymentManager } from "../src/adapter/manager.js";
import { MockRail } from "../src/adapter/rails/mock.js";
import { LedgerStore } from "../src/ledger/store.js";
import { LedgerQueries } from "../src/ledger/queries.js";
import { LedgerLogger } from "../src/ledger/logger.js";
import { BudgetTracker } from "../src/policy/budget-tracker.js";
import { PolicyEngine } from "../src/policy/engine.js";
import type { PolicyConfig } from "../src/policy/types.js";
import {
  ApprovalRequiredError,
  ApprovalStateError,
  PolicyDeniedError,
} from "../src/errors.js";

const TEST_DB = "./data/test-approvals.db";

function makeConfig(overrides: Partial<PolicyConfig["global"]> = {}): PolicyConfig {
  return {
    version: 1,
    global: {
      daily_limit_usdc: 20,
      weekly_limit_usdc: 50,
      monthly_limit_usdc: 150,
      max_single_tx_usdc: 5,
      approval_required_above_usdc: 1.5,
      kill_switch: false,
      ...overrides,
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
      amount: 1.8,
      recipient: "0xapprovalseller",
      endpoint: "http://localhost:3402/api/high?foo=bar",
      ...overrides,
    },
  };
}

describe("approval flow", () => {
  let alertStore: AlertStore;
  let approvalStore: ApprovalStore;
  let approvalQueries: ApprovalQueries;
  let ledgerStore: LedgerStore;
  let ledgerQueries: LedgerQueries;
  let manager: PaymentManager;

  beforeEach(() => {
    if (existsSync(TEST_DB)) unlinkSync(TEST_DB);
    alertStore = new AlertStore(TEST_DB);
    approvalStore = new ApprovalStore(TEST_DB);
    approvalQueries = new ApprovalQueries(TEST_DB);
    ledgerStore = new LedgerStore(TEST_DB);
    ledgerQueries = new LedgerQueries(TEST_DB);

    const notifier = new AlertNotifier(alertStore);
    const tracker = new BudgetTracker(ledgerQueries);
    const engine = new PolicyEngine(makeConfig(), tracker);
    const approvalService = new ApprovalService(
      approvalStore,
      approvalQueries,
      notifier,
      { defaultTtlMinutes: 60 }
    );
    manager = new PaymentManager(
      engine,
      makeConfig(),
      new LedgerLogger(ledgerStore),
      notifier,
      tracker,
      approvalService
    );
    manager.registerRail(new MockRail());
  });

  afterEach(() => {
    alertStore.close();
    approvalStore.close();
    approvalQueries.close();
    ledgerStore.close();
    ledgerQueries.close();
    if (existsSync(TEST_DB)) unlinkSync(TEST_DB);
  });

  it("creates a durable approval request when policy requires approval", async () => {
    await expect(
      manager.handlePaymentRequired(makeMock402(), "high_value", "task_approval")
    ).rejects.toMatchObject<ApprovalRequiredError>({
      name: "ApprovalRequiredError",
      reason: "approval_required",
    });

    const approvals = approvalQueries.listApprovals(10);
    expect(approvals.length).toBe(1);
    expect(approvals[0]!.status).toBe("pending");
    expect(approvals[0]!.agentId).toBe("agent-spend");
    expect(approvals[0]!.endpoint).toBe("http://localhost:3402/api/high?foo=bar");
    expect(approvals[0]!.normalizedEndpoint).toBe("localhost:3402/api/high");
    expect(approvals[0]!.taskId).toBe("task_approval");
    expect(approvals[0]!.purpose).toBe("high_value");
    expect(approvals[0]!.railName).toBe("mock");
  });

  it("hard denied request does not create an approval record", async () => {
    await expect(
      manager.handlePaymentRequired(
        makeMock402({ endpoint: "http://www.gambling.site/high" }),
        "bad_purchase",
        "task_deny"
      )
    ).rejects.toThrow(PolicyDeniedError);

    expect(approvalQueries.listApprovals(10)).toHaveLength(0);
  });

  it("approve and reject update status correctly", async () => {
    await expect(
      manager.handlePaymentRequired(makeMock402(), "high_value", "task_approval")
    ).rejects.toThrow(ApprovalRequiredError);
    const approvalId = approvalQueries.listApprovals(10)[0]!.approvalId;

    const notifier = new AlertNotifier(alertStore);
    const service = new ApprovalService(approvalStore, approvalQueries, notifier);
    const approved = await service.approveRequest(approvalId, {
      decisionBy: "andy",
      decisionNote: "looks fine",
    });
    expect(approved.status).toBe("approved");
    expect(approved.decisionBy).toBe("andy");

    await expect(
      service.rejectRequest(approvalId, { decisionBy: "andy" })
    ).rejects.toThrow(ApprovalStateError);
  });

  it("reject updates status correctly", async () => {
    await expect(
      manager.handlePaymentRequired(makeMock402(), "high_value", "task_reject")
    ).rejects.toThrow(ApprovalRequiredError);
    const approvalId = approvalQueries.listApprovals(10)[0]!.approvalId;

    const notifier = new AlertNotifier(alertStore);
    const service = new ApprovalService(approvalStore, approvalQueries, notifier);
    const rejected = await service.rejectRequest(approvalId, {
      decisionBy: "andy",
      decisionNote: "not today",
    });
    expect(rejected.status).toBe("rejected");
    expect(rejected.decisionNote).toBe("not today");
  });

  it("approved request executes through normal payment path and stores tx hash", async () => {
    await expect(
      manager.handlePaymentRequired(makeMock402(), "high_value", "task_execute")
    ).rejects.toThrow(ApprovalRequiredError);
    const approvalId = approvalQueries.listApprovals(10)[0]!.approvalId;

    const notifier = new AlertNotifier(alertStore);
    const service = new ApprovalService(approvalStore, approvalQueries, notifier);
    await service.approveRequest(approvalId, { decisionBy: "andy" });

    const executed = await manager.executeApprovedRequest(approvalId);
    expect(executed.status).toBe("executed");
    expect(executed.executionTxHash).toMatch(/^0xMOCK_/);

    const records = ledgerStore.query({ limit: 10 });
    expect(records.some((row) => row.status === "approval_pending")).toBe(true);
    expect(records.some((row) => row.status === "confirmed")).toBe(true);
  });

  it("expired requests cannot execute", async () => {
    await expect(
      manager.handlePaymentRequired(makeMock402(), "high_value", "task_expire")
    ).rejects.toThrow(ApprovalRequiredError);
    const approvalId = approvalQueries.listApprovals(10)[0]!.approvalId;

    const notifier = new AlertNotifier(alertStore);
    const service = new ApprovalService(approvalStore, approvalQueries, notifier);
    await service.approveRequest(approvalId, { decisionBy: "andy" });
    await service.expireRequest(approvalId, "expired for test");

    await expect(manager.executeApprovedRequest(approvalId)).rejects.toThrow(
      ApprovalStateError
    );
  });

  it("already executed requests cannot execute twice", async () => {
    await expect(
      manager.handlePaymentRequired(makeMock402(), "high_value", "task_twice")
    ).rejects.toThrow(ApprovalRequiredError);
    const approvalId = approvalQueries.listApprovals(10)[0]!.approvalId;

    const notifier = new AlertNotifier(alertStore);
    const service = new ApprovalService(approvalStore, approvalQueries, notifier);
    await service.approveRequest(approvalId, { decisionBy: "andy" });

    await manager.executeApprovedRequest(approvalId);

    await expect(manager.executeApprovedRequest(approvalId)).rejects.toThrow(
      ApprovalStateError
    );
  });
});
