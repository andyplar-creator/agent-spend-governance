import express from "express";
import pino from "pino";
import { paymentMiddlewareFromConfig } from "@x402/express";
import { registerExactEvmScheme } from "@x402/evm/exact/server";
import { HTTPFacilitatorClient, x402ResourceServer } from "@x402/core/server";
import type { Address } from "viem";

const logger = pino({ name: "agent-spend-test-seller" });

const PORT = parseInt(process.env["SELLER_PORT"] ?? "3402", 10);

/**
 * Seller address — receives USDC payments.
 * Override with SELLER_ADDRESS env var.
 * Default: a test-only address (replace with your own for real testing).
 */
const SELLER_ADDRESS = (process.env["SELLER_ADDRESS"] ??
  "0x0000000000000000000000000000000000000001") as Address;

/** CAIP-2 network identifier (e.g. `eip155:84532`). */
type Caip2Network = `${string}:${string}`;

/** CAIP-2 network identifier for Base Sepolia */
const NETWORK: Caip2Network = (process.env["SELLER_NETWORK"] ?? "eip155:84532") as Caip2Network;

/** USDC on Base Sepolia */
const USDC_ASSET = "0x036CbD53842c5426634e7929541eC2318f3dCF7e";

const app = express();
app.use(express.json());

/**
 * x402 v2 payment middleware via @x402/express.
 *
 * Route config uses v2 pattern:
 *   - accepts.scheme = "exact"
 *   - accepts.network = CAIP-2 identifier (eip155:84532)
 *   - accepts.payTo = seller address
 *   - accepts.price = dollar amount string
 *
 * Facilitator: defaults to https://x402.org/facilitator (public testnet).
 * Headers: PAYMENT-REQUIRED / PAYMENT-SIGNATURE / PAYMENT-RESPONSE.
 */
app.use(
  paymentMiddlewareFromConfig(
    {
      "GET /api/data": {
        accepts: {
          scheme: "exact",
          network: NETWORK,
          payTo: SELLER_ADDRESS,
          price: "$0.01",
          maxTimeoutSeconds: 300,
        },
        description: "Test data endpoint",
        mimeType: "application/json",
      },
      "GET /api/premium": {
        accepts: {
          scheme: "exact",
          network: NETWORK,
          payTo: SELLER_ADDRESS,
          price: "$0.05",
          maxTimeoutSeconds: 300,
        },
        description: "Premium data endpoint",
        mimeType: "application/json",
      },
    },
    new HTTPFacilitatorClient(), // default: https://x402.org/facilitator
    [
      {
        network: NETWORK,
        server: new (
          await import("@x402/evm/exact/server")
        ).ExactEvmScheme(),
      },
    ]
  )
);

// Protected routes — only reachable after x402 payment
app.get("/api/data", (_req, res) => {
  res.json({
    success: true,
    data: {
      message: "Hello from agent-spend-governance test seller!",
      timestamp: new Date().toISOString(),
      price: "0.01 USDC",
    },
  });
});

app.get("/api/premium", (_req, res) => {
  res.json({
    success: true,
    data: {
      message: "Premium data unlocked!",
      timestamp: new Date().toISOString(),
      price: "0.05 USDC",
    },
  });
});

// Health check (free)
app.get("/health", (_req, res) => {
  res.json({
    status: "ok",
    seller: SELLER_ADDRESS,
    network: NETWORK,
    usdcAsset: USDC_ASSET,
    protocol: "x402-v2",
  });
});

app.listen(PORT, () => {
  logger.info(
    {
      port: PORT,
      seller: SELLER_ADDRESS,
      network: NETWORK,
      protocol: "x402-v2",
      endpoints: [
        `GET /api/data    — 0.01 USDC (scheme=exact, network=${NETWORK})`,
        `GET /api/premium  — 0.05 USDC (scheme=exact, network=${NETWORK})`,
        `GET /health       — free`,
      ],
    },
    `Test seller listening on http://localhost:${PORT}`
  );
});

export { app };
