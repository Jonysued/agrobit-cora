import test from 'node:test';
import assert from 'node:assert/strict';
import { capDailyIrrigation } from './recommendationMath.js';

const rec = mm => ({ recommended_irrigation_mm: mm, recommended_irrigation_m3: mm * 65, reason: 'Base.' });

test('una recomendación de más de 24 h se limita al máximo diario', () => {
  const capped = capDailyIrrigation(rec(52), 1.16, 6.5);
  assert.equal(capped.recommended_irrigation_mm, 27.8); // 1,16 mm/h × 24 h
  assert.equal(capped.recommended_irrigation_m3, 1807);
  assert.equal(capped.uncapped_irrigation_mm, 52);
  assert.equal(capped.capped_to_daily_max, true);
  assert.ok(capped.reason.includes('24 h por día'));
});

test('una recomendación dentro de 24 h no cambia', () => {
  const original = rec(20);
  assert.equal(capDailyIrrigation(original, 1.16, 6.5), original);
});

test('sin intensidad de riego conocida no se puede limitar ni inventar horas', () => {
  const original = rec(60);
  assert.equal(capDailyIrrigation(original, null, 6.5), original);
});

import { findIrrigationDay } from './recommendationMath.js';

// Perfil que pierde 5 mm por día desde 100 mm; umbral 40, objetivo 100.
const dates = ['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05', '2026-12-06'];
const scenario = dates.map((date, i) => ({ date, available_water_mm: 95 - i * 5, profile_loss_mm: 5 }));
const days = dates.map(date => ({ date, irrigation_mm: 0, effective_rainfall_mm: 0 }));
const config = { threshold: 40, target: 100 };

test('a los 3 días del último riego repone lo consumido, sin esperar al mínimo', () => {
  const hit = findIrrigationDay(scenario, days, { ...config, lastIrrigationDate: '2026-11-30' });
  assert.equal(hit.point.date, '2026-12-03');
  assert.equal(hit.trigger, 'frecuencia');
  assert.equal(hit.daysSinceLast, 3);
  assert.equal(hit.needed, 20); // 100 − 85 + 5 del día siguiente
});

test('si el perfil cae al mínimo antes de la frecuencia, se adelanta', () => {
  const dry = scenario.map(p => ({ ...p, available_water_mm: p.available_water_mm - 52 }));
  const hit = findIrrigationDay(dry, days, { ...config, lastIrrigationDate: '2026-11-30' });
  assert.equal(hit.point.date, '2026-12-02');
  assert.equal(hit.trigger, 'umbral');
});

test('un riego ya programado corre la frecuencia', () => {
  const scheduled = days.map(d => d.date === '2026-12-02' ? { ...d, irrigation_mm: 20 } : d);
  const after = scenario.map(p => p.date >= '2026-12-03' ? { ...p, available_water_mm: p.available_water_mm + 20 } : p);
  const hit = findIrrigationDay(after, scheduled, { ...config, lastIrrigationDate: '2026-11-30' });
  assert.equal(hit.point.date, '2026-12-05');
});

test('sin riegos previos conocidos recomienda reponer desde el primer día con faltante', () => {
  const hit = findIrrigationDay(scenario, days, config);
  assert.equal(hit.point.date, '2026-12-01');
  assert.equal(hit.trigger, 'sin_riego_previo');
});

test('sin faltante no hay recomendación', () => {
  const full = scenario.map(p => ({ ...p, available_water_mm: 100, profile_loss_mm: 0 }));
  assert.equal(findIrrigationDay(full, days, { ...config, lastIrrigationDate: '2026-11-30' }), null);
});
