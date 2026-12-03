const assert = require('node:assert/strict');
const {test} = require('node:test');
const {create} = require('../public/autonomy-state.js');

test('hands-on never advances past review without explicit approval', () => {
  const model = create();
  model.select('hands-on');
  assert.equal(model.awaitingApproval, true);
  for (let tick = 0; tick < 10; tick++) assert.equal(model.advance(), false);
  assert.equal(model.seek(5), false);
  assert.equal(model.phase, 4);
  assert.equal(model.approve(), true);
  assert.equal(model.phase, 5);
  assert.equal(model.awaitingApproval, false);
  assert.equal(model.approve(), false);
});

test('an approval applies only to one run, including manual replay', () => {
  const model = create();
  model.select('hands-on');
  model.approve();
  model.advance();
  for (let step = 0; step < 4; step++) model.advance();
  assert.equal(model.awaitingApproval, true);
  model.approve();
  model.seek(2);
  model.seek(4);
  assert.equal(model.awaitingApproval, true);
});

for (const mode of ['autonomous']) {
  test(`${mode} retains checks and review, then merges the successful example`, () => {
    const model = create();
    model.select(mode);
    model.seek(0);
    const visited = [model.phase];
    while (model.phase < 5) {
      assert.equal(model.advance(), true);
      visited.push(model.phase);
    }
    assert.deepEqual(visited, [0,1,2,3,4,5]);
    assert.equal(model.awaitingApproval, false);
    assert.equal(model.approve(), false);
  });
}

test('changing level reevaluates approval immediately and clears stale approval', () => {
  const model = create();
  model.select('hands-on');
  model.select('autonomous');
  assert.equal(model.awaitingApproval, false);
  model.advance();
  assert.equal(model.phase, 5);
  model.select('hands-on');
  assert.equal(model.awaitingApproval, true);
  model.approve();
  model.select('autonomous');
  model.select('hands-on');
  assert.equal(model.awaitingApproval, true);
});

test('invalid modes and steps do not mutate the journey', () => {
  const model = create();
  for (const mode of ['unknown','toString','__proto__',null]) assert.equal(model.select(mode), false);
  for (const step of [-1,6,2.5,NaN,'4']) assert.equal(model.seek(step), false);
  assert.equal(model.mode,'autonomous');
  assert.equal(model.phase,0);
});

test('guarded waits for explicit resolution at review, including direct navigation', () => {
  const model = create();
  model.select('guarded');
  model.seek(0);
  for (let step = 0; step < 4; step++) {
    assert.equal(model.resolve(), false);
    assert.equal(model.advance(), true);
  }
  assert.equal(model.awaitingResolution, true);
  assert.equal(model.canMerge, false);
  assert.equal(model.approve(), false);
  for (let tick = 0; tick < 10; tick++) assert.equal(model.advance(), false);
  assert.equal(model.seek(5), false);
  assert.equal(model.phase, 4);
  assert.equal(model.resolve(), true);
  assert.equal(model.phase, 3);
  assert.equal(model.awaitingResolution, false);
  assert.equal(model.issueResolved, true);
  assert.equal(model.seek(5), false, 'checks cannot be skipped immediately after resolving');
  assert.equal(model.resolve(), false);
  model.advance();
  assert.equal(model.phase, 4);
  assert.equal(model.awaitingResolution, false);
  assert.equal(model.canMerge, true);
  model.advance();
  assert.equal(model.phase, 5);
});

test('guarded escalation resets for a new run, replay, and mode selection', () => {
  const model = create();
  model.select('guarded');
  model.resolve();
  model.advance();
  model.advance();
  model.advance();
  assert.equal(model.issueResolved, false);
  model.seek(4);
  assert.equal(model.awaitingResolution, true);
  model.resolve();
  model.seek(2);
  model.seek(4);
  assert.equal(model.awaitingResolution, true);
  model.resolve();
  model.select('autonomous');
  assert.equal(model.awaitingResolution, false);
  assert.equal(model.resolve(), false);
  model.select('guarded');
  assert.equal(model.awaitingResolution, true);
  model.select('hands-on');
  assert.equal(model.awaitingResolution, false);
  assert.equal(model.awaitingApproval, true);
  assert.equal(model.resolve(), false);
});

test('the default level is autonomous and a fresh model runs to merged without a gate', () => {
  const model = create();
  assert.equal(model.mode, 'autonomous');
  const visited = [model.phase];
  for (let step = 0; step < 6; step++) {
    assert.equal(model.awaitingApproval, false);
    assert.equal(model.awaitingResolution, false);
    assert.equal(model.advance(), true);
    visited.push(model.phase);
  }
  assert.deepEqual(visited, [0,1,2,3,4,5,0]);
});
