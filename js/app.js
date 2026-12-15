import * as g from './geo.js';
import * as db from './db.js';
import { Roads, match, ahead, cellId, pathLimit } from './road.js';

const VER = '3'; // come V in sw.js
const $ = s => document.querySelector(s), esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const ls = { get(k, d) { try { return JSON.parse(localStorage['scia.' + k]) ?? d; } catch { return d; } }, set(k, v) { try { localStorage['scia.' + k] = JSON.stringify(v); } catch { } } };
const nf = (x, d = 0) => x.toLocaleString('it-IT', { minimumFractionDigits: d, maximumFractionDigits: d });
const km = m => nf(m / 1000, m < 99950 ? 1 : 0), kmh = v => nf(v * 3.6);
const dur = s => { s = Math.round(s); const h = s / 3600 | 0, m = s % 3600 / 60 | 0; return h ? `${h}:${String(m).padStart(2, '0')} h` : `${m}:${String(s % 60).padStart(2, '0')}`; };
const lap = s => { const t = Math.round(s * 10), m = t / 600 | 0; return `${m}:${String((t % 600) / 10 | 0).padStart(2, '0')},${t % 10}`; };
const delta = s => `${s < 0 ? '−' : '+'}${nf(Math.abs(s), 1)} s`;
const day = t => new Date(t).toLocaleDateString('it-IT', { weekday: 'short', day: 'numeric', month: 'short', ...(new Date(t).getFullYear() !== new Date().getFullYear() && { year: 'numeric' }) });
const hm = t => new Date(t).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' });
const ic = { nav: '<path d="M12 3l7 17-7-4-7 4z"/>', list: '<circle cx="6" cy="19" r="2.5"/><circle cx="18" cy="5" r="2.5"/><path d="M8.5 19H16a3.5 3.5 0 000-7H8a3.5 3.5 0 010-7h7.500"/>', flag: '<path d="M5 21V4h13l-3 4.500 3 4.500H5"/>', car: '<path d="M3 16v-4l2-5h14l2 5v4z"/><circle cx="7.500" cy="17" r="2"/><circle cx="16.500" cy="17" r="2"/><path d="M4 12h16"/>', moto: '<circle cx="5" cy="16" r="3.500"/><circle cx="19" cy="16" r="3.500"/><path d="M5 16l4-6h6l4 6M9 10l3 6h3l1-9h-3"/>', back: '<path d="M15 5l-7 7 7 7"/>', loc: '<circle cx="12" cy="12" r="6"/><path d="M12 2v4M12 18v4M2 12h4M18 12h4"/>', edit: '<path d="M4 20h4L19 9l-4-4L4 16z"/>' };
const svg = n => `<svg class="i" viewBox="0 0 24 24" aria-hidden="true">${ic[n]}</svg>`;

let swr = null, S = { trips: [], segs: [], runs: [], vehs: [] }, view = { tab: 'drive' }, rec = null, last = null, follow = true, watch = null, cur = null;
const roads = new Roads(db, ls); let road = null;
const veh = id => S.vehs.find(v => v.id === id) || { name: 'Veicolo eliminato', type: 'auto' };
const curVeh = () => S.vehs.find(v => v.id === ls.get('veh')) || S.vehs[0];

/* ---------- finestre ---------- */
function toast(t, ms = 3500) { const e = $('#toast'); e.textContent = t; e.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => e.hidden = true, ms); }
function ask(title, text, acts) { // acts: [testo, valore, classe]
  return new Promise(ok => {
    const d = $('#dlg'); d.innerHTML = `<h2>${esc(title)}</h2>${text ? `<p class="mut">${esc(text)}</p>` : ''}<div class="acts">${acts.map(([l, , c], i) => `<button class="btn ${c || ''}" data-i="${i}">${esc(l)}</button>`).join('')}</div>`;
    let val = null; d.onclick = e => { const b = e.target.closest('[data-i]'); if (b) { val = acts[b.dataset.i][1]; d.close(); } }; d.onclose = () => ok(val); d.showModal();
  });
}
function form(title, fields, save = 'Salva', extra = '') { // fields: {id,label,hint,type,value,options}
  return new Promise(ok => {
    const d = $('#dlg');
    d.innerHTML = `<form method="dialog"><h2>${esc(title)}</h2>${fields.map(f => `<label class="f" data-f="${f.id}">${esc(f.label)}${f.hint ? `<small>${esc(f.hint)}</small>` : ''}${f.options ? `<select id="f-${f.id}">${f.options.map(([v, l]) => `<option value="${esc(v)}"${v === f.value ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select>` : `<input id="f-${f.id}" type="${f.type || 'text'}" value="${esc(f.value ?? '')}" ${f.type === 'number' ? `inputmode="decimal" step="any" min="${f.min ?? 0}"` : 'maxlength="60"'} ${f.req ? 'required' : ''} autocomplete="off">`}</label>`).join('')}
    <div class="acts"><button class="btn pri" value="ok">${esc(save)}</button>${extra ? `<button class="btn bad" type="button" data-x>${esc(extra)}</button>` : ''}<button class="btn" type="button" data-c>Annulla</button></div></form>`;
    let val = null; const F = d.querySelector('form');
    const vis = () => { const k = $('#f-kind'), l = d.querySelector('[data-f=limit]'); if (k && l) l.hidden = k.value !== 'strada'; }; F.onchange = vis; vis();
    F.onsubmit = () => { val = Object.fromEntries(fields.map(f => { const v = $('#f-' + f.id).value.trim(); return [f.id, f.type === 'number' ? (v === '' ? null : +v) : v]; })); };
    d.onclick = e => { if (e.target.closest('[data-c]')) d.close(); if (e.target.closest('[data-x]')) { val = 'extra'; d.close(); } }; d.onclose = () => ok(val); d.showModal();
  });
}
async function saveFile(name, text, type) {
  const f = new File([text], name, { type });
  if (/iPhone|iPad|Android/.test(navigator.userAgent) && navigator.canShare?.({ files: [f] })) { try { await navigator.share({ files: [f] }); return; } catch (e) { if (e.name === 'AbortError') return; } }
  const a = document.createElement('a'); a.href = URL.createObjectURL(f); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1e4);
}

/* ---------- mappa ---------- */
const mq = matchMedia('(prefers-color-scheme: dark)'), isDark = () => { const t = ls.get('theme', 'auto'); return t === 'auto' ? mq.matches : t === 'dark'; };
const styleUrl = () => `https://tiles.openfreemap.org/styles/${isDark() ? 'dark' : 'liberty'}`;
const blank = () => ({ version: 8, sources: {}, layers: [{ id: 'bg', type: 'background', paint: { 'background-color': isDark() ? '#0c1016' : '#e9ecef' } }] });
const FC = f => ({ type: 'FeatureCollection', features: f || [] }), data = { old: FC(), tail: FC(), hi: FC(), dots: FC(), warn: FC() };
let map = null, puck = null;
function applyTheme() { const t = ls.get('theme', 'auto'); if (t === 'auto') delete document.documentElement.dataset.theme; else document.documentElement.dataset.theme = t; }
function initMap() {
  const c = ls.get('pos', [7.68, 45.02]);
  try { map = new maplibregl.Map({ container: 'map', style: styleUrl(), center: c, zoom: ls.get('pos') ? 13 : 9, maxPitch: 60, attributionControl: { compact: true }, fadeDuration: 100 }); }
  catch { toast('La mappa non può essere disegnata su questo browser (serve WebGL)', 8000); return; }
  map.touchZoomRotate.enable(); let ok = false;
  map.on('style.load', () => { ok = true; addLayers(); });
  map.on('error', e => { if (!ok && !map.isStyleLoaded()) { ok = true; map.setStyle(blank()); toast('Mappa non raggiungibile: la registrazione funziona lo stesso'); } else console.warn(e.error?.message); });
  ['dragstart', 'zoomstart', 'rotatestart'].forEach(n => map.on(n, e => { if (e.originalEvent && follow) { follow = false; hud(); } }));
  map.on('click', e => { const f = map.getLayer('warn') && map.queryRenderedFeatures([[e.point.x - 18, e.point.y - 18], [e.point.x + 18, e.point.y + 18]], { layers: ['warn'] })[0]; if (f) toast(f.properties.t, 6000); });
  const el = document.createElement('div'); el.className = 'puck'; el.innerHTML = '<svg viewBox="0 0 46 46"><circle cx="23" cy="23" r="21" fill="#fff"/><path d="M23 8l11 27-11-6-11 6z" fill="#0a4fa8"/></svg>';
  puck = new maplibregl.Marker({ element: el, rotationAlignment: 'map', pitchAlignment: 'map' });
}
const badge = (c, p) => `<svg xmlns="http://www.w3.org/2000/svg" width="72" height="72" viewBox="0 0 36 36"><circle cx="18" cy="18" r="16" fill="${c}" stroke="#fff" stroke-width="3"/><g fill="none" stroke="#fff" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round">${p}</g></svg>`;
const BADGES = { cam: badge('#141821', '<path d="M10 14h11v8H10zM21 17l5-2.500v7L21 19M15 22v4"/>'), inc: badge('#c4162f', '<path d="M18 10v9M18 25v.1"/>'), lav: badge('#d96500', '<path d="M18 10l5 14h-10zM11 25h14M15.500 18h5"/>'), stop: badge('#c4162f', '<path d="M11 18h14"/>') };
function addBadges() { for (const k in BADGES) { const i = new Image(72, 72); i.onload = () => { if (!map.hasImage(k)) map.addImage(k, i, { pixelRatio: 2 }); }; i.src = 'data:image/svg+xml,' + encodeURIComponent(BADGES[k]); } }
function addLayers() {
  addBadges();
  const ls0 = map.getStyle().layers;
  for (const l of ls0) if (l.type === 'symbol' && /name/.test(JSON.stringify(l.layout?.['text-field'] || ''))) try { map.setLayoutProperty(l.id, 'text-field', ['coalesce', ['get', 'name:it'], ['get', 'name']]); } catch { }
  const before = ls0.find((l, i) => l.type === 'symbol' && !ls0.slice(i).some(x => x.type === 'line'))?.id;
  for (const k in data) if (!map.getSource(k)) map.addSource(k, { type: 'geojson', data: data[k], tolerance: .2 });
  const w = (a, b, c) => ['interpolate', ['linear'], ['zoom'], 8, a, 14, b, 18, c], j = { 'line-cap': 'round', 'line-join': 'round' };
  const add = l => map.getLayer(l.id) || map.addLayer(l, before);
  add({ id: 'hi', type: 'line', source: 'hi', layout: j, paint: { 'line-color': '#ffc400', 'line-width': w(9, 17, 34) } });
  for (const s of ['old', 'tail']) add({ id: s + 'c', type: 'line', source: s, layout: j, paint: { 'line-color': isDark() ? '#05080d' : '#fff', 'line-width': w(5, 11, 24) } });
  for (const s of ['old', 'tail']) {
    add({ id: s, type: 'line', source: s, filter: ['==', ['get', 'g'], 0], layout: j, paint: { 'line-color': ['get', 'c'], 'line-width': w(3, 7, 16) } });
    add({ id: s + 'g', type: 'line', source: s, filter: ['==', ['get', 'g'], 1], layout: j, paint: { 'line-color': ['get', 'c'], 'line-width': w(2, 4, 8), 'line-dasharray': [1, 2] } });
  }
  if (!map.getLayer('dots')) map.addLayer({ id: 'dots', type: 'circle', source: 'dots', paint: { 'circle-radius': 7, 'circle-color': ['get', 'c'], 'circle-stroke-color': '#fff', 'circle-stroke-width': 3 } });
  if (!map.getLayer('warn')) map.addLayer({ id: 'warn', type: 'symbol', source: 'warn', minzoom: 9, layout: { 'icon-image': ['get', 'ic'], 'icon-allow-overlap': true, 'icon-size': ['interpolate', ['linear'], ['zoom'], 9, .6, 15, 1] } });
}
function draw(k, f) { data[k] = f || FC(); map?.getSource(k)?.setData(data[k]); }
const clearMap = () => { Object.keys(data).forEach(k => draw(k)); if (view.tab === 'drive') drawWarn(); };
const camsOn = () => ls.get('cams', true) ? roads.cams() : [];
function drawWarn() {
  const pt = (x, ic, t) => ({ type: 'Feature', properties: { ic, t }, geometry: { type: 'Point', coordinates: [x.lo, x.la] } });
  draw('warn', FC([...camsOn().map(c => pt(c, 'cam', `Autovelox${c.lim ? `, limite ${c.lim} km/h` : ''}`)), ...roads.inc.map(i => pt(i, i.ic, i.txt ? `${i.t}: ${i.txt}` : i.t))]));
}
// Limite, autovelox e traffico attorno alla posizione
function lookRoad(p) {
  const h = p.v > 2 ? cur : null, go = r => r && view.tab === 'drive' && drawWarn();
  if (h != null || !road) road = match(roads.cells(), p, h, road?.way.id);
  roads.follow(p, h)?.then(go); const key = ls.get('tt');
  if (key) roads.traffic(p, key).then(go).catch(e => { if (e.message === 'chiave' && !lookRoad.w) { lookRoad.w = 1; toast('La chiave TomTom non è valida: controllala in Garage', 6000); } });
}
const metri = d => d < 1000 ? `${Math.max(0, Math.round(d / 50) * 50)} m` : `${nf(d / 1000, 1)} km`;
function warning() { // l'avviso più vicino davanti a te
  if (!last || cur == null || last.v < 2) return null;
  const c = ahead(camsOn(), last, cur, 700, road?.way.n), i = ahead(roads.inc, last, cur, 1500);
  if (c && (!i || c.d < i.d)) return { t: 'Autovelox', d: c.d, s: c.x.lim ? `Limite ${c.x.lim} km/h` : 'Controlla il limite' };
  return i && { t: i.x.t, d: i.d, s: i.x.txt };
}
const dot = (p, c) => ({ type: 'Feature', properties: { c }, geometry: { type: 'Point', coordinates: [p.lo, p.la] } });
const pathLine = p => FC([{ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: p.map(x => [x.lo, x.la]) } }]);
function fit(pts) {
  if (!map || !pts.length) return; const b = new maplibregl.LngLatBounds(); pts.forEach(p => b.extend([p.lo, p.la]));
  const W = innerWidth >= 700, H = innerHeight;
  map.fitBounds(b, { padding: W ? { left: 450, top: 50, right: 50, bottom: 50 } : { top: 70, bottom: H * .6 - 30, left: 36, right: 36 }, pitch: 0, bearing: 0, maxZoom: 16, duration: 600 });
}
let anim = 0, shown = null;
function movePuck(p, ms) {
  if (!map) return; const to = { la: p.la, lo: p.lo }, from = shown || to, t0 = performance.now(); cancelAnimationFrame(anim);
  if (!shown) puck.setLngLat([p.lo, p.la]).addTo(map);
  const step = n => { const k = ms ? Math.min(1, (n - t0) / ms) : 1; shown = { la: from.la + (to.la - from.la) * k, lo: from.lo + (to.lo - from.lo) * k }; puck.setLngLat([shown.lo, shown.la]); if (k < 1) anim = requestAnimationFrame(step); }; step(t0);
  if (cur != null) puck.setRotation(cur);
  if (view.tab !== 'drive' || !follow) return;
  const v = (p.v || 0) * 3.6, z = v < 35 ? 17 : v < 65 ? 16.3 : v < 95 ? 15.5 : 14.8;
  map.easeTo(rec ? { center: [p.lo, p.la], zoom: z, pitch: 50, bearing: cur ?? map.getBearing(), offset: [0, innerHeight * .18], duration: ms || 600, easing: x => x } : { center: [p.lo, p.la], zoom: Math.max(15, map.getZoom()), pitch: 0, duration: 600 });
}

/* ---------- GPS e registrazione ---------- */
let wl = null;
async function wake(on) { try { if (on && !document.hidden) wl = await navigator.wakeLock?.request('screen'); else if (!on) { await wl?.release(); wl = null; } } catch { } }
document.addEventListener('visibilitychange', () => { if (rec) { if (document.hidden) saveLive(); else wake(true); } });
function gps() {
  if (watch != null) return; if (!navigator.geolocation) return toast('Questo browser non ha la posizione');
  watch = navigator.geolocation.watchPosition(onFix, e => {
    if (e.code === 1) { navigator.geolocation.clearWatch(watch); watch = null; toast('Posizione negata: attivala per questo sito nelle impostazioni del telefono', 7000); } else toast('Segnale GPS assente, riprovo…');
  }, { enableHighAccuracy: true, maximumAge: 0, timeout: 20000 });
}
function onFix(q) {
  const c = q.coords, now = Date.now(), f = { t: Math.abs(q.timestamp - now) > 60000 ? now : Math.round(q.timestamp), la: c.latitude, lo: c.longitude, v: c.speed, al: c.altitude, h: c.speed > 1.5 ? c.heading : null, ac: c.accuracy };
  const p0 = last, p = g.accept(p0, f); if (!p) return; last = p;
  if (p.h != null) cur = p.h; else if (p0 && p.v > 2 && g.dist(p0, p) > 3) cur = g.bearing(p0, p);
  lookRoad(p); if (rec && !rec.paused) addPoint(p);
  movePuck(p, p0 && p.t - p0.t < 3000 ? 1000 : 0);
  if (!rec && now - (onFix.s || 0) > 1e4) { onFix.s = now; ls.set('pos', [p.lo, p.la]); }
}
function newRec(t0, vehId, pts = []) {
  rec = { t0, vehId, pts: [], froz: 1, dist: 0, moving: 0, max: 0, saved: 0, paused: false, ms: S.segs.map(s => ({ m: new g.Matcher(s), best: best(s.id, vehId) })) };
  pts.forEach(p => addPoint(p, true)); document.body.classList.add('run'); follow = true; wake(true); clearInterval(newRec.i); newRec.i = setInterval(tick, 1000); clearMap(); redraw(true); go({ tab: 'drive' });
}
const TOP = 130;
function redraw(all) {
  const n = rec.pts.length; if (all || n - rec.froz > 60) { draw('old', g.lines(rec.pts, TOP)); rec.froz = n; }
  draw('tail', g.lines(rec.pts, TOP, rec.froz));
}
function addPoint(p, quiet) {
  const r = rec, a = r.pts[r.pts.length - 1];
  if (a && p.t <= a.t) return; r.pts.push(p);
  if (a) { const d = g.dist(a, p), dt = (p.t - a.t) / 1000; r.dist += d; if (d / dt > .7) r.moving += dt; r.max = Math.max(r.max, Math.min(a.v, p.v)); }
  for (const x of r.ms) { const w = x.m.feed(p); if (w && !quiet && x.m.seg.kind === 'pista') { const b = x.best; toast(`${x.m.seg.name}: ${lap(w.time)}${b ? ` (${delta(w.time - b.time)})` : ''}`, 6000); if (!b || w.time < b.time) x.best = w; } }
  if (quiet) return; redraw(); tick(); if (r.pts.length % 10 === 0) saveLive();
}
function saveLive() { // copia di sicurezza a blocchi, se l'app viene chiusa
  if (!rec) return; const N = 120, ops = []; for (let i = rec.saved / N | 0; i * N < rec.pts.length; i++) ops.push(['live', 'put', { id: i, t0: rec.t0, vehId: rec.vehId, pts: rec.pts.slice(i * N, (i + 1) * N) }]);
  const n = rec.pts.length; if (ops.length) db.write(ops).then(() => { if (rec) rec.saved = n; }).catch(() => toast('Memoria del telefono piena: il giro potrebbe non salvarsi', 8000));
}
function tick() {
  if (!rec) return; const e = $('#v'); if (!e) return; const stale = !last || Date.now() - last.t > 8000, v = last && !stale ? last.v : 0;
  e.textContent = last && (!stale || last.v === 0) ? Math.round(v * 3.6) : '–'; $('.spd').style.setProperty('--c', g.color(v * 3.6 / TOP));
  $('#k').textContent = km(rec.dist); $('#t').textContent = dur(Math.max(0, Date.now() - rec.t0) / 1000); $('#m').textContent = rec.moving > 5 ? kmh(rec.dist / rec.moving) : '–';
  const lim = !stale && road?.lim, L = $('#lim'); L.hidden = !lim; L.textContent = lim || ''; $('.spd').classList.toggle('over', !!lim && v * 3.6 > lim + g.TOL);
  const w = stale ? null : warning(), A = $('#al'); A.hidden = !w; if (w) { $('#at').textContent = `${w.t} tra ${metri(w.d)}`; $('#as').textContent = w.s; }
  const x = rec.ms.find(x => x.m.run), box = $('#seg'); box.hidden = !x || !last; if (!x || !last) return;
  const r = x.m.run, s = x.m.seg, el = Math.max(0, last.t - r.t0) / 1000;
  if (s.kind === 'pista') { $('#sn').textContent = s.name; $('#sv').textContent = x.best?.split ? delta(el - g.timeAt(x.best.split, r.s) / 1000) : lap(el); $('#st').textContent = x.best ? 'sul tuo record' : 'primo giro'; }
  else { $('#sn').textContent = 'Nel tratto'; $('#sv').textContent = s.name; $('#st').textContent = `Limite ${s.limit} km/h. Il risultato lo trovi a fine giro.`; }
}
async function start() {
  if (!ls.get('seen')) { if (!await ask('Prima di partire', 'Metti il telefono nel supporto e avvia da fermo. Tieni l\'app aperta e lo schermo acceso: se blocchi il telefono o passi a un\'altra app, la registrazione si interrompe finché non torni qui.', [['Ho capito, parti', 1, 'pri'], ['Annulla', null]])) return; ls.set('seen', 1); }
  gps(); last = null; road = null; await db.write([['live', 'clear']]); newRec(Date.now(), curVeh().id);
}
async function stop() {
  rec.paused = true; const a = await ask('Giro in pausa', `${km(rec.dist)} km registrati`, [['Termina e salva', 'end', 'pri'], ['Riprendi', 'go'], ['Scarta il giro', 'del', 'bad']]);
  if (a === 'end') return finish(); if (a === 'del' && await ask('Scartare questo giro?', 'I dati registrati andranno persi.', [['Scarta', 1, 'bad'], ['Torna indietro', null]])) { endRec(); return go({ tab: 'drive' }); }
  rec.paused = false;
}
function endRec() { rec = null; clearInterval(newRec.i); wake(false); document.body.classList.remove('run'); clearMap(); db.write([['live', 'clear']]); }
async function finish() {
  const { pts, vehId } = rec; if (pts.length < 10 || rec.dist < 100) { endRec(); toast('Giro troppo corto, non salvato'); return go({ tab: 'drive' }); }
  try { const t = await saveTrip(pts, vehId); endRec(); go({ tab: 'trips', id: t.id }); } catch { saveLive(); toast('Salvataggio non riuscito: libera spazio e riprova', 8000); }
}
function tripName(t) { const d = new Date(t), h = d.getHours(), w = d.toLocaleDateString('it-IT', { weekday: 'long' }); return w[0].toUpperCase() + w.slice(1) + (h < 5 ? ' notte' : h < 13 ? ' mattina' : h < 18 ? ' pomeriggio' : ' sera'); }
function thumb(pts) { const k = Math.max(1, Math.ceil(pts.length / 40)); return pts.filter((_, i) => i % k === 0 || i === pts.length - 1).map(p => [p.lo, p.la]); }
async function saveTrip(pts, vehId, name) {
  const t = { id: uid(), name: name || tripName(pts[0].t), vehId, t0: pts[0].t, t1: pts[pts.length - 1].t, st: g.stats(pts), th: thumb(pts) };
  const runs = S.segs.flatMap(s => g.scan(s, pts).map(r => ({ ...r, id: uid(), segId: s.id, tripId: t.id, vehId })));
  await db.write([['trips', 'put', t], ['tracks', 'put', { id: t.id, pts }], ...runs.map(r => ['runs', 'put', r])]); S.trips.push(t); S.runs.push(...runs); return t;
}
async function rescan(seg) {
  const runs = []; for (const t of S.trips) { const k = await db.get('tracks', t.id); if (k) runs.push(...g.scan(seg, k.pts).map(r => ({ ...r, id: uid(), segId: seg.id, tripId: t.id, vehId: t.vehId }))); }
  const old = S.runs.filter(r => r.segId === seg.id); await db.write([['segs', 'put', seg], ...old.map(r => ['runs', 'delete', r.id]), ...runs.map(r => ['runs', 'put', r])]);
  S.runs = S.runs.filter(r => r.segId !== seg.id).concat(runs); S.segs = S.segs.filter(s => s.id !== seg.id).concat(seg);
}
// Il record è per veicolo: auto e moto non si confrontano tra loro
const best = (segId, vehId) => S.runs.filter(r => r.segId === segId && r.valid && (!vehId || r.vehId === vehId)).sort((a, b) => a.time - b.time)[0];

/* ---------- schermate ---------- */
function go(v) { view = v; if (!rec && v.tab !== 'drive') shown = (puck?.remove(), null); render(); }
async function render() {
  $('#nav').innerHTML = [['drive', 'nav', 'Guida'], ['trips', 'list', 'Giri'], ['segs', 'flag', 'Tratti'], ['garage', 'car', 'Garage']].map(([k, i, l]) => `<button data-tab="${k}"${view.tab === k ? ' aria-current="page"' : ''}>${svg(i)}${l}</button>`).join('');
  const P = $('#panel'), v = view; P.hidden = v.tab === 'drive'; P.classList.toggle('half', !!v.id); P.scrollTop = 0; document.body.classList.toggle('side', v.tab !== 'drive'); hud();
  if (v.tab === 'drive') { if (!rec) { clearMap(); if (last) movePuck(last, 0); } return; }
  clearMap();
  if (v.tab === 'trips') v.id ? await tripView(P, v) : tripsView(P);
  if (v.tab === 'segs') v.id ? await segView(P, v) : segsView(P);
  if (v.tab === 'garage') garageView(P);
}
function hud() {
  const H = $('#hud');
  if (view.tab !== 'drive') { H.innerHTML = view.id ? '<div class="leg float" id="leg" hidden></div>' : ''; return; }
  const loc = `<button class="loc float" data-a="loc" aria-label="Centra sulla mia posizione"${rec && follow ? ' hidden' : ''}>${svg('loc')}</button>`;
  if (rec) { if ($('#v')) { $('.loc').hidden = follow; return; }
    H.innerHTML = `<div class="tops"><div class="top al" id="al" role="alert" hidden><b id="at"></b><span id="as"></span></div><div class="top" id="seg" hidden><span id="sn"></span><b id="sv"></b><span id="st"></span></div></div>${loc}<div class="lim" id="lim" aria-label="Limite di velocità" hidden></div><div class="spd float"><b id="v">–</b><span>km/h</span></div>
    <div class="bar"><div><b id="k">0,0</b><small>km</small></div><div><b id="t">0:00</b><small>tempo</small></div><div><b id="m">–</b><small>media km/h</small></div><button class="btn pri" data-a="stop">Stop</button></div>`; return tick(); }
  const c = curVeh();
  H.innerHTML = `${loc}<div class="start float">${S.vehs.length > 1 ? `<div class="seg" role="group" aria-label="Veicolo">${S.vehs.map(v => `<button data-veh="${v.id}" aria-pressed="${v.id === c.id}">${svg(v.type === 'moto' ? 'moto' : 'car')}${esc(v.name)}</button>`).join('')}</div>` : ''}<button class="btn pri go" data-a="start">Parti</button></div>`;
}
function mini(th) {
  const x = th.map(p => p[0] * Math.cos(th[0][1] * Math.PI / 180)), y = th.map(p => -p[1]), a = Math.min(...x), b = Math.max(...x), c = Math.min(...y), d = Math.max(...y), k = Math.min(44 / (b - a || 1e-6), 32 / (d - c || 1e-6));
  return `<svg class="th" viewBox="0 0 56 44" aria-hidden="true"><polyline fill="none" stroke="var(--blu)" stroke-width="2.500" stroke-linejoin="round" stroke-linecap="round" points="${x.map((v, i) => `${(28 + (v - (a + b) / 2) * k).toFixed(1)},${(22 + (y[i] - (c + d) / 2) * k).toFixed(1)}`).join(' ')}"/></svg>`;
}
function tripsView(P) {
  const T = [...S.trips].sort((a, b) => b.t0 - a.t0), f = view.f, L = T.filter(t => !f || t.vehId === f);
  if (!T.length) { P.innerHTML = `<h1>Giri</h1><div class="empty"><h2>Nessun giro ancora</h2><p>Registra il primo dalla schermata Guida, oppure importa un file GPX da un'altra app.</p><div class="row wrap"><button class="btn pri" data-tab="drive">Vai alla guida</button><button class="btn" data-a="gpx">Importa GPX</button></div></div>`; return; }
  const n = new Date(), ms = [5, 4, 3, 2, 1, 0].map(i => new Date(n.getFullYear(), n.getMonth() - i, 1)).map(d => ({ l: d.toLocaleDateString('it-IT', { month: 'short' }), k: L.filter(t => { const x = new Date(t.t0); return x.getMonth() === d.getMonth() && x.getFullYear() === d.getFullYear(); }).reduce((s, t) => s + t.st.dist, 0) })), mx = Math.max(...ms.map(m => m.k), 1);
  P.innerHTML = `<div class="row"><h1 class="g">Giri</h1><button class="btn" data-a="gpx">Importa GPX</button></div>
  <div class="big"><div><b>${km(L.reduce((s, t) => s + t.st.dist, 0))}</b><small>km totali</small></div><div><b>${nf(L.reduce((s, t) => s + t.st.moving, 0) / 3600, 1)}</b><small>ore di guida</small></div><div><b>${L.length}</b><small>giri</small></div></div>
  <div class="bars" aria-label="Chilometri per mese">${ms.map(m => `<div>${m.k ? nf(m.k / 1000) : ''}<i style="height:${m.k / mx * 56}px"></i>${esc(m.l)}</div>`).join('')}</div>
  ${S.vehs.length > 1 ? `<div class="seg" role="group" aria-label="Filtra per veicolo"><button data-f="" aria-pressed="${!f}">Tutti</button>${S.vehs.map(v => `<button data-f="${v.id}" aria-pressed="${f === v.id}">${esc(v.name)}</button>`).join('')}</div>` : ''}
  <ul class="list">${L.map(t => `<li><button class="it" data-trip="${t.id}">${mini(t.th)}<span class="g"><strong>${esc(t.name)}</strong><small>${day(t.t0)}, ${hm(t.t0)}, ${esc(veh(t.vehId).name)}, ${dur(t.st.time)}</small></span><b>${km(t.st.dist)} km</b></button></li>`).join('')}</ul>`;
}
function legend(top) { const e = $('#leg'); if (!e) return; e.hidden = false; e.innerHTML = `<i style="background:linear-gradient(90deg,${g.RAMP.map(([f, c]) => `${c} ${f * 100}%`)})"></i><div><span>0</span><span>${top / 2}</span><span>${top} km/h</span></div>`; }
function chart(el, s, top, onX) {
  const W = el.clientWidth || 360, H = 130, L = 30, B = 108, D = s.d[s.d.length - 1] || 1, X = d => L + d / D * (W - L - 4), Y = v => B - Math.min(1, v * 3.6 / top) * (B - 8), k = Math.max(1, s.d.length / W | 0);
  const pt = []; for (let i = 0; i < s.d.length; i += k) pt.push(`${X(s.d[i]).toFixed(1)},${Y(s.v[i]).toFixed(1)}`);
  el.setAttribute('viewBox', `0 0 ${W} ${H}`);
  el.innerHTML = `<defs><linearGradient id="sg" gradientUnits="userSpaceOnUse" x1="0" x2="0" y1="${B}" y2="8">${g.RAMP.map(([f, c]) => `<stop offset="${f}" stop-color="${c}"/>`).join('')}</linearGradient></defs>${[0, top / 2, top].map(v => `<line x1="${L}" x2="${W}" y1="${Y(v / 3.6)}" y2="${Y(v / 3.6)}" stroke="var(--rule)"/><text x="0" y="${Y(v / 3.6) + 4}">${v}</text>`).join('')}<polygon points="${X(0)},${B} ${pt.join(' ')} ${X(D)},${B}" fill="url(#sg)" opacity=".22"/><polyline points="${pt.join(' ')}" fill="none" stroke="url(#sg)" stroke-width="2.500" stroke-linejoin="round"/><text x="${L}" y="126">0 km</text><text x="${W - 4}" y="126" text-anchor="end">${km(D)} km</text><line id="cx" y1="4" y2="${B}" stroke="var(--ink)" stroke-width="1.500" visibility="hidden"/>`;
  if (onX) el.onpointermove = el.onpointerdown = e => { const d = (e.clientX - el.getBoundingClientRect().left - L) / (W - L - 4) * D; const i = at(s.d, d), c = el.querySelector('#cx'); c.setAttribute('x1', X(s.d[i])); c.setAttribute('x2', X(s.d[i])); c.setAttribute('visibility', 'visible'); onX(i); };
}
const at = (d, x) => { let a = 0, b = d.length - 1; while (a < b) { const m = a + b >> 1; d[m] < x ? a = m + 1 : b = m; } return a; };
const head = (t, sub, edit) => `<div class="row"><button class="ic" data-a="back" aria-label="Indietro">${svg('back')}</button><div class="g"><h2>${esc(t)}</h2><small>${sub}</small></div><button class="ic" data-a="${edit}" aria-label="Modifica">${svg('edit')}</button></div>`;
const kv = a => `<div class="kv">${a.map(([k, v, u]) => `<div><span>${k}</span><b>${v}${u ? `<em>${u}</em>` : ''}</b></div>`).join('')}</div>`;
function verdict(r) { // esito di un passaggio
  const s = S.segs.find(s => s.id === r.segId); if (!r.valid) return `<span class="tag">Oltre il limite (${s.limit}), non vale</span>`;
  const b = best(r.segId, r.vehId); return b.id === r.id ? `<span class="tag r">Record ${esc(veh(r.vehId).name)}</span>` : `<span class="tag">${delta(r.time - b.time)} dal record</span>`;
}
async function tripView(P, v) {
  const t = S.trips.find(x => x.id === v.id), k = await db.get('tracks', v.id); if (view !== v) return; if (!t || !k) return go({ tab: 'trips' });
  const pts = k.pts, s = g.series(pts), st = t.st, w = veh(t.vehId), top = Math.max(50, Math.ceil(st.max * 3.6 / 10) * 10), runs = S.runs.filter(r => r.tripId === t.id).sort((a, b) => a.t0 - b.t0);
  v.ctx = { t, pts, s, top }; draw('old', g.lines(pts, top, 1, s.v)); draw('dots', FC([dot(pts[0], '#0a7a4b'), dot(pts[pts.length - 1], '#141821')])); legend(top); fit(pts);
  if (v.cut) return cutView(P, v);
  const mb = Math.max(...st.bands, 1), lt = w.l100 ? st.dist / 1e5 * w.l100 : 0;
  P.innerHTML = head(t.name, `${day(t.t0)}, ${hm(t.t0)}–${hm(t.t1)}, ${esc(w.name)}`, 'edit-trip') + `
  <div class="big"><div><b>${km(st.dist)}<em>km</em></b><small>distanza</small></div><div><b>${dur(st.moving)}</b><small>in movimento</small></div><div><b>${kmh(st.avg)}<em>km/h</em></b><small>media</small></div></div>
  ${st.gaps ? `<p class="mut">${st.gaps === 1 ? 'Un\'interruzione' : st.gaps + ' interruzioni'} del GPS, tratteggiate in grigio sulla mappa.</p>` : ''}
  ${runs.length ? `<section class="sec"><h2>Tratti percorsi</h2><ul class="list">${runs.map(r => `<li><button class="it" data-seg="${r.segId}"><span class="g"><strong>${esc(S.segs.find(s => s.id === r.segId)?.name)}</strong>${verdict(r)}</span><b>${lap(r.time)}</b></button></li>`).join('')}</ul></section>` : ''}
  <section class="sec"><div class="row"><h2 class="g">Velocità</h2><span id="rd" class="mut">tocca il grafico</span></div><svg class="ch" id="ch" role="img" aria-label="Velocità lungo il percorso"></svg>
  <button class="btn pri wide" data-a="cut" style="margin-top:10px">${svg('flag')}Salva un tratto di questa strada</button></section>
  <section class="sec"><h2>Statistiche</h2>${kv([['Velocità max', kmh(st.max), 'km/h'], ['Media con soste', kmh(st.avgAll), 'km/h'], ['Durata totale', dur(st.time)], ['Soste', dur(st.time - st.moving)], ['Dislivello +', nf(st.up), 'm'], ['Dislivello −', nf(st.down), 'm'], ['Accelerazione', nf(st.acc, 2), 'g'], ['Frenata', nf(st.brk, 2), 'g'], ...(w.type === 'moto' ? [['Piega stimata', nf(st.lean), '°']] : [['Laterale stimata', nf(st.lat, 2), 'g']]), ['Curve', st.curves], ['Fluidità', st.smooth, '/100'], ...(lt ? [[w.price ? 'Carburante' : 'Consumo stimato', w.price ? nf(lt * w.price, 2) : nf(lt, 1), w.price ? '€' : 'l']] : [])])}</section>
  <section class="sec"><h2>Chilometri per fascia di velocità</h2><div class="hb">${st.bands.map((b, i) => b < 50 ? '' : `<span>${g.BANDS[i]}${i < 6 ? '–' + g.BANDS[i + 1] : '+'}</span><i style="width:${b / mb * 100}%;background:${g.color((g.BANDS[i] + 15) / top)}"></i><b>${km(b)} km</b>`).join('')}</div></section>
  <div class="row sec wrap"><button class="btn g" data-a="gpx-out">Esporta GPX</button><button class="btn g bad" data-a="del-trip">Elimina giro</button></div>`;
  chart($('#ch'), s, top, i => { $('#rd').textContent = `${kmh(s.v[i])} km/h a ${km(s.d[i])} km`; draw('dots', FC([dot(pts[i], '#141821')])); });
}
function cutView(P, v) {
  const { pts, s, top } = v.ctx, D = s.d[s.d.length - 1];
  P.innerHTML = `${head('Nuovo tratto', 'Trascina i due cursori su partenza e arrivo', 'cut-x').replace(/<button class="ic" data-a="cut-x".*?<\/button>/s, '')}<svg class="ch" id="ch" aria-hidden="true"></svg><div class="rg" style="margin-left:22px"><input type="range" id="r0" min="0" max="1000" value="250" aria-label="Partenza"><input type="range" id="r1" min="0" max="1000" value="750" aria-label="Arrivo"></div><p class="row"><b class="g" id="cl"></b></p><button class="btn pri wide" data-a="cut-save" style="margin-top:12px">Continua</button>`;
  chart($('#ch'), s, top);
  const upd = () => { const a = +$('#r0').value, b = +$('#r1').value; v.i0 = Math.max(1, at(s.d, Math.min(a, b) / 1000 * D)); v.i1 = Math.max(v.i0 + 1, Math.min(pts.length - 1, at(s.d, Math.max(a, b) / 1000 * D))); $('#cl').textContent = `Lunghezza ${km(s.d[v.i1] - s.d[v.i0])} km`; draw('hi', pathLine(pts.slice(v.i0, v.i1 + 1))); draw('dots', FC([dot(pts[v.i0], '#0a7a4b'), dot(pts[v.i1], '#141821')])); };
  $('#r0').oninput = $('#r1').oninput = upd; upd();
}
const segFields = (s, sug) => [{ id: 'name', label: 'Nome', value: s?.name, req: true }, { id: 'kind', label: 'Dove si trova', value: s?.kind || 'strada', options: [['strada', 'Strada aperta al traffico'], ['pista', 'Pista o strada chiusa']] }, { id: 'limit', label: 'Limite di velocità (km/h)', hint: `${sug ? 'Proposto dalla mappa, controlla i cartelli. ' : ''}I passaggi oltre il limite non valgono per il record`, type: 'number', min: 10, value: s?.limit || sug || 50, req: true }];
async function saveCut() {
  const v = view, { pts } = v.ctx, path = g.makePath(pts, v.i0, v.i1); if (path.length < 4 || g.pathLen(path) < 300) return toast('Il tratto deve essere lungo almeno 300 m');
  const ids = [...new Set(path.map(p => cellId(p.la, p.lo)))].slice(0, 6); toast('Cerco il limite di velocità…', 6000);
  const cells = await Promise.race([Promise.all(ids.map(i => roads.cell(i).catch(() => null))), new Promise(r => setTimeout(r, 6000, []))]); $('#toast').hidden = true; if (view !== v) return;
  const f = await form('Salva il tratto', segFields(null, pathLimit(cells.filter(Boolean), path))); if (!f) return;
  const seg = { id: uid(), name: f.name || 'Tratto', kind: f.kind, limit: f.limit || 50, path, len: g.pathLen(path), th: thumb(path), made: Date.now() };
  await rescan(seg); go({ tab: 'segs', id: seg.id }); const n = S.runs.filter(r => r.segId === seg.id).length; toast(n > 1 ? `Trovati ${n} passaggi nei tuoi giri` : 'Tratto salvato');
}
function segsView(P) {
  P.innerHTML = `<h1>Tratti</h1>` + (S.segs.length ? `<ul class="list">${[...S.segs].sort((a, b) => b.made - a.made).map(s => { const n = S.runs.filter(r => r.segId === s.id).length, b = best(s.id); return `<li><button class="it" data-seg="${s.id}">${mini(s.th)}<span class="g"><strong>${esc(s.name)}</strong><small>${km(s.len)} km, ${s.kind === 'pista' ? 'pista' : `limite ${s.limit}`}, ${n} ${n === 1 ? 'passaggio' : 'passaggi'}</small></span><b>${b ? lap(b.time) : '–'}</b></button></li>`; }).join('')}</ul>`
    : `<div class="empty"><h2>Nessun tratto salvato</h2><p>Apri un giro e scegli «Salva un tratto di questa strada». Da lì in poi ogni passaggio viene riconosciuto e cronometrato da solo, anche nei giri già registrati.</p><button class="btn pri" data-tab="trips">Vai ai giri</button></div>`);
}
async function segView(P, v) {
  const s = S.segs.find(x => x.id === v.id); if (!s) return go({ tab: 'segs' });
  const R = S.runs.filter(r => r.segId === s.id && (!v.f || r.vehId === v.f)), used = [...new Set(S.runs.filter(r => r.segId === s.id).map(r => r.vehId))], ok = R.filter(r => r.valid).sort((a, b) => a.time - b.time), sm = [...R].sort((a, b) => b.smooth - a.smooth)[0];
  draw('hi', pathLine(s.path)); draw('dots', FC([dot(s.path[0], '#0a7a4b'), dot(s.path[s.path.length - 1], '#141821')])); fit(s.path);
  P.innerHTML = head(s.name, `${km(s.len)} km, ${s.kind === 'pista' ? 'pista o strada chiusa' : `strada, limite ${s.limit} km/h`}`, 'edit-seg') + `
  <div class="big"><div><b>${ok[0] ? lap(ok[0].time) : '–'}</b><small>record</small></div><div><b>${ok[0] ? kmh(ok[0].avg) : '–'}<em>km/h</em></b><small>media record</small></div><div><b>${sm ? sm.smooth : '–'}<em>/100</em></b><small>miglior fluidità</small></div></div>
  ${used.length > 1 ? `<div class="seg" role="group" aria-label="Filtra per veicolo"><button data-f="" aria-pressed="${!v.f}">Tutti</button>${used.map(i => `<button data-f="${i}" aria-pressed="${v.f === i}">${esc(veh(i).name)}</button>`).join('')}</div>` : ''}
  <section class="sec"><h2>Classifica dei passaggi</h2><ul class="list">${[...ok, ...R.filter(r => !r.valid).sort((a, b) => a.time - b.time)].map(r => `<li><button class="it" data-trip="${r.tripId}"><span class="g"><strong>${day(r.t0)}, ${hm(r.t0)}</strong><small>${esc(veh(r.vehId).name)}, max ${kmh(r.max)} km/h, fluidità ${r.smooth}${veh(r.vehId).type === 'moto' ? `, piega ${nf(r.lean)}°` : ''}</small><br>${verdict(r)}</span><b>${lap(r.time)}</b></button></li>`).join('') || '<li class="empty mut">Nessun passaggio completo.</li>'}</ul></section>
  <button class="btn wide bad sec" data-a="del-seg">Elimina tratto</button>`;
}
function garageView(P) {
  const th = ls.get('theme', 'auto');
  P.innerHTML = `<h1>Garage</h1><ul class="list">${S.vehs.map(v => { const T = S.trips.filter(t => t.vehId === v.id); return `<li><button class="it" data-ev="${v.id}"><span class="ic">${svg(v.type === 'moto' ? 'moto' : 'car')}</span><span class="g"><strong>${esc(v.name)}</strong><small>${T.length} ${T.length === 1 ? 'giro' : 'giri'}${v.l100 ? `, ${nf(v.l100, 1)} l/100 km` : ''}</small></span><b>${km(T.reduce((s, t) => s + t.st.dist, 0))} km</b></button></li>`; }).join('')}</ul><button class="btn wide" data-a="add-veh">Aggiungi veicolo</button>
  <section class="sec"><h2>Aspetto</h2><div class="seg" style="margin-top:10px" role="group" aria-label="Aspetto">${[['auto', 'Automatico'], ['light', 'Giorno'], ['dark', 'Notte']].map(([k, l]) => `<button data-th="${k}" aria-pressed="${th === k}">${l}</button>`).join('')}</div></section>
  <section class="sec"><h2>Avvisi sulla strada</h2><div class="seg" style="margin:10px 0" role="group" aria-label="Avvisi autovelox">${[[1, 'Autovelox attivi'], [0, 'Spenti']].map(([k, l]) => `<button data-cam="${k}" aria-pressed="${ls.get('cams', true) === !!k}">${l}</button>`).join('')}</div>
  <p class="mut" style="margin:6px 0 12px">Limiti e autovelox fissi vengono da OpenStreetMap: possono mancare o essere vecchi, valgono sempre i cartelli. Incidenti e lavori in tempo reale richiedono una chiave gratuita TomTom.</p><button class="btn wide" data-a="tomtom">${ls.get('tt') ? 'Incidenti e lavori: attivi' : 'Attiva incidenti e lavori'}</button></section>
  <section class="sec"><h2>Backup</h2><p class="mut" style="margin:6px 0 12px">I dati stanno solo su questo dispositivo. Se cancelli l'app o i dati del browser li perdi: salva una copia ogni tanto.</p><div class="row wrap"><button class="btn g" data-a="backup">Salva copia</button><button class="btn g" data-a="restore">Ripristina</button></div></section>
  <div class="row sec"><span class="g mut">Versione ${VER}</span><button class="btn" data-a="update">Cerca aggiornamenti</button></div>`;
}
async function editVeh(v) {
  const r = await form(v ? 'Modifica veicolo' : 'Nuovo veicolo', [{ id: 'name', label: 'Nome', value: v?.name, req: true }, { id: 'type', label: 'Tipo', value: v?.type || 'auto', options: [['auto', 'Auto'], ['moto', 'Moto']] }, { id: 'l100', label: 'Consumo medio (l/100 km)', hint: 'Facoltativo, per stimare il costo dei giri', type: 'number', value: v?.l100 }, { id: 'price', label: 'Prezzo carburante (€/l)', hint: 'Facoltativo', type: 'number', value: v?.price }], 'Salva', v && S.vehs.length > 1 && !S.trips.some(t => t.vehId === v.id) ? 'Elimina veicolo' : '');
  if (!r) return; if (r === 'extra') { await db.write([['vehs', 'delete', v.id]]); S.vehs = S.vehs.filter(x => x !== v); return render(); }
  const n = { ...(v || { id: uid() }), ...r, name: r.name || 'Veicolo' }; await db.put('vehs', n); v ? S.vehs[S.vehs.indexOf(v)] = n : S.vehs.push(n); render();
}
function pick(accept, multi) { return new Promise(ok => { const i = document.createElement('input'); i.type = 'file'; i.accept = accept; i.multiple = multi; i.onchange = () => ok([...i.files]); i.click(); }); }
async function importGPX() {
  const fs = await pick('.gpx,application/gpx+xml,application/xml,text/xml', true); if (!fs.length) return;
  const vehId = S.vehs.length > 1 ? (await form('Con quale veicolo?', [{ id: 'v', label: 'Veicolo', value: curVeh().id, options: S.vehs.map(v => [v.id, v.name]) }], 'Importa'))?.v : curVeh().id; if (!vehId) return;
  let ok = 0, id, dup = 0; for (const f of fs) { const r = g.fromGPX(new DOMParser().parseFromString(await f.text(), 'text/xml')); if (r.pts.length < 10) continue; if (S.trips.some(t => t.t0 === r.pts[0].t)) { dup++; continue; } id = (await saveTrip(r.pts, vehId, r.name || f.name.replace(/\.gpx$/i, ''))).id; ok++; }
  toast(ok ? `${ok} ${ok === 1 ? 'giro importato' : 'giri importati'}` : dup ? 'Giro già presente' : 'Nessuna traccia con orari nel file'); if (ok) go({ tab: 'trips', ...(ok === 1 && { id }) });
}
async function restore() {
  const [f] = await pick('.json,application/json', false); if (!f) return; let o; try { o = JSON.parse(await f.text()); if (o.app !== 'scia') throw 0; } catch { return toast('Questo file non è una copia di Scia'); }
  if (!await ask('Ripristinare la copia?', `${o.trips.length} giri e ${o.segs.length} tratti verranno aggiunti a quelli presenti.`, [['Ripristina', 1, 'pri'], ['Annulla', null]])) return;
  await db.write(['vehs', 'trips', 'tracks', 'segs', 'runs'].flatMap(k => o[k].map(x => [k, 'put', x]))); await load(); toast('Copia ripristinata'); render();
}
async function tomtom() {
  const r = await form('Incidenti e lavori', [{ id: 'k', label: 'Chiave API TomTom', hint: 'Registrati su developer.tomtom.com, copia la chiave e incollala qui. Resta solo su questo telefono. Mentre guidi, TomTom riceve la zona in cui ti trovi.', value: ls.get('tt', '') }], 'Salva', ls.get('tt') ? 'Disattiva' : '');
  if (!r) return; if (r === 'extra') { ls.set('tt', null); roads.inc = []; return render(); }
  if (!/^[\w-]{16,}$/.test(r.k)) return toast('La chiave non sembra completa');
  const [lo, la] = ls.get('pos', [7.68, 45.02]);
  try { await roads.traffic({ la, lo }, r.k, true); toast('Incidenti e lavori attivi'); } catch (e) { if (e.message === 'chiave') return toast('TomTom non accetta questa chiave: controllala e riprova', 6000); toast('Chiave salvata, ma TomTom ora non risponde'); }
  ls.set('tt', r.k); lookRoad.w = 0; render();
}
const actions = {
  tomtom,
  async update() { if (!swr) return toast('Aggiornamenti non disponibili qui'); toast('Controllo…'); try { await swr.update(); if (!swr.installing && !swr.waiting) toast('Hai già l\'ultima versione'); } catch { toast('Non riesco a controllare: verifica la connessione'); } },
  start, stop, loc() { follow = true; gps(); if (last) movePuck(last, 0); hud(); }, gpx: importGPX, restore,
  back() { const v = view; go(v.cut ? { tab: 'trips', id: v.id } : v.from || { tab: v.tab }); },
  cut() { if (view.ctx.s.d.at(-1) < 300) return toast('Giro troppo corto per ricavarne un tratto'); go({ ...view, cut: true }); }, 'cut-save': saveCut, 'add-veh': () => editVeh(),
  async 'edit-trip'() { const t = view.ctx.t, r = await form('Modifica giro', [{ id: 'name', label: 'Nome', value: t.name, req: true }, { id: 'vehId', label: 'Veicolo', value: t.vehId, options: S.vehs.map(v => [v.id, v.name]) }]); if (!r) return; Object.assign(t, r); const R = S.runs.filter(x => x.tripId === t.id); R.forEach(x => x.vehId = t.vehId); await db.write([['trips', 'put', t], ...R.map(x => ['runs', 'put', x])]); render(); },
  async 'del-trip'() { const id = view.id; if (!await ask('Eliminare questo giro?', 'Spariscono anche i suoi passaggi sui tratti.', [['Elimina', 1, 'bad'], ['Annulla', null]])) return; const R = S.runs.filter(r => r.tripId === id); await db.write([['trips', 'delete', id], ['tracks', 'delete', id], ...R.map(r => ['runs', 'delete', r.id])]); S.trips = S.trips.filter(t => t.id !== id); S.runs = S.runs.filter(r => r.tripId !== id); go({ tab: 'trips' }); },
  'gpx-out'() { const { t, pts } = view.ctx; saveFile(`${t.name.replace(/[^\p{L}\d _-]/gu, '')} ${new Date(t.t0).toLocaleDateString('sv')}.gpx`, g.toGPX(t.name, pts), 'application/gpx+xml'); },
  async 'edit-seg'() { const s = S.segs.find(x => x.id === view.id), r = await form('Modifica tratto', segFields(s)); if (!r) return; await rescan({ ...s, ...r, limit: r.limit || 50 }); render(); },
  async 'del-seg'() { const id = view.id; if (!await ask('Eliminare questo tratto?', 'I giri restano, si perde la classifica.', [['Elimina', 1, 'bad'], ['Annulla', null]])) return; const R = S.runs.filter(r => r.segId === id); await db.write([['segs', 'delete', id], ...R.map(r => ['runs', 'delete', r.id])]); S.segs = S.segs.filter(s => s.id !== id); S.runs = S.runs.filter(r => r.segId !== id); go({ tab: 'segs' }); },
  async backup() { const o = { app: 'scia', v: 1, date: new Date().toISOString() }; for (const k of ['vehs', 'trips', 'tracks', 'segs', 'runs']) o[k] = await db.all(k); saveFile(`scia-backup-${new Date().toLocaleDateString('sv')}.json`, JSON.stringify(o), 'application/json'); },
};
document.addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b || b.closest('dialog')) return; const d = b.dataset;
  if (d.tab) go({ tab: d.tab }); else if (d.trip) go({ tab: 'trips', id: d.trip, from: view.tab === 'segs' ? view : null }); else if (d.seg) go({ tab: 'segs', id: d.seg, from: view.tab === 'trips' ? view : null });
  else if (d.veh) { ls.set('veh', d.veh); hud(); } else if ('f' in d) go({ ...view, f: d.f || null }); else if (d.ev) editVeh(S.vehs.find(v => v.id === d.ev));
  else if (d.cam) { ls.set('cams', d.cam === '1'); render(); } else if (d.th) { ls.set('theme', d.th); applyTheme(); map?.setStyle(styleUrl()); render(); }
  else if (d.a) Promise.resolve(actions[d.a]?.()).catch(x => { console.error(x); toast('Operazione non riuscita'); });
});
mq.addEventListener('change', () => { if (ls.get('theme', 'auto') === 'auto') map?.setStyle(styleUrl()); });
async function load() { for (const k of ['trips', 'segs', 'runs', 'vehs']) S[k] = await db.all(k); }

applyTheme();
try {
  await db.open(); await load();
  if (!S.vehs.length) { S.vehs = [{ id: 'auto', name: 'Auto', type: 'auto' }, { id: 'moto', name: 'Moto', type: 'moto' }]; await db.write(S.vehs.map(v => ['vehs', 'put', v])); }
  navigator.storage?.persist?.(); initMap(); await render();
  navigator.permissions?.query({ name: 'geolocation' }).then(p => { if (p.state === 'granted') gps(); }).catch(() => { });
  const L = (await db.all('live')).sort((a, b) => a.id - b.id);
  if (L.length) {
    const pts = L.flatMap(x => x.pts), a = await ask('C\'è un giro interrotto', `Iniziato ${day(L[0].t0)} alle ${hm(L[0].t0)}. L'app si è chiusa prima del salvataggio.`, [['Salva così com\'è', 's', 'pri'], ['Riprendi la registrazione', 'r'], ['Scarta', 'd', 'bad']]);
    if (a === 's') { if (pts.length > 9) { const t = await saveTrip(pts, L[0].vehId); go({ tab: 'trips', id: t.id }); } await db.write([['live', 'clear']]); }
    if (a === 'r') { gps(); newRec(L[0].t0, L[0].vehId, pts); } if (a === 'd') await db.write([['live', 'clear']]);
  }
} catch (e) { console.error(e); toast('L\'app non riesce ad aprire l\'archivio. Se sei in navigazione privata, usa una finestra normale.', 1e5); }
if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  const had = !!navigator.serviceWorker.controller; // versione nuova pronta: si ricarica da sola, mai durante un giro
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (!had) return; if (!rec && !$('#dlg').open) location.reload(); else toast('Aggiornamento pronto: riapri l\'app a fine giro'); });
  navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then(r => { swr = r; document.addEventListener('visibilitychange', () => { if (!document.hidden && !rec) r.update().catch(() => { }); }); }).catch(() => { });
}
