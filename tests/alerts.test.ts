import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { existsSync, unlinkSync } from "node:fs";
import { AlertStore } from "../src/alerts/store.js";
import { AlertQueries } from "../src/alerts/queries.js";
import { AlertNotifier } from "../src/alerts/notifier.js";
import { WebhookAlertChannel } from "../src/alerts/channels/webhook.js";

const TEST_DB = "./data/test-alerts.db";

describe("alerts", () => {
  let alertStore: AlertStore;
  let alertQueries: AlertQueries;

  beforeEach(() => {
    if (existsSync(TEST_DB)) unlinkSync(TEST_DB);
    alertStore = new AlertStore(TEST_DB);
    alertQueries = new AlertQueries(TEST_DB);
  });

  afterEach(() => {
    alertStore.close();
    alertQueries.close();
    if (existsSync(TEST_DB)) unlinkSync(TEST_DB);
    vi.restoreAllMocks();
  });

  it("webhook channel is disabled when URL is missing", () => {
    const channel = WebhookAlertChannel.fromEnv({});
    expect(channel).toBeNull();
  });

  it("webhook channel posts JSON payload", async () => {
    const fetchImpl = vi.fn(async () => new Response(null, { status: 202 }));
    const channel = new WebhookAlertChannel({
      url: "https://example.com/webhook",
      timeoutMs: 250,
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });

    await channel.send({
      alertType: "UNKNOWN_ENDPOINT",
      severity: "info",
      agentId: "agent-spend",
      timestamp: new Date().toISOString(),
      details: { endpoint: "localhost:3402/api/data" },
    });

    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [url, init] = fetchImpl.mock.calls[0]!;
    expect(url).toBe("https://example.com/webhook");
    expect(init.method).toBe("POST");
    expect(init.headers).toEqual({ "Content-Type": "application/json" });
    expect(String(init.body)).toContain("UNKNOWN_ENDPOINT");
  });

  it("webhook failure does not crash notifier and alert is persisted", async () => {
    const failingChannel = new WebhookAlertChannel({
      url: "https://example.com/webhook",
      fetchImpl: vi.fn(async () => {
        throw new Error("network exploded");
      }) as unknown as typeof fetch,
    });

    const notifier = new AlertNotifier(alertStore);
    notifier.registerChannel(failingChannel);

    await expect(
      notifier.send("POLICY_DENIED", {
        endpoint: "localhost:3402/api/data",
      })
    ).resolves.toBeUndefined();

    const recentAlerts = alertQueries.recentAlerts(5);
    expect(recentAlerts.length).toBe(1);
    expect(recentAlerts[0]!.alertType).toBe("POLICY_DENIED");
  });

  it("webhook timeout does not crash notifier", async () => {
    const hangingFetch = vi.fn(
      async (_url: string, init?: RequestInit) =>
        await new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => {
            reject(new Error("aborted"));
          });
        })
    );

    const notifier = new AlertNotifier(alertStore);
    notifier.registerChannel(
      new WebhookAlertChannel({
        url: "https://example.com/webhook",
        timeoutMs: 10,
        fetchImpl: hangingFetch as unknown as typeof fetch,
      })
    );

    await expect(
      notifier.send("TX_FAILED", { txHash: "0xdeadbeef" })
    ).resolves.toBeUndefined();
  });
});
