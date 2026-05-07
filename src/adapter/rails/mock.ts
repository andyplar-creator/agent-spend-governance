import type {
  PaymentRail,
  PaymentRequest,
  PaymentResult,
} from "../interface.js";

export class MockRail implements PaymentRail {
  name = "mock";

  canHandle(httpResponse: any): boolean {
    return (
      httpResponse?.status === 402 && httpResponse?.data?.mock === true
    );
  }

  extractPaymentRequest(httpResponse: any): PaymentRequest {
    const data = httpResponse.data;
    return {
      agentId: "",
      endpoint: data.endpoint ?? "",
      amount: data.amount ?? 0,
      recipient: data.recipient ?? "",
      network: "mock",
      purpose: "",
      taskId: "",
      rawPaymentSpec: data,
    };
  }

  async execute(request: PaymentRequest): Promise<PaymentResult> {
    return {
      success: true,
      txHash: `0xMOCK_${Date.now()}`,
      rail: "mock",
      receipt: {
        mock: true,
        amount: request.amount,
        recipient: request.recipient,
        timestamp: new Date().toISOString(),
      },
    };
  }
}
