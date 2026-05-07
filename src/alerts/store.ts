import Database from "better-sqlite3";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import type { AlertPayload } from "./types.js";

export class AlertStore {
  private db: Database.Database;

  constructor(dbPath: string = "./data/ledger.db") {
    mkdirSync(dirname(dbPath), { recursive: true });
    this.db = new Database(dbPath);
    this.db.pragma("journal_mode = WAL");
    this.init();
  }

  private init(): void {
    this.db.exec(`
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
  }

  insert(payload: AlertPayload): number {
    const stmt = this.db.prepare(`
      INSERT INTO alerts (alert_type, severity, agent_id, timestamp, details_json)
      VALUES (?, ?, ?, ?, ?)
    `);

    const result = stmt.run(
      payload.alertType,
      payload.severity,
      payload.agentId,
      payload.timestamp,
      JSON.stringify(payload.details)
    );

    return Number(result.lastInsertRowid);
  }

  close(): void {
    this.db.close();
  }
}
