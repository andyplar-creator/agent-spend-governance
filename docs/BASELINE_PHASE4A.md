# Phase 4A Pilot Baseline

## What this baseline is

This file freezes the canonical pilot reference after **Phase 4A**.

Use it as:

- the rollback reference before Phase 4B
- the canonical demo scenario including approval flow
- the stable smoke checklist

Canonical local runtime for the real flow:

- **local validation machine**

## Canonical git and project references

- current `main` commit SHA:
  - `441803d05be4534ff464aadfb0d319b6bc1e6b88`
- Phase 2 tag:
  - `phase2-basesepolia-e2e`
- Phase 3 tag:
  - `phase3-alerts-dashboard`
- Phase 4A tag:
  - `phase4a-approval-flow`
- relevant PRs:
  - Phase 2: `#2`
  - Phase 3: `#3`
  - Phase 4A: `#4`
- releases:
  - Phase 2 - Base Sepolia E2E
  - Phase 3 - Alerts + Dashboard
  - Phase 4A - Approval Flow MVP+

## Canonical validation evidence

- Phase 2 reference settlement tx hash:
  - `0x6515d84531b8aef74277992140d190351fd42473141c175198a58b9ccba96d84`
- Phase 3 runtime validation tx hash:
  - `0xb50a66f99e0b3415be56bec53613ac2433189f0fd18f62cc1d27d239990faa74`
- Phase 4A approval-flow smoke execution tx hash:
  - `0xMOCK_1775842902140`

## What works in this baseline

- policy-first spend control
- ledger and audit logging
- x402 v2 rail on Base Sepolia
- dashboard
- webhook alerts
- durable alert history
- burn rate
- recent transactions
- top endpoints
- recent alerts
- kill switch visibility
- durable approval flow
- approval states:
  - pending
  - approved
  - rejected
  - expired
  - executed
- approval admin API
- approval visibility in dashboard
- fail-safe mutation protection via `APPROVAL_ROUTE_SECRET`

## Canonical smoke commands

```bash
npm test
npm run balance
npm run seller
npm run test:e2e
npm run dashboard
```

Approval-specific smoke flow, at a high level:

1. Create a payment request that crosses the approval threshold.
2. Confirm a pending approval is created.
3. Approve it.
4. Execute it.
5. Confirm the execution result and tx hash are persisted.
6. Confirm the dashboard reflects the approval state.

## Canonical demo scenario

Use exactly this flow for a stable Phase 4A pilot demo:

1. Run `npm run balance` and confirm the buyer wallet has testnet funds.
2. In terminal 1, run `npm run seller`.
3. In terminal 2, run `npm run test:e2e` and confirm the standard payment path succeeds.
4. Run `npm run dashboard` and open `http://localhost:3500/dashboard`.
5. Trigger an approval-required flow that crosses the configured threshold.
6. Show that the approval appears as pending in the dashboard or `/approvals`.
7. Approve the request using the local approval admin API.
8. Execute the approved request.
9. Show the executed state, persisted tx hash, audit trail, and updated dashboard view.

## Known baseline limitations

Not implemented yet in this baseline:

- no orchestrator integration yet
- no mainnet pilot or go-live path yet
- no multi-rail
- no advanced auth or roles for admin actions
- no async approval worker or queue
- no agent-agent negotiation
- no MCP or server-side commerce flow

## Next step

Next planned implementation step:

- **Phase 4B: orchestrator integration**
