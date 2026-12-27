# Site memory

<!-- site-memory/1 -->

What this site's agents (the engineer, its repairs, the designer and the maker) decided and learned, so a mistake fixed once stays fixed.
Every build, repair and design run reads it first. It is your file: edit, add or delete any line, and add sections of your own.
One line per entry: `- date · what — why: reason (from where)`.
An owner decision that relays your words reads `- date · intent — owner's words: "…" — examples, not rules: … — why: …`: your words kept verbatim, the intent in one sentence, and what you named only as an example.

## Owner decisions
- 2026-12-26 · The /contact/ page and the shared site header are the only parts to fix: correct the contact page's heading hierarchy and column balance, and fix the narrow-screen wordmark wrapping, leaving all other pages, features and — owner's words: "只处理 /contact/ 与全站共享页头排版。" — examples, not rules: 不更改首页上传工具、音频、登录或支付行为。; 保留原品牌、语言、页面路径、内链、SEO、无障碍、登录、定价、支付、权益、数据、统计、API、安全头及既有功能。 — why: The operator scoped this round deliberately small to protect existing brand, routes, login, pricing, payment and tool behavior. (from owner)

## Never do
_(none yet)_

## Product decisions
- 2026-12-16 · 原声与效果共用同一播放位置，波形取自实际音频；没有获授权的真人唱段时不显示样例入口。 — why: 创作者要核对同一字的咬字和节拍，模拟波形不能证明处理效果。 (from run_954a1100-d97-design)

## Open issues
- 2026-12-27 · No server-side trial_task settlement exists on this site: every tool run is on-device (PRD run claim {"kind":"on_device","provider":null,"unit_cost_usd":0}); the Worker executes and observes no job, no server entitlement — why: trial_task repair instruction (project prj_8160eac3-d3d) requires server-only rows from actual entitlement reserved with reliable server evidence; its own rule is to report the gap rather than invent records. Verified 2026-12: no backend/trial-task.mjs, no /ap (from run_e441e2aa-e49)
- 2026-12-26 · QA keeps finding: commerce:site-payment-redirect: Stripe test preview setup incomplete (keysBound=false) — Read /api/pay/status again on this project's preview. Verify project, provider and test mode before any change. B — why: it blocked 3 QA rounds; fix its cause, and check an earlier fix did not bring it back [seen 3×] (from run_999d7941-e2a-infra-qa)

## Lessons
- 2026-12-27 · Live payments on aivoicecover.net run through the owner's shared relay only (owner-payments-f85d35b0.xjtumj.workers.dev/stripe): never create/modify any Stripe webhook endpoint; check_site_setup's "no enabled webhook at  — why: Task contract forbids endpoint writes; relay probe verified 2026-12-27 with all five required event types routing by shipsite_project_id. (from run_17e47615-370)
- 2026-12-27 · Relay probe on owner-payments workers.dev is an UNSIGNED POST to root /probe/<project>?host=<host> (the gateway signs it itself); /stripe/probe/... and /stripe/<anything-but-exact> return an empty 403. — why: Two repair turns were lost signing /stripe/probe/... and getting 403; reading the relay Worker source via the Cloudflare API showed the route table: only exact /stripe or /probe/ prefix reach the handler. (from run_17e47615-370)
