import Database from "better-sqlite3";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import type { TransactionRecord } from "./types.js";

export class LedgerQueries {
  private db: Database.Database;

  constructor(dbPath: string = "./data/ledger.db") {
    mkdirSync(dirname(dbPath), { recursive: true });
    this.db = new Database(dbPath);
  }

  /** Construct from an existing database instance (shared with LedgerStore) */
  static fromDatabase(db: Database.Database): LedgerQueries {
    const instance = Object.create(LedgerQueries.prototype) as LedgerQueries;
    instance.db = db;
    return instance;
  }

  burnRate(window: "24h" | "7d" | "30d"): number {
    const hours = window === "24h" ? 24 : window === "7d" ? 168 : 720;
    const stmt = this.db.prepare(`
      SELECT COALESCE(SUM(amount_usdc), 0) as total
      FROM transactions
      WHERE status = 'confirmed'
        AND direction = 'outgoing'
        AND created_at >= datetime('now', ?)
    `);
    const row = stmt.get(`-${hours} hours`) as any;
    return row.total;
  }

  spentInWindow(
    window: "24h" | "7d" | "30d",
    endpointPattern?: string
  ): number {
    const hours = window === "24h" ? 24 : window === "7d" ? 168 : 720;

    if (endpointPattern) {
      const sqlPattern = endpointPattern.replace(/\*/g, "%");
      const stmt = this.db.prepare(`
        SELECT COALESCE(SUM(amount_usdc), 0) as total
        FROM transactions
        WHERE (status = 'confirmed' OR status = 'pending')
          AND direction = 'outgoing'
          AND created_at >= datetime('now', ?)
          AND endpoint LIKE ?
      `);
      const row = stmt.get(`-${hours} hours`, sqlPattern) as any;
      return row.total;
    }

    const stmt = this.db.prepare(`
      SELECT COALESCE(SUM(amount_usdc), 0) as total
      FROM transactions
      WHERE (status = 'confirmed' OR status = 'pending')
        AND direction = 'outgoing'
        AND created_at >= datetime('now', ?)
    `);
    const row = stmt.get(`-${hours} hours`) as any;
    return row.total;
  }

  topEndpoints(
    limit: number
  ): Array<{ endpoint: string; total: number; count: number }> {
    const stmt = this.db.prepare(`
      SELECT endpoint, SUM(amount_usdc) as total, COUNT(*) as count
      FROM transactions
      WHERE status = 'confirmed' AND direction = 'outgoing' AND endpoint IS NOT NULL
      GROUP BY endpoint
      ORDER BY total DESC
      LIMIT ?
    `);
    return stmt.all(limit) as Array<{
      endpoint: string;
      total: number;
      count: number;
    }>;
  }

  failedTransactions(limit: number): TransactionRecord[] {
    const stmt = this.db.prepare(`
      SELECT * FROM transactions
      WHERE status = 'failed'
      ORDER BY created_at DESC
      LIMIT ?
    `);
    const rows = stmt.all(limit) as any[];
    return rows.map((row) => this.mapRow(row));
  }

  recentTransactions(limit: number): TransactionRecord[] {
    const stmt = this.db.prepare(`
      SELECT * FROM transactions ORDER BY created_at DESC LIMIT ?
    `);
    const rows = stmt.all(limit) as any[];
    return rows.map((row) => this.mapRow(row));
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
