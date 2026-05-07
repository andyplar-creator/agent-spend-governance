import Database from "better-sqlite3";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import type {
  ApprovalRecord,
  ApprovalStatus,
} from "./types.js";

function sqliteNow(): string {
  return new Date().toISOString().replace("T", " ").replace("Z", "");
}

export class ApprovalStore {
  private db: Database.Database;

  constructor(dbPath: string = "./data/ledger.db") {
    mkdirSync(dirname(dbPath), { recursive: true });
    this.db = new Database(dbPath);
    this.db.pragma("journal_mode = WAL");
    this.init();
  }

  private init(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS approvals (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        approval_id TEXT NOT NULL UNIQUE,
        status TEXT NOT NULL CHECK(status IN ('pending','approved','rejected','expired','executed','execution_failed')),
        agent_id TEXT,
        endpoint TEXT NOT NULL,
        normalized_endpoint TEXT NOT NULL,
        amount_usdc REAL NOT NULL,
        recipient TEXT NOT NULL,
        network TEXT NOT NULL,
        purpose TEXT,
        task_id TEXT,
        cost_center TEXT,
        raw_payment_spec_json TEXT NOT NULL,
        rail_name TEXT NOT NULL,
        policy_reason TEXT NOT NULL,
        requested_at TEXT NOT NULL,
        decided_at TEXT,
        expires_at TEXT NOT NULL,
        decision_by TEXT,
        decision_note TEXT,
        execution_tx_hash TEXT,
        execution_status TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_approvals_status ON approvals(status);
      CREATE INDEX IF NOT EXISTS idx_approvals_agent_id ON approvals(agent_id);
      CREATE INDEX IF NOT EXISTS idx_approvals_requested_at ON approvals(requested_at);
      CREATE INDEX IF NOT EXISTS idx_approvals_task_id ON approvals(task_id);
      CREATE INDEX IF NOT EXISTS idx_approvals_normalized_endpoint ON approvals(normalized_endpoint);
    `);

    this.ensureColumn("approvals", "agent_id", "TEXT");
    this.db.exec(`
      CREATE INDEX IF NOT EXISTS idx_approvals_agent_id ON approvals(agent_id);
    `);
  }

  private ensureColumn(
    tableName: string,
    columnName: string,
    columnDefinition: string
  ): void {
    const columns = this.db
      .prepare(`PRAGMA table_info(${tableName})`)
      .all() as Array<{ name: string }>;
    const exists = columns.some((column) => column.name === columnName);
    if (!exists) {
      this.db.exec(
        `ALTER TABLE ${tableName} ADD COLUMN ${columnName} ${columnDefinition}`
      );
    }
  }

  insert(record: ApprovalRecord): number {
    const stmt = this.db.prepare(`
      INSERT INTO approvals (
        approval_id, status, agent_id, endpoint, normalized_endpoint, amount_usdc,
        recipient, network, purpose, task_id, cost_center, raw_payment_spec_json,
        rail_name, policy_reason, requested_at, decided_at, expires_at,
        decision_by, decision_note, execution_tx_hash, execution_status,
        created_at, updated_at
      ) VALUES (
        @approvalId, @status, @agentId, @endpoint, @normalizedEndpoint, @amountUsdc,
        @recipient, @network, @purpose, @taskId, @costCenter, @rawPaymentSpecJson,
        @railName, @policyReason, @requestedAt, @decidedAt, @expiresAt,
        @decisionBy, @decisionNote, @executionTxHash, @executionStatus,
        @createdAt, @updatedAt
      )
    `);

    const result = stmt.run({
      approvalId: record.approvalId,
      status: record.status,
      agentId: record.agentId,
      endpoint: record.endpoint,
      normalizedEndpoint: record.normalizedEndpoint,
      amountUsdc: record.amountUsdc,
      recipient: record.recipient,
      network: record.network,
      purpose: record.purpose,
      taskId: record.taskId,
      costCenter: record.costCenter,
      rawPaymentSpecJson: JSON.stringify(record.rawPaymentSpec),
      railName: record.railName,
      policyReason: record.policyReason,
      requestedAt: record.requestedAt,
      decidedAt: record.decidedAt,
      expiresAt: record.expiresAt,
      decisionBy: record.decisionBy,
      decisionNote: record.decisionNote,
      executionTxHash: record.executionTxHash,
      executionStatus: record.executionStatus,
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
    });

    return Number(result.lastInsertRowid);
  }

  updateStatus(
    approvalId: string,
    data: {
      status: ApprovalStatus;
      decidedAt?: string | null;
      decisionBy?: string | null;
      decisionNote?: string | null;
      executionTxHash?: string | null;
      executionStatus?: string | null;
      expiresAt?: string | null;
    }
  ): void {
    const updatedAt = sqliteNow();
    const stmt = this.db.prepare(`
      UPDATE approvals
      SET status = ?,
          decided_at = COALESCE(?, decided_at),
          decision_by = COALESCE(?, decision_by),
          decision_note = COALESCE(?, decision_note),
          execution_tx_hash = COALESCE(?, execution_tx_hash),
          execution_status = COALESCE(?, execution_status),
          expires_at = COALESCE(?, expires_at),
          updated_at = ?
      WHERE approval_id = ?
    `);

    stmt.run(
      data.status,
      data.decidedAt ?? null,
      data.decisionBy ?? null,
      data.decisionNote ?? null,
      data.executionTxHash ?? null,
      data.executionStatus ?? null,
      data.expiresAt ?? null,
      updatedAt,
      approvalId
    );
  }

  close(): void {
    this.db.close();
  }
}
