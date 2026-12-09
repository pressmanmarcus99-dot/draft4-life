// Drawing and key mapping for the restaurant kitchen job (rules and physics: src/jobs/kitchen.ts).
import { MeshBuilder, hex } from '../engine/mesh';
import type { GpuMesh } from '../engine/renderer';
import { mat4Identity, mat4Multiply, mat4RotationZ, mat4Translation } from '../engine/mat4';
import type { JobInput } from '../jobs/sim';
import { CHOPS, COOK_BURNT, COOK_DONE, PATIENCE, ROOM, patty, type Item, type KitchenState, type Station } from '../jobs/kitchen';
import type { JobView, JobViewCtx } from './jobMode';

export class KitchenView implements JobView {
  private world: GpuMesh | null = null;
  private stat = new Map<string, GpuMesh>();
  private cam = { yaw: Math.PI / 2 };

  input(d: (c: string) => boolean): JobInput {
    return {
      fwd: (d('KeyW') || d('ArrowUp') ? 1 : 0) - (d('KeyS') || d('ArrowDown') ? 1 : 0),
      turn: (d('KeyA') || d('ArrowLeft') ? 1 : 0) - (d('KeyD') || d('ArrowRight') ? 1 : 0),
      lift: d('KeyF') ? 1 : 0, // knife
      tilt: 0,
      act: d('KeyE') || d('Space') ? 1 : 0, // grab / put down / use
    };
  }

  hud(s: KitchenState, limit: number) {
    const orders = s.orders.filter((o) => !o.done && !o.failed);
    const held = s.held ? (s.held.kind === 'plate' ? `plate (${s.held.on.map((q) => q.kind).join(', ') || 'empty'})` : this.itemName(s.held)) : 'nothing';
    return {
      top: `<span>⏱ <b>${Math.ceil(Math.max(0, limit - s.time))}s</b></span><span>Served <b>${s.served}</b></span><span>Mistakes <b>${s.mistakes}</b></span><span>Holding <b>${held}</b></span>`,
      brief: `Build the burger on the <b>assembly counter</b> (the bench with the yellow ring and sign): plate first, then bun, cooked patty, chopped lettuce.<br>Tickets:<br>${orders.length ? orders.map((o) => `Table ${o.table.slice(1)}: burger${o.lettuce ? ' + chopped lettuce' : ' (no lettuce)'} — ${Math.max(0, Math.ceil(PATIENCE - o.age))}s`).join('<br>') : 'waiting for customers…'}<br><i>Patty: cook until brown (${COOK_DONE}–${COOK_BURNT}s), not black.</i>`,
      help: 'W/S walk · A/D turn · E grab/put down · F knife (tap at the board) · Esc leave',
      bad: s.time - s.lastMistake < 1.5 ? s.events[s.events.length - 1] : undefined,
      wait: 'The manager is opening the restaurant…',
      doneTitle: (c: boolean) => (c ? 'Perfect service!' : 'Service over'),
      stats: (r: { stats: Record<string, number> }) => `Served: <b>${r.stats.served ?? 0}</b> · Walked out: <b>${r.stats.failed ?? 0}</b> · Mistakes: <b>${r.stats.mistakes ?? 0}</b> · Tips: <b>$${r.stats.tips ?? 0}</b>`,
      again: 'Enter: another service',
    };
  }

  private itemName(i: Item): string {
    if (i.kind === 'patty') return `${patty(i)} patty`;
    if (i.kind === 'lettuce') return i.state >= CHOPS ? 'chopped lettuce' : 'lettuce';
    return i.kind;
  }

  private build(c: JobViewCtx, s: KitchenState): void {
    const r = c.game.renderer;
    const w = new MeshBuilder();
    const { x0, y0, x1, y1 } = ROOM;
    w.box(0, 0, -0.3, 200, 200, 0.6, hex(0x6d8f5a));
    w.box((x0 + x1) / 2, (y0 + y1) / 2, 0.02, x1 - x0, y1 - y0, 0.06, hex(0xd9d2c3)); // floor
    for (let x = x0; x < x1; x += 2) for (let y = y0; y < y1; y += 2) if (((x - x0) / 2 + (y - y0) / 2) % 2 === 0) w.box(x + 1, y + 1, 0.06, 2, 2, 0.02, hex(0xc9c1ae));
    // walls (the south wall is left open for the camera)
    w.box((x0 + x1) / 2, y1 + 0.1, 1.6, x1 - x0, 0.2, 3.2, hex(0xe8dcc6));
    w.box(x0 - 0.1, (y0 + y1) / 2, 1.6, 0.2, y1 - y0, 3.2, hex(0xe8dcc6));
    w.box(x1 + 0.1, (y0 + y1) / 2, 1.6, 0.2, y1 - y0, 3.2, hex(0xe8dcc6));
    w.box(0, y1 - 0.02, 2.3, x1 - x0, 0.06, 0.2, hex(0xb5392d)); // stripe
    // the pass / kitchen divider
    w.box(-5, 0.6, 0.55, 7.5, 0.4, 1.1, hex(0x8a6a4a));
    w.box(7, 0.6, 0.55, 3.5, 0.4, 1.1, hex(0x8a6a4a));
    for (const t of s.stations) {
      const col = t.kind.startsWith('crate') ? 0x8a5a2a : t.kind === 'grill' ? 0x3a3d44 : t.kind === 'trash' ? 0x4a5560 : t.kind === 'table' ? 0xb08a58 : t.kind === 'pass' ? 0x8a6a4a : 0xd8d8d8;
      if (t.kind === 'table') {
        w.cylinderZ(t.x, t.y, 0, 0.12, 0.8, 8, hex(0x333333));
        w.cylinderZ(t.x, t.y, 0.8, 0.9, 0.06, 16, hex(col));
        for (const a of [0, 1, 2, 3]) w.box(t.x + Math.cos(a * 1.571) * 1.15, t.y + Math.sin(a * 1.571) * 1.15, 0.28, 0.4, 0.4, 0.5, hex(0xb5392d));
      } else if (t.kind === 'trash') {
        w.cylinderZ(t.x, t.y, 0, 0.45, 0.9, 12, hex(col));
      } else {
        w.box(t.x, t.y, 0.45, t.hx * 2, t.hy * 2, 0.9, hex(col));
        if (t.kind === 'crate-bun') for (let i = 0; i < 5; i++) w.ellipsoid([t.x - 0.3 + (i % 3) * 0.3, t.y + (i > 2 ? 0.2 : -0.1), 1.0], 0.17, 0.17, 0.11, 8, 6, () => hex(0xd9a35a));
        if (t.kind === 'crate-patty') for (let i = 0; i < 4; i++) w.cylinderZ(t.x - 0.35 + (i % 2) * 0.6, t.y - 0.2 + (i > 1 ? 0.4 : 0), 0.9, 0.2, 0.06, 10, hex(0xc46a6a));
        if (t.kind === 'crate-lettuce') for (let i = 0; i < 4; i++) w.ellipsoid([t.x - 0.35 + (i % 2) * 0.6, t.y - 0.15 + (i > 1 ? 0.35 : 0), 1.05], 0.2, 0.2, 0.17, 8, 6, () => hex(0x6dc060));
        if (t.kind === 'board') w.box(t.x, t.y, 0.93, 1.2, 0.8, 0.05, hex(0xd8b878));
        if (t.kind === 'grill') {
          w.box(t.x, t.y, 0.93, 2.6, 0.9, 0.05, hex(0x222428));
          for (let i = 0; i < 9; i++) w.box(t.x - 1.1 + i * 0.27, t.y, 0.97, 0.05, 0.8, 0.03, hex(0x555a62));
        }
        if (t.kind === 'plates') for (let i = 0; i < 5; i++) w.cylinderZ(t.x, t.y, 0.9 + i * 0.03, 0.3, 0.03, 12, hex(0xf6f6f6));
        if (t.kind === 'pass') {
          // the assembly counter: a steel bench with a plate ring to put the plate in and a sign above it
          w.box(t.x, t.y, 0.93, 3.0, 0.8, 0.04, hex(0xcfcfcf));
          w.cylinderZ(t.x, t.y, 0.95, 0.38, 0.012, 20, hex(0xe8c040));
          w.cylinderZ(t.x, t.y, 0.96, 0.33, 0.012, 20, hex(0xcfcfcf));
          w.box(t.x, t.y + 0.55, 2.2, 2.0, 0.08, 0.7, hex(0xf2f2f2));
          for (const sx of [-0.9, 0.9]) w.box(t.x + sx, t.y + 0.55, 1.5, 0.06, 0.06, 1.4, hex(0x555b66));
          w.ellipsoid([t.x - 0.55, t.y + 0.48, 2.2], 0.22, 0.04, 0.12, 8, 6, () => hex(0xd9a35a)); // sign icons: bun, patty, lettuce
          w.cylinderZ(t.x, t.y + 0.5, 2.15, 0.2, 0.05, 10, hex(0x7a4a2a));
          w.ellipsoid([t.x + 0.55, t.y + 0.48, 2.2], 0.2, 0.04, 0.13, 8, 6, () => hex(0x6dc060));
        }
      }
    }
    this.world = r.createMesh(w.build());
  }

  private part(c: JobViewCtx, key: string, f: (b: MeshBuilder) => void): GpuMesh {
    let m = this.stat.get(key);
    if (!m) {
      const b = new MeshBuilder();
      f(b);
      m = c.game.renderer.createMesh(b.build());
      this.stat.set(key, m);
    }
    return m;
  }

  private drawItem(c: JobViewCtx, it: { kind: string; state: number }, base: ReturnType<typeof mat4Identity>, z: number): void {
    const r = c.game.renderer;
    let m: GpuMesh;
    if (it.kind === 'bun') m = this.part(c, 'bun', (b) => b.ellipsoid([0, 0, 0.1], 0.22, 0.22, 0.12, 10, 8, () => hex(0xd9a35a)));
    else if (it.kind === 'patty') {
      const st = patty(it as Item);
      m = this.part(c, `patty-${st}`, (b) => b.cylinderZ(0, 0, 0.0, 0.22, 0.07, 12, hex(st === 'raw' ? 0xc46a6a : st === 'cooked' ? 0x7a4a2a : 0x1c1815)));
    } else if (it.kind === 'lettuce') {
      const ch = it.state >= CHOPS;
      m = this.part(c, ch ? 'lettuce-chopped' : 'lettuce', (b) => {
        if (ch) for (let i = 0; i < 6; i++) b.box(Math.cos(i * 1.1) * 0.12, Math.sin(i * 1.1) * 0.12, 0.03, 0.14, 0.06, 0.04, hex(0x8fd870));
        else b.ellipsoid([0, 0, 0.12], 0.2, 0.2, 0.16, 8, 6, () => hex(0x6dc060));
      });
    } else m = this.part(c, 'plate', (b) => b.cylinderZ(0, 0, 0, 0.3, 0.03, 14, hex(0xf6f6f6)));
    r.draw(m, mat4Multiply(base, mat4Translation(0, 0, z)), { spec: 0.1 });
  }

  render(c: JobViewCtx, s: KitchenState, dt: number, _t: number): void {
    const g = c.game;
    const r = g.renderer;
    if (!this.world) this.build(c, s);
    let dyaw = s.yaw - this.cam.yaw;
    dyaw = Math.atan2(Math.sin(dyaw), Math.cos(dyaw));
    this.cam.yaw += dyaw * (1 - Math.pow(0.1, dt));
    const eye: [number, number, number] = [s.x - Math.cos(this.cam.yaw) * 5.2, s.y - Math.sin(this.cam.yaw) * 5.2, 4.6];
    g.beginView(eye, [s.x + Math.cos(s.yaw) * 1.2, s.y + Math.sin(s.yaw) * 1.2, 0.9], 64, 0.3);
    g.drawSky(eye);
    r.draw(this.world!, mat4Identity(), { doubleSided: true });
    // things lying on stations
    for (const t of s.stations as Station[]) {
      t.slots.forEach((it, i) => {
        const at = mat4Translation(t.x + (t.kind === 'grill' ? (i ? 0.6 : -0.6) : 0), t.y, 0);
        this.drawItem(c, it, at, t.kind === 'board' ? 0.96 : t.kind === 'grill' ? 1.0 : 0.95);
        if (it.kind === 'plate') it.on.forEach((q, k) => this.drawItem(c, q, at, 0.98 + k * 0.09));
      });
    }
    // the cook
    const me = mat4Multiply(mat4Translation(s.x, s.y, 0), mat4RotationZ(s.yaw));
    r.draw(c.avatarMesh(0xf2f2f2, 'stand', c.avatarId()), me, { spec: 0.1 });
    if (s.held) {
      const hand = mat4Multiply(me, mat4Translation(0.5, 0, 0));
      this.drawItem(c, s.held, hand, 1.0);
      if (s.held.kind === 'plate') s.held.on.forEach((q, k) => this.drawItem(c, q, hand, 1.03 + k * 0.09));
    }
    // customers waiting: a seated guest, and a bar over the table showing how patient they still are
    for (const o of s.orders) {
      if (o.done || o.failed) continue;
      const t = s.stations.find((q) => q.id === o.table)!;
      r.draw(c.avatarMesh(0x7a5cc0, 'sit', 9000 + Number(o.table.slice(1))), mat4Multiply(mat4Translation(t.x, t.y + 1.15, 0), mat4RotationZ(-Math.PI / 2)), { spec: 0.1 });
      const f = Math.max(0, Math.min(10, Math.round((1 - o.age / PATIENCE) * 10)));
      const bar = this.part(c, `bar${f}`, (b) => {
        b.box(0, 0, 0, 1.4, 0.16, 0.12, hex(0x222222));
        if (f > 0) b.box(-0.7 + (f / 10) * 0.7, 0, 0.0, 1.4 * (f / 10) - 0.06, 0.1, 0.14, hex(f > 5 ? 0x4cd964 : f > 2 ? 0xf2c230 : 0xe0412f));
      });
      r.draw(bar, mat4Translation(t.x, t.y, 2.5), {});
      this.drawItem(c, { kind: 'bun', state: 0 }, mat4Translation(t.x - 0.5, t.y, 2.5), 0.2);
      if (o.lettuce) this.drawItem(c, { kind: 'lettuce', state: CHOPS }, mat4Translation(t.x + 0.5, t.y, 2.5), 0.2);
    }
  }
}
