import test from 'node:test';
import assert from 'node:assert/strict';
import { selectGaritaStation, aggregateGaritaObservations } from '../garitaWeather.js';

test('elige únicamente la estación Garita activa, no otra estación de la finca', () => {
  assert.equal(selectGaritaStation([
    { id: 'retamito', name: 'Estación Retamito', active: true },
    { id: 'garita', name: ' Garita ', active: true },
  ])?.id, 'garita');
  assert.equal(selectGaritaStation([{ id: 'retamito', name: 'Estación Retamito' }]), null);
});

test('Garita suma la lluvia, toma el acumulado diario de ET0 y no duplica lecturas', () => {
  const observed = aggregateGaritaObservations([
    { timestamp: '2026-09-25T02:30:00Z', rainfall_mm: 2, et_day_mm: 3, eto_mm: 1 },
    { timestamp: '2026-09-25T02:30:00Z', rainfall_mm: 2, et_day_mm: 3, eto_mm: 1 },
    { timestamp: '2026-09-25T03:30:00Z', rainfall_mm: 1, et_day_mm: 1, eto_mm: 1 },
  ]);
  assert.deepEqual(observed.byDay.get('2026-09-24'), { rain: 2, eto: 3 });
  assert.deepEqual(observed.byDay.get('2026-09-25'), { rain: 1, eto: 1 });
  assert.equal(observed.meanEto, 2);
  assert.equal(observed.lastObservationAt, '2026-09-25T03:30:00Z');
});

test('sin lecturas de Garita no fabrica ET0 observada', () => {
  const observed = aggregateGaritaObservations([]);
  assert.equal(observed.meanEto, null);
  assert.equal(observed.lastObservationAt, null);
});

test('descarta la ET0 de ayer repetida a medianoche antes y después del reinicio', () => {
  const observed = aggregateGaritaObservations([
    // El backend devuelve las lecturas en orden descendente.
    { timestamp: '2026-09-25T03:30:03Z', et_day_mm: 0, eto_mm: 0 },
    { timestamp: '2026-09-25T03:00:03Z', et_day_mm: 5.2, eto_mm: 5.2 },
    { timestamp: '2026-09-25T02:30:03Z', et_day_mm: 5.2, eto_mm: 0 },
    { timestamp: '2026-09-24T03:30:03Z', et_day_mm: 0, eto_mm: 0 },
    { timestamp: '2026-09-24T03:00:03Z', et_day_mm: 4.5, eto_mm: 4.5 },
    { timestamp: '2026-09-24T02:30:03Z', et_day_mm: 4.5, eto_mm: 0 },
  ]);
  assert.equal(observed.byDay.get('2026-09-24').eto, 5.2);
  assert.equal(observed.byDay.get('2026-09-25').eto, 0);
  const beforeReset = aggregateGaritaObservations([
    { timestamp: '2026-09-24T22:00:00Z', et_day_mm: 5.2, eto_mm: 0.1 },
    { timestamp: '2026-09-25T03:00:03Z', et_day_mm: 5.2, eto_mm: 5.2 },
  ]);
  assert.equal(beforeReset.byDay.get('2026-09-25').eto, null);
});

test('tras el reinicio usa sólo la ET0 nueva y agrupa lluvia en fecha argentina', () => {
  const observed = aggregateGaritaObservations([
    { timestamp: '2026-09-25T02:30:00Z', et_day_mm: 5.2, rainfall_mm: 2 },
    { timestamp: '2026-09-25T03:00:00Z', et_day_mm: 5.2, rainfall_mm: 1 },
    { timestamp: '2026-09-25T03:30:00Z', et_day_mm: 0, rainfall_mm: 0 },
    { timestamp: '2026-09-25T13:00:00Z', et_day_mm: 1.3, rainfall_mm: 3 },
  ]);
  assert.deepEqual(observed.byDay.get('2026-09-24'), { rain: 2, eto: 5.2 });
  assert.deepEqual(observed.byDay.get('2026-09-25'), { rain: 4, eto: 1.3 });
});

test('Op 3 NE: Davis midnight carries do not create new rain on Oct 13 or 14', () => {
  const observed=aggregateGaritaObservations([
    {source:'davis',timestamp:'2026-10-13T02:00:04Z',rainfall_mm:2.2},
    {source:'davis',timestamp:'2026-10-13T03:00:05Z',rainfall_mm:2.2},
    {source:'davis',timestamp:'2026-10-13T10:00:04Z',rainfall_mm:25},
    {source:'davis',timestamp:'2026-10-14T03:00:04Z',rainfall_mm:27.2},
    {source:'davis',timestamp:'2026-10-14T03:30:03Z',rainfall_mm:0},
  ]);
  assert.equal(observed.byDay.get('2026-10-12').rain,2.2);
  assert.equal(observed.byDay.get('2026-10-13').rain,25);
  assert.equal(observed.byDay.get('2026-10-14').rain,0);
});
test('retains newly detected late-night rain on the previous date',()=>{
  const observed=aggregateGaritaObservations([
    {source:'davis',timestamp:'2026-10-13T02:30:00Z',rainfall_mm:2},
    {source:'davis',timestamp:'2026-10-13T03:00:00Z',rainfall_mm:3},
    {source:'davis',timestamp:'2026-10-13T03:30:00Z',rainfall_mm:0},
  ]);
  assert.equal(observed.byDay.get('2026-10-12').rain,3);
  assert.equal(observed.byDay.get('2026-10-13').rain,0);
});
test('new boundary increment already normalized by sync is retained exactly once',()=>{
 const rows=[{source:'davis',timestamp:'2026-10-13T02:30:00Z',rainfall_mm:2},
 {source:'davis',timestamp:'2026-10-13T03:00:00Z',rainfall_mm:1,quality_status:'day_boundary_increment'}];
 assert.equal(aggregateGaritaObservations([...rows,rows[1]]).byDay.get('2026-10-12').rain,3);
 assert.equal(aggregateGaritaObservations(rows).byDay.get('2026-10-13').rain,0);
});
test('a flagged duplicate counter stays in the audit ledger but contributes no rain',()=>{
 const result=aggregateGaritaObservations([
  {timestamp:'2026-10-14T15:30:04Z',source:'davis',rainfall_mm:27.2,quality_status:'duplicate_daily_counter'},
  {timestamp:'2026-10-14T16:00:04Z',source:'davis',rainfall_mm:1,quality_status:'ok'}]);
 assert.equal(result.byDay.get('2026-10-14').rain,1);
});
test('Davis measurements stop at the actual sensor reading, not later API response times',async()=>{
 const {observationsThroughStationReading}=await import('../garitaWeather.js');
 const rows=[{timestamp:'2026-10-13T10:00:00Z'},{timestamp:'2026-10-14T15:30:04Z'}];
 assert.deepEqual(observationsThroughStationReading({provider:'davis',last_data_at:'2026-10-13T10:15:00Z'},rows),[rows[0]]);
 assert.deepEqual(observationsThroughStationReading({provider:'generic'},rows),rows);
});

import { dailyReadingCounts, fillWeatherGaps } from '../garitaWeather.js';

const readings = (day, n, et) => Array.from({ length: n }, (_, i) => ({
  timestamp: new Date(Date.parse(`${day}T06:00:00-03:00`) + i * 1800000).toISOString(),
  et_day_mm: et, rainfall_mm: 0,
}));
const merge = (garitaObs, retamitoObs, today = '2026-11-30') => fillWeatherGaps(
  aggregateGaritaObservations(garitaObs), dailyReadingCounts(garitaObs),
  aggregateGaritaObservations(retamitoObs), dailyReadingCounts(retamitoObs), { today });

test('un día con Garita caída usa la ET0 medida por otra estación, no el promedio', () => {
  const merged = merge([...readings('2026-11-14', 30, 7.6), ...readings('2026-11-15', 2, 0.4)],
    [...readings('2026-11-14', 30, 9.4), ...readings('2026-11-15', 30, 5.5), ...readings('2026-11-16', 30, 7.2)]);
  assert.equal(merged.byDay.get('2026-11-14').eto, 7.6);
  assert.equal(merged.byDay.get('2026-11-15').eto, 5.5);
  assert.equal(merged.byDay.get('2026-11-16').eto, 7.2);
  assert.deepEqual(merged.filledDays, ['2026-11-15', '2026-11-16']);
});

test('el día en curso no se reemplaza aunque esté incompleto', () => {
  const merged = merge(readings('2026-11-30', 5, 3), readings('2026-11-30', 30, 6));
  assert.equal(merged.byDay.get('2026-11-30').eto, 3);
  assert.deepEqual(merged.filledDays, []);
});

test('la lluvia de un día reemplazado viene de la estación de respaldo', () => {
  const rainy = readings('2026-11-20', 30, 4).map((r, i) => ({ ...r, rainfall_mm: i === 10 ? 6 : 0 }));
  const merged = merge([], rainy);
  assert.equal(merged.rainEntries.filter(e => e.day === '2026-11-20').reduce((s, e) => s + e.mm, 0), 6);
});
