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
