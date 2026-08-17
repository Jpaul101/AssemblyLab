Diagnose and fix the persistent Vercel 404

## What we know
- GitHub is connected; the latest deployment (with my `outputDirectory` fix) is **Ready** but the site still returns `Code: NOT_FOUND`.
- Docs confirm `public` is already Vercel's default output directory, so the config in the repo is essentially correct and the repo-level fix was a no-op. `NOT_FOUND` (not `DEPLOYMENT_NOT_FOUND`) means the URL hits a **real deployment that has no static files/routes** — so the served deployment likely isn't being built from the current repo state.

## Step 1 — Prove the repo config with a temporary deployment (no login required)
Run `npx vercel deploy --temporary --yes` from the repo. This deploys the exact local directory + vercel.json anonymously and returns a URL. Then curl it:
- `/` → expect 307 to `/landingPage.html`
- `/landingPage.html` and `/css/landingpage.css` → expect 200
- `OPTIONS /api/request-teacher-role` → expect 2xx

If anything 404s, iterate vercel.json locally (fallback: legacy `builds` + `routes` explicitly allowlisting `public/**` via `@vercel/static`) until the temporary deployment is green — giving a config proven to work before touching the real project again.

## Step 2 — Check the project settings that could serve a broken/stale deployment
Guide you through verifying in the Vercel dashboard (Settings → Git / Build & Output):
1. **Production Branch = `main`** — if it's something else, pushes to main only create *Preview* deployments and your domain keeps serving an old broken production deployment. (Deployments tab: newest one must be labeled "Production", not "Preview".)
2. **Root Directory** = repo root (blank), not a subfolder.
3. **Ignored Build Step** = default (Auto), not a custom command that skips builds.
4. **Framework Preset = Other**, Output Directory blank/`public`.
5. Open the site via Deployments tab → newest → **Visit** button (rules out a stale bookmarked URL).

## Step 3 — Apply, push, verify
- Fix whatever Step 1/2 reveals (config change if needed, pushed to origin/main), wait for the production build, and verify the production URL with curl end-to-end.
- Reminder: `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` must exist in Project → Settings → Environment Variables, or the `/api/*` endpoints will 500 once pages load.
- If you paste your site URL, I'll verify it directly instead of relying on the dashboard.