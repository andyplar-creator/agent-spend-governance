export type AlertSeverity = "info" | "warning" | "critical";

export interface AlertPayload {
  alertType: string;
  severity: AlertSeverity;
  agentId: string;
  timestamp: string;
  details: Record<string, unknown>;
}

export interface AlertRecord extends AlertPayload {
  id?: number;
}
