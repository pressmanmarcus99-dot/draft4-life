import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Social } from '../src/server/social';
import { newPlan } from '../src/watch/catalog';
import { findSpot } from '../src/watch/layout';

const bigPlan = newPlan('house');
const spot = findSpot(bigPlan, [], 'grill')!;

const mk = () => {
  const out: Array<{ id: number; m: Record<string, any> }> = [];
  const s = new Social((id, m) => out.push({ id, m: m as Record<string, any> }), undefined, () => 1_000_000_000, () => 0.42);
  s.connect(1, 'Owner');
  s.connect(2, 'Visitor');
  s.hello(1, 'Owner', 'cid-owner1');
  s.hello(2, 'Visitor', 'cid-visit2');
  s.publishHomes(1, [{ pid: 3, residence: true, home: { typeId: 'house', name: 'House', plan: bigPlan, items: [{ kind: 'grill', x: spot.x, y: spot.y, rot: spot.rot }] } }]);
  const address = [...out].reverse().find((o) => o.id === 1 && o.m.type === 'homes')!.m.address as string;
  const phone = (id: number) => (s as any).conns.get(id).account.phone as string;
  const last = (id: number, type: string) => [...out].reverse().find((o) => o.id === id && o.m.type === type)?.m;
  return { s, out, address, phone, last };
};

test('homes are public by default; private, friends-only and invite-only are enforced by the server', () => {
  const { s, out, address, phone, last } = mk();
  s.visit(2, address);
  assert.equal(last(2, 'homeInfo')!.address, address, 'public: the visitor gets in and sees the backyard grill');
  assert.equal(last(2, 'homeInfo')!.home.items[0].kind, 'grill');

  s.setPrivacy(1, 3, 'private');
  out.length = 0;
  s.visit(2, address);
  assert.match(last(2, 'visitErr')!.error, /private/);
  s.setPlace(2, `home:${address}`);
  assert.equal((s as any).conns.get(2).place, '', 'cannot walk in through the place channel either');
  s.visit(1, address);
  assert.ok(last(1, 'homeInfo'), 'the owner always gets in');

  s.setPrivacy(1, 3, 'friends');
  out.length = 0;
  s.visit(2, address);
  assert.match(last(2, 'visitErr')!.error, /friends/);
  s.setGuest(1, null, phone(2), true);
  out.length = 0;
  s.visit(2, address);
  assert.ok(last(2, 'homeInfo'), 'a friend gets in');
  s.setPlace(2, `home:${address}`);
  assert.equal((s as any).conns.get(2).place, `home:${address}`);

  // removing the friend sends them back out
  out.length = 0;
  s.setGuest(1, null, phone(2), false);
  assert.equal((s as any).conns.get(2).place, '', 'evicted');
  assert.ok(last(2, 'evicted'));

  s.setPrivacy(1, 3, 'invite');
  out.length = 0;
  s.visit(2, address);
  assert.match(last(2, 'visitErr')!.error, /invite/);
  s.setGuest(1, 3, phone(2), true);
  out.length = 0;
  s.visit(2, address);
  assert.ok(last(2, 'homeInfo'), 'an invited guest gets in');
  s.setGuest(1, 3, '000-0000', true);
  assert.match(last(1, 'privacyErr')!.error, /No player/);
});

test('only the owner changes settings, and non-public homes are not offered for rent or in the directory', () => {
  const { s, out, address, last } = mk();
  s.setPrivacy(2, 3, 'private');
  s.visit(2, address);
  assert.ok(last(2, 'homeInfo'), 'a stranger cannot lock someone else\'s home');
  s.setPrivacy(1, 3, 'private');
  s.directory(2);
  assert.equal(last(2, 'dir')!.homes.filter((h: any) => h.address === address).length, 0);
  s.listings(2);
  assert.equal(last(2, 'bnb')!.listings.length, 0);
  assert.equal(s.lotList()[0].privacy, 'private');
  out.length = 0;
  s.sendPrivacy(1);
  assert.equal(last(1, 'privacy')!.homes[0].privacy, 'private');
});
