import { mkdir } from 'node:fs/promises';
import assert from 'node:assert/strict';

// Exercise the deployed public tree with the production CSP applied by the test server.
export async function verifyDesign(browser, previewUrl, screenshotDir) {
  await mkdir(screenshotDir, { recursive: true });
  for (const width of [320, 390, 768, 1280]) {
    const page = await browser.newPage({ viewport: { width, height: width === 1280 ? 900 : 844 }, reducedMotion: 'reduce' });
    const errors = [], external = [];
    page.on('pageerror', e => errors.push(e.message));
    page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
    page.on('response', r => { if (r.status() >= 400) errors.push(`${r.status()} ${r.url()}`); });
    page.on('request', r => { if (new URL(r.url()).hostname !== '127.0.0.1') external.push(r.url()); });
    await page.goto(previewUrl);
    await page.evaluate(() => document.fonts.ready);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, `overflow at ${width}`);
    assert.deepEqual(errors, []);
    assert.deepEqual(external, []);
    assert.equal(await page.locator('h1').innerText(), 'Your projects,\non autopilot.');
    await page.keyboard.press('Tab');
    assert.equal(await page.locator('.skip').evaluate(el => el === document.activeElement), true);
    assert.equal(await page.locator('body').evaluate(el => el.classList.contains('paused')), true);
    assert.equal(await page.locator('.task-packet').first().evaluate(el => getComputedStyle(el).animationName), 'none');
    assert.equal(await page.locator('.runner-assignment').count(), 3);
    assert.equal(await page.locator('.completed-task').count(), 3);
    assert.equal(await page.locator('.value-bars').count(), 0);
    assert.equal(await page.locator('[data-project-lane="onboarding"] .packet-status').innerText(), 'Needs your review');
    await page.locator('h1').click();
    await page.screenshot({path: `${screenshotDir}/full-${width}.png`, fullPage: true});
    if (width === 390 || width === 1280) await page.screenshot({path: `${screenshotDir}/viewport-${width}.png`});
    if (width === 390 || width === 1280) {
      await page.locator('.project-lanes').screenshot({path:`${screenshotDir}/parallel-${width}.png`});
      await page.locator('.cost-card').screenshot({path:`${screenshotDir}/outcomes-${width}.png`});
    }
    // Reduced motion starts paused on step 01; manual steps still move the card without starting playback.
    assert.equal(await page.locator('.journey').getAttribute('data-phase'), '0');
    await page.locator('[data-step="1"]').click();
    assert.equal(await page.locator('.journey').getAttribute('data-phase'), '1');
    assert.equal(await page.locator('body').evaluate(el => el.classList.contains('paused')), true);
    await page.locator('[data-step="0"]').click();
    console.log(`PASS ${width}px: no overflow, no external requests or JS errors, keyboard entry, reduced motion; screenshots captured`);
    await page.close();
  }
  const page = await browser.newPage();
  await page.goto(previewUrl);
  // An untouched demo holds on step 01 until the scene is seen.
  await page.waitForTimeout(3000);
  assert.equal(await page.locator('.journey').getAttribute('data-phase'), '0');
  await page.locator('.journey-scene').scrollIntoViewIfNeeded();
  await page.waitForFunction(() => document.querySelector('.journey').dataset.phase === '1', null, {timeout: 3500});
  await page.locator('.journey').getByRole('button', {name: 'Pause animation'}).click();
  assert.equal(await page.locator('body').evaluate(el => el.classList.contains('paused')), true);
  const before = await page.locator('.demo').getAttribute('data-phase');
  await page.waitForTimeout(3200);
  assert.equal(await page.locator('.demo').getAttribute('data-phase'), before);
  await page.locator('.journey').getByRole('button', {name: 'Play animation'}).click();
  await page.waitForTimeout(3200);
  assert.notEqual(await page.locator('.demo').getAttribute('data-phase'), before);
  await page.getByText('What do I need to get started?').click();
  assert.equal(await page.locator('details').first().getAttribute('open'), '');
  console.log('PASS animation pause/resume, timed workflow stages, FAQ disclosure');
  await page.locator('.autonomy-picker [data-mode="guarded"]').click();
  await page.locator('.journey-scene').scrollIntoViewIfNeeded();
  assert.equal(await page.locator('.journey-task').evaluate(el => getComputedStyle(el).animationName), 'needs-help');
  await page.waitForTimeout(4000);
  assert.equal(await page.locator('.journey').getAttribute('data-phase'), '4');
  assert.equal(await page.locator('[data-step="5"]').isDisabled(), true);
  await page.locator('.resolution-button').click();
  assert.equal(await page.locator('.journey').getAttribute('data-phase'), '3');
  await page.waitForFunction(() => document.querySelector('.journey').dataset.phase === '5');
  assert.equal(await page.locator('.resolution-panel').isHidden(), true);
  console.log('PASS guarded pulse, persistent escalation hold, explicit resolution and automatic checks/review/merge');
  await page.locator('.autonomy-picker [data-mode="autonomous"]').click();
  for (const width of [320, 390, 768, 1280]) {
    await page.setViewportSize({width, height:900});
    for (let step = 0; step < 6; step++) {
      await page.locator(`[data-step="${step}"]`).click();
      assert.equal(await page.locator('.journey').getAttribute('data-phase'), String(step));
      assert.equal(await page.locator('.journey-task').count(), 1);
      assert.equal(await page.locator('.journey-task strong').innerText(), 'Ship search');
      const inside = await page.locator('.journey-task').evaluate(el => {
        const r = el.getBoundingClientRect();
        const scene = document.querySelector('.journey-scene').getBoundingClientRect();
        return r.left >= scene.left - 1 && r.right <= scene.right + 1 && r.top >= scene.top - 1 && r.bottom <= scene.bottom + 1;
      });
      assert.equal(inside, true, `task outside scene: width ${width}, step ${step}`);
      assert.equal(await page.locator('.board-queue li').count(), 2);
      const queue = await page.locator('.board-queue').evaluate(el => {
        const q = el.getBoundingClientRect(), d = document.querySelector('[data-dock="board"]').getBoundingClientRect();
        return {beside: q.right <= d.left + 0.5 && q.top < d.bottom && d.top < q.bottom, below: q.top >= d.bottom - 0.5};
      });
      assert.equal(width === 390 || width === 1280 ? queue.beside : queue.below, true, `queue placement at ${width}px, step ${step}`);
      const emblem = await page.locator('.hub-emblem').evaluate(el => {
        const bounds = selector => el.querySelector(selector).getBoundingClientRect();
        const core=bounds('.autop-core'), ring=bounds('.hub-halo'), icon=bounds('.tower-symbol');
        return {
          coreRatio:core.width/core.height, ringRatio:ring.width/ring.height, iconRatio:icon.width/icon.height,
          deltaX:Math.abs((core.left+core.width/2)-(ring.left+ring.width/2)),
          deltaY:Math.abs((core.top+core.height/2)-(ring.top+ring.height/2)),
        };
      });
      assert.ok(Math.abs(emblem.coreRatio-1)<0.01 && Math.abs(emblem.ringRatio-1)<0.01 && Math.abs(emblem.iconRatio-1)<0.01, `squashed emblem at ${width}px, step ${step}`);
      assert.ok(emblem.deltaX<1 && emblem.deltaY<1, `misaligned icon/ring at ${width}px, step ${step}`);
      if ((width === 390 || width === 1280) && (step === 2 || step === 5)) {
        await page.locator('.journey').screenshot({path: `${screenshotDir}/journey-${width}-${step}.png`});
      }
    }
    assert.equal(await page.locator('[data-board-tab="done"]').getAttribute('class'), 'selected');
    assert.match(await page.locator('[data-task-state]').innerText(), /merged/);
    console.log(`PASS ${width}px: all six steps, single task identity, card bounds, final GitHub Done state`);
  }
  await page.locator('.project-lanes').scrollIntoViewIfNeeded();
  const projectPause = page.locator('.project-lanes .diagram-motion-toggle');
  if (await projectPause.getAttribute('aria-pressed') === 'true') await projectPause.click();
  const laneStates = () => page.locator('[data-project-lane]').evaluateAll(els => els.map(el => el.dataset.stage));
  const beforeProgress = await laneStates();
  await page.waitForTimeout(3500);
  const afterProgress = await laneStates();
  assert.notEqual(afterProgress[0], beforeProgress[0]);
  assert.equal(afterProgress[1], '2');
  assert.notEqual(afterProgress[2], beforeProgress[2]);
  await projectPause.click();
  await page.waitForTimeout(3500);
  assert.deepEqual(await laneStates(), afterProgress);
  assert.equal(await page.locator('.cost-card .diagram-motion-toggle').getAttribute('aria-pressed'), 'true');
  assert.equal(await page.locator('.completed-check').first().evaluate(el => getComputedStyle(el).animationPlayState), 'paused');
  console.log('PASS independent project progress, persistent human-review hold and shared pause controls');
  await page.emulateMedia({reducedMotion:'reduce'});
  for (const width of [320, 390, 768, 1280]) {
    await page.setViewportSize({width, height:900});
    const handsOn = page.locator('.autonomy-picker [data-mode="hands-on"]');
    await handsOn.focus();
    await page.keyboard.press('Enter');
    assert.equal(await page.locator('.journey').getAttribute('data-awaiting-approval'), 'true');
    assert.equal(await page.locator('.autonomy-row[data-mode="hands-on"]').getAttribute('aria-pressed'), 'true');
    assert.equal(await page.locator('[data-step="5"]').isDisabled(), true);
    assert.equal(await page.locator('.approval-button').isVisible(), true);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    if (width === 390 || width === 1280) {
      await page.locator('.journey').screenshot({path:`${screenshotDir}/autonomy-hands-on-${width}.png`});
    }
    await page.getByRole('button', {name:'Approve example PR'}).click();
    assert.equal(await page.locator('.journey').getAttribute('data-phase'), '5');
    assert.equal(await page.locator('[data-step="5"]').evaluate(el => el === document.activeElement), true);
    for (const mode of ['guarded','autonomous']) {
      await page.locator(`.autonomy-row[data-mode="${mode}"]`).click();
      assert.equal(await page.locator(`.autonomy-picker [data-mode="${mode}"]`).getAttribute('aria-pressed'), 'true');
      assert.equal(await page.locator('.journey').getAttribute('data-awaiting-approval'), 'false');
      assert.equal(await page.locator('.approval-button').isHidden(), true);
      if (mode === 'guarded') {
        assert.equal(await page.locator('.journey').getAttribute('data-awaiting-resolution'), 'true');
        assert.equal(await page.locator('[data-step="5"]').isDisabled(), true);
        assert.equal(await page.locator('.resolution-panel').isVisible(), true);
        assert.equal(await page.locator('.journey-task').evaluate(el => getComputedStyle(el).animationName), 'none');
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
        if (width === 390 || width === 1280) await page.locator('.journey').screenshot({path:`${screenshotDir}/autonomy-guarded-${width}.png`});
        await page.locator('.resolution-button').focus();
        await page.keyboard.press('Enter');
        assert.equal(await page.locator('.journey').getAttribute('data-phase'), '3');
        assert.equal(await page.locator('[data-step="3"]').evaluate(el => el === document.activeElement), true);
        assert.equal(await page.locator('.resolution-panel').isHidden(), true);
        assert.equal(await page.locator('[data-step="5"]').isDisabled(), true);
        await page.locator('[data-step="4"]').click();
        assert.equal(await page.locator('.journey').getAttribute('data-awaiting-resolution'), 'false');
      }
      assert.equal(await page.locator('[data-step="5"]').isDisabled(), false);
    }
    assert.equal(await page.locator('body').evaluate(el => el.classList.contains('paused')), true);
    console.log(`PASS ${width}px: keyboard selection, synchronized levels, approval gate, focus recovery, reduced-motion preservation`);
  }
  await page.close();
  const context = await browser.newContext({javaScriptEnabled: false, viewport: {width: 390,height:844}});
  const noJS = await context.newPage();
  await noJS.goto(previewUrl);
  assert.equal(await noJS.locator('h1').isVisible(), true);
  assert.equal(await noJS.locator('.journey-task').isVisible(), true);
  await noJS.getByText('What happens when a task gets stuck?').click();
  assert.equal(await noJS.locator('details').nth(1).getAttribute('open'), '');
  console.log('PASS core content and FAQ without JavaScript');
  await context.close();
}
