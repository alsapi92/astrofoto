import test from 'node:test';
import assert from 'node:assert/strict';
import { at, atlasSqm, atlasTile, bortle, clock, cloudSpans, darkWindow, decide, getHours, moonHidden, moonLight, rateNight, sunAltitude } from '../core.js';

const LAT = 41.4, LON = 1.9;
const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg}: ${a} frente a ${b}`);

const sky = (date, cloud, extra = {}) => Array.from({ length: 24 }, (_, i) => ({
  t: at(date, 12) + i * 3600000, low: cloud, mid: 0, high: 0, temp: 8, dew: 0, gust: 10, ...extra,
}));

test('fases de la luna conocidas', () => {
  // Eclipse solar del 12-08-2026 (luna nueva) y eclipse lunar del 28-08-2026 (luna llena).
  assert.ok(moonLight(Date.parse('2026-08-12T17:37:00Z')) < 0.005);
  assert.ok(moonLight(Date.parse('2026-08-28T04:18:00Z')) > 0.995);
});

test('el sol culmina a la altura esperada en los solsticios', () => {
  near(sunAltitude(Date.parse('2026-06-21T11:55:00Z'), LAT, LON), 90 - LAT + 23.44, 0.3, 'verano');
  near(sunAltitude(Date.parse('2026-12-21T11:51:00Z'), LAT, LON), 90 - LAT - 23.44, 0.3, 'invierno');
});

test('horas locales con cambio de hora', () => {
  assert.equal(clock(at('2026-07-01', 22)), '22:00');
  assert.equal(clock(at('2026-12-01', 22)), '22:00');
  assert.equal(new Date(at('2026-07-01', 22)).toISOString(), '2026-07-01T20:00:00.000Z');
});

test('luna nueva da noche larga y luna llena no', () => {
  assert.ok(darkWindow('2026-08-12', LAT, LON).hours >= 3);
  assert.ok(darkWindow('2026-08-27', LAT, LON).hours < 3);
});

test('horas con la luna escondida', () => {
  const full = moonHidden('2026-12-24', LAT, LON), fresh = moonHidden('2026-08-12', LAT, LON), last = moonHidden('2026-12-31', LAT, LON);
  assert.ok(full.spans.reduce((s, [a, b]) => s + b - a, 0) < 1.5 * 3600000); // luna llena: casi nunca
  assert.equal(fresh.all, true); // luna nueva: toda la noche
  assert.equal(last.spans.length, 1); // menguante: escondida hasta que sale de madrugada
  assert.equal(last.spans[0][0], last.sunset);
  assert.ok(last.spans[0][1] < last.sunrise);
});

test('Bortle y lectura del atlas', () => {
  assert.deepEqual([21.9, 21.64, 21.4, 20.5, 19.78, 19.25, 18.6, 18.03, 17].map(s => bortle(s).level), ['1', '2–3', '3', '4–5', '5', '5', '6', '7', '8–9']);
  assert.match(atlasTile(41.28, 1.87), /binary_tile_37_22\.dat\.gz$/);
  const data = new Int8Array(360001);
  assert.equal(atlasSqm(data, 41.28, 1.87), 22); // sin luz artificial
  data[0] = 1; data[1] = 72; // valor 200 en toda la tesela
  assert.ok(Math.abs(atlasSqm(data, 41.28, 1.87) - (22 - 2.5 * Math.log10(1 + 5 / 195 * (Math.exp(3.9) - 1)))) < 1e-9);
});

test('las nubes deciden la nota', () => {
  const d = '2026-08-12';
  assert.equal(rateNight(d, LAT, LON, sky(d, 0)).level, 3);
  assert.equal(rateNight(d, LAT, LON, sky(d, 25)).level, 2);
  assert.equal(rateNight(d, LAT, LON, sky(d, 45)).level, 1);
  assert.equal(rateNight(d, LAT, LON, sky(d, 90)).level, 0);
  assert.equal(rateNight(d, LAT, LON, sky(d, 0, { gust: 60 })).level, 2);
  assert.equal(rateNight(d, LAT, LON, []).level, null);
});

test('el tramo recomendado siempre llega a tres horas', () => {
  const d = '2026-08-12';
  for (let k = 0; k < 24; k++) {
    const hours = sky(d, 0).map((h, i) => ({ ...h, low: (i * 37 + k * 11) % 100 }));
    const n = rateNight(d, LAT, LON, hours);
    assert.ok(n.end - n.start >= 3 * 3600000);
  }
});

test('si Open-Meteo agota su límite usa MET Norway y rellena las horas', async () => {
  const step = (time, low, gust) => ({ time, data: { instant: { details: {
    cloud_area_fraction_low: low, cloud_area_fraction_medium: 0, cloud_area_fraction_high: 0,
    air_temperature: 5, dew_point_temperature: 1, ...(gust && { wind_speed_of_gust: gust }) } } } });
  const get = async url => url.includes('open-meteo') ? { ok: false, status: 429 } : { ok: true, json: async () => ({
    properties: { timeseries: [step('2027-01-09T17:00:00Z', 0, 10), step('2027-01-09T18:00:00Z', 0), step('2027-01-10T00:00:00Z', 60)] } }) };
  const { source, hours } = await getHours(LAT, LON, { get });
  assert.equal(source, 'MET Norway');
  assert.equal(hours.length, 8);
  assert.equal(hours[0].gust, 36);
  assert.equal(hours[4].low, 30);
  assert.equal(hours[4].gust, null);
  await assert.rejects(getHours(LAT, LON, { get: async () => ({ ok: false, status: 500 }) }), /Open-Meteo.*MET Norway/);
});

test('agrupa las horas de nubes de la noche', () => {
  const d = '2027-01-09', low = { 19: 20, 20: 90, 21: 90, 23: 100 };
  const hours = sky(d, 0).map(h => ({ ...h, low: low[+clock(h.t).slice(0, 2)] ?? 0 }));
  const text = cloudSpans(d, hours).map(k => k.map(([a, b]) => `${clock(a)}-${clock(b)}`));
  assert.deepEqual(text, [['17:00-19:00', '22:00-23:00', '00:00-08:00'], ['19:00-20:00'], ['20:00-22:00', '23:00-00:00']]);
  assert.deepEqual(cloudSpans(d, []), [[], [], []]);
});

test('avisa con tiempo, hace seguimiento y no repite', () => {
  const night = (date, level, weekend) => ({ date, level, weekend, cloud: 5, start: at(date, 21), end: at(date, 23), temp: 5, gust: 9, reason: 'Cielo despejado' });
  const sat = '2027-01-09';
  let r = decide([night(sat, 3, true)], {}, at('2027-01-04', 9));
  assert.equal(r.send.length, 1);
  assert.equal(decide([night(sat, 3, true)], r.state, at('2027-01-04', 9)).send.length, 0);
  assert.equal(decide([night(sat, 3, true)], r.state, at('2027-01-04', 16)).send.length, 0);
  r = decide([night(sat, 3, true)], r.state, at('2027-01-05', 9));
  assert.match(r.send[0].title, /sigue muy buena/);
  r = decide([night(sat, 0, true)], r.state, at('2027-01-05', 16));
  assert.match(r.send[0].title, /empeora a mala/);
  r = decide([night(sat, 3, true)], r.state, at('2027-01-09', 16));
  assert.match(r.send[0].title, /^Esta noche: mejora/);
});

test('las revisiones de cada hora no repiten avisos ni molestan de noche', () => {
  const sat = '2027-01-09';
  const night = level => ({ date: sat, level, weekend: true, cloud: 5, start: at(sat, 21), end: at(sat, 23), temp: 5, gust: 9, reason: 'x' });
  const day = (date, state, level = () => 3) => {
    const sent = [];
    for (let h = 7; h < 23; h++) {
      const r = decide([night(level(h))], state, at(date, h));
      state = r.state;
      sent.push(...r.send.map(() => h));
    }
    return { sent, state };
  };
  let r = day('2027-01-07', {});
  assert.deepEqual(r.sent, [8]);
  r = day('2027-01-08', r.state, h => h % 2 ? 3 : 1); // la previsión oscila todo el día
  assert.ok(r.sent.length <= 2);
  r = day(sat, r.state);
  assert.deepEqual(r.sent, [8, 13]);
  // Si la primera revisión del día llega tarde, el resumen se envía igual.
  const late = decide([night(3)], { [sat]: { level: 3, last: '2027-01-07am' } }, at('2027-01-08', 17));
  assert.equal(late.send.length, 1);
});

test('entre semana solo avisa con dos días y si es muy buena', () => {
  const n = { date: '2027-01-06', level: 3, weekend: false, cloud: 5, start: at('2027-01-06', 21), end: at('2027-01-06', 23), temp: 5, gust: 9, reason: 'x' };
  assert.equal(decide([n], {}, at('2027-01-02', 9)).send.length, 0);
  assert.equal(decide([n], {}, at('2027-01-04', 9)).send.length, 1);
  assert.equal(decide([{ ...n, level: 2 }], {}, at('2027-01-04', 9)).send.length, 0);
});
