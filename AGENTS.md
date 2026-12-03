# AGENTS.md — autopilot-landing

In-repo discipline for the Autopilot landing page. Cross-repo coordination lives
in the workspace-root `AGENTS.md` (canonical copy: `autop-dev/control`).

## What this repo is

A self-contained static site (HTML/CSS/vanilla JS) in `public/` (the only
directory Firebase Hosting deploys), with
a Playwright browser smoke suite under `tests/`. Besides the pages, `public/`
publishes the crawler files (`robots.txt`, `sitemap.xml`), the `404.html`
page Firebase serves for unknown paths, and the share image and logo PNGs
rendered by `tests/make-images.mjs` from the committed `tests/*-card.html`
fixtures. It is **independent of the
receiver** in the Autopilot core: no API calls to it, no shared code, no captured
dashboard or customer data. The demo console runs only on hand-authored,
fictional fixtures.

## Gates

```bash
npm ci
npx playwright install chromium   # one-time
npm run test:site
```

Screenshot-verify desktop and mobile widths for every visual change, and attach
the screenshots to the PR's *Visual verification* section.

## Code review focus

- **Claim accuracy.** Every product statement must be backed by the pinned spec
  (`spec.md`/`plan.md`). Execution is currently customer-run and local. Hosted
  coordination, managed runners and project readiness are *planned* and must be
  labelled that way. No security/compliance guarantees, pricing, CLI or company
  claims.
- **No dead or leaking links.** In-page anchors only, unless the spec says
  otherwise. Spec 013 allows exactly these exceptions: `/install` (and `/` from
  the install page), `https://app.autop.dev` for "Sign in" and "Join the
  waitlist", and `https://github.com/autop-dev/skills` on the install page
  only. Spec 025 adds the site's own pages under `public/` (clean URLs such
  as `/install`, plus `/#section` anchors) and its crawler files as allowed
  destinations; the two public GitHub URLs `https://github.com/autop-dev` and
  `https://github.com/autop-dev/skills` may also appear in structured-data
  `sameAs`, which is not a visible link. Links open in the same tab. No private repository URLs, no invented
  destinations, no forms that collect data.
- **Network isolation.** After the page loads, it must make no requests to the
  receiver, GitHub or any third party.
- **Accessibility.** Keyboard focus is visible, reduced motion is respected, and
  no page-level horizontal overflow at narrow widths.
- **Automatic landing deployment (operator-approved 2026-09-29).** A push to
  `main` runs only CI's `deploy` job, which deploys Hosting target `landing` to
  `autop.dev`; the gate ran on the PR and is not repeated (control C80). PRs
  are test-only. The deploy job uses repository/workflow/branch-restricted GitHub
  OIDC; never add a long-lived Firebase token or service-account key. Keep every
  site file under `public/`, and never put secrets, notes or tooling there,
  because everything in it is published. Other production changes still need
  the approvals required by the workspace rules.
- **CSP.** `firebase.json` sends a strict Content-Security-Policy. A new
  external origin needs a spec change first, then a CSP change.

## Conventions

Trunk-based: branch off `main`, one PR per story, squash-merge, Conventional
Commits. Label every PR `autopilot`.
