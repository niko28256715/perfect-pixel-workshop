# Niko roadmap

## Current — three focused fixes
- [ ] Add a secure 11-inbox Gmail manager with SMTP tests, pause controls, and daily counters.
- [ ] Limit Niko replies to two natural sentences and require explicit mutation command prefixes.
- [ ] Show phone/handle and seven alert preferences without a WhatsApp token input.
- [ ] Verify focused tests, signed-in controls, and automatic compilation.

## Uploaded launch requirements — November 26
- [ ] Repair AI request typing and verify all existing tests.
- [ ] Enforce calling hours and persist opt-outs across tenants.
- [ ] Complete daily hook replacement and settled-revenue milestone alerts.
- [ ] Verify signed payment processing and transfer funding safeguards.
- [ ] Add provider-backed active-call telemetry and authorized hangup control.
- [ ] Report launch checks honestly and verify the signed-in admin experience.
- [ ] Connect live payment, phone, voice, outreach, and national DNC services (blocked: service credentials and live acceptance).

## Current — compounding outreach
- [ ] Correct admin identity while retaining verified role enforcement.
- [ ] Register the requested admin login securely and require email confirmation before admin access.
- [ ] Secure shared AI replies and remove browser-secret dependency from live conversations.
- [ ] Audit payments, tenant lockout, compliance intake, live monitoring, and launch dependencies.
- [ ] Implement four-way assistant voice separation and client co-pilot naming.
- [ ] Verify the full test suite, preview, and signed-in admin flow.
- [ ] Repair Growth Director replies and isolate its reserved voice.
- [ ] Connect persona-tailored inbox rotation, daily hook evaluation, and truthful delivery reporting.
- [ ] Surface an approval-only scale directive at $2,500 verified settled revenue.
- [ ] Verify account controls, agent conversation, and automated regressions.

## Done
- [x] Repo copied in (perfect-pixel-workshop @6cfee75) and running on its own Lovable Cloud database + logins (email/password + Google)
- [x] All 12 tables recreated with access rules; fixed broken leads-table link from the repo
- [x] Admin page: new 9-section menu now shows every existing panel again (latest repo commit left most sections blank)
- [x] Partial unlock rule: every settled $50 unlocks 1 queued lead (100 locked + $500 = 10 unlocked, 90 queued)
- [x] Niko logo/mark re-uploaded to this project

- [x] Client workspace refresh, step 1: obsidian + gold look, plain-language menu, greeting, agent card, results strip
- [x] Lead intake safety: explicit consent attestation, U.S. E.164 normalization, agency DNC pre-screening

## Open — from the Master Architecture brief
- [ ] Client workspace refresh, step 2: replace the robot visor, connection and test panels lower on "Today" with plain lead upload + live transfer feed
- [ ] Bring over old data + users (blocked: needs exports from the old project)
- [ ] Voice/phone secrets: VOICE_GATEWAY_*, DEMO_SIP_TRUNK_URI, DEMO_FROM_NUMBER / DEMO_CALLER_ID (blocked: user keys)
- [ ] Admin tests (13) still written for the old admin menu — rewrite for the 9-section menu
- [ ] Push-to-Talk visor: real mic capture -> transcribe -> Niko brain -> spoken reply (no fake state buttons yet)
- [ ] Sentinel / Apollo / Aero visor art (still "placeholder art")
- [ ] Database tables still missing: wallets & settlements, locked lead queue, prospects (price_waitlist), approvals queue, outreach accounts (Gmail pool, LinkedIn, IG/TikTok), call audit trail
- [ ] Jarvis approvals queue + WhatsApp alert to SUPER_ADMIN_WHATSAPP ($2,500 invoice, Confirm Funds Settled, Custom plan)
- [ ] Outreach engine wiring: niko-brain/ (Gmail pool, LinkedIn, IG/TikTok bridge, crons) exists as code but is not connected to the app
- [ ] Hot Deal Card buttons [DONE] / [NOT DONE] / [LOSS] + 6 PM EST EOD PDF statement
- [ ] Transfer #11 lockout + PII masking, $50 only when talk-time > 20s, anti-churn lock — logic exists, not enforced on real data
- [ ] Day 25 expiry alert, Day 31 plan selection modal, enterprise_rematch_pool
- [ ] Elevate ACH "Confirm Funds Settled" admin button
- [x] Calling window set to 8 AM–8 PM recipient local time (Mon–Sat)

## Hermes brain & admin command hub (requested Nov 20)
- [x] New home page look (dark, pink→orange glow, tilted ribbon, stats band)
- [x] Hold-to-talk with the client's agent (real AI reply, spoken in sub-agent voice)
- [x] Three distinct avatar heads (Sentinel, Apollo, Aero); debug state buttons removed
- [x] Master voices (Niko/Hermes/Jarvis/Athena) locked out of client agents
- [ ] Hermes learns from every call; staged knowledge queue the admin approves/corrects
- [ ] Admin ↔ Hermes conversation console in admin deck (voice + text)
- [ ] Hermes web read-only intake (no outbound data)
- [ ] Escalation to admin via WhatsApp/Telegram/call — needs those accounts connected
- [ ] Multi-Gmail (25/day each, adjustable) + LinkedIn (25 DMs/day) outreach pool — needs Gmail/LinkedIn connections
- [ ] Posting to Instagram/TikTok/Telegram — needs accounts
- [ ] Live client activity view, pause/stop/remove/add client, database preview in admin
- [ ] price_waitlist tagging + Day-31 re-engagement
