import test from 'node:test';
import assert from 'node:assert/strict';
import { probeDataWarning } from './probeStatus.js';

const now = Date.parse('2026-11-30T19:00:00Z');

test('una sonda sin datos hace más de 12 h pausa la recomendación', () => {
  const warning = probeDataWarning({ name: 'glonet', last_reading_at: '2026-11-14T00:00:00Z' }, now);
  assert.ok(warning.includes('glonet'));
  assert.ok(warning.includes('pausada por falta de datos'));
});

test('una sonda con datos recientes no pausa nada', () => {
  assert.equal(probeDataWarning({ name: 'OPERACION1', last_reading_at: '2026-11-30T18:00:00Z' }, now), null);
});

test('una sonda que nunca transmitió también pausa', () => {
  assert.ok(probeDataWarning({ name: 'nueva', last_reading_at: null }, now).includes('todavía no envió datos'));
});

test('sin sonda vinculada o con la sonda dada de baja no hay pausa', () => {
  assert.equal(probeDataWarning(null, now), null);
  assert.equal(probeDataWarning({ name: 'vieja', active: false, last_reading_at: null }, now), null);
});
