-- Aprendizaje continuo de las sondas:
-- 1) Zona radicular activa: en los días sin recarga, cuánto baja cada
--    profundidad. La zona activa llega hasta donde se acumula el 90% del
--    consumo (como la "zona radicular efectiva" de CropX).
-- 2) Recargas efectivas: cada subida del perfil (riego o lluvia) queda
--    registrada con lo que entró, hasta dónde llegó, cuánto quedó en la
--    zona activa a las 24 h y cuánto pasó por debajo. Se cruza con el
--    riego registrado (válvula ∩ pozo) y la lluvia de la estación.
alter table public.soil_behavior_models
  add column if not exists active_root_depth_cm double precision,
  add column if not exists consumption_by_depth jsonb,
  add column if not exists root_zone_samples integer,
  add column if not exists root_zone_at timestamptz,
  add column if not exists recharge_summary jsonb;

create table if not exists public.soil_recharge_events (
  id uuid primary key default gen_random_uuid(),
  probe_id text not null references public.soil_probes(id) on delete cascade,
  lot_id text,
  started_at timestamptz not null,
  peak_at timestamptz not null,
  post_at timestamptz,
  before_mm double precision not null,
  peak_mm double precision not null,
  post_mm double precision,
  rise_mm double precision not null,
  retained_mm double precision,
  root_retained_mm double precision,
  below_root_mm double precision,
  active_root_depth_cm double precision,
  wetting_depth_cm double precision,
  depth_changes jsonb not null default '[]'::jsonb,
  irrigation_hours double precision not null default 0,
  applied_mm double precision,
  rain_mm double precision not null default 0,
  source text not null,
  complete boolean not null default false,
  computed_at timestamptz not null default now(),
  unique (probe_id, started_at)
);

create index if not exists soil_recharge_events_probe_peak_idx on public.soil_recharge_events (probe_id, peak_at desc);

comment on table public.soil_recharge_events is
  'Recargas medidas por cada sonda: subida del perfil, profundidad alcanzada, agua que queda en la zona radicular activa a las 24 h y agua que pasa por debajo. Se recalcula cada hora (últimos 75 días); lo anterior queda como historial.';

alter table public.soil_recharge_events enable row level security;
drop policy if exists soil_recharge_events_select_authenticated on public.soil_recharge_events;
create policy soil_recharge_events_select_authenticated on public.soil_recharge_events
  for select to authenticated using (true);
drop policy if exists regador_module_boundary on public.soil_recharge_events;
create policy regador_module_boundary on public.soil_recharge_events
  as restrictive for all to authenticated using (not (select private.is_regador()));
revoke all on public.soil_recharge_events from anon;
grant select on public.soil_recharge_events to authenticated;

create or replace function private.learn_probe_recharges()
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  -- Lecturas por profundidad (últimos 75 días + margen) de las sondas activas.
  create temp table rd on commit drop as
  select r.probe_id, c.depth_cm::double precision depth_cm, r.timestamp ts, r.value::double precision value
  from sensor_readings r
  join soil_probe_channels c on c.id = r.probe_channel_id and c.sensor_type = 'soil_moisture'
  join soil_probes p on p.id = r.probe_id and p.active is not false
  where r.timestamp > now() - interval '78 days';

  create temp table nch on commit drop as
  select probe_id, count(*) n from soil_probe_channels where sensor_type = 'soil_moisture' group by 1;

  create temp table prof on commit drop as
  select rd.probe_id, rd.ts, sum(rd.value) mm
  from rd join nch using (probe_id)
  group by rd.probe_id, rd.ts, nch.n
  having count(*) = nch.n and min(rd.value) > 0.5;
  create index on prof (probe_id, ts);

  -- 1) Zona radicular activa (días 06:00→06:00 en que el perfil bajó).
  with day as (
    select a.probe_id, a.ts from prof a
    join prof b on b.probe_id = a.probe_id and b.ts = a.ts + interval '1 day'
    where extract(hour from a.ts at time zone 'America/Argentina/Buenos_Aires') = 6
      and extract(minute from a.ts) = 0 and a.ts > now() - interval '45 days'
      and b.mm - a.mm < 0 and b.mm - a.mm > -25),
  per as (
    select d.probe_id, a.depth_cm, count(*) n,
      percentile_cont(0.5) within group (order by greatest(0, a.value - b.value)) loss
    from day d
    join rd a on a.probe_id = d.probe_id and a.ts = d.ts
    join rd b on b.probe_id = d.probe_id and b.ts = d.ts + interval '1 day' and b.depth_cm = a.depth_cm
    group by 1, 2),
  cum as (
    select per.*, sum(loss) over (partition by probe_id order by depth_cm) / nullif(sum(loss) over (partition by probe_id), 0) share
    from per),
  fit as (
    select probe_id, min(n) samples,
      min(depth_cm + 5) filter (where share >= 0.9) root_cm,
      jsonb_agg(jsonb_build_object('depth_cm', depth_cm, 'loss_mm', round(loss::numeric, 2), 'cum_share', round(share::numeric, 2)) order by depth_cm) by_depth
    from cum group by 1)
  update soil_behavior_models m set
    active_root_depth_cm = case when f.samples >= 5 then f.root_cm else m.active_root_depth_cm end,
    consumption_by_depth = case when f.samples >= 5 then f.by_depth else m.consumption_by_depth end,
    root_zone_samples = f.samples,
    root_zone_at = case when f.samples >= 5 then now() else m.root_zone_at end
  from fit f where f.probe_id = m.reference_probe_id;

  -- 2) Recargas: subida ≥ 6 mm (o 2% del perfil) en 6 h.
  create temp table ev on commit drop as
  with d as (
    select probe_id, ts, mm, mm - lag(mm, 12) over w d6, ts - lag(ts, 12) over w gap
    from prof window w as (partition by probe_id order by ts)),
  f as (select probe_id, ts from d where gap <= interval '7 hours' and d6 >= greatest(6, mm * 0.02)),
  g as (
    select probe_id, ts,
      case when ts - lag(ts) over (partition by probe_id order by ts) <= interval '24 hours' then 0 else 1 end ns
    from f),
  e as (select probe_id, ts, sum(ns) over (partition by probe_id order by ts) grp from g),
  ev0 as (select probe_id, min(ts) s, max(ts) en from e group by probe_id, grp)
  select ev0.probe_id, ev0.s, ev0.en,
    lead(ev0.s) over (partition by ev0.probe_id order by ev0.s) next_s,
    (select p.ts from prof p where p.probe_id = ev0.probe_id
       and p.ts between ev0.s - interval '7 hours' and ev0.s order by p.mm, p.ts desc limit 1) before_ts,
    (select p.ts from prof p where p.probe_id = ev0.probe_id
       and p.ts between ev0.s - interval '6 hours' and ev0.en + interval '12 hours' order by p.mm desc, p.ts limit 1) peak_ts
  from ev0;

  alter table ev add column post_ts timestamptz;
  update ev set post_ts = (
    select p.ts from prof p where p.probe_id = ev.probe_id
      and p.ts between ev.peak_ts + interval '23 hours' and ev.peak_ts + interval '25 hours'
    order by abs(extract(epoch from p.ts - (ev.peak_ts + interval '24 hours'))) limit 1);

  delete from soil_recharge_events where started_at > now() - interval '75 days';

  insert into soil_recharge_events (
    probe_id, lot_id, started_at, peak_at, post_at, before_mm, peak_mm, post_mm, rise_mm, retained_mm,
    root_retained_mm, below_root_mm, active_root_depth_cm, wetting_depth_cm, depth_changes,
    irrigation_hours, applied_mm, rain_mm, source, complete, computed_at)
  select x.probe_id, x.lot_id, x.before_ts, x.peak_ts, x.post_ts,
    round(x.before_mm::numeric, 1), round(x.peak_mm::numeric, 1), round(x.post_mm::numeric, 1),
    round((x.peak_mm - x.before_mm)::numeric, 1),
    round((x.post_mm - x.before_mm)::numeric, 1),
    round(x.root_change::numeric, 1), round(x.below_change::numeric, 1),
    x.root_cm, x.wetting_cm, x.depths,
    round((case when x.hours > 0.25 then x.hours else coalesce(x.valve_hours, 0) end)::numeric, 2),
    round(((case when x.hours > 0.25 then x.hours else x.valve_hours end) * x.rate)::numeric, 1),
    round(coalesce(x.rain, 0)::numeric, 1),
    case when coalesce(x.hours, 0) > 0.25 and coalesce(x.rain, 0) >= 2 then 'riego y lluvia'
         when coalesce(x.hours, 0) > 0.25 then 'riego'
         when coalesce(x.valve_hours, 0) > 0.25 then 'riego sin pozo registrado'
         when coalesce(x.rain, 0) >= 2 then 'lluvia'
         else 'sin registro' end,
    x.post_ts is not null and (x.next_s is null or x.next_s > x.peak_ts + interval '24 hours'),
    now()
  from (
    select ev.*, sp.lot_id,
      coalesce((select m.active_root_depth_cm from soil_behavior_models m
                where m.reference_probe_id = ev.probe_id and m.active_root_depth_cm is not null limit 1), 60) root_cm,
      (select mm from prof p where p.probe_id = ev.probe_id and p.ts = ev.before_ts) before_mm,
      (select mm from prof p where p.probe_id = ev.probe_id and p.ts = ev.peak_ts) peak_mm,
      (select mm from prof p where p.probe_id = ev.probe_id and p.ts = ev.post_ts) post_mm,
      dz.depths, dz.wetting_cm, dz.root_change, dz.below_change,
      irr.hours, irr.valve_hours, irr.rate, rain.mm rain
    from ev
    join soil_probes sp on sp.id = ev.probe_id
    -- Cambio por profundidad: antes → pico → 24 h después del pico.
    left join lateral (
      select jsonb_agg(jsonb_build_object('depth_cm', a.depth_cm,
               'before', round(a.value::numeric, 1),
               'peak', round(pk.value::numeric, 1),
               'post', round(po.value::numeric, 1)) order by a.depth_cm) depths,
        max(a.depth_cm) filter (where greatest(pk.value, coalesce(po.value, pk.value)) - a.value >= 1) wetting_cm,
        sum(po.value - a.value) filter (where a.depth_cm < rz.cm) root_change,
        sum(po.value - a.value) filter (where a.depth_cm >= rz.cm) below_change
      from rd a
      cross join (select coalesce((select m.active_root_depth_cm from soil_behavior_models m
                where m.reference_probe_id = ev.probe_id and m.active_root_depth_cm is not null limit 1), 60) cm) rz
      join rd pk on pk.probe_id = a.probe_id and pk.ts = ev.peak_ts and pk.depth_cm = a.depth_cm
      left join rd po on po.probe_id = a.probe_id and po.ts = ev.post_ts and po.depth_cm = a.depth_cm
      where a.probe_id = ev.probe_id and a.ts = ev.before_ts) dz on true
    -- Riego registrado del lote de la sonda: válvula del lote completo y su pozo encendidos.
    left join lateral (
      with des as (
        select d.emitter_flow_lh * d.emitters_per_plant * round(10000 / (l.row_spacing * l.plant_spacing)) / 10000.0 rate
        from lots l join irrigation_designs d on d.lot_id = l.id
        where l.id = sp.lot_id and l.row_spacing > 0 and l.plant_spacing > 0
          and d.emitter_flow_lh > 0 and d.emitters_per_plant > 0
        limit 1),
      evs as (
        select e.device_id, e.active, e.occurred_at, e.supply_well_id,
          lead(e.occurred_at) over w nxt, lead(e.active) over w nxt_active
        from irrigation_device_events e
        where e.deleted_at is null and e.occurred_at > ev.before_ts - interval '30 days'
          and e.occurred_at < ev.peak_ts
        window w as (partition by e.device_id order by e.occurred_at, e.sequence)),
      vi as (
        select v.id, coalesce(x.supply_well_id, v.parent_well_id) well_id,
          tstzrange(x.occurred_at, least(coalesce(x.nxt, ev.peak_ts), x.occurred_at + interval '24 hours')) r
        from irrigation_devices v join evs x on x.device_id = v.id
        where v.kind = 'valve' and sp.lot_id = any(v.lot_ids) and coalesce(v.portion, '') = '' and x.active),
      -- El pozo puede quedar encendido varios días seguidos atendiendo
      -- distintas válvulas: su intervalo no se corta a las 24 h; la
      -- válvula sí (una válvula olvidada abierta no es riego real).
      wi as (
        select x.device_id, tstzrange(x.occurred_at, coalesce(x.nxt, ev.peak_ts)) r
        from evs x where x.active),
      ov as (
        select vi.r * wi.r * tstzrange(ev.before_ts - interval '3 hours', ev.peak_ts) r
        from vi join wi on wi.device_id = vi.well_id and vi.r && wi.r),
      -- Válvula abierta sin el pozo registrado encendido: se marca aparte.
      ovv as (select vi.r * tstzrange(ev.before_ts - interval '3 hours', ev.peak_ts) r from vi)
      select (select sum(extract(epoch from upper(r) - lower(r)) / 3600) from ov where not isempty(r)) hours,
        (select sum(extract(epoch from upper(r) - lower(r)) / 3600) from ovv where not isempty(r)) valve_hours,
        (select rate from des) rate) irr on true
    -- Lluvia: Garita; si no tiene datos en la ventana, Estación Retamito.
    left join lateral (
      select coalesce(
        (select sum(o.rainfall_mm) from weather_observations o join weather_stations s on s.id = o.weather_station_id
          where s.name = 'Garita' and o.timestamp between ev.before_ts - interval '6 hours' and ev.peak_ts
          having count(*) > 0),
        (select sum(o.rainfall_mm) from weather_observations o join weather_stations s on s.id = o.weather_station_id
          where s.name = 'Estación Retamito' and o.timestamp between ev.before_ts - interval '6 hours' and ev.peak_ts)) mm) rain on true
    where ev.before_ts is not null and ev.peak_ts is not null and ev.before_ts > now() - interval '75 days'
  ) x
  where x.peak_mm > x.before_mm
  on conflict (probe_id, started_at) do nothing;

  -- 3) Resumen aprendido por modelo (recargas completas de los últimos 60 días).
  with s as (
    select e.probe_id, count(*) n,
      percentile_cont(0.5) within group (order by e.rise_mm) rise,
      percentile_cont(0.5) within group (order by e.root_retained_mm) root_kept,
      percentile_cont(0.5) within group (order by greatest(e.below_root_mm, 0)) below,
      percentile_cont(0.5) within group (order by e.wetting_depth_cm) wetting,
      count(*) filter (where e.below_root_mm >= 2) n_drain,
      count(*) filter (where e.source like 'riego%') n_irr,
      percentile_cont(0.5) within group (order by e.rise_mm / nullif(e.applied_mm, 0))
        filter (where e.applied_mm > 0 and e.source = 'riego') rise_per_mm,
      percentile_cont(0.5) within group (order by e.root_retained_mm / nullif(e.applied_mm, 0))
        filter (where e.applied_mm > 0 and e.source = 'riego') kept_per_mm,
      percentile_cont(0.5) within group (order by e.root_retained_mm / nullif(e.irrigation_hours, 0))
        filter (where e.irrigation_hours > 0.25 and e.source = 'riego') kept_per_hour
    from soil_recharge_events e
    where e.complete and e.peak_at > now() - interval '60 days'
    group by 1)
  update soil_behavior_models m set recharge_summary = jsonb_build_object(
    'events', s.n, 'irrigation_events', s.n_irr,
    'median_rise_mm', round(s.rise::numeric, 1),
    'median_root_retained_mm', round(s.root_kept::numeric, 1),
    'median_below_root_mm', round(s.below::numeric, 1),
    'median_wetting_depth_cm', s.wetting,
    'drainage_share', round((s.n_drain::numeric / s.n), 2),
    'rise_per_applied_mm', round(s.rise_per_mm::numeric, 2),
    'root_retained_per_applied_mm', round(s.kept_per_mm::numeric, 2),
    'root_retained_per_hour_mm', round(s.kept_per_hour::numeric, 2),
    'computed_at', now())
  from s where s.probe_id = m.reference_probe_id;
end;
$$;

revoke all on function private.learn_probe_recharges() from public, anon, authenticated;

select cron.unschedule('learn-probe-recharges')
where exists (select 1 from cron.job where jobname = 'learn-probe-recharges');
select cron.schedule('learn-probe-recharges', '40 * * * *', $$select private.learn_probe_recharges()$$);

select private.learn_probe_recharges();
