# Astrofoto

App web para iPhone que puntúa las próximas noches para astrofotografía y avisa de las buenas.

- `core.js`: cálculo de luna, oscuridad, nubes, notas y avisos. Los límites están en `RULES`.
- `spots.json`: spots del mapa. El que lleva `"main": true` es el que se vigila para los avisos.
- `.github/workflows/avisos.yml`: revisión cada hora durante el día. Necesita los secretos `VAPID_PRIVATE_KEY` y `PUSH_SUBSCRIPTION`.
- `npm test`: pruebas.
