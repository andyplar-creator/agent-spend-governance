import pino from "pino";
import { loadPolicyConfig } from "./policy/config.js";
import { LedgerStore } from "./ledger/store.js";
import { LedgerLogger } from "./ledger/logger.js";
import { LedgerQueries } from "./ledger/queries.js";
import { BudgetTracker } from "./policy/budget-tracker.js";
import { PolicyEngine } from "./policy/engine.js";
import { AlertNotifier } from "./alerts/notifier.js";
import { ConsoleAlertChannel } from "./alerts/channels/console.js";
import { WebhookAlertChannel } from "./alerts/channels/webhook.js";
import { AlertStore } from "./alerts/store.js";
import { AlertQueries } from "./alerts/queries.js";
import { ApprovalStore } from "./approvals/store.js";
import { ApprovalQueries } from "./approvals/queries.js";
import { ApprovalService } from "./approvals/service.js";
import { MockRail } from "./adapter/rails/mock.js";
import { X402Rail } from "./adapter/rails/x402.js";
import { PaymentManager } from "./adapter/manager.js";
import { createWalletProvider, hasCdpSecrets } from "./wallet/provider.js";
import { AgentSpendPlugin } from "./plugin/plugin.js";
import type { CdpEvmWalletProvider } from "@coinbase/agentkit";

const logger = pino({ name: "agent-spend-governance" });

export interface SpendModuleOptions {
  configPath?: string;
  /** Pre-initialized CDP wallet. If omitted, created from env if secrets available. */
  wallet?: CdpEvmWalletProvider;
  /** Skip x402 rail registration even if secrets are available. */
  mockOnly?: boolean;
}

function parsePositiveInt(value: string | undefined, fallback: number): number {
  const parsed = Number.parseInt(value ?? "", 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

export async function createSpendModule(options: SpendModuleOptions = {}) {
  // 1. Load policy config
  const policyConfig = loadPolicyConfig(
    options.configPath ?? process.env["POLICY_CONFIG_PATH"]
  );
  logger.info("Policy config loaded");

  // 2. Initialize LedgerStore
  const dbPath = process.env["LEDGER_DB_PATH"] ?? "./data/ledger.db";
  const ledgerStore = new LedgerStore(dbPath);
  logger.info({ dbPath }, "Ledger store initialized");

  // 3. Initialize LedgerQueries
  const ledgerQueries = new LedgerQueries(dbPath);

  // 3a. Initialize alert persistence
  const alertStore = new AlertStore(dbPath);
  const alertQueries = new AlertQueries(dbPath);

  // 3b. Initialize approval persistence
  const approvalStore = new ApprovalStore(dbPath);
  const approvalQueries = new ApprovalQueries(dbPath);

  // 4. Initialize BudgetTracker
  const budgetTracker = new BudgetTracker(ledgerQueries);

  // 5. Initialize PolicyEngine
  const policyEngine = new PolicyEngine(policyConfig, budgetTracker);

  // 6. Initialize AlertNotifier with console channel
  const alertNotifier = new AlertNotifier(alertStore);
  alertNotifier.registerChannel(new ConsoleAlertChannel());
  const webhookChannel = WebhookAlertChannel.fromEnv();
  if (webhookChannel) {
    alertNotifier.registerChannel(webhookChannel);
    logger.info("Webhook alert channel registered");
  } else {
    logger.info("Webhook alert channel disabled (ALERT_WEBHOOK_URL not set)");
  }

  const approvalService = new ApprovalService(
    approvalStore,
    approvalQueries,
    alertNotifier,
    {
      defaultTtlMinutes: parsePositiveInt(
        process.env["APPROVAL_DEFAULT_TTL_MINUTES"],
        60
      ),
    }
  );

  // 7. Initialize LedgerLogger
  const ledgerLogger = new LedgerLogger(ledgerStore);

  // 8. Initialize PaymentManager
  const paymentManager = new PaymentManager(
    policyEngine,
    policyConfig,
    ledgerLogger,
    alertNotifier,
    budgetTracker,
    approvalService
  );

  // 9. Register rails — MockRail always available
  paymentManager.registerRail(new MockRail());

  // 10. Register X402Rail if CDP secrets available and not mock-only
  let wallet: CdpEvmWalletProvider | undefined = options.wallet;
  if (!options.mockOnly && (wallet || hasCdpSecrets())) {
    try {
      if (!wallet) {
        wallet = await createWalletProvider();
      }
      paymentManager.registerRail(new X402Rail({ wallet }));
      logger.info(
        { walletAddress: wallet.getAddress() },
        "x402 v2 rail registered"
      );
    } catch (err: any) {
      logger.warn(
        { error: err.message },
        "x402 rail not registered — CDP wallet init failed"
      );
    }
  } else {
    logger.info("Running with MockRail only (no CDP secrets)");
  }

  logger.info("Spend module initialized");

  return {
    paymentManager,
    ledgerQueries,
    alertQueries,
    approvalQueries,
    policyEngine,
    policyConfig,
    ledgerStore,
    alertStore,
    approvalStore,
    approvalService,
    alertNotifier,
    wallet,
    close: () => {
      approvalStore.close();
      approvalQueries.close();
      alertStore.close();
      alertQueries.close();
      ledgerStore.close();
      ledgerQueries.close();
    },
  };
}

export async function createAgentSpendPlugin(options: SpendModuleOptions = {}) {
  const spendModule = await createSpendModule(options);
  return new AgentSpendPlugin({
    paymentManager: spendModule.paymentManager,
    approvalQueries: spendModule.approvalQueries,
    close: spendModule.close,
  });
}

// Re-exports
export { PolicyEngine } from "./policy/engine.js";
export { BudgetTracker } from "./policy/budget-tracker.js";
export { LedgerStore } from "./ledger/store.js";
export { LedgerQueries } from "./ledger/queries.js";
export { LedgerLogger } from "./ledger/logger.js";
export { PaymentManager } from "./adapter/manager.js";
export { MockRail } from "./adapter/rails/mock.js";
export { X402Rail } from "./adapter/rails/x402.js";
export { AlertNotifier } from "./alerts/notifier.js";
export { ConsoleAlertChannel } from "./alerts/channels/console.js";
export { WebhookAlertChannel } from "./alerts/channels/webhook.js";
export { AlertStore } from "./alerts/store.js";
export { AlertQueries } from "./alerts/queries.js";
export { ApprovalStore } from "./approvals/store.js";
export { ApprovalQueries } from "./approvals/queries.js";
export { ApprovalService } from "./approvals/service.js";
export { AgentSpendPlugin } from "./plugin/plugin.js";
export { loadPolicyConfig } from "./policy/config.js";
export { createWalletProvider, hasCdpSecrets } from "./wallet/provider.js";
export { getUsdcBalance } from "./wallet/balance.js";
export * from "./policy/types.js";
export * from "./adapter/interface.js";
export * from "./ledger/types.js";
export * from "./alerts/types.js";
export * from "./approvals/types.js";
export * from "./plugin/types.js";
export * from "./errors.js";

// Demo flow when run directly
const isDirectRun =
  process.argv[1]?.endsWith("index.ts") ||
  process.argv[1]?.endsWith("index.js");

if (isDirectRun) {
  (async () => {
    logger.info("=== Agent Spend Governance Demo ===");

    const spendModule = await createSpendModule();

    const mockResponse = {
      status: 402,
      data: {
        mock: true,
        amount: 0.01,
        recipient: "0x1234abcd5678ef90seller",
        endpoint: "localhost:3402/api/data",
        description: "Test data",
      },
    };

    try {
      const result = await spendModule.paymentManager.handlePaymentRequired(
        mockResponse,
        "test_purchase",
        "task_001"
      );
      logger.info({ result }, "Payment result");
    } catch (err: any) {
      logger.error({ error: err.message }, "Payment failed");
    }

    // Show burn rate
    const burnRate24h = spendModule.ledgerQueries.burnRate("24h");
    logger.info({ burnRate24h }, "Current 24h burn rate");

    const recent = spendModule.ledgerQueries.recentTransactions(5);
    logger.info({ transactions: recent.length }, "Recent transactions");

    spendModule.close();
  })();
}
