import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { existsSync, unlinkSync } from "node:fs";
import { LedgerStore } from "../src/ledger/store.js";
import { LedgerQueries } from "../src/ledger/queries.js";
import { AlertStore } from "../src/alerts/store.js";
import { AlertQueries } from "../src/alerts/queries.js";
import { ApprovalStore } from "../src/approvals/store.js";
import { ApprovalQueries } from "../src/approvals/queries.js";
import { createDashboardApp } from "../src/server/dashboard.js";
import type { TransactionRecord } from "../src/ledger/types.js";

const TEST_DB = "./data/test-dashboard.db";

function makeRecord(
  overrides: Partial<TransactionRecord> = {}
): TransactionRecord {
  return {
    txHash: `0xDASH_${Date.now()}_${Math.random()}`,
    rail: "mock",
    direction: "outgoing",
    agentId: "agent_dashboard",
    counterparty: "0x1234",
    amountUsdc: 0.01,
    network: "mock",
    endpoint: "localhost:3402/api/data",
    purpose: "test",
    taskId: "task_dashboard",
    costCenter: null,
    policyResult: "allowed",
    policyReason: null,
    status: "confirmed",
    receiptData: null,
    createdAt: new Date().toISOString().replace("T", " ").replace("Z", ""),
    confirmedAt: new Date().toISOString().replace("T", " ").replace("Z", ""),
    ...overrides,
  };
}

describe("dashboard route", () => {
  let ledgerStore: LedgerStore;
  let ledgerQueries: LedgerQueries;
  let alertStore: AlertStore;
  let alertQueries: AlertQueries;
  let approvalStore: ApprovalStore;
  let approvalQueries: ApprovalQueries;

  beforeEach(() => {
    if (existsSync(TEST_DB)) unlinkSync(TEST_DB);
    ledgerStore = new LedgerStore(TEST_DB);
    ledgerQueries = new LedgerQueries(TEST_DB);
    alertStore = new AlertStore(TEST_DB);
    alertQueries = new AlertQueries(TEST_DB);
    approvalStore = new ApprovalStore(TEST_DB);
    approvalQueries = new ApprovalQueries(TEST_DB);
  });

  afterEach(() => {
    ledgerStore.close();
    ledgerQueries.close();
    alertStore.close();
    alertQueries.close();
    approvalStore.close();
    approvalQueries.close();
    if (existsSync(TEST_DB)) unlinkSync(TEST_DB);
  });

  it("renders burn rate, recent transactions, approvals, alerts, and kill switch", async () => {
    ledgerStore.insert(makeRecord({ txHash: "0xD1", amountUsdc: 0.25 }));
    ledgerStore.insert(makeRecord({ txHash: "0xD2", amountUsdc: 0.10 }));
    alertStore.insert({
      alertType: "BUDGET_WARNING",
      severity: "warning",
      agentId: "agent-spend",
      timestamp: new Date().toISOString(),
      details: { dailyUtilization: 0.81 },
    });
    approvalStore.insert({
      approvalId: "apr_pending_1",
      status: "pending",
      agentId: "agent_dashboard",
      endpoint: "http://localhost:3402/api/high",
      normalizedEndpoint: "localhost:3402/api/high",
      amountUsdc: 1.8,
      recipient: "0x1234",
      network: "mock",
      purpose: "high_value_test",
      taskId: "task_approval",
      costCenter: null,
      rawPaymentSpec: { mock: true },
      railName: "mock",
      policyReason: "approval_required",
      requestedAt: new Date().toISOString().replace("T", " ").replace("Z", ""),
      decidedAt: null,
      expiresAt: new Date(Date.now() + 60_000).toISOString().replace("T", " ").replace("Z", ""),
      decisionBy: null,
      decisionNote: null,
      executionTxHash: null,
      executionStatus: null,
      createdAt: new Date().toISOString().replace("T", " ").replace("Z", ""),
      updatedAt: new Date().toISOString().replace("T", " ").replace("Z", ""),
    });
    approvalStore.insert({
      approvalId: "apr_done_1",
      status: "executed",
      agentId: "agent_dashboard",
      endpoint: "http://localhost:3402/api/high",
      normalizedEndpoint: "localhost:3402/api/high",
      amountUsdc: 1.8,
      recipient: "0x1234",
      network: "mock",
      purpose: "high_value_test",
      taskId: "task_approval_done",
      costCenter: null,
      rawPaymentSpec: { mock: true },
      railName: "mock",
      policyReason: "approval_required",
      requestedAt: new Date().toISOString().replace("T", " ").replace("Z", ""),
      decidedAt: new Date().toISOString().replace("T", " ").replace("Z", ""),
      expiresAt: new Date(Date.now() + 60_000).toISOString().replace("T", " ").replace("Z", ""),
      decisionBy: "local-admin",
      decisionNote: "approved",
      executionTxHash: "0xAPPROVED",
      executionStatus: "succeeded",
      createdAt: new Date().toISOString().replace("T", " ").replace("Z", ""),
      updatedAt: new Date().toISOString().replace("T", " ").replace("Z", ""),
    });

    const app = createDashboardApp({
      alertQueries,
      approvalQueries,
      approvalService: {} as any,
      ledgerQueries,
      paymentManager: {} as any,
      policyConfig: {
        version: 1,
        global: {
          daily_limit_usdc: 10,
          weekly_limit_usdc: 50,
          monthly_limit_usdc: 150,
          max_single_tx_usdc: 2,
          approval_required_above_usdc: 5,
          kill_switch: false,
        },
        allowed_endpoints: [],
        blocked_endpoints: [],
        blocked_addresses: [],
        alerts: {
          on_policy_fail: true,
          on_daily_limit_80pct: true,
          on_unknown_endpoint: true,
          channels: [{ type: "console" }],
        },
      },
      approvalMutationSecret: "secret",
    });

    const server = app.listen(0);
    try {
      const address = server.address();
      if (!address || typeof address === "string") {
        throw new Error("Dashboard test server did not bind to a TCP port");
      }

      const response = await fetch(
        `http://127.0.0.1:${address.port}/dashboard`
      );
      const html = await response.text();

      expect(response.status).toBe(200);
      expect(html).toContain("Agent Spend Governance dashboard");
      expect(html).toContain("Burn Rate");
      expect(html).toContain("Recent Transactions");
      expect(html).toContain("Top Endpoints");
      expect(html).toContain("Recent Alerts");
      expect(html).toContain("Pending Approvals");
      expect(html).toContain("Recently Decided Approvals");
      expect(html).toContain("Kill Switch");
      expect(html).toContain("localhost:3402/api/data");
      expect(html).toContain("BUDGET_WARNING");
      expect(html).toContain("apr_pending_1");
      expect(html).toContain("apr_done_1");
    } finally {
      await new Promise<void>((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
      });
    }
  });
});
