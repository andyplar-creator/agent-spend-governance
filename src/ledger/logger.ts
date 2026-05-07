import type { PaymentRequest, PaymentResult } from "../adapter/interface.js";
import type { PolicyCheckResult } from "../policy/types.js";
import type { TransactionRecord } from "./types.js";
import type { LedgerStore } from "./store.js";

/** Format date as SQLite-compatible datetime string */
function sqliteNow(): string {
  return new Date().toISOString().replace("T", " ").replace("Z", "");
}

export class LedgerLogger {
  constructor(private store: LedgerStore) {}

  logPolicyCheck(
    request: PaymentRequest,
    policyResult: PolicyCheckResult
  ): number {
    const status: TransactionRecord["status"] = policyResult.allowed
      ? "pending"
      : policyResult.requiresApproval
        ? "approval_pending"
        : "failed";

    const policyResultValue: TransactionRecord["policyResult"] =
      policyResult.allowed
        ? "allowed"
        : policyResult.requiresApproval
          ? "approval_required"
          : "denied";

    const record: TransactionRecord = {
      txHash: null,
      rail: "pending",
      direction: "outgoing",
      agentId: request.agentId,
      counterparty: request.recipient,
      amountUsdc: request.amount,
      network: request.network,
      endpoint: request.endpoint,
      purpose: request.purpose,
      taskId: request.taskId,
      costCenter: request.costCenter ?? null,
      policyResult: policyResultValue,
      policyReason: policyResult.reason,
      status,
      receiptData: null,
      createdAt: sqliteNow(),
      confirmedAt: null,
    };

    return this.store.insert(record);
  }

  /**
   * Insert a fully-formed confirmed/failed transaction row.
   * Used for seeding test data and external imports — the normal
   * runtime path uses logPolicyCheck → finalizeTransaction.
   */
  logTransaction(
    request: PaymentRequest,
    paymentResult: PaymentResult
  ): number {
    const record: TransactionRecord = {
      txHash: paymentResult.txHash ?? null,
      rail: paymentResult.rail,
      direction: "outgoing",
      agentId: request.agentId,
      counterparty: request.recipient,
      amountUsdc: request.amount,
      network: request.network,
      endpoint: request.endpoint,
      purpose: request.purpose,
      taskId: request.taskId,
      costCenter: request.costCenter ?? null,
      policyResult: "allowed",
      policyReason: null,
      status: paymentResult.success ? "confirmed" : "failed",
      receiptData: paymentResult.receipt
        ? JSON.stringify(paymentResult.receipt)
        : null,
      createdAt: sqliteNow(),
      confirmedAt: paymentResult.success ? sqliteNow() : null,
    };

    return this.store.insert(record);
  }

  /**
   * Update an existing ledger row (created by logPolicyCheck) with the
   * payment result — rail, txHash, status, receipt.  This avoids a
   * duplicate row on the ALLOW path.
   */
  finalizeTransaction(
    rowId: number,
    paymentResult: PaymentResult
  ): void {
    this.store.finalizeRow(rowId, {
      txHash: paymentResult.txHash ?? null,
      rail: paymentResult.rail,
      status: paymentResult.success ? "confirmed" : "failed",
      receiptData: paymentResult.receipt
        ? JSON.stringify(paymentResult.receipt)
        : null,
      confirmedAt: paymentResult.success ? sqliteNow() : null,
    });
  }
}
