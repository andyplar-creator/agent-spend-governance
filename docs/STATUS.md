# Project Status

## What this repository is

A policy-first spend governance layer for AI agents, published as a technical preview.

It places policy, approval, ledger, and alert decisions in front of payment-rail execution. Allowed, denied, and approval-pending events are durable. The orchestrator-facing surface is a small typed plugin boundary.

## Current state

- **Phase 1** — closed loop with mock rail. **Done.**
- **Phase 2** — CDP Wallet plus x402 v2 on **Base Sepolia testnet**. **Done.**
- **Phase 3** — alerts and dashboard. **Done.**
- **Phase 4A** — durable approval flow MVP+. **Done.**
- **Phase 4B** — orchestrator/plugin boundary. **Done and validated on Base Sepolia testnet.**

Latest validation evidence:

- `docs/VALIDATION_2026-04-28_PLUGIN_TESTNET.md`

Validated commands:

- `npm run test:plugin`
- `npm test`
- `npm run test:e2e` (with valid testnet credentials)

Latest known automated results from the validation run:

- `npm run test:plugin` — 5 passed
- `npm test` — 52 passed, 3 skipped

## Public surface

Canonical entrypoint:

- `createAgentSpendPlugin()`

Canonical purchase method:

- `requestPurchase(...)`

Public result statuses:

- `paid`
- `denied`
- `approval_required`
- `failed`

Helper methods:

- `getPendingApprovalsForAgent(agentId, limit?)`
- `executeApprovalForAgent({ agentId, approvalRequestId })`

The plugin boundary preserves the existing policy, ledger, alert, and approval flow. New plugin-driven requests propagate `agentId`, `taskId`, and `costCenter` through ledger and approval records.

## Operational details

- Payment protocol layer: **x402 v2**
- Express seller package: `@x402/express`
- Base Sepolia network identifier: `eip155:84532`
- Dashboard route: `/dashboard`
- Approvals admin routes: `/approvals`, `/approvals/:id/approve`, `/approvals/:id/reject`, `/approvals/:id/expire`, `/approvals/:id/execute`
- Approval mutation routes require `APPROVAL_ROUTE_SECRET`
- Webhook alerts disabled when `ALERT_WEBHOOK_URL` is empty
- Endpoint normalization is applied so policy, budget tracking, and ledger persistence all use one canonical endpoint form

## Out of scope

This preview deliberately does **not** include:

- mainnet migration
- multi-rail support
- MCP server work
- agent-agent negotiation
- enterprise approval-role suite
- broad commerce / marketplace surface

## Stability

- Phase 4A pilot baseline is preserved as a rollback reference.
- The orchestrator/plugin boundary added in Phase 4B is additive and does not bypass the spend module.

## Caveats

- Real x402 end-to-end runs require valid CDP testnet credentials in `.env`.
- This repository is not intended to be exposed to the public internet as-is.
- This repository is a technical preview, not a production deployment template.
