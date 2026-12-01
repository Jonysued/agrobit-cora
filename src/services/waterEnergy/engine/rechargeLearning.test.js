import test from 'node:test';
import assert from 'node:assert/strict';
import { rechargeRow, rechargeSummary, rootZoneSummary } from './rechargeLearning.js';

test('zona radicular activa más corta que la configurada', () => {
  const summary = rootZoneSummary({
    active_root_depth_cm: 30, root_zone_samples: 34,
    consumption_by_depth: [{ depth_cm: 5, loss_mm: 2.45, cum_share: 0.39 }, { depth_cm: 15, loss_mm: 2.43, cum_share: 0.78 }, { depth_cm: 25, loss_mm: 0.78, cum_share: 0.91 }, { depth_cm: 35, loss_mm: 0.6, cum_share: 1 }],
  }, 150);
  assert.equal(summary.activeDepthCm, 30);
  assert.equal(summary.shallowerThanConfigured, true);
  assert.equal(summary.dailyLossMm, 6.3);
  assert.ok(Math.abs(summary.layers.reduce((s, l) => s + l.part, 0) - 1) < 1e-9);
});

test('sin aprendizaje no inventa resumen', () => {
  assert.equal(rootZoneSummary({}, 150), null);
  assert.equal(rechargeSummary({ recharge_summary: { events: 0 } }), null);
});

test('resumen de recargas con proporción retenida', () => {
  const s = rechargeSummary({ recharge_summary: { events: 13, irrigation_events: 2, median_rise_mm: 31, median_root_retained_mm: 12.5, root_retained_per_hour_mm: 2.32 } });
  assert.equal(s.retainedShare, 40);
  assert.equal(s.rootRetainedPerHourMm, 2.32);
});

test('fila de recarga', () => {
  const row = rechargeRow({ id: 'a', source: 'riego sin pozo registrado', rise_mm: 45.6, root_retained_mm: 24.3, complete: true });
  assert.equal(row.irrigated, true);
  assert.equal(row.retainedShare, 53);
  assert.equal(row.source, 'Válvula abierta, pozo sin registrar');
});
