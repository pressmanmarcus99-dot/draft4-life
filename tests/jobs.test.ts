import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ForkliftJob } from '../src/jobs/forklift';
import { Recorder, createJob, packInput, replay, unpackInput, encodeRuns, decodeRuns, NO_INPUT } from '../src/jobs/sim';
import { driveBot } from './forkliftBot';

test('inputs pack into a byte and back', () => {
  for (let v = 0; v < 243; v++) assert.equal(packInput(unpackInput(v)), v);
  const bytes = [5, 5, 5, 9, 9, 100, 100, 100, 100];
  assert.deepEqual(decodeRuns(encodeRuns(bytes), 100), bytes);
  assert.equal(decodeRuns([300, 1], 100), null);
  assert.equal(decodeRuns([1, 200], 100), null, 'longer than allowed');
});

test('an idle shift earns nothing and ends when the clock runs out', () => {
  const job = new ForkliftJob(1);
  while (!job.done) job.step(NO_INPUT);
  const r = job.result();
  assert.equal(r.score, 0);
  assert.equal(r.pay, 0);
  assert.equal(r.complete, false);
});

test('forks must be at the right height: driving into a pallet with the forks up is a mistake', () => {
  const job = new ForkliftJob(3);
  const p = job.state().pallets[0];
  // Face the first ground pallet with the forks raised and drive into it.
  const s = job.state();
  s.x = p.x - Math.cos(p.yaw) * 5;
  s.y = p.y - Math.sin(p.yaw) * 5;
  s.yaw = p.yaw;
  s.forkH = 1.0;
  for (let i = 0; i < 600; i++) job.step({ ...NO_INPUT, fwd: 1 });
  assert.ok(job.state().mistakes >= 1, 'stabbed or crashed');
  assert.ok(p.damaged || job.state().carrying < 0);
  assert.equal(job.state().carrying, -1, 'nothing was lifted');
});

test('the forks really lift a pallet and an unloaded machine can set it down', () => {
  const job = new ForkliftJob(3);
  const p = job.state().pallets[0];
  const s = job.state();
  s.x = p.x - Math.cos(p.yaw) * 4;
  s.y = p.y - Math.sin(p.yaw) * 4;
  s.yaw = p.yaw;
  s.forkH = 0.04;
  let guard = 0;
  while (s.carrying < 0 && guard++ < 1200) {
    const along = (s.x - p.x) * Math.cos(p.yaw) + (s.y - p.y) * Math.sin(p.yaw);
    job.step({ ...NO_INPUT, fwd: along < -1.8 ? 0.5 : 0, lift: along >= -1.8 ? 1 : 0 });
  }
  assert.equal(s.carrying, p.id, 'pallet is on the forks');
  const z0 = p.z;
  for (let i = 0; i < 90; i++) job.step({ ...NO_INPUT, lift: 1 });
  assert.ok(p.z > z0 + 0.5, 'it rose with the forks');
  for (let i = 0; i < 400; i++) job.step({ ...NO_INPUT, lift: -1 });
  assert.equal(s.carrying, -1, 'lowered onto the ground it is released');
  assert.equal(p.z, 0);
});

test('a raised load thrown about spills', () => {
  const job = new ForkliftJob(3);
  const p = job.state().pallets[0];
  const s = job.state();
  s.x = p.x - Math.cos(p.yaw) * 1.75;
  s.y = p.y - Math.sin(p.yaw) * 1.75;
  s.yaw = p.yaw;
  s.forkH = 0.04;
  for (let i = 0; i < 40 && s.carrying < 0; i++) job.step({ ...NO_INPUT, lift: 1 });
  assert.equal(s.carrying, p.id);
  for (let i = 0; i < 120; i++) job.step({ ...NO_INPUT, lift: 1 });
  s.x = 0;
  s.y = 6;
  for (let i = 0; i < 120 && s.carrying >= 0; i++) job.step({ ...NO_INPUT, fwd: 1, turn: 1 });
  assert.equal(s.carrying, -1, 'the load came off');
  assert.ok(p.damaged);
});

test('the bot (pressing only keys) delivers pallets, and a replay of its recording reproduces the result', () => {
  let best = 0;
  for (const seed of [1, 2, 3, 4]) {
    const job = new ForkliftJob(seed);
    const rec = new Recorder();
    const step = job.step.bind(job);
    job.step = (i) => {
      rec.push(i);
      step(i);
    };
    driveBot(job);
    const r = job.result();
    best = Math.max(best, r.stats.delivered);
    const again = replay('forklift', seed, rec.runs());
    assert.ok(again);
    assert.deepEqual(again!.result, r, `replay of seed ${seed} matches`);
    assert.ok(r.pay >= 0);
  }
  assert.ok(best >= 1, `the bot delivered ${best} pallets at best`);
});

test('the server-side replay rejects junk', () => {
  assert.equal(replay('nope', 1, []), null);
  assert.equal(replay('forklift', 1, [1, 2, 3]), null);
  assert.equal(replay('forklift', 1, [999, 1]), null);
  assert.ok(createJob('forklift', 7));
});

import { MowerJob } from '../src/jobs/mower';
import { mowBot } from './mowerBot';

test('mowing: blades off cuts nothing, the bot mows most of the lawn and the replay agrees', () => {
  const idle = new MowerJob(5);
  for (let i = 0; i < 300; i++) idle.step({ ...NO_INPUT, fwd: 1 });
  assert.equal(idle.state().cut, 0, 'driving with the blades off does not mow');
  const job = new MowerJob(5);
  const rec = new Recorder();
  const step = job.step.bind(job);
  job.step = (i) => {
    rec.push(i);
    step(i);
  };
  mowBot(job);
  const r = job.result();
  assert.ok(r.stats.mowed >= 40, `mowed ${r.stats.mowed}%`);
  const again = replay('mower', 5, rec.runs());
  assert.deepEqual(again!.result, r);
});

test('mowing: the flower bed, the pond and the trees are real obstacles', () => {
  const job = new MowerJob(5);
  const s = job.state();
  const bed = s.layout.beds[0];
  s.x = bed.x - 3;
  s.y = bed.y;
  s.yaw = 0;
  job.step({ ...NO_INPUT, act: 1 });
  for (let i = 0; i < 240; i++) job.step({ ...NO_INPUT, fwd: 1 });
  assert.ok(s.mistakes >= 1, 'mowing through the bed is a mistake');
  const pond = new MowerJob(5);
  const p = pond.state();
  p.x = (p.layout.pond.x0 + p.layout.pond.x1) / 2;
  p.y = p.layout.pond.y0 - 2.5;
  p.yaw = Math.PI / 2;
  for (let i = 0; i < 200; i++) pond.step({ ...NO_INPUT, fwd: 1 });
  assert.ok(p.mistakes >= 1, 'the pond is a mistake');
});

import { BaggageJob, CART_L, STANDS, TUG_HITCH } from '../src/jobs/baggage';

test('baggage: the hitch latches on the cart tongue, the cart trails the tug, and parking it in its stand delivers', () => {
  const job = new BaggageJob(2);
  const s = job.state();
  const c = s.carts[0];
  c.x = -12;
  c.y = -9;
  c.yaw = Math.PI / 2;
  // tug backing onto the tongue: tongue is CART_L ahead of the cart centre
  const tx = c.x;
  const ty = c.y + CART_L;
  s.yaw = Math.PI / 2;
  s.x = tx - Math.cos(s.yaw) * TUG_HITCH;
  s.y = ty - Math.sin(s.yaw) * TUG_HITCH;
  job.step({ ...NO_INPUT });
  assert.equal(s.towing, 0, 'coupled');
  for (let i = 0; i < 120; i++) job.step({ ...NO_INPUT, fwd: 1, turn: i > 40 ? 1 : 0 });
  const hx = s.x + Math.cos(s.yaw) * TUG_HITCH;
  const hy = s.y + Math.sin(s.yaw) * TUG_HITCH;
  const tongue = Math.hypot(c.x + Math.cos(c.yaw) * CART_L - hx, c.y + Math.sin(c.yaw) * CART_L - hy);
  assert.ok(tongue < 0.05, `the cart stays on the hitch (${tongue})`);
  assert.ok(Math.abs(c.yaw - s.yaw) > 0.05, 'a turning tug swings the cart behind it');
  // park the cart in its stand and release
  const st = STANDS.find((q) => q.id === c.dest)!;
  s.speed = 0;
  job.step({ ...NO_INPUT, act: 1 });
  assert.equal(s.towing, -1, 'the hitch lever lets go');
  c.x = st.x;
  c.y = st.y;
  c.yaw = Math.PI / 2;
  job.step({ ...NO_INPUT });
  assert.equal(c.delivered, true);
});

test('baggage: idle earns nothing; speeding on the apron is a mistake', () => {
  const idle = new BaggageJob(3);
  while (!idle.done) idle.step(NO_INPUT);
  assert.equal(idle.result().pay, 0);
  const j = new BaggageJob(3);
  const s = j.state();
  s.x = -20;
  s.y = 0;
  s.yaw = 0;
  for (let i = 0; i < 240 && j.state().mistakes === 0; i++) j.step({ ...NO_INPUT, fwd: 1 });
  assert.ok(s.mistakes >= 1);
});

import { KitchenJob, COOK_DONE, COOK_BURNT, CHOPS } from '../src/jobs/kitchen';

/** Stand in front of a station, facing it, and tap a key for one tick. */
function kitchenDriver(job: KitchenJob) {
  const s = job.state();
  const at = (id: string) => {
    const t = s.stations.find((q) => q.id === id)!;
    const north = t.y > 3;
    s.x = t.x;
    s.y = north ? t.y - t.hy - 0.5 : t.y + t.hy + 0.5;
    s.yaw = north ? Math.PI / 2 : -Math.PI / 2;
    s.speed = 0;
    return t;
  };
  const tap = (k: 'act' | 'lift') => {
    job.step({ ...NO_INPUT, [k]: 1 });
    job.step({ ...NO_INPUT });
  };
  const wait = (sec: number) => {
    for (let i = 0; i < sec * 60; i++) job.step(NO_INPUT);
  };
  return { s, at, tap, wait };
}

test('kitchen: a full burger is built, cooked and chopped by hand and served to the right table', () => {
  const job = new KitchenJob(1);
  const { s, at, tap, wait } = kitchenDriver(job);
  wait(5);
  const o = s.orders[0];
  assert.ok(o, 'a customer ordered');
  // patty on the grill
  at('c-patty'); tap('act');
  at('grill'); tap('act');
  // lettuce on the board and chop it
  if (o.lettuce) {
    at('c-lettuce'); tap('act');
    at('board'); tap('act');
    for (let i = 0; i < CHOPS; i++) tap('lift');
    tap('act');
    assert.equal(s.held?.kind, 'lettuce');
    assert.equal(s.held?.state, CHOPS);
  }
  const lettuce = s.held;
  s.held = null;
  at('plates'); tap('act');
  at('pass'); tap('act'); // plate down on the pass
  at('c-bun'); tap('act');
  at('pass'); tap('act');
  s.held = null;
  if (lettuce) {
    s.held = lettuce;
    at('pass'); tap('act');
  }
  const grill = s.stations.find((q) => q.id === 'grill')!;
  wait(Math.max(0, COOK_DONE + 0.5 - grill.slots[0].state));
  at('grill'); tap('act');
  assert.equal(s.held?.kind, 'patty');
  at('pass'); tap('act');
  at('pass'); tap('act'); // pick the plate up
  assert.equal(s.held?.kind, 'plate');
  assert.equal(s.held?.on.length, o.lettuce ? 3 : 2);
  at(o.table); tap('act');
  assert.equal(o.done, true, 'served');
  assert.equal(s.served, 1);
  assert.equal(s.mistakes, 0);
});

test('kitchen: raw and burnt patties are refused, a wrong plate is a mistake, idle customers leave', () => {
  const job = new KitchenJob(2);
  const { s, at, tap, wait } = kitchenDriver(job);
  at('plates'); tap('act');
  at('pass'); tap('act');
  at('c-patty'); tap('act');
  at('pass'); tap('act');
  assert.ok(s.mistakes >= 1, 'a raw patty cannot go on the plate');
  at('grill'); tap('act');
  wait(COOK_BURNT + 1);
  at('grill'); tap('act');
  const m = s.mistakes;
  at('pass'); tap('act');
  assert.equal(s.mistakes, m + 1, 'burnt patty refused');
  wait(100);
  assert.ok(s.failed >= 1, 'a customer waited too long');
  const idle = new KitchenJob(3);
  while (!idle.done) idle.step(NO_INPUT);
  assert.equal(idle.result().pay, 0);
});

import { canPlace, fitsInYard } from '../src/watch/layout';
import { newPlan, furnitureDef, FURNITURE } from '../src/watch/catalog';
import { onPlot } from '../src/watch/plan';

test('backyard objects stand on the land outside the rooms, never inside them, and indoor furniture stays indoors', () => {
  const plan = newPlan('house');
  const out = FURNITURE.filter((f) => f.outdoor);
  assert.ok(out.length >= 12);
  const r = plan.rooms[0];
  const inside = { x: r.x * 2 + 1, y: r.y * 2 + 1 };
  assert.equal(canPlace(plan, [], 'grill', inside.x, inside.y, 0), false, 'a grill cannot go in a room');
  assert.equal(canPlace(plan, [], 'sofa', plan.plotW * 2 - 2, 0, 0), false, 'a sofa cannot go in the yard');
  let fits = 0;
  for (const f of out) {
    for (let y = 0; y + f.d <= plan.plotD * 2 && !fits; y++) void y;
    for (let y = 0; y + f.d <= plan.plotD * 2; y++) for (let x = 0; x + f.w <= plan.plotW * 2; x++) if (canPlace(plan, [], f.kind, x, y, 0)) { fits++; y = 1e9; break; }
  }
  assert.ok(fits >= 3, `several backyard objects fit a plain house plot (${fits})`);
  assert.equal(fitsInYard(plan, -1, 0, 2, 2), false);
  assert.ok(onPlot(plan, 1, 1) && !onPlot(plan, -3, 1));
  assert.ok(furnitureDef('swimpool')?.outdoor);
});
