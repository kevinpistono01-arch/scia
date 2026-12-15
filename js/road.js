// Dati stradali: limiti e autovelox (OpenStreetMap), incidenti e lavori (TomTom). Funzioni pure in alto, rete in fondo.
import { dist, bearing } from './geo.js';
const RAD = Math.PI / 180, CY = .04, CX = .055; // celle di circa 4,4 x 4,4 km
export const TTL = 30 * 864e5;
export const cellId = (la, lo) => `${Math.floor(la / CY)}_${Math.floor(lo / CX)}`;
const IMPL = { 'IT:urban': 50, 'IT:rural': 90, 'IT:trunk': 110, 'IT:motorway': 130 };
const num = s => IMPL[s] ?? (/^\d+$/.test(s || '') ? +s : null);
export function limits(t) { // [limite in avanti, limite all'indietro]
  const b = num(t.maxspeed) ?? num(t['maxspeed:type']) ?? num(t['source:maxspeed']) ?? (t.highway === 'motorway' ? 130 : null);
  return [num(t['maxspeed:forward']) ?? b, num(t['maxspeed:backward']) ?? b];
}
export function query(id) {
  const [y, x] = id.split('_').map(Number), f = n => n.toFixed(4), b = `${f(y * CY)},${f(x * CX)},${f((y + 1) * CY)},${f((x + 1) * CX)}`;
  return `[out:json][timeout:20];(way["highway"~"^(motorway|trunk|primary|secondary|tertiary|unclassified|residential|living_street)(_link)?$"](${b});node["highway"="speed_camera"](${b}););out tags geom qt;is_in(${f((y + .5) * CY)},${f((x + .5) * CX)})->.z;area.z["ISO3166-1"];out tags;`;
}
export function parse(id, j, now) {
  if (j.remark && /error|timed out/i.test(j.remark)) throw new Error(j.remark);
  const ways = [], cams = []; let cc = null;
  for (const e of j.elements) {
    const t = e.tags || {};
    if (e.type === 'area') cc = t['ISO3166-1'];
    else if (e.type === 'node') cams.push({ la: e.lat, lo: e.lon, lim: num(t.maxspeed) });
    else if (e.geometry?.length > 1) {
      const p = e.geometry.filter(Boolean).map(g => [g.lat, g.lon]), la = p.map(q => q[0]), lo = p.map(q => q[1]);
      ways.push({ id: e.id, n: t.ref || t.name || '', l: limits(t), o: t.oneway === 'yes' || t.oneway === '1' || t.highway === 'motorway' || t.junction === 'roundabout' ? 1 : t.oneway === '-1' ? -1 : 0, b: [Math.min(...la), Math.min(...lo), Math.max(...la), Math.max(...lo)], p });
    }
  }
  for (const c of cams) c.n = match([{ ways }], { la: c.la, lo: c.lo }, null, null, 40)?.way.n || '';
  return { id, at: now, cc, ways, cams };
}
const ad = (a, b) => Math.abs(((b - a + 540) % 360) - 180);
// Strada su cui ci si trova: vicina, allineata alla direzione di marcia, con preferenza per quella già agganciata
export function match(cells, p, hdg, last, max = 25) {
  const k = Math.cos(p.la * RAD) * 111195, m = 111195, e = max / m, ex = max / k; let best = null;
  for (const c of cells) for (const w of c.ways) {
    if (p.la < w.b[0] - e || p.la > w.b[2] + e || p.lo < w.b[1] - ex || p.lo > w.b[3] + ex) continue;
    for (let i = 1; i < w.p.length; i++) {
      const ax = (w.p[i - 1][1] - p.lo) * k, ay = (w.p[i - 1][0] - p.la) * m, dx = (w.p[i][1] - p.lo) * k - ax, dy = (w.p[i][0] - p.la) * m - ay;
      const f = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / (dx * dx + dy * dy || 1))), d = Math.hypot(ax + f * dx, ay + f * dy);
      if (d > max) continue; let a = 0, back = false;
      if (hdg != null) {
        const b = (Math.atan2(dx, dy) / RAD + 360) % 360, u = ad(b, hdg), v = 180 - u;
        back = v < u; a = Math.min(u, v); if (a > 40 || w.o === 1 && back || w.o === -1 && !back) continue;
      }
      const s = d + a * .3 - (w.id === last ? 8 : 0); if (!best || s < best.s) best = { s, way: w, lim: w.l[back ? 1 : 0] };
    }
  }
  return best;
}
// Primo avviso davanti: entro `far` metri e nella direzione di marcia
export function ahead(list, p, hdg, far, road) {
  let best = null; if (hdg == null) return null;
  for (const x of list) {
    const d = dist(p, x); if (d > far || d > 25 && ad(hdg, bearing(p, x)) > (d < 150 ? 60 : 40)) continue;
    if (x.n && road && x.n !== road && d > 60) continue;
    if (!best || d < best.d) best = { d, x };
  }
  return best;
}
export const KIND = { 1: ['Incidente', 'inc'], 3: ['Pericolo', 'inc'], 7: ['Corsia chiusa', 'lav'], 8: ['Strada chiusa', 'stop'], 9: ['Lavori', 'lav'], 11: ['Allagamento', 'inc'], 14: ['Veicolo in panne', 'inc'] };
export function parseInc(j) {
  return (j.incidents || []).flatMap(i => {
    const q = i.properties || {}, k = KIND[q.iconCategory], g = i.geometry; if (!k || !g) return []; const c = g.type === 'Point' ? g.coordinates : g.coordinates[0];
    return [{ la: c[1], lo: c[0], t: k[0], ic: k[1], txt: [q.events?.[0]?.description, q.from && q.to ? `${q.from} – ${q.to}` : q.from].filter(Boolean).join(', ') }];
  });
}
// Limite prevalente lungo un percorso
export function pathLimit(cells, path) {
  const n = {}; let last = null, tot = 0;
  for (let i = 1; i < path.length; i++) { const m = match(cells, path[i], bearing(path[i - 1], path[i]), last); if (!m) continue; last = m.way.id; if (m.lim) { const d = dist(path[i - 1], path[i]); n[m.lim] = (n[m.lim] || 0) + d; tot += d; } }
  const b = Object.entries(n).sort((a, b) => b[1] - a[1])[0]; return b && b[1] > tot * .4 ? +b[0] : null;
}

/* ---------- rete ---------- */
const HOSTS = ['https://overpass-api.de/api/interpreter', 'https://overpass.private.coffee/api/interpreter'], DAY = 90; // servizio pubblico: si resta sotto 100 richieste al giorno
export class Roads {
  constructor(db, ls) { this.db = db; this.ls = ls; this.mem = new Map(); this.busy = null; this.wait = 0; this.inc = []; this.incAt = 0; }
  async cell(id) {
    if (this.mem.has(id)) return this.mem.get(id);
    let c = await this.db.get('cells', id).catch(() => null);
    if (!c || Date.now() - c.at > TTL) {
      const n = await this.load(id).catch(e => { if (!c) throw e; return c; }); if (n !== c) this.db.put('cells', n).catch(() => { }); c = n;
    }
    this.mem.set(id, c); if (this.mem.size > 9) this.mem.delete(this.mem.keys().next().value); return c;
  }
  async load(id) {
    const d = new Date().toLocaleDateString('sv'), u = this.ls.get('ovp', {}); const n = u.d === d ? u.n : 0;
    if (n >= DAY || Date.now() < this.wait) throw new Error('attesa'); this.ls.set('ovp', { d, n: n + 1 });
    for (const h of HOSTS) try {
      const r = await fetch(h, { method: 'POST', body: new URLSearchParams({ data: query(id) }), signal: AbortSignal.timeout(25000) });
      if (r.ok) return parse(id, await r.json(), Date.now());
    } catch { }
    this.wait = Date.now() + 60000; throw new Error('rete');
  }
  // Carica la cella corrente e quella 1,5 km più avanti, una alla volta
  async follow(p, hdg) {
    if (this.busy) return; const h = hdg ?? 0, q = [cellId(p.la, p.lo)];
    if (hdg != null) q.push(cellId(p.la + Math.cos(h * RAD) * 1500 / 111195, p.lo + Math.sin(h * RAD) * 1500 / 111195 / Math.cos(p.la * RAD)));
    const id = q.find(i => !this.mem.has(i)); if (!id) return false;
    this.busy = this.cell(id).then(() => true, () => false).finally(() => this.busy = null); return this.busy;
  }
  cells() { return [...this.mem.values()]; }
  cams() { return this.cells().filter(c => !c.cc || c.cc === 'IT').flatMap(c => c.cams); } // all'estero gli avvisi autovelox restano spenti
  async traffic(p, key, force) { // riquadro di circa 30 km, ogni 3 minuti
    if (!key || !force && Date.now() - this.incAt < 180000) return false; this.incAt = Date.now();
    const a = .14, b = .19, u = new URLSearchParams({ key, bbox: [p.lo - b, p.la - a, p.lo + b, p.la + a].map(n => n.toFixed(4)).join(), language: 'it-IT', categoryFilter: Object.keys(KIND).join(), timeValidityFilter: 'present', fields: '{incidents{type,geometry{type,coordinates},properties{iconCategory,from,to,events{description}}}}' });
    const r = await fetch('https://api.tomtom.com/traffic/services/5/incidentDetails?' + u, { signal: AbortSignal.timeout(15000) });
    if (!r.ok) throw new Error(r.status === 401 || r.status === 403 ? 'chiave' : 'rete'); this.inc = parseInc(await r.json()); return true;
  }
}
