import Database from "better-sqlite3";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import type {
  ApprovalRecord,
  ApprovalStatus,
  ApprovalStatusCounts,
} from "./types.js";

type ApprovalRow = {
  id: number;
  approval_id: string;
  status: ApprovalStatus;
  agent_id: string | null;
  endpoint: string;
  normalized_endpoint: string;
  amount_usdc: number;
  recipient: string;
  network: string;
  purpose: string | null;
  task_id: string | null;
  cost_center: string | null;
  raw_payment_spec_json: string;
  rail_name: string;
  policy_reason: string;
  requested_at: string;
  decided_at: string | null;
  expires_at: string;
  decision_by: string | null;
  decision_note: string | null;
  execution_tx_hash: string | null;
  execution_status: string | null;
  created_at: string;
  updated_at: string;
};

export class ApprovalQueries {
  private db: Database.Database;

  constructor(dbPath: string = "./data/ledger.db") {
    mkdirSync(dirname(dbPath), { recursive: true });
    this.db = new Database(dbPath);
  }

  getByApprovalId(approvalId: string): ApprovalRecord | undefined {
    const stmt = this.db.prepare(`
      SELECT * FROM approvals WHERE approval_id = ?
    `);
    const row = stmt.get(approvalId) as ApprovalRow | undefined;
    return row ? this.mapRow(row) : undefined;
  }

  listApprovals(limit: number): ApprovalRecord[] {
    const stmt = this.db.prepare(`
      SELECT * FROM approvals
      ORDER BY created_at DESC, id DESC
      LIMIT ?
    `);
    return (stmt.all(limit) as ApprovalRow[]).map((row) => this.mapRow(row));
  }

  pendingApprovals(limit: number): ApprovalRecord[] {
    const stmt = this.db.prepare(`
      SELECT * FROM approvals
      WHERE status = 'pending'
      ORDER BY requested_at ASC, id ASC
      LIMIT ?
    `);
    return (stmt.all(limit) as ApprovalRow[]).map((row) => this.mapRow(row));
  }

  pendingApprovalsForAgent(agentId: string, limit: number): ApprovalRecord[] {
    const stmt = this.db.prepare(`
      SELECT * FROM approvals
      WHERE status = 'pending' AND agent_id = ?
      ORDER BY requested_at ASC, id ASC
      LIMIT ?
    `);
    return (stmt.all(agentId, limit) as ApprovalRow[]).map((row) =>
      this.mapRow(row)
    );
  }

  recentDecisions(limit: number): ApprovalRecord[] {
    const stmt = this.db.prepare(`
      SELECT * FROM approvals
      WHERE status IN ('approved','rejected','expired','executed','execution_failed')
      ORDER BY COALESCE(decided_at, updated_at) DESC, id DESC
      LIMIT ?
    `);
    return (stmt.all(limit) as ApprovalRow[]).map((row) => this.mapRow(row));
  }

  statusCounts(): ApprovalStatusCounts {
    const stmt = this.db.prepare(`
      SELECT status, COUNT(*) as count
      FROM approvals
      GROUP BY status
    `);
    const rows = stmt.all() as Array<{ status: ApprovalStatus; count: number }>;
    const counts: ApprovalStatusCounts = {
      pending: 0,
      approved: 0,
      rejected: 0,
      expired: 0,
      executed: 0,
      execution_failed: 0,
    };

    for (const row of rows) {
      counts[row.status] = row.count;
    }

    return counts;
  }

  close(): void {
    this.db.close();
  }

  private mapRow(row: ApprovalRow): ApprovalRecord {
    return {
      id: row.id,
      approvalId: row.approval_id,
      status: row.status,
      agentId: row.agent_id,
      endpoint: row.endpoint,
      normalizedEndpoint: row.normalized_endpoint,
      amountUsdc: row.amount_usdc,
      recipient: row.recipient,
      network: row.network,
      purpose: row.purpose,
      taskId: row.task_id,
      costCenter: row.cost_center,
      rawPaymentSpec: JSON.parse(row.raw_payment_spec_json) as unknown,
      railName: row.rail_name,
      policyReason: row.policy_reason,
      requestedAt: row.requested_at,
      decidedAt: row.decided_at,
      expiresAt: row.expires_at,
      decisionBy: row.decision_by,
      decisionNote: row.decision_note,
      executionTxHash: row.execution_tx_hash,
      executionStatus: row.execution_status,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }
}
