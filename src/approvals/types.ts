import type { PaymentRequest } from "../adapter/interface.js";

export type ApprovalStatus =
  | "pending"
  | "approved"
  | "rejected"
  | "expired"
  | "executed"
  | "execution_failed";

export interface ApprovalRecord {
  id?: number;
  approvalId: string;
  status: ApprovalStatus;
  agentId: string | null;
  endpoint: string;
  normalizedEndpoint: string;
  amountUsdc: number;
  recipient: string;
  network: string;
  purpose: string | null;
  taskId: string | null;
  costCenter: string | null;
  rawPaymentSpec: unknown;
  railName: string;
  policyReason: string;
  requestedAt: string;
  decidedAt: string | null;
  expiresAt: string;
  decisionBy: string | null;
  decisionNote: string | null;
  executionTxHash: string | null;
  executionStatus: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CreateApprovalRequestInput {
  agentId: string | null;
  endpoint: string;
  normalizedEndpoint: string;
  amountUsdc: number;
  recipient: string;
  network: string;
  purpose: string | null;
  taskId: string | null;
  costCenter: string | null;
  rawPaymentSpec: unknown;
  railName: string;
  policyReason: string;
}

export interface ApprovalDecisionInput {
  decisionBy?: string | null;
  decisionNote?: string | null;
}

export interface ApprovalStatusCounts {
  pending: number;
  approved: number;
  rejected: number;
  expired: number;
  executed: number;
  execution_failed: number;
}

export interface ApprovalExecutionResult {
  txHash: string | null;
  executionStatus: string;
}

export type ApprovalPaymentRequest = PaymentRequest;
