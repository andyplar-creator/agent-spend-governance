import type { PaymentRail, PaymentResult } from "./interface.js";
import { normalizeEndpoint, type PolicyEngine } from "../policy/engine.js";
import type { PolicyConfig } from "../policy/types.js";
import type { LedgerLogger } from "../ledger/logger.js";
import type { AlertNotifier } from "../alerts/notifier.js";
import type { BudgetTracker } from "../policy/budget-tracker.js";
import type { ApprovalService } from "../approvals/service.js";
import type { ApprovalRecord } from "../approvals/types.js";
import {
  NoCompatibleRailError,
  PolicyDeniedError,
  ApprovalRequiredError,
} from "../errors.js";

/** Map policy deny reason → specific alert type */
function mapDenyAlert(reason: string): string {
  switch (reason) {
    case "kill_switch_active":
      return "KILL_SWITCH_ACTIVATED";
    case "endpoint_not_allowed":
      return "UNKNOWN_ENDPOINT";
    default:
      return "POLICY_DENIED";
  }
}

export class PaymentManager {
  private rails: PaymentRail[] = [];

  constructor(
    private policyEngine: PolicyEngine,
    private policyConfig: PolicyConfig,
    private ledgerLogger: LedgerLogger,
    private alertNotifier: AlertNotifier,
    private budgetTracker: BudgetTracker,
    private approvalService?: ApprovalService
  ) {}

  registerRail(rail: PaymentRail): void {
    this.rails.push(rail);
  }

  async handlePaymentRequired(
    httpResponse: any,
    purpose: string,
    taskId: string,
    costCenter?: string,
    agentId: string = "agent-spend"
  ): Promise<PaymentResult> {
    // 1. Find compatible rail
    const rail = this.rails.find((r) => r.canHandle(httpResponse));
    if (!rail) {
      throw new NoCompatibleRailError();
    }

    // 2. Extract payment request
    const request = rail.extractPaymentRequest(httpResponse);
    const rawEndpoint = request.endpoint;
    request.agentId = agentId;
    request.purpose = purpose;
    request.taskId = taskId;
    if (costCenter) {
      request.costCenter = costCenter;
    }

    // 3. Check policy
    request.endpoint = normalizeEndpoint(request.endpoint);
    const policyResult = this.policyEngine.check(request);

    // Always log policy check to ledger
    const ledgerRowId = this.ledgerLogger.logPolicyCheck(request, policyResult);

    // 4. If denied
    if (!policyResult.allowed && !policyResult.requiresApproval) {
      await this.alertNotifier.send(mapDenyAlert(policyResult.reason), {
        endpoint: request.endpoint,
        amount: request.amount,
        reason: policyResult.reason,
      }, { agentId: request.agentId });
      throw new PolicyDeniedError(policyResult.reason);
    }

    // 5. If approval required
    if (policyResult.requiresApproval) {
      if (this.approvalService) {
        const approval = await this.approvalService.createApprovalRequest({
          agentId: request.agentId,
          endpoint: rawEndpoint,
          normalizedEndpoint: request.endpoint,
          amountUsdc: request.amount,
          recipient: request.recipient,
          network: request.network,
          purpose: request.purpose,
          taskId: request.taskId,
          costCenter: request.costCenter ?? null,
          rawPaymentSpec: request.rawPaymentSpec,
          railName: rail.name,
          policyReason: policyResult.reason,
        });
        throw new ApprovalRequiredError(
          policyResult.reason,
          approval.approvalId
        );
      }

      await this.alertNotifier.send("APPROVAL_REQUIRED", {
        endpoint: request.endpoint,
        amount: request.amount,
        reason: policyResult.reason,
      }, { agentId: request.agentId });
      throw new ApprovalRequiredError(policyResult.reason);
    }

    // 6. Execute payment
    const paymentResult = await this.executePaymentWithRail(rail, request);

    // Update the existing ledger row instead of inserting a duplicate
    this.ledgerLogger.finalizeTransaction(ledgerRowId, paymentResult);

    // 7. Check for budget warning
    if (policyResult.reason === "budget_warning_80pct") {
      await this.alertNotifier.send("BUDGET_WARNING", {
        endpoint: request.endpoint,
        amount: request.amount,
        dailyUtilization: this.budgetTracker.utilization(
          "day",
          this.policyConfig.global.daily_limit_usdc
        ),
      }, { agentId: request.agentId });
    }

    // 8. Return result
    return paymentResult;
  }

  async executeApprovedRequest(approvalId: string): Promise<ApprovalRecord> {
    if (!this.approvalService) {
      throw new ApprovalRequiredError(
        "approval_service_not_configured",
        approvalId
      );
    }

    return this.approvalService.executeApprovedRequest(
      approvalId,
      async (approval) => {
        const rail = this.findRailByName(approval.railName);
        const request = {
          agentId: approval.agentId ?? "agent-spend",
          endpoint: approval.normalizedEndpoint,
          amount: approval.amountUsdc,
          recipient: approval.recipient,
          network: approval.network,
          purpose: approval.purpose ?? "",
          taskId: approval.taskId ?? "",
          costCenter: approval.costCenter ?? undefined,
          rawPaymentSpec: approval.rawPaymentSpec,
        };

        const policyResult = this.policyEngine.check(request);
        if (!policyResult.allowed && !policyResult.requiresApproval) {
          throw new PolicyDeniedError(policyResult.reason);
        }

        const paymentResult = await this.executePaymentWithRail(rail, request);
        this.ledgerLogger.logTransaction(request, paymentResult);
        return paymentResult;
      }
    );
  }

  private findRailByName(name: string): PaymentRail {
    const rail = this.rails.find((candidate) => candidate.name === name);
    if (!rail) {
      throw new NoCompatibleRailError();
    }
    return rail;
  }

  private async executePaymentWithRail(
    rail: PaymentRail,
    request: Parameters<PaymentRail["execute"]>[0]
  ): Promise<PaymentResult> {
    return rail.execute(request);
  }
}
