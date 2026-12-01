import test from 'node:test';
import assert from 'node:assert/strict';
import { learnedScale, modelForProbe } from './learnedSetPoints.js';

const now = Date.parse('2026-12-01T12:00:00Z');
const model = {
  reference_probe_id: 'p1', learned_full_mm: 585.1, learned_refill_mm: 421.3, learned_refill_ratio: 0.72,
  learned_points_samples: 14, probe_profile_mm: 534.5, probe_profile_at: '2026-12-01T09:00:00Z',
};

test('ubica la sonda entre recarga y lleno', () => {
  const scale = learnedScale(model, { now });
  assert.equal(scale.percent, 69);
  assert.equal(scale.status, 'Entre recarga y lleno');
  assert.equal(scale.stale, false);
});

test('una lectura actual pasada por parámetro reemplaza la guardada', () => {
  const scale = learnedScale(model, { currentMm: 600, currentAt: '2026-12-01T11:00:00Z', now });
  assert.equal(scale.status, 'Sobre lleno');
  assert.ok(scale.percent > 100);
});

test('marca la lectura vieja y no inventa escala sin lleno aprendido', () => {
  assert.equal(learnedScale({ ...model, probe_profile_at: '2026-11-14T00:00:00Z' }, { now }).stale, true);
  assert.equal(learnedScale({ ...model, learned_full_mm: null }, { now }), null);
});

test('elige el modelo de la sonda que tiene escala', () => {
  const models = [{ id: 'a', reference_probe_id: 'p1', learned_full_mm: null }, { id: 'b', ...model }];
  assert.equal(modelForProbe(models, 'p1').id, 'b');
  assert.equal(modelForProbe(models, 'otra'), null);
});
