import test from 'node:test';
import assert from 'node:assert/strict';
import { at, clock, darkWindow, decide, moonLight, rateNight, sunAltitude } from '../core.js';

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

test('entre semana solo avisa con dos días y si es muy buena', () => {
  const n = { date: '2027-01-06', level: 3, weekend: false, cloud: 5, start: at('2027-01-06', 21), end: at('2027-01-06', 23), temp: 5, gust: 9, reason: 'x' };
  assert.equal(decide([n], {}, at('2027-01-02', 9)).send.length, 0);
  assert.equal(decide([n], {}, at('2027-01-04', 9)).send.length, 1);
  assert.equal(decide([{ ...n, level: 2 }], {}, at('2027-01-04', 9)).send.length, 0);
});
