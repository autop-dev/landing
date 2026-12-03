const assert = require('node:assert/strict');
const {test} = require('node:test');
const {readFileSync} = require('node:fs');
const {join} = require('node:path');
const vm = require('node:vm');

// Exercise the real controller with a deterministic clock and minimal DOM.
function scene() {
  const lanes = new Map(['search','onboarding','dark-mode'].map((name, index) => [name, {
    dataset: {projectLane:name, stage:String(index === 0 ? 1 : 2)},
    status: {textContent:''},
    querySelector() { return this.status; },
    classList: {
      values:new Set(),
      add(...values) { values.forEach(value => this.values.add(value)); },
      remove(...values) { values.forEach(value => this.values.delete(value)); },
      contains(value) { return this.values.has(value); },
      toggle(value, force) { if (force) this.values.add(value); else this.values.delete(value); },
    },
  }]));
  let now = 0, tick, observer, paused = false;
  const motion = {matches:false};
  const document = {
    hidden:false,
    body:{classList:{contains() { return paused; }}},
    querySelector() { return {querySelectorAll() { return [...lanes.values()]; }}; },
  };
  vm.runInNewContext(readFileSync(join(__dirname,'../public/outcomes.js'),'utf8'), {
    document, window:{matchMedia() { return motion; }}, performance:{now:() => now},
    setInterval(fn) { tick = fn; },
    IntersectionObserver:class { constructor(fn) { observer = fn; } observe() {} },
  });
  return {
    lanes, motion, document,
    visible(value) { observer([{isIntersecting:value}]); },
    pause(value) { paused = value; },
    advance(ms) { for (let time=0; time<ms; time+=100) { now+=100; tick(); } },
  };
}

test('other projects complete cycles while the human-review lane remains held', () => {
  const view = scene();
  view.visible(true);
  view.advance(3200);
  assert.equal(view.lanes.get('search').dataset.stage,'2');
  assert.equal(view.lanes.get('dark-mode').dataset.stage,'3');
  assert.equal(view.lanes.get('dark-mode').status.textContent,'Merged');
  view.advance(3200 * 6);
  assert.equal(view.lanes.get('onboarding').dataset.stage,'2');
  assert.notEqual(view.lanes.get('search').dataset.stage,view.lanes.get('dark-mode').dataset.stage);
});

test('pause, reduced motion, hidden document and offscreen state stop progress', () => {
  const view = scene();
  view.advance(6400);
  assert.equal(view.lanes.get('search').dataset.stage,'1');
  view.visible(true);
  view.pause(true);
  view.advance(6400);
  view.pause(false);
  view.motion.matches=true;
  view.advance(6400);
  view.motion.matches=false;
  view.document.hidden=true;
  view.advance(6400);
  assert.equal(view.lanes.get('search').dataset.stage,'1');
  view.document.hidden=false;
  view.advance(3200);
  assert.equal(view.lanes.get('search').dataset.stage,'2');
});


test('tickets enter on first visibility and leave merged before re-entering the queue', () => {
  const view = scene();
  const task = view.lanes.get('dark-mode');
  assert.equal(task.classList.contains('ticket-enter'),false);
  view.visible(true);
  assert.equal(task.classList.contains('ticket-enter'),true);
  assert.equal(view.lanes.get('onboarding').classList.contains('ticket-enter'),true);
  view.advance(6400);
  assert.equal(task.dataset.stage,'3');
  assert.equal(task.classList.contains('ticket-exit'),true);
  assert.equal(task.classList.contains('ticket-enter'),false);
  view.pause(true);
  view.advance(1000);
  assert.equal(task.dataset.stage,'3');
  view.pause(false);
  view.advance(400);
  assert.equal(task.dataset.stage,'0');
  assert.equal(task.classList.contains('ticket-exit'),false);
  assert.equal(task.classList.contains('ticket-enter'),true);
  assert.equal(task.status.textContent,'Queued');
});

test('reduced motion shows static tickets without scheduling an entrance', () => {
  const view=scene();
  view.motion.matches=true;
  view.visible(true);
  view.advance(10000);
  for (const lane of view.lanes.values()) assert.equal(lane.classList.contains('ticket-enter'),false);
});


test('a paused first visit keeps tickets visible rather than freezing a hidden entrance', () => {
  const view=scene();
  view.pause(true);
  view.visible(true);
  view.advance(3200);
  for (const lane of view.lanes.values()) assert.equal(lane.classList.contains('ticket-enter'),false);
  view.pause(false);
  view.advance(100);
  assert.equal(view.lanes.get('search').classList.contains('ticket-enter'),true);
});
