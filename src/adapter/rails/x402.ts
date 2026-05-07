import pino from "pino";
import { x402Client, x402HTTPClient } from "@x402/core/client";
import { registerExactEvmScheme } from "@x402/evm/exact/client";
import type { CdpEvmWalletProvider } from "@coinbase/agentkit";
import type { PaymentRail, PaymentRequest, PaymentResult } from "../interface.js";

const logger = pino({ name: "agent-spend-x402" });

/** CAIP-2 network identifier (e.g. `eip155:84532`). */
type Caip2Network = `${string}:${string}`;

/** CAIP-2 identifier for Base Sepolia */
const BASE_SEPOLIA_CAIP2: Caip2Network = "eip155:84532";

/**
 * Adapt CdpEvmWalletProvider to the ClientEvmSigner interface
 * expected by @x402/evm.
 */
function createEvmSigner(wallet: CdpEvmWalletProvider) {
  return {
    get address() {
      return wallet.getAddress() as `0x${string}`;
    },
    async signTypedData(message: {
      domain: Record<string, unknown>;
      types: Record<string, unknown>;
      primaryType: string;
      message: Record<string, unknown>;
    }) {
      return wallet.signTypedData(message as any);
    },
  };
}

export interface X402RailConfig {
  wallet: CdpEvmWalletProvider;
  network?: Caip2Network;
}

/**
 * x402 v2 Payment Rail.
 *
 * Handles real HTTP 402 responses with PAYMENT-REQUIRED header,
 * creates signed payment via CDP wallet, retries with PAYMENT-SIGNATURE.
 *
 * Protocol headers (v2):
 *   - PAYMENT-REQUIRED: server → client (payment requirements)
 *   - PAYMENT-SIGNATURE: client → server (signed payment)
 *   - PAYMENT-RESPONSE: server → client (settlement confirmation)
 */
export class X402Rail implements PaymentRail {
  name = "x402";
  private httpClient: x402HTTPClient;
  private network: Caip2Network;

  constructor(config: X402RailConfig) {
    this.network = config.network ?? BASE_SEPOLIA_CAIP2;

    const client = new x402Client();
    const signer = createEvmSigner(config.wallet);

    registerExactEvmScheme(client, {
      signer,
      networks: [this.network],
    });

    this.httpClient = new x402HTTPClient(client);

    logger.info(
      { network: this.network, wallet: config.wallet.getAddress() },
      "x402 v2 rail initialized"
    );
  }

  /**
   * Detect a real 402 with PAYMENT-REQUIRED header (x402 v2).
   * Also accepts responses with payment requirements in the body
   * that are NOT mock responses.
   */
  canHandle(httpResponse: any): boolean {
    if (httpResponse?.status !== 402) return false;
    if (httpResponse?.data?.mock === true) return false;

    const hasHeader =
      typeof httpResponse?.headers?.get === "function"
        ? !!httpResponse.headers.get("payment-required")
        : !!(
            httpResponse?.headers?.["payment-required"] ||
            httpResponse?.headers?.["PAYMENT-REQUIRED"]
          );

    const hasBody =
      httpResponse?.data?.accepts !== undefined ||
      httpResponse?.data?.x402Version !== undefined;

    return hasHeader || hasBody;
  }

  /**
   * Extract a PaymentRequest from the 402 response.
   * Parses the PAYMENT-REQUIRED header or body to get payment requirements.
   */
  extractPaymentRequest(httpResponse: any): PaymentRequest {
    const paymentRequired = this.httpClient.getPaymentRequiredResponse(
      (name: string) => {
        if (typeof httpResponse?.headers?.get === "function") {
          return httpResponse.headers.get(name) ?? undefined;
        }
        return httpResponse?.headers?.[name] ?? httpResponse?.headers?.[name.toLowerCase()];
      },
      httpResponse?.data
    );

    const firstRequirement = paymentRequired.accepts[0];
    if (!firstRequirement) {
      throw new Error("No payment requirements in 402 response");
    }

    return {
      agentId: "",
      endpoint: paymentRequired.resource?.url ?? "",
      amount: parseFloat(firstRequirement.amount) / Math.pow(10, 6),
      recipient: firstRequirement.payTo,
      network: firstRequirement.network,
      purpose: "",
      taskId: "",
      rawPaymentSpec: paymentRequired,
    };
  }

  /**
   * Execute x402 v2 payment flow:
   * 1. Create signed PaymentPayload from the payment requirements
   * 2. Encode as PAYMENT-SIGNATURE header
   * 3. Retry original request with the header
   * 4. Parse PAYMENT-RESPONSE for settlement confirmation
   */
  async execute(request: PaymentRequest): Promise<PaymentResult> {
    const paymentRequired = request.rawPaymentSpec as any;

    try {
      // 1. Create payment payload (signs via CDP wallet)
      logger.info(
        { endpoint: request.endpoint, amount: request.amount, recipient: request.recipient },
        "Creating x402 payment payload"
      );

      const paymentPayload = await this.httpClient.createPaymentPayload(paymentRequired);

      // 2. Encode payment into headers
      const paymentHeaders = this.httpClient.encodePaymentSignatureHeader(paymentPayload);

      logger.info(
        { headers: Object.keys(paymentHeaders) },
        "Payment signed, retrying request"
      );

      // 3. Retry original request with payment headers
      const retryUrl = paymentRequired.resource?.url;
      if (!retryUrl) {
        throw new Error("No resource URL in payment requirements for retry");
      }

      const retryResponse = await fetch(retryUrl, {
        method: paymentRequired.resource?.method ?? "GET",
        headers: {
          ...paymentHeaders,
          "Content-Type": "application/json",
        },
      });

      if (!retryResponse.ok && retryResponse.status !== 200) {
        const errorBody = await retryResponse.text().catch(() => "");
        throw new Error(
          `Payment retry failed: HTTP ${retryResponse.status} — ${errorBody}`
        );
      }

      // 4. Parse settlement from PAYMENT-RESPONSE header
      let txHash: string | undefined;
      let receipt: unknown;

      try {
        const settleResponse = this.httpClient.getPaymentSettleResponse(
          (name: string) => retryResponse.headers.get(name) ?? undefined
        );

        txHash = settleResponse.transaction;
        receipt = settleResponse;

        logger.info(
          { txHash, success: settleResponse.success, network: settleResponse.network },
          "x402 payment settled"
        );
      } catch {
        // Settlement header may not be present for all responses;
        // payment may still have succeeded
        logger.warn("No PAYMENT-RESPONSE header — settlement unconfirmed");
      }

      return {
        success: true,
        txHash,
        rail: "x402",
        receipt,
      };
    } catch (err: any) {
      logger.error({ error: err.message }, "x402 payment failed");
      return {
        success: false,
        rail: "x402",
        error: err.message,
      };
    }
  }
}
