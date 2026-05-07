import pino, { type Logger } from "pino";
import type { PaymentManager } from "../adapter/manager.js";
import type { ApprovalQueries } from "../approvals/queries.js";
import type { ApprovalRecord } from "../approvals/types.js";
import {
  ApprovalNotFoundError,
  ApprovalRequiredError,
  ApprovalStateError,
  NoCompatibleRailError,
  PolicyDeniedError,
} from "../errors.js";
import { normalizeEndpoint } from "../policy/engine.js";
import type {
  ExecuteApprovalForAgentInput,
  AgentSpendFailedResult,
  AgentSpendPendingApproval,
  AgentSpendPurchaseRequest,
  AgentSpendPurchaseResult,
} from "./types.js";

type PaymentManagerLike = Pick<
  PaymentManager,
  "handlePaymentRequired" | "executeApprovedRequest"
>;

type ApprovalQueriesLike = Pick<
  ApprovalQueries,
  "getByApprovalId" | "pendingApprovals"
> &
  Partial<Pick<ApprovalQueries, "pendingApprovalsForAgent">>;

export interface AgentSpendPluginDependencies {
  paymentManager: PaymentManagerLike;
  approvalQueries: ApprovalQueriesLike;
  close?: () => void;
  logger?: Logger;
}

export class AgentSpendPlugin {
  private readonly logger: Logger;

  constructor(private readonly dependencies: AgentSpendPluginDependencies) {
    this.logger =
      dependencies.logger ?? pino({ name: "agent-spend-plugin" });
  }

  async requestPurchase(
    request: AgentSpendPurchaseRequest
  ): Promise<AgentSpendPurchaseResult> {
    const paymentContext = this.resolvePaymentContext(request);
    const normalizedEndpoint = this.deriveNormalizedEndpoint(
      request,
      paymentContext
    );

    if (!paymentContext) {
      return this.failedResult(
        request,
        "invalid_request",
        "Missing payment-required context",
        normalizedEndpoint
      );
    }

    try {
      const result =
        await this.dependencies.paymentManager.handlePaymentRequired(
          paymentContext,
          request.purpose,
          request.taskId,
          request.costCenter,
          request.agentId
        );

      if (!result.success) {
        return this.failedResult(
          request,
          "execution_failed",
          result.error ?? "Payment rail execution failed",
          normalizedEndpoint,
          result.rail
        );
      }

      return {
        status: "paid",
        agentId: request.agentId,
        taskId: request.taskId,
        purpose: request.purpose,
        costCenter: request.costCenter,
        normalizedEndpoint,
        txHash: result.txHash,
        rail: result.rail,
        receipt: result.receipt,
        message: result.txHash
          ? "Payment executed successfully"
          : "Payment executed without settlement tx hash",
        metadata: request.metadata,
      };
    } catch (error) {
      return this.mapPurchaseError(error, request, normalizedEndpoint);
    }
  }

  getPendingApprovalsForAgent(
    agentId: string,
    limit: number = 50
  ): AgentSpendPendingApproval[] {
    const records =
      this.dependencies.approvalQueries.pendingApprovalsForAgent?.(
        agentId,
        limit
      ) ??
      this.dependencies.approvalQueries
        .pendingApprovals(Math.max(limit, 50))
        .filter((record) => record.agentId === agentId)
        .slice(0, limit);

    return records.map((record) => ({
      approvalRequestId: record.approvalId,
      agentId: record.agentId,
      taskId: record.taskId,
      purpose: record.purpose,
      costCenter: record.costCenter,
      normalizedEndpoint: record.normalizedEndpoint,
      amountUsdc: record.amountUsdc,
      status: "pending",
      policyReason: record.policyReason,
      requestedAt: record.requestedAt,
      expiresAt: record.expiresAt,
    }));
  }

  async executeApprovalForAgent(
    input: ExecuteApprovalForAgentInput
  ): Promise<AgentSpendPurchaseResult> {
    const approval = this.dependencies.approvalQueries.getByApprovalId(
      input.approvalRequestId
    );

    if (!approval) {
      return this.failedApprovalResult(
        input,
        "approval_not_found",
        `Approval request not found: ${input.approvalRequestId}`
      );
    }

    if (approval.agentId && approval.agentId !== input.agentId) {
      return this.failedApprovalResult(
        input,
        "approval_agent_mismatch",
        `Approval ${input.approvalRequestId} does not belong to agent ${input.agentId}`,
        approval
      );
    }

    try {
      const executed =
        await this.dependencies.paymentManager.executeApprovedRequest(
          input.approvalRequestId
        );

      if (executed.status !== "executed") {
        return this.failedApprovalResult(
          input,
          "approval_state_error",
          `Approval ${input.approvalRequestId} ended in unexpected status ${executed.status}`,
          executed
        );
      }

      return {
        status: "paid",
        agentId: input.agentId,
        taskId: executed.taskId ?? "",
        purpose: executed.purpose ?? "",
        costCenter: executed.costCenter ?? undefined,
        normalizedEndpoint: executed.normalizedEndpoint,
        txHash: executed.executionTxHash ?? undefined,
        rail: executed.railName,
        message: "Approved payment executed successfully",
      };
    } catch (error) {
      return this.mapApprovalExecutionError(error, input, approval);
    }
  }

  close(): void {
    this.dependencies.close?.();
  }

  private resolvePaymentContext(request: AgentSpendPurchaseRequest): unknown {
    if ("paymentRequiredContext" in request) {
      return request.paymentRequiredContext;
    }
    return request.httpResponse;
  }

  private deriveNormalizedEndpoint(
    request: Pick<AgentSpendPurchaseRequest, "endpointContext">,
    paymentContext: unknown
  ): string | undefined {
    const fromRequest =
      request.endpointContext?.normalizedEndpoint ??
      request.endpointContext?.endpointHint;
    if (fromRequest) {
      return normalizeEndpoint(fromRequest);
    }

    const maybeContext = paymentContext as
      | {
          data?: {
            endpoint?: string;
            resource?: { url?: string };
          };
        }
      | undefined;

    const rawEndpoint =
      maybeContext?.data?.endpoint ?? maybeContext?.data?.resource?.url;
    return rawEndpoint ? normalizeEndpoint(rawEndpoint) : undefined;
  }

  private mapPurchaseError(
    error: unknown,
    request: AgentSpendPurchaseRequest,
    normalizedEndpoint?: string
  ): AgentSpendPurchaseResult {
    if (error instanceof PolicyDeniedError) {
      return {
        status: "denied",
        agentId: request.agentId,
        taskId: request.taskId,
        purpose: request.purpose,
        costCenter: request.costCenter,
        normalizedEndpoint,
        reason: error.reason,
        policyReason: error.reason,
        message: error.message,
        metadata: request.metadata,
      };
    }

    if (error instanceof ApprovalRequiredError) {
      return {
        status: "approval_required",
        agentId: request.agentId,
        taskId: request.taskId,
        purpose: request.purpose,
        costCenter: request.costCenter,
        normalizedEndpoint,
        approvalRequestId: error.approvalId ?? "unknown",
        approvalStatus: "pending",
        policyReason: error.reason,
        message: error.message,
        metadata: request.metadata,
      };
    }

    if (error instanceof NoCompatibleRailError) {
      return this.failedResult(
        request,
        "no_compatible_rail",
        error.message,
        normalizedEndpoint
      );
    }

    const message = error instanceof Error ? error.message : "Unexpected error";
    this.logger.error(
      {
        agentId: request.agentId,
        taskId: request.taskId,
        error: message,
      },
      "Purchase request failed"
    );
    return this.failedResult(
      request,
      "internal_error",
      message,
      normalizedEndpoint
    );
  }

  private mapApprovalExecutionError(
    error: unknown,
    input: ExecuteApprovalForAgentInput,
    approval: ApprovalRecord
  ): AgentSpendPurchaseResult {
    if (error instanceof PolicyDeniedError) {
      return {
        status: "denied",
        agentId: input.agentId,
        taskId: approval.taskId ?? "",
        purpose: approval.purpose ?? "",
        costCenter: approval.costCenter ?? undefined,
        normalizedEndpoint: approval.normalizedEndpoint,
        reason: error.reason,
        policyReason: error.reason,
        message: error.message,
      };
    }

    if (error instanceof ApprovalRequiredError) {
      return {
        status: "approval_required",
        agentId: input.agentId,
        taskId: approval.taskId ?? "",
        purpose: approval.purpose ?? "",
        costCenter: approval.costCenter ?? undefined,
        normalizedEndpoint: approval.normalizedEndpoint,
        approvalRequestId: approval.approvalId,
        approvalStatus: "pending",
        policyReason: error.reason,
        message: error.message,
      };
    }

    if (error instanceof ApprovalNotFoundError) {
      return this.failedApprovalResult(
        input,
        "approval_not_found",
        error.message,
        approval
      );
    }

    if (error instanceof ApprovalStateError) {
      return this.failedApprovalResult(
        input,
        "approval_state_error",
        error.message,
        approval
      );
    }

    if (error instanceof NoCompatibleRailError) {
      return this.failedApprovalResult(
        input,
        "no_compatible_rail",
        error.message,
        approval
      );
    }

    const message = error instanceof Error ? error.message : "Unexpected error";
    this.logger.error(
      {
        agentId: input.agentId,
        approvalRequestId: input.approvalRequestId,
        error: message,
      },
      "Approved purchase execution failed"
    );
    return this.failedApprovalResult(
      input,
      "internal_error",
      message,
      approval
    );
  }

  private failedResult(
    request: Pick<
      AgentSpendPurchaseRequest,
      "agentId" | "taskId" | "purpose" | "costCenter" | "metadata"
    >,
    code: AgentSpendFailedResult["code"],
    error: string,
    normalizedEndpoint?: string,
    rail?: string
  ): AgentSpendFailedResult {
    return {
      status: "failed",
      agentId: request.agentId,
      taskId: request.taskId,
      purpose: request.purpose,
      costCenter: request.costCenter,
      normalizedEndpoint,
      code,
      error,
      rail,
      metadata: request.metadata,
    };
  }

  private failedApprovalResult(
    input: ExecuteApprovalForAgentInput,
    code: AgentSpendFailedResult["code"],
    error: string,
    approval?: ApprovalRecord
  ): AgentSpendFailedResult {
    return {
      status: "failed",
      agentId: input.agentId,
      taskId: approval?.taskId ?? "",
      purpose: approval?.purpose ?? "",
      costCenter: approval?.costCenter ?? undefined,
      normalizedEndpoint: approval?.normalizedEndpoint,
      code,
      error,
      rail: approval?.railName,
    };
  }
}
