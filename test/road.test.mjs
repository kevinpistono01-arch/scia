import test from 'node:test'; import assert from 'node:assert/strict'; import * as r from '../js/road.js';
const W = (id, tags, pts) => ({ type: 'way', id, tags: { highway: 'secondary', ...tags }, geometry: pts.map(([lat, lon]) => ({ lat, lon })) });
const cell = r.parse('x', { elements: [W(1, { ref: 'SP1', maxspeed: '70', 'maxspeed:backward': '50' }, [[45, 7], [45.02, 7]]), W(2, { name: 'Via A', maxspeed: 'IT:urban' }, [[45.01, 6.99], [45.01, 7.01]]), W(3, { highway: 'motorway', ref: 'A6' }, [[45, 7.0005], [45.02, 7.0005]]), W(4, {}, [[45, 7.02], [45.02, 7.02]]), { type: 'node', lat: 45.015, lon: 7.00001, tags: { highway: 'speed_camera', maxspeed: '70' } }, { type: 'area', tags: { 'ISO3166-1': 'IT' } }] }, 0);
test('limite e senso di marcia', () => {
  assert.equal(r.match([cell], { la: 45.005, lo: 7 }, 0).lim, 70); assert.equal(r.match([cell], { la: 45.005, lo: 7 }, 180).lim, 50);
  assert.equal(r.match([cell], { la: 45.01, lo: 7 }, 90).lim, 50); assert.equal(r.match([cell], { la: 45.01, lo: 7 }, 2, 1).lim, 70);
  assert.equal(r.match([cell], { la: 45.005, lo: 7.0005 }, 0).lim, 130); assert.equal(r.match([cell], { la: 45.005, lo: 7.02 }, 0).lim, null); assert.equal(r.match([cell], { la: 45.005, lo: 7.01 }, 0), null);
});
test('autovelox solo davanti e sulla stessa strada', () => {
  assert.equal(cell.cc, 'IT'); assert.equal(cell.cams[0].n, 'SP1'); const p = { la: 45.011, lo: 7 };
  assert.equal(Math.round(r.ahead(cell.cams, p, 0, 700, 'SP1').d / 10), 44); assert.equal(r.ahead(cell.cams, p, 180, 700, 'SP1'), null); assert.equal(r.ahead(cell.cams, p, 0, 700, 'A6'), null); assert.equal(r.ahead(cell.cams, { la: 45.005, lo: 7 }, 0, 700, 'SP1'), null);
});
test('incidenti e limite prevalente', () => {
  const i = r.parseInc({ incidents: [{ geometry: { type: 'LineString', coordinates: [[7, 45], [7.1, 45]] }, properties: { iconCategory: 9, from: 'A', to: 'B', events: [{ description: 'Lavori in corso' }] } }, { geometry: { type: 'Point', coordinates: [7, 45] }, properties: { iconCategory: 6 } }] });
  assert.equal(i.length, 1); assert.equal(i[0].t, 'Lavori'); assert.equal(i[0].txt, 'Lavori in corso, A – B');
  assert.equal(r.pathLimit([cell], [0, 1, 2, 3, 4, 5].map(k => ({ la: 45.001 + k * .003, lo: 7 }))), 70); assert.equal(r.pathLimit([cell], [{ la: 46, lo: 7 }, { la: 46.1, lo: 7 }]), null);
});
test('errore di Overpass non viene memorizzato', () => assert.throws(() => r.parse('x', { remark: 'runtime error: Query timed out', elements: [] }, 0)));
