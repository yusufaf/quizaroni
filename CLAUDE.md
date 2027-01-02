# Release & Issue Tracking

Versioning is one repo-wide line via release-please (`release-please-config.json`, `.release-please-manifest.json`): a single `quizaroni` component at the root, tagged `vX.Y.Z`. The release PR also bumps the `apps/web`, `apps/server` and `apps/api` package.json versions. Publishing a release runs `.github/workflows/release.yml`, which attaches the five binaries and pushes `ghcr.io/yusufaf/quizaroni`. The `web-v*`/`api-v*` tags are history from before the switch.

## User-facing release notes

- https://docs.quizaroni.com/whats-new/ (`docs/src/content/docs/whats-new.md`) tells users what changed. `/release-notes` (`.claude/skills/release-notes/SKILL.md`) drafts it. Only Yusuf can start it, so remind him before a release PR is merged: run `/release-notes`, merge its PR, then run `/release-notes check`.
- Don't edit the release PR by hand. release-please rebuilds it and the edits are lost.

## Milestones

- One GitHub milestone per release, named to match the tag: `v0.4.0`.
- Milestones = "which release". Labels (`bug`, `enhancement`, ...) = "what kind". Don't use milestones as a kanban/status board.
- Only put issues in a milestone once they're actually committed to that release — an untargeted issue (like a large audit-sized item) stays milestone-less until it's scoped down into something a release can carry.
- Close a milestone once its release is tagged.

## Issue hygiene

- Merged PRs often reference an issue number in the title/commit (e.g. `(#32)`) without an actual `Closes #32` — this does **not** auto-close the issue. Check `gh issue view <n> --json state,closedAt` or the issue's linked-PRs before assuming an issue tracks *unshipped* work.

# Docs site

`docs/` is the documentation site at https://docs.quizaroni.com (Astro + Starlight, GitHub Pages).

- It's its own pnpm root (`docs/pnpm-workspace.yaml`, `docs/pnpm-lock.yaml`), outside the app workspace, because the workspace forces vite-plus-core on every package. Run `pnpm install`, `pnpm dev`, `pnpm check` and `pnpm build` from `docs/`. Root `pnpm lint` ignores it.
- `.github/workflows/docs.yml` builds it on PRs that touch `docs/` and deploys it only when a release is published (or by manual dispatch with a `ref`), so it never describes unreleased behaviour. A docs-only `docs:` commit doesn't cut a release.
- A user-visible change updates the docs in the same PR. Every `QZ_*` name in `USAGE` (`apps/server/src/config.ts`) needs an entry in `docs/src/content/docs/self-host/configuration.md`; `apps/server/src/config-docs.test.ts` enforces it.
- Writing rules: name UI elements word for word from `apps/web/src/i18n/locales/en/`, in bold. Write every step out in text; a screenshot only adds to it, with alt text that says what to notice. A page about a feature the server must switch on (classes, the class stream, AI chat) opens with a note naming the setting and linking to it on the configuration page.
- Pictures are made by the specs in `apps/web/docs-shots/`, never by hand, in the Quizaroni Light theme with invented sample data. Redo a picture in the PR that changes its screen.
  - `pnpm --filter @quizaroni/web docs:shots` rewrites the screenshots in `docs/src/assets/` that changed. Add `--update-snapshots=none` to only list them, or `-g <name>` for one.
  - `pnpm --filter @quizaroni/web docs:clips -g <name>` records a clip into `docs/public/clips/` (needs ffmpeg). Nothing tells you a clip is out of date, so check the ones whose screens changed. Without `-g` it records them all, and every file changes.
  - Prefer `detailShot`, a crop 720 to 900 px wide. The docs column is 720 px, so a whole window (`pageShot`) is too small to read and only shows where things are.
  - A picture goes after the whole numbered list it belongs to. Alt text is at most 150 characters: the screen, then the one thing to notice. A clip gets an `aria-label` and a caption starting "Clip, no sound:", and shows nothing the text doesn't say.
- Comparison pages (`docs/src/content/docs/compare/`): take competitor facts only from the competitor's own pages, and check claims about Quizaroni against the code and open issues. When a change affects a compared feature, update the page in the same PR. Move a page's checked-on date only after rechecking every source it lists; Quizlet's need a real browser.
- Hosting guides (`docs/src/content/docs/deploy/`): every step was run on a real server, so run a changed step before publishing it. Move a page's checked-on date only after rechecking its prices and sources. The image versions in them are updated by the release PR (`extra-files` in `release-please-config.json`).

# PR previews

Label a PR `preview` to deploy its full stack to https://quizaroni-preview.fly.dev (`.github/workflows/preview.yml`, `deploy/preview/`). Later pushes redeploy it while the label is on. There's one shared Fly app, so the last deploy wins: the PR's **View deployment** button and `/version.json` say which commit is live. Take the label off a PR you're done with.

- Sign in as `preview@example.com` with the `QZ_ADMIN_PASSWORD` Fly secret. Classes and the class stream are on. Sign-up needs an invite.
- Open it in a private window. PRs share an origin, so a normal window can show an earlier PR's cached app or hit a local database from a newer schema.
- Every deploy starts with an empty database (no volume, on purpose, so one PR's migrations never run on another's data), then `seed.mjs` adds sample sets. Migrating existing data isn't exercised. The data survives restarts, but Fly can still lose it by moving the machine. If the sample sets are missing, take the label off and add it again to redeploy.
- Keep `--ha=false` in the deploy: a second machine would have its own database.
- A PR with a merge conflict doesn't deploy, and GitHub shows no error. Fork, Renovate, Dependabot and release PRs are skipped.
- All visitors share one sign-in rate limit (10 a minute), since the rightmost `X-Forwarded-For` entry on Fly is the app's own address.
- No email, and no Google or GitHub sign-in.
- Set up once by hand: the Fly app and its `QZ_ADMIN_PASSWORD` secret, the `preview` label, and the `preview` GitHub environment holding `FLY_PREVIEW_API_TOKEN` (an app-scoped deploy token) and `PREVIEW_ADMIN_PASSWORD` (the same value as the Fly secret).

# Beta site

https://beta.quizaroni.com runs the latest `main` (`.github/workflows/beta.yml`, `deploy/beta/`), to catch bugs before a release. quizaroni.com stays on tagged releases. `/version.json` says which commit is live.

- Sign in as `beta@example.com` with the `QZ_ADMIN_PASSWORD` Fly secret. Anyone can reach the site, but sign-up needs an invite. Use test content only, never a copy of quizaroni.com's data.
- Its data stays between deploys, so use it now and then with sets, images and classes: that's what an upgrade is tested on. Use a normal browser window, so the web app's own stored data gets upgraded too.
- Classes, the class stream, leaderboards, textbooks and free image search are on. No email, no Google or GitHub sign-in, no analytics.
- A push deploys only if it's still the head of `main` once built. It doesn't wait for `ci`, so a commit that fails there can still reach the beta. Re-running an old run can replace a waiting deploy; if the beta is then behind `main`, run the `beta` workflow by hand.
- All visitors share one sign-in rate limit, as on the PR preview, so someone hammering it can lock you out until they stop.
- Keep `--ha=false` in the deploy: a second machine would have its own database.
- An older build refuses a database a newer one upgraded, so don't roll back. Fix `main` first, or the same migration runs again. Then, if the data is damaged:
  1. `fly volumes list -a quizaroni-beta`, then `fly volumes snapshots list <volume id>` to pick a daily snapshot (kept 14 days).
  2. `fly machine destroy <machine id> --force -a quizaroni-beta`.
  3. `fly volumes create data --snapshot-id <snapshot id> -s 1 -r sjc --snapshot-retention 14 -a quizaroni-beta`, then `fly volumes destroy <old volume id>` (before deploying, so the deploy can only pick the new one).
  4. Run the `beta` workflow by hand.
- If the data doesn't matter, leave out `--snapshot-id` for an empty volume, then add the sample sets with `PREVIEW_URL=https://beta.quizaroni.com PREVIEW_ADMIN_EMAIL=beta@example.com PREVIEW_ADMIN_PASSWORD=... node deploy/preview/seed.mjs`.
- Set up once by hand: the Fly app, its `data` volume and `QZ_ADMIN_PASSWORD` secret, the DNS record and certificate, and the `beta` GitHub environment (limited to `main`) holding `FLY_BETA_API_TOKEN`, an app-scoped deploy token.
