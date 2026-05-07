# Phase 3 Pilot Baseline

## What this baseline is

This file freezes the canonical pilot reference after **Phase 3**.

Use it as:

- the rollback reference before Phase 4A
- the canonical demo scenario
- the stable smoke checklist

Canonical local runtime for the real flow:

- **local validation machine**

## Canonical git and project references

- current `main` commit SHA:
  - `0f9f5a2b25e6d74fbf22dcbd629e7f46396facda`
- Phase 2 tag:
  - `phase2-basesepolia-e2e`
- Phase 3 tag:
  - `phase3-alerts-dashboard`
- relevant PRs:
  - Phase 2: `#2`
  - Phase 3: `#3`
- releases:
  - Phase 2 - Base Sepolia E2E
  - Phase 3 - Alerts + Dashboard

## Canonical validation evidence

- Phase 2 reference settlement tx hash:
  - `0x6515d84531b8aef74277992140d190351fd42473141c175198a58b9ccba96d84`
- Phase 3 runtime validation tx hash:
  - `0xb50a66f99e0b3415be56bec53613ac2433189f0fd18f62cc1d27d239990faa74`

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

## Canonical smoke commands

```bash
npm test
npm run balance
npm run seller
npm run test:e2e
npm run dashboard
```

## Canonical demo scenario

Use exactly this flow for a stable pilot demo:

1. Run `npm run balance` and confirm the buyer wallet has testnet funds.
2. In terminal 1, run `npm run seller`.
3. In terminal 2, run `npm run test:e2e`.
4. Confirm the payment flow succeeds and a real tx hash is printed.
5. Run `npm run dashboard` and open `http://localhost:3500/dashboard`.
6. Show:
   - burn rate
   - recent transaction
   - recent alerts
   - kill switch status

## Known baseline limitations

Not implemented yet in this baseline:

- no approval flow yet
- no mainnet migration yet
- no multi-rail
- no orchestrator integration yet
- no advanced auth or roles for admin actions

## Next step

Next planned implementation step:

- **Phase 4A: Approval Flow**
