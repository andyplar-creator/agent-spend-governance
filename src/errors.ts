export class PolicyDeniedError extends Error {
  constructor(public reason: string) {
    super(`Policy denied: ${reason}`);
    this.name = "PolicyDeniedError";
  }
}

export class NoCompatibleRailError extends Error {
  constructor() {
    super("No compatible payment rail found for this response");
    this.name = "NoCompatibleRailError";
  }
}

export class ApprovalRequiredError extends Error {
  constructor(
    public reason: string,
    public approvalId?: string
  ) {
    super(
      approvalId
        ? `Approval required: ${reason} (approvalId=${approvalId})`
        : `Approval required: ${reason}`
    );
    this.name = "ApprovalRequiredError";
  }
}

export class ApprovalNotFoundError extends Error {
  constructor(public approvalId: string) {
    super(`Approval request not found: ${approvalId}`);
    this.name = "ApprovalNotFoundError";
  }
}

export class ApprovalStateError extends Error {
  constructor(
    public approvalId: string,
    message: string
  ) {
    super(`Approval request ${approvalId}: ${message}`);
    this.name = "ApprovalStateError";
  }
}

export class BudgetExceededError extends Error {
  constructor(public reason: string) {
    super(`Budget exceeded: ${reason}`);
    this.name = "BudgetExceededError";
  }
}
