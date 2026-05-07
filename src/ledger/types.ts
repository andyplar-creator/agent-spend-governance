export interface TransactionRecord {
  id?: number;
  txHash: string | null;
  rail: string;
  direction: "outgoing" | "incoming";
  agentId: string | null;
  counterparty: string;
  amountUsdc: number;
  network: string;
  endpoint: string | null;
  purpose: string | null;
  taskId: string | null;
  costCenter: string | null;
  policyResult: "allowed" | "denied" | "approval_required";
  policyReason: string | null;
  status: "pending" | "confirmed" | "failed" | "approval_pending";
  receiptData: string | null; // JSON
  createdAt: string;
  confirmedAt: string | null;
}
