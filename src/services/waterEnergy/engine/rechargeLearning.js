// Lo que la sonda enseña sobre su perfil (aprendido cada hora en el
// servidor): zona radicular activa (de dónde sale el consumo diario) y
// recargas efectivas (cuánto de cada subida queda en esa zona a las
// 24 h y cuánto pasa por debajo).

const num = value => (value == null || value === '' || !Number.isFinite(Number(value)) ? null : Number(value));

export const SOURCE_LABELS = {
  riego: 'Riego registrado',
  'riego y lluvia': 'Riego y lluvia',
  'riego sin pozo registrado': 'Válvula abierta, pozo sin registrar',
  lluvia: 'Lluvia',
  'sin registro': 'Sin riego registrado',
};

export function rootZoneSummary(model, configuredRootCm) {
  const depth = num(model?.active_root_depth_cm);
  const layers = (Array.isArray(model?.consumption_by_depth) ? model.consumption_by_depth : [])
    .map(layer => ({ depthCm: num(layer.depth_cm), lossMm: num(layer.loss_mm) ?? 0, share: num(layer.cum_share) }))
    .filter(layer => layer.depthCm != null)
    .sort((a, b) => a.depthCm - b.depthCm);
  if (depth == null && !layers.length) return null;
  const total = layers.reduce((sum, layer) => sum + layer.lossMm, 0);
  const configured = num(configuredRootCm);
  return {
    activeDepthCm: depth,
    configuredDepthCm: configured,
    shallowerThanConfigured: depth != null && configured != null && depth < configured - 10,
    dailyLossMm: total ? Math.round(total * 10) / 10 : null,
    samples: num(model?.root_zone_samples),
    layers: layers.map(layer => ({ ...layer, part: total ? layer.lossMm / total : 0 })),
  };
}

export function rechargeSummary(model) {
  const s = model?.recharge_summary;
  if (!s || !num(s.events)) return null;
  return {
    events: num(s.events),
    irrigationEvents: num(s.irrigation_events) ?? 0,
    riseMm: num(s.median_rise_mm),
    rootRetainedMm: num(s.median_root_retained_mm),
    belowRootMm: num(s.median_below_root_mm),
    wettingDepthCm: num(s.median_wetting_depth_cm),
    drainageShare: num(s.drainage_share),
    retainedShare: num(s.median_rise_mm) > 0 && num(s.median_root_retained_mm) != null
      ? Math.round((num(s.median_root_retained_mm) / num(s.median_rise_mm)) * 100) : null,
    risePerAppliedMm: num(s.rise_per_applied_mm),
    rootRetainedPerAppliedMm: num(s.root_retained_per_applied_mm),
    rootRetainedPerHourMm: num(s.root_retained_per_hour_mm),
  };
}

// Fila legible de una recarga de la tabla soil_recharge_events.
export function rechargeRow(event) {
  const rise = num(event.rise_mm);
  const root = num(event.root_retained_mm);
  return {
    id: event.id,
    startedAt: event.started_at,
    source: SOURCE_LABELS[event.source] || event.source,
    irrigated: String(event.source || '').startsWith('riego'),
    hours: num(event.irrigation_hours),
    appliedMm: num(event.applied_mm),
    rainMm: num(event.rain_mm),
    riseMm: rise,
    rootRetainedMm: root,
    belowRootMm: num(event.below_root_mm),
    wettingDepthCm: num(event.wetting_depth_cm),
    retainedShare: rise > 0 && root != null ? Math.round((root / rise) * 100) : null,
    complete: event.complete === true,
  };
}
