import { backend } from '@/api/backendClient';
import { runUsefulWaterScenario } from './engine/waterBalanceEngine';
import { findIrrigationDay, IRRIGATION_INTERVAL_DAYS } from './engine/recommendationMath';

// ============================================================
// irrigationRecommendationService — recomendación de riego V2
// (agua útil en mm), para riego por goteo.
//
//  · FRECUENCIA: cada turno riega cada 3–4 días. El día recomendado es
//    el primero del forecast a 3 días del último riego (registrado o
//    programado); si antes el agua útil cae al umbral de recarga
//    (Target mín), se adelanta a ese día.
//  · CANTIDAD: se repone lo consumido desde el último riego, es decir
//    lo necesario para volver al Target máx (nunca se lo supera).
//    El escenario YA INCLUYE los riegos programados: la recomendación
//    es el aporte ADICIONAL sobre lo ya programado ese día.
//  · recommended_irrigation_mm = necesarios / eficiencia de recarga.
//    Volumen, horas, kWh y costo usan los mm APLICADOS (brutos). El
//    tope de 24 h por día se aplica después (capDailyIrrigation).
// ============================================================
const round1 = n => Math.round(n * 10) / 10;

export const irrigationRecommendationService = {
  withRecommendation(config, lot, startMm, days, scenarioWithoutIrrigation, efficiency, recentRecharge = false, pendingTodayMm = 0,
    { lastIrrigationDate = null, intervalDays = IRRIGATION_INTERVAL_DAYS } = {}) {
    const threshold = config.recharge_threshold_mm;
    const target = config.target_water_mm;
    if (threshold == null || target == null) {
      return { recommendation: null, scenarioWithIrrigation: scenarioWithoutIrrigation };
    }
    // Goteo: el turno riega cada 3-4 días y repone lo consumido desde el
    // último riego. Si el perfil llega antes al umbral, se adelanta.
    const found = findIrrigationDay(scenarioWithoutIrrigation, days, {
      threshold, target, lastIrrigationDate, intervalDays,
    });
    const hit = found?.point || null;
    const neededMm = found?.needed || 0;
    const discountNotes = [];
    if (found?.scheduledMm > 0) discountNotes.push(`${found.scheduledMm} mm netos de riego ya programados para ese día`);
    if (found?.rainMm > 0) discountNotes.push(`${found.rainMm} mm de lluvia efectiva prevista para ese día`);
    if (!hit) return { recommendation: null, scenarioWithIrrigation: scenarioWithoutIrrigation };

    // Riego a APLICAR = necesidad / eficiencia de recarga del suelo.
    // Redondeo hacia ARRIBA al décimo: evita recomendar una lámina que,
    // por redondeo, no alcance el objetivo neto calculado.
    const eff = efficiency != null && efficiency > 0 ? efficiency : 1;
    const grossMm = Math.ceil(neededMm / eff * 10) / 10;
    const deliveredNetMm = round1(grossMm * eff);
    const volumeM3 = Math.round(grossMm * (lot.area_ha || 0) * 10); // 1 mm × 1 ha = 10 m³
    const recommendation = {
      lot_id: lot.id,
      profile_recharge_needed_mm: neededMm,
      recommended_irrigation_mm: grossMm,
      recommended_irrigation_m3: volumeM3,
      recommended_start_date: hit.date,
      days_to_threshold: hit.day,
      trigger: found.trigger,
      reason: `${found.trigger === 'frecuencia'
        ? `Riego de frecuencia: ${found.daysSinceLast} días desde el último riego (cada ${intervalDays}–${intervalDays + 1} días).`
        : found.trigger === 'umbral'
          ? `El agua útil del perfil llega al umbral de recarga (${threshold} mm) antes de la frecuencia de riego.`
          : 'No hay riegos registrados recientes del lote.'} Se repone lo consumido: el perfil necesita incorporar ${neededMm} mm para volver al Target máx (${target} mm), sin pasarlo${discountNotes.length ? `; se descuentan ${discountNotes.join(', ')}` : ''}. Con la eficiencia de recarga (${Math.round(eff * 100)}%) eso exige aplicar ${grossMm} mm.`,
      status: 'activa',
    };
    // Escenario CON riego: los mm NETOS de la recomendación se suman
    // a lo ya programado ese día (grossMm × eff = neededMm).
    const scenarioWithIrrigation = runUsefulWaterScenario(startMm, config, days.map(d => (
      d.date === hit.date ? { ...d, irrigation_mm: round1((d.irrigation_mm || 0) + deliveredNetMm) } : d
    )), recentRecharge, pendingTodayMm);
    return { recommendation, scenarioWithIrrigation };
  },

  // Persistencia de una recomendación (registro histórico).
  // profile_recharge_needed_mm es un valor de cálculo de la UI: no
  // forma parte del registro persistido.
  async save(recommendation) {
    const { profile_recharge_needed_mm, ...persist } = recommendation;
    return backend.entities.IrrigationRecommendation.create({
      ...persist,
      created_at: new Date().toISOString(),
    });
  },
};
