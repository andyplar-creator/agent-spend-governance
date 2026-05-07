import pino from "pino";
import { createPublicClient, http, formatUnits, type Address } from "viem";
import { baseSepolia } from "viem/chains";

const logger = pino({ name: "agent-spend-balance" });

/**
 * USDC contract on Base Sepolia.
 * Standard ERC-20 balanceOf + decimals.
 */
const USDC_BASE_SEPOLIA: Address = "0x036CbD53842c5426634e7929541eC2318f3dCF7e";

const ERC20_ABI = [
  {
    name: "balanceOf",
    type: "function",
    stateMutability: "view",
    inputs: [{ name: "account", type: "address" }],
    outputs: [{ name: "", type: "uint256" }],
  },
  {
    name: "decimals",
    type: "function",
    stateMutability: "view",
    inputs: [],
    outputs: [{ name: "", type: "uint8" }],
  },
] as const;

export interface BalanceResult {
  address: string;
  usdcBalance: string;
  usdcRaw: bigint;
  decimals: number;
  network: string;
  usdcContract: string;
}

/**
 * Read USDC balance for a wallet address on Base Sepolia.
 *
 * Required env: none (uses public RPC). The wallet address is the only input.
 *
 * @param walletAddress - The 0x address to check
 * @param rpcUrl - Optional custom RPC URL (defaults to Base Sepolia public RPC)
 */
export async function getUsdcBalance(
  walletAddress: Address,
  rpcUrl?: string
): Promise<BalanceResult> {
  const client = createPublicClient({
    chain: baseSepolia,
    transport: http(rpcUrl),
  });

  const [rawBalance, decimals] = await Promise.all([
    client.readContract({
      address: USDC_BASE_SEPOLIA,
      abi: ERC20_ABI,
      functionName: "balanceOf",
      args: [walletAddress],
    }),
    client.readContract({
      address: USDC_BASE_SEPOLIA,
      abi: ERC20_ABI,
      functionName: "decimals",
    }),
  ]);

  const formatted = formatUnits(rawBalance, decimals);

  logger.info(
    { address: walletAddress, usdc: formatted, network: "base-sepolia" },
    "USDC balance"
  );

  return {
    address: walletAddress,
    usdcBalance: formatted,
    usdcRaw: rawBalance,
    decimals,
    network: "eip155:84532",
    usdcContract: USDC_BASE_SEPOLIA,
  };
}
