// Una única estación observada para reconstrucción y calibración de todos los lotes.
// El pronóstico futuro se obtiene por separado en weatherService.
export const GARITA_NAME = 'garita';

export function selectGaritaStation(stations) {
  return (stations || []).find(s => s.name?.trim().toLocaleLowerCase('es-AR') === GARITA_NAME && s.active !== false) || null;
}

const round1 = n => Math.round(n * 10) / 10;
const dayKeyFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Argentina/Buenos_Aires', year: 'numeric', month: '2-digit', day: '2-digit',
});
const dayKey = timestamp => dayKeyFormatter.format(new Date(timestamp));
const localHourFormatter = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'America/Argentina/Buenos_Aires', hour: '2-digit', hourCycle: 'h23',
});
const localHour = timestamp => Number(localHourFormatter.format(new Date(timestamp)));
const localMinuteFormatter = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'America/Argentina/Buenos_Aires', minute: '2-digit',
});
const localMinute = timestamp => Number(localMinuteFormatter.format(new Date(timestamp)));


// Legacy Davis rows at local midnight contain yesterday's counter, not
// rain in a new interval. Keep the original rows and normalize on read.
// A remainder not seen before midnight is retained on yesterday's date.
export function normalizedRainObservations(observations) {
  const rows = [...new Map((observations || []).filter(o => Number.isFinite(Date.parse(o.timestamp)))
    .map(o => [o.timestamp, o])).values()].sort((a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp));
  const rawTotals = new Map();
  const entries = [];
  for (const row of rows) {
    // Keep rejected raw records for audit, without transferring their rain.
    if (row.quality_status === 'duplicate_daily_counter') continue;
    const day = dayKey(row.timestamp);
    const rain = Math.max(0, Number(row.rainfall_mm) || 0);
    const previousDay = dayKey(Date.parse(row.timestamp) - 86400000);
    const davis = row.source === 'davis';
    const boundary = davis && localHour(row.timestamp) === 0 && localMinute(row.timestamp) < 15;
    if (boundary && row.quality_status === 'day_boundary_increment') {
      if (rain > 0) entries.push({ time: Date.parse(`${day}T00:00:00-03:00`) - 1,
        day: previousDay, mm: rain });
      continue;
    }
    if (boundary) {
      const previous = rawTotals.get(previousDay);
      // Without yesterday's counter the carry is ambiguous: don't invent
      // rain in today's balance. Original observations remain intact.
      const remainder = previous == null ? 0 : Math.max(0, rain - previous);
      if (remainder > 0) entries.push({ time: Date.parse(`${day}T00:00:00-03:00`) - 1,
        day: previousDay, mm: round1(remainder) });
    } else if (rain > 0) entries.push({ time: Date.parse(row.timestamp), day, mm: rain });
    rawTotals.set(day, (rawTotals.get(day) || 0) + rain);
  }
  return entries;
}

export function aggregateGaritaObservations(observations) {
  const raw = new Map();
  const seen = new Set();
  let lastObservationAt = null;
  // El proveedor conserva el acumulado de AYER en la primera lectura de
  // medianoche y lo reinicia luego. Procesar en orden permite descartar
  // esas lecturas antes de calcular el máximo del día local.
  const chronological = [...(observations || [])].sort((a, b) => new Date(a.timestamp) - new Date(b.timestamp));
  for (const o of chronological) {
    if (!o.timestamp || Number.isNaN(new Date(o.timestamp).getTime())) continue;
    // La sincronización puede copiar una lectura a varias fincas. Se cuenta
    // una sola vez para evitar duplicar lluvia y ET0 de la misma estación.
    if (seen.has(o.timestamp)) continue;
    seen.add(o.timestamp);
    if (!lastObservationAt || new Date(o.timestamp) > new Date(lastObservationAt)) lastObservationAt = o.timestamp;
    const day = dayKey(o.timestamp);
    const cur = raw.get(day) || { rain: 0, etoSum: 0, etoN: 0, etDayMax: null, lastEt: null, awaitingReset: false };
    // Rain is normalized separately, including the midnight carry.
    if (o.et_day_mm != null) {
      const et = Number(o.et_day_mm);
      if (cur.lastEt != null && cur.lastEt - et >= 0.5) {
        // Reinicio dentro del mismo día: todo el máximo previo era de ayer.
        cur.etDayMax = null;
        cur.etoSum = 0;
        cur.etoN = 0;
        cur.awaitingReset = false;
      } else if (cur.lastEt == null && localHour(o.timestamp) === 0 && localMinute(o.timestamp) < 15 && et >= 0.5) {
        // Si todavía no llegó la lectura de reinicio, no presentar el
        // acumulado arrastrado como ET0 medida de hoy.
        cur.awaitingReset = true;
      }
      cur.lastEt = et;
      if (!cur.awaitingReset && et > (cur.etDayMax ?? -Infinity)) cur.etDayMax = et;
    }
    if (!cur.awaitingReset && o.eto_mm > 0) { cur.etoSum += o.eto_mm; cur.etoN++; }
    raw.set(day, cur);
  }
  const rainEntries = normalizedRainObservations(observations);
  for (const entry of rainEntries) {
    if (raw.has(entry.day)) raw.get(entry.day).rain += entry.mm;
  }
  const byDay = new Map();
  raw.forEach((v, day) => byDay.set(day, {
    rain: round1(v.rain),
    eto: v.etDayMax != null ? round1(v.etDayMax) : (v.etoN ? round1(v.etoSum) : null),
  }));
  const dailyEtos = [...byDay.values()].map(v => v.eto).filter(v => v != null);
  const meanEto = dailyEtos.length ? round1(dailyEtos.reduce((s, v) => s + v, 0) / dailyEtos.length) : null;
  return { byDay, meanEto, lastObservationAt, rainEntries };
}

// Old API response timestamps must not make an offline Davis sensor look fresh.
export function observationsThroughStationReading(station, observations) {
  const reading = Date.parse(station?.last_data_at);
  if (station?.provider !== 'davis' || !Number.isFinite(reading)) return observations;
  return observations.filter(row => Date.parse(row.timestamp) <= reading);
}

// Lecturas únicas por día local (una estación puede copiar cada lectura a varias fincas).
export function dailyReadingCounts(observations) {
  const seen = new Set();
  const counts = new Map();
  for (const o of observations || []) {
    if (!o.timestamp || Number.isNaN(Date.parse(o.timestamp)) || seen.has(o.timestamp)) continue;
    seen.add(o.timestamp);
    const day = dayKey(o.timestamp);
    counts.set(day, (counts.get(day) || 0) + 1);
  }
  return counts;
}

// Un día de Garita con pocas lecturas (estación caída) no tiene ET0 ni
// lluvia confiables. Antes de recurrir al promedio histórico de Garita
// se usa lo medido ese mismo día por otra estación del campo. El día en
// curso nunca se reemplaza: siempre está incompleto.
export const MIN_DAILY_READINGS = 24;
export function fillWeatherGaps(primary, primaryCounts, backup, backupCounts, { today = null, minReadings = MIN_DAILY_READINGS } = {}) {
  const byDay = new Map(primary.byDay);
  const filledDays = [];
  if (backup) {
    for (const [day, value] of backup.byDay) {
      if (day === today) continue;
      const own = byDay.get(day);
      if (own && own.eto != null && (primaryCounts.get(day) || 0) >= minReadings) continue;
      if ((backupCounts.get(day) || 0) < minReadings || value.eto == null) continue;
      byDay.set(day, { ...own, rain: value.rain, eto: value.eto });
      filledDays.push(day);
    }
  }
  filledDays.sort();
  // La lluvia normalizada viaja aparte: los días reemplazados toman la de respaldo.
  const replaced = new Set(filledDays);
  const rainEntries = primary.rainEntries
    ? [...primary.rainEntries.filter(entry => !replaced.has(entry.day)),
      ...(backup?.rainEntries || []).filter(entry => replaced.has(entry.day))]
    : primary.rainEntries;
  return { ...primary, byDay, rainEntries, filledDays };
}
