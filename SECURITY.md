# Security

This repository is a technical preview. Treat it as such when handling credentials, networks, and data.

## Reporting vulnerabilities

Please report security issues **privately** to the repository owner rather than opening a public issue. Include enough detail to reproduce. Do not include real secrets in the report — redact, then describe.

## What must not be committed

The following must never be committed to this repository:

- `.env` and any `.env.*` file with real values
- SQLite database files (`*.db`, `*.sqlite`, `*.sqlite3`)
- wallet keys, private keys, mnemonics, key files (`.pem`, `.key`)
- runtime logs (`*.log`)
- CDP API keys, wallet secrets, webhook secrets

`.gitignore` is the first line of defense. Verify staged files before committing.

## Network stance

- **Testnet only** unless an operator is explicitly migrating with a deliberate plan
- Default network identifier in examples: `eip155:84532` (Base Sepolia)
- This repository does **not** claim mainnet production readiness

## Default posture

- **Fail-safe**: when configuration is missing or ambiguous, prefer denial over execution
- **Deny-first** policies are recommended over allow-first
- Approval mutation routes (`/approvals/:id/approve` and friends) require `APPROVAL_ROUTE_SECRET` to be configured. If the secret is empty, those mutation routes must remain effectively disabled.

## Key handling

- Use ephemeral testnet wallets for development
- Rotate any key, secret, or token if it is ever exposed (logs, screenshots, chat, screen shares, archives)
- Do not paste real `.env` content into issues, PR descriptions, or third-party tools

## Audit and visibility

- Allowed, denied, and approval-pending events are persisted in the SQLite ledger
- Alerts are persisted via the alert store
- The local dashboard route exposes operating state and is intended for local visibility, not internet exposure

## What this repository is not

- Not a hardened production deployment template
- Not a multi-rail commerce network
- Not an enterprise approval-role system
- Not a managed service
