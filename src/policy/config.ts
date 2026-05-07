import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parse as parseYaml } from "yaml";
import { z } from "zod";
import type { PolicyConfig } from "./types.js";

const PolicyConfigSchema = z.object({
  version: z.number(),
  global: z.object({
    daily_limit_usdc: z.number().nonnegative(),
    weekly_limit_usdc: z.number().nonnegative(),
    monthly_limit_usdc: z.number().nonnegative(),
    max_single_tx_usdc: z.number().nonnegative(),
    approval_required_above_usdc: z.number().nonnegative(),
    kill_switch: z.boolean(),
  }),
  allowed_endpoints: z.array(
    z.object({
      pattern: z.string(),
      max_per_request_usdc: z.number().nonnegative(),
      daily_limit_usdc: z.number().nonnegative(),
      category: z.string(),
    })
  ),
  blocked_endpoints: z.array(z.object({ pattern: z.string() })),
  blocked_addresses: z.array(
    z.object({ address: z.string(), reason: z.string() })
  ),
  alerts: z.object({
    on_policy_fail: z.boolean(),
    on_daily_limit_80pct: z.boolean(),
    on_unknown_endpoint: z.boolean(),
    channels: z.array(
      z.object({ type: z.string(), url: z.string().optional() })
    ),
  }),
});

export function loadPolicyConfig(
  path?: string
): PolicyConfig {
  const configPath = path ?? resolve(process.cwd(), "config", "policy.yaml");
  const raw = readFileSync(configPath, "utf-8");
  const parsed = parseYaml(raw);
  const result = PolicyConfigSchema.safeParse(parsed);

  if (!result.success) {
    const issues = result.error.issues
      .map((i) => `  - ${i.path.join(".")}: ${i.message}`)
      .join("\n");
    throw new Error(`Invalid policy config at ${configPath}:\n${issues}`);
  }

  return result.data as PolicyConfig;
}
