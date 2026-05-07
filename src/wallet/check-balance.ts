import pino from "pino";
import { createWalletProvider } from "./provider.js";
import { getUsdcBalance } from "./balance.js";

const logger = pino({ name: "agent-spend-balance-check" });

(async () => {
  try {
    const wallet = await createWalletProvider();
    const address = wallet.getAddress() as `0x${string}`;
    const balance = await getUsdcBalance(address);

    logger.info({
      address: balance.address,
      usdcBalance: balance.usdcBalance,
      network: balance.network,
      usdcContract: balance.usdcContract,
    }, "Wallet balance check complete");
  } catch (err: any) {
    logger.error({ error: err.message }, "Balance check failed");
    process.exit(1);
  }
})();
