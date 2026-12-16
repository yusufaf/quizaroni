# Release & Issue Tracking

Versioning is one repo-wide line via release-please (`release-please-config.json`, `.release-please-manifest.json`): a single `quizaroni` component at the root, tagged `vX.Y.Z`. The release PR also bumps the `apps/web`, `apps/server` and `apps/api` package.json versions. Publishing a release runs `.github/workflows/release.yml`, which attaches the five binaries and pushes `ghcr.io/yusufaf/quizaroni`. The `web-v*`/`api-v*` tags are history from before the switch.

## Milestones

- One GitHub milestone per release, named to match the tag: `v0.4.0`.
- Milestones = "which release". Labels (`bug`, `enhancement`, ...) = "what kind". Don't use milestones as a kanban/status board.
- Only put issues in a milestone once they're actually committed to that release — an untargeted issue (like a large audit-sized item) stays milestone-less until it's scoped down into something a release can carry.
- Close a milestone once its release is tagged.

## Issue hygiene

- Merged PRs often reference an issue number in the title/commit (e.g. `(#32)`) without an actual `Closes #32` — this does **not** auto-close the issue. Check `gh issue view <n> --json state,closedAt` or the issue's linked-PRs before assuming an issue tracks *unshipped* work.

# Docs site

`docs/` is the documentation site at https://docs.quizaroni.yusufaf.dev (Astro + Starlight, GitHub Pages).

- It's its own pnpm root (`docs/pnpm-workspace.yaml`, `docs/pnpm-lock.yaml`), outside the app workspace, because the workspace forces vite-plus-core on every package. Run `pnpm install`, `pnpm dev`, `pnpm check` and `pnpm build` from `docs/`. Root `pnpm lint` ignores it.
- `.github/workflows/docs.yml` builds it on PRs that touch `docs/` and deploys it only when a release is published (or by manual dispatch with a `ref`), so it never describes unreleased behaviour. A docs-only `docs:` commit doesn't cut a release.
- A user-visible change updates the docs in the same PR. Every `QZ_*` name in `USAGE` (`apps/server/src/config.ts`) needs an entry in `docs/src/content/docs/self-host/configuration.md`; `apps/server/src/config-docs.test.ts` enforces it.
- Writing rules: name UI elements word for word from `apps/web/src/i18n/locales/en/`, in bold. Write every step out in text; a screenshot only adds to it, with alt text that says what to notice. Screenshots come from a local dev instance with seed data, in the Quizaroni Light theme at a fixed width, stored in `docs/src/assets/`. A page about a feature the server must switch on (classes, the class stream, AI chat) opens with a note naming the setting and linking to it on the configuration page.
