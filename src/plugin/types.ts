export interface AgentSpendEndpointContext {
  endpointHint?: string;
  normalizedEndpoint?: string;
  method?: string;
}

export interface AgentSpendPurchaseContext {
  agentId: string;
  taskId: string;
  purpose: string;
  costCenter?: string;
  endpointContext?: AgentSpendEndpointContext;
  metadata?: Record<string, unknown>;
}

export type AgentSpendPaymentRequiredInput =
  | {
      paymentRequiredContext: unknown;
      httpResponse?: never;
    }
  | {
      httpResponse: unknown;
      paymentRequiredContext?: never;
    };

export type AgentSpendPurchaseRequest = AgentSpendPurchaseContext &
  AgentSpendPaymentRequiredInput;

export type AgentSpendFailureCode =
  | "invalid_request"
  | "no_compatible_rail"
  | "execution_failed"
  | "internal_error"
  | "approval_not_found"
  | "approval_agent_mismatch"
  | "approval_state_error";

interface AgentSpendResultBase {
  agentId: string;
  taskId: string;
  purpose: string;
  costCenter?: string;
  normalizedEndpoint?: string;
  message?: string;
  metadata?: Record<string, unknown>;
}

export interface AgentSpendPaidResult extends AgentSpendResultBase {
  status: "paid";
  txHash?: string;
  rail: string;
  receipt?: unknown;
}

export interface AgentSpendDeniedResult extends AgentSpendResultBase {
  status: "denied";
  reason: string;
  policyReason: string;
}

export interface AgentSpendApprovalRequiredResult extends AgentSpendResultBase {
  status: "approval_required";
  approvalRequestId: string;
  approvalStatus: "pending";
  policyReason: string;
}

export interface AgentSpendFailedResult extends AgentSpendResultBase {
  status: "failed";
  code: AgentSpendFailureCode;
  error: string;
  rail?: string;
}

export type AgentSpendPurchaseResult =
  | AgentSpendPaidResult
  | AgentSpendDeniedResult
  | AgentSpendApprovalRequiredResult
  | AgentSpendFailedResult;

export interface AgentSpendPendingApproval {
  approvalRequestId: string;
  agentId: string | null;
  taskId: string | null;
  purpose: string | null;
  costCenter: string | null;
  normalizedEndpoint: string;
  amountUsdc: number;
  status: "pending";
  policyReason: string;
  requestedAt: string;
  expiresAt: string;
}

export interface ExecuteApprovalForAgentInput {
  agentId: string;
  approvalRequestId: string;
}
