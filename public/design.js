const demo = document.querySelector('.journey');
const scene = demo.querySelector('.journey-scene');
const task = demo.querySelector('.journey-task');
const playbackButtons = document.querySelectorAll('.motion-toggle, .diagram-motion-toggle');
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
const stages = [
  {dock:'board', board:'todo', state:'Ready to start', icon:'board', hub:'Ready to coordinate', runner:'Capacity available', caption:'One clear issue. Ready to go.', story:'Start with an issue on your GitHub board.', duration:2500},
  {dock:'dispatch', board:'progress', state:'Finding a runner', icon:'arrow', hub:'Matching task to runner', runner:'Runner selected', caption:'Autop picks up the issue.', story:'Autop dispatches the task to an eligible runner.', duration:2500},
  {dock:'runner', board:'progress', state:'Implementing', icon:'code', hub:'Work is in progress', runner:'Writing the change', caption:'Implementation in progress.', story:'The coding agent implements search on the connected runner.', duration:3500},
  {dock:'runner', board:'progress', state:'Checks passed', icon:'check', hub:'Preparing for review', runner:'Project checks passed', caption:'Pull request opened.', story:'The runner runs the project’s checks and opens a pull request.', duration:2500},
  {dock:'review', board:'progress', state:'PR #128 · approved', icon:'shield', hub:'Applying your rules', runner:'Implementation complete', caption:'Reviewing the pull request.', story:'Review approves the change. Your merge rules decide what happens next.', duration:3500},
  {dock:'board', board:'done', state:'PR #128 · merged', icon:'check', hub:'Ready for the next issue', runner:'Ready for the next task', caption:'Issue complete. Board updated.', story:'Merged. The issue is done, and the board reflects the result.', duration:4500},
];
const journey = window.AutopAutonomy.create();
const modes = window.AutopAutonomy.modes;
const modeButtons = document.querySelectorAll('[data-mode]');
const approveButton = demo.querySelector('.approval-button');
const resolveButton = demo.querySelector('.resolution-button');
const resolutionPanel = demo.querySelector('.resolution-panel');
const announcement = demo.querySelector('.journey-announcement');
let wasAwaitingApproval = false;
let wasAwaitingResolution = false;
let elapsed = 0;
let paused = reducedMotion.matches;
let moving;
let lastTick = performance.now();
let visible = false;
let started = false;
// One card is shared across every stage; its identity never changes in transit.
scene.append(task);
demo.classList.add('ready');
document.body.classList.add('motion-ready');
function placeTask(animate = false) {
  const target = demo.querySelector(`[data-dock="${stages[journey.phase].dock}"]`).getBoundingClientRect();
  const origin = scene.getBoundingClientRect();
  const destination = `translate(${target.left - origin.left}px, ${target.top - origin.top}px)`;
  const current = getComputedStyle(task).transform;
  moving?.cancel();
  task.style.width = `${target.width}px`;
  task.style.transform = destination;
  if (animate && !reducedMotion.matches) {
    moving = task.animate([{transform:current}, {transform:destination}], {duration:850, easing:'cubic-bezier(.4,0,.2,1)'});
  }
}
function render(animate = false) {
  let stage = stages[journey.phase];
  demo.dataset.phase = journey.phase;
  demo.dataset.mode = journey.mode;
  demo.dataset.awaitingApproval = String(journey.awaitingApproval);
  approveButton.hidden = !journey.awaitingApproval;
  demo.dataset.awaitingResolution = String(journey.awaitingResolution);
  resolutionPanel.hidden = !journey.awaitingResolution;
  if (journey.phase === 3 && journey.issueResolved) stage = {...stage, state:'Rerunning checks', hub:'Verifying the fix', runner:'Rerunning project checks', caption:'Infrastructure issue resolved.', story:'Example issue resolved. Autop reruns checks before another review.'};
  if (journey.phase === 4) {
    stage = {...stage, story:modes[journey.mode].review};
    if (journey.awaitingResolution) stage = {...stage, state:'Needs your help', icon:'alert', hub:'Waiting for your help', caption:'Infrastructure action needed.', story:'Review found a setup issue. Autop pauses this task for your help.'};
    if (journey.awaitingApproval) stage = {...stage, state:'Waiting for you', hub:'Your approval is needed', caption:'Pull request waiting for you.', story:'Checks passed. Review the example PR, then approve it to merge.'};
  }
  if (journey.awaitingApproval && !wasAwaitingApproval) {
    announcement.textContent = 'Hands-on: the task is waiting for your approval. Choose Approve example PR to continue.';
  }
  if (journey.awaitingResolution && !wasAwaitingResolution) announcement.textContent = 'Guarded: update the infrastructure API key in this example. Choose Mark example issue resolved to retry checks.';
  wasAwaitingApproval = journey.awaitingApproval;
  wasAwaitingResolution = journey.awaitingResolution;
  demo.querySelector('[data-task-state]').textContent = stage.state;
  demo.querySelector('.task-state use').setAttribute('href', `#${stage.icon}`);
  demo.querySelector('[data-board-caption]').textContent = stage.caption;
  demo.querySelector('[data-hub-caption]').textContent = stage.hub;
  demo.querySelector('[data-runner-caption]').textContent = stage.runner;
  demo.querySelector('[data-story]').textContent = stage.story;
  demo.querySelector('[data-story-number]').textContent = `0${journey.phase + 1} / 06`;
  demo.querySelectorAll('[data-board-tab]').forEach(el => el.classList.toggle('selected', el.dataset.boardTab === stage.board));
  demo.querySelectorAll('[data-step]').forEach(el => {
    el.disabled = Number(el.dataset.step) === 5 && !journey.canMerge;
    if (Number(el.dataset.step) === journey.phase) el.setAttribute('aria-current','step');
    else el.removeAttribute('aria-current');
  });
  placeTask(animate);
}
function updatePlayback() {
  document.body.classList.toggle('paused', paused);
  playbackButtons.forEach(button => {
    button.setAttribute('aria-pressed', String(paused));
    button.innerHTML = `${paused ? 'Play' : 'Pause'} animation <span aria-hidden="true">${paused ? '▷' : 'Ⅱ'}</span>`;
  });
  if (moving?.playState === 'running' && paused) moving.pause();
  else if (moving?.playState === 'paused' && !paused) moving.play();
}
playbackButtons.forEach(button => button.addEventListener('click', () => { paused = !paused; updatePlayback(); }));
demo.querySelectorAll('[data-step]').forEach(button => button.addEventListener('click', () => {
  if (!journey.seek(Number(button.dataset.step))) return;
  paused = true;
  elapsed = 0;
  render();
  updatePlayback();
}));
function syncAutonomy() {
  const selected = modes[journey.mode];
  modeButtons.forEach(button => {
    button.disabled = false;
    button.setAttribute('aria-pressed', String(button.dataset.mode === journey.mode));
  });
  demo.querySelector('[data-mode-description]').textContent = selected.description;
  document.querySelector('[data-autonomy-selection]').textContent = `${selected.label} selected. ${selected.description}`;
}
modeButtons.forEach(button => button.addEventListener('click', () => {
  if (!journey.select(button.dataset.mode)) return;
  elapsed = 0;
  // Selection shows the point where the policies differ; no automatic scrolling.
  syncAutonomy();
  render(!paused);
  announcement.textContent = `${modes[journey.mode].label} selected. ${modes[journey.mode].description}`;
}));
approveButton.addEventListener('click', () => {
  if (!journey.approve()) return;
  elapsed = 0;
  render(!paused);
  announcement.textContent = 'Example PR approved and merged. The issue is now Done.';
  // The approval control disappears; keep keyboard focus in the same workflow.
  demo.querySelector('[data-step="5"]').focus({preventScroll:true});
});
resolveButton.addEventListener('click', () => {
  if (!journey.resolve()) return;
  elapsed = 0;
  render(!paused);
  announcement.textContent = 'Example issue marked resolved. Checks run again before review and merge.';
  demo.querySelector('[data-step="3"]').focus({preventScroll:true});
});
syncAutonomy();
reducedMotion.addEventListener('change', event => { paused = event.matches; placeTask(); updatePlayback(); });
new ResizeObserver(() => placeTask()).observe(scene);
// A late web font moves the dock without resizing the scene; re-dock the card once fonts settle.
document.fonts.ready.then(() => placeTask());
new IntersectionObserver(entries => { visible = entries[entries.length - 1].isIntersecting; }, {threshold:0.1}).observe(demo);
// Hold on step 01 until 60 % of the scene is seen or a control is used; ratio, not isIntersecting, is engine-independent.
// Only a scene whose 60 % cannot fit the viewport counts once it fills 60 % of the viewport, or short screens would never start.
const start = () => { started = true; starter.disconnect(); };
const seen = entry => entry.intersectionRatio >= 0.6 || (entry.boundingClientRect.height * 0.6 > innerHeight && entry.intersectionRect.height >= 0.6 * innerHeight);
const starter = new IntersectionObserver(entries => { if (entries.some(seen)) start(); }, {threshold:Array.from({length:20}, (_, i) => (i + 1) / 20)});
starter.observe(scene);
[demo, document.querySelector('.autonomy')].forEach(el => el.addEventListener('click', start, {once:true}));
setInterval(() => {
  const now = performance.now();
  const delta = Math.min(now - lastTick, 250);
  lastTick = now;
  if (!started || paused || journey.awaitingApproval || journey.awaitingResolution || document.hidden || !visible) return;
  elapsed += delta;
  if (elapsed >= stages[journey.phase].duration) {
    elapsed = 0;
    if (journey.advance()) render(true);
  }
}, 100);
render();
updatePlayback();
