// RESTAURANT: a short-order kitchen on foot. Take buns, patties and lettuce from the crates, chop the lettuce on
// the board (one tap of the knife key per chop), cook patties on the grill (they burn if you forget them), build the
// burger on a plate at the pass and carry it to the right table before the customer loses patience. You carry one
// thing at a time in your hands, and everything you put down stays where you put it.
//
// Metres, x east, y north. Pure and deterministic (see sim.ts).
import { DT, packInput, rng, registerJob, unpackInput, type JobInput, type JobResult, type JobSim } from './sim';

export const ROOM = { x0: -9, y0: -11, x1: 9, y1: 7 };
export const TIME_LIMIT = 170;
export const PATIENCE = 70;
export const COOK_DONE = 7;
export const COOK_BURNT = 14;
export const CHOPS = 3;

export type ItemKind = 'bun' | 'patty' | 'lettuce' | 'plate';
export interface Item {
  kind: ItemKind;
  /** patty: seconds on the grill; lettuce: chops done (CHOPS = chopped). */
  state: number;
  /** a plate holds what is on it */
  on: Array<{ kind: ItemKind; state: number }>;
}
export type StationKind = 'crate-bun' | 'crate-patty' | 'crate-lettuce' | 'board' | 'grill' | 'plates' | 'pass' | 'trash' | 'table';
export interface Station {
  id: string;
  kind: StationKind;
  x: number;
  y: number;
  /** half sizes of the solid block */
  hx: number;
  hy: number;
  /** what lies on it (board: 1 item, grill: up to 2, pass: a plate, table: nothing) */
  slots: Item[];
}
export interface Order {
  table: string;
  lettuce: boolean;
  age: number;
  done: boolean;
  failed: boolean;
}
export interface KitchenState {
  x: number;
  y: number;
  yaw: number;
  speed: number;
  held: Item | null;
  stations: Station[];
  orders: Order[];
  served: number;
  failed: number;
  mistakes: number;
  tips: number;
  time: number;
  events: string[];
  lastMistake: number;
  nextOrderAt: number;
}

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const mk = (id: string, kind: StationKind, x: number, y: number, hx: number, hy: number): Station => ({ id, kind, x, y, hx, hy, slots: [] });

export const patty = (it: { state: number }): 'raw' | 'cooked' | 'burnt' => (it.state >= COOK_BURNT ? 'burnt' : it.state >= COOK_DONE ? 'cooked' : 'raw');

export class KitchenJob implements JobSim<KitchenState> {
  readonly id = 'kitchen';
  readonly limit = TIME_LIMIT;
  tick = 0;
  done = false;
  private s: KitchenState;
  private r: () => number;
  private prevAct = 0;
  private prevUse = 0;
  private cool = 0;
  private spawned = 0;

  constructor(seed: number) {
    this.r = rng(seed ^ 0xc00c);
    const st: Station[] = [
      mk('c-bun', 'crate-bun', -6, 5.6, 0.7, 0.6),
      mk('c-patty', 'crate-patty', -4, 5.6, 0.7, 0.6),
      mk('c-lettuce', 'crate-lettuce', -2, 5.6, 0.7, 0.6),
      mk('board', 'board', 0.6, 5.6, 0.8, 0.6),
      mk('grill', 'grill', 3.6, 5.6, 1.4, 0.6),
      mk('plates', 'plates', 7, 4.2, 0.6, 0.6),
      mk('pass', 'pass', 2, 3.2, 1.6, 0.5),
      mk('trash', 'trash', -7.8, 1.5, 0.5, 0.5),
      mk('t1', 'table', -5.5, -6, 0.9, 0.9),
      mk('t2', 'table', 0, -7, 0.9, 0.9),
      mk('t3', 'table', 5.5, -6, 0.9, 0.9),
    ];
    this.s = { x: 0, y: 1.8, yaw: Math.PI / 2, speed: 0, held: null, stations: st, orders: [], served: 0, failed: 0, mistakes: 0, tips: 0, time: 0, events: [], lastMistake: -99, nextOrderAt: 4 };
  }

  state(): KitchenState {
    return this.s;
  }

  private note(msg: string, bad = false): void {
    const s = this.s;
    if (bad) {
      s.mistakes++;
      s.lastMistake = s.time;
    }
    s.events.push(msg);
    if (s.events.length > 8) s.events.shift();
  }

  /** The station you are facing and standing close to. */
  private target(): Station | null {
    const s = this.s;
    const fx = s.x + Math.cos(s.yaw) * 0.9;
    const fy = s.y + Math.sin(s.yaw) * 0.9;
    let best: Station | null = null;
    let bd = 1.3;
    for (const t of s.stations) {
      const dx = Math.max(Math.abs(fx - t.x) - t.hx, 0);
      const dy = Math.max(Math.abs(fy - t.y) - t.hy, 0);
      const d = Math.hypot(dx, dy);
      if (d < bd) {
        bd = d;
        best = t;
      }
    }
    return best;
  }

  step(raw: JobInput): void {
    if (this.done) return;
    const inp = unpackInput(packInput(raw));
    const s = this.s;
    this.tick++;
    s.time = this.tick * DT;
    this.cool = Math.max(0, this.cool - DT);

    // ---- walk
    const want = inp.fwd * (s.held?.kind === 'plate' ? 2.4 : 3.2);
    if (s.speed < want) s.speed = Math.min(want, s.speed + 14 * DT);
    else if (s.speed > want) s.speed = Math.max(want, s.speed - 14 * DT);
    s.yaw = wrap(s.yaw + inp.turn * 3.0 * DT);
    s.x += Math.cos(s.yaw) * s.speed * DT;
    s.y += Math.sin(s.yaw) * s.speed * DT;
    s.x = clamp(s.x, ROOM.x0 + 0.4, ROOM.x1 - 0.4);
    s.y = clamp(s.y, ROOM.y0 + 0.4, ROOM.y1 - 0.8);
    for (const t of s.stations) {
      const qx = clamp(s.x, t.x - t.hx, t.x + t.hx);
      const qy = clamp(s.y, t.y - t.hy, t.y + t.hy);
      const dx = s.x - qx;
      const dy = s.y - qy;
      const d = Math.hypot(dx, dy);
      if (d < 0.4) {
        const k = d || 1e-6;
        s.x += (dx / k) * (0.4 - d) + (d === 0 ? 0.4 : 0);
        s.y += (dy / k) * (0.4 - d);
      }
    }

    // ---- the grill cooks what is on it, whether or not you are watching
    for (const t of s.stations) if (t.kind === 'grill') for (const it of t.slots) if (it.kind === 'patty') it.state += DT;

    // ---- orders
    if (s.time >= s.nextOrderAt && s.orders.filter((o) => !o.done && !o.failed).length < 3) {
      const free = ['t1', 't2', 't3'].filter((id) => !s.orders.some((o) => o.table === id && !o.done && !o.failed));
      if (free.length) {
        s.orders.push({ table: free[Math.floor(this.r() * free.length)], lettuce: this.r() < 0.6, age: 0, done: false, failed: false });
        this.spawned++;
        s.nextOrderAt = s.time + 18 + this.r() * 8;
      }
    }
    for (const o of s.orders) {
      if (o.done || o.failed) continue;
      o.age += DT;
      if (o.age > PATIENCE) {
        o.failed = true;
        s.failed++;
        this.note(`table ${o.table.slice(1)} left hungry`, true);
      }
    }

    // ---- hands
    const act = inp.act > 0 && this.prevAct <= 0;
    const use = inp.lift > 0 && this.prevUse <= 0;
    this.prevAct = inp.act;
    this.prevUse = inp.lift;
    const t = this.target();
    if (use && t?.kind === 'board') {
      const it = t.slots[0];
      if (it && it.kind === 'lettuce' && it.state < CHOPS) it.state++;
    }
    if (act) this.interact(t);

    if ((s.orders.length >= 3 && s.orders.every((o) => o.done || o.failed) && this.spawned >= 6) || s.time >= TIME_LIMIT) this.done = true;
  }

  private interact(t: Station | null): void {
    const s = this.s;
    const h = s.held;
    if (!t) {
      if (h) {
        // dropping things on the floor wastes them
        s.held = null;
        this.note('dropped it on the floor', true);
      }
      return;
    }
    switch (t.kind) {
      case 'crate-bun':
      case 'crate-patty':
      case 'crate-lettuce':
        if (!h) s.held = { kind: t.kind === 'crate-bun' ? 'bun' : t.kind === 'crate-patty' ? 'patty' : 'lettuce', state: 0, on: [] };
        else if (h.kind !== 'plate') s.held = null; // put it back
        break;
      case 'plates':
        if (!h) s.held = { kind: 'plate', state: 0, on: [] };
        else if (h.kind === 'plate' && h.on.length === 0) s.held = null;
        break;
      case 'board':
        if (h && !t.slots.length && h.kind === 'lettuce') {
          t.slots.push(h);
          s.held = null;
        } else if (!h && t.slots.length) {
          s.held = t.slots.pop() ?? null;
        }
        break;
      case 'grill':
        if (h && h.kind === 'patty' && t.slots.length < 2) {
          t.slots.push(h);
          s.held = null;
        } else if (!h && t.slots.length) {
          // take the one nearest the cook's side (the most cooked, as you would grab it)
          let bi = 0;
          t.slots.forEach((it, i) => {
            if (it.state > t.slots[bi].state) bi = i;
          });
          s.held = t.slots.splice(bi, 1)[0];
        }
        break;
      case 'pass': {
        const plate = t.slots[0];
        if (h?.kind === 'plate' && !plate) {
          t.slots.push(h);
          s.held = null;
        } else if (!h && plate) {
          s.held = t.slots.pop() ?? null;
        } else if (h && plate && h.kind !== 'plate') {
          const bad = h.kind === 'patty' && patty(h) === 'burnt';
          if (bad) this.note('that patty is burnt', true);
          else if (h.kind === 'lettuce' && h.state < CHOPS) this.note('chop the lettuce first', true);
          else if (plate.on.some((q) => q.kind === h.kind)) this.note('already on the plate', true);
          else if (h.kind === 'patty' && patty(h) === 'raw') this.note('that patty is raw', true);
          else {
            plate.on.push({ kind: h.kind, state: h.state });
            s.held = null;
          }
        }
        break;
      }
      case 'trash':
        if (h) {
          if (h.kind === 'plate') this.note('binned a plate');
          s.held = null;
        }
        break;
      case 'table':
        if (h?.kind === 'plate') {
          const o = s.orders.find((q) => q.table === t.id && !q.done && !q.failed);
          s.held = null;
          if (!o) this.note('nobody ordered here', true);
          else if (this.matches(h, o)) {
            o.done = true;
            s.served++;
            const tip = Math.max(0, Math.round((1 - o.age / PATIENCE) * 30));
            s.tips += tip;
            this.note(`table ${t.id.slice(1)} served${tip > 15 ? ' (happy!)' : ''}`);
          } else {
            o.age += 12;
            this.note('wrong order at the table', true);
          }
        }
        break;
    }
  }

  private matches(plate: Item, o: Order): boolean {
    const has = (k: ItemKind) => plate.on.some((q) => q.kind === k);
    const patties = plate.on.filter((q) => q.kind === 'patty');
    const okPatty = patties.length === 1 && patty(patties[0]) === 'cooked';
    const lettuce = plate.on.find((q) => q.kind === 'lettuce');
    return has('bun') && okPatty && (o.lettuce ? !!lettuce && lettuce.state >= CHOPS : !lettuce) && plate.on.length === (o.lettuce ? 3 : 2);
  }

  result(): JobResult {
    const s = this.s;
    const complete = s.served >= 6 && s.failed === 0;
    const score = Math.max(0, s.served * 90 + s.tips - s.mistakes * 12 - s.failed * 20);
    return { score, pay: Math.min(360, Math.round(score * 0.55)), stats: { served: s.served, failed: s.failed, mistakes: s.mistakes, tips: s.tips, seconds: Math.round(s.time) }, complete };
  }
}

registerJob('kitchen', (seed) => new KitchenJob(seed));
