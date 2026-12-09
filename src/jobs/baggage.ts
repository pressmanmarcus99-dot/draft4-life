// AIRLINE / AIRPORT: baggage tug on the apron. Back the tug onto a baggage cart (the hitch latches by itself when the
// tow bar meets the cart's tongue), tow it across the apron without clipping aircraft or speeding, and park it
// alongside the right aircraft, parallel to the fuselage. A towed cart really swings: reverse it into a stand and
// you will find out how a trailer steers.
//
// Metres, x east, y north. Pure and deterministic (see sim.ts).
import { DT, packInput, rng, registerJob, unpackInput, type JobInput, type JobResult, type JobSim } from './sim';

export const APRON = { x0: -26, y0: -16, x1: 26, y1: 20 };
export const STAND_SIZE = { w: 2.6, l: 5.2 };
export const TIME_LIMIT = 160;
export const SPEED_LIMIT = 5.2;
export const TUG_HITCH = -1.15; // hitch point behind the tug's middle
export const CART_L = 1.9; // axle to tongue
export const STANDS = [
  { id: 'A', x: -15, y: 9 },
  { id: 'B', x: 0, y: 9 },
  { id: 'C', x: 15, y: 9 },
];
/** Aircraft fuselage blocks (solid). The stand box is the parking spot beside it. */
export const PLANES = STANDS.map((s) => ({ id: s.id, x: s.x + 3.4, y: s.y + 0.5, hw: 1.5, hl: 8 }));
export const STATICS: ReadonlyArray<{ x0: number; y0: number; x1: number; y1: number }> = [
  { x0: -26, y0: -16, x1: 26, y1: -12.5 }, // the terminal
  ...PLANES.map((p) => ({ x0: p.x - p.hw, y0: p.y - p.hl, x1: p.x + p.hw, y1: p.y + p.hl })),
];

export interface Cart {
  id: string;
  x: number;
  y: number;
  yaw: number;
  /** Which stand it must go to. */
  dest: string;
  coupled: boolean;
  delivered: boolean;
  wrong?: boolean;
}
export interface BaggageState {
  x: number;
  y: number;
  yaw: number;
  speed: number;
  steer: number;
  carts: Cart[];
  towing: number;
  time: number;
  mistakes: number;
  events: string[];
  lastMistake: number;
}

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

export class BaggageJob implements JobSim<BaggageState> {
  readonly id = 'baggage';
  readonly limit = TIME_LIMIT;
  tick = 0;
  done = false;
  private s: BaggageState;
  private cool = 0;
  private speedingFor = 0;
  private prevAct = 0;

  constructor(seed: number) {
    const r = rng(seed ^ 0xba9);
    const dests = ['A', 'B', 'C'];
    for (let i = 2; i > 0; i--) {
      const j = Math.floor(r() * (i + 1));
      [dests[i], dests[j]] = [dests[j], dests[i]];
    }
    const carts: Cart[] = dests.map((d, i) => ({
      id: String(i),
      x: -14 + i * 9 + (r() - 0.5) * 2,
      y: -9.5 + (r() - 0.5) * 1.2,
      yaw: Math.PI / 2 + (r() - 0.5) * 0.6,
      dest: d,
      coupled: false,
      delivered: false,
    }));
    this.s = { x: 0, y: -4, yaw: Math.PI, speed: 0, steer: 0, carts, towing: -1, time: 0, mistakes: 0, events: [], lastMistake: -99 };
  }

  state(): BaggageState {
    return this.s;
  }

  private mistake(msg: string): void {
    this.s.mistakes++;
    this.s.lastMistake = this.s.time;
    this.s.events.push(msg);
    if (this.s.events.length > 8) this.s.events.shift();
  }

  /** Is a circle (cx, cy, r) overlapping a static block? Returns the push-out vector. */
  private push(cx: number, cy: number, r: number): [number, number] | null {
    let ox = 0;
    let oy = 0;
    const walls: Array<[number, number]> = [];
    if (cx - r < APRON.x0) walls.push([APRON.x0 + r - cx, 0]);
    if (cx + r > APRON.x1) walls.push([APRON.x1 - r - cx, 0]);
    if (cy + r > APRON.y1) walls.push([0, APRON.y1 - r - cy]);
    for (const [wx, wy] of walls) {
      ox += wx;
      oy += wy;
    }
    for (const b of STATICS) {
      const qx = clamp(cx, b.x0, b.x1);
      const qy = clamp(cy, b.y0, b.y1);
      const dx = cx - qx;
      const dy = cy - qy;
      const d2 = dx * dx + dy * dy;
      if (d2 < r * r) {
        const d = Math.sqrt(d2) || 1e-6;
        ox += (dx / d) * (r - d);
        oy += (dy / d) * (r - d);
      }
    }
    return ox || oy ? [ox, oy] : null;
  }

  step(raw: JobInput): void {
    if (this.done) return;
    const inp = unpackInput(packInput(raw));
    const s = this.s;
    this.tick++;
    s.time = this.tick * DT;
    this.cool = Math.max(0, this.cool - DT);

    // ---- tug
    const towing = s.towing >= 0;
    const vmax = towing ? 5.6 : 6.4;
    const want = inp.fwd * (inp.fwd < 0 ? vmax * 0.5 : vmax);
    const a = want === 0 ? 3 : Math.sign(want) !== Math.sign(s.speed) && s.speed !== 0 ? 6 : towing ? 2 : 2.8;
    if (s.speed < want) s.speed = Math.min(want, s.speed + a * DT);
    else if (s.speed > want) s.speed = Math.max(want, s.speed - a * DT);
    s.steer += clamp(inp.turn * 0.6 - s.steer, -1.6 * DT, 1.6 * DT);
    const px = s.x;
    const py = s.y;
    const pyaw = s.yaw;
    s.yaw = wrap(s.yaw + (s.speed * Math.tan(s.steer)) / 2.2 * DT);
    s.x += Math.cos(s.yaw) * s.speed * DT;
    s.y += Math.sin(s.yaw) * s.speed * DT;
    const hitch = (): [number, number] => [s.x + Math.cos(s.yaw) * TUG_HITCH, s.y + Math.sin(s.yaw) * TUG_HITCH];
    const [h0x, h0y] = [px + Math.cos(pyaw) * TUG_HITCH, py + Math.sin(pyaw) * TUG_HITCH];

    // ---- the towed cart follows the hitch like a real trailer
    if (towing) {
      const c = s.carts[s.towing];
      const [hx, hy] = hitch();
      const vx = (hx - h0x) / DT;
      const vy = (hy - h0y) / DT;
      const perp = -vx * Math.sin(c.yaw) + vy * Math.cos(c.yaw);
      c.yaw = wrap(c.yaw + (perp / CART_L) * DT);
      c.x = hx - Math.cos(c.yaw) * CART_L;
      c.y = hy - Math.sin(c.yaw) * CART_L;
      // jack-knife: the cart folds against the tug
      if (Math.abs(wrap(c.yaw - s.yaw)) > 1.9 && this.cool <= 0) {
        this.mistake('jack-knifed');
        this.cool = 1;
        s.speed *= 0.3;
      }
    }

    // ---- release the cart (hitch lever) while nearly stopped
    if (inp.act > 0 && this.prevAct <= 0 && towing && Math.abs(s.speed) < 0.4) {
      s.carts[s.towing].coupled = false;
      s.towing = -1;
    }
    this.prevAct = inp.act;

    // ---- latch: the tow bar meets an uncoupled cart's tongue with the tug roughly in line
    if (s.towing < 0) {
      const [hx, hy] = hitch();
      for (const c of s.carts) {
        if (c.coupled || c.delivered) continue;
        const tx = c.x + Math.cos(c.yaw) * CART_L;
        const ty = c.y + Math.sin(c.yaw) * CART_L;
        if (Math.hypot(tx - hx, ty - hy) < 0.45 && Math.abs(wrap(c.yaw - s.yaw)) < 0.6) {
          c.coupled = true;
          s.towing = Number(c.id);
          s.events.push('hitched');
        }
      }
    }

    // ---- solid things (the tug, its cart)
    const circles: Array<[number, number, number, number]> = [];
    for (const l of [-0.6, 0.7]) circles.push([s.x + Math.cos(s.yaw) * l, s.y + Math.sin(s.yaw) * l, 0.75, -1]);
    for (const c of s.carts) {
      if (c.delivered) continue;
      for (const l of [-0.6, 0.6]) circles.push([c.x + Math.cos(c.yaw) * l, c.y + Math.sin(c.yaw) * l, 0.8, Number(c.id)]);
    }
    let hit = false;
    for (const [cx, cy, r, who] of circles) {
      const p = this.push(cx, cy, r);
      if (!p) continue;
      hit = true;
      if (who < 0) {
        s.x += p[0];
        s.y += p[1];
      } else {
        const c = s.carts[who];
        c.x += p[0];
        c.y += p[1];
        if (c.coupled) {
          s.x += p[0];
          s.y += p[1];
        }
      }
    }
    if (hit) {
      if (Math.abs(s.speed) > 1.2 && this.cool <= 0) {
        this.mistake('collision');
        this.cool = 0.8;
      }
      s.speed *= -0.3;
    }
    // the tug also bumps uncoupled carts out of its way
    for (const c of s.carts) {
      if (c.coupled || c.delivered) continue;
      const d = Math.hypot(c.x - s.x, c.y - s.y);
      if (d < 1.6 && d > 0 && Math.abs(s.speed) > 0.1) {
        c.x += ((c.x - s.x) / d) * 0.02 * Math.abs(s.speed);
        c.y += ((c.y - s.y) / d) * 0.02 * Math.abs(s.speed);
      }
    }

    // ---- speed limit on the apron
    if (Math.abs(s.speed) > SPEED_LIMIT && s.y > -12) this.speedingFor += DT;
    else this.speedingFor = Math.max(0, this.speedingFor - DT);
    if (this.speedingFor > 1.2 && this.cool <= 0) {
      this.mistake('speeding on the apron');
      this.cool = 3;
      this.speedingFor = 0;
    }

    // ---- delivery: parked in the right stand, parallel to the fuselage, tug uncoupled
    for (const c of s.carts) {
      if (c.coupled || c.delivered) continue;
      const st = STANDS.find((q) => q.id === c.dest)!;
      const dx = c.x - st.x;
      const dy = c.y - st.y;
      const par = Math.abs(wrap(2 * (c.yaw - Math.PI / 2))) < 0.7;
      if (Math.abs(dx) < STAND_SIZE.w / 2 && Math.abs(dy) < STAND_SIZE.l / 2 && par) {
        c.delivered = true;
        s.events.push(`flight ${c.dest}: bags delivered`);
      } else if (STANDS.some((q) => q.id !== c.dest && Math.abs(c.x - q.x) < 0.8 && Math.abs(c.y - q.y) < 1.2) && !c.wrong) {
        c.wrong = true;
        this.mistake('wrong aircraft');
      }
    }
    if (s.carts.every((c) => c.delivered) || s.time >= TIME_LIMIT) this.done = true;
  }

  result(): JobResult {
    const s = this.s;
    const delivered = s.carts.filter((c) => c.delivered).length;
    const complete = delivered === s.carts.length;
    const bonus = complete ? Math.round((TIME_LIMIT - s.time) * 0.7) : 0;
    const score = Math.max(0, delivered * 120 - s.mistakes * 15 + bonus);
    return { score, pay: Math.min(380, Math.round(score * 0.6)), stats: { delivered, mistakes: s.mistakes, seconds: Math.round(s.time) }, complete };
  }
}

registerJob('baggage', (seed) => new BaggageJob(seed));
