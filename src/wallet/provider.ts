import pino from "pino";
import { CdpEvmWalletProvider } from "@coinbase/agentkit";
import type { Address } from "viem";

const logger = pino({ name: "agent-spend-wallet" });

export interface WalletProviderConfig {
  apiKeyId?: string;
  apiKeySecret?: string;
  walletSecret?: string;
  address?: Address;
  networkId?: string;
}

/**
 * Resolve CDP env vars with explicit config taking precedence.
 * Fails fast if required secrets are missing.
 */
function resolveConfig(config?: WalletProviderConfig): Required<
  Pick<WalletProviderConfig, "apiKeyId" | "apiKeySecret" | "walletSecret">
> &
  Pick<WalletProviderConfig, "address" | "networkId"> {
  const apiKeyId = config?.apiKeyId ?? process.env["CDP_API_KEY_ID"];
  const apiKeySecret = config?.apiKeySecret ?? process.env["CDP_API_KEY_SECRET"];
  const walletSecret = config?.walletSecret ?? process.env["CDP_WALLET_SECRET"];
  const networkId = config?.networkId ?? process.env["CDP_NETWORK_ID"] ?? "base-sepolia";
  const address = config?.address ?? (process.env["CDP_WALLET_ADDRESS"] as Address | undefined);

  const missing: string[] = [];
  if (!apiKeyId) missing.push("CDP_API_KEY_ID");
  if (!apiKeySecret) missing.push("CDP_API_KEY_SECRET");
  if (!walletSecret) missing.push("CDP_WALLET_SECRET");

  if (missing.length > 0) {
    throw new Error(
      `Missing required CDP credentials: ${missing.join(", ")}. ` +
        `Set them in .env or pass via config.`
    );
  }

  return {
    apiKeyId: apiKeyId!,
    apiKeySecret: apiKeySecret!,
    walletSecret: walletSecret!,
    networkId,
    address,
  };
}

/**
 * Create a CDP Server Wallet provider for Base Sepolia.
 *
 * No private keys are stored on disk — custody is fully offloaded
 * to the CDP Server Wallet infrastructure.
 */
export async function createWalletProvider(
  config?: WalletProviderConfig
): Promise<CdpEvmWalletProvider> {
  const resolved = resolveConfig(config);

  logger.info(
    { networkId: resolved.networkId, hasAddress: !!resolved.address },
    "Initializing CDP Server Wallet"
  );

  const provider = await CdpEvmWalletProvider.configureWithWallet({
    apiKeyId: resolved.apiKeyId,
    apiKeySecret: resolved.apiKeySecret,
    walletSecret: resolved.walletSecret,
    networkId: resolved.networkId,
    address: resolved.address,
  });

  const walletAddress = provider.getAddress();
  logger.info({ address: walletAddress, networkId: resolved.networkId }, "CDP wallet ready");

  return provider;
}

/**
 * Check whether CDP secrets are available in the environment.
 * Used to skip integration tests gracefully.
 */
export function hasCdpSecrets(): boolean {
  return !!(
    process.env["CDP_API_KEY_ID"] &&
    process.env["CDP_API_KEY_SECRET"] &&
    process.env["CDP_WALLET_SECRET"]
  );
}
