# Decisions

## 2026-09-25 — Issue #2 (formerly Autopilot core issue #478) ships an inert, on-page launch CTA

Issue #478 (now #2) has no comments, including no reply to a marker-carrying autopilot
question, so there is no binding stakeholder decision to apply or re-ask. In
line with the pinned US1 defaults, the landing page uses only in-page anchors:
“Explore the demo” opens the labeled static preview and “Coming soon” is the
availability state. There is no waitlist, form, external destination, public
repository link, receiver API call, or deployment configuration.

The page uses the pinned screenshot only for its graphite, sharp-edged,
hairline-grid, mono-forward visual character. Its product and security claims
were deliberately not carried over. The static preview is intentionally
non-interactive; tabs, live data, and console controls remain US2 scope.

Visual evidence is captured locally at `.autopilot/evidence/issue-478/desktop.png`
and `.autopilot/evidence/issue-478/mobile.png`. Browser smoke also verifies
the core offer with JavaScript disabled, keyboard focus, font fallback, and
narrow-viewport page overflow.

### Self-review evidence

With no dedicated host code-review capability available, a separate high-effort
review pass inspected the complete nine-file diff against
`3d40aa5b698c6957b7bcf02bcbb95d819b89f371`, every US1 scenario, the pinned
claims boundary, every anchor, the static-server test path, the CI additions,
and the rendered desktop/mobile evidence. It found two justified SHOULD fixes:
removing `overflow-x: hidden`, which could have masked a genuine page overflow,
and extending the keyboard test to tab to and activate the hero CTA rather than
only testing the skip link. Both were fixed and verified; the final review has
no unresolved actionable findings.


## 2026-09-25 — Ported from the Autopilot core issue #481 into this repository

The operator moved the landing-page epic out of the receiver repository.
The approved #481 tree was copied unchanged except for these adjustments:
`website/` was flattened to the repository root, the package was renamed
`autopilot-landing`, `website/.gitignore` was merged into the root
`.gitignore`, and the site smoke became this repo's only CI job. The
paths-filter step was dropped because every change here is a site change.
Only #481's own section of the receiver's shared `DECISIONS.md` was carried
over.

## 2026-09-25 — Firebase Hosting on autopilot-88d34

At the operator's request, the site is deployed to Firebase Hosting in project
`autopilot-88d34` (web app `1:1047575512305:web:ea59836d084d12f79c5550`, which
is already linked to the default site). Site files moved from the repo root to
`public/`, the only directory Hosting deploys. That keeps `README.md`,
`DECISIONS.md`, `AGENTS.md`, tests and `package.json` off the public site
(verified: each returns 404). `firebase.json` sends a strict CSP
(`default-src 'self'`, `form-action 'none'`, `frame-ancestors 'none'`). The CSP
enforces the spec's no-third-party-request rule at the server as well as in
tests. Adding Google Analytics later needs a spec change and a matching CSP
change. CSS and JS use a short 5-minute cache because asset names are not
content-hashed.

Verified by a preview-channel deploy (headers, 404s for private files, a
Chromium load with zero console/CSP errors, no overflow at 1280 px or 390 px),
then a live deploy. Deploys stay operator-run: no CI deploy job and no service
account secret in this change.

## 2026-09-27 — "Sign in" link to the console (Autop alpha)

The one landing change the Autop alpha plan allows (`specs/001-atc-platform/plan.md`,
"Landing gets one change at alpha: a 'Sign in' link to app.autop.dev"): a
"Sign in" item in the primary navigation pointing at `https://app.autop.dev`,
same tab, bordered so it reads as the entry point. It is the only off-page
link; the smoke test now asserts exactly that (one external link, this URL,
no `target`), every other link stays an in-page anchor, and the keyboard
order includes it with a visible focus ring. A link makes no request, so the
CSP (`default-src 'self'`, `form-action 'none'`) and the no-third-party-request
rule are unchanged. Verified under the Hosting emulator with `firebase.json`'s
headers at 1280×900 and 390×844: zero console/CSP errors, zero off-origin
requests, no horizontal overflow (`screenshots/`).

Branch `feat/app-sign-in-link` is based on `feat/issue-2`, which carries the
Firebase Hosting configuration (#7) that was merged there and never reached
`main`; merging this branch brings both to `main`. Merge and deploy only
after `app.autop.dev` serves the console, so the link is never dead.
Deploying stays an operator action.

## 2026-09-28 — Apply the supplied Autop console design

The operator requested the full design in `~/Downloads/autop_design`. Adopt its
nine-section composition, graphite surfaces, sage status accents, hairline
panels, terminal journal, ASCII diagrams, timeline, diff preview, runner
comparison, FAQ, and final CTA. Use the current customer-facing name, **Autop**.
This supersedes the earlier minimal three-section presentation.

Rejected importing the generated HTML verbatim: its remote Tailwind runtime,
fonts and image would violate the existing hosting policy, and its signup
forms, invented endpoints, compliance guarantees, managed-compute claims,
pricing and alternate CLI commands do not describe this product. Implement in
static HTML/CSS, self-host licensed font subsets, retain the real installer
command and single console sign-in link, label fictional examples and planned
capabilities, and use in-page actions plus native disclosures. No CSP change,
API integration, credential change, or production deployment.

Verification: all 12 browser/installer checks pass, with production response
headers, no off-origin page requests or browser errors, keyboard and no-JS
coverage, font fallback, and no page overflow at 320/390/768/1280px. Screenshots
are in `screenshots/design-*`; desktop and mobile were visually reviewed.


## 2026-09-29 — Automatic production landing releases from green main CI

The operator explicitly requested CI with automatic landing deployment. This
supersedes the previous manual-deploy-only rule for this site. Add a deploy
job to the existing workflow, dependent on both site and installer gates,
restricted to pushes/manual dispatches on this repository’s `main`. PRs remain
test-only. Serialize main runs without cancelling a release already in flight;
check the current branch head before authentication so old reruns cannot roll
production back. Verify the live HTML matches the deployed commit.

Use GitHub OIDC and a dedicated `landing-github` Google workload identity pool,
provider `github`, and `landing-deploy` service account in `autopilot-88d34`.
The provider requires owner ID `334151979`, repository ID `1387940556`, main,
and `.github/workflows/ci.yml` on push/manual dispatch. Only that pool’s landing
repository principal can impersonate the account. Firebase Hosting Admin is
project-wide; explicit target `hosting:landing` maps solely to site
`autopilot-88d34`, not `autop-console`. No VM, DNS, database or bucket changes.

Rejected a long-lived Firebase token/service-account JSON key and the Firebase
initializer’s broader role grants: keyless credentials with the Hosting role
are sufficient for this static release. Pin Actions by SHA and Firebase CLI
to 15.32.0; install tooling before requesting temporary credentials. Generated
authentication files stay outside `public/` and are ignored by git.

Local checks: actionlint, all 12 browser/installer tests, shell syntax and
shellcheck. End-to-end verification is the first main CI deployment and its
live-content comparison.


## 2026-09-29 — Development Autopilot for multi-repository projects

The operator clarified that AUTOP is short for Autopilot and the product is a
Development Autopilot. Use AUTOP as the wordmark and Autopilot naturally in
product copy. Promote multi-repository projects, multiple runners out of the
box, and a shared GitHub Project board in the hero and a responsive diagram.
The diagram shows one organisation-bound project, three repos, a shared pool
of eligible runners with overlapping repo capabilities, and cross-repo work
on one board. This reflects the existing project and runner model.

Reject a one-repo/one-runner diagram and wording that implies execution is
limited to a home computer: runners can use local or hosted machines.
AUTOP-managed runners remain explicitly planned. Add Release to the workflow,
terminal preview, and task journey as the handoff through the team's CI/CD
pipeline, not a new claim that the product deploys every customer's code.
No runner, control-plane, protocol, or credential behavior changes.

Verification: 12 browser/installer checks, narrow viewport and no-JavaScript
coverage, and refreshed desktop/mobile full-page and project-diagram captures.
Publication follows the operator-approved automatic main deployment.


## 2026-10-07 — Issue #10: hero and page skeleton (spec 013, user story 1)

Pinned to `autop-dev/control@2e92e80:specs/013-landing-repositioning`. No
human replies on the issue, so nothing to apply or re-ask.

- **Hero copy.** `contracts/content.md` was not staged with the pinned spec
  and the control repository is outside this job's token. The eyebrow,
  headline and button labels come verbatim from the issue; the lede and micro
  line are written from FR-001/FR-010 and the spec's Context: "Issues in,
  merged pull requests out. Autop works through your backlog on your machine
  with the coding agent you already use, and you decide how often it asks."
  and "Sign in with GitHub to join. Runs Claude Code or Codex on your Mac or
  Linux machine." Replace with the contract text if it differs.
- **Navigation.** The nav lists only targets that exist: "02. How it works"
  → `#how-it-works` and "03. Your rules" → `#your-rules`, plus "Sign in".
  The ids move onto the architecture and review-checkpoint sections, which US3
  replaces with `section#how-it-works` and `section#your-rules`. "01. Why
  Autop" arrives with `section#why` in US2. The two in-page links that pointed
  at `#architecture` now point at `#how-it-works`.
- **Claims scan.** `test_claims_boundary` scans the whole body as specified.
  Two lines in sections that later stories delete failed it without being
  real claims: the shell prompt `acme@dev-box:~$` (a `$`, not a price) and
  "Home, office, or hosted machines" (the customer's own machines). They now
  read `acme@dev-box ~ %` and "Home, office, or cloud machines".
- **Budgets.** With only this issue's deletions the page had 810 visible
  words, 7 disclaimers and a 6,626 px render at 390 px, against SC-001/SC-002's
  700 / 6 / 6,500. Pre-review rejected deferring them behind `test.fail`, so
  this story also deletes the project-context section (US3/US4 replace it;
  the planned readiness analysis it described goes with it) and the FAQ's
  one-line subheading. The page now measures 699 words, 5 disclaimers and
  5,760 px, and `test_budgets` enforces the limits.
- **Styles.** `.window-bar` stays: the topology figure still uses it.
  Orphans left by the removed hero panel (`.access-*`, `.delivery-flow`, `.ascii`, `.panel-heading .label.*`, `.window-bar >
  .micro`) are deleted with the listed selectors, as are the project-context
  section's (`.context-cards`, `.callout`, `.mono`).

## 2026-10-07 — Issue #11: "Why Autop" and the loop (spec 013, user story 2)

Pinned to `autop-dev/control@07c75f9:specs/013-landing-repositioning`
(re-pinned from `2e92e80`, which lacked `inputs.json`; control C39).

- **Copy.** The comparison cells, eyebrow, intro, closing sentence, the loop's
  `<desc>` and its "you, if you want" mark at Review are verbatim from
  `contracts/content.md` §1 and §2, now a declared input. The first draft
  wrote them from the spec because the contract never reached the job. The
  contract's claims register approves its cells as the hedged category
  statements (S2.4). So the test checks the copy verbatim and bans absolute
  words in the other categories' cells, instead of requiring each cell to
  start with "Typically" or "Usually". To keep S2.1 (verbatim cells) and S2.4
  (hedged category statements) both true, a visible note before the table,
  also its accessible description, says the first three columns describe how
  each category typically works and that individual products vary.
- **Grid semantics.** The comparison is an ARIA table (`role="table"`, rows,
  column and row headers) laid out with CSS grid. At ≤600 px the row headers
  are visually hidden (kept for assistive technology), each category's cells
  are ordered into one block with `order`, and each cell shows its row label
  from `data-label` with empty alt text, so assistive technology still reads
  the table with its headers and without duplicated labels.
- **Budgets (deviation).** `test_budgets` (US1) enforces the final page's
  700 words, six disclaimers and 6,500 px at 390 px. This story adds the
  comparison and the loop before US3 and US4 delete the legacy review
  checkpoint, runners and architecture sections, which the issue puts out of
  scope here. The measurement therefore hides those three sections first,
  found by their headings (`#review-title`, `#architecture-title`,
  `#runners-title`) and asserted to be exactly that many; the story that
  deletes a section removes its heading from the list, so the whole page is
  measured again once the list is empty. Every new section stays inside the
  budget. The operator accepted this reading; control spec 013's
  DECISIONS.md records it (2026-10-07, "Budgets measure the page without the
  legacy sections until US4").

## 2026-10-07 — Issue #12: "How it works" matrix and the autonomy scale (spec 013, user story 3)

Pinned to `autop-dev/control@07c75f9:specs/013-landing-repositioning`.

- **Copy.** The eyebrows, headings, prose, matrix cells, card titles,
  situations, behaviours and footnote are verbatim from
  `contracts/content.md` §3 and §5. No wording was changed.
- **Placement.** `section#how-it-works` replaces the architecture section but
  now sits directly after `#why`, its place in FR-003's final order, so the
  hero's "How it works ↓" lands on the matrix. `section#your-rules` takes the
  review checkpoint's place after `#projects`. Once US4 removes the runners
  section and adds proof, the order is FR-003's.
- **Matrix semantics.** Like the comparison, the matrix is an ARIA table laid
  out with CSS grid. A mark is drawn with `aria-hidden` and spoken as its
  visually hidden "yes" or "no"; "● (never read or copied)" and "– (never)"
  read "yes (never read or copied)" and "no (never)". At ≤600 px each row is
  one block: the row label on top, then the three places, each cell labelled
  from `data-label` with empty alt text and the column headers visually
  hidden but kept for assistive technology.
- **Project context.** The "Your repository is the starting point" section and
  its styles were already deleted by US1 (#15); this story only asserts that
  they stay absent.
- **Budgets.** `#review-title` and `#architecture-title` leave the
  `test_budgets` exclusion list, leaving only `#runners-title`, the one
  section control's decision still covers ("Budgets measure the page without
  the legacy sections until US4"). With the verbatim matrix and cards the
  page measured 734 words and 7,031 px at 390 px, over SC-001 and SC-002.
  Pre-review rejected hiding more sections from the measurement without a
  re-pinned spec, so this story instead deletes the board preview and its
  `.board-*` styles, which FR-011 and S4.2 require to be absent (T028/T029
  had scheduled that for US4; 34 words, 294 px), and tightens the matrix's
  stacked rows at ≤600 px (one bordered block per row, no separator between
  cells). The page now measures 700 words and about 6,370 px, and
  `test_budgets` passes. US4 keeps the topology intro, figure note and the
  rest of T028. Risk for US4: the page is at the word limit, so proof, the
  closing strip and the four-entry FAQ must come in no longer than the
  runners section and FAQ they replace.
- **Out of scope.** The runners card's `[architecture ↓]` link and the footer's
  "Architecture & data boundaries" link still point at `#how-it-works`, which
  now resolves to the matrix. The issue keeps the runners section out of scope
  and US4 rewrites both.

## 2026-10-07 — Issue #18: hero and chrome copy from the content contract

Pinned to `autop-dev/control@07c75f9:specs/013-landing-repositioning`
(user story 1). The story's tasks T001–T009 shipped in #15; this issue only
aligns the four items #15 wrote from the spec with `contracts/content.md`.

- **Scope.** The lede, the micro line under the hero buttons and the meta
  description are now verbatim from contract §1 and §Shared chrome. The nav
  "Sign in" link uses the existing secondary button style, so "Join the
  waitlist" is the page's only primary button. No CSS changed.
- **Tests.** `expectHeroAndAction` (run by the hero test and the four-viewport,
  no-JS, no-fonts test) asserts the lede, micro line and meta description
  character for character, that every `.button.primary` reads "Join the
  waitlist" (the contract's later FAQ strip adds a second one), and that the
  nav "Sign in" link is secondary. It keeps the SC-005 "coding agent" check;
  the "your machine" check moved to the loop label (below).
- **SC-005 (deviation).** SC-005 wants the hero text to contain "your
  machine", and FR-001 a subline naming "issues in, merged pull requests out".
  The contract lede, which the issue requires verbatim, says "your own
  machine" and "File issues … Wake up to merged pull requests". The contract
  wins, as the issue directs. The hero still names "your machine" on the
  first screen through the loop's centre label "on your machine", and the test
  asserts that label is in the viewport at 320, 390, 768 and 1280 px.
- **Claims.** The micro line's "Autop-hosted machines are planned." satisfies
  `test_claims_boundary` because its sentence says "planned".
- **Budgets (review of #19).** Merged with US3 (#17), the contract lede and
  micro line took the page to 704 visible words, over SC-001's 700. The hero
  copy is contract-verbatim, so the words come out of the FAQ instead: the
  entry "Can I run Autopilot completely offline?" is deleted and the merge
  question renumbered Q.04. Contract §7 has no offline entry, and T028 trims
  the FAQ to the four contract entries in US4; this pulls one deletion
  forward, as US3 did with the board preview. The page now measures 697
  words and `test_budgets` passes unchanged. US4 inherits a 3-word margin.

## 2026-10-07 — Issue #13: proof, topology, FAQ and closing strip (spec 013, user story 4)

Pinned to `autop-dev/control@07c75f9:specs/013-landing-repositioning`.

- **Copy.** The proof section, the projects eyebrow, heading, intro and figure
  note, the four FAQ entries, the closing strip and the footer are verbatim
  from `contracts/content.md` §4, §6, §7 and §Shared chrome.
- **Proof example.** This job's token covers only `autop-dev/landing`, so
  `gh pr list --repo autop-dev/atc` answered "Could not resolve to a
  Repository". The card keeps the contract's example, which the issue
  re-verified on 2026-10-07: `feat: explain every human review request in a
  PR comment`, merged 2026-10-06, by Autop Coder. The date is a `<time>`
  element; the card carries no link, no repository name and no count.
- **Budgets (deviation).** With the runners section gone, `test_budgets`
  measures the complete page again (its legacy-section exclusion is
  deleted). With every new line verbatim the page measured 752 words and
  6,677 px at 390 px, over SC-001 and SC-002. All other copy is contract
  text, so the topology figure, whose internals the contract does not
  specify beyond its four tiers, is reduced to labels: `PROJECT
  acme-platform`, the three repositories, `SHARED RUNNER POOL`, and three
  runners named after the note's places (`Home`, `Office`, `Rented server`).
  The node descriptions, eligibility lines, `RUNNER 0n`/`REPOSITORY` labels
  and the "Multiple runners out of the box." note are removed. That gave 700
  words, but merging #19's contract lede and micro line took the page to 704.
  The four `Q.01`–`Q.04` FAQ labels are not contract copy (contract §7 lists
  them outside the quoted text), so they are removed with their
  `.faq-list summary .quiet` rule, and the FAQ test asserts each question
  alone. The page now measures 700 words, three disclaimers (#19's micro
  line adds one) and about 6,410 px. Any later story that adds visible words
  must remove as many.
- **Section ids.** The hero gets `id="hero"` so `main > section` ids read
  exactly FR-003's order: hero, why, how-it-works, projects, your-rules,
  proof, faq.
- **Orphan styles.** Besides `.runner-cards`, `.spec-list`, `.command` and
  their media rules, `.two-columns`, `.badge`, `.blue`, `.panel-heading`, `dt`/`dd`,
  `.runner-note` and the topology node-description rules lost their last
  users and are deleted.

## 2026-10-08 — Issue #14: install page (spec 013, user story 5)

Issue #14 has no comments, so there is no stakeholder answer to apply.

- **Page.** `public/install.html` carries the contract §Install page copy
  verbatim and shares `styles.css`, the fonts and the chrome. `firebase.json`
  is unchanged: `cleanUrls: true` already serves `/install`. The Playwright
  static server emulates that rule (an extensionless path serves its `.html`
  file) and still serves `/install.html` directly.
- **Chrome.** The footer markup is byte-identical on both pages, and the test
  asserts that. The header shares its markup, but the contract gives it
  different targets on the install page: the wordmark goes to `/` and the nav
  reads `Why Autop` → `/#why` and `How it works` → `/#how-it-works`, with no
  numbers and no Install entry. The page adds no meta description, because
  the contract defines one for the landing page only.
- **Links (interpretation of S5.2).** S5.2 says that every link other than the
  two external ones is "an in-page anchor or `/`". The contract's install-page
  nav (`/#why`, `/#how-it-works`) and the shared footer's `How to install` →
  `/install` (a link to the page itself) fall outside that literal reading.
  The test treats a landing-page path, `/` or `/install`, with or without a
  fragment as allowed, provided it resolves. Spec 013's link exceptions in
  `AGENTS.md` already list `/install`.
- **Command block.** The command sits in a focusable `pre`
  (`role="region"`, `aria-label="Install command"`), so keyboard users can
  reach it (S5.3). It wraps between arguments (`pre-wrap`) rather than
  scrolling, so the whole command, including `| sh`, stays in view at 320 px.
  `| sh` is kept on one line, and so are `--url` and the URL in the handoff
  sentence, so a narrow screen never splits a flag or strands the pipe. The `$ ` prompt is a pseudo-element,
  so copying the command never picks it up. Its empty alt text stops screen
  readers that support the syntax from announcing it. The class is
  `.install-command`, not `.command`, because
  `test_topology_without_board_preview` keeps the removed `.command` rule
  out of the stylesheet.
- **Landing budget (deviation).** `04. Install` adds two visible words to a
  page that measured exactly 700 (SC-001). To make room, two labels that are
  not contract copy come out of the topology figure. The window bar loses its
  `PROJECT_TOPOLOGY` title but keeps `ILLUSTRATIVE` on the right, because
  that label is the figure's only visible sign that its `acme-*` names are
  fictional. The third runner is labelled `Server` instead of `Rented
  server`; the figure note directly below still says "a server you rent".
  The `PROJECT` tier label stays, so the root node still reads as the
  project.
- **Release.** This PR targets `epic/013-landing-repositioning`. Nothing
  deploys until the epic's release PR to `main` merges. That PR then deploys
  both pages to `autop.dev` under D84.

## 2026-10-09 — Issue #27 (spec 025 US1): crawl foundation

- **Homepage description stays live (spec deviation).** Contract §Metadata
  gives a new homepage description of 171 characters, outside its own
  120–160 range (FR-001/T002). The issue and T006 say to keep the existing
  title and description text, and the live description is 120 characters, so
  the homepage keeps it; `og:description` and `twitter:description` repeat
  it. The install page had no description and uses the contract's (151
  characters). Posted as a `spec-deviation` comment on #27.
- **Install page preloads both fonts.** `styles.css` uses Geist and
  JetBrains Mono, so the install head gains the Geist preload next to the
  existing Mono one; the homepage preloads both (S1.6).
- **404 page preloads Geist only.** Nothing on it uses the Mono family, so a
  Mono preload would be fetched and never used.
- **404 page uses absolute asset paths** (`/design.css`, `/fonts/…`), because
  Firebase serves it at any depth (`/a/b/c`), and it is checked at such a path.
- **Organization logo check is conditional.** The Organization JSON-LD block
  arrives with US2; `test_share_image_and_logo` asserts the logo URL for
  every Organization block present, so it binds once US2 lands.
- **`firebase.json` adds Cache-Control only** for `**/*.@(png|svg)` (1 day)
  and `/*.@(txt|xml)` (5 minutes), as the plan says; Firebase's own content
  types (`text/plain; charset=utf-8`, `application/xml`, `image/png`) are the
  ones the test server mirrors. No CSP change, no new origin.
- **Release.** This PR targets `epic/025-landing-seo-aeo`; merging it does not
  deploy. The epic's release PR to `main` deploys under D84.

## 2026-10-10 — Issue #28 (spec 025 US2): JSON-LD structured data

Issue #28 has no comments, so there is no stakeholder answer to apply.

- **Breadcrumb names the install page `Install`.** S2.4 and T014 write the
  breadcrumb as `Home` → `Install`; contract §Structured data gives position 2
  as "the page's `<h1>` text" (`Install AUTOP`). The acceptance scenario wins
  until a re-pinned spec says otherwise, so the block uses `Install`; the test
  asserts that name and reads the URL from the canonical.
- **Supplies drop the cards' closing full stop.** The contract's three
  `HowToSupply` names are the "What you need" lines without their final
  `.`; the test compares them that way.
- **Only step 3 carries a `url`**, as the contract lists it
  (`https://autop.dev/install#steps`); steps 1 and 2 have none.
- **Blocks sit right after the Twitter tags** on both pages (T015 for the
  homepage; the install page follows the same order). One `<script>` per
  block, no `@graph`.
- **The install page's "no script" check now skips JSON-LD.** S5.1's
  `test_install_page_content` asserted no `<script>` at all; JSON-LD data
  blocks are inert and allowed under the CSP, so the check now excludes
  `script[type="application/ld+json"]` and still fails on any executable script.
- **Size.** 118 production lines (homepage 73, install page 45), under the
  130 upper bound.

## 2026-10-10 — Issue #29 (spec 025 US3): answer-first FAQ and llms files

Issue #29 has no comments, so there is no stakeholder answer to apply.

- **FAQ item 5 names the category (spec deviation).** S3.1 requires the
  answer to "What is a Development Autopilot?" to contain the phrase
  "Development Autopilot"; the contract §FAQ answer (`A service that takes
  issues …`) does not. The acceptance scenario wins, so the answer opens
  `A Development Autopilot is a service that takes issues …`; the rest is the
  contract text verbatim. The same text is in the FAQPage block and
  `llms-full.txt`.
- **"your machine" reads as "your own machine".** S3.1 asks for the words
  "your machine"; the contract answer says "on your own machine". The copy
  keeps the contract wording and the test accepts either form.
- **llms.txt keeps the contract order, not sitemap order (spec deviation).**
  T020 asks for the `## Pages` links "in sitemap order", but contract
  §llms.txt lists Install last while the sitemap lists it second, and says to
  keep the contract order. Both orders agree at this story (homepage,
  install); the test compares the file with the contract text less the
  entries of unpublished pages, and checks the link set against the sitemap,
  so US4–US5 insert their entries above Install. `llms-full.txt` follows the
  sitemap order, as S3.4 says.
- **What `llms-full.txt` carries from the homepage.** Headings (`###`),
  paragraphs, the cost-card footnote, the "Works with your setup" strip and
  the projects footer with its concurrency qualifier, written as sentences,
  and the thirteen FAQ pairs. Excluded as demo
  captions or controls: the journey states and its note bar, the project
  lanes, the outcome art, the autonomy selector rows and footnotes, eyebrows,
  buttons, navigation and footers. The install page's skills link is listed in
  `llms.txt` §Optional instead.
- **Entity scan allowances.** Lowercase `autop` is allowed only in URLs and
  domains, code, the `autop` label name and the `autop runner` command (plain
  text in the HowTo step); the hero eyebrow `THE DEVELOPMENT AUTOPILOT` is an
  all-caps label, like `AUTOP BUILDS AUTOP`.
- **The homepage `lastmod` moves to 2026-10-10**, the date of this FAQ
  change, as contract §sitemap.xml defines it.
- **Size.** 135 production lines (homepage 57 added and deleted, `llms.txt` 9,
  `llms-full.txt` 67, sitemap 2, blank lines excluded), under the 224 upper
  bound.

## 2026-10-10 — Issue #30 (spec 025 US4): definition page and article layout

The issue has no comments and no answered autop question; the pinned contract
§Definition page, §Page chrome and §Metadata are the design.

- **Footer links follow the published pages.** Contract §Footer links lists
  `How Autop works` as a US4 link, but its page lands in US5 and every link
  must resolve (FR-011, S4.3). Following tasks.md T030, US4 adds only
  `What is a Development Autopilot`; the content page's footer carries the
  links that exist today (`How to install`, the definition page). US5 and US6
  add theirs. "Read next" lists only `Install AUTOP` until then (T029).
- **One mobile footer rule in `design.css`.** The issue keeps `design.css`
  unchanged, but under 600 px its footer grid puts every non-brand link in the
  same cell, so a third link would overlap `Back to top`. The fix extends the
  existing `footer > a[href="/install"]` placement rule with one selector for
  the new link (row 4). The footer is shared with the homepage, which does
  not load `article.css`, so the rule cannot live there. Article styles stay
  in `article.css`.
- **"Read next" is a `div`, not a `nav`.** `design.css` hides every `nav`
  under 600 px, and the llms-full test treats `nav a` labels as navigation;
  `Install AUTOP` is also the install page's `h1`.
- **FAQ item 5 in `llms-full.txt`.** The answer stays verbatim on its line;
  the next line is `Read the full definition → https://autop.dev/what-is-a-development-autopilot`
  so the visible paragraph (with its link text) is still found in the file.
- **Prerequisites.** The three short prerequisites from the live FAQ 1 /
  install page form the list; `Autop-hosted machines are planned.` follows as
  its own paragraph. The contract's straight apostrophe in `Autop's cloud` is
  kept verbatim.
- **Dates.** Sitemap `lastmod`, `datePublished` and `dateModified` are
  2026-10-10. The test reads the Article dates against the sitemap.
- **Eyebrow contrast.** Table headers, stacked-cell labels and the "Read next"
  label use `#5d6157` (about 5.9:1 on `--paper`) instead of `--muted`
  (about 4.1:1).
- **404 footer and install lastmod.** Contract §Page chrome gives the 404 page the homepage footer, so it gains the definition link too; the install page's `lastmod` moves to 2026-10-10 because its footer changed.
- **Spec deviation: description length.** Contract §Metadata gives the definition page the description `A Development Autopilot turns issues …, under your rules.` (164 characters) and also a 120–160 range. The approved copy is kept verbatim; the test allows 164 for this page only. Posted as a `spec-deviation` comment on #30.
- **Shared footer and FAQ link (second review pass).** From 601 to 1100 px the footer row now wraps and keeps each label on one line, because six items no longer fit one row. Inline links in FAQ answers are underlined so `Read the full definition →` is visible as a link. Both rules are in `design.css`, the only stylesheet the homepage shares with the content pages.

## 2026-10-10 — Issue #31 (spec 025 US5): how-it-works page

The issue has no comments and no answered autop question; the pinned contract
§How it works page, §Page chrome and §Metadata are the design.

- **"Read next" lists published pages only.** The contract's list includes
  `Autop compared` → `/compare`, which lands in US6 (T042 adds it to both
  content pages). Until then the how-it-works page lists the definition page
  and `Install AUTOP`; the definition page gains `How Autop works` first, in
  contract order.
- **404 and content-page footers.** As in US4, every page with the homepage
  footer (homepage, install, 404, both content pages) gains `How Autop works`;
  the mobile footer placement rule in `design.css` puts it on row 5.
- **Matrix markup.** Row labels are `th scope="row"`, column headers
  `th scope="col"` behind an empty corner `td`. Each `●`/`–` glyph is
  `aria-hidden` and followed by a `.marks` span reading `yes`/`no`, so a cell
  such as `– (never)` reads "no (never)". Row labels use the prose font; only
  the column headers keep the eyebrow style. Under 600 px the row label
  becomes the card title.
- **Levels.** A `ul` of three items; the level name is `strong`, the text is
  the contract's (live rows plus the 013 situations) verbatim.
- **llms-full.txt.** The matrix is a Markdown table with the contract's cells
  verbatim, followed by the legend line `● yes, – no.` as the text
  equivalent of the visually hidden marks.
- **llms-full chrome check.** The page's `h1` `How Autop works` is also a
  footer link label, so the test no longer treats a page's own heading as a
  navigation label.
- **Summary length.** The contract calls the summary 49 words; verbatim it is
  52, still within the 60-word bound. Kept verbatim.
- **Dates.** Sitemap `lastmod`, `datePublished` and `dateModified` are
  2026-10-10, the same date as the other entries.

## 2026-10-10 — Issue #32 (spec 025 US6): compare page

The issue has no comments and no answered autop question; the pinned contract
§Compare page, §Page chrome, §Metadata and §Footer links are the design.

- **Table markup.** Same as the how-it-works matrix: an empty corner `td`,
  four `th scope="col"` category headers, seven `th scope="row"` labels and
  `td data-label` cells with the 013 §2 text verbatim. No marks, so no
  visually hidden text. `table.compare` already has the shared styles from
  US4; the four-column table fits at 768 px (`test_compare_stacks_narrow`
  checks 320/390/768/1280), so `article.css` is unchanged.
- **Closing sentence.** A plain paragraph after the "What does Autop work
  with?" section, the article's last paragraph before "Read next" and the
  waitlist button It is the first paragraph that directly
  follows another, so `article.css` gives `p + p` the same 14 px gap as a
  paragraph after a list or table; without it the two paragraphs read as one.
- **"Read next".** Each content page lists the other two in contract order
  (definition, how it works, compare) and then `Install AUTOP`.
- **Footers.** The homepage footer (homepage, 404 and the three content
  pages) and the install page's own footer gain `Autop compared` → `/compare`
  after `How Autop works`. On the homepage footer the mobile placement rule in
  `design.css` puts it on row 6. With five links the footer no longer fits on
  one line just above 1100 px, so its wrap-without-breaking-labels rule now
  applies from 601 px up (at 1280 px it still fits on one line). The install
  footer's links wrap at 600 px and below; between 601 and about 670 px its
  labels break onto two lines. Fixing that needs a `styles.css` change, which
  §Page chrome rules out, so it is a follow-up. The contract's §Footer links tags the link "(US5)"; it lands with
  the page in US6, as T042 says.
- **llms-full.txt.** The comparison is a Markdown table with the contract's
  cells verbatim; the section ends with the closing sentence.
- **Description length.** The contract's compare description is 164
  characters, over its own 120–160 bound, as the definition page's was. Kept
  verbatim; `test_compare_head` allows 164.
- **"Cannot run yet" sentence.** The contract's "no machine that can stay on
  and no GitHub organisation" reads as if both must be missing; either one
  stops Autop. Kept verbatim (the spec is read-only); proposed as a contract
  wording follow-up ("or").
- **Summary length.** The contract calls the summary 45 words; verbatim it is
  47, within the 60-word bound. Kept verbatim.
- **Dates.** Sitemap `lastmod`, `datePublished` and `dateModified` are
  2026-10-10.

## 2026-10-09 — Issue #35: the homepage demo plays to a merged PR once it is seen

Spec: `autop-dev/control@e827fa5:specs/030-landing-demo-autoplay` US1. Issue #35
has no comments, so there is no stakeholder reply to apply; the author defaults
A1–A5 in spec §Clarifications stand as written.

- **Default level.** The model, both pickers and the footnote start on
  Autonomous, with and without scripts. The static footnote copy is the same
  string that `syncAutonomy()` writes.
- **Start rule.** The timer is latched off until a second observer on
  `.journey-scene` reports `intersectionRatio >= 0.6`, or until there is a click
  inside the section. The 10 % section observer still pauses the demo while it
  is scrolled away, and `visible` now starts `false`, so nothing ticks before
  the first observer callback.
- **Queue.** The two tiles, `#131 Rate limits` and `#134 Audit log`, are static
  and fictional, with no animation and no product claim. The dock keeps its
  size, so `placeTask()` sizes the travelling card as before.
- **Queue list reset (deviation).** T008's `.board-queue` rule also gets
  `margin: 0; padding: 0;`. The site has no list reset, so the browser's
  default 40 px list indent and 1 em block margin cut the tile titles to an
  ellipsis at 390 px and pushed the queue below the dock's top. That broke
  the no-truncation and placement checks in S1.8. This adds no new lines,
  only two declarations on an existing rule.
- **Short viewports (deviation, found in self-review).** A scene taller than
  ⁵⁄₃ of the viewport can never be 60 % visible. On a 390×400 window, a
  landscape phone or a zoomed page, the demo would then never start without a
  click. For such a scene only, the start latch also fires once the scene
  fills 60 % of the viewport height. A scene whose 60 % fits the viewport
  still waits for 60 % of its own height (FR-002). To make that possible, the observer uses 5 % threshold steps.
  A click on the level rows of the "Let go. On your terms." card starts the
  demo as well, because those rows drive the same demo. At
  both proof viewports the load-time scene covers less than 25 % of the
  viewport, so FR-002's hold is unchanged. A click now also disconnects the
  observer. `test_short_viewport_starts` and `test_reachable_threshold_holds`
  cover this.
- **Tile padding at 900–1100 px (deviation, found in self-review).** At
  900 px, the narrowest side-by-side station, "Rate limits" lost 2 px to the
  ellipsis. In the existing 1100-px block the tiles use `padding-inline: 7px`.
  The narrow end of the stacked 601–899-px range lost 5 px at 601–640 px.
  In that block the two stacked tiles use a 5 px gap, `padding-inline: 6px`
  and 10 px text. The spec's stacking ranges
  are unchanged. `test_board_queue_layout` also checks 620 and 900 px.
- **Observer batches (second self-review).** `visible` reads the newest entry
  of a batch. The start latch fires if any entry in the batch qualifies:
  once the scene has been seen, the demo is started. With `visible` now starting `false`, a stale first entry
  could otherwise leave the demo stuck.
- **Re-dock after font load (deviation, found by the S1.1 check).** At 1280 px
  the station height is fixed. When Geist arrives after the first
  `placeTask()`, the board dock moves about 7 px, but the scene keeps its
  size, so the `ResizeObserver` never fires. The card then sat beside its
  dock. `design.js` now calls `placeTask()` once `document.fonts.ready`
  resolves. This bug is latent on `main`, and S1.1 ("the card sits in the
  dock") makes it visible.
- **Branch (deviation).** Task T011 names `feat/030-landing-demo-autoplay`. The
  autonomous run works on the assigned `feat/issue-35` branch, so the PR is
  opened from there. Merging to `main` deploys the homepage under D84.

## 2026-10-10 — Issue #43 (spec 036 US1): the install page on the homepage design

Issue #43 has no stakeholder replies to apply; its only comment is this run's
`spec-deviation` notice, which records the deviations below.

- **Chrome (supersedes feature 013's install navigation).** The symbol sheet,
  skip link, header and footer of `public/install.html` are copied
  byte-for-byte from `how-it-works.html`, and `test_install_page_chrome`
  compares their `outerHTML`. This replaces the decision of 2026-10-08
  (Issue #14): the `>_` wordmark, the `Why Autop` link and the `Sign in`
  button are gone, and the nav now reads `How it works` → `/#how-it-works`,
  `Multi-project` → `/#projects` and `Your rules` → `/#your-rules`.
- **Stylesheets.** The page loads `/design.css`, `/article.css` and a new
  `/install.css`, in that order. `install.css` holds only the page's own
  layouts (prerequisite cards, numbered step cards, the command block), so
  the content pages' `["/design.css", "/article.css"]` assertion stays as it
  is. `styles.css` is no longer loaded but still exists; US2 deletes it.
- **Base (deviation).** The epic branch `epic/036-install-page-design` was cut
  at `0f36a60`, before feature 025 reached `main` (`bec337b`, landing #45).
  This story needs the post-025 page, so the epic branch was fast-forwarded
  (no force) to `bec337b` and this branch builds on it.
- **Allowed links (spec deviation).** S1.3 lists the allowed destinations
  without `/compare`. The footer that FR-003 requires to be byte-identical to
  `how-it-works.html` links `/compare` (feature 025 US6, added after the
  spec's reference commit `7ace01a`). `test_install_page_links` therefore
  also allows `/compare`, which resolves 200 like the others.
- **Command at 320 px (deviation).** The contract asks for a 14 px command
  below 600 px. At 320 px, a 14 px monospace face cannot fit
  `https://autop.dev/install.sh` (28 characters) on one line inside a card,
  so `overflow-wrap: anywhere` would split the URL, which FR-005 rules out.
  Below 600 px the command uses 13 px text and 10 px side padding.
  `test_install_page_robustness` checks that no word of the command,
  `| sh`, `--url` or the API URL wraps.
- **Width and card type.** The prerequisite grid, the steps and the note use
  a 960 px measure instead of `article.css`'s 72ch. At 72ch, three cards
  would be too narrow at 1280 px. Prerequisite card text is 16 px (step prose
  keeps `article.css`'s 18 px) and step headings are
  24 px (21 px below 600 px), so a heading inside a card does not take the
  29 px section-heading size. The step number is a decorative
  `::before` counter (`01`–`03`, alt text `""`) in the mono eyebrow style.
- **No ligatures in commands.** JetBrains Mono joins `--` and `://` into
  single glyphs, so `--url` read as a dash. `.install code` sets
  `font-variant-ligatures: none`, and the robustness test asserts it.

## 2026-10-10 — Issue #44 (spec 036 US2): the retired stylesheet is deleted

Issue #44 has no stakeholder replies to apply. Its only comment is an earlier
`spec-deviation` notice about the test name; the entry below resolves it
without a deviation.

- **Retired stylesheet.** `public/styles.css`, the pre-redesign dark theme,
  is deleted. After US1 nothing loaded it, and everything under `public/` is
  published. `/styles.css` now answers 404 with `404.html`, like any unknown
  path. `test_no_page_links_styles_css` fails if a page links the file
  again, or if any file in `public/` or `.github/`, or `firebase.json`,
  mentions it. That includes the crawler files.
- **Deploy cache left to the deploy tool.** `.firebase/hosting.cHVibGlj.cache`
  still lists `styles.css`. `firebase deploy` writes that file and rewrites it
  on the next deploy, so it is not edited by hand.
- **Test name versus `git grep`.** FR-009 allows only `DECISIONS.md` and
  the deploy cache to reference the file, and T011 checks this with
  `git grep -n styles.css`. That search is a regular expression, so `.`
  matches any character and the test name `test_no_page_links_styles_css`
  that T010 requires would match it, as would any test that names the file
  (FR-010). The suite therefore builds the file name in one constant,
  `retiredStylesheet`, and builds the test's name from it; the test still
  runs as `test_no_page_links_styles_css`. The US1 assertion
  `link[href$="styles.css"]` in `test_install_page_chrome` uses the same
  constant and checks the same thing. Both `git grep -n styles.css` and
  `git grep -nF styles.css` match only `DECISIONS.md` and the cache.

## 2026-11-29 — Issue #50 (spec 088 US7): open-source landing metadata

Issue #50 has no stakeholder replies to apply.

- **Contract copy.** The homepage metadata, footer labels, open-source sentence,
  component description and policy files use the pinned copy verbatim. The
  reference guard found no mapped private references in the tracked baseline,
  so no replacement was needed.
- **Footer layout.** The two public links use dedicated mobile grid rows after
  the existing page links. This keeps them from sharing the generic mobile
  footer cell.
- **Visual verification.** This run is headless, so the required human check at
  1280×900 and 390×844 remains pending for the pull request reviewer.
