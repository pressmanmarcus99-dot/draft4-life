// Drawing and key mapping for the airport baggage-tug job (rules and physics: src/jobs/baggage.ts).
import { MeshBuilder, hex } from '../engine/mesh';
import type { GpuMesh } from '../engine/renderer';
import { mat4Identity, mat4Multiply, mat4RotationZ, mat4Translation } from '../engine/mat4';
import type { JobInput } from '../jobs/sim';
import { APRON, CART_L, PLANES, SPEED_LIMIT, STANDS, STAND_SIZE, type BaggageState } from '../jobs/baggage';
import type { JobView, JobViewCtx } from './jobMode';

const STAND_COLOR: Record<string, number> = { A: 0xe84a4a, B: 0x3a8fd8, C: 0x3ab05a };

export class BaggageView implements JobView {
  private world: GpuMesh | null = null;
  private tug: GpuMesh | null = null;
  private carts = new Map<string, GpuMesh>();
  private cam = { yaw: Math.PI / 2 };

  input(d: (c: string) => boolean): JobInput {
    return {
      fwd: (d('KeyW') || d('ArrowUp') ? 1 : 0) - (d('KeyS') || d('ArrowDown') ? 1 : 0),
      turn: (d('KeyA') || d('ArrowLeft') ? 1 : 0) - (d('KeyD') || d('ArrowRight') ? 1 : 0),
      lift: 0,
      tilt: 0,
      act: d('Space') ? 1 : 0,
    };
  }

  hud(s: BaggageState, limit: number) {
    const done = s.carts.filter((c) => c.delivered).length;
    const next = s.carts.find((c) => !c.delivered);
    return {
      top: `<span>⏱ <b>${Math.ceil(Math.max(0, limit - s.time))}s</b></span><span>Carts <b>${done}/${s.carts.length}</b></span><span>Mistakes <b>${s.mistakes}</b></span><span>Speed <b>${Math.abs(s.speed * 3.6).toFixed(0)} km/h</b></span>`,
      brief: `Back onto a cart's tongue to hitch, tow it to the aircraft stand with its letter (${s.carts.map((c) => `${c.delivered ? '✓' : '→'}${c.dest}`).join(' ')}), park it parallel to the fuselage and press Space to release. Apron limit ${Math.round(SPEED_LIMIT * 3.6)} km/h.${next ? '' : ''}`,
      help: 'W/S drive · A/D steer · Space release hitch · Esc leave',
      bad: s.time - s.lastMistake < 1.5 ? s.events[s.events.length - 1] : undefined,
      wait: 'The ramp supervisor is assigning your flights…',
      doneTitle: (c: boolean) => (c ? 'All flights loaded!' : 'Shift over'),
      stats: (r: { stats: Record<string, number> }) => `Carts delivered: <b>${r.stats.delivered ?? 0}/3</b> · Mistakes: <b>${r.stats.mistakes ?? 0}</b>`,
      again: 'Enter: another shift',
    };
  }

  private build(c: JobViewCtx): void {
    const r = c.game.renderer;
    const w = new MeshBuilder();
    w.box(0, 0, -0.3, 200, 200, 0.6, hex(0x6d8f5a));
    w.box(0, 2, 0.01, APRON.x1 - APRON.x0, APRON.y1 - APRON.y0, 0.1, hex(0x6f7378));
    // terminal
    w.box(0, -17, 3, 54, 8, 6, hex(0xd7dde4));
    w.box(0, -12.9, 4, 54, 0.3, 3, hex(0x7ec0e8));
    w.box(0, -17, 6.3, 56, 9, 0.6, hex(0x445566));
    // taxi lines and stands
    w.box(0, -4, 0.07, 50, 0.2, 0.04, hex(0xf2c230));
    for (const st of STANDS) {
      const col = STAND_COLOR[st.id];
      w.box(st.x, st.y, 0.07, STAND_SIZE.w, STAND_SIZE.l, 0.04, hex(0xf4efe0));
      w.box(st.x, st.y, 0.09, STAND_SIZE.w - 0.3, STAND_SIZE.l - 0.3, 0.04, hex(col));
      w.box(st.x, st.y - STAND_SIZE.l / 2 - 0.6, 0.9, 0.12, 0.12, 1.8, hex(0x333333));
      w.box(st.x, st.y - STAND_SIZE.l / 2 - 0.6, 1.7, 1.0, 0.1, 0.8, hex(col));
    }
    // aircraft: fuselage, wings, tail and engines
    for (const p of PLANES) {
      const col = hex(STAND_COLOR[p.id]);
      w.ellipsoid([p.x, p.y, 2.4], p.hw, p.hl, 1.6, 14, 10, () => hex(0xf2f4f7));
      w.box(p.x, p.y + p.hl * 0.35, 2.3, 0.2, 2.6, 0.4, col);
      w.box(p.x, p.y, 1.9, 14, 1.8, 0.18, hex(0xe0e4ea)); // wings
      for (const sx of [-1, 1]) w.cylinderZ(p.x + sx * 3.4, p.y + 0.8, 1.0, 0.7, 1.9, 10, hex(0x9aa3ae));
      w.box(p.x, p.y - p.hl + 1.4, 3.8, 0.2, 2.0, 2.6, col); // tail fin
      w.box(p.x, p.y - p.hl + 1.0, 2.8, 5, 1.2, 0.15, hex(0xe0e4ea));
      for (let i = 0; i < 9; i++) w.box(p.x - p.hw + 0.02, p.y + 4.5 - i * 1.0, 2.7, 0.04, 0.35, 0.3, hex(0x335577));
    }
    // cones and the apron fence
    for (let x = APRON.x0; x <= APRON.x1; x += 4) w.box(x, APRON.y1, 0.6, 0.1, 0.1, 1.2, hex(0xdddddd));
    this.world = r.createMesh(w.build());
    const t = new MeshBuilder();
    t.box(0, 0, 0.5, 2.2, 1.3, 0.55, hex(0xf2c230));
    t.box(0.5, 0, 1.0, 0.9, 1.1, 0.7, hex(0x30343b));
    t.box(-0.35, 0, 1.0, 0.7, 1.0, 0.1, hex(0x30343b));
    for (const sx of [-1, 1]) for (const sy of [-1, 1]) t.box(sx * 0.75, sy * 0.68, 0.32, 0.55, 0.22, 0.55, hex(0x1b1d21));
    t.box(-1.25, 0, 0.5, 0.35, 0.18, 0.1, hex(0x777777));
    this.tug = r.createMesh(t.build());
  }

  private cartMesh(c: JobViewCtx, dest: string): GpuMesh {
    let m = this.carts.get(dest);
    if (m) return m;
    const b = new MeshBuilder();
    b.box(0, 0, 0.45, 2.6, 1.4, 0.12, hex(0x555b66));
    b.box(CART_L - 0.5, 0, 0.5, 1.6, 0.1, 0.1, hex(0x777777)); // tow bar to the tongue
    for (const sx of [-1, 1]) for (const sy of [-1, 1]) b.box(sx * 0.9, sy * 0.7, 0.2, 0.4, 0.14, 0.4, hex(0x1b1d21));
    const col = hex(STAND_COLOR[dest]);
    b.box(0, 0, 0.55, 2.6, 0.06, 0.14, col);
    b.box(-0.5, -0.2, 0.95, 0.9, 0.6, 0.6, hex(0x2b4a7a)); // suitcases
    b.box(0.4, 0.25, 0.9, 0.8, 0.5, 0.5, hex(0x8a3b2b));
    b.box(0.5, -0.3, 0.85, 0.6, 0.5, 0.4, hex(0x3a5f3a));
    b.box(-0.6, 0.3, 0.9, 0.7, 0.5, 0.5, hex(0xb08a3a));
    m = c.game.renderer.createMesh(b.build());
    this.carts.set(dest, m);
    return m;
  }

  render(c: JobViewCtx, s: BaggageState, dt: number, _t: number): void {
    const g = c.game;
    const r = g.renderer;
    if (!this.world) this.build(c);
    let dyaw = s.yaw - this.cam.yaw;
    dyaw = Math.atan2(Math.sin(dyaw), Math.cos(dyaw));
    this.cam.yaw += dyaw * (1 - Math.pow(0.08, dt));
    const eye: [number, number, number] = [s.x - Math.cos(this.cam.yaw) * 8.5, s.y - Math.sin(this.cam.yaw) * 8.5, 7.5];
    g.beginView(eye, [s.x + Math.cos(s.yaw) * 2, s.y + Math.sin(s.yaw) * 2, 0.8], 62, 0.3);
    g.drawSky(eye);
    r.draw(this.world!, mat4Identity(), { doubleSided: true });
    const base = mat4Multiply(mat4Translation(s.x, s.y, 0), mat4RotationZ(s.yaw));
    r.draw(this.tug!, base, { spec: 0.2 });
    r.draw(c.avatarMesh(0x2d6fb5, 'sit', c.avatarId()), mat4Multiply(base, mat4Translation(-0.35, 0, 0.6)), { spec: 0.1 });
    for (const k of s.carts) r.draw(this.cartMesh(c, k.dest), mat4Multiply(mat4Translation(k.x, k.y, 0), mat4RotationZ(k.yaw)), { spec: 0.1 });
  }
}
