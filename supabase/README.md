# Backend

Supabase edge functions (Deno) and the database tables. The requests and answers are in [docs/API.md](../docs/API.md).

| Folder | What it holds |
|---|---|
| `functions/<name>/index.ts` | The entry points. They connect the logic to the web and do little else |
| `functions/_shared/` | The logic, with its tests |
| `migrations/` | The tables. Add a new file; never edit one that was already applied |

Files that need Deno or Supabase are `server.ts`, `context.ts` and the `*-store.ts` files. Everything else runs in plain Node, so the tests need nothing installed:

```bash
npm test
```

Rules: every query filters by user id, someone else's row answers `not_found`, and tokens never appear in a log or an answer. If you store something new, update [docs/PRIVACY.md](../docs/PRIVACY.md) in the same pull request.

To deploy your own copy, see [docs/SETUP.md](../docs/SETUP.md).
