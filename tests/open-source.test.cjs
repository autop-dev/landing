const assert = require("node:assert/strict");
const { createHash } = require("node:crypto");
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const root = path.resolve(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");
const title = "AUTOP — Open-source development autopilot for GitHub Projects";
const description = "Put an issue on your GitHub Projects board. A coding agent on your own machine implements it, a second model reviews it, and you merge the pull request.";
const repository = "https://github.com/autop-dev/autop";
const feedback = `${repository}/issues/new/choose`;
const openSourceSentence = `Autop is open source under the Apache-2.0 licence. Source, documentation and feedback: ${repository}`;

function metaContent(html, attribute, key) {
  const escaped = key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const tag = html.match(new RegExp(`<meta\\s+[^>]*${attribute}="${escaped}"[^>]*>`));
  assert.ok(tag, `missing ${key}`);
  return tag[0].match(/content="([^"]*)"/)?.[1];
}

test("head carries the contract title and descriptions", () => {
  const html = read("public/index.html");
  assert.equal(html.match(/<title>([^<]*)<\/title>/)?.[1], title);
  assert.equal(metaContent(html, "name", "description"), description);
  assert.equal(metaContent(html, "property", "og:title"), title);
  assert.equal(metaContent(html, "property", "og:description"), description);
  assert.equal(metaContent(html, "name", "twitter:title"), title);
  assert.equal(metaContent(html, "name", "twitter:description"), description);
});

test("footer and llms files link the repository and feedback home", () => {
  const html = read("public/index.html");
  const footer = html.match(/<footer\b[\s\S]*?<\/footer>/)?.[0];
  assert.ok(footer);
  assert.match(footer, new RegExp(`<a[^>]+href="${repository}"[^>]*>Source on GitHub<\\/a>`));
  assert.match(footer, new RegExp(`<a[^>]+href="${feedback}"[^>]*>Ideas and feedback<\\/a>`));
  for (const file of ["public/llms.txt", "public/llms-full.txt"]) assert.ok(read(file).includes(openSourceSentence), file);
});

const expectedSecurity = `# Security policy

Please report a suspected vulnerability privately:
https://github.com/autop-dev/landing/security/advisories/new

Do not open a public issue, discussion or pull request for it.

Include what you can: the component and version or commit, what you did, what
happened, and what you expected. Do not include real tokens, keys or
enrolment values; describe where they appeared instead.

Autop is maintained by one person alongside their own projects. You will get
an acknowledgement, and a fix or an explanation as soon as it is practical.

Reports about the product as a whole are welcome in any Autop repository.
`;

const expectedContributing = `# Contributing

Feedback is the most useful contribution, and you do not need to write code.

- A step in the setup confused you, a workflow is missing, or you want Autop to
  do something new: [tell us here](${feedback}).
  Say what you were trying to get done and how you handle it today.
- A security problem: see [SECURITY.md](SECURITY.md).

Autop is maintained by one person alongside their own projects, so replies can
take a while.

## Code changes

Open an issue first for anything larger than a small fix, so the approach can be
agreed before you spend time on it. Working rules and the checks a change must
pass are in [AGENTS.md](AGENTS.md). Contributions are accepted under the
Apache-2.0 licence of this repository.
`;

test("licence, notice, package metadata and policy files", () => {
  const license = fs.readFileSync(path.join(root, "LICENSE"));
  assert.equal(createHash("sha256").update(license).digest("hex"), "cfc7749b96f63bd31c3c42b5c471bf756814053e847c10f3eb003417bc523d30");
  assert.equal(read("NOTICE"), "Autop website\nCopyright 2026 The Autop Authors\n\nThis product bundles the Geist and JetBrains Mono fonts, licensed under the SIL Open Font License 1.1. The licence texts are in public/fonts/geist-OFL.txt and public/fonts/jetbrains-mono-OFL.txt.\n");
  assert.equal(require(path.join(root, "package.json")).license, "Apache-2.0");
  const readme = read("README.md");
  assert.ok(readme.startsWith(`# Autop landing

Source of autop.dev, the public site of Autop, the Development Autopilot.

Part of [Autop](${repository}), the Development Autopilot.
**New here? Start at the [main repository](${repository})** for
what Autop does, the architecture and how to get a first run.
`));
  assert.ok(readme.includes(`[tell us here](${feedback})`));
  assert.ok(readme.includes("[SECURITY.md](SECURITY.md)"));
  assert.doesNotMatch(readme, /~\/Projects|\/Users\/|autopilot-[0-9a-f]{5}|private alpha/i);
  assert.equal(read("SECURITY.md"), expectedSecurity);
  assert.equal(read("CONTRIBUTING.md"), expectedContributing);
  for (const file of ["public/fonts/geist-OFL.txt", "public/fonts/jetbrains-mono-OFL.txt"]) assert.match(read(file), /SIL OPEN FONT LICENSE Version 1\.1/);
});

const forbiddenDigests = new Set([
  "415dfa6871c990d64701066d24b7260a6f2849e93def7fecb5d5f0d9e8c8bdcf",
  "bc486186a1a78cdf2a7675680aaaf60b410a840c6732393fcbccd2dd5ac24907",
  "a6368fc03511d3742b2af11f15248efaaccad8a7dea5e257f7be0756c4214a0b",
  "304e70674c6427fe873f55a86bf243faa96cd28a546ae65a176d3d36dc4c2e52",
  "32ed1e64fbc58ca5c03052f14cfa7085b2696b55f0a09cdca78289aa3cca6c8f",
  "54c5aee7536a923ba6a4530b274bfe41ed453fa6368db80fa95c38a07389d905",
]);

function digest(word) {
  return createHash("sha256").update(word).digest("hex");
}

function referenceFindings(files, digests = forbiddenDigests) {
  const findings = new Set();
  for (const { file, content } of files) {
    if (content.subarray(0, 8192).includes(0)) continue;
    for (const [index, line] of content.toString("utf8").toLowerCase().split(/\r?\n/).entries()) {
      for (const pattern of [/[a-z0-9]+/g, /[a-z0-9-]+/g]) {
        for (const match of line.matchAll(pattern)) if (digests.has(digest(match[0]))) findings.add(`${file}:${index + 1}`);
      }
    }
  }
  return [...findings].sort();
}

function trackedTextFiles() {
  return execFileSync("git", ["ls-files", "-z"], { cwd: root })
    .toString("utf8")
    .split("\0")
    .filter(Boolean)
    .filter((file) => file !== "tests/open-source.test.cjs" && !file.endsWith("package-lock.json") && !file.endsWith(".lock"))
    .map((file) => ({ file, content: fs.readFileSync(path.join(root, file)) }));
}

test("reference guard passes", () => {
  assert.deepEqual(referenceFindings(trackedTextFiles()), []);
});

test("reference guard reports file and line without the word", () => {
  const word = "zzqprivate";
  const findings = referenceFindings([{ file: "fixture.txt", content: Buffer.from(`safe\n${word}\n`) }], new Set([digest(word)]));
  assert.deepEqual(findings, ["fixture.txt:2"]);
  assert.ok(!findings.join("\n").includes(word));
});

test("install script and checksum unchanged", () => {
  const expectedDigests = {
    "public/install.sh": "4729a0b4df212a6edd20fe67e4f933559d09ee0ebabe75e5e02c2b9b83a68f7a",
    "public/install.sh.sha256": "e6dd2da86f0f49449334a707b4bcc30672911ca899442df114e74f20209233b2",
  };
  for (const [file, expectedDigest] of Object.entries(expectedDigests)) {
    const content = fs.readFileSync(path.join(root, file));
    assert.equal(createHash("sha256").update(content).digest("hex"), expectedDigest, file);
  }
});
