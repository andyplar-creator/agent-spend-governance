import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { hasCdpSecrets, createWalletProvider } from "../src/wallet/provider.js";
import { getUsdcBalance } from "../src/wallet/balance.js";
import { X402Rail } from "../src/adapter/rails/x402.js";
import { PolicyEngine } from "../src/policy/engine.js";
import { BudgetTracker } from "../src/policy/budget-tracker.js";
import { LedgerStore } from "../src/ledger/store.js";
import { LedgerLogger } from "../src/ledger/logger.js";
import { LedgerQueries } from "../src/ledger/queries.js";
import { AlertNotifier } from "../src/alerts/notifier.js";
import { PaymentManager } from "../src/adapter/manager.js";
import { loadPolicyConfig } from "../src/policy/config.js";
import { unlinkSync, existsSync } from "node:fs";

const E2E_DB = "./data/test-e2e.db";
const SELLER_URL = process.env["SELLER_URL"] ?? "http://localhost:3402";

/**
 * E2E test: full x402 v2 payment flow on Base Sepolia.
 *
 * Prerequisites:
 *   - CDP secrets in .env (CDP_API_KEY_ID, CDP_API_KEY_SECRET, CDP_WALLET_SECRET)
 *   - Testnet USDC funded wallet
 *   - Test seller running (`npm run seller` with SELLER_ADDRESS set)
 *
 * If secrets are missing, all tests are skipped gracefully.
 */
const runE2E = hasCdpSecrets() ? describe : describe.skip;

runE2E("E2E: x402 v2 payment on Base Sepolia", () => {
  let store: LedgerStore;
  let queries: LedgerQueries;
  let manager: PaymentManager;
  let walletAddress: string;

  beforeAll(async () => {
    // Clean up test DB
    if (existsSync(E2E_DB)) unlinkSync(E2E_DB);

    // Initialize wallet
    const wallet = await createWalletProvider();
    walletAddress = wallet.getAddress();

    // Initialize ledger
    store = new LedgerStore(E2E_DB);
    queries = new LedgerQueries(E2E_DB);

    // Initialize policy engine with default config
    const policyConfig = loadPolicyConfig();
    const tracker = new BudgetTracker(queries);
    const engine = new PolicyEngine(policyConfig, tracker);
    const ledgerLogger = new LedgerLogger(store);
    const alertNotifier = new AlertNotifier();

    // Initialize payment manager with x402 rail
    manager = new PaymentManager(engine, policyConfig, ledgerLogger, alertNotifier, tracker);
    manager.registerRail(new X402Rail({ wallet }));
  }, 30000);

  afterAll(() => {
    store?.close();
    queries?.close();
    if (existsSync(E2E_DB)) unlinkSync(E2E_DB);
  });

  it("wallet has USDC balance on Base Sepolia", async () => {
    const balance = await getUsdcBalance(walletAddress as `0x${string}`);
    expect(balance.network).toBe("eip155:84532");
    expect(parseFloat(balance.usdcBalance)).toBeGreaterThanOrEqual(0);
    console.log(`Wallet ${walletAddress} balance: ${balance.usdcBalance} USDC`);
  }, 15000);

  it("seller returns 402 with PAYMENT-REQUIRED", async () => {
    const response = await fetch(`${SELLER_URL}/api/data`);
    expect(response.status).toBe(402);

    // Check for x402 v2 header
    const paymentRequired = response.headers.get("payment-required");
    expect(paymentRequired).toBeTruthy();
    console.log("Got 402 with PAYMENT-REQUIRED header");
  }, 10000);

  it("full payment flow: 402 → policy → x402 pay → data → ledger", async () => {
    // 1. Make initial request — get 402
    const initialResponse = await fetch(`${SELLER_URL}/api/data`);
    expect(initialResponse.status).toBe(402);

    // Build httpResponse object for our rail
    const body = await initialResponse.json().catch(() => ({}));
    const httpResponse = {
      status: initialResponse.status,
      headers: initialResponse.headers,
      data: body,
    };

    // 2. Run through PaymentManager (policy check → x402 payment → ledger)
    const result = await manager.handlePaymentRequired(
      httpResponse,
      "test_purchase",
      "e2e_task_001"
    );

    // 3. Verify result
    expect(result.success).toBe(true);
    expect(result.rail).toBe("x402");
    expect(result.txHash).toBeTruthy();
    console.log(`Payment succeeded: txHash=${result.txHash}`);

    // 4. Verify ledger entry
    const records = store.query({ taskId: "e2e_task_001" });
    expect(records.length).toBeGreaterThan(0);

    const confirmedRecord = records.find((r) => r.status === "confirmed");
    expect(confirmedRecord).toBeDefined();
    expect(confirmedRecord!.txHash).toBe(result.txHash);
    expect(confirmedRecord!.rail).toBe("x402");
    console.log(`Ledger entry: id=${confirmedRecord!.id}, txHash=${confirmedRecord!.txHash}`);

    // 5. Verify burn rate updated
    const burnRate = queries.burnRate("24h");
    expect(burnRate).toBeGreaterThan(0);
    console.log(`24h burn rate: ${burnRate} USDC`);
  }, 60000);
});
