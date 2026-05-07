import pino from "pino";
import type { AlertPayload } from "./types.js";
import type { AlertStore } from "./store.js";

const logger = pino({ name: "agent-spend-alerts" });

export interface AlertChannel {
  name: string;
  send(payload: AlertPayload): Promise<void>;
}

export interface AlertDispatchContext {
  agentId?: string;
}

export class AlertNotifier {
  private channels: AlertChannel[] = [];

  constructor(private alertStore?: AlertStore) {}

  registerChannel(channel: AlertChannel): void {
    this.channels.push(channel);
  }

  async send(
    alertType: string,
    details: Record<string, unknown>,
    context: AlertDispatchContext = {}
  ): Promise<void> {
    const severity = this.getSeverity(alertType);
    const payload: AlertPayload = {
      alertType,
      severity,
      agentId: context.agentId?.trim() || "agent-spend",
      timestamp: new Date().toISOString(),
      details,
    };

    if (this.alertStore) {
      try {
        this.alertStore.insert(payload);
      } catch (err: any) {
        logger.warn(
          { error: err.message, alertType },
          "Alert persistence failed"
        );
      }
    }

    for (const channel of this.channels) {
      try {
        await channel.send(payload);
      } catch (err: any) {
        logger.warn(
          {
            channel: channel.name,
            alertType,
            error: err.message,
          },
          "Alert channel delivery failed"
        );
      }
    }
  }

  private getSeverity(
    alertType: string
  ): "info" | "warning" | "critical" {
    switch (alertType) {
      case "KILL_SWITCH_ACTIVATED":
      case "BUDGET_EXCEEDED":
        return "critical";
      case "POLICY_DENIED":
      case "BUDGET_WARNING":
      case "TX_FAILED":
      case "APPROVAL_REQUIRED":
      case "APPROVAL_REJECTED":
      case "APPROVAL_EXPIRED":
        return "warning";
      case "APPROVAL_APPROVED":
      case "APPROVAL_EXECUTED":
        return "info";
      case "UNKNOWN_ENDPOINT":
      default:
        return "info";
    }
  }
}
