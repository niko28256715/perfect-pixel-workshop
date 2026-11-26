---
name: niko-growth-ops
description: Master Growth Ops, Volume-Calibrated Escrow & Prospect Classification Playbook for Niko Insurance AI.
---

# Niko Growth Ops & Escrow Playbook

## 1. Onboarding Floor, Volume Tiers & Line Throttling
- **Month-1 Exclusive Onboarding Floor**: $2,500 Founder Enterprise setup + **10 free qualified warm transfers**.
- **Self-Serve vs Admin Throttle**: Agencies scale self-serve **10 to 1,000 lines** (`maxLines * 60` dials/day, 8% transfer baseline); **>1,000 lines** requires Admin Custom approval. Super-Admin Throttle caps `maxLines * 60` dials/day per agency.
- **Volume Discounts**: 10–99 lines = **$50/transfer**; 100–999 lines = **$47.50/transfer ($22k/day flat block)**; 1,000+ lines = **$45/transfer ($200k/day flat block)**.
- **Qualified Talk-Time Rule**: Transfers bill strictly when closer talk-time **> 20 seconds**.

## 2. Transfer #11 Hard Paywall, Partial Unlocks & Anti-Churn
- **Transfer #11 Paywall & PII Masking**: After 10 free transfers, dialing locks with PII masking until cleared balance covers the tier rate (`$500` minimum deposit, partial unlock `Math.floor(deposit / rate)`).
- **Anti-Churn Lock**: Once `freeTransfersUsed > 3`, account cancellation is locked until onboarding/transfer settlement clears.
- **Day-31 Mandatory Plan Transition**: Month-1 agencies convert at Day 31 into **Basic (10–100)**, **Enterprise (100–1,000)**, or **Custom (1,000+)**.

## 3. Compliance, Re-Match Pool & Growth Channels
- **TCPA & Sunday Blackout**: Strict 8:00 AM–8:00 PM Mon–Sat recipient local time. **Sundays = 0 calls & 0 cold emails** (Social DMs only).
- **Multi-Channel Outreach & Reply Reading**: Manage unlimited Email (20/day/inbox), LinkedIn (25/day), Instagram/Facebook/TikTok (30/day) workers. Grant Main Agent read permission on Email & Social DM replies.
- **Day-25 / Day-30 Re-Match Pool & Waitlist**: Tag budget-stalled demo/outreach leads as `price_waitlist` and re-engage on Day 25 and Day 30/31 via `?invite=NIKO2026`.
