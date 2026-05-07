# Agent Spend Governance for AI Agents

A policy-first spend governance layer for AI agents.

This module gives an agent runtime or orchestrator a controlled, auditable surface to spend on paid services (APIs, data, compute) without giving the wallet itself the last word. Policy and approval decisions happen **before** the payment rail executes. Outcomes are durable and visible.

This repository is published as a **technical preview**. It is not a mainnet production claim.

## What it does

- Policy checks before money moves
- Approval gates for higher-risk purchases
- SQLite ledger and audit trail
- Webhook alerts
- Local dashboard visibility
- x402 v2 testnet payment path
- Clean orchestrator/plugin boundary

## Status

- Technical preview
- Validated end-to-end on **Base Sepolia** testnet
- Not mainnet production
- Not a full autonomous live business runtime
- Not multi-rail
- Not enterprise deployment

See:

- `docs/STATUS.md`
- `docs/ORCHESTRATOR_INTEGRATION.md`
- `docs/VALIDATION_2026-04-28_PLUGIN_TESTNET.md`

## Install and run

```bash
npm install --legacy-peer-deps
npm test
npm run test:plugin
```

Optional local flows (require valid testnet credentials in `.env` — see `config/.env.example`):

```bash
npm run dev
npm run dashboard
npm run seller
npm run test:e2e
```

## Architecture

```
Agent / Orchestrator request
            │
            ▼
   ┌──────────────────┐
   │   Payment        │     ┌───────────────┐
   │   Adapter /      │────▶│ Policy Engine │──▶ DENY / APPROVAL_REQUIRED
   │   Manager        │     └───────────────┘
   │                  │              │ ALLOW
   │                  │              ▼
   │                  │     ┌───────────────┐
   │                  │────▶│ Payment Rail  │──▶ execute (mock / x402 / ...)
   │                  │     └───────────────┘
   │                  │              │
   │                  │              ▼
   │                  │     ┌───────────┐   ┌────────────┐   ┌────────────┐
   │                  │────▶│  Ledger   │   │   Alerts   │   │ Approvals  │
   └──────────────────┘     │ (SQLite)  │   │ (console / │   │  (SQLite)  │
                            └───────────┘   │  webhook)  │   └────────────┘
                                            └────────────┘
```

Concepts in the public surface:

- **Agent / Orchestrator** — caller of the plugin
- **Policy Engine** — decides allowed / denied / approval_required
- **Payment Adapter / Manager** — selects a rail and executes
- **Rail** — concrete payment implementation (mock, x402, ...)
- **Ledger** — durable record of allowed, denied, and approval-pending events
- **Alerts** — console and optional webhook channels with durable history
- **Approval Store** — durable approval records with state transitions

## Integration

```ts
import { createAgentSpendPlugin } from "agent-spend-governance";

const plugin = await createAgentSpendPlugin();

const result = await plugin.requestPurchase({
  agentId: "agent-weather",
  taskId: "task-123",
  purpose: "weather_data",
  costCenter: "ops",
  paymentRequiredContext: httpResponse,
});
```

`requestPurchase(...)` returns a discriminated union with one of four statuses:

- `paid`
- `denied`
- `approval_required`
- `failed`

See `docs/ORCHESTRATOR_INTEGRATION.md` for the full request and result contract, helper methods, and the canonical example flow.

## Validation evidence

The plugin/orchestrator boundary and the spend module were validated end-to-end on Base Sepolia testnet on 2026-04-28. See `docs/VALIDATION_2026-04-28_PLUGIN_TESTNET.md` for commands, transaction hashes, and confirmed ledger context.

## Security

See `SECURITY.md`. In short: no `.env` or database files in git, testnet only unless explicitly migrating, deny-first defaults, approval mutation routes require a shared secret if enabled, rotate any key that gets exposed, report security issues privately to the repository owner.

## License

License: pending. This repository is published for technical review until a `LICENSE` file is added. See `LICENSE_PENDING.md`.
