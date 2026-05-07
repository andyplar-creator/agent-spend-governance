# Agent Spend Governance for AI Agents — One-Pager

## EN

### Agent Spend Governance for AI Agents

Agent Spend Governance for AI Agents is a policy-first control layer for paid access to APIs, data, and compute. It is designed for agent runtimes and orchestration systems that need spend control before money moves, not after someone has to explain a bad transaction in a postmortem.

### Problem

AI agents are starting to call paid services directly. The useful part is obvious: they can buy data, invoke metered APIs, and trigger paid execution without waiting for a human at every step. The missing part is governance. A wallet alone is not a control system. Once agents can spend, operators need policy checks, approval paths, auditability, and runtime visibility that survive real usage.

### What the Product Does

This product places a control layer in front of payment execution. Requests are evaluated against policy before payment rails are allowed to execute. Higher-risk purchases can be surfaced for approval. Allowed, denied, and approval-pending events are recorded in a durable ledger. Alerts and dashboard views keep the operating state visible instead of hiding it in logs and assumptions.

### Architecture

At a high level, the flow is:

`agent or orchestrator request -> policy control -> approval or denial -> payment rail execution -> ledger, alerts, dashboard visibility`

The control layer keeps policy and audit in front of execution. That is the point. If governance starts after settlement, the system is already telling you a story about a decision that has been made.

### What Works Today

The current pilot already covers the parts that matter for a credible demo:

- policy-first control before money moves
- approval routing for higher-risk purchases
- full audit trail and ledger
- webhook alerts and dashboard visibility
- x402 v2 validated end-to-end on Base Sepolia testnet
- an integration-ready interface for orchestration or agent runtime

Technical proof exists and can be shown separately:

- latest verified test result: `52 passed, 3 skipped`
- verified settlement transaction on Base Sepolia testnet
- completed Phase 4B release on GitHub

### Safe Claim Boundaries

This is not being presented as a current mainnet production claim. It is not being positioned as a broad expanded-rail commerce network, a full enterprise approval-role suite, or a marketplace layer for direct agent purchasing. The honest claim is stronger than the inflated one: there is already a pilot-ready governance layer with approvals, ledgering, alerts, dashboard visibility, and a clean orchestration-facing result surface.

### CTA

If you are building agent runtimes and need policy control, approval gates, and audit visibility before payment execution, this is ready for a serious pilot conversation.

## PL

### Warstwa kontroli wydatków dla agentów AI

Warstwa kontroli wydatków dla agentów AI to policy-first control layer dla płatnego dostępu do API, danych i compute. Jest zaprojektowana dla runtime’ów agentowych i orkiestratorów, które potrzebują kontroli wydatków zanim ruszą pieniądze, a nie dopiero wtedy, gdy ktoś musi tłumaczyć złą transakcję po fakcie.

### Problem

Agenci AI coraz częściej zaczynają samodzielnie wywoływać płatne usługi. Użyteczna część jest oczywista: mogą kupować dane, odpalać metered API i uruchamiać płatne działania bez czekania na człowieka przy każdym kroku. Brakująca część to governance. Sam portfel nie jest systemem kontroli. Jeśli agent może wydawać środki, operator potrzebuje polityk, ścieżek approval, audytu i widoczności operacyjnej, które działają także po zderzeniu z rzeczywistością.

### Co robi produkt

Ten produkt wstawia warstwę kontroli przed wykonaniem płatności. Requesty są oceniane przez politykę zanim payment rail dostanie zgodę na wykonanie. Droższe lub bardziej ryzykowne zakupy mogą trafić do approvala. Zdarzenia allowed, denied i approval-pending są zapisywane w trwałym ledgerze. Alerty i dashboard pokazują stan operacyjny zamiast zostawiać wszystko w logach i domysłach.

### Architektura

Na wysokim poziomie przepływ wygląda tak:

`request agenta lub orkiestratora -> kontrola polityki -> approval albo denial -> wykonanie payment rail -> ledger, alerty, dashboard`

Warstwa kontroli utrzymuje polityki i audit przed egzekucją płatności. W tym właśnie jest sens. Jeśli governance zaczyna się po settlement, system tylko opowiada historię o decyzji, która już zapadła.

### Co działa dziś

Obecny pilot obejmuje już elementy potrzebne do wiarygodnego demo:

- kontrolę policy-first zanim ruszą pieniądze
- approval routing dla droższych zakupów
- pełny audit trail i ledger
- webhook alerts i dashboard visibility
- x402 v2 zweryfikowany end-to-end na testnecie Base Sepolia
- granicę gotową do integracji z orkiestratorem lub runtime’em agenta

Osobno można pokazać twarde dowody:

- ostatni potwierdzony wynik testów: `52 passed, 3 skipped`
- zweryfikowaną transakcję settlement na testnecie Base Sepolia
- zamknięte wydanie Phase 4B na GitHubie

### Bezpieczne granice claimów

To nie jest jeszcze opisywane jako gotowa produkcja na mainnecie. To nie jest przedstawiane jako szeroka sieć wielu raili, pełny pakiet enterprise approval roles ani warstwa marketplace dla bezpośrednich zakupów agentowych. Uczciwy claim jest mocniejszy niż nadmuchany: istnieje już pilot-ready warstwa governance z approvalami, ledgerem, alertami, dashboard visibility i czystą, orkiestratorową warstwą wyników.

### CTA

Jeśli budujesz agentowe runtime’y i potrzebujesz kontroli polityk, approval gates oraz widoczności audytowej przed wykonaniem płatności, to jest już materiał na poważną rozmowę o pilocie.
