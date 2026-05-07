import type { AlertPayload } from "../types.js";
import type { AlertChannel } from "../notifier.js";

export interface WebhookAlertChannelOptions {
  url: string;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}

export class WebhookAlertChannel implements AlertChannel {
  name = "webhook";
  private readonly timeoutMs: number;
  private readonly fetchImpl: typeof fetch;

  constructor(private options: WebhookAlertChannelOptions) {
    this.timeoutMs = options.timeoutMs ?? 3000;
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  static fromEnv(
    env: NodeJS.ProcessEnv = process.env,
    fetchImpl?: typeof fetch
  ): WebhookAlertChannel | null {
    const url = env["ALERT_WEBHOOK_URL"]?.trim();
    if (!url) {
      return null;
    }

    const timeoutMs = parsePositiveInt(env["ALERT_WEBHOOK_TIMEOUT_MS"], 3000);

    return new WebhookAlertChannel({
      url,
      timeoutMs,
      fetchImpl,
    });
  }

  async send(payload: AlertPayload): Promise<void> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), this.timeoutMs);
    timeout.unref?.();

    try {
      const response = await this.fetchImpl(this.options.url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });

      if (!response.ok) {
        throw new Error(`webhook responded with HTTP ${response.status}`);
      }
    } catch (err: any) {
      if (controller.signal.aborted) {
        throw new Error(`webhook request timed out after ${this.timeoutMs}ms`);
      }

      throw new Error(`webhook request failed: ${err.message}`);
    } finally {
      clearTimeout(timeout);
    }
  }
}

function parsePositiveInt(value: string | undefined, fallback: number): number {
  const parsed = Number.parseInt(value ?? "", 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}
