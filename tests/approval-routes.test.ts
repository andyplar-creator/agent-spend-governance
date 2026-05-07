import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { existsSync, unlinkSync } from "node:fs";
import { AlertNotifier } from "../src/alerts/notifier.js";
import { AlertStore } from "../src/alerts/store.js";
import { AlertQueries } from "../src/alerts/queries.js";
import { ApprovalStore } from "../src/approvals/store.js";
import { ApprovalQueries } from "../src/approvals/queries.js";
import { ApprovalService } from "../src/approvals/service.js";
import { PaymentManager } from "../src/adapter/manager.js";
import { MockRail } from "../src/adapter/rails/mock.js";
import { LedgerStore } from "../src/ledger/store.js";
import { LedgerQueries } from "../src/ledger/queries.js";
import { LedgerLogger } from "../src/ledger/logger.js";
import { BudgetTracker } from "../src/policy/budget-tracker.js";
import { PolicyEngine } from "../src/policy/engine.js";
import { createDashboardApp } from "../src/server/dashboard.js";
import type { PolicyConfig } from "../src/policy/types.js";
import { ApprovalRequiredError } from "../src/errors.js";

const TEST_DB = "./data/test-approval-routes.db";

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
    blocked_endpoints: [],
    blocked_addresses: [],
    alerts: {
      on_policy_fail: true,
      on_daily_limit_80pct: true,
      on_unknown_endpoint: true,
      channels: [{ type: "console" }],
    },
  };
}

function makeMock402() {
  return {
    status: 402,
    data: {
      mock: true,
      amount: 1.8,
      recipient: "0xapprovalseller",
      endpoint: "http://localhost:3402/api/high",
    },
  };
}

describe("approval routes", () => {
  let alertStore: AlertStore;
  let alertQueries: AlertQueries;
  let approvalStore: ApprovalStore;
  let approvalQueries: ApprovalQueries;
  let ledgerStore: LedgerStore;
  let ledgerQueries: LedgerQueries;
  let app: ReturnType<typeof createDashboardApp>;
  let manager: PaymentManager;

  beforeEach(async () => {
    if (existsSync(TEST_DB)) unlinkSync(TEST_DB);
    alertStore = new AlertStore(TEST_DB);
    alertQueries = new AlertQueries(TEST_DB);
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
      notifier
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

    app = createDashboardApp({
      alertQueries,
      approvalQueries,
      approvalService,
      ledgerQueries,
      paymentManager: manager,
      policyConfig: makeConfig(),
      approvalMutationSecret: "secret",
    });

    await expect(
      manager.handlePaymentRequired(makeMock402(), "high_value", "task_route")
    ).rejects.toThrow(ApprovalRequiredError);
  });

  afterEach(() => {
    alertStore.close();
    alertQueries.close();
    approvalStore.close();
    approvalQueries.close();
    ledgerStore.close();
    ledgerQueries.close();
    if (existsSync(TEST_DB)) unlinkSync(TEST_DB);
  });

  it("mutate routes require the configured secret", async () => {
    const approvalId = approvalQueries.listApprovals(10)[0]!.approvalId;
    const server = app.listen(0);
    try {
      const address = server.address();
      if (!address || typeof address === "string") {
        throw new Error("Approval route test server did not bind to a TCP port");
      }

      const noSecret = await fetch(
        `http://127.0.0.1:${address.port}/approvals/${approvalId}/approve`,
        { method: "POST", headers: { "Content-Type": "application/json" } }
      );
      expect(noSecret.status).toBe(401);

      const withSecret = await fetch(
        `http://127.0.0.1:${address.port}/approvals/${approvalId}/approve`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-approval-secret": "secret",
          },
          body: JSON.stringify({ decisionBy: "andy" }),
        }
      );
      expect(withSecret.status).toBe(200);
      const payload = await withSecret.json();
      expect(payload.status).toBe("approved");
    } finally {
      await new Promise<void>((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
      });
    }
  });
});
