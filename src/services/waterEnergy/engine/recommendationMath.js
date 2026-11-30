const round1 = n => Math.round(n * 10) / 10;

// Lámina NETA necesaria en el día del cruce para que el punto X+1
// alcance el objetivo. Solo las entradas del día X llegan a X+1.
export function netIrrigationNeeded(targetMm, availableAtHitMm, hitDay, nextDay) {
  const scheduledNetMm = round1(hitDay?.irrigation_mm || 0);
  const effectiveRainMm = round1(hitDay?.effective_rainfall_mm ?? hitDay?.rainfall_mm ?? 0);
  const nextEtcMm = nextDay
    ? round1((nextDay.etc_mm ?? ((nextDay.eto_mm || 0) * (nextDay.kc || 0))) * (nextDay.etc_correction_factor ?? 1))
    : 0;
  return round1(Math.max(0, targetMm - availableAtHitMm - scheduledNetMm - effectiveRainMm + nextEtcMm));
}

// Ningún equipo puede regar más de 24 h en un día. Si el perfil necesita
// más, se recomienda el máximo diario y el resto se repone en el próximo
// riego (el balance lo vuelve a pedir al día siguiente).
export const MAX_DAILY_IRRIGATION_HOURS = 24;
export function capDailyIrrigation(recommendation, rateMmH, areaHa, maxHours = MAX_DAILY_IRRIGATION_HOURS) {
  if (!recommendation || !(rateMmH > 0)) return recommendation;
  const maxMm = Math.floor(rateMmH * maxHours * 10) / 10;
  if (recommendation.recommended_irrigation_mm <= maxMm) return recommendation;
  const neededHours = Math.round(recommendation.recommended_irrigation_mm / rateMmH * 10) / 10;
  return {
    ...recommendation,
    recommended_irrigation_mm: maxMm,
    recommended_irrigation_m3: Math.round(maxMm * (areaHa || 0) * 10),
    uncapped_irrigation_mm: recommendation.recommended_irrigation_mm,
    capped_to_daily_max: true,
    reason: `${recommendation.reason} El perfil necesitaría ${recommendation.recommended_irrigation_mm} mm (${neededHours} h), pero el máximo es ${maxHours} h por día: se recomiendan ${maxMm} mm y el resto se repone en el próximo riego.`,
  };
}

// Riego por goteo: cada turno riega cada 3 o 4 días. La recomendación
// repone lo consumido desde el último riego en esa frecuencia, en lugar
// de esperar a que el perfil caiga al mínimo. Si el perfil llega antes al
// umbral de recarga (Target mín), se adelanta.
export const IRRIGATION_INTERVAL_DAYS = 3;
const addDays = (iso, n) => new Date(Date.parse(`${iso}T12:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
const daysFrom = (from, to) => Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / 86400000);

// scenario: puntos diarios sin riego adicional (el punto de un día no
// incluye el riego de ese día). days: insumos con riegos programados.
export function findIrrigationDay(scenario, days, { threshold, target, lastIrrigationDate = null, intervalDays = IRRIGATION_INTERVAL_DAYS } = {}) {
  if (threshold == null || target == null) return null;
  let last = lastIrrigationDate;
  for (let i = 0; i < (scenario || []).length; i++) {
    const point = scenario[i];
    const dayIdx = (days || []).findIndex(d => d.date === point.date);
    const day = (days || [])[dayIdx];
    const due = last ? addDays(last, intervalDays) : null;
    const byThreshold = point.available_water_mm <= threshold;
    const byCadence = due == null || point.date >= due;
    if (byThreshold || byCadence) {
      const projectedNext = scenario[i + 1];
      const needed = netIrrigationNeeded(target, point.available_water_mm, day,
        projectedNext ? { etc_mm: projectedNext.profile_loss_mm ?? projectedNext.etc_mm } : (days || [])[dayIdx + 1]);
      // Un faltante menor a medio mm es ruido: lo programado ya alcanza.
      if (needed > 0.5) {
        return {
          point, needed,
          trigger: byCadence && due != null ? 'frecuencia' : byThreshold ? 'umbral' : 'sin_riego_previo',
          daysSinceLast: last ? daysFrom(last, point.date) : null,
          scheduledMm: round1(day?.irrigation_mm || 0),
          rainMm: round1(day?.effective_rainfall_mm ?? day?.rainfall_mm ?? 0),
        };
      }
    }
    // Un riego programado reinicia la frecuencia del turno.
    if ((day?.irrigation_mm || 0) > 0) last = point.date;
  }
  return null;
}
