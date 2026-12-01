-- Puntos de lleno y recarga aprendidos de cada sonda (como CropX).
-- Lleno = nivel del perfil completo de la sonda 24 h después del pico
-- de cada recarga (cuando terminó el drenaje rápido). Se toma el
-- percentil 80 de esos niveles en los últimos 60 días con datos.
-- Recarga = lleno × learned_refill_ratio (0,72 por defecto, como CropX;
-- ajustable por modelo). Por ahora solo se muestran al lado de los
-- valores configurados: no cambian las recomendaciones.
alter table public.soil_behavior_models
  add column if not exists learned_full_mm double precision,
  add column if not exists learned_refill_mm double precision,
  add column if not exists learned_refill_ratio double precision not null default 0.72,
  add column if not exists learned_points_samples integer,
  add column if not exists learned_points_at timestamptz,
  add column if not exists learned_points_history jsonb not null default '[]'::jsonb,
  add column if not exists probe_profile_mm double precision,
  add column if not exists probe_profile_at timestamptz;

alter table public.soil_behavior_models
  drop constraint if exists soil_behavior_models_learned_refill_ratio_check;
alter table public.soil_behavior_models
  add constraint soil_behavior_models_learned_refill_ratio_check
  check (learned_refill_ratio > 0.3 and learned_refill_ratio < 1);

comment on column public.soil_behavior_models.learned_full_mm is
  'Lleno aprendido de la sonda de referencia (mm del perfil completo): percentil 80 del nivel 24 h después del pico de cada recarga, 60 días. Null con menos de 3 recargas.';
comment on column public.soil_behavior_models.learned_refill_mm is
  'Recarga aprendida = learned_full_mm × learned_refill_ratio.';
comment on column public.soil_behavior_models.probe_profile_mm is
  'Última suma completa del perfil de la sonda de referencia (mm).';

create or replace function private.calibrate_soil_set_points()
returns void
language sql
security definer
set search_path = public, pg_temp
as $$
with probes as (
  select distinct p.id probe_id,
    (select count(*) from soil_probe_channels c where c.probe_id = p.id and c.sensor_type = 'soil_moisture') n
  from soil_probes p
  join soil_behavior_models m on m.reference_probe_id = p.id),
prof0 as (
  select r.probe_id, r.timestamp ts, sum(r.value) mm
  from sensor_readings r
  join soil_probe_channels c on c.id = r.probe_channel_id
  join probes pr on pr.probe_id = r.probe_id
  where c.sensor_type = 'soil_moisture' and r.timestamp > now() - interval '150 days'
  group by r.probe_id, r.timestamp, pr.n
  -- Perfil completo y sin lecturas en cero (sonda caída).
  having count(*) = pr.n and pr.n > 0 and min(r.value) > 0.5),
last as (select probe_id, max(ts) last_ts from prof0 group by 1),
prof as (
  select p.* from prof0 p join last l using (probe_id)
  where p.ts > l.last_ts - interval '62 days'),
d as (
  select probe_id, ts, mm,
    mm - lag(mm, 12) over w d6, ts - lag(ts, 12) over w gap
  from prof window w as (partition by probe_id order by ts)),
-- Subida de al menos 6 mm (o 2% del perfil) en 6 h = recarga.
f as (select probe_id, ts from d where gap <= interval '7 hours' and d6 >= greatest(6, mm * 0.02)),
g as (
  select probe_id, ts,
    case when ts - lag(ts) over (partition by probe_id order by ts) <= interval '24 hours' then 0 else 1 end ns
  from f),
e as (select probe_id, ts, sum(ns) over (partition by probe_id order by ts) grp from g),
ev as (
  select probe_id, grp, min(ts) s, max(ts) en,
    lead(min(ts)) over (partition by probe_id order by min(ts)) next_s
  from e group by 1, 2),
pk as (
  select ev.*,
    (select p.ts from prof p where p.probe_id = ev.probe_id
       and p.ts between ev.s - interval '6 hours' and ev.en + interval '12 hours'
     order by p.mm desc, p.ts limit 1) peak_ts
  from ev),
post as (
  select pk.probe_id,
    (select p.mm from prof p where p.probe_id = pk.probe_id
       and p.ts between pk.peak_ts + interval '23 hours' and pk.peak_ts + interval '25 hours'
     order by abs(extract(epoch from p.ts - (pk.peak_ts + interval '24 hours'))) limit 1) mm
  from pk
  -- Otra recarga antes de las 24 h ensucia el nivel post-drenaje.
  where pk.peak_ts is not null and (pk.next_s is null or pk.next_s > pk.peak_ts + interval '24 hours')),
fit as (
  select probe_id, count(*) samples, percentile_cont(0.8) within group (order by mm) full_mm
  from post where mm is not null group by 1),
cur as (
  select distinct on (probe_id) probe_id, ts, mm from prof0 order by probe_id, ts desc),
calc as (
  select m.id model_id,
    case when f.samples >= 3 then round(f.full_mm::numeric, 1)::double precision end full_mm,
    coalesce(f.samples, 0) samples, c.mm cur_mm, c.ts cur_ts
  from soil_behavior_models m
  left join fit f on f.probe_id = m.reference_probe_id
  left join cur c on c.probe_id = m.reference_probe_id
  where m.reference_probe_id is not null)
update soil_behavior_models m set
  learned_full_mm = coalesce(calc.full_mm, m.learned_full_mm),
  learned_refill_mm = round((coalesce(calc.full_mm, m.learned_full_mm) * m.learned_refill_ratio)::numeric, 1)::double precision,
  learned_points_samples = case when calc.full_mm is not null then calc.samples else m.learned_points_samples end,
  learned_points_at = case when calc.full_mm is not null then now() else m.learned_points_at end,
  learned_points_history = case
    when calc.full_mm is not null and (m.learned_full_mm is null or abs(calc.full_mm - m.learned_full_mm) >= 1)
    then m.learned_points_history || jsonb_build_object('at', now(), 'full_mm', calc.full_mm,
      'refill_mm', round((calc.full_mm * m.learned_refill_ratio)::numeric, 1), 'samples', calc.samples)
    else m.learned_points_history end,
  probe_profile_mm = coalesce(round(calc.cur_mm::numeric, 1)::double precision, m.probe_profile_mm),
  probe_profile_at = coalesce(calc.cur_ts, m.probe_profile_at)
from calc
where m.id = calc.model_id;
$$;

revoke all on function private.calibrate_soil_set_points() from public, anon, authenticated;

select cron.unschedule('calibrate-soil-set-points')
where exists (select 1 from cron.job where jobname = 'calibrate-soil-set-points');
select cron.schedule('calibrate-soil-set-points', '35 * * * *',
  $$select private.calibrate_soil_set_points()$$);

select private.calibrate_soil_set_points();
