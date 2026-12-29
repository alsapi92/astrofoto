import { VAPID_PUBLIC_KEY } from './config.js';
import { LEVELS, addDays, at, atlasSqm, atlasTile, bortle, clock, cloudKind, cloudSpans, darkWindow, fmtDate, getHours, isWeekend, localDate, localHour, moonHidden, rateNight, RULES } from './core.js';

const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const store = {
  get: k => { try { return localStorage.getItem(k); } catch { return null; } },
  set: (k, v) => { try { localStorage.setItem(k, v); return true; } catch { return false; } }, // sin almacenamiento
};

// ---- Dibujo de una noche: cielo arriba, nubes hora a hora debajo ----

const CLOUD = 'M7 19.5a5 5 0 0 1-.7-9.95 6.4 6.4 0 0 1 12.3 1.3A4.4 4.4 0 0 1 18 19.5z';
const ICONS = [
  '<path d="M12 6.5l1.5 4 4 1.5-4 1.5-1.5 4-1.5-4-4-1.5 4-1.5z" fill="#8fe3b4"/>',
  `<path d="${CLOUD}" fill="none" stroke="#a3b5ad" stroke-width="1.8" stroke-linejoin="round"/>`,
  `<path d="${CLOUD}" fill="#d3dfd9"/>`,
];

function strip(n, hours) {
  const W = 340, from = at(n.date, 17), to = at(addDays(n.date, 1), 8), x = t => (t - from) / (to - from) * W;
  const w = (W / (n.steps.length - 1) + 0.6).toFixed(2);
  const sky = n.steps.slice(0, -1).map(s => {
    const day = Math.min(1, Math.max(0, (s.sun + 18) / 20));
    const moon = s.moon > 0 && n.light > RULES.thinMoon ? n.light * Math.min(1, 0.35 + s.moon / 40) : 0;
    return `<rect x="${x(s.t).toFixed(1)}" y="0" width="${w}" height="34" fill="#050a08"/>`
      + (moon ? `<rect x="${x(s.t).toFixed(1)}" y="0" width="${w}" height="34" fill="#d9cfae" opacity="${(moon * 0.75).toFixed(2)}"/>` : '')
      + (day ? `<rect x="${x(s.t).toFixed(1)}" y="0" width="${w}" height="34" fill="#5fa3b8" opacity="${day.toFixed(2)}"/>` : '');
  }).join('');
  const slot = W * 3600000 / (to - from);
  const inWindow = t => n.start && t + 3600000 > n.start && t < n.end;
  const clouds = hours.filter(h => h.t >= from && h.t < to).map(h =>
    `<g transform="translate(${(x(h.t) + slot / 2 - 10).toFixed(1)} 42) scale(.8333)">${ICONS[cloudKind(h)]}</g>`).join('');
  const win = n.start && n.end > n.start
    ? `<rect x="${x(n.start).toFixed(1)}" y="1" width="${(x(n.end) - x(n.start)).toFixed(1)}" height="32" rx="4" fill="none" stroke="#8fe3b4" stroke-width="2"/>` : '';
  let ticks = '';
  for (let t = from; t < to; t += 3600000) {
    ticks += `<text x="${(x(t) + slot / 2).toFixed(1)}" y="77" text-anchor="middle"${inWindow(t) ? ' class="in"' : ''}>${localHour(t)}</text>`;
  }
  return `<svg class="strip" viewBox="0 0 ${W} 82" role="img" aria-label="Cielo y nubes hora a hora, de 17 a 8 h">
    <g shape-rendering="crispEdges">${sky}</g>${win}${clouds}${ticks}</svg>${cloudText(n, hours)}`;
}

// Las horas de nubes escritas, con el mismo icono que en el dibujo.
function cloudText(n, hours) {
  const spans = cloudSpans(n.date, hours);
  if (!spans.flat().length) return '<p class="note">Todavía no hay pronóstico de nubes por horas.</p>';
  const list = new Intl.ListFormat('es');
  return `<ul class="clouds">${[2, 1, 0].filter(k => spans[k].length).map(k => `<li>
    <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">${ICONS[k]}</svg>
    <span><b>${['Despejado', 'Algunas nubes', 'Nublado'][k]}</b> ${list.format(spans[k].map(([a, b]) => `de ${localHour(a)} a ${localHour(b)}&nbsp;h`))}</span></li>`).join('')}</ul>`;
}

const label = n => n.level === null ? '<span class="level ln">Sin datos</span>'
  : `<span class="level l${n.level}">${LEVELS[n.level][0].toUpperCase() + LEVELS[n.level].slice(1)}</span>`;
const span = n => n.start && n.hours >= 0.5 ? `Oscuro de ${clock(n.start)} a ${clock(n.end)}` : 'Sin oscuridad útil';
const MOON = '<svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true"><path d="M15.5 3.5a9 9 0 1 0 5 12.6A7.6 7.6 0 0 1 15.5 3.5z" fill="#d9cfae"/></svg>';
const moonText = n => {
  const { spans, all } = moonHidden(n.date, current.lat, current.lon);
  return all ? 'escondida toda la noche' : !spans.length ? 'no se esconde en toda la noche'
    : `escondida ${new Intl.ListFormat('es').format(spans.map(([a, b]) => `de ${clock(a)} a ${clock(b)}`))}`;
};
const facts = n => `<ul class="clouds moon"><li>${MOON}<span><b>Luna al ${Math.round(n.light * 100)} %</b> ${moonText(n)}</span></li></ul>
  <div class="facts">
  <div><b>${n.cloud ?? '–'}${n.cloud === null ? '' : ' %'}</b>nubes</div>
  <div><b>${n.temp ?? '–'}${n.temp === undefined ? '' : '°'}</b>mínima</div>
  <div><b>${n.gust ?? n.wind ?? '–'}</b>km/h ${n.gust == null && n.wind != null ? 'viento' : 'racha'}</div></div>
  ${n.dewRisk ? '<p class="note" style="margin:12px 0 0">Riesgo de rocío: lleva la cinta calefactora.</p>' : ''}`;

// ---- Noches ----

async function loadHours(spot) {
  // De un sitio privado solo se envía la zona (cerca de 1 km), que basta para el pronóstico.
  const [lat, lon] = [spot.lat, spot.lon].map(v => spot.private ? +v.toFixed(2) : v);
  const key = `hours:${lat},${lon}`;
  try {
    const data = { at: Date.now(), ...await getHours(lat, lon) };
    store.set(key, JSON.stringify(data));
    return data;
  } catch {
    const old = JSON.parse(store.get(key) ?? 'null');
    return old ? { ...old, old: true } : { hours: [], failed: true };
  }
}

async function showNights(spot) {
  $('place').textContent = spot.name + (spot.sqm ? ` · Bortle ${bortle(spot.sqm).level}` : '');
  const { hours, source, at: when, old, failed } = await loadHours(spot);
  const today = localDate(Date.now());
  const nights = Array.from({ length: 9 }, (_, i) => rateNight(addDays(today, i), spot.lat, spot.lon, hours));
  const best = [...nights].filter(n => n.level >= 2)
    .sort((a, b) => b.level - a.level || b.weekend - a.weekend || a.date.localeCompare(b.date))[0];

  $('headline').textContent = failed ? 'No se ha podido consultar el pronóstico'
    : !best ? 'Ninguna noche buena a la vista'
    : best.date === today ? `Esta noche es ${LEVELS[best.level]}`
    : `${fmtDate(best.date)[0].toUpperCase() + fmtDate(best.date).slice(1)}, noche ${LEVELS[best.level]}`;
  $('sub').textContent = failed ? 'Comprueba la conexión y vuelve a abrir la app. La luna sí está calculada.'
    : best ? `${best.reason}. ${span(best)}.` : 'Te avisaré en cuanto cambie la previsión.';
  const main = best ?? nights[0];
  $('hero').innerHTML = `<div class="big">${best ? '' : '<p class="note">Esta noche</p>'}${strip(main, hours)}${facts(main)}</div>`;
  $('list').innerHTML = nights.map(n => `<details><summary><span><span class="cap" style="display:block">${esc(n.date === today ? 'Esta noche' : fmtDate(n.date))}</span>
    <small>${esc(n.reason)}</small></span>${label(n)}</summary><p class="note">${span(n)}</p>${strip(n, hours)}${facts(n)}</details>`).join('');
  $('stamp').textContent = failed ? '' : `Pronóstico de ${source}. ${old ? 'Sin conexión: datos guardados' : 'Actualizado'} a las ${clock(when)}.`;

  const free = [];
  for (let i = 0; i < 120 && free.length < 10; i++) {
    const d = addDays(today, i);
    if (!isWeekend(d)) continue;
    const w = darkWindow(d, spot.lat, spot.lon);
    if (w.hours >= RULES.minHours) free.push(w);
  }
  $('moonless').innerHTML = free.map(w =>
    `<li><span class="cap">${fmtDate(w.date)}</span><span>${clock(w.start)}–${clock(w.end)}</span></li>`).join('');
}

// ---- Mapa ----

// En el iPhone, el enlace web de Google Maps puede quedarse en el navegador; este abre la app.
const IOS = /iPhone|iPad|iPod/.test(navigator.userAgent);
const appRoute = s => `comgooglemaps://?saddr=&daddr=${+s.lat},${+s.lon}&directionsmode=driving`;
const webRoute = s => `https://www.google.com/maps/dir/?api=1&destination=${+s.lat}%2C${+s.lon}&travelmode=driving`;

// Los sitios privados viven solo en este dispositivo: nunca van en spots.json, que es público.
const loadPrivate = () => {
  try {
    return JSON.parse(store.get('private') ?? '[]')
      .filter(s => s.id && s.name && Number.isFinite(s.lat) && Number.isFinite(s.lon)).map(s => ({ ...s, private: true }));
  } catch { return []; }
};
let privateSpots = loadPrivate();
const savePrivate = list => { privateSpots = list; return store.set('private', JSON.stringify(list)); };
const pin = (s, extra = '') => L.marker([s.lat, s.lon], {
  icon: L.divIcon({ className: `pin ${extra}`, iconSize: [22, 22] }), title: s.name,
});

let map, pins, draft, real = [];
function showMap() {
  if (!map) {
    map = L.map('map').setView([41.4, 1.9], 10);
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 18, attribution: '© OpenStreetMap' }).addTo(map);
    pins = L.layerGroup().addTo(map);
    map.on('click', e => { if (!$('form').hidden) setDraft(e.latlng.lat, e.latlng.lng, 'Punto marcado. Toca otro lugar del mapa para moverlo.'); });
    drawSpots();
    if (real.length) map.fitBounds(real.map(s => [s.lat, s.lon]), { padding: [40, 40], maxZoom: 12 });
  }
  map.invalidateSize();
}

// Lo que se decide sobre cada sugerencia se guarda en este dispositivo: { id: 'si' | 'no' }.
let picks = {};
try { picks = JSON.parse(store.get('picks')) ?? {}; } catch { /* se empieza de cero */ }
const decidePick = (id, value) => {
  if (value) picks[id] = value; else delete picks[id];
  store.set('picks', JSON.stringify(picks));
};

function drawSpots() {
  const pending = suggestions.filter(s => !picks[s.id]), dropped = suggestions.filter(s => picks[s.id] === 'no');
  const mine = [...privateSpots, ...spots.filter(s => !s.provisional), ...suggestions.filter(s => picks[s.id] === 'si')];
  real = [...mine, ...pending];
  $('mapnote').textContent = 'El Bortle va de 1, el cielo más oscuro, a 9. Es una estimación y puede fallar en un punto. Los minutos son sin tráfico.'
    + (pending.length ? ' En amarillo, las sugerencias.' : '');
  pins.clearLayers();
  real.forEach((s, i) => pin(s, i < mine.length ? '' : 'new').addTo(pins).bindPopup(`<b>${esc(s.name)}</b><br>
    ${s.private ? 'Sitio privado' : i < mine.length ? 'Spot para astrofoto' : 'Sugerencia'}${s.sqm ? ` · Bortle ${bortle(s.sqm).level}` : ''}<br>
    <button class="go" data-go="${i}">Ver ficha</button>`));
  $('spots').innerHTML = mine.map((s, i) => card(s, i)).join('');
  $('suggested').hidden = !pending.length && !dropped.length;
  $('sug-count').textContent = pending.length ? `${pending.length} por decidir. Son candidatos sin visitar.` : 'Ya has decidido sobre todas.';
  $('sug-list').innerHTML = pending.map((s, i) => card(s, mine.length + i, true)).join('');
  $('restore').hidden = !dropped.length;
  $('restore').textContent = `Recuperar eliminadas (${dropped.length})`;
}

const card = (s, i, pending) => `<div class="spot" id="spot-${i}"><h3>${esc(s.name)}</h3>
    <p>${s.private ? 'Privado: guardado solo en este dispositivo' : [s.town, picks[s.id] === 'si' ? 'sugerencia aceptada' : s.kind].filter(Boolean).map(esc).join(' · ')}</p>
    <p>${[s.minutes && `${fmtMinutes(s.minutes)} en coche`, s.altitude && `${s.altitude} m de altitud`].filter(Boolean).map(esc).join(' · ')}</p>
    ${s.sqm ? `<p><b class="bortle">Bortle ${bortle(s.sqm).level}</b> ${bortle(s.sqm).name}, ${s.sqm.toFixed(1).replace('.', ',')} SQM en lo alto</p>`
      : s.private ? '<p>El Bortle se calculará cuando haya conexión.</p>' : ''}
    ${[s.sky, s.notes, s.access, s.who].filter(Boolean).map(t => `<p>${esc(t)}</p>`).join('')}
    ${s.check ? `<p><b class="l1">Por comprobar:</b> ${esc(s.check)}</p>` : ''}
    ${/^https:\/\//.test(s.source ?? '') ? `<p><a href="${esc(s.source)}" target="_blank" rel="noopener">Ver la publicación</a></p>` : ''}
    ${pending ? `<div class="row"><button class="primary" data-yes="${i}">Aceptar</button><button data-no="${i}">Eliminar</button></div>` : ''}
    <div class="row"><a class="btn" href="${IOS ? appRoute(s) : webRoute(s)}">Cómo llegar</a>
    <button data-i="${i}">Ver pronóstico aquí</button>
    ${s.private ? `<button data-del="${i}">Borrar</button>` : picks[s.id] === 'si' ? `<button data-no="${i}">Quitar</button>` : ''}</div>
    ${IOS ? `<p class="note"><a href="${webRoute(s)}">Ver la ruta en la web de Google Maps</a></p>` : ''}</div>`;

const fmtMinutes = m => m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}`;
const leave = id => { // el pronóstico no se queda en un sitio que ya no está
  if (current.id !== id) return;
  current = mainSpot();
  store.set('spot', current.name);
  showNights(current);
};

$('mapa').addEventListener('click', e => {
  const b = e.target.closest('button');
  if (!b) return;
  const { i, go, yes, no, del } = b.dataset;
  if (i) return choose(real[i]);
  if (go) return $(`spot-${go}`).scrollIntoView({ block: 'start', behavior: 'smooth' });
  if (yes) { decidePick(real[yes].id, 'si'); return drawSpots(); }
  if (no) {
    const { id } = real[no];
    decidePick(id, 'no');
    leave(id);
    return drawSpots();
  }
  if (!del) return;
  if (b.textContent !== '¿Seguro? Borrar') { b.textContent = '¿Seguro? Borrar'; return; }
  const { id } = real[del];
  savePrivate(privateSpots.filter(p => p.id !== id));
  leave(id);
  drawSpots();
});
$('restore').onclick = () => {
  for (const s of suggestions) if (picks[s.id] === 'no') decidePick(s.id, null);
  drawSpots();
};

// El Bortle de un sitio privado se calcula aquí: solo se pide el atlas de toda la región (5° x 5°).
async function fillSky() {
  for (const { id, lat, lon } of privateSpots.filter(s => !s.sqm)) {
    try {
      const r = await fetch(atlasTile(lat, lon));
      if (!r.ok) throw new Error(r.status);
      const data = await new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
      const sqm = +atlasSqm(new Int8Array(data), lat, lon).toFixed(2);
      if (!Number.isFinite(sqm)) continue;
      savePrivate(privateSpots.map(s => s.id === id ? { ...s, sqm } : s));
      if (current.id === id) {
        current = privateSpots.find(s => s.id === id);
        $('place').textContent = `${current.name} · Bortle ${bortle(sqm).level}`;
      }
      if (map) drawSpots();
    } catch (e) { console.warn('Sin datos del atlas:', e.message); }
  }
}

function setDraft(lat, lon, message) {
  draft?.remove();
  draft = pin({ lat, lon, name: 'Nuevo sitio' }, 'new').addTo(map);
  $('picked').textContent = message;
  $('save').disabled = false;
}
function closeForm() {
  draft?.remove();
  draft = null;
  $('form').reset();
  $('form').hidden = true;
  $('add').hidden = false;
}
$('add').onclick = () => {
  $('form').hidden = false;
  $('add').hidden = true;
  $('save').disabled = true;
  $('picked').textContent = 'Aún no has marcado el punto.';
  $('map').scrollIntoView({ block: 'start' });
};
$('cancel').onclick = closeForm;
$('locate').onclick = () => {
  if (!navigator.geolocation) { $('picked').textContent = 'Este dispositivo no da la ubicación. Toca el mapa.'; return; }
  $('picked').textContent = 'Buscando tu ubicación…';
  navigator.geolocation.getCurrentPosition(({ coords: c }) => {
    if ($('form').hidden) return;
    setDraft(c.latitude, c.longitude, `Ubicación marcada, con un margen de unos ${Math.round(c.accuracy)} m. Toca el mapa para ajustarla.`);
    map.setView([c.latitude, c.longitude], 16);
  }, e => {
    $('picked').textContent = e.code === 1
      ? 'No has dado permiso de ubicación. Actívalo en Ajustes > Privacidad y seguridad > Localización, o toca el mapa.'
      : 'No se ha podido obtener la ubicación. Toca el mapa para marcar el punto.';
  }, { enableHighAccuracy: true, timeout: 15000 });
};
$('form').onsubmit = e => {
  e.preventDefault();
  const name = $('spot-name').value.trim();
  if (!draft || !name) return;
  const { lat, lng } = draft.getLatLng();
  const spot = { id: `p${Date.now()}`, name, lat, lon: lng, private: true };
  if (!savePrivate([...privateSpots, spot])) {
    savePrivate(privateSpots.filter(p => p !== spot));
    $('picked').textContent = 'No se ha podido guardar en este dispositivo.';
    return;
  }
  closeForm();
  drawSpots();
  fillSky();
};

// ---- Avisos ----

const installed = () => navigator.standalone || matchMedia('(display-mode: standalone)').matches;
const keyBytes = k => Uint8Array.from(atob(k.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));

async function showPush() {
  const btn = $('enable'), say = t => { $('pushstate').textContent = t; };
  if (!('PushManager' in window) || !('serviceWorker' in navigator)) {
    btn.hidden = true;
    say(installed() ? 'Este dispositivo no admite avisos. Hace falta iOS 16.4 o posterior.'
      : 'Primero instala la app: en Safari, toca Compartir y luego «Añadir a pantalla de inicio». Ábrela desde el icono y vuelve aquí.');
    return;
  }
  const show = sub => {
    btn.hidden = true;
    say('Este dispositivo tiene los avisos activados. Si ya guardaste el código, no tienes que hacer nada más.');
    $('sub-code').value = JSON.stringify(sub);
    $('code').hidden = false;
  };
  const reg = await navigator.serviceWorker.ready;
  const sub = await reg.pushManager.getSubscription();
  if (sub) return show(sub);
  say('Los avisos están desactivados en este dispositivo.');
  btn.onclick = async () => {
    btn.disabled = true;
    try {
      if (await Notification.requestPermission() !== 'granted') {
        say('No has dado permiso. Puedes cambiarlo en Ajustes > Notificaciones > Astrofoto.');
        return;
      }
      show(await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(VAPID_PUBLIC_KEY) }));
    } catch (e) {
      say(`No se han podido activar los avisos: ${e.message}`);
    } finally { btn.disabled = false; }
  };
}
$('copy').onclick = async () => {
  try { await navigator.clipboard.writeText($('sub-code').value); $('copy').textContent = 'Copiado'; }
  catch { $('sub-code').select(); }
};

const setRed = on => {
  document.documentElement.classList.toggle('red', on);
  $('red').setAttribute('aria-pressed', on);
  $('red').textContent = on ? 'Quitar pantalla roja' : 'Activar pantalla roja';
  store.set('red', on ? '1' : '');
};
$('red').onclick = () => setRed(!document.documentElement.classList.contains('red'));
setRed(store.get('red') === '1');

// ---- Arranque ----

const VERSION = 8; // súbelo junto con CACHE en sw.js al publicar cambios
$('version').textContent = `Versión ${VERSION}`;
if ('serviceWorker' in navigator) {
  // Al llegar una versión nueva se recarga sola, salvo en la primera instalación.
  let had = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (had) location.reload(); had = true; });
  navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then(reg => {
    document.addEventListener('visibilitychange', () => { if (!document.hidden) reg.update().catch(() => {}); });
  }).catch(e => console.error(e));
}

const { spots, suggestions = [] } = await (await fetch('spots.json')).json();
const mainSpot = () => spots.find(s => s.main) ?? spots[0];
let current = [...privateSpots, ...spots, ...suggestions.filter(s => picks[s.id] !== 'no')].find(s => (s.id ?? s.name) === store.get('spot')) ?? mainSpot();
const choose = s => { current = s; store.set('spot', s.id ?? s.name); showNights(s); location.hash = 'noches'; scrollTo(0, 0); };

function route() {
  const view = ['noches', 'mapa', 'avisos'].find(v => '#' + v === location.hash) ?? 'noches';
  for (const s of document.querySelectorAll('main > section')) s.hidden = s.id !== view;
  for (const a of document.querySelectorAll('nav a')) a.toggleAttribute('aria-current', a.hash === '#' + view);
  if (view === 'mapa') showMap();
  if (view === 'avisos') showPush();
}
addEventListener('hashchange', route);
route();
showNights(current);
fillSky();
let last = Date.now();
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && Date.now() - last > 1800000) { last = Date.now(); showNights(current); }
});
