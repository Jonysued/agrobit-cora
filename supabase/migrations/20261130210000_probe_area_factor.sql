-- Factor sonda/lote: la sonda está junto al gotero y registra más agua
-- que la lámina promedio del lote. Se aprende, para cada sonda instalada
-- en un lote con diseño de riego, cuántos mm sube el perfil de la sonda
-- por cada mm aplicado (horas con válvula Y pozo encendidos × mm/h del
-- diseño). El navegador divide el consumo de la sonda por este factor
-- para restarlo en la misma escala en que suma el riego del lote.
alter table public.soil_behavior_models
  add column if not exists probe_area_factor double precision,
  add column if not exists probe_area_factor_samples integer,
  add column if not exists probe_area_factor_at timestamptz;

comment on column public.soil_behavior_models.probe_area_factor is
  'Mediana de (subida del perfil de la sonda / lámina aplicada) en riegos registrados del lote de la sonda (60 días). Null con menos de 3 riegos con respuesta.';

create or replace function private.calibrate_probe_area_factors()
returns void
language sql
security definer
set search_path = public, pg_temp
as $$
with probes as (
  select p.id probe_id, p.lot_id, m.id model_id,
    d.emitter_flow_lh * d.emitters_per_plant * round(10000 / (l.row_spacing * l.plant_spacing)) / 10000.0 rate
  from soil_probes p
  join lots l on l.id = p.lot_id
  join irrigation_designs d on d.lot_id = l.id
  join soil_behavior_models m on m.reference_probe_id = p.id
  where p.active is not false and l.row_spacing > 0 and l.plant_spacing > 0
    and d.emitter_flow_lh > 0 and d.emitters_per_plant > 0),
ev as (
  select e.device_id, e.active, e.occurred_at,
    lead(e.occurred_at) over w nxt, lead(e.active) over w nxt_active
  from irrigation_device_events e
  where e.deleted_at is null
  window w as (partition by e.device_id order by e.occurred_at, e.sequence)),
iv as (select device_id, tstzrange(occurred_at, nxt) r from ev where active and nxt_active = false),
-- Solo cuenta el tiempo con la válvula del lote completo y su pozo encendidos.
ses as (
  select pr.probe_id, pr.model_id, pr.rate, vi.r * wi.r r
  from probes pr
  join irrigation_devices v on v.kind = 'valve' and pr.lot_id = any(v.lot_ids) and coalesce(v.portion, '') = ''
  join iv vi on vi.device_id = v.id
  join iv wi on wi.device_id = v.parent_well_id and vi.r && wi.r),
s2 as (
  select probe_id, model_id, rate, lower(r) s, upper(r) e, extract(epoch from upper(r) - lower(r)) / 3600 h
  from ses where not isempty(r) and upper(r) > now() - interval '60 days'),
prof as (
  select r.probe_id, r.timestamp ts, sum(r.value) mm
  from sensor_readings r
  join soil_probe_channels c on c.id = r.probe_channel_id
  where c.sensor_type = 'soil_moisture' and r.timestamp > now() - interval '62 days'
    and r.probe_id in (select probe_id from probes)
  group by 1, 2
  having count(*) = (select count(*) from soil_probe_channels c2
                     where c2.probe_id = r.probe_id and c2.sensor_type = 'soil_moisture')),
res as (
  select s2.model_id, s2.h * s2.rate applied,
    (select mm from prof where prof.probe_id = s2.probe_id and prof.ts <= s2.s order by ts desc limit 1) before_mm,
    (select max(mm) from prof where prof.probe_id = s2.probe_id and prof.ts between s2.s and s2.e + interval '8 hours') peak_mm
  from s2 where h between 2 and 30),
-- Un riego sin respuesta (< 2 mm) no mojó la zona de la sonda: no enseña el factor.
fit as (
  select model_id, count(*) samples,
    percentile_cont(0.5) within group (order by (peak_mm - before_mm) / applied) factor
  from res
  where before_mm is not null and peak_mm is not null and applied > 0 and peak_mm - before_mm > 2
  group by model_id)
update soil_behavior_models m set
  probe_area_factor = case when f.samples >= 3 then least(3, greatest(0.5, round(f.factor::numeric, 2))) end,
  probe_area_factor_samples = coalesce(f.samples, 0),
  probe_area_factor_at = now()
from soil_behavior_models m2
left join fit f on f.model_id = m2.id
where m.id = m2.id;
$$;

revoke all on function private.calibrate_probe_area_factors() from public, anon, authenticated;

select cron.schedule('calibrate-probe-area-factors', '20 6 * * *',
  $$select private.calibrate_probe_area_factors()$$);

select private.calibrate_probe_area_factors();
