import Database from "better-sqlite3";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import type { AlertRecord } from "./types.js";

export class AlertQueries {
  private db: Database.Database;

  constructor(dbPath: string = "./data/ledger.db") {
    mkdirSync(dirname(dbPath), { recursive: true });
    this.db = new Database(dbPath);
  }

  recentAlerts(limit: number): AlertRecord[] {
    const stmt = this.db.prepare(`
      SELECT id, alert_type, severity, agent_id, timestamp, details_json
      FROM alerts
      ORDER BY timestamp DESC, id DESC
      LIMIT ?
    `);

    const rows = stmt.all(limit) as Array<{
      id: number;
      alert_type: string;
      severity: AlertRecord["severity"];
      agent_id: string;
      timestamp: string;
      details_json: string;
    }>;

    return rows.map((row) => ({
      id: row.id,
      alertType: row.alert_type,
      severity: row.severity,
      agentId: row.agent_id,
      timestamp: row.timestamp,
      details: JSON.parse(row.details_json) as Record<string, unknown>,
    }));
  }

  close(): void {
    this.db.close();
  }
}
