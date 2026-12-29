// Cálculo de noches: sol, luna, nubes y nota. Lo usan la app y la revisión diaria.

export const TZ = 'Europe/Madrid';

export const RULES = {
  minHours: 3,         // horas seguidas de oscuridad sin luna que hacen falta
  lateHour: 2,         // a partir de las 02:00 ya es madrugada
  sunAlt: -18,         // fin del crepúsculo astronómico
  thinMoon: 0.03,      // una luna tan fina no molesta aunque esté sobre el horizonte
  cloudGreat: 15,      // % medio de nubes para "muy buena"
  cloudGood: 30,       // % medio de nubes para "buena"
  cloudMaybe: 55,      // % medio de nubes para "dudosa"
  gustMax: 40,         // km/h de racha que baja un nivel
  windMax: 25,         // km/h de viento medio que baja un nivel si no hay dato de rachas
};

const rad = Math.PI / 180;
const DAY = 86400000;
const STEP = 10 * 60000;
const daysJ2000 = t => t / DAY - 10957.5;
const obliq = rad * 23.4397;
const ra = (l, b) => Math.atan2(Math.sin(l) * Math.cos(obliq) - Math.tan(b) * Math.sin(obliq), Math.cos(l));
const dec = (l, b) => Math.asin(Math.sin(b) * Math.cos(obliq) + Math.cos(b) * Math.sin(obliq) * Math.sin(l));

function altitude(d, lat, lon, c) {
  const H = rad * (280.16 + 360.9856235 * d) + rad * lon - c.ra;
  const p = rad * lat;
  return Math.asin(Math.sin(p) * Math.sin(c.dec) + Math.cos(p) * Math.cos(c.dec) * Math.cos(H)) / rad;
}

function sunCoords(d) {
  const M = rad * (357.5291 + 0.98560028 * d);
  const C = rad * (1.9148 * Math.sin(M) + 0.02 * Math.sin(2 * M) + 0.0003 * Math.sin(3 * M));
  const L = M + C + rad * 102.9372 + Math.PI;
  return { ra: ra(L, 0), dec: dec(L, 0) };
}

function moonCoords(d) {
  const L = rad * (218.316 + 13.176396 * d);
  const M = rad * (134.963 + 13.064993 * d);
  const F = rad * (93.272 + 13.22935 * d);
  const D = rad * (297.8502 + 12.19074912 * d);
  const Ms = rad * (357.5291 + 0.98560028 * d);
  const l = L + rad * (6.289 * Math.sin(M) + 1.274 * Math.sin(2 * D - M) + 0.658 * Math.sin(2 * D)
    + 0.214 * Math.sin(2 * M) - 0.186 * Math.sin(Ms));
  const b = rad * (5.128 * Math.sin(F) + 0.281 * Math.sin(M + F) + 0.278 * Math.sin(M - F));
  return { ra: ra(l, b), dec: dec(l, b) };
}

export const sunAltitude = (t, lat, lon) => {
  const d = daysJ2000(t);
  return altitude(d, lat, lon, sunCoords(d));
};

export const moonAltitude = (t, lat, lon) => {
  const d = daysJ2000(t);
  const h = altitude(d, lat, lon, moonCoords(d));
  return h - 0.95 * Math.cos(h * rad); // paralaje: la luna se ve más baja de lo que está
};

export function moonLight(t) {
  const d = daysJ2000(t), s = sunCoords(d), m = moonCoords(d);
  const cos = Math.sin(s.dec) * Math.sin(m.dec) + Math.cos(s.dec) * Math.cos(m.dec) * Math.cos(s.ra - m.ra);
  return (1 - cos) / 2;
}

// ---- Fechas en hora de Madrid ----

const parts = new Intl.DateTimeFormat('en-GB', {
  timeZone: TZ, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
});

function local(t) {
  const p = Object.fromEntries(parts.formatToParts(t).map(x => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, hour: +p.hour, minute: +p.minute };
}

export const localDate = t => local(t).date;
export const localHour = t => local(t).hour;
export const clock = t => {
  const l = local(t);
  return `${String(l.hour).padStart(2, '0')}:${String(l.minute).padStart(2, '0')}`;
};

export function addDays(date, n) {
  return new Date(Date.parse(date + 'T00:00:00Z') + n * DAY).toISOString().slice(0, 10);
}

// Instante en que en Madrid son las `hour` del día `date`.
export function at(date, hour) {
  const guess = Date.parse(`${date}T${String(hour).padStart(2, '0')}:00:00Z`);
  for (const off of [1, 2]) {
    const t = guess - off * 3600000;
    const l = local(t);
    if (l.date === date && l.hour === hour) return t;
  }
  return guess - 3600000;
}

export const weekday = date => new Date(date + 'T12:00:00Z').getUTCDay();
export const isWeekend = date => [5, 6].includes(weekday(date)); // noches de viernes y sábado

// Ratos con la luna bajo el horizonte entre la puesta y la salida del sol, con precisión de 5 min.
export function moonHidden(date, lat, lon) {
  const HORIZON = -0.83; // borde superior del disco, con la refracción
  const spans = [];
  let sunset = null, sunrise = null, start = null;
  for (let t = at(date, 14), stop = at(addDays(date, 1), 11); t <= stop; t += 300000) {
    const night = sunAltitude(t, lat, lon) < HORIZON;
    if (night && sunset === null) sunset = t;
    const hidden = night && moonAltitude(t, lat, lon) < HORIZON;
    if (hidden && start === null) start = t;
    if (!hidden && start !== null) { spans.push([start, t]); start = null; }
    if (!night && sunset !== null) { sunrise = t; break; }
  }
  const all = spans.length === 1 && spans[0][0] === sunset && spans[0][1] === sunrise;
  return { sunset, sunrise, spans, all };
}

// ---- Noche ----

// Tramo más largo sin sol ni luna, empezando pronto.
export function darkWindow(date, lat, lon, rules = RULES) {
  const from = at(date, 17), to = at(addDays(date, 1), 8);
  const light = moonLight(at(date, 23));
  const steps = [];
  for (let t = from; t <= to; t += STEP) {
    const sun = sunAltitude(t, lat, lon), moon = moonAltitude(t, lat, lon);
    steps.push({ t, sun, moon, dark: sun < rules.sunAlt && (moon < 0 || light <= rules.thinMoon) });
  }
  const dusk = steps.find(s => s.sun < rules.sunAlt)?.t ?? null;
  // En verano anochece tan tarde que se deja margen para completar las horas mínimas.
  const limit = dusk === null ? from
    : Math.max(at(addDays(date, 1), rules.lateHour), dusk + (rules.minHours + 0.5) * 3600000);
  let best = null, start = null;
  for (const s of steps) {
    const ok = s.dark && s.t <= limit;
    if (ok && start === null) start = s.t;
    if (ok && (!best || s.t - start > best.end - best.start)) best = { start, end: s.t };
    if (!ok) start = null;
  }
  const hours = best ? (best.end - best.start) / 3600000 : 0;
  return { date, steps, light, dusk, start: best?.start ?? null, end: best?.end ?? null, hours };
}

// Las nubes altas estorban algo menos que las bajas y medias.
const cloudOf = h => Math.max(h.low, h.mid, h.high * 0.8);

// 0 despejado, 1 algunas nubes, 2 nublado. Usa los mismos límites que la nota de la noche.
export const cloudKind = (h, rules = RULES) =>
  cloudOf(h) <= rules.cloudGreat ? 0 : cloudOf(h) <= rules.cloudMaybe ? 1 : 2;

// Horas de la noche (17 a 8 h) agrupadas por tipo: [[[desde, hasta], …], …] en instantes.
export function cloudSpans(date, hours) {
  const from = at(date, 17), to = at(addDays(date, 1), 8), out = [[], [], []];
  for (const h of hours) {
    if (h.t < from || h.t >= to) continue;
    const list = out[cloudKind(h)], last = list.at(-1);
    if (last && last[1] === h.t) last[1] = h.t + 3600000;
    else list.push([h.t, h.t + 3600000]);
  }
  return out;
}

const mean = a => a.reduce((x, y) => x + y, 0) / a.length;

// Convierte la respuesta de Open-Meteo (timeformat=unixtime) en horas sueltas.
export function parseForecast(json) {
  const h = json.hourly;
  return h.time.map((t, i) => ({
    t: t * 1000,
    low: h.cloud_cover_low[i], mid: h.cloud_cover_mid[i], high: h.cloud_cover_high[i],
    temp: h.temperature_2m[i], dew: h.dew_point_2m[i], gust: h.wind_gusts_10m[i],
  })).filter(x => [x.low, x.mid, x.high].every(Number.isFinite));
}

export const forecastUrl = (lat, lon) => 'https://api.open-meteo.com/v1/forecast?' + new URLSearchParams({
  latitude: lat, longitude: lon, forecast_days: 10, timeformat: 'unixtime', timezone: 'UTC',
  hourly: 'cloud_cover_low,cloud_cover_mid,cloud_cover_high,temperature_2m,dew_point_2m,wind_gusts_10m',
});

// MET Norway da pasos de 1 h al principio y de 6 h después: se rellenan las horas intermedias.
export function parseMet(json) {
  const raw = json.properties.timeseries.map(({ time, data: { instant: { details: d } } }) => ({
    t: Date.parse(time),
    low: d.cloud_area_fraction_low, mid: d.cloud_area_fraction_medium, high: d.cloud_area_fraction_high,
    temp: d.air_temperature, dew: d.dew_point_temperature,
    gust: d.wind_speed_of_gust === undefined ? null : d.wind_speed_of_gust * 3.6,
    wind: d.wind_speed === undefined ? null : d.wind_speed * 3.6,
  })).filter(x => [x.low, x.mid, x.high].every(Number.isFinite));
  const out = [];
  raw.forEach((a, i) => {
    const b = raw[i + 1];
    const n = b ? Math.round((b.t - a.t) / 3600000) : 1;
    for (let k = 0; k < n; k++) {
      const mix = key => a[key] === null || (k && b[key] === null) ? null : k ? a[key] + (b[key] - a[key]) * k / n : a[key];
      out.push({ t: a.t + k * 3600000, low: mix('low'), mid: mix('mid'), high: mix('high'), temp: mix('temp'), dew: mix('dew'), gust: mix('gust'), wind: mix('wind') });
    }
  });
  return out;
}

const metUrl = (lat, lon) =>
  `https://api.met.no/weatherapi/locationforecast/2.0/complete?lat=${(+lat).toFixed(3)}&lon=${(+lon).toFixed(3)}`;

// Open-Meteo primero; si falla o ha agotado su límite diario, MET Norway.
export async function getHours(lat, lon, { headers, get = fetch } = {}) {
  const errors = [];
  for (const [source, url, parse, options] of [
    ['Open-Meteo', forecastUrl(lat, lon), parseForecast, {}],
    ['MET Norway', metUrl(lat, lon), parseMet, headers ? { headers } : {}],
  ]) {
    try {
      const r = await get(url, { ...options, signal: AbortSignal.timeout(15000) });
      if (!r.ok) throw new Error(`respondió ${r.status}`);
      const hours = parse(await r.json());
      if (!hours.length) throw new Error('no trae datos');
      return { source, hours };
    } catch (e) { errors.push(`${source}: ${e.message}`); }
  }
  throw new Error(errors.join('; '));
}

export const LEVELS = ['mala', 'dudosa', 'buena', 'muy buena'];

export function rateNight(date, lat, lon, hours, rules = RULES) {
  const night = darkWindow(date, lat, lon, rules);
  const out = { ...night, weekend: isWeekend(date), level: null, cloud: null, reason: '' };
  if (night.hours < rules.minHours) {
    out.level = 0;
    out.reason = night.hours < 0.5 ? 'La luna estropea la noche'
      : `La luna solo deja ${fmtHours(night.hours)} de oscuridad`;
    return out;
  }
  const inside = hours.filter(h => h.t > night.start - 3600000 && h.t < night.end);
  // Faltan horas de pronóstico: no se inventa una nota.
  if (inside.length < night.hours - 1) {
    out.reason = 'Todavía no hay pronóstico de nubes';
    return out;
  }
  // El tramo más largo que cumpla el mejor nivel posible.
  let pick = null;
  for (let a = 0; a < inside.length; a++) for (let b = a + 1; b <= inside.length; b++) {
    const part = inside.slice(a, b);
    const start = Math.max(night.start, part[0].t), end = Math.min(night.end, part.at(-1).t + 3600000);
    if (end - start < rules.minHours * 3600000) continue;
    const cloud = mean(part.map(cloudOf));
    const level = cloud <= rules.cloudGreat ? 3 : cloud <= rules.cloudGood ? 2 : cloud <= rules.cloudMaybe ? 1 : 0;
    if (!pick || level > pick.level || (level === pick.level && (level ? part.length > pick.part.length : cloud < pick.cloud)))
      pick = { level, cloud, part, start, end };
  }
  if (!pick) { out.reason = 'Todavía no hay pronóstico de nubes'; return out; }
  const { part } = pick;
  out.level = pick.level;
  out.cloud = Math.round(pick.cloud);
  out.start = pick.start;
  out.end = pick.end;
  const top = key => {
    const v = part.map(h => h[key]).filter(Number.isFinite);
    return v.length ? Math.round(Math.max(...v)) : null;
  };
  out.gust = top('gust');
  out.wind = top('wind');
  out.temp = Math.round(Math.min(...part.map(h => h.temp ?? 99)));
  out.dewRisk = part.some(h => h.temp - h.dew < 2);
  out.reason = ['Demasiadas nubes', 'Nubes a ratos', 'Pocas nubes', 'Cielo despejado'][out.level];
  const windy = out.gust !== null ? out.gust > rules.gustMax : out.wind > rules.windMax;
  if (windy && out.level > 0) {
    out.level--;
    out.reason += `, pero con ${windText(out)}`;
  }
  return out;
}

export const windText = n => n.gust != null ? `rachas de ${n.gust} km/h` : n.wind != null ? `viento de ${n.wind} km/h` : '';

export function fmtHours(h) {
  const m = Math.round(h * 6) * 10, hh = Math.floor(m / 60), mm = m % 60;
  return mm ? `${hh ? hh + ' h ' : ''}${mm} min` : `${hh} h`;
}

const dayName = new Intl.DateTimeFormat('es-ES', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });
export const fmtDate = date => dayName.format(new Date(date + 'T12:00:00Z'));

// ---- Oscuridad del cielo ----

// Clase Bortle orientativa según el brillo del cénit (SQM). Tramos de la tabla de Wikipedia, salvo
// el 2–3: entre 21,5 y 21,75 la diferencia es menor que el error de la estimación.
const BORTLE = [[21.76, '1', 'cielo excelente'], [21.75, '2', 'cielo muy oscuro'], [21.5, '2–3', 'cielo muy oscuro'], [21.3, '3', 'cielo rural'],
  [20.8, '4', 'cielo rural con algo de luz'], [20.3, '4–5', 'entre rural y suburbano'], [19.25, '5', 'cielo suburbano'],
  [18.5, '6', 'cielo suburbano claro'], [18, '7', 'casi cielo de ciudad'], [-Infinity, '8–9', 'cielo de ciudad']];
export function bortle(sqm) {
  const [, level, name] = BORTLE.find(([min]) => sqm >= min);
  return { level, name };
}

// Atlas de contaminación lumínica de D. Lorenz: cada tesela cubre 5° x 5° con 600 x 600 puntos.
export const atlasTile = (lat, lon) =>
  `https://djlorenz.github.io/astronomy/binary_tiles/2025/binary_tile_${Math.floor((lon + 180) / 5) + 1}_${Math.floor((lat + 65) / 5) + 1}.dat.gz`;

// `data` es un Int8Array: un valor inicial de 2 bytes y después diferencias, por filas.
export function atlasSqm(data, lat, lon) {
  const cell = v => Math.min(600, Math.max(1, Math.round(120 * (v - 5 * Math.floor(v / 5) + 1 / 240))));
  const ix = cell(lon + 180), iy = cell(lat + 65);
  let v = 128 * data[0] + data[1];
  for (let i = 1; i < iy; i++) v += data[600 * i + 1];
  for (let i = 1; i < ix; i++) v += data[600 * (iy - 1) + 1 + i];
  return 22 - 2.5 * Math.log10(1 + 5 / 195 * (Math.exp(0.0195 * v) - 1));
}

// ---- Avisos ----

// Decide qué avisos tocan. `state` guarda las noches ya anunciadas: { fecha: { level, last } }.
// GitHub retrasa las revisiones varias horas o se salta alguna, así que se lanza cada hora y
// aquí se limita a un aviso por noche anunciada y mitad del día, siempre entre las 8 y las 22 h.
export function decide(nights, state, now) {
  const today = localDate(now), hour = localHour(now), slot = hour < 13 ? 'am' : 'pm';
  const next = {}, send = [];
  if (hour < 8 || hour >= 22) return { send, state };
  for (const n of nights) {
    const ahead = Math.round((Date.parse(n.date) - Date.parse(today)) / DAY);
    const seen = state[n.date];
    if (ahead < 0) continue;
    if (n.level === null) { if (seen) next[n.date] = seen; continue; }
    const when = ahead === 0 ? 'Esta noche' : ahead === 1 ? 'Mañana por la noche' : `Noche del ${fmtDate(n.date)}`;
    const detail = n.cloud === null ? n.reason
      : `${n.reason}, ${n.cloud} % de nubes. Oscuridad de ${clock(n.start)} a ${clock(n.end)}, mínima de ${n.temp} °C${windText(n) && `, ${windText(n)}`}${n.dewRisk ? ', riesgo de rocío' : ''}.`;
    if (!seen) {
      const worth = n.level === 3 && (n.weekend ? ahead <= 6 : ahead <= 2);
      if (worth) {
        send.push({ date: n.date, title: `${when}: muy buena para astrofoto`, body: detail });
        next[n.date] = { level: n.level, last: today + slot };
      }
      continue;
    }
    next[n.date] = seen;
    const changed = n.level !== seen.level;
    // Un resumen en la primera revisión del día, otro la tarde del mismo día, y si cambia la nota.
    const firstToday = !seen.last.startsWith(today);
    if (seen.last !== today + slot && (changed || firstToday || ahead === 0)) {
      const how = !changed ? `sigue ${LEVELS[n.level]}` : n.level > seen.level ? `mejora a ${LEVELS[n.level]}` : `empeora a ${LEVELS[n.level]}`;
      send.push({ date: n.date, title: `${when}: ${how}`, body: detail });
      next[n.date] = { level: n.level, last: today + slot };
    }
  }
  return { send, state: next };
}
