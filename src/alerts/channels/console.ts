import pino from "pino";
import type { AlertPayload } from "../types.js";
import type { AlertChannel } from "../notifier.js";

const logger = pino({ name: "agent-spend-alerts" });

export class ConsoleAlertChannel implements AlertChannel {
  name = "console";

  async send(payload: AlertPayload): Promise<void> {
    const logData = {
      alertType: payload.alertType,
      severity: payload.severity,
      agentId: payload.agentId,
      ...payload.details,
    };

    switch (payload.severity) {
      case "critical":
        logger.error(logData, `[ALERT:${payload.alertType}]`);
        break;
      case "warning":
        logger.warn(logData, `[ALERT:${payload.alertType}]`);
        break;
      default:
        logger.info(logData, `[ALERT:${payload.alertType}]`);
    }
  }
}
