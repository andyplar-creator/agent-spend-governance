export interface PaymentRequest {
  agentId: string; // orchestrator / agent identifier
  endpoint: string;
  amount: number; // USDC, float (e.g. 0.01)
  recipient: string; // recipient address
  network: string; // "base-sepolia" | "base-mainnet" | "mock"
  purpose: string; // what the agent is buying (category)
  taskId: string; // agent task ID
  costCenter?: string; // optional cost center
  rawPaymentSpec: unknown; // raw data from 402 response
}

export interface PaymentResult {
  success: boolean;
  txHash?: string;
  rail: string; // "x402" | "mpp" | "mock"
  receipt?: unknown;
  error?: string;
}

export interface PaymentRail {
  name: string;
  canHandle(httpResponse: any): boolean;
  extractPaymentRequest(httpResponse: any): PaymentRequest;
  execute(request: PaymentRequest): Promise<PaymentResult>;
}
