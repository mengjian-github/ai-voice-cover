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
- 2026-12-25 · QA keeps finding: commerce:site-payment-redirect: Stripe test preview setup incomplete (keysBound=false) — Read /api/pay/status again on this project's preview. Verify project, provider and test mode before any change. B — why: it blocked 2 QA rounds; fix its cause, and check an earlier fix did not bring it back [seen 2×] (from run_3224762b-9a0-infra-qa)

## Lessons
_(none yet)_
