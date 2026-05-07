import pino from "pino";
import { randomUUID } from "node:crypto";
import type { PaymentResult } from "../adapter/interface.js";
import type { AlertNotifier } from "../alerts/notifier.js";
import {
  ApprovalNotFoundError,
  ApprovalStateError,
} from "../errors.js";
import type {
  ApprovalDecisionInput,
  ApprovalExecutionResult,
  ApprovalRecord,
  CreateApprovalRequestInput,
} from "./types.js";
import type { ApprovalQueries } from "./queries.js";
import type { ApprovalStore } from "./store.js";

const logger = pino({ name: "agent-spend-approvals" });

function sqliteNow(): string {
  return new Date().toISOString().replace("T", " ").replace("Z", "");
}

function addMinutes(timestamp: string, minutes: number): string {
  const date = new Date(timestamp.replace(" ", "T") + "Z");
  date.setUTCMinutes(date.getUTCMinutes() + minutes);
  return date.toISOString().replace("T", " ").replace("Z", "");
}

export interface ApprovalServiceOptions {
  defaultTtlMinutes?: number;
}

export class ApprovalService {
  private readonly defaultTtlMinutes: number;

  constructor(
    private store: ApprovalStore,
    private queries: ApprovalQueries,
    private alertNotifier: AlertNotifier,
    options: ApprovalServiceOptions = {}
  ) {
    this.defaultTtlMinutes = options.defaultTtlMinutes ?? 60;
  }

  async createApprovalRequest(
    input: CreateApprovalRequestInput
  ): Promise<ApprovalRecord> {
    const now = sqliteNow();
    const record: ApprovalRecord = {
      approvalId: `apr_${randomUUID()}`,
      status: "pending",
      agentId: input.agentId,
      endpoint: input.endpoint,
      normalizedEndpoint: input.normalizedEndpoint,
      amountUsdc: input.amountUsdc,
      recipient: input.recipient,
      network: input.network,
      purpose: input.purpose,
      taskId: input.taskId,
      costCenter: input.costCenter,
      rawPaymentSpec: input.rawPaymentSpec,
      railName: input.railName,
      policyReason: input.policyReason,
      requestedAt: now,
      decidedAt: null,
      expiresAt: addMinutes(now, this.defaultTtlMinutes),
      decisionBy: null,
      decisionNote: null,
      executionTxHash: null,
      executionStatus: null,
      createdAt: now,
      updatedAt: now,
    };

    this.store.insert(record);

    await this.alertNotifier.send("APPROVAL_REQUIRED", {
      approvalId: record.approvalId,
      endpoint: record.normalizedEndpoint,
      amount: record.amountUsdc,
      reason: record.policyReason,
      expiresAt: record.expiresAt,
    }, { agentId: record.agentId ?? undefined });

    return this.requireApproval(record.approvalId);
  }

  async approveRequest(
    approvalId: string,
    input: ApprovalDecisionInput = {}
  ): Promise<ApprovalRecord> {
    const record = this.requirePendingApproval(approvalId);
    this.store.updateStatus(approvalId, {
      status: "approved",
      decidedAt: sqliteNow(),
      decisionBy: input.decisionBy ?? "local-admin",
      decisionNote: input.decisionNote ?? null,
    });

    await this.alertNotifier.send("APPROVAL_APPROVED", {
      approvalId,
      endpoint: record.normalizedEndpoint,
      amount: record.amountUsdc,
    }, { agentId: record.agentId ?? undefined });

    return this.requireApproval(approvalId);
  }

  async rejectRequest(
    approvalId: string,
    input: ApprovalDecisionInput = {}
  ): Promise<ApprovalRecord> {
    const record = this.requirePendingApproval(approvalId);
    this.store.updateStatus(approvalId, {
      status: "rejected",
      decidedAt: sqliteNow(),
      decisionBy: input.decisionBy ?? "local-admin",
      decisionNote: input.decisionNote ?? null,
    });

    await this.alertNotifier.send("APPROVAL_REJECTED", {
      approvalId,
      endpoint: record.normalizedEndpoint,
      amount: record.amountUsdc,
    }, { agentId: record.agentId ?? undefined });

    return this.requireApproval(approvalId);
  }

  async expireRequest(
    approvalId: string,
    note: string | null = null
  ): Promise<ApprovalRecord> {
    const record = this.requireApproval(approvalId);
    if (record.status === "executed" || record.status === "execution_failed") {
      throw new ApprovalStateError(
        approvalId,
        `cannot expire request in status ${record.status}`
      );
    }

    this.store.updateStatus(approvalId, {
      status: "expired",
      decidedAt: sqliteNow(),
      decisionBy: "system",
      decisionNote: note ?? "request expired",
    });

    await this.alertNotifier.send("APPROVAL_EXPIRED", {
      approvalId,
      endpoint: record.normalizedEndpoint,
      amount: record.amountUsdc,
    }, { agentId: record.agentId ?? undefined });

    return this.requireApproval(approvalId);
  }

  async executeApprovedRequest(
    approvalId: string,
    executor: (record: ApprovalRecord) => Promise<PaymentResult>
  ): Promise<ApprovalRecord> {
    const record = this.requireApproval(approvalId);
    if (this.isExpired(record)) {
      return this.expireRequest(approvalId, "request expired before execution");
    }

    if (record.status === "executed") {
      throw new ApprovalStateError(approvalId, "request already executed");
    }
    if (record.status === "execution_failed") {
      throw new ApprovalStateError(
        approvalId,
        "request already attempted and marked execution_failed"
      );
    }
    if (record.status !== "approved") {
      throw new ApprovalStateError(
        approvalId,
        `request is not approved (current status: ${record.status})`
      );
    }

    try {
      const paymentResult = await executor(record);
      if (!paymentResult.success) {
        throw new Error(paymentResult.error ?? "payment execution failed");
      }

      this.store.updateStatus(approvalId, {
        status: "executed",
        decidedAt: sqliteNow(),
        executionTxHash: paymentResult.txHash ?? null,
        executionStatus: "succeeded",
      });

      await this.alertNotifier.send("APPROVAL_EXECUTED", {
        approvalId,
        txHash: paymentResult.txHash ?? null,
        endpoint: record.normalizedEndpoint,
        amount: record.amountUsdc,
      }, { agentId: record.agentId ?? undefined });
    } catch (err: any) {
      logger.warn(
        { approvalId, error: err.message },
        "Approved request execution failed"
      );
      this.store.updateStatus(approvalId, {
        status: "execution_failed",
        decidedAt: sqliteNow(),
        executionStatus: err.message,
      });
      throw err;
    }

    return this.requireApproval(approvalId);
  }

  private requireApproval(approvalId: string): ApprovalRecord {
    const record = this.queries.getByApprovalId(approvalId);
    if (!record) {
      throw new ApprovalNotFoundError(approvalId);
    }
    return record;
  }

  private requirePendingApproval(approvalId: string): ApprovalRecord {
    const record = this.requireApproval(approvalId);
    if (this.isExpired(record)) {
      throw new ApprovalStateError(approvalId, "request already expired");
    }
    if (record.status !== "pending") {
      throw new ApprovalStateError(
        approvalId,
        `request is not pending (current status: ${record.status})`
      );
    }
    return record;
  }

  private isExpired(record: ApprovalRecord): boolean {
    return new Date(record.expiresAt.replace(" ", "T") + "Z").getTime() <=
      Date.now() && (record.status === "pending" || record.status === "approved");
  }
}
