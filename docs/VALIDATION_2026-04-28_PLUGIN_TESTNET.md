# Validation Evidence - 2026-04-28 Plugin Testnet

This document freezes the evidence from the 2026-04-28 validation run for the spend module and the plugin/orchestrator boundary.

Scope of this document:

- validation closeout only
- no product behavior changes
- no mainnet work
- no website changes
- no wallet, seller, funding, or secret changes

## Environment

- Runtime: local validation machine
- Repository: `agent-spend-governance-`
- Branch during validation closeout: `main`
- Evidence freeze commit base before docs change: `d41f73a68d372211ec2f9595d40b373bf41da91d`
- Network: Base Sepolia testnet
- Network identifier: `eip155:84532`
- Payment protocol layer: x402 v2

## Commands Run

The following validation commands were run against the local local validation machine environment:

```sh
npm run test:plugin
npm test
npm run seller
curl -i http://localhost:3402/api/data
npm run test:e2e
```

An additional plugin/orchestrator-boundary smoke path was also run with a temporary ledger database:

```sh
LEDGER_DB_PATH=./data/test-agent-plugin-e2e.db node --env-file=.env node_modules/.bin/tsx -e '<plugin smoke harness>'
```

The temporary smoke database was queried for ledger context and then removed.

## Results

| Check | Result |
| --- | --- |
| `npm run test:plugin` | Passed, 5/5 tests |
| `npm test` | Passed, 52 passed, 3 skipped |
| Seller startup | Passed, local seller listened on port 3402 |
| Protected endpoint check | Passed, `/api/data` returned HTTP 402 with `PAYMENT-REQUIRED` |
| `npm run test:e2e` | Passed, 3/3 tests |
| Real x402 testnet payment | Passed on Base Sepolia testnet |
| Plugin/orchestrator-boundary smoke | Passed payment and ledger recording |
| Cleanup | Seller stopped, temporary smoke DB removed |

## Testnet Transactions

Standard `test:e2e` transaction:

```text
0xd3c6e1b5a50d91766b294e45e52d62669f6bf966b2d15ca60078059bb72dafde
```

Plugin/orchestrator-boundary smoke transaction:

```text
0x250c368b0b06600b7c924647e8c477efac98f655103ae4807e26d4812e7fce12
```

Both transactions were executed on Base Sepolia testnet.

## Confirmed Ledger Context

The plugin/orchestrator-boundary smoke wrote the expected context into the ledger transaction table:

| Field | Value |
| --- | --- |
| `agent_id` | `agent_testnet_use_case_1` |
| `task_id` | `task_testnet_paid_fetch_001` |
| `purpose` | `controlled_paid_data_fetch_testnet` |
| `cost_center` | `pilot` |
| `endpoint` | `localhost:3402/api/data` |
| `status` | `confirmed` |
| `rail` | `x402` |
| `tx_hash` | `0x250c368b0b06600b7c924647e8c477efac98f655103ae4807e26d4812e7fce12` |
| `amount_usdc` | `0.01` |
| `network` | `eip155:84532` |
| `policy_result` | `allowed` |
| `policy_reason` | `allowed` |

## Interpretation

This validation confirms that the spend module and the plugin/orchestrator boundary work together on Base Sepolia testnet for a controlled paid request.

The validated path includes:

- policy checks before payment execution
- x402 payment-required handling
- payment signing and settlement through the existing rail path
- ledger recording
- agent-facing context propagation through `agent_id`, `task_id`, and `cost_center`
- typed plugin-layer behavior already covered by `npm run test:plugin`

In plain terms: the spend module can accept an orchestrator-style purchase request, execute the controlled testnet payment path, and preserve the audit context. Boring, useful, and therefore suspiciously close to real engineering.

## Claim Boundary

This validation does not claim:

- production mainnet readiness
- full autonomous live business runtime
- multi-rail support
- enterprise deployment readiness
- broad agent-to-agent commerce
- production funding, wallet, or operations maturity

It validates the spend module and plugin/orchestrator integration boundary on Base Sepolia testnet.

## Reusable Validation Checklist

Use this sequence for a future controlled testnet validation run:

```sh
git status --short
npm run test:plugin
npm test
npm run seller
curl -i http://localhost:3402/api/data
npm run test:e2e
```

Optional plugin/orchestrator smoke guidance:

- use a temporary `LEDGER_DB_PATH`
- do not reuse the primary local ledger for ad-hoc smoke runs
- keep the seller on localhost unless deliberately testing another environment
- confirm the resulting row in the `transactions` table
- remove the temporary smoke DB after confirmation

There is no dedicated `npm` script for the plugin/orchestrator testnet smoke yet. If this path becomes part of regular validation, add a small deterministic smoke script instead of relying on an inline harness. Humanity has suffered enough from copy-pasted shell one-liners.
