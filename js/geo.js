// Logica pura: distanze, statistiche, riconoscimento dei tratti. Nessuna dipendenza dal browser.
// Punto: {t: ms, la, lo, v: m/s, al: quota m|null, h: direzione gradi|null, ac: precisione m}
const R = 6371008.8, RAD = Math.PI / 180, G = 9.80665;

export function dist(a, b) {
  const x = (b.lo - a.lo) * RAD * Math.cos((a.la + b.la) / 2 * RAD), y = (b.la - a.la) * RAD;
  return Math.hypot(x, y) * R;
}
export function bearing(a, b) {
  return (Math.atan2((b.lo - a.lo) * Math.cos((a.la + b.la) / 2 * RAD), b.la - a.la) / RAD + 360) % 360;
}
const angDiff = (a, b) => ((b - a + 540) % 360) - 180;
const med = a => [...a].sort((x, y) => x - y)[a.length >> 1];
export const GAP = 10000; // ms senza posizione = interruzione

// Filtro per i punti in arrivo dal GPS. Ritorna il punto da salvare oppure null.
export function accept(prev, f) {
  if (f.ac > 60) return null;
  const p = { t: f.t, la: +f.la.toFixed(6), lo: +f.lo.toFixed(6), v: f.v, al: f.al == null ? null : +f.al.toFixed(1), h: f.h == null || isNaN(f.h) ? null : Math.round(f.h), ac: Math.round(f.ac) };
  if (!prev) { p.v = p.v == null || p.v < 0 ? 0 : +p.v.toFixed(2); return p; }
  const dt = (f.t - prev.t) / 1000;
  if (dt < 0.4) return null;
  const d = dist(prev, p);
  if (p.v == null || p.v < 0 || isNaN(p.v)) p.v = d < Math.max(4, f.ac / 3) ? 0 : d / dt;
  if (dt < 10 && d / dt > 110) return null;           // salto impossibile (> 396 km/h)
  p.v = +p.v.toFixed(2);
  if (p.v < 0.7) {                                     // fermo: posizione bloccata, un punto ogni 5 s
    if (d < 25) { p.la = prev.la; p.lo = prev.lo; }
    p.v = 0;
    if (prev.v === 0 && dt < 5) return null;
  }
  return p;
}

// Serie derivate: distanza cumulata, velocità smussata, accelerazioni
export function series(pts) {
  const n = pts.length, d = new Float64Array(n), v = new Float64Array(n), ax = new Float64Array(n), ay = new Float64Array(n);
  const raw = pts.map(p => p.v), m = raw.map((_, i) => i && i < n - 1 ? med([raw[i - 1], raw[i], raw[i + 1]]) : raw[i]);
  for (let i = 0; i < n; i++) {
    if (i) d[i] = d[i - 1] + dist(pts[i - 1], pts[i]);
    v[i] = i && i < n - 1 ? (m[i - 1] + 2 * m[i] + m[i + 1]) / 4 : m[i];
  }
  const a0 = new Float64Array(n), y0 = new Float64Array(n);
  for (let i = 1; i < n - 1; i++) {
    const dt = (pts[i + 1].t - pts[i - 1].t) / 1000;
    if (dt <= 0 || dt > 6) continue;
    a0[i] = (v[i + 1] - v[i - 1]) / dt;
    if (v[i] > 5) {
      const a = pts[i - 1], b = pts[i], c = pts[i + 1];
      const dh = a.h != null && c.h != null ? angDiff(a.h, c.h)
        : dist(a, b) > 4 && dist(b, c) > 4 ? angDiff(bearing(a, b), bearing(b, c)) : 0;
      const w = a.h != null && c.h != null ? dh / dt : dh / (dt / 2);
      y0[i] = v[i] * w * RAD;
    }
  }
  for (let i = 1; i < n - 1; i++) { ax[i] = med([a0[i - 1], a0[i], a0[i + 1]]); ay[i] = med([y0[i - 1], y0[i], y0[i + 1]]); }
  return { d, v, ax, ay };
}

export const BANDS = [0, 30, 50, 70, 90, 110, 130];
export function stats(pts) {
  const s = series(pts), n = pts.length;
  const o = { dist: 0, time: 0, moving: 0, avg: 0, avgAll: 0, max: 0, up: 0, down: 0, acc: 0, brk: 0, lat: 0, lean: 0, smooth: 0, gaps: 0, curves: 0, bands: BANDS.map(() => 0) };
  if (n < 2) return o;
  o.dist = s.d[n - 1]; o.time = (pts[n - 1].t - pts[0].t) / 1000;
  let sq = 0, st = 0, ref = null, turn = 0;
  for (let i = 1; i < n; i++) {
    const dt = (pts[i].t - pts[i - 1].t) / 1000, dd = s.d[i] - s.d[i - 1];
    if (dt * 1000 > GAP && dd > 25) o.gaps++;
    if (dd / dt > 0.7) {
      o.moving += dt;
      const k = dd / dt * 3.6; let b = 0; while (b < BANDS.length - 1 && k >= BANDS[b + 1]) b++;
      o.bands[b] += dd; sq += s.ax[i] ** 2 * dt; st += dt;
    }
    o.max = Math.max(o.max, s.v[i]); o.acc = Math.max(o.acc, s.ax[i]); o.brk = Math.max(o.brk, -s.ax[i]);
    o.lat = Math.max(o.lat, Math.abs(s.ay[i]));
    const sg = Math.abs(s.ay[i]) > 1.2 ? Math.sign(s.ay[i]) : 0;
    if (sg && sg !== turn) o.curves++; turn = sg;
  }
  const al = pts.map(p => p.al);
  for (let i = 0; i < n; i++) {
    let c = 0, t = 0; for (let j = Math.max(0, i - 4); j <= Math.min(n - 1, i + 4); j++) if (al[j] != null) { c++; t += al[j]; }
    if (!c) continue; const a = t / c;
    if (ref == null) ref = a; else if (a - ref > 5) { o.up += a - ref; ref = a; } else if (ref - a > 5) { o.down += ref - a; ref = a; }
  }
  o.acc /= G; o.brk /= G; o.lat /= G; o.lean = Math.atan(o.lat) / RAD;
  o.avg = o.moving ? o.dist / o.moving : 0; o.avgAll = o.time ? o.dist / o.time : 0;
  o.smooth = st ? Math.round(100 * Math.exp(-Math.sqrt(sq / st) / 2)) : 0;
  return o;
}

// Percorso di un tratto: punti distanziati almeno 8 m
export function makePath(pts, i0, i1) {
  const out = [];
  for (let i = i0; i <= i1; i++) {
    const p = pts[i], q = out[out.length - 1];
    if (q && i < i1 && dist(q, p) < 8) continue;
    if (q && dist(q, p) < 0.5) continue;
    out.push({ la: p.la, lo: p.lo });
  }
  return out;
}
export function pathLen(path) { let s = 0; for (let i = 1; i < path.length; i++) s += dist(path[i - 1], path[i]); return s; }

const GATE = 30, OFF = 40;
// Riceve i punti uno alla volta, dal vivo o a posteriori, e ritorna un passaggio quando il tratto è completato
export class Matcher {
  constructor(seg) {
    this.seg = seg; const P = this.P = seg.path;
    this.cum = [0]; for (let i = 1; i < P.length; i++) this.cum.push(this.cum[i - 1] + dist(P[i - 1], P[i]));
    this.len = this.cum[this.cum.length - 1];
    let a = 1; while (a < P.length - 1 && this.cum[a] < 20) a++;
    let b = P.length - 2; while (b > 0 && this.len - this.cum[b] < 20) b--;
    this.g0 = this.gate(P[0], bearing(P[0], P[a])); this.g1 = this.gate(P[P.length - 1], bearing(P[b], P[P.length - 1]));
    this.run = null; this.prev = null;
  }
  gate(p, deg) { return { p, sx: Math.sin(deg * RAD), sy: Math.cos(deg * RAD) }; }
  local(g, p) {
    const x = (p.lo - g.p.lo) * RAD * Math.cos(g.p.la * RAD) * R, y = (p.la - g.p.la) * RAD * R;
    return [x * g.sx + y * g.sy, x * g.sy - y * g.sx];
  }
  cross(g, a, b) { // istante di attraversamento interpolato tra due punti GPS
    const [u0, w0] = this.local(g, a), [u1, w1] = this.local(g, b);
    if (!(u0 < 0 && u1 >= -1e-6)) return null;
    const f = Math.min(1, u0 / (u0 - u1)), w = w0 + f * (w1 - w0);
    return Math.abs(w) < GATE ? a.t + f * (b.t - a.t) : null;
  }
  project(p, from, to) {
    const { P, cum } = this; let best = [Infinity, from];
    for (let i = 1; i < P.length; i++) {
      if (cum[i] < from || cum[i - 1] > to) continue;
      const k = Math.cos(p.la * RAD), ax = (P[i - 1].lo - p.lo) * k, ay = P[i - 1].la - p.la, bx = (P[i].lo - p.lo) * k, by = P[i].la - p.la;
      const dx = bx - ax, dy = by - ay, f = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / (dx * dx + dy * dy || 1)));
      const d = Math.hypot(ax + f * dx, ay + f * dy) * RAD * R;
      if (d < best[0]) best = [d, cum[i - 1] + f * (cum[i] - cum[i - 1])];
    }
    return best;
  }
  feed(p) {
    const a = this.prev; this.prev = p; if (!a) return null;
    let done = null, r = this.run; const gap = p.t - a.t > GAP && dist(a, p) > 25;
    if (r) {
      if (gap) this.run = r = null;
      else {
        const [off, s] = this.project(p, r.s - 40, r.s + Math.max(120, dist(a, p) * 2 + 60));
        if (off > OFF) r.off++; else { r.off = 0; r.s = Math.max(r.s, s); r.split.push([r.s, p.t - r.t0]); }
        if (r.off > 6 || off > 150) {
          const te = r.s > this.len * .9 ? this.cross(this.g1, a, p) : null;
          if (te == null) this.run = r = null;
        }
      }
      if (r && r.s > Math.max(this.len * .85, this.len - 150)) {
        const t1 = this.cross(this.g1, a, p);
        if (t1 != null) {
          const sp = [[0, 0], ...r.split.filter(x => x[1] < t1 - r.t0 && x[0] < this.len), [this.len, t1 - r.t0]];
          done = { t0: r.t0, t1, time: (t1 - r.t0) / 1000, split: thin(sp) }; this.run = null;
        }
      }
    }
    if (!gap) {
      const t0 = this.cross(this.g0, a, p);
      if (t0 != null && (!this.run || this.run.s < this.len * .3)) this.run = { t0, s: 0, off: 0, split: [] };
    }
    return done;
  }
}
function thin(sp, n = 80) { const k = Math.max(1, Math.ceil(sp.length / n)); return sp.filter((_, i) => i % k === 0 || i === sp.length - 1).map(([a, b]) => [Math.round(a), Math.round(b)]); }
export function timeAt(split, s) { // ms trascorsi alla distanza s
  let i = 1; while (i < split.length - 1 && split[i][0] < s) i++;
  const [a, ta] = split[i - 1], [b, tb] = split[i]; return b > a ? ta + (s - a) / (b - a) * (tb - ta) : tb;
}

export const TOL = 3; // km/h di tolleranza GPS sul limite
export function measure(seg, run, pts) {
  let i = pts.findIndex(p => p.t >= run.t0); let j = i; while (j < pts.length - 1 && pts[j + 1].t <= run.t1) j++;
  const st = stats(pts.slice(Math.max(0, i - 1), j + 2)), s = series(pts.slice(Math.max(0, i - 1), j + 2)), len = pathLen(seg.path);
  let over = 0;
  if (seg.kind === 'strada') for (let k = i; k <= j; k++) if (s.v[k - Math.max(0, i - 1)] * 3.6 > seg.limit + TOL) over += (pts[Math.min(k + 1, pts.length - 1)].t - pts[k].t) / 1000;
  return { t0: run.t0, time: +run.time.toFixed(2), split: run.split, avg: len / run.time, max: st.max, lean: st.lean, smooth: st.smooth, over: +over.toFixed(1), valid: over < 2 };
}
export function scan(seg, pts) {
  const m = new Matcher(seg), out = [];
  for (const p of pts) { const r = m.feed(p); if (r) out.push(measure(seg, r, pts)); }
  return out;
}

// GPX
export function toGPX(name, pts) {
  const e = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  return `<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="Scia" xmlns="http://www.topografix.com/GPX/1/1"><trk><name>${e(name)}</name><trkseg>\n` +
    pts.map(p => `<trkpt lat="${p.la}" lon="${p.lo}">${p.al != null ? `<ele>${p.al}</ele>` : ''}<time>${new Date(p.t).toISOString()}</time><extensions><speed>${p.v}</speed></extensions></trkpt>`).join('\n') + '\n</trkseg></trk></gpx>';
}
export function fromGPX(doc) {
  const g = (n, t) => [...n.getElementsByTagName('*')].find(x => x.localName === t)?.textContent;
  const pts = []; let prev = null;
  for (const n of doc.getElementsByTagName('trkpt')) {
    const t = Date.parse(g(n, 'time') || ''), la = +n.getAttribute('lat'), lo = +n.getAttribute('lon'); if (!t || isNaN(la) || isNaN(lo)) continue;
    const sp = g(n, 'speed'), al = g(n, 'ele');
    const p = accept(prev, { t, la, lo, v: sp != null && sp !== '' ? +sp : null, al: al ? +al : null, h: null, ac: 5 });
    if (p) { pts.push(p); prev = p; }
  }
  return { name: g(doc, 'name') || '', pts };
}

// Colori della velocità
export const RAMP = [[0, '#4b3fd1'], [.2, '#1687e8'], [.4, '#10b39a'], [.6, '#f2c200'], [.8, '#f57c00'], [1, '#d81b3c']];
export function color(f) {
  f = Math.max(0, Math.min(1, f)); let i = 1; while (f > RAMP[i][0]) i++;
  const [a, ca] = RAMP[i - 1], [b, cb] = RAMP[i], k = (f - a) / (b - a), h = (c, o) => parseInt(c.slice(o, o + 2), 16);
  return '#' + [1, 3, 5].map(o => Math.round(h(ca, o) + k * (h(cb, o) - h(ca, o))).toString(16).padStart(2, '0')).join('');
}
// Traccia -> linee colorate (tratti contigui con velocità simile uniti, per restare leggeri)
export function lines(pts, top, i0 = 1, vs = null) {
  const out = []; let cur = null, key = null;
  for (let i = Math.max(1, i0); i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i]; if (a.la === b.la && a.lo === b.lo) continue;
    const gap = b.t - a.t > GAP && dist(a, b) > 25, v = ((vs ? vs[i - 1] + vs[i] : a.v + b.v) / 2) * 3.6, q = gap ? 'gap' : Math.round(v / top * 40);
    if (q !== key) { cur = { type: 'Feature', properties: gap ? { g: 1, c: '#8a8f98' } : { g: 0, c: color(q / 40) }, geometry: { type: 'LineString', coordinates: [[a.lo, a.la]] } }; out.push(cur); key = q; }
    cur.geometry.coordinates.push([b.lo, b.la]);
  }
  return { type: 'FeatureCollection', features: out };
}
