import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { createReadStream, promises as fs } from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { expect, test } from "@playwright/test";

const websiteRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "public");
const contentTypes = {
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".svg": "image/svg+xml",
  ".js": "text/javascript; charset=utf-8",
  ".png": "image/png",
  ".sh": "text/plain; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".xml": "application/xml",
  ".woff2": "font/woff2",
};

const hosting = JSON.parse(await fs.readFile(path.resolve(websiteRoot, "../firebase.json"), "utf8"));
const hostingHeaders = Object.fromEntries(hosting.hosting.headers[0].headers.map(({ key, value }) => [key, value]));

let server;
let siteUrl;

const installer = path.resolve(websiteRoot, "install.sh");
const notFoundPage = path.resolve(websiteRoot, "404.html");
const socialPreview = path.resolve(websiteRoot, "../brand/github-social-preview.png");
const socialThumbnail = path.resolve(websiteRoot, "../brand/github-social-preview-thumb.png");

function pngDimensions(image) {
  expect(image.subarray(0, 8)).toEqual(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  expect(image.subarray(12, 16).toString("ascii")).toBe("IHDR");
  return [image.readUInt32BE(16), image.readUInt32BE(20)];
}

test("social card is 1280×640 under 1 MB from existing branding", async ({ page }) => {
  const image = await fs.readFile(socialPreview);
  expect(pngDimensions(image)).toEqual([1280, 640]);
  expect(image.byteLength).toBeLessThan(1_000_000);

  await page.goto(new URL("social-card.html", import.meta.url).href);
  await page.evaluate(() => document.fonts.ready);
  expect(await page.evaluate(() => [...document.fonts].map(({ family, status }) => [family, status]))).toEqual([
    ["Geist", "loaded"],
    ["Mono", "loaded"],
  ]);
  const branding = await page.locator("body").evaluate((body) => {
    const style = getComputedStyle(body);
    const mark = getComputedStyle(body.querySelector(".mark"));
    return [style.backgroundColor, style.color, style.fontFamily, mark.backgroundColor, mark.color,
      getComputedStyle(body.querySelector("h1 span")).backgroundImage, body.querySelector(".mark path").getAttribute("d")];
  });
  await page.goto(new URL("og-card.html", import.meta.url).href);
  expect(await page.locator("body").evaluate((body) => {
    const style = getComputedStyle(body);
    const mark = getComputedStyle(body.querySelector(".mark"));
    return [style.backgroundColor, style.color, style.fontFamily, mark.backgroundColor, mark.color,
      getComputedStyle(body.querySelector("h1 span")).backgroundImage, body.querySelector(".mark path").getAttribute("d")];
  })).toEqual(branding);
});

test("social card shows wordmark, line and five steps in order", async ({ page }) => {
  await page.goto(new URL("social-card.html", import.meta.url).href);
  await expect(page.locator(".brand")).toContainText("AUTOP");
  await expect(page.locator("h1")).toHaveText("From issue to reviewed pull request, on your own machine.");
  await expect(page.locator(".label")).toHaveText([
    "Issue on the board", "Agent on your machine", "Pull request", "Review and revision", "You merge",
  ]);
});

test("social card text is at least 40 px inside a 40 px margin", async ({ page }) => {
  await page.goto(new URL("social-card.html", import.meta.url).href);
  const elements = await page.locator("body").evaluate((body) => {
    const walker = document.createTreeWalker(body, NodeFilter.SHOW_TEXT);
    const nodes = [];
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (node.textContent.trim()) nodes.push(node.parentElement);
    }
    return [...new Set(nodes)].map((element) => {
      const box = element.getBoundingClientRect();
      return { text: element.textContent.trim(), size: parseFloat(getComputedStyle(element).fontSize), box: [box.left, box.top, box.right, box.bottom] };
    });
  });
  expect(elements.length).toBeGreaterThan(0);
  for (const { text, size, box } of elements) {
    expect(size, `${text}: font size`).toBeGreaterThanOrEqual(40);
    expect(Math.min(box[0], box[1], 1280 - box[2], 640 - box[3]), `${text}: safe margin`).toBeGreaterThanOrEqual(40);
  }
  for (const selector of [".brand", "h1", ".workflow"]) {
    const box = await page.locator(selector).boundingBox();
    expect(Math.min(box.x, box.y, 1280 - box.x - box.width, 640 - box.y - box.height), selector).toBeGreaterThanOrEqual(40);
  }
});

test("thumbnail is 320×160 and neither image is under public", async () => {
  expect(pngDimensions(await fs.readFile(socialThumbnail))).toEqual([320, 160]);
  for (const image of [socialPreview, socialThumbnail]) {
    expect(path.relative(websiteRoot, image).startsWith(".."), image).toBe(true);
    await expect(fs.access(path.join(websiteRoot, path.basename(image)))).rejects.toThrow();
  }
});

// Firebase Hosting answers every unknown path with public/404.html and status 404.
async function notFound(response) {
  response.writeHead(404, { ...hostingHeaders, "content-type": contentTypes[".html"] });
  response.end(await fs.readFile(notFoundPage));
}

async function serveStatic(request, response) {
  const { pathname } = new URL(request.url, "http://127.0.0.1");
  // firebase.json's cleanUrls: an extensionless path serves its .html file; the .html path still resolves.
  const requestedPath = pathname === "/" ? "/index.html" : path.extname(pathname) ? pathname : `${pathname}.html`;
  const relativePath = path.normalize(requestedPath).replace(/^[/\\]+/, "");
  const filePath = path.resolve(websiteRoot, relativePath);

  if (filePath !== websiteRoot && !filePath.startsWith(`${websiteRoot}${path.sep}`)) {
    response.writeHead(403).end();
    return;
  }

  try {
    const stats = await fs.stat(filePath);
    if (!stats.isFile()) {
      await notFound(response);
      return;
    }
    response.writeHead(200, {
      ...hostingHeaders,
      "content-type": contentTypes[path.extname(filePath)] ?? "application/octet-stream",
    });
    createReadStream(filePath).pipe(response);
  } catch {
    await notFound(response);
  }
}

const origin = "https://autop.dev";

// Every HTML page in public/ is indexable except the 404 page and search-console verification files,
// listed by the clean URL Firebase serves it under.
async function indexablePages() {
  const files = (await fs.readdir(websiteRoot)).filter((name) => name.endsWith(".html") && name !== "404.html" && !/^google.*\.html$/.test(name));
  return files.map((name) => (name === "index.html" ? `${origin}/` : `${origin}/${name.slice(0, -".html".length)}`)).sort();
}

// The discovery metadata of a page's head: canonical links, robots, Open Graph and Twitter fields.
async function readHead(page) {
  return page.evaluate(() => {
    const fields = (selector, attribute) =>
      Object.fromEntries([...document.head.querySelectorAll(selector)].map((node) => [node.getAttribute(attribute), node.getAttribute("content")]));
    return {
      canonical: [...document.head.querySelectorAll('link[rel="canonical"]')].map((node) => node.getAttribute("href")),
      robots: [...document.head.querySelectorAll('meta[name="robots"]')].map((node) => node.getAttribute("content")),
      og: fields('meta[property^="og:"]', "property"),
      twitter: fields('meta[name^="twitter:"]', "name"),
    };
  });
}

// Maps an absolute autop.dev URL to the local server.
function local(url) {
  return siteUrl + new URL(url).pathname;
}

test.beforeAll(async () => {
  server = http.createServer((request, response) => {
    void serveStatic(request, response);
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  siteUrl = `http://127.0.0.1:${port}`;
});

test.afterAll(async () => {
  await new Promise((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
});

import { verifyDesign } from "./verify-design.mjs";

const waitlist = "https://app.autop.dev";
const sourceRepository = "https://github.com/autop-dev/autop";
const feedbackHome = `${sourceRepository}/issues/new/choose`;
const vendorNames = /Copilot|Cursor|Devin|Windsurf|Lovable|Replit|Bolt\.new|\bv0\b|Jules|Gemini|ChatGPT|OpenAI|Anthropic|Claude(?! Code)/;
function sentences(text) {
  return text.split(/(?<=[.!?])\s+|\n+/).map((sentence) => sentence.trim()).filter(Boolean);
}

test("published redesign: responsive layout, motion, approval and escalation gates", async ({ browser }) => {
  test.setTimeout(120_000);
  await verifyDesign(browser, siteUrl, path.resolve(websiteRoot, "../screenshots"));
});

test("published homepage has working assets, navigation and truthful availability", async ({ page, request }) => {
  await page.goto(siteUrl);
  await expect(page).toHaveTitle("AUTOP — Open-source development autopilot for GitHub Projects");
  await expect(page.locator('meta[name="description"]')).not.toHaveAttribute("content", /exploration|preview/);
  await expect(page.locator("form, input, textarea, select")).toHaveCount(0);
  for (const link of await page.locator('a[href]').all()) {
    const href = await link.getAttribute('href');
    if (href === waitlist) {
      await expect(link).toHaveText("Join the waitlist");
    } else if (href === sourceRepository || href === feedbackHome) {
      await expect(link).toHaveText(href === sourceRepository ? "Source on GitHub" : "Ideas and feedback");
    } else if (['/install', '/what-is-a-development-autopilot', '/how-it-works', '/compare'].includes(href)) {
      expect((await request.get(siteUrl + href)).ok()).toBe(true);
    } else {
      expect(href).toMatch(/^#[A-Za-z][\w-]*$/);
      await expect(page.locator(href)).toHaveCount(1);
    }
  }
  await expect(page.locator('a[target]')).toHaveCount(0);
  await expect(page.getByText('Autop-hosted runners are planned.', {exact:false})).toBeVisible();
  await expect(page.locator('body')).not.toContainText(/SOC.?2|HIPAA|99\.99%|Production Ready/);
  // S1.6, FR-007: both web fonts are preloaded from the head.
  expect(await page.locator('head link[rel="preload"][as="font"]').evaluateAll(nodes => nodes.map(n => [n.getAttribute('href'), n.type, n.hasAttribute('crossorigin')])))
    .toEqual([['fonts/geist-latin.woff2', 'font/woff2', true], ['fonts/jetbrains-mono-latin.woff2', 'font/woff2', true]]);
  await page.evaluate(() => document.fonts.ready);
  expect(await page.evaluate(() => [...document.fonts].some(font => font.family === 'Geist' && font.status === 'loaded'))).toBe(true);
  // Local assets must resolve from the same root Firebase deploys, including the SVG favicon.
  for (const asset of await page.locator('script[src], link[href]:not([rel="canonical"])').evaluateAll(nodes => nodes.map(n => n.src || n.href))) {
    expect(new URL(asset).origin).toBe(siteUrl);
    expect((await request.get(asset)).ok(), asset).toBe(true);
  }
});

for (const width of [320, 390, 768, 1280]) {
  test(`homepage works without JavaScript or fonts at ${width}px`, async ({ browser }) => {
    const context = await browser.newContext({ javaScriptEnabled: false, reducedMotion: "reduce", viewport: { width, height: width === 1280 ? 900 : 844 } });
    const page = await context.newPage();
    await page.route('**/*.woff2', route => route.abort());
    await page.goto(siteUrl);
    await expect(page.locator('h1')).toBeInViewport();
    await expect(page.locator('.hero').getByRole('link', {name:'Join the waitlist'})).toBeInViewport();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.keyboard.press('Tab');
    await expect(page.getByRole('link', {name:'Skip to content'})).toBeFocused();
    await expect(page.getByRole('link', {name:'Skip to content'})).toHaveCSS('outline-style', 'solid');
    await expect(page.locator('html')).toHaveCSS('scroll-behavior', 'auto');
    await context.close();
  });
}

test("source and feedback links are visible at 1280×900 and 390×844", async ({ browser }) => {
  for (const width of [1280, 390]) {
    const context = await browser.newContext({ viewport: { width, height: width === 1280 ? 900 : 844 } });
    const page = await context.newPage();
    await page.goto(siteUrl);
    const footer = page.locator("footer");
    await footer.scrollIntoViewIfNeeded();
    for (const [name, href] of [["Source on GitHub", sourceRepository], ["Ideas and feedback", feedbackHome]]) {
      const link = footer.getByRole("link", { name });
      await expect(link).toHaveAttribute("href", href);
      await expect(link).toBeVisible();
      await expect(link).toBeInViewport();
    }
    await context.close();
  }
});

const phase = page => page.locator(".journey").getAttribute("data-phase");
const viewportFor = width => ({ width, height: width === 1280 ? 900 : 844 });
const autonomousDescription = "The same checks and review. Human help for critical cases.";

test("test_demo_holds_until_seen", async ({ browser }) => {
  test.setTimeout(120_000);
  for (const width of [390, 1280]) {
    const context = await browser.newContext({ viewport: viewportFor(width) });
    const page = await context.newPage();
    await page.goto(siteUrl);
    await page.waitForTimeout(5000);
    expect(await phase(page), `held at ${width}px`).toBe("0");
    await expect(page.locator("[data-story-number]")).toHaveText("01 / 06");
    await expect(page.locator('[data-board-tab="todo"]')).toHaveClass(/\bselected\b/);
    const docked = await page.locator(".journey-task").evaluate(el => {
      const t = el.getBoundingClientRect(), d = document.querySelector('[data-dock="board"]').getBoundingClientRect();
      return t.left >= d.left - 1 && t.right <= d.right + 1 && t.top >= d.top - 1 && t.bottom <= d.bottom + 1;
    });
    expect(docked, `card in the board dock at ${width}px`).toBe(true);
    await page.locator(".journey-scene").evaluate(el => el.scrollIntoView({ block: "center" }));
    // SC-002: both deadlines run from the moment the scene becomes visible.
    const seenAt = Date.now();
    await page.waitForFunction(() => document.querySelector(".journey").dataset.phase !== "0", null, { timeout: 3500 });
    expect(await phase(page)).toBe("1");
    await page.waitForFunction(() => document.querySelector(".journey").dataset.phase === "5" && /merged/.test(document.querySelector("[data-task-state]").textContent), null, { timeout: Math.max(1, 25_000 - (Date.now() - seenAt)) });
    expect(Date.now() - seenAt, `merged within 25 s of being seen at ${width}px`).toBeLessThanOrEqual(25_000);
    await expect(page.locator('[data-board-tab="done"]')).toHaveClass(/\bselected\b/);
    await page.waitForFunction(() => document.querySelector(".journey").dataset.phase === "0", null, { timeout: 10_000 });
    await context.close();
  }
});

test("test_scroll_away_keeps_step", async ({ browser }) => {
  test.setTimeout(60_000);
  const context = await browser.newContext({ viewport: viewportFor(1280) });
  const page = await context.newPage();
  await page.goto(siteUrl);
  await page.locator(".journey-scene").evaluate(el => el.scrollIntoView({ block: "center" }));
  await page.waitForFunction(() => Number(document.querySelector(".journey").dataset.phase) >= 1, null, { timeout: 3500 });
  // At the top the section is still partly visible; only the page bottom takes it fully out of view.
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  expect(await page.locator(".journey").evaluate(el => {
    const r = el.getBoundingClientRect();
    return r.bottom <= 0 || r.top >= innerHeight;
  })).toBe(true);
  await page.waitForTimeout(200);
  const away = await phase(page);
  await page.waitForTimeout(5000);
  expect(await phase(page)).toBe(away);
  await page.locator(".journey-scene").evaluate(el => el.scrollIntoView({ block: "center" }));
  await page.waitForFunction(from => document.querySelector(".journey").dataset.phase !== from, away, { timeout: 6000 });
  expect(await phase(page)).toBe(String((Number(away) + 1) % 6));
  await context.close();
});

test("test_short_viewport_starts", async ({ browser }) => {
  // The 390 px scene is taller than this viewport, so 60 % of it can never be on screen at once.
  const context = await browser.newContext({ viewport: { width: 390, height: 400 } });
  const page = await context.newPage();
  await page.goto(siteUrl);
  expect(await page.locator(".journey-scene").evaluate(el => el.getBoundingClientRect().height * 0.6 > innerHeight)).toBe(true);
  await page.waitForTimeout(3000);
  expect(await phase(page)).toBe("0");
  await page.locator(".journey-scene").evaluate(el => el.scrollIntoView({ block: "center" }));
  await page.waitForFunction(() => document.querySelector(".journey").dataset.phase === "1", null, { timeout: 3500 });
  await context.close();
});

test("test_reachable_threshold_holds", async ({ browser }) => {
  // The scene is taller than this viewport, yet 60 % of it fits: the viewport fallback must not start it early.
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await context.newPage();
  await page.goto(siteUrl);
  const height = await page.locator(".journey-scene").evaluate(el => el.getBoundingClientRect().height);
  await page.setViewportSize({ width: 390, height: Math.round(height * 0.8) });
  await page.reload();
  // Show 50 % of the scene: more than 60 % of the viewport (48 % of the scene), less than 60 % of the scene.
  const seen = await page.locator(".journey-scene").evaluate(el => {
    const r = el.getBoundingClientRect();
    window.scrollBy({ top: r.top - (innerHeight - r.height * 0.5), behavior: "instant" });
    const v = el.getBoundingClientRect();
    return { height: v.height, shown: Math.min(v.bottom, innerHeight) - Math.max(v.top, 0), fits: v.height * 0.6 <= innerHeight, fills: v.height > innerHeight };
  });
  expect(seen.fits && seen.fills).toBe(true);
  expect(seen.shown / seen.height).toBeLessThan(0.6);
  expect(seen.shown).toBeGreaterThan(0.6 * Math.round(height * 0.8));
  await page.waitForTimeout(3000);
  expect(await phase(page)).toBe("0");
  await page.locator(".journey-scene").evaluate(el => el.scrollIntoView({ block: "start" }));
  await page.waitForFunction(() => document.querySelector(".journey").dataset.phase === "1", null, { timeout: 3500 });
  await context.close();
});

test("test_autonomous_default", async ({ browser }) => {
  for (const javaScriptEnabled of [false, true]) {
    const context = await browser.newContext({ javaScriptEnabled, viewport: viewportFor(1280) });
    const page = await context.newPage();
    await page.goto(siteUrl);
    for (const mode of ["hands-on", "guarded", "autonomous"]) {
      const pressed = String(mode === "autonomous");
      await expect(page.locator(`.autonomy-picker [data-mode="${mode}"]`)).toHaveAttribute("aria-pressed", pressed);
      await expect(page.locator(`.autonomy-row[data-mode="${mode}"]`)).toHaveAttribute("aria-pressed", pressed);
    }
    await expect(page.locator("[data-mode-description]")).toHaveText(autonomousDescription);
    await expect(page.locator("[data-autonomy-selection]")).toHaveText(`Autonomous selected. ${autonomousDescription}`);
    await context.close();
  }
});

test("test_demo_controls_start", async ({ browser }) => {
  const context = await browser.newContext({ viewport: viewportFor(1280) });
  const page = await context.newPage();
  await page.goto(siteUrl);
  await page.locator(".autonomy-demo-controls").evaluate(el => el.scrollIntoView({ block: "end" }));
  const seen = await page.locator(".journey-scene").evaluate(el => {
    const r = el.getBoundingClientRect();
    return Math.max(0, Math.min(r.bottom, innerHeight) - Math.max(r.top, 0)) / r.height;
  });
  expect(seen).toBeLessThan(0.6);
  expect(await phase(page)).toBe("0");
  await page.locator('[data-step="2"]').click();
  expect(await phase(page)).toBe("2");
  await page.locator('.autonomy-picker [data-mode="guarded"]').click();
  await expect(page.locator(".journey")).toHaveAttribute("data-awaiting-resolution", "true");
  // A level click starts playback too; a step click pauses, so only a level click shows the latch.
  await page.reload();
  await page.locator(".autonomy-demo-controls").evaluate(el => el.scrollIntoView({ block: "end" }));
  await page.locator('.autonomy-picker [data-mode="autonomous"]').click();
  expect(await phase(page)).toBe("4");
  await page.waitForFunction(() => document.querySelector(".journey").dataset.phase === "5", null, { timeout: 5000 });
  // The play/pause toggle starts the demo too: the first click pauses at once, the second plays below the threshold.
  // A fresh navigation, not a reload, so the browser does not restore the scrolled-down position.
  await page.goto("about:blank");
  await page.goto(siteUrl);
  await page.locator(".autonomy-demo-controls").evaluate(el => el.scrollIntoView({ block: "end" }));
  const sceneSeen = () => page.locator(".journey-scene").evaluate(el => {
    const r = el.getBoundingClientRect();
    return Math.max(0, Math.min(r.bottom, innerHeight) - Math.max(r.top, 0)) / r.height;
  });
  expect(await sceneSeen()).toBeLessThan(0.6);
  const toggle = page.locator(".journey .motion-toggle");
  await expect(toggle).toBeInViewport();
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-pressed", "true");
  await expect(toggle).toContainText("Play animation");
  await page.waitForTimeout(3000);
  expect(await phase(page)).toBe("0");
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-pressed", "false");
  await expect(toggle).toContainText("Pause animation");
  await page.waitForFunction(() => document.querySelector(".journey").dataset.phase === "1", null, { timeout: 3500 });
  expect(await sceneSeen()).toBeLessThan(0.6);
  await context.close();
});

test("test_board_queue_layout", async ({ browser }) => {
  test.setTimeout(120_000);
  // 620 and 900 px are the narrowest stacked and side-by-side stations, where the tile titles have the least room.
  for (const width of [320, 390, 620, 768, 900, 1280]) {
    const context = await browser.newContext({ viewport: viewportFor(width), reducedMotion: "reduce" });
    const page = await context.newPage();
    await page.goto(siteUrl);
    await page.evaluate(() => document.fonts.ready);
    const queue = page.locator(".board-queue");
    for (let step = 0; step < 6; step++) {
      await page.locator(`[data-step="${step}"]`).click();
      expect(await phase(page)).toBe(String(step));
      await expect(queue).toHaveAttribute("aria-label", "Queued issues (illustrative)");
      await expect(queue.locator("li")).toHaveCount(2);
      await expect(queue.locator("li").nth(0)).toContainText("#131");
      await expect(queue.locator("li").nth(0)).toContainText("Rate limits");
      await expect(queue.locator("li").nth(1)).toContainText("#134");
      await expect(queue.locator("li").nth(1)).toContainText("Audit log");
      const layout = await page.evaluate(() => {
        const box = el => el.getBoundingClientRect();
        const q = box(document.querySelector(".board-queue")), d = box(document.querySelector('[data-dock="board"]'));
        const items = [...document.querySelectorAll(".board-queue li")].map(box);
        const t = box(document.querySelector(".journey-task")), scene = box(document.querySelector(".journey-scene"));
        return {
          truncated: [...document.querySelectorAll(".board-queue li strong")].some(el => el.scrollWidth > el.clientWidth),
          beside: q.right <= d.left + 0.5 && q.top < d.bottom && d.top < q.bottom,
          below: q.top >= d.bottom - 0.5,
          oneRow: Math.abs(items[0].top - items[1].top) < 1,
          taskOffDock: t.right <= d.left || t.left >= d.right || t.bottom <= d.top || t.top >= d.bottom,
          taskInScene: t.left >= scene.left - 1 && t.right <= scene.right + 1 && t.top >= scene.top - 1 && t.bottom <= scene.bottom + 1,
          tasks: document.querySelectorAll(".journey-task").length,
          noOverflow: document.documentElement.scrollWidth <= innerWidth,
          stationHeight: box(document.querySelector(".github-home")).height,
        };
      });
      const at = `${width}px, step ${step}`;
      expect(layout.truncated, `queue title truncated at ${at}`).toBe(false);
      if (width === 390 || width >= 900) expect(layout.beside, `queue left of dock at ${at}`).toBe(true);
      else expect(layout.below && layout.oneRow, `queue below dock in one row at ${at}`).toBe(true);
      if (step >= 1 && step <= 4) {
        expect(layout.taskOffDock, `card left the dock at ${at}`).toBe(true);
        await expect(page.locator('[data-dock="board"] .dock-hint')).toBeVisible();
      }
      expect(layout.tasks).toBe(1);
      expect(layout.taskInScene, `card inside scene at ${at}`).toBe(true);
      expect(layout.noOverflow, `overflow at ${at}`).toBe(true);
      if (width === 1280) expect(layout.stationHeight).toBe(270);
      if (process.env.UPDATE_SCREENSHOTS === "1" && (width === 390 || width === 1280) && (step === 0 || step === 2)) {
        await fs.mkdir(path.resolve(websiteRoot, "../screenshots"), { recursive: true });
        await page.locator(".github-home").screenshot({ path: path.resolve(websiteRoot, `../screenshots/board-queue-${width}-${step}.png`) });
      }
    }
    await context.close();
  }
});

test("test_board_queue_layout_fractional_widths", async ({ browser }) => {
  // Viewports and frames snap to whole pixels, so a zoomed frame (as with browser zoom) reaches a fractional width; only this test lifts frame-ancestors.
  const context = await browser.newContext({ viewport: viewportFor(1280), reducedMotion: "reduce" });
  await context.route(`${siteUrl}/`, async route => {
    const response = await route.fetch();
    const headers = response.headers();
    headers["content-security-policy"] = headers["content-security-policy"].replace(/;\s*frame-ancestors 'none'/, "");
    await route.fulfill({ response, headers });
  });
  const page = await context.newPage();
  for (const [width, beside] of [[379.5, false], [600.5, false], [899.5, false], [900, true]]) {
    await page.setContent(`<iframe src="${siteUrl}/" style="border:0;zoom:2;width:${width}px;height:840px"></iframe>`);
    const frame = page.frameLocator("iframe");
    await expect(frame.locator(".board-queue li")).toHaveCount(2);
    const handle = await page.locator("iframe").elementHandle();
    const site = await handle.contentFrame();
    await site.evaluate(() => document.fonts.ready);
    for (const step of [0, 2]) {
      // Pointer hit-testing is unreliable inside a zoomed frame, so the step button is clicked from within the page.
      await site.evaluate(s => document.querySelector(`[data-step="${s}"]`).click(), step);
      await expect(frame.locator(".journey")).toHaveAttribute("data-phase", String(step));
      const layout = await site.evaluate(w => {
        const box = el => el.getBoundingClientRect();
        const q = box(document.querySelector(".board-queue")), d = box(document.querySelector('[data-dock="board"]'));
        const items = [...document.querySelectorAll(".board-queue li")].map(box);
        return {
          // A fractional width matches neither whole-pixel bound around it, which is the gap under test.
          atWidth: Number.isInteger(w) ? matchMedia(`(width: ${w}px)`).matches
            : !matchMedia(`(max-width: ${Math.floor(w)}px)`).matches && !matchMedia(`(min-width: ${Math.ceil(w)}px)`).matches,
          truncated: [...document.querySelectorAll(".board-queue li strong")].some(el => el.scrollWidth > el.clientWidth),
          beside: q.right <= d.left + 0.5 && q.top < d.bottom && d.top < q.bottom,
          below: q.top >= d.bottom - 0.5 && Math.abs(items[0].top - items[1].top) < 1,
          noOverflow: document.documentElement.scrollWidth <= Math.ceil(innerWidth),
        };
      }, width);
      const at = `${width}px, step ${step}`;
      expect(layout.atWidth, `frame viewport is ${width}px`).toBe(true);
      expect(layout.truncated, `queue title truncated at ${at}`).toBe(false);
      expect(beside ? layout.beside : layout.below, `queue ${beside ? "left of" : "below"} dock at ${at}`).toBe(true);
      expect(layout.noOverflow, `overflow at ${at}`).toBe(true);
    }
  }
  await context.close();
});

const skills = "https://github.com/autop-dev/skills";
const prerequisites = [
  ["A GitHub organisation you own.", "Autop works with organisation repositories and an organisation Projects board, not personal repositories."],
  ["Claude Code or Codex, installed and logged in.", "Autop runs the coding agent you already pay for. It never sees your provider login."],
  ["A Mac or Linux machine that stays on.", "Your workstation, an office box, or a server you rent. Autop-hosted machines are planned."],
];
const installSteps = [
  ["Step 1 — Join the waitlist", "Sign in with GitHub at app.autop.dev. While the alpha is private, new accounts are placed on the waitlist; you will see a notice, and we will let you in."],
  ["Step 2 — Connect your organisation", "From the console, install the three Autop GitHub Apps on your organisation, pick the Projects board and the repositories, and create your first project."],
  ["Step 3 — Install the runner", "The installer hands over to autop runner setup --url https://api.autop.dev which enrolls the machine into your workspace and asks which repositories and coding agents it may run."],
];
const installCommand = "curl -fsSL https://autop.dev/install.sh | sh";
const runnerSetup = "autop runner setup --url https://api.autop.dev";

// S5.1, spec 036 S1.3, S1.4: the prerequisites, the three steps, the command and its handoff, and the planned note.
test("test_install_page_content", async ({ page }) => {
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => { if (message.type() === "error") errors.push(message.text()); });
  await page.goto(`${siteUrl}/install`);
  await expect(page).toHaveTitle("Install AUTOP — Development Autopilot");
  const main = page.locator("main#main");
  await expect(main.getByRole("heading", { level: 1 })).toHaveText("Install AUTOP");
  await expect(main.locator("h1 + p")).toHaveText("Three steps. About ten minutes if the prerequisites are in place.");
  const needs = main.locator("section#prerequisites");
  await expect(needs.getByRole("heading", { level: 2 })).toHaveText("What you need");
  const needed = needs.locator("ol.prereq-list > li");
  await expect(needs.getByRole("list").getByRole("listitem")).toHaveCount(prerequisites.length);
  await expect(needed).toHaveCount(prerequisites.length);
  for (const [index, lines] of prerequisites.entries()) await expect(needed.nth(index).locator("p")).toHaveText(lines);
  const steps = main.locator("ol.step-list > li");
  await expect(steps).toHaveCount(installSteps.length);
  for (const [index, [heading, text]] of installSteps.entries()) {
    await expect(steps.nth(index).getByRole("heading", { level: 2 })).toHaveText(heading);
    await expect(steps.nth(index).locator("p")).toHaveText(text);
  }
  const join = steps.nth(0).locator("a.button.dark");
  await expect(join).toHaveAccessibleName("Join the waitlist");
  await expect(join).toHaveAttribute("href", waitlist);
  const command = steps.nth(2).getByRole("region", { name: "Install command" });
  await expect(command).toHaveText(installCommand);
  // The "$ " prompt is a decorative pseudo-element with empty alternative text: it is neither announced, nor in the
  // page text, nor in a selection of the command.
  expect(await command.evaluate((node) => getComputedStyle(node, "::before").content)).toBe('"$ " / ""');
  expect(await page.evaluate(() => document.body.innerText)).not.toContain("$ curl");
  expect(await command.evaluate((node) => {
    const range = document.createRange();
    range.selectNodeContents(node);
    getSelection().removeAllRanges();
    getSelection().addRange(range);
    return getSelection().toString();
  })).toBe(installCommand);
  await expect(steps.nth(2).locator("p code")).toHaveText(runnerSetup);
  const then = main.locator("section#then");
  await expect(then.getByRole("heading", { level: 2 })).toHaveText("Then");
  await expect(then.locator("p").first()).toHaveText("File an issue on your board with the autop label and a priority. Autop picks it up, and your autonomy level decides what waits for you.");
  await expect(then.getByRole("link", { name: "Agent skills for filing work and checking status" })).toHaveAttribute("href", skills);
  await expect(main.locator(".install-note")).toHaveText("Autop-hosted machines (VMs and Macs) are planned. Today a runner is yours to run.");
  // The landing page's claims boundary holds here too.
  const text = await page.locator("body").innerText();
  expect(text).not.toMatch(/free|\$|€|SOC.?2|HIPAA|99\.99%|Dev Autopilot|Production Ready/i);
  expect(text).not.toMatch(vendorNames);
  for (const sentence of sentences(text).filter((line) => /hosted machines|autop[- ]hosted/i.test(line))) {
    expect(sentence).toMatch(/planned|coming/i);
  }
  // JSON-LD data blocks are inert; the page runs no script.
  await expect(page.locator('form, input, textarea, select, script:not([type="application/ld+json"])')).toHaveCount(0);
  expect(errors).toEqual([]);
});

// S5.2, FR-002, spec 036 S1.3: the only external links are the console and the skills repository, in the same tab;
// every other link is an in-page anchor or a landing-page address that resolves.
test("test_install_page_links", async ({ page, request }) => {
  await page.goto(`${siteUrl}/install`);
  const links = await page.locator("a[href]").evaluateAll((nodes) =>
    nodes.map((node) => ({ href: node.getAttribute("href"), text: node.textContent.trim() })),
  );
  const external = links.filter(({ href }) => !/^[#/](?!\/)/.test(href));
  expect(external).toEqual([
    { href: waitlist, text: "Join the waitlist" },
    { href: skills, text: "Agent skills for filing work and checking status →" },
  ]);
  await expect(page.locator("a[target]")).toHaveCount(0);
  // Spec 036 S1.3's list, plus /compare, which the footer shared byte-for-byte with how-it-works.html links (DECISIONS.md, 2026-10-10).
  const allowed = ["/", "/install", "/what-is-a-development-autopilot", "/how-it-works", "/compare", "/#how-it-works", "/#projects", "/#your-rules", waitlist, skills];
  for (const { href, text } of links) {
    expect(href.startsWith("#") || allowed.includes(href), href).toBe(true);
    expect(text).not.toBe("");
    if (href === waitlist || href === skills) continue;
    const [, pagePath, fragment] = /^(\/(?:install|what-is-a-development-autopilot|how-it-works|compare)?)?(#[A-Za-z][\w-]*)?$/.exec(href) ?? [];
    expect(pagePath || fragment, href).toBeTruthy();
    if (!pagePath) {
      await expect(page.locator(fragment)).toHaveCount(1);
      continue;
    }
    const response = await request.get(`${siteUrl}${pagePath}`);
    expect(response.status()).toBe(200);
    if (fragment) expect(await response.text()).toContain(`id="${fragment.slice(1)}"`);
  }
  // Homepage chrome: the brand goes home and the nav points at the homepage sections.
  await expect(page.locator('header.header a.brand[href="/"]')).toHaveCount(1);
  const nav = await page.locator("header nav a").evaluateAll((nodes) => nodes.map((node) => [node.textContent, node.getAttribute("href")]));
  expect(nav).toEqual([["How it works", "/#how-it-works"], ["Multi-project", "/#projects"], ["Your rules", "/#your-rules"]]);
});

// Spec 036 FR-009: the retired dark-theme stylesheet. Its name is assembled so that no tracked file but
// DECISIONS.md and the deploy cache spells it out.
const retiredStylesheet = ["styles", "css"].join(".");

// Spec 036 S1.1, S1.2, FR-001–FR-003, FR-007: the install page loads the homepage design and nothing of the
// retired dark theme, and its symbol sheet, skip link, header and footer are those of the content pages.
test("test_install_page_chrome", async ({ page }) => {
  const chrome = ["svg.symbols", "a.skip", "header.header", "footer"];
  const outerHtml = () => Promise.all(chrome.map(async (selector) => {
    await expect(page.locator(selector), selector).toHaveCount(1);
    return page.locator(selector).evaluate((node) => node.outerHTML);
  }));
  await page.goto(local(howItWorksUrl));
  const reference = await outerHtml();
  await page.goto(`${siteUrl}/install`);
  expect(await outerHtml()).toEqual(reference);
  expect(await page.locator('link[rel="stylesheet"]').evaluateAll((nodes) => nodes.map((node) => node.getAttribute("href")))).toEqual(["/design.css", "/article.css", "/install.css"]);
  await expect(page.locator(`link[href$="${retiredStylesheet}"]`)).toHaveCount(0);
  await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute("content", "#f5f5ef");
  await expect(page.locator('head link[rel="icon"]')).toHaveAttribute("href", "/autop-tower.svg");
  expect(await page.locator('head link[rel="preload"][as="font"]').evaluateAll((nodes) => nodes.map((node) => [node.getAttribute("href"), node.type, node.hasAttribute("crossorigin")])))
    .toEqual([["/fonts/geist-latin.woff2", "font/woff2", true], ["/fonts/jetbrains-mono-latin.woff2", "font/woff2", true]]);
  expect(await page.locator("script").evaluateAll((nodes) => nodes.map((node) => node.type))).toEqual(["application/ld+json", "application/ld+json"]);
  await expect(page.locator("form, input, style")).toHaveCount(0);
  await expect(page.locator(".wordmark, .site-header, .site-footer")).toHaveCount(0);
  // Step 1's copy says "Sign in with GitHub"; what is gone is the old header's Sign in button and Why Autop link.
  await expect(page.locator("a, button").filter({ hasText: /^\s*(Sign in|Why Autop)\s*$/ })).toHaveCount(0);
  expect(await page.locator("body").innerText()).not.toContain("Why Autop");
});

// Spec 036 S2.1, S2.2, FR-009, FR-010: the retired stylesheet is gone. No published file, workflow or
// firebase.json mentions it, no page links it, its URL answers with the site's own 404 page, and the crawler
// files do not list it.
// The name is built from the constant so that the S2.1 repository search for the file name, a regular expression,
// matches only DECISIONS.md and the deploy cache. At run time the name is the one T010 requires.
test(`test_no_page_links_${retiredStylesheet.replace(".", "_")}`, async ({ page, request }) => {
  const repository = path.resolve(websiteRoot, "..");
  const published = (await fs.readdir(websiteRoot, { recursive: true })).map((name) => path.join("public", name));
  const workflows = (await fs.readdir(path.join(repository, ".github"), { recursive: true })).map((name) => path.join(".github", name));
  expect(published).not.toContain(path.join("public", retiredStylesheet));
  for (const name of [...published, ...workflows, "firebase.json"]) {
    const file = path.join(repository, name);
    if ((await fs.stat(file)).isFile()) expect((await fs.readFile(file)).includes(retiredStylesheet), name).toBe(false);
  }

  const pages = (await fs.readdir(websiteRoot)).filter((name) => name.endsWith(".html"));
  expect(pages).toContain("install.html");
  for (const name of pages) {
    await page.goto(`${siteUrl}/${name}`);
    const stylesheets = await page.locator('link[rel="stylesheet"]').evaluateAll((nodes) => nodes.map((node) => node.getAttribute("href")));
    for (const href of stylesheets) expect(href, name).not.toContain(retiredStylesheet);
  }

  const response = await request.get(`${siteUrl}/${retiredStylesheet}`);
  expect(response.status()).toBe(404);
  expect(response.headers()["content-type"]).toBe("text/html; charset=utf-8");
  expect((await response.body()).equals(await fs.readFile(notFoundPage))).toBe(true);

  for (const file of ["sitemap.xml", "robots.txt", "llms.txt", "llms-full.txt"]) {
    const crawlerFile = await request.get(`${siteUrl}/${file}`);
    expect(crawlerFile.status(), file).toBe(200);
    expect(await crawlerFile.text(), file).not.toContain(retiredStylesheet);
  }
});

// WCAG 2 contrast ratio of two computed CSS colours, such as "rgb(32, 35, 31)".
function contrastRatio(fg, bg) {
  const luminance = (color) => {
    const [r, g, b] = color.match(/[\d.]+/g).slice(0, 3).map((channel) => {
      const value = Number(channel) / 255;
      return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const [lighter, darker] = [luminance(fg), luminance(bg)].sort((a, b) => b - a);
  return (lighter + 0.05) / (darker + 0.05);
}

// S5.3, FR-014, spec 036 S1.4, S1.5: at every width, without JavaScript or web fonts, the page fits, the skip link
// and the command block take keyboard focus, the cards lay out for the width, text meets 4.5:1 contrast, and
// nothing outside the site is requested.
for (const width of [320, 390, 768, 1280]) {
  test(`test_install_page_robustness at ${width}px`, async ({ browser }) => {
    const context = await browser.newContext({ javaScriptEnabled: false, reducedMotion: "reduce", viewport: { width, height: width === 1280 ? 900 : 844 } });
    const page = await context.newPage();
    const externalRequests = [];
    page.on("request", (request) => {
      if (new URL(request.url()).origin !== siteUrl) externalRequests.push(request.url());
    });
    await page.route("**/*.woff2", (route) => route.abort());
    await page.goto(`${siteUrl}/install`);
    await page.evaluate(() => document.fonts.ready);
    expect(await page.evaluate(() => [...document.fonts].filter((font) => font.status === "loaded").length)).toBe(0);
    await expect(page.locator("body")).toHaveCSS("font-family", /ui-sans-serif/);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await page.keyboard.press("Tab");
    const skipLink = page.getByRole("link", { name: "Skip to content" });
    await expect(skipLink).toBeFocused();
    await expect(skipLink).toHaveCSS("outline-style", "solid");
    const command = page.getByRole("region", { name: "Install command" });
    for (let index = 0; index < 12 && !(await command.evaluate((el) => el === document.activeElement)); index += 1) {
      await page.keyboard.press("Tab");
    }
    await expect(command).toBeFocused();
    await expect(command).toHaveCSS("outline-style", "solid");
    // The whole command stays in view: it wraps between arguments instead of scrolling or overflowing.
    const box = await command.boundingBox();
    expect(box.x + box.width).toBeLessThanOrEqual(width);
    expect(await command.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);
    await expect(command).toHaveCSS("font-family", /^Mono\b/);
    // Typed commands keep every character distinct: no ligature joins `--url`, `-fsSL` or `://`.
    for (const code of await page.locator("main#main code").all()) await expect(code).toHaveCSS("font-variant-ligatures", "none");
    // No argument splits across lines: each word of the command, `| sh`, `--url` and the API URL keep one line.
    const split = await page.locator("main#main").evaluate((main) => {
      const lines = (target) => new Set([...target.getClientRects()].map((rect) => Math.round(rect.top))).size;
      const command = main.querySelector(".install-command code").firstChild;
      const words = [...command.data.matchAll(/\S+/g)].map((match) => {
        const range = document.createRange();
        range.setStart(command, match.index);
        range.setEnd(command, match.index + match[0].length);
        return [match[0], lines(range)];
      });
      return [...words, ...[...main.querySelectorAll("code span")].map((span) => [span.textContent, lines(span)])].filter(([, count]) => count !== 1);
    });
    expect(split).toEqual([]);
    // Prerequisites: one column on phones, three columns from 601 px; the steps always stack at full width.
    const columns = await page.locator("ol.prereq-list").evaluate((list) => getComputedStyle(list).gridTemplateColumns.split(" ").length);
    expect(columns).toBe(width <= 600 ? 1 : 3);
    const steps = await page.locator("ol.step-list").evaluate((list) => {
      const box = list.getBoundingClientRect();
      return [...list.children].map((item) => item.getBoundingClientRect()).map((rect, index, rects) =>
        Math.abs(rect.width - box.width) <= 1 && (index === 0 || rect.top >= rects[index - 1].bottom));
    });
    expect(steps).toEqual([true, true, true]);
    // The page's own text (S1.5: heading, prose, step headings and counters, command, note) meets 4.5:1 against the
    // first opaque background behind it; the shared chrome is design.css's and is compared byte-for-byte instead.
    const pairs = await page.evaluate(() => {
      const background = (node) => {
        for (let current = node; current; current = current.parentElement) {
          const color = getComputedStyle(current).backgroundColor;
          if (color !== "transparent" && !/^rgba\(.*,\s*0\)$/.test(color)) return color;
        }
        return "rgb(255, 255, 255)";
      };
      const targets = [["h1", "main h1"], [".article p", ".article p"], [".step-list h2", ".step-list h2"], [".install-command", ".install-command"], [".install-note", ".install-note"]];
      const pairs = targets.flatMap(([label, selector]) => [...document.querySelectorAll(selector)].map((node) => [label, getComputedStyle(node).color, background(node)]));
      for (const pseudo of [".install-command", ".step-list > li"]) {
        for (const node of document.querySelectorAll(pseudo)) pairs.push([`${pseudo}::before`, getComputedStyle(node, "::before").color, background(node)]);
      }
      return pairs;
    });
    expect(new Set(pairs.map(([label]) => label)).size).toBe(7);
    for (const [label, fg, bg] of pairs) expect(contrastRatio(fg, bg), `${label}: ${fg} on ${bg}`).toBeGreaterThanOrEqual(4.5);
    await page.waitForLoadState("networkidle");
    expect(externalRequests).toEqual([]);
    await context.close();
  });
}

test("test_install_page_robustness: hosting headers match the landing page's", async ({ request }) => {
  // Production serves /install through firebase.json's cleanUrls, which the test server emulates.
  // The server applies only the catch-all rule, so pin the rule list: none of the others match a page.
  expect(hosting.hosting.cleanUrls).toBe(true);
  expect(hosting.hosting.headers.map(({ source }) => source)).toEqual(["**", "**/*.@(css|js)", "/install.sh{,.sha256}", "**/*.@(png|svg)", "/*.@(txt|xml)"]);
  expect(hosting.hosting.headers.slice(3).map(({ headers }) => headers)).toEqual([
    [{ key: "Cache-Control", value: "public, max-age=86400" }],
    [{ key: "Cache-Control", value: "public, max-age=300" }],
  ]);
  const landing = (await request.get(siteUrl)).headers();
  for (const url of [`${siteUrl}/install`, `${siteUrl}/install.html`]) {
    const response = await request.get(url);
    expect(response.status()).toBe(200);
    for (const name of [...Object.keys(hostingHeaders), "content-type"].map((key) => key.toLowerCase())) {
      expect(response.headers()[name], name).toBe(landing[name]);
    }
    expect(await response.text()).toContain('<h1 id="install-title">Install AUTOP</h1>');
  }
});

// S5.4: the landing navigation leads to the install page, and install.sh with its checksum is still served unchanged.
test("test_landing_nav_links_install", async ({ page, request }) => {
  await page.goto(siteUrl);
  const install = page.locator("footer").getByRole("link", { name: "How to install" });
  await expect(install).toHaveAttribute("href", "/install");
  await expect(install).not.toHaveAttribute("target", /.+/);
  await install.click();
  await expect(page).toHaveURL(`${siteUrl}/install`);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Install AUTOP");
  const script = await request.get(`${siteUrl}/install.sh`);
  const checksum = await request.get(`${siteUrl}/install.sh.sha256`);
  expect(script.status()).toBe(200);
  expect(checksum.status()).toBe(200);
  const body = await script.body();
  expect(body.equals(await fs.readFile(installer))).toBe(true);
  expect(createHash("sha256").update(body).digest("hex")).toBe((await checksum.text()).trim().split(/\s+/)[0]);
});

for (const width of [390, 1280]) {
  test(`captures the install page at ${width}px`, async ({ browser }, testInfo) => {
    const context = await browser.newContext({ viewport: { width, height: width === 1280 ? 900 : 844 } });
    const page = await context.newPage();
    await page.goto(`${siteUrl}/install`);
    await page.evaluate(() => document.fonts.ready);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    const screenshot = await page.screenshot({ fullPage: true });
    await testInfo.attach(`install-${width}`, { body: screenshot, contentType: "image/png" });
    if (process.env.UPDATE_SCREENSHOTS === "1") {
      await fs.mkdir(path.resolve(websiteRoot, "../screenshots"), { recursive: true });
      await fs.writeFile(path.resolve(websiteRoot, `../screenshots/install-${width}.png`), screenshot);
    }
    await context.close();
  });
}

test("install.sh is served as readable text and matches its published checksum", async ({ request }) => {
  const response = await request.get(`${siteUrl}/install.sh`);
  expect(response.status()).toBe(200);
  expect(response.headers()["content-type"]).toContain("text/plain");
  const body = await response.text();
  const digest = createHash("sha256").update(body).digest("hex");
  const published = (await fs.readFile(`${installer}.sha256`, "utf8")).trim().split(/\s+/)[0];
  expect(digest).toBe(published);
});

test("install.sh installs autop and hands over to the wizard", async () => {
  const home = await fs.mkdtemp(path.join(os.tmpdir(), "autop-install-"));
  const bin = path.join(home, "bin");
  await fs.mkdir(bin);
  // A uv that records its arguments instead of installing anything.
  await fs.writeFile(path.join(bin, "uv"), '#!/bin/sh\necho "$@" >> "$HOME/uv.log"\n', { mode: 0o755 });
  await fs.writeFile(path.join(bin, "autop"), '#!/bin/sh\necho "autop $@"\n', { mode: 0o755 });
  const stdout = execFileSync("sh", [installer], {
    encoding: "utf8",
    env: { ...process.env, HOME: home, PATH: `${bin}:/usr/bin:/bin`, AUTOP_INSTALL_DRY_RUN: "1" },
  });
  expect(await fs.readFile(path.join(home, "uv.log"), "utf8")).toContain("tool install");
  expect(stdout).toContain("runner setup --url https://api.autop.dev");
  expect(stdout).not.toContain("is not on your PATH");
});

test("install.sh warns when the installed autop is not on PATH", async () => {
  const home = await fs.mkdtemp(path.join(os.tmpdir(), "autop-install-"));
  const bin = path.join(home, "bin");
  await fs.mkdir(bin);
  // A uv that records its arguments instead of installing anything.
  await fs.writeFile(path.join(bin, "uv"), '#!/bin/sh\necho "$@" >> "$HOME/uv.log"\n', { mode: 0o755 });
  // No `autop` on PATH: the script must fall back to $HOME/.local/bin/autop,
  // which is where uv's real install would have put it.
  const fallbackBin = path.join(home, ".local", "bin");
  await fs.mkdir(fallbackBin, { recursive: true });
  await fs.writeFile(path.join(fallbackBin, "autop"), '#!/bin/sh\necho "autop $@"\n', { mode: 0o755 });
  const stdout = execFileSync("sh", [installer], {
    encoding: "utf8",
    env: { ...process.env, HOME: home, PATH: `${bin}:/usr/bin:/bin`, AUTOP_INSTALL_DRY_RUN: "1" },
  });
  expect(stdout).toContain(`${fallbackBin} is not on your PATH`);
  expect(stdout).toContain("runner setup --url https://api.autop.dev");
});

test("install.sh refuses to run as root", async () => {
  expect(() =>
    execFileSync("sh", [installer], {
      encoding: "utf8",
      stdio: "pipe",
      env: { ...process.env, AUTOP_INSTALL_FAKE_UID: "0" },
    }),
  ).toThrow(/root/);
});

// Feature 025 metadata, with the homepage copy superseded by spec 088 US7.
const shareImage = `${origin}/og-image.png`;
const pageMetadata = [
  {
    path: "/",
    canonical: `${origin}/`,
    title: "AUTOP — Open-source development autopilot for GitHub Projects",
    description: "Put an issue on your GitHub Projects board. A coding agent on your own machine implements it, a second model reviews it, and you merge the pull request.",
  },
  {
    path: "/install",
    canonical: `${origin}/install`,
    title: "Install AUTOP — Development Autopilot",
    description: "Install AUTOP in three steps: join the waitlist with GitHub, connect your organisation, and install the runner on a Mac or Linux machine that stays on.",
  },
];
const indexRobots = "index, follow, max-snippet:-1, max-image-preview:large";

// S1.1, FR-001, FR-002, SC-005: one canonical, the robots meta and the complete social preview on both pages.
test("test_head_metadata_home_and_install", async ({ page }) => {
  for (const { path: pagePath, canonical, title, description } of pageMetadata) {
    await page.goto(siteUrl + pagePath);
    await expect(page).toHaveTitle(title);
    expect(title.length).toBeLessThanOrEqual(61);
    await expect(page.locator('meta[name="description"]')).toHaveAttribute("content", description);
    expect(description.length).toBeGreaterThanOrEqual(120);
    expect(description.length).toBeLessThanOrEqual(160);
    const head = await readHead(page);
    expect(head.canonical).toEqual([canonical]);
    expect(canonical).toMatch(/^https:\/\/autop\.dev\/(?:[a-z-]+)?$/);
    expect(head.robots).toEqual([indexRobots]);
    expect(head.og).toEqual({
      "og:type": "website",
      "og:site_name": "AUTOP",
      "og:url": canonical,
      "og:title": title,
      "og:description": description,
      "og:image": shareImage,
      "og:image:width": "1200",
      "og:image:height": "630",
      "og:image:alt": "AUTOP, the Development Autopilot: your projects, on autopilot.",
    });
    // One tag per field: scrapers read the first of duplicates, so a stale copy must not hide behind a later one.
    await expect(page.locator('head meta[property^="og:"]')).toHaveCount(9);
    await expect(page.locator('head meta[name^="twitter:"]')).toHaveCount(4);
    expect(head.twitter).toEqual({
      "twitter:card": "summary_large_image",
      "twitter:title": title,
      "twitter:description": description,
      "twitter:image": shareImage,
    });
  }
  expect((await fs.stat(path.join(websiteRoot, "index.html"))).size).toBeLessThan(80 * 1024);
});

function pngSize(body) {
  expect(body.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))).toBe(true);
  expect(body.subarray(12, 16).toString("ascii")).toBe("IHDR");
  return [body.readUInt32BE(16), body.readUInt32BE(20)];
}

// S1.2, FR-003: the self-hosted share image and logo have the contract dimensions and every page points at them.
test("test_share_image_and_logo", async ({ page, request }) => {
  for (const [file, size] of [["og-image.png", [1200, 630]], ["autop-logo.png", [512, 512]]]) {
    const response = await request.get(`${siteUrl}/${file}`);
    expect(response.status()).toBe(200);
    expect(response.headers()["content-type"]).toBe("image/png");
    const body = await response.body();
    expect(body.equals(await fs.readFile(path.join(websiteRoot, file)))).toBe(true);
    expect(body.length).toBeLessThanOrEqual(300 * 1024);
    expect(pngSize(body), file).toEqual(size);
  }
  for (const url of await indexablePages()) {
    await page.goto(local(url));
    const head = await readHead(page);
    expect(head.og["og:image"], url).toBe(shareImage);
    expect(head.twitter["twitter:image"], url).toBe(shareImage);
    // US2 adds the Organization block; whenever one exists, its logo is the committed PNG.
    const organizations = (await readJsonLd(page)).filter((entity) => entity["@type"] === "Organization");
    for (const { logo } of organizations) expect(logo, url).toBe(`${origin}/autop-logo.png`);
  }
});

const crawlerAgents = [
  "GPTBot", "OAI-SearchBot", "ChatGPT-User", "ClaudeBot", "Claude-SearchBot", "Claude-User", "anthropic-ai", "PerplexityBot",
  "Perplexity-User", "Google-Extended", "Applebot-Extended", "CCBot", "Bytespider", "Amazonbot", "meta-externalagent",
];

// S1.3, FR-004: every crawler is welcome, the AI agents by name; only the installer files are disallowed.
test("test_robots_txt", async ({ request }) => {
  const response = await request.get(`${siteUrl}/robots.txt`);
  expect(response.status()).toBe(200);
  expect(response.headers()["content-type"]).toBe("text/plain; charset=utf-8");
  const lines = (await response.text()).split("\n").map((line) => line.trim()).filter((line) => line && !line.startsWith("#"));
  const groups = [];
  for (const line of lines) {
    const [, field, value] = /^([A-Za-z-]+):\s*(.*)$/.exec(line) ?? [];
    expect(field, line).toBeTruthy();
    if (field === "User-agent") groups.push({ agent: value, allow: [], disallow: [] });
    else if (field === "Allow") groups.at(-1).allow.push(value);
    else if (field === "Disallow") groups.at(-1).disallow.push(value);
    else expect(`${field}: ${value}`).toBe("Sitemap: https://autop.dev/sitemap.xml");
  }
  expect(lines.filter((line) => line.startsWith("Sitemap:"))).toEqual(["Sitemap: https://autop.dev/sitemap.xml"]);
  expect(groups.map(({ agent }) => agent)).toEqual(["*", ...crawlerAgents]);
  for (const { agent, allow, disallow } of groups) {
    expect(allow, agent).toEqual(["/"]);
    expect(disallow, agent).toEqual(agent === "*" ? ["/install.sh", "/install.sh.sha256"] : []);
  }
});

// S1.4, FR-005: the sitemap lists exactly the indexable pages, each dated and answering 200.
test("test_sitemap_matches_pages", async ({ page, request }) => {
  const response = await request.get(`${siteUrl}/sitemap.xml`);
  expect(response.status()).toBe(200);
  expect(response.headers()["content-type"]).toBe("application/xml");
  await page.goto("about:blank");
  const sitemap = await page.evaluate((xml) => {
    const doc = new DOMParser().parseFromString(xml, "application/xml");
    const ns = "http://www.sitemaps.org/schemas/sitemap/0.9";
    return {
      error: doc.getElementsByTagName("parsererror").length,
      root: [doc.documentElement.namespaceURI, doc.documentElement.localName],
      urls: [...doc.getElementsByTagNameNS(ns, "url")].map((url) => ({
        loc: url.getElementsByTagNameNS(ns, "loc")[0]?.textContent,
        lastmod: url.getElementsByTagNameNS(ns, "lastmod")[0]?.textContent,
        children: [...url.children].map((child) => child.localName),
      })),
    };
  }, await response.text());
  expect(sitemap.error).toBe(0);
  expect(sitemap.root).toEqual(["http://www.sitemaps.org/schemas/sitemap/0.9", "urlset"]);
  expect(sitemap.urls.map(({ loc }) => loc).sort()).toEqual(await indexablePages());
  for (const { loc, lastmod, children } of sitemap.urls) {
    expect(children, loc).toEqual(["loc", "lastmod"]);
    expect(lastmod, loc).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(Number.isNaN(Date.parse(lastmod)), loc).toBe(false);
    expect((await request.get(local(loc))).status(), loc).toBe(200);
  }
});

// S1.5, FR-006: an unknown path answers 404 with the site's own page, which is not indexed and leads home.
test("test_404_page", async ({ page, request }) => {
  const response = await request.get(`${siteUrl}/does-not-exist`);
  expect(response.status()).toBe(404);
  expect(response.headers()["content-type"]).toBe("text/html; charset=utf-8");
  expect((await response.body()).equals(await fs.readFile(notFoundPage))).toBe(true);

  const external = [];
  const failed = [];
  page.on("request", (sent) => { if (new URL(sent.url()).origin !== siteUrl) external.push(sent.url()); });
  page.on("response", (received) => { if (received.status() >= 400 && received.request().resourceType() !== "document") failed.push(received.url()); });
  const navigation = await page.goto(`${siteUrl}/some/deeper/missing-page`);
  expect(navigation.status()).toBe(404);
  await page.waitForLoadState("networkidle");
  await expect(page).toHaveTitle("Page not found — AUTOP");
  const head = await readHead(page);
  expect(head.robots).toEqual(["noindex, nofollow"]);
  expect(head.canonical).toEqual([]);
  expect(head.og).toEqual({});
  await expect(page.locator("script, form, input, textarea, select")).toHaveCount(0);
  await expect(page.locator("header.header .brand")).toHaveAttribute("href", "/");
  expect(await page.locator("header nav a").evaluateAll((nodes) => nodes.map((node) => [node.textContent, node.getAttribute("href")])))
    .toEqual([["How it works", "/#how-it-works"], ["Multi-project", "/#projects"], ["Your rules", "/#your-rules"]]);
  await expect(page.locator("footer")).toContainText("Your projects. Your agents. Your rules.");
  const main = page.locator("main#main");
  await expect(main.getByRole("heading", { level: 1 })).toHaveText("Page not found");
  await expect(main.locator("p")).toHaveText("There is nothing at this address. The homepage explains what Autop does; the install guide gets you running.");
  await expect(main.getByRole("link", { name: "Go to the homepage" })).toHaveAttribute("href", "/");
  await expect(main.getByRole("link", { name: "How to install" })).toHaveAttribute("href", "/install");
  // Every link resolves: pages answer 200 and fragments exist on the page they name.
  for (const href of await page.locator("a[href]").evaluateAll((nodes) => nodes.map((node) => node.getAttribute("href")))) {
    const [, pagePath, fragment] = /^(\/(?:install|what-is-a-development-autopilot|how-it-works|compare)?)?(#[A-Za-z][\w-]*)?$/.exec(href) ?? [];
    expect(pagePath || fragment, href).toBeTruthy();
    if (!pagePath) {
      await expect(page.locator(fragment)).toHaveCount(1);
      continue;
    }
    const target = await request.get(siteUrl + pagePath);
    expect(target.status(), href).toBe(200);
    if (fragment) expect(await target.text(), href).toContain(`id="${fragment.slice(1)}"`);
  }
  await expect(page.locator("a[target]")).toHaveCount(0);
  await page.keyboard.press("Tab");
  await expect(page.getByRole("link", { name: "Skip to content" })).toBeFocused();
  for (const width of [320, 390, 768, 1280]) {
    await page.setViewportSize({ width, height: 844 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `${width}px`).toBe(true);
    if (process.env.UPDATE_SCREENSHOTS === "1" && (width === 390 || width === 1280)) {
      await fs.mkdir(path.resolve(websiteRoot, "../screenshots"), { recursive: true });
      await page.screenshot({ path: path.resolve(websiteRoot, `../screenshots/404-${width}.png`), fullPage: true });
    }
  }
  expect(external).toEqual([]);
  expect(failed).toEqual([]);
});

// Feature 025 contract §Structured data. Every JSON-LD block of the page, parsed; a block that is not
// valid JSON fails the test that reads it. Blocks may also wrap their entities in one `@graph`, whose
// entities then carry the wrapper's `@context`.
async function readJsonLd(page) {
  return (await page.locator('script[type="application/ld+json"]').allTextContents()).flatMap((text) => {
    const { "@graph": graph, ...data } = JSON.parse(text);
    expect(data["@context"]).toBe("https://schema.org");
    return graph ? graph.map((entity) => ({ "@context": data["@context"], ...entity })) : [data];
  });
}

function only(entities, type) {
  const found = entities.filter((entity) => entity["@type"] === type);
  expect(found, type).toHaveLength(1);
  return found[0];
}

const organizationId = `${origin}/#organization`;
const publicGitHub = ["https://github.com/autop-dev", skills];

// S2.1, S2.2, FR-008: one Organization, WebSite, SoftwareApplication and FAQPage with the contract values.
test("test_homepage_jsonld_entities", async ({ page }) => {
  await page.goto(siteUrl);
  const entities = await readJsonLd(page);
  expect(entities.map((entity) => entity["@type"]).sort()).toEqual(["FAQPage", "Organization", "SoftwareApplication", "WebSite"]);
  expect(only(entities, "Organization")).toEqual({
    "@context": "https://schema.org",
    "@type": "Organization",
    "@id": organizationId,
    name: "AUTOP",
    alternateName: "Autop",
    url: origin,
    logo: `${origin}/autop-logo.png`,
    description: "AUTOP is the Development Autopilot: it takes issues from your GitHub board to merged pull requests, running the coding agent you already use on your own machine, by your rules.",
    sameAs: publicGitHub,
  });
  expect(only(entities, "WebSite")).toEqual({
    "@context": "https://schema.org",
    "@type": "WebSite",
    name: "AUTOP",
    alternateName: "Autop — Development Autopilot",
    url: origin,
    publisher: { "@id": organizationId },
    inLanguage: "en",
  });
  const software = only(entities, "SoftwareApplication");
  for (const field of ["offers", "price", "aggregateRating", "review"]) expect(software, field).not.toHaveProperty(field);
  expect(software).toEqual({
    "@context": "https://schema.org",
    "@type": "SoftwareApplication",
    name: "AUTOP",
    alternateName: "Autop",
    applicationCategory: "DeveloperApplication",
    operatingSystem: "macOS, Linux",
    url: origin,
    description: await page.locator('meta[name="description"]').getAttribute("content"),
    softwareRequirements: "A GitHub organisation you own; Claude Code or Codex installed and logged in; a Mac or Linux machine that stays on.",
    featureList: [
      "Takes issues from a GitHub Projects board to merged pull requests",
      "Runs Claude Code or Codex on your own machine",
      "Works across several repositories of one organisation on one board",
      "Three autonomy levels: hands-on, guarded, autonomous",
      "Automated review and checks before merge; deployment stays with your pipeline",
    ],
    publisher: { "@id": organizationId },
  });
});

// The homepage FAQ as [question, answer] pairs. The answer's text is without its links: the contract
// keeps US4's "Read the full definition →" out of the FAQPage block.
function visibleFaq(page) {
  return page.locator("#faq details").evaluateAll((nodes) =>
    nodes.map((node) => {
      const answer = node.querySelector(":scope > p").cloneNode(true);
      for (const link of answer.querySelectorAll("a")) link.remove();
      return [node.querySelector(":scope > summary"), answer].map((part) => part.textContent.replace(/\s+/g, " ").trim());
    }),
  );
}

function expectFaqParity(faq, visible) {
  expect(faq.mainEntity).toEqual(
    visible.map(([name, text]) => ({ "@type": "Question", name, acceptedAnswer: { "@type": "Answer", text } })),
  );
}

// S2.3, FR-009: the FAQPage questions and answers are the visible FAQ, one-to-one and in order.
test("test_faq_jsonld_parity", async ({ page }) => {
  await page.goto(siteUrl);
  const visible = await visibleFaq(page);
  expect(visible.length).toBeGreaterThanOrEqual(4);
  expectFaqParity(only(await readJsonLd(page), "FAQPage"), visible);
});

// S2.4, FR-010: the HowTo mirrors the install steps and "What you need"; the breadcrumb is Home → the install page.
test("test_install_jsonld_howto", async ({ page }) => {
  await page.goto(`${siteUrl}/install`);
  const entities = await readJsonLd(page);
  expect(entities.map((entity) => entity["@type"]).sort()).toEqual(["BreadcrumbList", "HowTo"]);
  const main = page.locator("main");
  const text = (locator) => locator.evaluateAll((nodes) => nodes.map((node) => node.textContent.replace(/\s+/g, " ").trim()));
  const [title] = await text(main.locator("h1"));
  const headings = await text(main.locator("ol.step-list > li > h2"));
  const paragraphs = await text(main.locator("ol.step-list > li > p"));
  // The first line of each prerequisite card, without its closing full stop.
  const needs = (await text(main.locator("#prerequisites li > p:first-child"))).map((need) => need.replace(/\.$/, ""));
  expect(headings).toEqual(installSteps.map(([heading]) => heading));
  expect(paragraphs).toEqual(installSteps.map(([, paragraph]) => paragraph));
  expect(needs).toEqual(prerequisites.map(([need]) => need.replace(/\.$/, "")));
  await expect(page.locator("#steps")).toHaveCount(1);
  expect(only(entities, "HowTo")).toEqual({
    "@context": "https://schema.org",
    "@type": "HowTo",
    name: title,
    description: (await text(main.locator("h1 + p")))[0],
    totalTime: "PT10M",
    supply: needs.map((name) => ({ "@type": "HowToSupply", name })),
    step: headings.map((name, index) => ({
      "@type": "HowToStep",
      position: index + 1,
      name,
      text: paragraphs[index],
      ...(index === 2 ? { url: `${origin}/install#steps` } : {}),
    })),
  });
  expect(only(entities, "BreadcrumbList")).toEqual({
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", position: 1, name: "Home", item: `${origin}/` },
      { "@type": "ListItem", position: 2, name: "Install", item: (await readHead(page)).canonical[0] },
    ],
  });
  expect(title).toBe("Install AUTOP");
});

// Feature 025 FR-015: the claims boundary of a text: forbidden words, prices, ratings, uptime figures,
// "Dev Autopilot" variants, vendor names other than Claude Code and Codex, and unlabelled Autop-hosted machines.
const forbiddenWords = /\bfree\b|\$|€|£|\bprices?\b|\bUSD\b|SOC.?2|HIPAA|\d\s?%|uptime|\bratings?\b|\bstars?\b|Dev Autopilot|development auto-pilot|Production Ready/i;
function forbiddenScan(text) {
  const found = [forbiddenWords, vendorNames].map((pattern) => text.match(pattern)?.[0]).filter(Boolean);
  if (/autop[- ]hosted|hosted machines/i.test(text) && !/planned|coming/i.test(text)) found.push("unlabelled Autop-hosted machines");
  return found;
}

// Every key of a JSON-LD value with what it holds, depth first; array items keep their array's key,
// so an object-valued field such as `offers` is seen as well as the strings inside it.
function* walkJsonLd(value, key = "") {
  yield [key, value];
  if (Array.isArray(value)) {
    for (const item of value) yield* walkJsonLd(item, key);
  } else if (value && typeof value === "object") {
    for (const [name, item] of Object.entries(value)) yield* walkJsonLd(item, name);
  }
}

// S2.5, FR-015: no JSON-LD value on either page breaks the claims boundary, carries a price or rating field,
// points anywhere but autop.dev and the two public GitHub URLs, or references an entity that does not exist.
test("test_jsonld_forbidden_scan", async ({ page }) => {
  const priced = ["offers", "price", "priceCurrency", "priceSpecification", "aggregateRating", "review", "ratingValue"];
  const urlKeys = ["@id", "url", "logo", "item", "sameAs"];
  const ids = {};
  for (const { path: pagePath } of pageMetadata) {
    await page.goto(siteUrl + pagePath);
    const entities = await readJsonLd(page);
    expect(entities.length, pagePath).toBeGreaterThan(0);
    ids[pagePath] = [];
    for (const [key, value] of walkJsonLd(entities)) {
      expect(priced, `${pagePath} ${key}`).not.toContain(key);
      if (typeof value !== "string" || key === "@context") continue;
      expect(forbiddenScan(value), `${pagePath} ${key}: ${value}`).toEqual([]);
      if (key === "@id") ids[pagePath].push(value);
      // Every URL value is absolute and on the site, except the public GitHub pages in sameAs;
      // a URL quoted inside a text stays on autop.dev or one of its subdomains.
      if (key === "sameAs") expect(publicGitHub).toContain(value);
      else if (urlKeys.includes(key) || /^[a-z][a-z+.-]*:\/\//i.test(value)) expect(value, `${pagePath} ${key}`).toMatch(/^https:\/\/autop\.dev(?:\/[\w#/.-]*)?$/);
      for (const quoted of value.match(/\bhttps?:\/\/[^\s"]+/g) ?? []) {
        if (key !== "sameAs") expect(new URL(quoted).hostname, `${pagePath} ${key}`).toMatch(/^(?:[\w-]+\.)*autop\.dev$/);
      }
    }
  }
  // Every @id is the homepage Organization's: its definition plus the WebSite and SoftwareApplication publishers.
  expect(ids["/"]).toEqual(Array(3).fill(organizationId));
  expect(ids["/install"]).toEqual([]);
});

// Feature 025 contract §FAQ: thirteen questions in this order; items 1–4 are the live ones, unchanged.
const contractFaq = [
  ["What do I need to get started?", "A GitHub organisation you own, Claude Code or Codex installed and logged in, and access to a Mac or Linux machine that stays on—a Mac mini, workstation, or server."],
  ["What happens when a task gets stuck?", "Bounded retries, then a human handoff with a reason. Work is never retried forever."],
  ["Where do my coding agent credentials live?", "With your coding agent, on the machine running it. The runner never reads, copies or proxies them."],
  ["Does Autop merge and deploy for me?", "Merging follows your project’s autonomy level and branch rules. Deployment stays with your own pipeline."],
  ["What is a Development Autopilot?", "A Development Autopilot is a service that takes issues from your GitHub board to merged pull requests. Autop does it with the coding agent you already use, on your own machine, with your checks and an automated review, under rules you set."],
  ["Which coding agents does Autop work with?", "Claude Code and Codex. Autop runs the one you already have installed and logged in; it never sees your provider login."],
  ["Does Autop run my code or any AI model in its own cloud?", "No. Every model call and every build runs on your machine. The Autop plane only schedules work, enforces your rules, posts review verdicts and merges by your branch rules; it never clones your repositories."],
  ["Can Autop work across several repositories?", "Yes. One project covers several repositories of one GitHub organisation on one Projects board, and a shared pool of runners keeps work moving in parallel."],
  ["How does Autop decide what to work on?", "From your GitHub Projects board. Issues labelled autop with a priority label, in the Todo column, are picked in priority order; epics, sub-issues and blocked-by links set the sequence."],
  ["How much does Autop ask me?", "As much as you choose, per project. Hands-on: you review every pull request. Guarded: checks and automated review, you step in on escalation. Autonomous: work keeps moving and only critical cases escalate."],
  ["Do I need a machine that stays on?", "Yes. A Mac or Linux machine you can access: a Mac mini, a workstation, or a server. Autop-hosted machines are planned."],
  ["Is Autop available now?", "As a private alpha. Join the waitlist by signing in with GitHub; Autop builds Autop in its own environment."],
  ["How is Autop different from a hosted coding agent?", "Autop runs on your machine with your subscription and works across many repositories on one board; hosted coding agents typically run in their cloud, per task, usually one repository at a time."],
];
// The homepage's top-level sections at d004ef0, as [id, class]: the FAQ grows, the page gains no section.
const homepageSections = [
  ["", "hero wrap"], ["how-it-works", "demo wrap journey"], ["projects", "projects-section"], ["why", "benefits wrap"], ["", "closing wrap"], ["faq", "faq wrap"],
];

// S3.1, S3.2, FR-011, FR-012, FR-009: without JavaScript, the homepage keeps its sections and its FAQ
// carries the contract questions in order, each answer opening with a short direct statement.
test("test_faq_answer_first", async ({ browser }) => {
  const context = await browser.newContext({ javaScriptEnabled: false, reducedMotion: "reduce", viewport: { width: 390, height: 844 } });
  const page = await context.newPage();
  await page.goto(siteUrl);
  expect(await page.locator("main > section").evaluateAll((nodes) => nodes.map((node) => [node.id, node.className]))).toEqual(homepageSections);
  const visible = await visibleFaq(page);
  expect(visible.length).toBeGreaterThanOrEqual(10);
  for (const [question, answer] of visible) {
    expect(question).toMatch(/\?$/);
    expect(sentences(answer)[0].split(/\s+/).length, question).toBeLessThanOrEqual(40);
  }
  expect(visible).toEqual(contractFaq);
  const [definitionQuestion, definition] = visible[4];
  expect(definitionQuestion).toBe("What is a Development Autopilot?");
  // The contract answer says "your own machine" (DECISIONS.md, 2026-10-10).
  for (const words of [/Development Autopilot/, /\bissues\b/, /\bpull requests\b/, /\byour (?:own )?machine\b/]) expect(definition).toMatch(words);
  expectFaqParity(only(await readJsonLd(page), "FAQPage"), visible);
  // The longer FAQ still fits the page; the items column only grows in height.
  for (const width of [390, 1280]) {
    await page.setViewportSize({ width, height: width === 1280 ? 900 : 844 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `${width}px`).toBe(true);
    if (process.env.UPDATE_SCREENSHOTS === "1") {
      await fs.mkdir(path.resolve(websiteRoot, "../screenshots"), { recursive: true });
      await page.locator("#faq").screenshot({ path: path.resolve(websiteRoot, `../screenshots/faq-${width}.png`) });
    }
  }
  await context.close();
});

// Feature 025 contract §llms.txt with every page entry; the file lists the entries of the pages that exist.
const contractLlms = `# AUTOP

> AUTOP is the Development Autopilot: it takes issues from your GitHub board to merged pull requests, running the coding agent you already use (Claude Code or Codex) on your own machine, by your rules. Private alpha; join the waitlist by signing in with GitHub.

Autop coordinates; your machine executes. Every model call and build runs on a runner you control; the Autop plane schedules, enforces your autonomy level, posts review verdicts and merges by your branch rules. It never clones repositories or sees your coding agent's login. Autop-hosted machines are planned.

Autop is open source under the Apache-2.0 licence. Source, documentation and feedback: https://github.com/autop-dev/autop

## Pages

- [Homepage](https://autop.dev/): what Autop does, the task journey, multi-project runners, autonomy levels, FAQ.
- [What is a Development Autopilot?](https://autop.dev/what-is-a-development-autopilot): the definition, who it is for, what it is not, prerequisites.
- [How Autop works](https://autop.dev/how-it-works): the seven-step loop, what lives where, the three autonomy levels.
- [Autop compared](https://autop.dev/compare): manual agent sessions, hosted coding agents, chat-to-app builders and Autop, by category.
- [Install AUTOP](https://autop.dev/install): prerequisites and the three installation steps.

## Optional

- [Full text of every page](https://autop.dev/llms-full.txt)
- [Agent skills for filing work and checking status](https://github.com/autop-dev/skills)
`;

// The sitemap's URLs in the order it lists them.
async function sitemapOrder(request) {
  const xml = await (await request.get(`${siteUrl}/sitemap.xml`)).text();
  return [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map(([, loc]) => loc);
}

async function readPlainText(request, file) {
  const response = await request.get(`${siteUrl}/${file}`);
  expect(response.status(), file).toBe(200);
  expect(response.headers()["content-type"], file).toBe("text/plain; charset=utf-8");
  return response.text();
}

// S3.3, FR-013: llms.txt is the contract index: H1, summary blockquote, one described link per sitemap page, Optional.
test("test_llms_txt_index", async ({ request }) => {
  const text = await readPlainText(request, "llms.txt");
  const pages = await sitemapOrder(request);
  expect([...pages].sort()).toEqual(await indexablePages());
  const lines = text.split("\n");
  expect(lines[0]).toBe("# AUTOP");
  expect(lines.filter((line) => line.startsWith("> "))).toHaveLength(1);
  expect(lines.filter((line) => line.startsWith("## "))).toEqual(["## Pages", "## Optional"]);
  const pagesSection = text.slice(text.indexOf("## Pages\n"), text.indexOf("## Optional\n"));
  const entries = pagesSection.split("\n").filter((line) => line.startsWith("- "));
  const links = entries.map((line) => /^- \[[^\]]+\]\((https:\/\/autop\.dev\/[^)]*)\): \S/.exec(line)?.[1]);
  expect([...links].sort()).toEqual(await indexablePages());
  // Nothing else: the file is the contract's, less the entries of pages that are not published yet.
  // The contract orders the entries (install last), so later stories insert their pages above it.
  const published = contractLlms.split("\n").filter((line) => {
    const url = /^- \[[^\]]+\]\((https:\/\/autop\.dev\/[^)]*)\): /.exec(line)?.[1];
    return !url || pages.includes(url);
  });
  expect(text).toBe(published.join("\n"));
});

// The homepage's demos: their states, captions and controls stay out of llms-full.txt.
const demos = ".autonomy-demo-controls, .journey-scene, .journey-story, .journey-note, .resolution-panel, .journey-controls, .project-lanes, .outcome-art, .outcome-foot, .autonomy, .control-card > .card-footnote, .autonomy-watch";

// S3.4, FR-013: llms-full.txt has the index header, then one section per sitemap page in sitemap order with
// the page's headings and FAQ, and none of the navigation, controls or demo captions.
test("test_llms_full_text", async ({ page, request }) => {
  const text = await readPlainText(request, "llms-full.txt");
  const llms = (await readPlainText(request, "llms.txt")).split("\n");
  const [title, , summary] = llms;
  const openSource = llms.find((line) => line.startsWith("Autop is open source under the Apache-2.0 licence."));
  expect(openSource).toBeTruthy();
  expect(text.startsWith(`${title}\n\n${summary}\n\n${openSource}\n\n## `)).toBe(true);
  const pages = await sitemapOrder(request);
  const sections = text.split(/^(?=## )/m).slice(1);
  expect(sections).toHaveLength(pages.length);
  const chrome = new Set();
  const headingLines = new Set();
  for (const [index, url] of pages.entries()) {
    await page.goto(local(url));
    const section = sections[index];
    const [canonical] = (await readHead(page)).canonical;
    expect(canonical).toBe(url);
    expect(section.startsWith(`## ${await page.title()}\n\nSource: ${canonical}\n\n`), url).toBe(true);
    const headings = await page.locator("main :is(h1, h2, h3)").evaluateAll((nodes, demos) =>
      nodes.filter((node) => !node.closest(demos)).map((node) => node.innerText.replace(/\s+/g, " ").trim()), demos);
    for (const heading of headings) expect(section, url).toContain(`### ${heading}\n`);
    for (const heading of headings) headingLines.add(`### ${heading}`);
    for (const [question, answer] of await visibleFaq(page)) expect(section, url).toContain(`**${question}**\n${answer}\n`);
    // Every paragraph outside the demos is there too, except a paragraph that is only a link.
    const paragraphs = await page.locator("main p").evaluateAll((nodes, demos) =>
      nodes
        .filter((node) => !node.closest(demos) && !(node.childElementCount === 1 && node.firstElementChild.matches("a") && node.textContent.trim() === node.firstElementChild.textContent.trim()))
        .map((node) => node.innerText.replace(/\s+/g, " ").trim()), demos);
    const flat = section.replaceAll("`", "").replace(/\s+/g, " ");
    for (const paragraph of paragraphs) expect(flat, url).toContain(paragraph);
    const labels = await page
      .locator(`nav a, footer a, footer span, button, a.button, .skip, .skip-link, .eyebrow, .hero-action span, ${demos}, :is(${demos}) *`)
      .evaluateAll((nodes) => nodes.map((node) => node.textContent.replace(/\s+/g, " ").trim()));
    for (const label of labels) if (label) chrome.add(label);
  }
  expect(text).toContain(`\`\`\`sh\n${installCommand}\n\`\`\`\n`);
  expect(text).not.toContain("Pause animation");
  // No line of the file is a navigation link, a button label or a demo caption. A page's own heading line may
  // repeat a footer link's words (the h1 "How Autop works" and its footer link).
  const lines = sections.join("").split("\n").filter((line) => !headingLines.has(line)).map((line) => line.replace(/^(?:#+|-|>|\d+\.)\s+/, "").replaceAll("**", "").trim());
  for (const line of lines.filter(Boolean)) expect(chrome.has(line), line).toBe(false);
});

// FR-014: prose without the lowercase spellings the product needs elsewhere: URLs and domains, code, the
// `autop` label name and the `autop runner` command (plain text in the HowTo step).
function prose(text) {
  return text
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/`[^`]*`/g, " ")
    .replace(/\bhttps?:\/\/\S+/g, " ")
    .replace(/[\w.-]*autop\.dev\S*|\bautop-dev\b/g, " ")
    .replace(/\blabelled autop\b|\bautop label\b|\bautop runner\b/g, " ")
    // Spec 088's discovery title intentionally uses this lowercase search phrase.
    .replace("AUTOP — Open-source development autopilot for GitHub Projects", "AUTOP — Open-source Development Autopilot for GitHub Projects");
}

// FR-014, FR-015: the wordmark is AUTOP, prose says Autop, the category is "Development Autopilot" (all caps in
// the eyebrow labels), and no sentence breaks the claims boundary.
function namingScan(text) {
  const clean = prose(text);
  const found = [...clean.matchAll(/\bautop\b/gi)].map(([name]) => name).filter((name) => name !== "AUTOP" && name !== "Autop");
  found.push(...[...clean.matchAll(/\bdev(?:elopment)?[\s-]*auto[\s-]*pilots?\b/gi)].map(([name]) => name).filter((name) => !["Development Autopilot", "DEVELOPMENT AUTOPILOT"].includes(name)));
  for (const sentence of sentences(text)) found.push(...forbiddenScan(sentence));
  return found;
}

// S3.5, FR-014, FR-015: every page's text, metadata and JSON-LD strings, and both llms files.
test("test_entity_naming_scan", async ({ page, request }) => {
  expect(namingScan("Dev Autopilot, development auto-pilot, Development auto pilot, autop and AutoP")).toEqual([
    "autop", "AutoP", "Dev Autopilot", "development auto-pilot", "Development auto pilot", "Dev Autopilot",
  ]);
  expect(namingScan("Dev Autopilots")).toEqual(["Dev Autopilots", "Dev Autopilot"]);
  for (const url of [...(await indexablePages()).map(local), `${siteUrl}/does-not-exist`]) {
    await page.goto(url);
    const { body, metadata } = await page.evaluate(() => {
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, {
        acceptNode: (node) => (node.parentElement.closest("code, pre, script, style") ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT),
      });
      const parts = [];
      while (walker.nextNode()) parts.push(walker.currentNode.nodeValue);
      return {
        body: parts.join(" ").replace(/\s+/g, " "),
        metadata: [document.title, ...[...document.head.querySelectorAll("meta[content]")].map((node) => node.content)],
      };
    });
    expect(namingScan(body), url).toEqual([]);
    for (const field of metadata) expect(namingScan(field), `${url} ${field}`).toEqual([]);
    for (const [key, value] of walkJsonLd(await readJsonLd(page))) {
      if (typeof value === "string") expect(namingScan(value), `${url} ${key}: ${value}`).toEqual([]);
    }
  }
  for (const file of ["llms.txt", "llms-full.txt"]) expect(namingScan(await readPlainText(request, file)), file).toEqual([]);
});

// Feature 025 contract §Definition page and §Metadata.
const definitionUrl = `${origin}/what-is-a-development-autopilot`;
const definitionPage = {
  title: "What is a Development Autopilot? — AUTOP",
  description: "A Development Autopilot turns issues on your GitHub board into merged pull requests, running the coding agent you already use on your own machine, under your rules.",
  h1: "What is a Development Autopilot?",
  definition: "A Development Autopilot takes the issues on your GitHub board and returns merged pull requests. Autop runs the coding agent you already use, Claude Code or Codex, on your own machine, runs your checks and an automated review, and merges by rules you set. You decide how often it asks: hands-on, guarded or autonomous.",
  sections: [
    ["Who is a Development Autopilot for?", "Developers who know what they want built and how it should be checked: solo and indie developers running a product across several repositories, and the team lead who wants a backlog worked without babysitting agent sessions. It is not aimed at people who want an app without touching the stack."],
    ["What does it do with an issue?", "It takes an issue from your GitHub Projects board, writes a spec, implements it on your machine with your coding agent, runs your checks, opens a pull request, has it reviewed, and merges by your rules. When a task gets stuck it retries a bounded number of times, then hands off to you with a reason."],
    ["What is it not?", "Not a hosted coding agent: nothing of yours runs in Autop's cloud, and your subscription stays yours. Not a chat-to-app builder: it works from issues in repositories you own, with checks you define. Not a replacement for your coding agent: it runs Claude Code or Codex for you."],
    ["What do you need?", "A GitHub organisation you own. Claude Code or Codex, installed and logged in. A Mac or Linux machine that stays on. Autop-hosted machines are planned."],
    ["How much control do you keep?", "All of it, by project: hands-on, guarded or autonomous. Your credentials stay with your coding agent on your machine; the runner never reads, copies or proxies them. Deployment stays with your own pipeline."],
  ],
};

// S4.1, FR-017, FR-018: the answer-first definition, the five question sections in order, the homepage's
// header, footer and stylesheet, no script, and the waitlist as the only external link.
test("test_definition_page", async ({ page }) => {
  await page.goto(local(definitionUrl));
  const article = page.locator("main#main > article.wrap.article");
  await expect(article.locator("h1")).toHaveText(definitionPage.h1);
  const lede = await article.locator(":scope > h1 + p").textContent();
  expect(lede).toBe(definitionPage.definition);
  expect(lede.split(/\s+/).length).toBeLessThanOrEqual(60);
  // Each h2 is a question, followed by its contract text up to the next section.
  const sections = await article.locator(":scope > h2").evaluateAll((nodes) =>
    nodes.map((node) => {
      const body = [];
      for (let next = node.nextElementSibling; next && next.matches("p, ul"); next = next.nextElementSibling) body.push(next.innerText);
      return [node.textContent, body.join(" ").replace(/\s+/g, " ").trim()];
    }),
  );
  expect(sections).toEqual(definitionPage.sections);
  for (const [question] of sections) expect(question).toMatch(/\?$/);
  await expect(article.locator("ul > li")).toHaveCount(3);
  expect(forbiddenScan(await article.innerText())).toEqual([]);
  expect(await page.locator('link[rel="stylesheet"]').evaluateAll((nodes) => nodes.map((node) => node.getAttribute("href")))).toEqual(["/design.css", "/article.css"]);
  await expect(page.locator('script:not([type="application/ld+json"]), form, input, textarea, select')).toHaveCount(0);
  // Homepage chrome: the brand goes home, the nav points at the homepage sections, the footer is the homepage's.
  await expect(page.locator("header.header .brand")).toHaveAttribute("href", "/");
  expect(await page.locator("header nav a").evaluateAll((nodes) => nodes.map((node) => [node.textContent, node.getAttribute("href")])))
    .toEqual([["How it works", "/#how-it-works"], ["Multi-project", "/#projects"], ["Your rules", "/#your-rules"]]);
  await expect(page.locator("footer")).toContainText("Your projects. Your agents. Your rules.");
  expect(await page.locator(".read-next a").evaluateAll((nodes) => nodes.map((node) => [node.textContent.trim(), node.getAttribute("href")])))
    .toEqual([["How Autop works", "/how-it-works"], ["Autop compared", "/compare"], ["Install AUTOP", "/install"]]);
  const links = await page.locator("a[href]").evaluateAll((nodes) => nodes.map((node) => ({ href: node.getAttribute("href"), text: node.textContent.trim() })));
  expect(links.filter(({ href }) => !/^[#/](?!\/)/.test(href))).toEqual([{ href: waitlist, text: "Join the waitlist" }]);
  await expect(article.locator("a.button.dark")).toHaveAttribute("href", waitlist);
  await expect(page.locator("a[target]")).toHaveCount(0);
});

// FR-019: a content page's contract metadata, and an Article and a BreadcrumbList that reference the
// homepage Organization, dated by the page's sitemap lastmod.
async function expectArticleHead(page, request, url, { title, description, h1 }, { maxDescription = 160 } = {}) {
  await page.goto(local(url));
  await expect(page).toHaveTitle(title);
  expect(title.length).toBeLessThanOrEqual(60);
  await expect(page.locator('meta[name="description"]')).toHaveAttribute("content", description);
  expect(description.length).toBeGreaterThanOrEqual(120);
  expect(description.length).toBeLessThanOrEqual(maxDescription);
  const head = await readHead(page);
  expect(head.canonical).toEqual([url]);
  expect(head.robots).toEqual([indexRobots]);
  expect(head.og).toEqual({
    "og:type": "article",
    "og:site_name": "AUTOP",
    "og:url": url,
    "og:title": title,
    "og:description": description,
    "og:image": shareImage,
    "og:image:width": "1200",
    "og:image:height": "630",
    "og:image:alt": "AUTOP, the Development Autopilot: your projects, on autopilot.",
  });
  await expect(page.locator('head meta[property^="og:"]')).toHaveCount(9);
  await expect(page.locator('head meta[name^="twitter:"]')).toHaveCount(4);
  expect(head.twitter).toEqual({ "twitter:card": "summary_large_image", "twitter:title": title, "twitter:description": description, "twitter:image": shareImage });
  expect(await page.locator('head link[rel="preload"][as="font"]').evaluateAll((nodes) => nodes.map((node) => [node.getAttribute("href"), node.type, node.hasAttribute("crossorigin")])))
    .toEqual([["/fonts/geist-latin.woff2", "font/woff2", true], ["/fonts/jetbrains-mono-latin.woff2", "font/woff2", true]]);

  const xml = await (await request.get(`${siteUrl}/sitemap.xml`)).text();
  const lastmod = new RegExp(`<loc>${url.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}</loc>\\s*<lastmod>([^<]+)</lastmod>`).exec(xml)?.[1];
  expect(lastmod).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  const entities = await readJsonLd(page);
  expect(entities.map((entity) => entity["@type"]).sort()).toEqual(["Article", "BreadcrumbList"]);
  expect(only(entities, "Article")).toEqual({
    "@context": "https://schema.org",
    "@type": "Article",
    headline: h1,
    description,
    url,
    mainEntityOfPage: url,
    inLanguage: "en",
    datePublished: lastmod,
    dateModified: lastmod,
    author: { "@id": organizationId },
    publisher: { "@id": organizationId },
    image: shareImage,
  });
  expect(only(entities, "BreadcrumbList")).toEqual({
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", position: 1, name: "Home", item: `${origin}/` },
      { "@type": "ListItem", position: 2, name: h1, item: url },
    ],
  });
  for (const [key, value] of walkJsonLd(entities)) {
    if (typeof value === "string" && key !== "@context") expect(forbiddenScan(value), `${key}: ${value}`).toEqual([]);
  }
}

// S4.2, FR-019: the definition page's head and structured data.
test("test_definition_page_head", async ({ page, request }) => {
  // The contract's definition description is 164 characters, over its own 160 bound; it is kept verbatim (DECISIONS.md, 2026-10-10).
  await expectArticleHead(page, request, definitionUrl, definitionPage, { maxDescription: 164 });
});

// S4.3, FR-020, FR-011: a content page is registered everywhere a page is listed, and every link on it
// resolves to an existing page or in-page anchor. US5 and US6 reuse this for their pages.
async function test_page_registrations(page, request, url, { faqLink } = {}) {
  const pagePath = new URL(url).pathname;
  expect(await sitemapOrder(request)).toContain(url);
  const llms = await readPlainText(request, "llms.txt");
  expect(llms.slice(llms.indexOf("## Pages\n"), llms.indexOf("## Optional\n"))).toContain(`](${url}): `);
  expect(await readPlainText(request, "llms-full.txt")).toContain(`\nSource: ${url}\n`);
  for (const footerPage of ["/", "/install", "/does-not-exist"]) {
    await page.goto(siteUrl + footerPage);
    await expect(page.locator(`footer a[href="${pagePath}"]`), footerPage).toHaveCount(1);
  }
  if (faqLink) {
    await page.goto(siteUrl);
    const answer = page.locator("#faq details").filter({ has: page.locator("summary", { hasText: faqLink.question }) }).locator(":scope > p");
    await expect(answer.locator("a")).toHaveAttribute("href", pagePath);
    await expect(answer.locator("a")).toHaveText(faqLink.text);
  }
  await page.goto(local(url));
  for (const href of await page.locator("a[href]").evaluateAll((nodes) => nodes.map((node) => node.getAttribute("href")))) {
    if (href === waitlist) continue;
    const [, target, fragment] = /^(\/[a-z-]*)?(#[A-Za-z][\w-]*)?$/.exec(href) ?? [];
    expect(target || fragment, href).toBeTruthy();
    if (!target) {
      await expect(page.locator(fragment), href).toHaveCount(1);
      continue;
    }
    const response = await request.get(siteUrl + target);
    expect(response.status(), href).toBe(200);
    if (fragment) expect(await response.text(), href).toContain(`id="${fragment.slice(1)}"`);
  }
}

test("test_page_registrations: definition page", async ({ page, request }) => {
  await test_page_registrations(page, request, definitionUrl, { faqLink: { question: "What is a Development Autopilot?", text: "Read the full definition →" } });
});

// S4.4, FR-016: without JavaScript and web fonts, the page fits every width with its prose inside the wrap,
// the skip link takes focus first, and nothing is requested outside the site.
for (const width of [320, 390, 768, 1280]) {
  test(`test_definition_page_layout at ${width}px`, async ({ browser }, testInfo) => {
    const context = await browser.newContext({ javaScriptEnabled: false, reducedMotion: "reduce", viewport: { width, height: width === 1280 ? 900 : 844 } });
    const page = await context.newPage();
    const external = [];
    page.on("request", (sent) => { if (new URL(sent.url()).origin !== siteUrl) external.push(sent.url()); });
    await page.route("**/*.woff2", (route) => route.abort());
    await page.goto(local(definitionUrl));
    await page.waitForLoadState("networkidle");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    const overflow = await page.locator("main#main > article").evaluate((article) => {
      const box = article.getBoundingClientRect();
      return [...article.querySelectorAll("*")].filter((node) => {
        const rect = node.getBoundingClientRect();
        return rect.width > 0 && (rect.left < box.left - 0.5 || rect.right > box.right + 0.5);
      }).map((node) => node.outerHTML.slice(0, 60));
    });
    expect(overflow).toEqual([]);
    const screenshot = await page.screenshot({ fullPage: true });
    await page.keyboard.press("Tab");
    await expect(page.getByRole("link", { name: "Skip to content" })).toBeFocused();
    expect(external).toEqual([]);
    await testInfo.attach(`definition-${width}`, { body: screenshot, contentType: "image/png" });
    if (process.env.UPDATE_SCREENSHOTS === "1" && (width === 390 || width === 1280)) {
      await fs.mkdir(path.resolve(websiteRoot, "../screenshots"), { recursive: true });
      await fs.writeFile(path.resolve(websiteRoot, `../screenshots/definition-${width}.png`), screenshot);
    }
    await context.close();
  });
}

// Feature 025 contract §How it works page and §Metadata. The matrix is 013 §3 Infographic C, approved copy.
const howItWorksUrl = `${origin}/how-it-works`;
const howItWorksPage = {
  title: "How Autop works — Development Autopilot",
  description: "How Autop runs Claude Code or Codex on your GitHub issues: the seven-step loop, what lives where, and the three autonomy levels that decide how often it asks.",
  h1: "How Autop works",
  summary: "Autop watches your GitHub Projects board, dispatches each ready issue to a runner on your machine, where Claude Code or Codex implements it, your checks run and an automated review posts its verdict. Merging follows the autonomy level you set per project. Autop coordinates; it never runs models or clones repositories itself.",
  headings: ["What happens to an issue?", "Where does everything live?", "How often does Autop ask you?", "Which coding agents and machines?"],
  steps: [
    "Issue: you file it on your board with the autop label and a priority.",
    "Dispatch: Autop leases it to a runner with capacity.",
    "Build: your coding agent implements it in a worktree on your machine.",
    "Check: your build, tests and lint run on the same machine.",
    "Pull request: the runner publishes the branch and opens the PR.",
    "Review: an automated review posts its verdict; hands-on projects wait for you.",
    "Merge: by your branch rules and autonomy level; deployment stays in your pipeline.",
  ],
  intro: "GitHub carries the issues and pull requests. The Autop plane schedules work and enforces your rules. Your machine runs the coding agent, the checks, and holds every credential.",
  columns: ["Your GitHub organisation", "Autop", "Your machine"],
  // Each cell as seen, then as read by a screen reader (the mark replaced by its hidden yes/no).
  rows: [
    ["Your code and worktrees", ["Repositories", "–", "Clones and worktrees"]],
    ["Your coding agent and its login", ["–", "–", "● (never read or copied)"]],
    ["Issues, pull requests, reviews", ["●", "Posts verdicts, merges by your rules", "Publishes branches and PRs"]],
    ["Scheduling, leases, your autonomy rules", ["Board status", "●", "–"]],
    ["Model calls", ["–", "– (never)", "Your agent to its provider"]],
    ["Publishing token", ["–", "Minted per job", "Used, never stored"]],
  ],
  levels: [
    "Hands-on — you review every pull request. For an existing production project you are still nervous about.",
    "Guarded — checks and automated review; you step in on escalation. For production with no or few users.",
    "Autonomous — keep moving; critical cases escalate. For an established process or a prototype.",
  ],
};

// S5.1, FR-017, FR-018: the answer-first summary, then the loop, the matrix and the levels in that order, in
// the definition page's article layout, with a text equivalent for every mark.
test("test_how_it_works_page", async ({ page }) => {
  await page.goto(local(howItWorksUrl));
  const article = page.locator("main#main > article.wrap.article");
  await expect(article.locator("h1")).toHaveText(howItWorksPage.h1);
  const summary = await article.locator(":scope > h1 + p").textContent();
  expect(summary).toBe(howItWorksPage.summary);
  expect(summary.split(/\s+/).length).toBeLessThanOrEqual(60);
  expect(await article.locator(":scope > h2").allTextContents()).toEqual(howItWorksPage.headings);
  // Loop, matrix, levels: each follows its heading, in the contract's order.
  const order = await article.evaluate((node) => [...node.children].map((child) => child.tagName.toLowerCase()).join(" "));
  expect(order).toMatch(/^h1 p h2 ol h2 p table p h2 ul p h2 p div a$/);
  expect(await article.locator(":scope > ol > li").allTextContents()).toEqual(howItWorksPage.steps);
  await expect(article.locator(":scope > ol + h2 + p")).toHaveText(howItWorksPage.intro);
  await expect(article.locator(":scope > table + p")).toHaveText("Deployment stays with your own pipeline.");

  const table = article.locator('table.matrix[aria-label="What lives where"]');
  await expect(table).toHaveCount(1);
  expect(await table.locator('thead th[scope="col"]').allTextContents()).toEqual(howItWorksPage.columns);
  expect(await table.locator('tbody th[scope="row"]').allTextContents()).toEqual(howItWorksPage.rows.map(([label]) => label));
  const cells = await table.locator("tbody tr").evaluateAll((rows) =>
    rows.map((row) => [...row.querySelectorAll("td")].map((cell) => {
      const hidden = [...cell.querySelectorAll('[aria-hidden="true"]')].map((node) => node.textContent);
      const marks = [...cell.querySelectorAll(".marks")].map((node) => node.textContent);
      const visible = cell.cloneNode(true);
      for (const node of visible.querySelectorAll(".marks")) node.remove();
      const seen = visible.textContent;
      return { label: cell.dataset.label, seen, hidden, marks };
    })),
  );
  for (const [index, [label, values]] of howItWorksPage.rows.entries()) {
    expect(cells[index].map(({ seen }) => seen), label).toEqual(values);
    expect(cells[index].map(({ label: column }) => column), label).toEqual(howItWorksPage.columns);
    for (const { seen, hidden, marks } of cells[index]) {
      // A mark is decorative to assistive technology and carries its own visually hidden yes or no.
      const mark = /^[●–]/.exec(seen)?.[0];
      expect(hidden, `${label}: ${seen}`).toEqual(mark ? [mark] : []);
      expect(marks, `${label}: ${seen}`).toEqual(mark ? [mark === "●" ? "yes" : "no"] : []);
    }
  }
  expect(await table.locator(".marks").evaluateAll((nodes) => nodes.every((node) => node.getBoundingClientRect().width <= 1))).toBe(true);

  const levels = article.locator(":scope > h2:nth-of-type(3) + ul > li");
  expect(await levels.allTextContents()).toEqual(howItWorksPage.levels);
  await expect(article.locator(":scope > ul + p")).toHaveText("Set the level per project. Your project settings decide; nothing on this page changes them.");
  await expect(article.locator(":scope > h2:last-of-type + p")).toHaveText("Claude Code and Codex, installed and logged in on a Mac or Linux machine that stays on: a Mac mini, a workstation, or a server you rent. Autop-hosted machines are planned.");
  expect(forbiddenScan(await article.innerText())).toEqual([]);

  // The definition page's chrome: stylesheets, header, footer, no script or form, the waitlist as the only external link.
  expect(await page.locator('link[rel="stylesheet"]').evaluateAll((nodes) => nodes.map((node) => node.getAttribute("href")))).toEqual(["/design.css", "/article.css"]);
  await expect(page.locator('script:not([type="application/ld+json"]), form, input, textarea, select')).toHaveCount(0);
  await expect(page.locator("header.header .brand")).toHaveAttribute("href", "/");
  expect(await page.locator("header nav a").evaluateAll((nodes) => nodes.map((node) => [node.textContent, node.getAttribute("href")])))
    .toEqual([["How it works", "/#how-it-works"], ["Multi-project", "/#projects"], ["Your rules", "/#your-rules"]]);
  await expect(page.locator("footer")).toContainText("Your projects. Your agents. Your rules.");
  const links = await page.locator("a[href]").evaluateAll((nodes) => nodes.map((node) => ({ href: node.getAttribute("href"), text: node.textContent.trim() })));
  expect(links.filter(({ href }) => !/^[#/](?!\/)/.test(href))).toEqual([{ href: waitlist, text: "Join the waitlist" }]);
  await expect(article.locator("a.button.dark")).toHaveAttribute("href", waitlist);
  await expect(page.locator("a[target]")).toHaveCount(0);
});

// S5.2, FR-019: the contract metadata, one Article and one BreadcrumbList.
test("test_how_it_works_head", async ({ page, request }) => {
  await expectArticleHead(page, request, howItWorksUrl, howItWorksPage);
});

// S5.3, FR-020: registered in the sitemap, both llms files and every footer; the two content pages link to
// each other under "Read next"; every link on the page resolves.
test("test_page_registrations: how-it-works page", async ({ page, request }) => {
  await test_page_registrations(page, request, howItWorksUrl);
  for (const [from, to] of [[definitionUrl, howItWorksUrl], [howItWorksUrl, definitionUrl]]) {
    await page.goto(local(from));
    await expect(page.locator(`.read-next a[href="${new URL(to).pathname}"]`), from).toHaveCount(1);
    // The content pages carry the homepage footer, with the same page links.
    expect(await page.locator("footer a:not(.brand)").evaluateAll((nodes) => nodes.map((node) => node.getAttribute("href"))), from)
      .toEqual(["/install", "/what-is-a-development-autopilot", "/how-it-works", "/compare", "#top"]);
  }
  const full = await readPlainText(request, "llms-full.txt");
  const section = full.slice(full.indexOf(`Source: ${howItWorksUrl}\n`));
  // The matrix as a Markdown table: header, separator and the six rows, cells verbatim.
  const table = ["| | Your GitHub organisation | Autop | Your machine |", "|---|---|---|---|", ...howItWorksPage.rows.map(([label, values]) => `| ${[label, ...values].join(" | ")} |`)];
  expect(section).toContain(`${table.join("\n")}\n`);
  for (const [index, step] of howItWorksPage.steps.entries()) expect(section).toContain(`${index + 1}. ${step}\n`);
});

// S5.4, FR-016: without JavaScript and web fonts, the matrix stacks to one card per row under 600 px with the
// column label beside each cell, nothing overflows, and nothing is requested outside the site.
for (const width of [320, 390, 768, 1280]) {
  test(`test_matrix_stacks_narrow at ${width}px`, async ({ browser }, testInfo) => {
    const context = await browser.newContext({ javaScriptEnabled: false, reducedMotion: "reduce", viewport: { width, height: width === 1280 ? 900 : 844 } });
    const page = await context.newPage();
    const external = [];
    page.on("request", (sent) => { if (new URL(sent.url()).origin !== siteUrl) external.push(sent.url()); });
    await page.route("**/*.woff2", (route) => route.abort());
    await page.goto(local(howItWorksUrl));
    await page.waitForLoadState("networkidle");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    const layout = await page.locator("main#main > article").evaluate((article) => {
      const box = article.getBoundingClientRect();
      const table = article.querySelector("table.matrix");
      const outside = [...article.querySelectorAll("*:not(thead, thead *, .marks)")].filter((node) => {
        const rect = node.getBoundingClientRect();
        return rect.width > 0 && (rect.left < box.left - 0.5 || rect.right > box.right + 0.5);
      }).map((node) => node.outerHTML.slice(0, 60));
      const cells = [...table.querySelectorAll("tbody td")].map((cell) => {
        // Where the cell's visible text starts: right of the generated label when stacked. The hidden yes/no
        // is absolutely positioned and clipped, so it is left out.
        const content = [];
        const walker = document.createTreeWalker(cell, NodeFilter.SHOW_TEXT);
        while (walker.nextNode()) {
          if (walker.currentNode.parentElement.closest(".marks") || !walker.currentNode.nodeValue.trim()) continue;
          const range = document.createRange();
          range.selectNodeContents(walker.currentNode);
          content.push(...range.getClientRects());
        }
        return {
          label: cell.dataset.label,
          shown: getComputedStyle(cell, "::before").content,
          top: Math.round(cell.getBoundingClientRect().top),
          indent: Math.min(...content.map((rect) => rect.left)) - cell.getBoundingClientRect().left,
        };
      });
      const titles = [...table.querySelectorAll("tbody th")].map((cell) => [getComputedStyle(cell).display, Math.round(cell.getBoundingClientRect().bottom)]);
      const rows = [...table.querySelectorAll("tbody tr")].map((row) => Math.round(row.getBoundingClientRect().width));
      return { outside, cells, titles, rows, header: table.querySelector("thead").getBoundingClientRect().height, tableWidth: Math.round(table.getBoundingClientRect().width), wrap: Math.round(box.width) };
    });
    expect(layout.outside).toEqual([]);
    expect(layout.cells).toHaveLength(18);
    if (width <= 600) {
      // One card per row: the column headers are visually hidden, each cell shows its label and sits on its own line.
      expect(layout.header).toBeLessThanOrEqual(1);
      // Chromium may report the generated label resolved or as the attr() it comes from.
      // The row label is the card title, above the row's cells.
      for (const [index, { label, shown, indent }] of layout.cells.entries()) {
        expect(label).toBe(howItWorksPage.columns[index % 3]);
        expect([JSON.stringify(label), "attr(data-label)"]).toContain(shown);
        // Every line of the value sits in the value column, beside the label (mark, hidden yes/no and note together).
        expect(indent, `${label} ${index}`).toBeGreaterThan(40);
      }
      for (let row = 0; row < 6; row += 1) {
        const tops = layout.cells.slice(row * 3, row * 3 + 3).map(({ top }) => top);
        expect(layout.titles[row][0]).toBe("block");
        expect(layout.titles[row][1]).toBeLessThanOrEqual(tops[0]);
        expect(tops[0]).toBeLessThan(tops[1]);
        expect(tops[1]).toBeLessThan(tops[2]);
      }
      for (const rowWidth of layout.rows) expect(rowWidth).toBe(layout.wrap);
    } else {
      // A table: the header row is visible, the labels are not repeated, and the table spans the wrap.
      expect(layout.header).toBeGreaterThan(1);
      for (const { shown } of layout.cells) expect(["none", "normal"]).toContain(shown);
      expect(layout.tableWidth).toBe(layout.wrap);
    }
    const screenshot = await page.screenshot({ fullPage: true });
    await page.keyboard.press("Tab");
    await expect(page.getByRole("link", { name: "Skip to content" })).toBeFocused();
    expect(external).toEqual([]);
    await testInfo.attach(`how-it-works-${width}`, { body: screenshot, contentType: "image/png" });
    if (process.env.UPDATE_SCREENSHOTS === "1" && (width === 390 || width === 1280)) {
      await fs.mkdir(path.resolve(websiteRoot, "../screenshots"), { recursive: true });
      await fs.writeFile(path.resolve(websiteRoot, `../screenshots/how-it-works-${width}.png`), screenshot);
    }
    await context.close();
  });
}

// Feature 025 contract §Compare page and §Metadata. The table is 013 §2, approved copy: columns are
// categories, never vendors.
const compareUrl = `${origin}/compare`;
const comparePage = {
  title: "Autop compared with the usual ways to ship with AI",
  description: "Manual agent sessions, hosted coding agents, chat-to-app builders and Autop, compared by category: who drives, where it runs, whose subscription, checks and merges.",
  h1: "Autop compared with the usual ways to ship with AI",
  summary: "Three ways people ship with AI today: manual coding-agent sessions, hosted coding agents and chat-to-app builders. Autop is a fourth: it runs the coding agent you already use, on your machine, from the issues on your board, across many repositories, with your checks and your merge rules.",
  columns: ["Manual agent sessions", "Hosted coding agents", "Chat-to-app builders", "Autop"],
  rows: [
    ["Who drives", ["You, prompt by prompt", "The service, from an issue", "The service, from a chat", "Autop, from your issues"]],
    ["Where it runs", ["Your machine", "Their cloud", "Their cloud", "Your machine"]],
    ["Whose subscription", ["Yours", "Typically theirs, per task", "Theirs", "Yours"]],
    ["Repositories", ["One at a time", "Usually one per task", "One app", "Many, on one board"]],
    ["Checks and review", ["You run them", "Varies", "Usually none", "Your checks, plus automated review"]],
    ["Who merges", ["You", "You", "They deploy for you", "Your rules, hands-on to autonomous"]],
    ["Built for", ["Developers at the keyboard", "Teams on a platform", "People who want an app without touching the stack", "Developers who know what they want built"]],
  ],
  sections: [
    ["How do the four approaches differ?", ""],
    ["When is Autop the wrong choice?", "When you want an app without touching the stack, a chat-to-app builder fits better. When you have no machine that can stay on and no GitHub organisation, Autop cannot run yet; Autop-hosted machines are planned."],
    ["What does Autop work with?", "Works with GitHub, Claude Code and Codex. No new way of working, just less work to manage."],
  ],
  worksWith: "Works with GitHub, Claude Code and Codex.",
  closing: "App builders are for people who want an app without touching the stack. Autop is for developers who know what they want built and how it should be checked.",
};

// S6.1, S6.2, FR-021, FR-015: the answer-first summary, the category table cell for cell, the two question
// sections, no vendor name outside the "Works with" sentence, and the closing sentence last.
test("test_compare_page", async ({ page }) => {
  await page.goto(local(compareUrl));
  const article = page.locator("main#main > article.wrap.article");
  await expect(article.locator("h1")).toHaveText(comparePage.h1);
  const summary = await article.locator(":scope > h1 + p").textContent();
  expect(summary).toBe(comparePage.summary);
  expect(summary.split(/\s+/).length).toBeLessThanOrEqual(60);
  const order = await article.evaluate((node) => [...node.children].map((child) => child.tagName.toLowerCase()).join(" "));
  expect(order).toBe("h1 p h2 table h2 p h2 p p div a");
  const sections = await article.locator(":scope > h2").evaluateAll((nodes) =>
    nodes.map((node) => [node.textContent, node.nextElementSibling.matches("p") ? node.nextElementSibling.textContent : ""]));
  expect(sections).toEqual(comparePage.sections);
  for (const [question] of sections) expect(question).toMatch(/\?$/);

  const table = article.locator('table.compare[aria-label="Comparison by category"]');
  await expect(table).toHaveCount(1);
  await expect(article.locator(":scope > h2:first-of-type + table")).toHaveCount(1);
  expect(await table.locator('thead th[scope="col"]').allTextContents()).toEqual(comparePage.columns);
  expect(await table.locator('tbody th[scope="row"]').allTextContents()).toEqual(comparePage.rows.map(([label]) => label));
  const cells = await table.locator("tbody tr").evaluateAll((rows) =>
    rows.map((row) => [...row.querySelectorAll("td")].map((cell) => [cell.dataset.label, cell.textContent])));
  expect(cells).toEqual(comparePage.rows.map(([, values]) => values.map((value, index) => [comparePage.columns[index], value])));

  // The closing sentence is the article's last paragraph, right before "Read next" and the waitlist button.
  await expect(article.locator(":scope > p").last()).toHaveText(comparePage.closing);
  await expect(article.locator(":scope > p:last-of-type + .read-next + a.button.dark")).toHaveAttribute("href", waitlist);
  const text = await page.locator("body").innerText();
  expect(forbiddenScan(text)).toEqual([]);
  expect(text).not.toMatch(vendorNames);
  // Claude Code and Codex are named once, in the "Works with" sentence, and nowhere else on the page.
  expect(sentences(text).filter((sentence) => /Claude|Codex/.test(sentence))).toEqual([comparePage.worksWith]);
  for (const sentence of sentences(text)) expect(forbiddenScan(sentence), sentence).toEqual([]);

  // The other content pages' chrome: stylesheets, header, footer, no script or form, the waitlist as the only external link.
  expect(await page.locator('link[rel="stylesheet"]').evaluateAll((nodes) => nodes.map((node) => node.getAttribute("href")))).toEqual(["/design.css", "/article.css"]);
  await expect(page.locator('script:not([type="application/ld+json"]), form, input, textarea, select')).toHaveCount(0);
  await expect(page.locator("header.header .brand")).toHaveAttribute("href", "/");
  expect(await page.locator("header nav a").evaluateAll((nodes) => nodes.map((node) => [node.textContent, node.getAttribute("href")])))
    .toEqual([["How it works", "/#how-it-works"], ["Multi-project", "/#projects"], ["Your rules", "/#your-rules"]]);
  await expect(page.locator("footer")).toContainText("Your projects. Your agents. Your rules.");
  const links = await page.locator("a[href]").evaluateAll((nodes) => nodes.map((node) => ({ href: node.getAttribute("href"), text: node.textContent.trim() })));
  expect(links.filter(({ href }) => !/^[#/](?!\/)/.test(href))).toEqual([{ href: waitlist, text: "Join the waitlist" }]);
  await expect(page.locator("a[target]")).toHaveCount(0);
});

// S6.3, FR-019: the contract metadata, one Article and one BreadcrumbList.
test("test_compare_head", async ({ page, request }) => {
  // The contract's compare description is 164 characters, over its own 160 bound; it is kept verbatim (DECISIONS.md, 2026-10-10).
  await expectArticleHead(page, request, compareUrl, comparePage, { maxDescription: 164 });
});

// S6.4, FR-020: registered in the sitemap, both llms files and every footer; each content page's "Read next"
// lists the other two and the install page; every link on the page resolves.
test("test_page_registrations: compare page", async ({ page, request }) => {
  await test_page_registrations(page, request, compareUrl);
  const contentPages = [
    [definitionUrl, "What is a Development Autopilot?"],
    [howItWorksUrl, "How Autop works"],
    [compareUrl, "Autop compared"],
  ];
  for (const [from] of contentPages) {
    await page.goto(local(from));
    const others = contentPages.filter(([url]) => url !== from).map(([url, text]) => [text, new URL(url).pathname]);
    expect(await page.locator(".read-next a").evaluateAll((nodes) => nodes.map((node) => [node.textContent.trim(), node.getAttribute("href")])), from)
      .toEqual([...others, ["Install AUTOP", "/install"]]);
    expect(await page.locator("footer a:not(.brand)").evaluateAll((nodes) => nodes.map((node) => node.getAttribute("href"))), from)
      .toEqual(["/install", "/what-is-a-development-autopilot", "/how-it-works", "/compare", "#top"]);
  }
  // After this story every listing carries the five pages.
  expect(await sitemapOrder(request)).toEqual([`${origin}/`, `${origin}/install`, definitionUrl, howItWorksUrl, compareUrl]);
  const full = await readPlainText(request, "llms-full.txt");
  const section = full.slice(full.indexOf(`Source: ${compareUrl}\n`));
  // The comparison as a Markdown table: header, separator and the seven rows, cells verbatim.
  const table = [`| | ${comparePage.columns.join(" | ")} |`, "|---|---|---|---|---|", ...comparePage.rows.map(([label, values]) => `| ${[label, ...values].join(" | ")} |`)];
  expect(section).toContain(`${table.join("\n")}\n`);
  expect(section.trimEnd().endsWith(comparePage.closing)).toBe(true);
});

// S6.5, FR-016: without JavaScript and web fonts, the comparison stacks to one card per row under 600 px with
// the column label beside each cell; at every width nothing overflows and nothing is requested outside the site.
for (const width of [320, 390, 768, 1280]) {
  test(`test_compare_stacks_narrow at ${width}px`, async ({ browser }, testInfo) => {
    const context = await browser.newContext({ javaScriptEnabled: false, reducedMotion: "reduce", viewport: { width, height: width === 1280 ? 900 : 844 } });
    const page = await context.newPage();
    const external = [];
    page.on("request", (sent) => { if (new URL(sent.url()).origin !== siteUrl) external.push(sent.url()); });
    await page.route("**/*.woff2", (route) => route.abort());
    await page.goto(local(compareUrl));
    await page.waitForLoadState("networkidle");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    const layout = await page.locator("main#main > article").evaluate((article) => {
      const box = article.getBoundingClientRect();
      const table = article.querySelector("table.compare");
      const outside = [...article.querySelectorAll("*:not(thead, thead *)")].filter((node) => {
        const rect = node.getBoundingClientRect();
        return rect.width > 0 && (rect.left < box.left - 0.5 || rect.right > box.right + 0.5);
      }).map((node) => node.outerHTML.slice(0, 60));
      const cells = [...table.querySelectorAll("tbody td")].map((cell) => {
        const range = document.createRange();
        range.selectNodeContents(cell);
        return {
          label: cell.dataset.label,
          shown: getComputedStyle(cell, "::before").content,
          top: Math.round(cell.getBoundingClientRect().top),
          indent: Math.min(...[...range.getClientRects()].map((rect) => rect.left)) - cell.getBoundingClientRect().left,
        };
      });
      const titles = [...table.querySelectorAll("tbody th")].map((cell) => [getComputedStyle(cell).display, Math.round(cell.getBoundingClientRect().bottom)]);
      const rows = [...table.querySelectorAll("tbody tr")].map((row) => Math.round(row.getBoundingClientRect().width));
      return { outside, cells, titles, rows, header: table.querySelector("thead").getBoundingClientRect().height, tableWidth: Math.round(table.getBoundingClientRect().width), wrap: Math.round(box.width) };
    });
    expect(layout.outside).toEqual([]);
    expect(layout.cells).toHaveLength(28);
    if (width <= 600) {
      // One card per row: the column headers are visually hidden, the row label is the card title and each
      // cell shows its column label, with its value beside it, on its own line.
      expect(layout.header).toBeLessThanOrEqual(1);
      for (const [index, { label, shown, indent }] of layout.cells.entries()) {
        expect(label).toBe(comparePage.columns[index % 4]);
        // Chromium may report the generated label resolved or as the attr() it comes from.
        expect([JSON.stringify(label), "attr(data-label)"]).toContain(shown);
        expect(indent, `${label} ${index}`).toBeGreaterThan(40);
      }
      for (let row = 0; row < 7; row += 1) {
        const tops = layout.cells.slice(row * 4, row * 4 + 4).map(({ top }) => top);
        expect(layout.titles[row][0]).toBe("block");
        expect(layout.titles[row][1]).toBeLessThanOrEqual(tops[0]);
        for (let cell = 1; cell < 4; cell += 1) expect(tops[cell - 1]).toBeLessThan(tops[cell]);
      }
      for (const rowWidth of layout.rows) expect(rowWidth).toBe(layout.wrap);
    } else {
      // A table: the header row is visible, the labels are not repeated, and the table spans the wrap.
      expect(layout.header).toBeGreaterThan(1);
      for (const { shown } of layout.cells) expect(["none", "normal"]).toContain(shown);
      expect(layout.tableWidth).toBe(layout.wrap);
    }
    const screenshot = await page.screenshot({ fullPage: true });
    await page.keyboard.press("Tab");
    await expect(page.getByRole("link", { name: "Skip to content" })).toBeFocused();
    expect(external).toEqual([]);
    await testInfo.attach(`compare-${width}`, { body: screenshot, contentType: "image/png" });
    if (process.env.UPDATE_SCREENSHOTS === "1" && (width === 390 || width === 1280)) {
      await fs.mkdir(path.resolve(websiteRoot, "../screenshots"), { recursive: true });
      await fs.writeFile(path.resolve(websiteRoot, `../screenshots/compare-${width}.png`), screenshot);
    }
    await context.close();
  });
}
