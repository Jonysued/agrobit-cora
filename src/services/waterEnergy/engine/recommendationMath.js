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
