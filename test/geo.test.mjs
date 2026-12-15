import test from 'node:test'; import assert from 'node:assert/strict';
import * as g from '../js/geo.js';
const LA = 45, M = 1 / 111195, K = Math.cos(LA * Math.PI / 180);
// percorre una curva parametrica (x,y in m) a velocità costante, con rumore
export function drive(path, v, t0, noise = 0, hz = 1) {
  const out = []; let s = 0, t = t0, prev = null, seed = 7; const rnd = () => ((seed = seed * 16807 % 2147483647) / 2147483647 - .5) * 2 * noise;
  for (; s <= path.len; s += v / hz, t += 1000 / hz) { const [x, y] = path.at(s); const p = g.accept(prev, { t, la: LA + (y + rnd()) * M, lo: 7 + (x + rnd()) * M / K, v, al: 200, h: null, ac: 5 }); if (p) { out.push(p); prev = p; } }
  return out;
}
const road = { len: 3000, at: s => [s, 60 * Math.sin(s / 150)] };
const circle = r => ({ len: 2 * Math.PI * r * 3.2, at: s => [r * Math.sin(s / r), r - r * Math.cos(s / r)] });
const back = { len: 3000, at: s => road.at(3000 - s) };
const mk = (pts, i0, i1, o = {}) => ({ id: 's', kind: 'strada', limit: 90, path: g.makePath(pts, i0, i1), ...o });

test('statistiche di base', () => {
  const s = g.stats(drive(road, 20, 1e12)); assert.ok(Math.abs(s.avg - s.dist / s.moving) < 1e-9); assert.equal(Math.round(s.max), 20); assert.equal(s.up, 0); assert.ok(s.smooth > 95);
});
test('velocità laterale e piega su curva nota', () => {
  const s = g.stats(drive(circle(80), 20, 1e12)); const want = 400 / 80 / 9.80665; assert.ok(Math.abs(s.lat - want) < .06, s.lat + ' vs ' + want);
});
test('tempo del tratto entro 0,3 s anche con rumore GPS', () => {
  const ref = drive(road, 15, 1e12), seg = mk(ref, 30, 150), L = g.pathLen(seg.path);
  const own = g.scan(seg, ref); assert.equal(own.length, 1); assert.ok(Math.abs(own[0].time - 120) < .01, own[0].time);
  for (const v of [12, 17.3, 24]) { const r = g.scan(seg, drive(road, v, 2e12, 3)); assert.equal(r.length, 1, 'v' + v);
    const want = 120 * 15 / v; assert.ok(Math.abs(r[0].time - want) < .4, `${r[0].time} ${want}`); }
});
test('senso inverso e strada diversa non contano', () => {
  const ref = drive(road, 15, 1e12), seg = mk(ref, 30, 150);
  assert.equal(g.scan(seg, drive(back, 15, 2e12, 2)).length, 0);
  const detour = { len: 3000, at: s => [s, 60 * Math.sin(s / 150) + (s > 900 && s < 1700 ? 400 * Math.sin((s - 900) / 800 * Math.PI) : 0)] };
  assert.equal(g.scan(seg, drive(detour, 15, 2e12)).length, 0);
});
test('limite: il passaggio oltre il limite non è valido', () => {
  const ref = drive(road, 15, 1e12), seg = mk(ref, 30, 150, { limit: 70 });
  assert.equal(g.scan(seg, drive(road, 19, 2e12))[0].valid, true); assert.equal(g.scan(seg, drive(road, 22, 2e12))[0].valid, false);
  assert.equal(g.scan({ ...seg, kind: 'pista' }, drive(road, 22, 2e12))[0].valid, true);
});
test('giri in pista consecutivi', () => {
  const c = circle(150), ref = drive(c, 20, 1e12), lap = 2 * Math.PI * 150, n = Math.round(lap / 20);
  const seg = mk(ref, 5, 5 + n, { kind: 'pista' }); const r = g.scan(seg, ref); assert.equal(r.length, 3, 'giri ' + r.length); r.forEach(x => assert.ok(Math.abs(x.time - lap / 20) < 1, x.time));
});
test('interruzione del GPS annulla il passaggio', () => {
  const ref = drive(road, 15, 1e12), seg = mk(ref, 30, 150); const p = drive(road, 15, 2e12).filter((_, i) => i < 60 || i > 80);
  assert.equal(g.scan(seg, p).length, 0); assert.equal(g.stats(p).gaps, 1);
});
test('fermi e salti', () => {
  let a = g.accept(null, { t: 0, la: 45, lo: 7, v: 0, al: null, h: null, ac: 5 });
  assert.equal(g.accept(a, { t: 1000, la: 45.00002, lo: 7, v: .2, ac: 5 }), null); assert.equal(g.accept(a, { t: 1000, la: 45.1, lo: 7, v: 10, ac: 5 }), null); assert.equal(g.accept(a, { t: 1000, la: 45, lo: 7, v: 10, ac: 200 }), null);
});
test('split e colori', () => { assert.equal(g.timeAt([[0, 0], [100, 1000], [200, 3000]], 150), 2000); assert.equal(g.color(0), '#4b3fd1'); assert.equal(g.color(1), '#d81b3c'); assert.ok(g.lines(drive(road, 20, 0), 130).features.length < 5); });
