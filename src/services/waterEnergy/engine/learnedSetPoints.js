// Escala aprendida de la sonda (como CropX). El servidor aprende cada
// hora, para cada modelo de suelo, el LLENO de su sonda de referencia
// (nivel del perfil 24 h después del pico de cada recarga, percentil 80
// de los últimos 60 días) y la RECARGA = lleno × proporción (0,72 por
// defecto). Acá se ubica la lectura actual entre esos dos puntos.
// Por ahora es solo comparación: no cambia las recomendaciones.
import { PROBE_STALE_MS } from './probeStatus.js';

const round1 = value => Math.round(value * 10) / 10;

export function learnedScale(model, { currentMm, currentAt, now = Date.now() } = {}) {
  const fullMm = Number(model?.learned_full_mm);
  const refillMm = Number(model?.learned_refill_mm);
  if (!Number.isFinite(fullMm) || !Number.isFinite(refillMm) || fullMm <= refillMm) return null;
  const mm = Number.isFinite(currentMm) ? currentMm : Number(model.probe_profile_mm);
  const at = currentAt ?? model.probe_profile_at ?? null;
  const time = Date.parse(at);
  const hasCurrent = Number.isFinite(mm);
  const percent = hasCurrent ? Math.round(((mm - refillMm) / (fullMm - refillMm)) * 100) : null;
  return {
    fullMm: round1(fullMm),
    refillMm: round1(refillMm),
    ratio: Number(model.learned_refill_ratio) || null,
    samples: model.learned_points_samples ?? null,
    learnedAt: model.learned_points_at ?? null,
    history: Array.isArray(model.learned_points_history) ? model.learned_points_history : [],
    currentMm: hasCurrent ? round1(mm) : null,
    currentAt: at,
    stale: !Number.isFinite(time) || now - time > PROBE_STALE_MS,
    percent,
    status: percent == null ? null : percent > 100 ? 'Sobre lleno' : percent < 0 ? 'Bajo recarga' : 'Entre recarga y lleno',
  };
}

// Modelo con escala aprendida cuya sonda de referencia es esta sonda.
export function modelForProbe(models, probeId) {
  const candidates = (models || []).filter(model => model.reference_probe_id === probeId);
  return candidates.find(model => Number.isFinite(Number(model.learned_full_mm)) && model.learned_full_mm != null) || candidates[0] || null;
}
