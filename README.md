# Autop landing

Source of autop.dev, the public site of Autop, the Development Autopilot.

Part of [Autop](https://github.com/autop-dev/autop), the Development Autopilot.
**New here? Start at the [main repository](https://github.com/autop-dev/autop)** for
what Autop does, the architecture and how to get a first run.

- Ideas, missing workflows and setup problems: [tell us here](https://github.com/autop-dev/autop/issues/new/choose). A short description is enough.
- Security reports: see [SECURITY.md](SECURITY.md). Please do not open a public issue.
- Licence: [Apache-2.0](LICENSE).

The site has a single "Join the waitlist" action (GitHub sign-in at
`https://app.autop.dev`) and native HTML FAQ disclosures. All page assets are
served locally; there is no signup form, receiver connection, analytics, or
live console API.

The operator-approved redesign from PR #23 now lives directly in `public/`.
Its task journey, autonomy controls and parallel projects are fictional local
demos. The install guide retains its existing stylesheet. Product and design
decisions are recorded in `autop-dev/control/specs/013-landing-repositioning/`.

## Local use

```sh
npm ci
npx playwright install chromium
npm run test:site
python3 -m http.server 4173 --directory public
```

Open <http://127.0.0.1:4173>. Tests start their own server with the production
hosting headers and check keyboard navigation, native disclosures without
JavaScript, external requests, font fallback, responsive layouts, and the
installer. Node tests cover the demo state machines; browser checks exercise
all six journey stages, approval and escalation holds, and shared pause controls.
Homepage screenshots are saved to ignored `screenshots/`;
`UPDATE_SCREENSHOTS=1 npm run test:site` also captures the install guide. CI
uploads the captures as `screenshots-<head sha>`.

## Visual verification

A test run writes these captures to the ignored `screenshots/` directory:

- `viewport-1280.png`: desktop, 1280×900
- `viewport-390.png`: mobile, 390×844
- `full-1280.png`: full desktop page
- `full-390.png`: full mobile page
- `parallel-1280.png`: project diagram, desktop
- `parallel-390.png`: project diagram, mobile

## Typography

The Latin variable WOFF2 subsets of JetBrains Mono and Geist (weights 400–600)
are bundled in `public/fonts/`. They were downloaded from Google Fonts on
2026-09-28. The corresponding SIL Open Font License notices are bundled
alongside them, from `google/fonts`’s `ofl/jetbrainsmono/OFL.txt` and
`ofl/geist/OFL.txt`. System monospace and sans-serif fonts provide fallbacks.
No font service is contacted by the page.

## Hosting

Firebase Hosting publishes only `public/` to `autop.dev`. `firebase.json`
supplies the strict Content-Security-Policy and other response headers. Pull
requests run the site and installer checks without deployment credentials. A
push to `main` runs only the deploy job, which publishes **only** the landing
site; the checks the PR passed are not repeated on the merge commit (control
C80). A manual run of the CI workflow on `main` runs the checks and deploys the
current head.
Superseded commits are skipped, and main-branch runs are serialized so a live
release is not interrupted by another push.

Deployment uses GitHub OIDC. Google accepts only the numeric `autop-dev/landing`
repository/owner IDs, `main`, and this repo’s `.github/workflows/ci.yml` on push
or manual dispatch. No Firebase token or service-account key is stored in
GitHub. The deployment account has Firebase Hosting Admin; the CLI target
limits this workflow to the landing site. The console site is not deployed.

Inspect the **deploy landing** job and its summary in GitHub Actions for the
released commit. To roll back, revert the offending commit on `main` and let
the same checks and deployment run. Re-running an old commit is intentionally
skipped by the current-head guard.

The operator authorized automatic landing releases on 2026-09-29. Other
production infrastructure changes retain the workspace approval requirements.
Authentication follows the [Google auth action](https://github.com/google-github-actions/auth)
and [Firebase CLI ADC guidance](https://firebase.google.com/docs/cli#cli-ci-systems).
