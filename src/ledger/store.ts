import Database from "better-sqlite3";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import type { TransactionRecord } from "./types.js";

export class LedgerStore {
  private db: Database.Database;

  constructor(dbPath: string = "./data/ledger.db") {
    mkdirSync(dirname(dbPath), { recursive: true });
    this.db = new Database(dbPath);
    this.db.pragma("journal_mode = WAL");
    this.init();
  }

  private init(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS transactions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        tx_hash TEXT UNIQUE,
        rail TEXT NOT NULL,
        direction TEXT NOT NULL CHECK(direction IN ('outgoing','incoming')),
        agent_id TEXT,
        counterparty TEXT NOT NULL,
        amount_usdc REAL NOT NULL,
        network TEXT NOT NULL,
        endpoint TEXT,
        purpose TEXT,
        task_id TEXT,
        cost_center TEXT,
        policy_result TEXT NOT NULL CHECK(policy_result IN ('allowed','denied','approval_required')),
        policy_reason TEXT,
        status TEXT NOT NULL CHECK(status IN ('pending','confirmed','failed','approval_pending')),
        receipt_data TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        confirmed_at TEXT
      );

      CREATE INDEX IF NOT EXISTS idx_transactions_created_at ON transactions(created_at);
      CREATE INDEX IF NOT EXISTS idx_transactions_status ON transactions(status);
      CREATE INDEX IF NOT EXISTS idx_transactions_agent_id ON transactions(agent_id);
      CREATE INDEX IF NOT EXISTS idx_transactions_task_id ON transactions(task_id);
      CREATE INDEX IF NOT EXISTS idx_transactions_endpoint ON transactions(endpoint);

      CREATE TABLE IF NOT EXISTS alerts (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        alert_type TEXT NOT NULL,
        severity TEXT NOT NULL CHECK(severity IN ('info','warning','critical')),
        agent_id TEXT NOT NULL,
        timestamp TEXT NOT NULL,
        details_json TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_alerts_timestamp ON alerts(timestamp);
      CREATE INDEX IF NOT EXISTS idx_alerts_type ON alerts(alert_type);
    `);

    this.ensureColumn("transactions", "agent_id", "TEXT");
    this.db.exec(`
      CREATE INDEX IF NOT EXISTS idx_transactions_agent_id ON transactions(agent_id);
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

  insert(record: TransactionRecord): number {
    const stmt = this.db.prepare(`
      INSERT INTO transactions (
        tx_hash, rail, direction, agent_id, counterparty, amount_usdc, network,
        endpoint, purpose, task_id, cost_center, policy_result,
        policy_reason, status, receipt_data, created_at, confirmed_at
      ) VALUES (
        @txHash, @rail, @direction, @agentId, @counterparty, @amountUsdc, @network,
        @endpoint, @purpose, @taskId, @costCenter, @policyResult,
        @policyReason, @status, @receiptData, @createdAt, @confirmedAt
      )
    `);

    const result = stmt.run({
      txHash: record.txHash,
      rail: record.rail,
      direction: record.direction,
      agentId: record.agentId,
      counterparty: record.counterparty,
      amountUsdc: record.amountUsdc,
      network: record.network,
      endpoint: record.endpoint,
      purpose: record.purpose,
      taskId: record.taskId,
      costCenter: record.costCenter,
      policyResult: record.policyResult,
      policyReason: record.policyReason,
      status: record.status,
      receiptData: record.receiptData,
      createdAt: record.createdAt || new Date().toISOString(),
      confirmedAt: record.confirmedAt,
    });

    return Number(result.lastInsertRowid);
  }

  updateStatus(
    txHash: string,
    status: TransactionRecord["status"],
    confirmedAt?: string
  ): void {
    const stmt = this.db.prepare(`
      UPDATE transactions SET status = ?, confirmed_at = ? WHERE tx_hash = ?
    `);
    stmt.run(status, confirmedAt ?? null, txHash);
  }

  finalizeRow(
    rowId: number,
    data: {
      txHash: string | null;
      rail: string;
      status: TransactionRecord["status"];
      receiptData: string | null;
      confirmedAt: string | null;
    }
  ): void {
    const stmt = this.db.prepare(`
      UPDATE transactions
      SET tx_hash = ?, rail = ?, status = ?, receipt_data = ?, confirmed_at = ?
      WHERE id = ?
    `);
    stmt.run(data.txHash, data.rail, data.status, data.receiptData, data.confirmedAt, rowId);
  }

  getByTxHash(txHash: string): TransactionRecord | undefined {
    const stmt = this.db.prepare(
      "SELECT * FROM transactions WHERE tx_hash = ?"
    );
    const row = stmt.get(txHash) as any;
    return row ? this.mapRow(row) : undefined;
  }

  query(filters: {
    agentId?: string;
    status?: string;
    taskId?: string;
    endpoint?: string;
    limit?: number;
  }): TransactionRecord[] {
    const conditions: string[] = [];
    const params: any[] = [];

    if (filters.agentId) {
      conditions.push("agent_id = ?");
      params.push(filters.agentId);
    }
    if (filters.status) {
      conditions.push("status = ?");
      params.push(filters.status);
    }
    if (filters.taskId) {
      conditions.push("task_id = ?");
      params.push(filters.taskId);
    }
    if (filters.endpoint) {
      conditions.push("endpoint = ?");
      params.push(filters.endpoint);
    }

    const where =
      conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";
    const limit = filters.limit ?? 100;

    const stmt = this.db.prepare(
      `SELECT * FROM transactions ${where} ORDER BY created_at DESC LIMIT ?`
    );
    const rows = stmt.all(...params, limit) as any[];
    return rows.map((r) => this.mapRow(r));
  }

  close(): void {
    this.db.close();
  }

  private mapRow(row: any): TransactionRecord {
    return {
      id: row.id,
      txHash: row.tx_hash,
      rail: row.rail,
      direction: row.direction,
      agentId: row.agent_id,
      counterparty: row.counterparty,
      amountUsdc: row.amount_usdc,
      network: row.network,
      endpoint: row.endpoint,
      purpose: row.purpose,
      taskId: row.task_id,
      costCenter: row.cost_center,
      policyResult: row.policy_result,
      policyReason: row.policy_reason,
      status: row.status,
      receiptData: row.receipt_data,
      createdAt: row.created_at,
      confirmedAt: row.confirmed_at,
    };
  }
}
