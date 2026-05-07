export interface PolicyConfig {
  version: number;
  global: {
    daily_limit_usdc: number;
    weekly_limit_usdc: number;
    monthly_limit_usdc: number;
    max_single_tx_usdc: number;
    approval_required_above_usdc: number;
    kill_switch: boolean;
  };
  allowed_endpoints: Array<{
    pattern: string;
    max_per_request_usdc: number;
    daily_limit_usdc: number;
    category: string;
  }>;
  blocked_endpoints: Array<{ pattern: string }>;
  blocked_addresses: Array<{ address: string; reason: string }>;
  alerts: {
    on_policy_fail: boolean;
    on_daily_limit_80pct: boolean;
    on_unknown_endpoint: boolean;
    channels: Array<{ type: string; url?: string }>;
  };
}

export interface PolicyCheckResult {
  allowed: boolean;
  requiresApproval: boolean;
  reason: string;
  checks: string[]; // log: which steps were checked
}
