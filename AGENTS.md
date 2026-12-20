# Repository instructions

This file is the canonical source for repository-specific agent instructions.

## Project context

Cary Bengals Fantasy Football is a Next.js 13.5 App Router site using TypeScript, Tailwind CSS,
Supabase, and Netlify. League members live in `data/members.ts`; public articles, teams, and
poll data are Supabase-backed. The ESPN service in `backend/` securely fetches team metadata;
public pages must never call ESPN directly or expose ESPN credentials.

## Cost constraint

Everything in this project must be free, now and in the future. Do not introduce any service,
library, or infrastructure that requires payment today or is likely to later (paid tiers, usage
billing, purchased domains, credit-card-gated trials). Prefer options whose free tier is a
long-standing, stable offering; before proposing a new dependency, state what it costs and what
would trigger a charge. Current stack (Netlify, Supabase, Render, GitHub Actions) is all on free tiers.

**Limit releases.** Netlify credits on the free tier are limited, and every `develop` → `main`
merge publishes a production deploy that spends them. Batch finished feature work on `develop` and
release it together, not after each PR. Don't propose or open a release PR until the planned set of
work is complete, unless the user asks for one (for example, for an urgent fix).

## Commands

```bash
yarn dev
yarn build
yarn serve
yarn lint
```

There is no JavaScript test framework. ESPN backend tests live under `backend/tests/`.

## Data and authentication

Supabase Auth gates `/admin`; accounts are invited through the Supabase Dashboard. The
`commissioner` role controls poll administration and ESPN team synchronization. Current poll
rankings and team metadata are stored in Supabase; legacy `data/pollData.ts` is not the current
source of truth.

Required/optional environment variables include `NEXT_PUBLIC_SUPABASE_URL`,
`NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, optional analytics values, and server-only
`ESPN_SERVICE_URL`/`ESPN_SERVICE_TOKEN`. Never commit secrets, local environment files, ESPN
cookies, or service tokens.

## Conventions

Tailwind uses orange as the primary color and Space Grotesk as the font. Husky and lint-staged
format and lint staged files. Update `next.config.js` CSP rules when adding external assets.

## Detailed architecture

League members are a typed array in `data/members.ts` (exported `Member` type and `members`).
`layouts/` contains page-level templates, while
`components/` contains reusable UI pieces. Client components use the `'use client'` directive.

Pliny provides analytics wrappers, command-palette search (fed by `/api/search-index`, which reads published
articles from Supabase), and content utilities. The main configuration files are:

- `data/siteMetadata.js` — site title, URLs, analytics and search settings
- `data/headerNavLinks.ts` — navigation items
- `data/members.ts` — league member profiles (slug is the stable ID articles reference)
- `css/tailwind.css` and `tailwind.config.js` — application styling

## Authentication details

- `lib/supabase/client.ts` is the browser client for interactive authenticated components.
- `lib/supabase/server.ts` is the server client for Server Components and Route Handlers.
- `lib/supabase/middleware.ts` and `middleware.ts` refresh sessions and protect `/admin` routes.
- `app/auth/callback/route.ts` exchanges the Google OAuth code for a session.

There is no self-registration; accounts are invited through Supabase Dashboard → Authentication →
Users. Access uses `app_metadata` roles. `admin` grants `/admin` access, while `commissioner` is a
separate role for poll administration, member ballot visibility, team management, and ESPN sync.
Login failures should remain generic to avoid user enumeration.

## Content workflows

- New league members are entries in the `members` array in `data/members.ts` with required `slug`
  (stable, referenced by article `author_slug`), `name`, and optional
  `avatar`, `email`, `twitter`, `linkedin`, and `github` fields.
- Press conference entries are Supabase-backed (`press_conferences` table); a commissioner adds
  them from `/admin/commissioner`, not by editing a file. `data/projectsData.ts` no longer exists.
- Current poll rankings and team metadata belong in Supabase; do not treat legacy
  `data/pollData.ts` as the current poll source of truth.
- New article work belongs in the Supabase-backed article workflow and should preserve stable
  article slugs and team IDs.

## Build and review notes

- Netlify uses Node 18, Yarn 3.6.1, and the Next.js runtime plugin. `netlify.toml`'s
  `build.command` is `yarn build` -- run that exact command locally before opening a PR, not just
  `yarn lint`. `yarn build` also runs the TypeScript check that `yarn lint` alone does not, and is
  the only local command that reproduces what Netlify actually runs.
- `yarn build` succeeds without a real Supabase project as long as `NEXT_PUBLIC_SUPABASE_URL`
  contains the literal substring `your-project-ref` (see `.env.example`) and
  `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` is any non-empty string; code paths that check for that
  substring fall back to local fixture data instead of calling Supabase.
- Pre-commit hooks (Husky + lint-staged) run ESLint and Prettier, but only on staged files.
  `package.json` is missing Husky's `prepare` script, so `yarn install` never wires up
  `core.hooksPath` and these hooks never actually run -- if you're on a checkout from before this
  was fixed, run `yarn prepare` once by hand. Pre-push runs the full `yarn build`, matching
  Netlify exactly, as a second layer since staged-file linting alone wouldn't catch every case
  (e.g. GitHub-web edits or squash merges that never touch a local working tree at all).
- GitHub Actions (`.github/workflows/ci.yml`) runs on every pull request against `develop` or
  `main`: a `frontend-build` job (`yarn lint` + `yarn build`, same command Netlify runs) and a
  `backend-tests` job (`ruff`, `black --check`, `pytest` under `backend/`). This is the backstop
  for cases where local hooks are bypassed entirely.
- There is no JavaScript test framework; run targeted TypeScript/ESLint checks and backend tests
  when relevant.
- Update CSP rules when adding external scripts, images, analytics, or API domains.
- Create feature branches from `develop`.
- Claude Code's new worktrees start from `origin/main`. For feature work, before making changes,
  run `git fetch origin && git switch -c feature/<name> origin/develop` inside the worktree.
- In a new worktree, run `yarn install` before building (and `uv sync` in `backend/` for backend
  work). `.worktreeinclude` copies the env files into worktrees Claude Code creates; after a manual
  `git worktree add`, copy them yourself.
- Open pull requests against `develop`, not `main`.
- Close an issue as soon as its PR merges into `develop`; don't wait for the release to `main`.
  GitHub's `Closes #N` keyword only auto-closes on merges to the default branch (`main`), so after
  merging into `develop`, close the issue by hand with `gh issue close <N> --comment "Merged in #<PR>"`.
  Still put `Closes #N` in the PR body so the issue is linked.
- Netlify Deploy Previews: every PR into `develop` (or `main`) gets a preview. `develop` is a
  Netlify branch-deploy branch only to enable that; `netlify.toml`'s `[context.branch-deploy]`
  `ignore = "exit 0"` skips the push-to-`develop` build, so only `main` publishes production.
  Netlify never removes previews on its own, so once a PR is merged or closed, delete its preview
  (Netlify UI → Deploys → Options → Delete deploy, or
  `npx netlify-cli api deleteDeploy --data '{"deploy_id":"<id>"}'`). Don't leave previews for
  finished features up, and never delete the production deploy or a preview for a still-open PR.
- Do not commit directly to `develop`.
- Keep changes focused and use separate pull requests for unrelated work.
- Run the relevant checks before opening a pull request.
- `develop` is protected by a repo ruleset ("Protect Develop", id `25548591`) blocking deletion and
  non-fast-forward pushes. A `develop` → `main` release PR uses `develop` itself as the head
  branch, so without this ruleset, merging one triggers the repo's "automatically delete head
  branches" setting and wipes `develop` off the remote — happened twice before the ruleset existed
  (recovered via `git checkout develop && git merge origin/main --ff-only && git push origin
develop`). If this ever recurs, check the ruleset is still active before assuming those recovery
  steps are needed.
