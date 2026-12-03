// Renders committed brand images from their HTML fixtures.
// Run by hand after changing a fixture: `node tests/make-images.mjs`, then commit the PNGs.
import { promises as fs } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { chromium } from "@playwright/test";

const testsDir = path.dirname(fileURLToPath(import.meta.url));
const cards = [
  { fixture: "og-card.html", output: "og-image.png", width: 1200, height: 630 },
  { fixture: "logo-card.html", output: "autop-logo.png", width: 512, height: 512 },
  { fixture: "social-card.html", output: "github-social-preview.png", dir: "brand", width: 1280, height: 640 },
  { fixture: "social-card.html", output: "github-social-preview-thumb.png", dir: "brand", width: 1280, height: 640, scale: 0.25 },
];

const browser = await chromium.launch();
try {
  for (const { fixture, output, dir = "public", width, height, scale = 1 } of cards) {
    const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: scale });
    await page.goto(pathToFileURL(path.join(testsDir, fixture)).href);
    await page.evaluate(() => document.fonts.ready);
    const fonts = await page.evaluate(() => [...document.fonts].map((font) => `${font.family}: ${font.status}`));
    if (fonts.some((font) => !font.endsWith(": loaded"))) throw new Error(`${fixture}: web fonts did not load (${fonts.join(", ")})`);
    const outputDir = path.resolve(testsDir, "..", dir);
    await fs.mkdir(outputDir, { recursive: true });
    await page.screenshot({ path: path.join(outputDir, output), omitBackground: false });
    await page.close();
    console.log(`wrote ${dir}/${output} (${width * scale}×${height * scale})`);
  }
} finally {
  await browser.close();
}
