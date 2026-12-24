// Revisión automática: consulta el pronóstico y envía los avisos que toquen.
import { readFile, writeFile } from 'node:fs/promises';
import webpush from 'web-push';
import { VAPID_PUBLIC_KEY } from '../config.js';
import { addDays, decide, getHours, LEVELS, localDate, rateNight } from '../core.js';

const root = new URL('../', import.meta.url);
const read = async path => JSON.parse(await readFile(new URL(path, root), 'utf8'));
const { VAPID_PRIVATE_KEY, PUSH_SUBSCRIPTION, VAPID_SUBJECT, TEST_PUSH } = process.env;

async function push(message) {
  if (!VAPID_PRIVATE_KEY || !PUSH_SUBSCRIPTION) {
    throw new Error('Faltan los secretos VAPID_PRIVATE_KEY o PUSH_SUBSCRIPTION');
  }
  await webpush.sendNotification(JSON.parse(PUSH_SUBSCRIPTION), JSON.stringify(message), {
    vapidDetails: { subject: VAPID_SUBJECT, publicKey: VAPID_PUBLIC_KEY, privateKey: VAPID_PRIVATE_KEY },
    TTL: 6 * 3600,
  });
}

if (TEST_PUSH === 'true') {
  await push({ title: 'Aviso de prueba', body: 'Las notificaciones de Astrofoto funcionan.' });
  console.log('Aviso de prueba enviado');
  process.exit(0);
}

const { spots } = await read('spots.json');
const spot = spots.find(s => s.main) ?? spots[0];
// MET Norway exige que cada programa se identifique.
const { source, hours } = await getHours(spot.lat, spot.lon, { headers: { 'User-Agent': `astrofoto/1.0 ${VAPID_SUBJECT ?? ''}`.trim() } });
console.log('Pronóstico de', source);

const now = Date.now(), today = localDate(now);
const nights = Array.from({ length: 8 }, (_, i) => rateNight(addDays(today, i), spot.lat, spot.lon, hours));
for (const n of nights) console.log(n.date, n.level === null ? 'sin datos' : LEVELS[n.level], n.reason);

const { send, state } = decide(nights, await read('data/state.json'), now);
for (const message of send) {
  await push(message);
  console.log('Enviado:', message.title);
}
await writeFile(new URL('data/state.json', root), JSON.stringify(state, null, 2) + '\n');
