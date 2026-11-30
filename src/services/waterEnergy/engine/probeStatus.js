// Una sonda sin lecturas recientes no puede respaldar la recomendación de
// los lotes que dependen de ella: se pausan hasta que vuelva a transmitir.
// Mismo umbral que usa el servidor para marcarla DESCONECTADA (12 h).
export const PROBE_STALE_MS = 12 * 3600000;

const formatDate = time => new Intl.DateTimeFormat('es-AR', {
  timeZone: 'America/Argentina/Buenos_Aires', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit',
}).format(new Date(time));

export function probeDataWarning(probe, now = Date.now()) {
  if (!probe || probe.active === false) return null;
  const last = Date.parse(probe.last_reading_at);
  if (Number.isFinite(last) && now - last <= PROBE_STALE_MS) return null;
  return Number.isFinite(last)
    ? `la sonda ${probe.name} no envía datos desde el ${formatDate(last)}: recomendación pausada por falta de datos`
    : `la sonda ${probe.name} todavía no envió datos: recomendación pausada por falta de datos`;
}
