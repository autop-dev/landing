(() => {
  const panel = document.querySelector('.project-lanes');
  const allLanes = [...panel.querySelectorAll('[data-project-lane]')];
  const movingLanes = allLanes.filter(lane => lane.dataset.projectLane !== 'onboarding')
    .map(lane => ({lane, elapsed:0, exiting:false}));
  const states = ['Queued', 'Building', 'Automated review', 'Merged'];
  let lastTick = performance.now();
  let visible = false;
  let introduced = false;
  const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
  function introduce() {
    if (introduced || motion.matches || document.body.classList.contains('paused')) return;
    allLanes.forEach(lane => lane.classList.add('ticket-enter'));
    introduced = true;
  }
  // The held lane enters once but never advances past human review on a timer.
  new IntersectionObserver(entries => {
    visible = entries[0].isIntersecting;
    if (visible) introduce();
  }, {threshold:0.15}).observe(panel);
  setInterval(() => {
    const now = performance.now();
    const delta = Math.min(now - lastTick, 250);
    lastTick = now;
    if (!visible || document.hidden || motion.matches || document.body.classList.contains('paused')) return;
    introduce();
    movingLanes.forEach(item => {
      item.elapsed += delta;
      if (item.elapsed < (item.exiting ? 400 : 3200)) return;
      item.elapsed = 0;
      const {lane} = item;
      if (!item.exiting && lane.dataset.stage === '3') {
        // Finish the exit at the merged position before relocating the invisible card.
        item.exiting = true;
        lane.classList.remove('ticket-enter');
        lane.classList.add('ticket-exit');
        return;
      }
      const next = item.exiting ? 0 : Number(lane.dataset.stage) + 1;
      lane.dataset.stage = String(next);
      lane.querySelector('[data-lane-status]').textContent = states[next];
      lane.classList.remove('ticket-exit', 'ticket-enter');
      lane.classList.toggle('lane-reset', next === 0);
      if (next === 0) lane.classList.add('ticket-enter');
      item.exiting = false;
    });
  }, 100);
})();
