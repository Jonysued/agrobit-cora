import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deviceStatus, duration, liveSessionSeconds, parseQr, qrUrl } from './monitoringUtils.js';
import QRCode from 'qrcode';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { PNG } = require('pngjs');
const { QRCodeReader, RGBLuminanceSource, HybridBinarizer, BinaryBitmap } = require('@zxing/library');
const well = { id: 'w', kind: 'well', current_active: true };
const valve = { id: 'v', kind: 'valve', current_active: true, parent_well_id: 'w' };
test('open valve requires a recorded powered well; off and closed use red', () => {
  assert.equal(deviceStatus(valve, [well]).effective, true);
  assert.equal(deviceStatus(valve, [{ ...well, current_active: false }]).color, '#f97316');
  assert.equal(deviceStatus({ ...valve, current_active: false }, [well]).color, '#dc2626');
  assert.equal(deviceStatus({ ...well, current_active: false }, []).color, '#dc2626');
  assert.equal(deviceStatus(valve, []).effective, false);
  assert.equal(deviceStatus({ ...well, current_active: null }, []).label, 'Sin registro');
});
test('live effective time pauses with well off and completed sessions stay fixed', () => {
  const session = { duration_seconds: 600, effective_seconds: 300, ended_at: null, calculated_at: '2026-10-01T02:59:50Z' };
  const now = Date.parse('2026-10-01T03:00:10Z');
  assert.deepEqual(liveSessionSeconds(session, valve, [well], now), { duration: 620, effective: 320 });
  assert.deepEqual(liveSessionSeconds(session, valve, [{ ...well, current_active: false }], now), { duration: 620, effective: 300 });
  assert.deepEqual(liveSessionSeconds({ ...session, ended_at: '2026-10-01T03:00:00Z' }, valve, [well], now), { duration: 600, effective: 300 });
});
test('QR token round trips without interpreting arbitrary URLs as equipment', () => {
  const token = '7e0c42c7-11b5-481c-83a7-b370865ba8a3';
  assert.equal(parseQr(qrUrl(token)), token);
  assert.equal(parseQr('https://example.com/not-a-device'), null);
  assert.equal(parseQr('javascript:alert(1)'), null);
  assert.equal(duration(90061), '25 h 01 min 01 s');
});
test('printed QR image decodes to the equipment deep link', async () => {
  const token = '7e0c42c7-11b5-481c-83a7-b370865ba8a3';
  const buffer = await QRCode.toBuffer(qrUrl(token), { width: 600, margin: 4, errorCorrectionLevel: 'M' });
  const png = PNG.sync.read(buffer);
  const pixels = new Uint8ClampedArray(png.width * png.height);
  for (let i = 0; i < pixels.length; i++) pixels[i] = png.data[i * 4];
  const image = new BinaryBitmap(new HybridBinarizer(new RGBLuminanceSource(pixels, png.width, png.height)));
  assert.equal(new QRCodeReader().decode(image).getText(), qrUrl(token));
});

test('una válvula abierta con otro pozo muestra con cuál está regando', async () => {
  const { deviceStatus } = await import('./monitoringUtils.js');
  const devices = [{ id: 'w2', kind: 'well', name: '2', current_active: false }, { id: 'w1', kind: 'well', name: '1', current_active: true }];
  const valve = { kind: 'valve', current_active: true, parent_well_id: 'w2', current_supply_well_id: 'w1' };
  assert.deepEqual(deviceStatus(valve, devices), { color: '#16a34a', label: 'Abierta · regando con Pozo 1', effective: true });
  assert.equal(deviceStatus({ ...valve, current_supply_well_id: null }, devices).label, 'Abierta · pozo apagado');
});

test('con el pozo asignado apagado hay que elegir con qué pozo se riega', async () => {
  const { supplyWellChoice, supplyWellParam } = await import('./monitoringUtils.js');
  const valve = { kind: 'valve', parent_well_id: 'w2' };
  const wells = [{ id: 'w2', name: '2', current_active: false }, { id: 'w1', name: '1', current_active: true }, { id: 'w3', name: '3', current_active: false }];
  const choice = supplyWellChoice(valve, wells);
  assert.equal(choice.required, true);
  assert.equal(choice.defaultId, null);
  assert.deepEqual(choice.options.map(w => w.id), ['w1', 'w2', 'w3']); // encendidos primero
  assert.equal(supplyWellParam(valve, 'w1'), 'w1');
  assert.equal(supplyWellParam(valve, 'w2'), null);
});

test('con el pozo asignado encendido se sugiere ese y no es obligatorio cambiarlo', async () => {
  const { supplyWellChoice } = await import('./monitoringUtils.js');
  const choice = supplyWellChoice({ kind: 'valve', parent_well_id: 'w2' }, [{ id: 'w2', name: '2', current_active: true }, { id: 'w1', name: '1', current_active: true }]);
  assert.equal(choice.required, false);
  assert.equal(choice.defaultId, 'w2');
});

test('un pozo o un QR sin verificar no preguntan nada', async () => {
  const { supplyWellChoice } = await import('./monitoringUtils.js');
  assert.equal(supplyWellChoice({ kind: 'well' }, [{ id: 'w1' }]).ask, false);
  assert.equal(supplyWellChoice({ kind: 'valve', parent_well_id: 'w2' }, []).ask, false);
});
