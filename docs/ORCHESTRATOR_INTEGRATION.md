# Orchestrator Integration

## Purpose

This document describes the orchestrator-facing plugin boundary on top of the spend module. An agent runtime or orchestrator can call the spend module through a single stable surface instead of touching rail-specific or ledger-specific internals.

## Canonical entrypoint

```ts
import { createAgentSpendPlugin } from "agent-spend-governance";

const plugin = await createAgentSpendPlugin();
```

If the caller already owns a spend-module runtime, the `AgentSpendPlugin` class can be constructed directly.

The canonical purchase method:

- `requestPurchase(...)`

## Request contract

```ts
type AgentSpendPurchaseRequest =
  | {
      agentId: string;
      taskId: string;
      purpose: string;
      costCenter?: string;
      endpointContext?: {
        endpointHint?: string;
        normalizedEndpoint?: string;
        method?: string;
      };
      metadata?: Record<string, unknown>;
      paymentRequiredContext: unknown;
    }
  | {
      agentId: string;
      taskId: string;
      purpose: string;
      costCenter?: string;
      endpointContext?: {
        endpointHint?: string;
        normalizedEndpoint?: string;
        method?: string;
      };
      metadata?: Record<string, unknown>;
      httpResponse: unknown;
    };
```

Required fields:

- `agentId`
- `taskId`
- `purpose`
- `paymentRequiredContext` or `httpResponse`

Optional fields:

- `costCenter`
- `endpointContext`
- `metadata`

## Result contract

`requestPurchase(...)` returns a discriminated union:

### `paid`

The payment executed successfully. Typical fields:

- `txHash`
- `rail`
- `normalizedEndpoint`

### `denied`

Policy blocked the purchase before execution. Typical fields:

- `reason`
- `policyReason`
- `normalizedEndpoint`

### `approval_required`

The request crossed the approval boundary and a durable approval record was created. Typical fields:

- `approvalRequestId`
- `approvalStatus: "pending"`
- `policyReason`

### `failed`

The boundary caught a non-policy runtime failure and returned a typed failure instead of leaking raw internal exceptions. Typical fields:

- `code`
- `error`
- `rail?`

## What the boundary preserves

The plugin boundary does **not** bypass the spend module. Every request still goes through:

- policy evaluation
- approval persistence
- ledger and audit logging
- alert dispatch
- dashboard-visible data

For new plugin-driven requests, the module propagates:

- `agentId`
- `taskId`
- `costCenter`

through ledger and approval records.

## Helper methods

- `getPendingApprovalsForAgent(agentId, limit?)`
- `executeApprovalForAgent({ agentId, approvalRequestId })`

`executeApprovalForAgent(...)` only executes an already-approved request. Approval decisioning still happens through the existing approval flow and admin surface.

## Canonical example flow

```ts
const plugin = await createAgentSpendPlugin();

const purchase = await plugin.requestPurchase({
  agentId: "agent-weather",
  taskId: "task-123",
  purpose: "weather_data",
  costCenter: "ops",
  paymentRequiredContext: httpResponse,
});

if (purchase.status === "paid") {
  console.log(purchase.txHash);
}

if (purchase.status === "approval_required") {
  const pending = plugin.getPendingApprovalsForAgent("agent-weather");
  // Approval happens through the existing approval flow.
  // Once approved:
  const executed = await plugin.executeApprovalForAgent({
    agentId: "agent-weather",
    approvalRequestId: purchase.approvalRequestId,
  });
}
```

## Local validation

Focused plugin smoke:

```bash
npm run test:plugin
```

Full unit and regression suite:

```bash
npm test
```

Real x402 end-to-end on Base Sepolia testnet (requires CDP testnet credentials in `.env`):

```bash
npm run seller
npm run test:e2e
```

## Intentionally out of scope

The current preview deliberately does **not** include:

- mainnet migration
- multi-rail support
- MCP server work
- a second rail implementation
- agent-agent negotiation
- broad approval-flow redesign
