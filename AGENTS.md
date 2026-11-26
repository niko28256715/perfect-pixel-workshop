<!-- LOVABLE:BEGIN -->

> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.

## What Lovable manages

Rules outside this block are the project's own. Change the pieces below in
Lovable, not by hand. With the [Lovable MCP](https://mcp.lovable.dev)
connected, `send_message` asks Lovable to do it; otherwise ask the user to
use the editor.

- **Database.** Do not add or edit `supabase/migrations/` or `drizzle/`.
  Ask Lovable to change the schema.
- **Generated files.** Do not edit a file whose header says it is automatically
  generated.
- **AI gateway.** Keep model calls on Lovable's gateway, and keep
  `LOVABLE_API_KEY` out of browser code.
- **Connectors.** Lovable provides native connectors. `list_connectors` shows
  which are enabled; `add_connector` only returns the dashboard link. When a
  connector is enabled, calls go through the connector gateway and need
  `LOVABLE_API_KEY`. When Lovable does not provide one, users can bring their
  own key and store it in Secrets.
- **Secrets.** Lovable manages them. Do not put secret values in the repo.

<!-- LOVABLE:END -->

- tsconfig relaxes noUncheckedIndexedAccess/exactOptionalPropertyTypes/noPropertyAccessFromIndexSignature: imported codebase was written without them.
- Protected pages (/admin, /agency/dashboard) use ssr:false + beforeLoad guards in src/lib/auth-guard.ts; admin is checked via the has_role database function, never browser state — why: the session lives in browser storage and roles must be server-verified.
- Admin uses a 9-section nav (AdminSubPage) mapped onto the older panel set via ADMIN_TAB_PANELS in src/routes/admin.tsx — why: keeps every existing panel reachable while the nav is reorganised.
- Google sign-in goes through the generated src/integrations/lovable/index module — why: Lovable Cloud manages the OAuth broker; direct supabase.auth.signInWithOAuth fails.
- Agency paid/plan/quota/usage columns change only via verified payment webhooks (no signed-in user) or platform admins, enforced by the agency_billing_guard trigger; payment webhooks fail closed without a configured secret and valid HMAC — why: self-activation would let anyone skip the paid onboarding.
