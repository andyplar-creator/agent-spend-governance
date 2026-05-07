import express from "express";
import pino from "pino";
import type { AlertQueries } from "../alerts/queries.js";
import type { ApprovalQueries } from "../approvals/queries.js";
import type { ApprovalService } from "../approvals/service.js";
import type { PaymentManager } from "../adapter/manager.js";
import type { LedgerQueries } from "../ledger/queries.js";
import type { PolicyConfig } from "../policy/types.js";
import { createSpendModule } from "../index.js";

const logger = pino({ name: "agent-spend-dashboard" });

export interface DashboardDependencies {
  alertQueries: AlertQueries;
  approvalQueries: ApprovalQueries;
  approvalService: ApprovalService;
  ledgerQueries: LedgerQueries;
  paymentManager: PaymentManager;
  policyConfig: PolicyConfig;
  approvalMutationSecret?: string | null;
}

function requireApprovalIdParam(
  req: express.Request,
  res: express.Response
): string | null {
  const raw = req.params["id"];
  if (typeof raw !== "string" || raw.trim() === "") {
    res.status(400).json({ error: "invalid_approval_id" });
    return null;
  }
  return raw;
}

export function createDashboardApp(
  dependencies: DashboardDependencies
): express.Express {
  const app = express();
  app.use(express.json());

  app.get("/", (_req, res) => {
    res.redirect("/dashboard");
  });

  app.get("/approvals", (_req, res) => {
    res.json({
      pendingApprovals: dependencies.approvalQueries.pendingApprovals(50),
      recentDecisions: dependencies.approvalQueries.recentDecisions(50),
      statusCounts: dependencies.approvalQueries.statusCounts(),
    });
  });

  app.get("/approvals/:id", (req, res) => {
    const id = requireApprovalIdParam(req, res);
    if (id === null) return;

    const record = dependencies.approvalQueries.getByApprovalId(id);
    if (!record) {
      res.status(404).json({ error: "approval_not_found" });
      return;
    }

    res.json(record);
  });

  const requireApprovalSecret: express.RequestHandler = (req, res, next) => {
    const expected = dependencies.approvalMutationSecret?.trim();
    if (!expected) {
      res
        .status(503)
        .json({ error: "approval_routes_disabled", reason: "APPROVAL_ROUTE_SECRET not configured" });
      return;
    }

    if (req.get("x-approval-secret") !== expected) {
      res.status(401).json({ error: "invalid_approval_secret" });
      return;
    }

    next();
  };

  app.post("/approvals/:id/approve", requireApprovalSecret, async (req, res) => {
    const id = requireApprovalIdParam(req, res);
    if (id === null) return;

    try {
      const record = await dependencies.approvalService.approveRequest(id, {
        decisionBy: req.body?.decisionBy ?? "local-admin",
        decisionNote: req.body?.decisionNote ?? null,
      });
      res.json(record);
    } catch (err: any) {
      logger.warn({ error: err.message, approvalId: id }, "Approval approve failed");
      res.status(400).json({ error: err.name, message: err.message });
    }
  });

  app.post("/approvals/:id/reject", requireApprovalSecret, async (req, res) => {
    const id = requireApprovalIdParam(req, res);
    if (id === null) return;

    try {
      const record = await dependencies.approvalService.rejectRequest(id, {
        decisionBy: req.body?.decisionBy ?? "local-admin",
        decisionNote: req.body?.decisionNote ?? null,
      });
      res.json(record);
    } catch (err: any) {
      logger.warn({ error: err.message, approvalId: id }, "Approval reject failed");
      res.status(400).json({ error: err.name, message: err.message });
    }
  });

  app.post("/approvals/:id/expire", requireApprovalSecret, async (req, res) => {
    const id = requireApprovalIdParam(req, res);
    if (id === null) return;

    try {
      const record = await dependencies.approvalService.expireRequest(
        id,
        req.body?.decisionNote ?? "manually expired"
      );
      res.json(record);
    } catch (err: any) {
      logger.warn({ error: err.message, approvalId: id }, "Approval expire failed");
      res.status(400).json({ error: err.name, message: err.message });
    }
  });

  app.post("/approvals/:id/execute", requireApprovalSecret, async (req, res) => {
    const id = requireApprovalIdParam(req, res);
    if (id === null) return;

    try {
      const record = await dependencies.paymentManager.executeApprovedRequest(id);
      res.json(record);
    } catch (err: any) {
      logger.warn({ error: err.message, approvalId: id }, "Approval execution failed");
      res.status(400).json({ error: err.name, message: err.message });
    }
  });

  app.get("/dashboard", (_req, res) => {
    const burnRate24h = dependencies.ledgerQueries.burnRate("24h");
    const burnRate7d = dependencies.ledgerQueries.burnRate("7d");
    const burnRate30d = dependencies.ledgerQueries.burnRate("30d");
    const recentTransactions = dependencies.ledgerQueries.recentTransactions(10);
    const failedTransactions = dependencies.ledgerQueries.failedTransactions(10);
    const topEndpoints = dependencies.ledgerQueries.topEndpoints(10);
    const recentAlerts = dependencies.alertQueries.recentAlerts(10);
    const pendingApprovals = dependencies.approvalQueries.pendingApprovals(10);
    const recentDecisions = dependencies.approvalQueries.recentDecisions(10);
    const approvalStatusCounts = dependencies.approvalQueries.statusCounts();

    res.type("html").send(`<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>Agent Spend Governance dashboard</title>
    <style>
      body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; margin: 32px; color: #111; background: #fafafa; }
      h1, h2 { margin-bottom: 12px; }
      .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 16px; margin-bottom: 24px; }
      .card { background: #fff; border: 1px solid #ddd; border-radius: 10px; padding: 16px; }
      table { width: 100%; border-collapse: collapse; background: #fff; }
      th, td { border-bottom: 1px solid #eee; padding: 10px 8px; text-align: left; vertical-align: top; }
      th { background: #f3f3f3; }
      code { font-family: ui-monospace, SFMono-Regular, monospace; font-size: 12px; }
      .section { margin-bottom: 28px; }
      .muted { color: #666; }
      .status-on { color: #8b0000; font-weight: 700; }
      .status-off { color: #0a7a24; font-weight: 700; }
      ul { margin: 0; padding-left: 18px; }
    </style>
  </head>
  <body>
    <h1>Agent Spend Governance dashboard</h1>
    <p class="muted">Operational view for Phase 3. No glitter, just the facts.</p>

    <div class="grid">
      <div class="card">
        <h2>Burn Rate</h2>
        <ul>
          <li>24h: ${formatUsdc(burnRate24h)}</li>
          <li>7d: ${formatUsdc(burnRate7d)}</li>
          <li>30d: ${formatUsdc(burnRate30d)}</li>
        </ul>
      </div>
      <div class="card">
        <h2>Kill Switch</h2>
        <p class="${dependencies.policyConfig.global.kill_switch ? "status-on" : "status-off"}">
          ${dependencies.policyConfig.global.kill_switch ? "ACTIVE" : "OFF"}
        </p>
      </div>
      <div class="card">
        <h2>Failed Transactions</h2>
        <p>${failedTransactions.length}</p>
      </div>
      <div class="card">
        <h2>Recent Alerts</h2>
        <p>${recentAlerts.length}</p>
      </div>
      <div class="card">
        <h2>Approvals</h2>
        <ul>
          <li>Pending: ${approvalStatusCounts.pending}</li>
          <li>Approved: ${approvalStatusCounts.approved}</li>
          <li>Rejected: ${approvalStatusCounts.rejected}</li>
          <li>Executed: ${approvalStatusCounts.executed}</li>
        </ul>
      </div>
    </div>

    <section class="section">
      <h2>Recent Transactions</h2>
      ${renderTransactionsTable(recentTransactions)}
    </section>

    <section class="section">
      <h2>Top Endpoints</h2>
      ${renderEndpointsTable(topEndpoints)}
    </section>

    <section class="section">
      <h2>Recent Alerts</h2>
      ${renderAlertsTable(recentAlerts)}
    </section>

    <section class="section">
      <h2>Pending Approvals</h2>
      ${renderApprovalsTable(pendingApprovals)}
    </section>

    <section class="section">
      <h2>Recently Decided Approvals</h2>
      ${renderApprovalsTable(recentDecisions)}
    </section>
  </body>
</html>`);
  });

  return app;
}

function formatUsdc(value: number): string {
  return `${value.toFixed(2)} USDC`;
}

function escapeHtml(value: unknown): string {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function renderTransactionsTable(
  transactions: ReturnType<LedgerQueries["recentTransactions"]>
): string {
  if (transactions.length === 0) {
    return `<p class="muted">No transactions yet.</p>`;
  }

  const rows = transactions
    .map(
      (tx) => `<tr>
  <td>${escapeHtml(tx.createdAt)}</td>
  <td>${escapeHtml(tx.status)}</td>
  <td>${escapeHtml(tx.endpoint ?? "—")}</td>
  <td>${formatUsdc(tx.amountUsdc)}</td>
  <td><code>${escapeHtml(tx.txHash ?? "pending")}</code></td>
</tr>`
    )
    .join("");

  return `<table>
  <thead>
    <tr>
      <th>Created</th>
      <th>Status</th>
      <th>Endpoint</th>
      <th>Amount</th>
      <th>Tx Hash</th>
    </tr>
  </thead>
  <tbody>${rows}</tbody>
</table>`;
}

function renderEndpointsTable(
  endpoints: ReturnType<LedgerQueries["topEndpoints"]>
): string {
  if (endpoints.length === 0) {
    return `<p class="muted">No endpoint usage yet.</p>`;
  }

  const rows = endpoints
    .map(
      (endpoint) => `<tr>
  <td>${escapeHtml(endpoint.endpoint)}</td>
  <td>${formatUsdc(endpoint.total)}</td>
  <td>${endpoint.count}</td>
</tr>`
    )
    .join("");

  return `<table>
  <thead>
    <tr>
      <th>Endpoint</th>
      <th>Total</th>
      <th>Count</th>
    </tr>
  </thead>
  <tbody>${rows}</tbody>
</table>`;
}

function renderAlertsTable(
  alerts: ReturnType<AlertQueries["recentAlerts"]>
): string {
  if (alerts.length === 0) {
    return `<p class="muted">No alerts recorded yet.</p>`;
  }

  const rows = alerts
    .map(
      (alert) => `<tr>
  <td>${escapeHtml(alert.timestamp)}</td>
  <td>${escapeHtml(alert.alertType)}</td>
  <td>${escapeHtml(alert.severity)}</td>
  <td><code>${escapeHtml(JSON.stringify(alert.details))}</code></td>
</tr>`
    )
    .join("");

  return `<table>
  <thead>
    <tr>
      <th>Timestamp</th>
      <th>Type</th>
      <th>Severity</th>
      <th>Details</th>
    </tr>
  </thead>
  <tbody>${rows}</tbody>
</table>`;
}

function renderApprovalsTable(
  approvals: ReturnType<ApprovalQueries["listApprovals"]>
): string {
  if (approvals.length === 0) {
    return `<p class="muted">No approvals in this view.</p>`;
  }

  const rows = approvals
    .map(
      (approval) => `<tr>
  <td><code>${escapeHtml(approval.approvalId)}</code></td>
  <td>${escapeHtml(approval.normalizedEndpoint)}</td>
  <td>${formatUsdc(approval.amountUsdc)}</td>
  <td>${escapeHtml(approval.purpose ?? "—")}</td>
  <td>${escapeHtml(approval.taskId ?? "—")}</td>
  <td>${escapeHtml(approval.status)}</td>
  <td>${escapeHtml(approval.requestedAt)}</td>
  <td>${escapeHtml(approval.decidedAt ?? "—")}</td>
  <td><code>${escapeHtml(approval.executionTxHash ?? "—")}</code></td>
</tr>`
    )
    .join("");

  return `<table>
  <thead>
    <tr>
      <th>ID</th>
      <th>Endpoint</th>
      <th>Amount</th>
      <th>Purpose</th>
      <th>Task</th>
      <th>Status</th>
      <th>Requested</th>
      <th>Decided</th>
      <th>Tx Hash</th>
    </tr>
  </thead>
  <tbody>${rows}</tbody>
</table>`;
}

const isDirectRun =
  process.argv[1]?.endsWith("dashboard.ts") ||
  process.argv[1]?.endsWith("dashboard.js");

if (isDirectRun) {
  (async () => {
    const spendModule = await createSpendModule();
    const app = createDashboardApp({
      alertQueries: spendModule.alertQueries,
      approvalQueries: spendModule.approvalQueries,
      approvalService: spendModule.approvalService,
      ledgerQueries: spendModule.ledgerQueries,
      paymentManager: spendModule.paymentManager,
      policyConfig: spendModule.policyConfig,
      approvalMutationSecret: process.env["APPROVAL_ROUTE_SECRET"] ?? null,
    });

    const port = parseInt(process.env["DASHBOARD_PORT"] ?? "3500", 10);
    const server = app.listen(port, () => {
      logger.info({ port }, "Dashboard listening on /dashboard");
    });

    const shutdown = () => {
      server.close(() => {
        spendModule.close();
        logger.info("Dashboard server stopped");
      });
    };

    process.on("SIGINT", shutdown);
    process.on("SIGTERM", shutdown);
  })().catch((err: any) => {
    logger.error({ error: err.message }, "Dashboard startup failed");
    process.exitCode = 1;
  });
}
