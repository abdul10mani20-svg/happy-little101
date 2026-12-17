<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.
<!-- LOVABLE:END -->

- Switch quota check/insert, rollback and resets use license-row locks in database RPCs so concurrent Worker requests cannot overconsume.
- Switch log key/device columns contain normalized SHA-256 hashes, not plaintext credentials, to preserve existing encrypted-key storage.
- Public switch verification uses the existing device check; consume/rollback and M2M admin endpoints additionally require the shared server-only X-Admin-Key because customer key holders must not refund their own quota.
- New switch endpoints share server-only handlers and client-safe schemas/CORS helpers to keep credentials out of the browser bundle.
- Machine license creation acts on behalf of the earliest established administrator and records machine_admin provenance, preserving the required creator attribution.
- Accounts and data live in the owner's external project: server code connects only through src/lib/backend.server.ts and src/lib/backend-auth.ts (EXTERNAL_SUPABASE_* secrets), and the browser through supabase.public.json via vite.config.ts, so browser and server can never split across two databases. Do not use the generated Cloud server clients or Lovable-managed OAuth.
- Schema changes are written as drizzle/migrations files and applied to the external database directly (DATABASE_URL, port 6543); the Lovable migration tool only reaches the unused Cloud database.
