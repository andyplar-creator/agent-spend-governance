import type { PaymentRequest } from "../adapter/interface.js";
import type { PolicyConfig, PolicyCheckResult } from "./types.js";
import type { BudgetTracker } from "./budget-tracker.js";

/**
 * Simple glob matching: converts pattern with * wildcards to match strings.
 * Pattern "api.example.com/*" matches "api.example.com/data/v1".
 * Pattern "*.gambling.*" matches "www.gambling.com".
 */
function globMatch(pattern: string, value: string): boolean {
  const escaped = pattern
    .replace(/[.+^${}()|[\]\\]/g, "\\$&")
    .replace(/\*/g, ".*");
  return new RegExp(`^${escaped}$`).test(value);
}

/**
 * Normalize endpoints for policy matching.
 * Canonical form: host[:port] + pathname, without scheme, query, or hash.
 */
export function normalizeEndpoint(endpoint: string): string {
  const trimmed = endpoint.trim();
  if (!trimmed) return trimmed;

  const hasHttpScheme = /^https?:\/\//i.test(trimmed);
  if (hasHttpScheme) {
    try {
      const parsed = new URL(trimmed);
      return `${parsed.host.toLowerCase()}${parsed.pathname || "/"}`;
    } catch {
      return trimmed.split(/[?#]/, 1)[0] ?? trimmed;
    }
  }

  return trimmed.split(/[?#]/, 1)[0] ?? trimmed;
}

export class PolicyEngine {
  constructor(
    private config: PolicyConfig,
    private budgetTracker: BudgetTracker
  ) {}

  check(request: PaymentRequest): PolicyCheckResult {
    const checks: string[] = [];
    const normalizedEndpoint = normalizeEndpoint(request.endpoint);

    // 1. Kill switch
    checks.push("kill_switch");
    if (this.config.global.kill_switch) {
      return {
        allowed: false,
        requiresApproval: false,
        reason: "kill_switch_active",
        checks,
      };
    }

    // 2. Blocked endpoints
    checks.push("blocked_endpoints");
    for (const blocked of this.config.blocked_endpoints) {
      if (globMatch(blocked.pattern, normalizedEndpoint)) {
        return {
          allowed: false,
          requiresApproval: false,
          reason: "endpoint_blocked",
          checks,
        };
      }
    }

    // 3. Blocked addresses
    checks.push("blocked_addresses");
    for (const blocked of this.config.blocked_addresses) {
      if (
        request.recipient.toLowerCase() === blocked.address.toLowerCase()
      ) {
        return {
          allowed: false,
          requiresApproval: false,
          reason: "address_blocked",
          checks,
        };
      }
    }

    // 4. Max single tx
    checks.push("max_single_tx");
    if (request.amount > this.config.global.max_single_tx_usdc) {
      return {
        allowed: false,
        requiresApproval: false,
        reason: "exceeds_max_single_tx",
        checks,
      };
    }

    // 5. Endpoint must be in allowed list
    checks.push("allowed_endpoints");
    const matchedEndpoint = this.config.allowed_endpoints.find((ep) =>
      globMatch(ep.pattern, normalizedEndpoint)
    );
    if (!matchedEndpoint) {
      return {
        allowed: false,
        requiresApproval: false,
        reason: "endpoint_not_allowed",
        checks,
      };
    }

    // 6. Per-endpoint max per request
    checks.push("endpoint_max_per_request");
    if (request.amount > matchedEndpoint.max_per_request_usdc) {
      return {
        allowed: false,
        requiresApproval: false,
        reason: "exceeds_endpoint_max",
        checks,
      };
    }

    // 7. Endpoint daily limit
    checks.push("endpoint_daily_limit");
    const endpointSpentToday = this.budgetTracker.getSpentForEndpoint(
      matchedEndpoint.pattern,
      "day"
    );
    if (endpointSpentToday + request.amount > matchedEndpoint.daily_limit_usdc) {
      return {
        allowed: false,
        requiresApproval: false,
        reason: "endpoint_daily_limit",
        checks,
      };
    }

    // 8. Global daily limit
    checks.push("global_daily_limit");
    if (
      this.budgetTracker.wouldExceed(
        request.amount,
        "day",
        this.config.global.daily_limit_usdc
      )
    ) {
      return {
        allowed: false,
        requiresApproval: false,
        reason: "global_daily_limit",
        checks,
      };
    }

    // 9. Global weekly limit
    checks.push("global_weekly_limit");
    if (
      this.budgetTracker.wouldExceed(
        request.amount,
        "week",
        this.config.global.weekly_limit_usdc
      )
    ) {
      return {
        allowed: false,
        requiresApproval: false,
        reason: "global_weekly_limit",
        checks,
      };
    }

    // 10. Global monthly limit
    checks.push("global_monthly_limit");
    if (
      this.budgetTracker.wouldExceed(
        request.amount,
        "month",
        this.config.global.monthly_limit_usdc
      )
    ) {
      return {
        allowed: false,
        requiresApproval: false,
        reason: "global_monthly_limit",
        checks,
      };
    }

    // 11. Approval required above threshold
    checks.push("approval_threshold");
    if (request.amount > this.config.global.approval_required_above_usdc) {
      return {
        allowed: false,
        requiresApproval: true,
        reason: "approval_required",
        checks,
      };
    }

    // 12. Budget warning at 80%
    checks.push("budget_warning_check");
    const dailyUtilization = this.budgetTracker.utilization(
      "day",
      this.config.global.daily_limit_usdc
    );
    if (dailyUtilization >= 0.8) {
      return {
        allowed: true,
        requiresApproval: false,
        reason: "budget_warning_80pct",
        checks,
      };
    }

    // 13. All OK
    checks.push("all_passed");
    return {
      allowed: true,
      requiresApproval: false,
      reason: "allowed",
      checks,
    };
  }
}
