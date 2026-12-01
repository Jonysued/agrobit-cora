-- Pozo que alimenta cada riego. Cuando el pozo asignado a una válvula
-- está roto, el regador riega desde otro pozo de la finca. Al abrir la
-- válvula se registra con qué pozo riega; el balance cruza la válvula
-- con ESE pozo. Sin dato (registros viejos o apps sin actualizar) se usa
-- el pozo asignado, como antes. El parámetro nuevo es opcional: las apps
-- instaladas siguen funcionando sin cambios.

alter table public.irrigation_device_events
  add column if not exists supply_well_id uuid references public.irrigation_devices(id);
alter table public.irrigation_devices
  add column if not exists current_supply_well_id uuid references public.irrigation_devices(id);

comment on column public.irrigation_device_events.supply_well_id is
  'Pozo que alimenta este riego (solo aperturas de válvula). Null = pozo asignado (parent_well_id).';
comment on column public.irrigation_devices.current_supply_well_id is
  'Pozo que alimenta la válvula mientras está abierta, si no es el asignado.';

-- Valida el pozo elegido: solo al abrir una válvula, un pozo de la misma
-- finca. Elegir el asignado equivale a no indicar nada.
create or replace function private.irrigation_supply_well(p_device_id uuid, p_active boolean, p_supply_well_id uuid)
returns uuid
language plpgsql
stable
security definer
set search_path to ''
as $$
declare d public.irrigation_devices; w public.irrigation_devices;
begin
  if p_supply_well_id is null then return null; end if;
  select * into d from public.irrigation_devices where id = p_device_id;
  if d.kind is distinct from 'valve' or p_active is not true then
    raise exception 'El pozo de riego solo se indica al abrir una válvula.';
  end if;
  select * into w from public.irrigation_devices where id = p_supply_well_id;
  if w.kind is distinct from 'well' then raise exception 'El pozo elegido no existe.'; end if;
  if lower(trim(w.farm)) <> lower(trim(d.farm)) then raise exception 'El pozo elegido es de otra finca.'; end if;
  if w.id = d.parent_well_id then return null; end if;
  return w.id;
end $$;
revoke all on function private.irrigation_supply_well(uuid, boolean, uuid) from public, anon, authenticated;

drop function if exists public.record_irrigation_qr_action(uuid, boolean, uuid, timestamptz);
drop function if exists public.record_irrigation_offline_action(uuid, boolean, uuid, timestamptz);
drop function if exists public.record_irrigation_action(uuid, boolean, uuid);
drop function if exists private.record_irrigation_qr_action(uuid, boolean, uuid, timestamptz);
drop function if exists private.record_irrigation_offline_action(uuid, boolean, uuid, timestamptz);
drop function if exists private.record_irrigation_action_core(uuid, boolean, uuid, timestamptz);

create function private.record_irrigation_action_core(p_device_id uuid, p_active boolean, p_request_id uuid, p_occurred_at timestamptz, p_supply_well_id uuid default null)
returns public.irrigation_device_events
language plpgsql
security definer
set search_path to ''
as $$
declare ev public.irrigation_device_events; latest public.irrigation_device_events; actor text; supply uuid;
begin
  if auth.uid() is null then raise exception 'Iniciá sesión para sincronizar.'; end if;
  select coalesce(nullif(full_name,''),email,'Operador') into actor from public.profiles where id=auth.uid() and role in ('admin','user','regador');
  if actor is null then raise exception 'Usuario no habilitado.'; end if;
  if p_active is null or p_request_id is null or p_occurred_at is null then raise exception 'Acción incompleta.'; end if;
  if p_occurred_at>clock_timestamp() then raise exception 'La hora del teléfono está adelantada. Revisá su fecha y hora para sincronizar.'; end if;
  perform pg_advisory_xact_lock(60930202515);
  select * into ev from public.irrigation_device_events where request_id=p_request_id;
  if found then
    if ev.actor_id<>auth.uid() or ev.device_id<>p_device_id or ev.active<>p_active or (ev.occurrence_source='device' and ev.occurred_at<>p_occurred_at) then raise exception 'Solicitud inválida.'; end if;
    return ev;
  end if;
  perform 1 from public.irrigation_devices where id=p_device_id for update;
  if not found then raise exception 'Equipo no encontrado.'; end if;
  supply := private.irrigation_supply_well(p_device_id, p_active, p_supply_well_id);
  insert into public.irrigation_device_events(request_id,device_id,active,occurred_at,recorded_at,actor_id,actor_name,occurrence_source,supply_well_id)
    values(p_request_id,p_device_id,p_active,p_occurred_at,clock_timestamp(),auth.uid(),actor,'device',supply) returning * into ev;
  select * into latest from public.irrigation_device_events where device_id=p_device_id and deleted_at is null order by occurred_at desc,sequence desc limit 1;
  update public.irrigation_devices set current_active=latest.active,state_since=latest.occurred_at,has_events=true,
    current_supply_well_id=case when latest.active then latest.supply_well_id end where id=p_device_id;
  return ev;
end $$;
revoke all on function private.record_irrigation_action_core(uuid, boolean, uuid, timestamptz, uuid) from public, anon, authenticated;

create function private.record_irrigation_qr_action(p_token uuid, p_active boolean, p_request_id uuid, p_occurred_at timestamptz, p_supply_well_id uuid default null)
returns public.irrigation_device_events
language plpgsql
security definer
set search_path to ''
as $$
declare device_id uuid;
begin
  if auth.uid() is null or not exists(select 1 from public.profiles where id=auth.uid() and role in ('admin','user','regador')) then
    raise exception 'Usuario no habilitado.';
  end if;
  select id into device_id from public.irrigation_devices where qr_token=p_token;
  if device_id is null then raise exception 'El QR no corresponde a un equipo disponible.'; end if;
  return private.record_irrigation_action_core(device_id,p_active,p_request_id,p_occurred_at,p_supply_well_id);
end $$;

create function private.record_irrigation_offline_action(p_device_id uuid, p_active boolean, p_request_id uuid, p_occurred_at timestamptz, p_supply_well_id uuid default null)
returns public.irrigation_device_events
language plpgsql
security definer
set search_path to ''
as $$
begin
  if auth.uid() is null or not exists(select 1 from public.profiles where id=auth.uid() and role in ('admin','user')) then
    raise exception 'Escaneá el QR para registrar esta acción.';
  end if;
  return private.record_irrigation_action_core(p_device_id,p_active,p_request_id,p_occurred_at,p_supply_well_id);
end $$;

create function public.record_irrigation_qr_action(p_token uuid, p_active boolean, p_request_id uuid, p_occurred_at timestamptz, p_supply_well_id uuid default null)
returns public.irrigation_device_events
language sql
set search_path to ''
as $$ select private.record_irrigation_qr_action(p_token,p_active,p_request_id,p_occurred_at,p_supply_well_id); $$;

create function public.record_irrigation_offline_action(p_device_id uuid, p_active boolean, p_request_id uuid, p_occurred_at timestamptz, p_supply_well_id uuid default null)
returns public.irrigation_device_events
language sql
set search_path to ''
as $$ select private.record_irrigation_offline_action(p_device_id,p_active,p_request_id,p_occurred_at,p_supply_well_id); $$;

create function public.record_irrigation_action(p_device_id uuid, p_active boolean, p_request_id uuid, p_supply_well_id uuid default null)
returns public.irrigation_device_events
language plpgsql
security definer
set search_path to ''
as $$
declare d public.irrigation_devices; ev public.irrigation_device_events; actor text; ts timestamptz; supply uuid;
begin
  if private.is_regador() then raise exception 'Escaneá el QR para registrar esta acción.'; end if;
  if auth.uid() is null then raise exception 'Iniciá sesión para registrar una acción.'; end if;
  select coalesce(nullif(full_name,''),email,'Operador') into actor from public.profiles where id=auth.uid();
  if actor is null then raise exception 'Usuario no habilitado.'; end if;
  if p_active is null or p_request_id is null then raise exception 'Acción incompleta.'; end if;
  perform pg_advisory_xact_lock(60930202515);
  select * into ev from public.irrigation_device_events where request_id=p_request_id;
  if found then
    if ev.device_id<>p_device_id or ev.active<>p_active or ev.actor_id<>auth.uid() then raise exception 'Solicitud inválida.'; end if;
    return ev;
  end if;
  select * into d from public.irrigation_devices where id=p_device_id for update;
  if not found then raise exception 'Equipo no encontrado.'; end if;
  if d.current_active is not distinct from p_active then raise exception 'El equipo ya tiene ese estado. Actualizá la vista.'; end if;
  supply := private.irrigation_supply_well(p_device_id, p_active, p_supply_well_id);
  ts=clock_timestamp();
  insert into public.irrigation_device_events(request_id,device_id,active,occurred_at,recorded_at,actor_id,actor_name,supply_well_id)
    values(p_request_id,p_device_id,p_active,ts,ts,auth.uid(),actor,supply) returning * into ev;
  update public.irrigation_devices set current_active=p_active,state_since=ts,has_events=true,
    current_supply_well_id=case when p_active then supply end where id=p_device_id;
  return ev;
end $$;

revoke all on function private.record_irrigation_qr_action(uuid, boolean, uuid, timestamptz, uuid) from public, anon;
revoke all on function private.record_irrigation_offline_action(uuid, boolean, uuid, timestamptz, uuid) from public, anon;
revoke all on function public.record_irrigation_qr_action(uuid, boolean, uuid, timestamptz, uuid) from public, anon;
revoke all on function public.record_irrigation_offline_action(uuid, boolean, uuid, timestamptz, uuid) from public, anon;
revoke all on function public.record_irrigation_action(uuid, boolean, uuid, uuid) from public, anon;
grant execute on function private.record_irrigation_qr_action(uuid, boolean, uuid, timestamptz, uuid) to authenticated;
grant execute on function private.record_irrigation_offline_action(uuid, boolean, uuid, timestamptz, uuid) to authenticated;
grant execute on function public.record_irrigation_qr_action(uuid, boolean, uuid, timestamptz, uuid) to authenticated;
grant execute on function public.record_irrigation_offline_action(uuid, boolean, uuid, timestamptz, uuid) to authenticated;
grant execute on function public.record_irrigation_action(uuid, boolean, uuid, uuid) to authenticated;

-- El escaneo devuelve el pozo asignado y los pozos de la finca: el
-- regador no puede leer la lista de equipos, y sin conexión la pregunta
-- usa lo último descargado.
drop function if exists public.irrigation_scanned_device(uuid);
drop function if exists private.irrigation_scanned_device(uuid);
create function private.irrigation_scanned_device(p_token uuid)
returns table(id uuid, name text, kind text, current_active boolean, farm text, parent_well_id uuid, current_supply_well_id uuid, farm_wells jsonb)
language plpgsql
stable
security definer
set search_path to ''
as $$
begin
  if auth.uid() is null or not exists(select 1 from public.profiles where profiles.id=auth.uid())
    then raise exception 'Usuario no habilitado.'; end if;
  return query select d.id, d.name, d.kind, d.current_active, d.farm, d.parent_well_id, d.current_supply_well_id,
    case when d.kind = 'valve' then coalesce((
      select jsonb_agg(jsonb_build_object('id', w.id, 'name', w.name, 'current_active', w.current_active) order by w.name)
      from public.irrigation_devices w where w.kind = 'well' and lower(trim(w.farm)) = lower(trim(d.farm))), '[]'::jsonb) end
    from public.irrigation_devices d where d.qr_token=p_token;
end $$;
create function public.irrigation_scanned_device(p_token uuid)
returns table(id uuid, name text, kind text, current_active boolean, farm text, parent_well_id uuid, current_supply_well_id uuid, farm_wells jsonb)
language sql
stable
set search_path to ''
as $$ select * from private.irrigation_scanned_device(p_token); $$;
revoke all on function private.irrigation_scanned_device(uuid) from public, anon;
revoke all on function public.irrigation_scanned_device(uuid) from public, anon;
grant execute on function private.irrigation_scanned_device(uuid) to authenticated;
grant execute on function public.irrigation_scanned_device(uuid) to authenticated;

-- Las sesiones de la ficha cuentan el riego efectivo con el pozo que
-- alimentó cada apertura.
create or replace function public.irrigation_device_sessions(p_device_id uuid, p_from timestamptz, p_limit integer default 50, p_offset integer default 0)
returns table(event_id uuid, started_at timestamptz, ended_at timestamptz, duration_seconds numeric, effective_seconds numeric, actor_name text, calculated_at timestamptz)
language sql
stable
set search_path to ''
as $$
  with wells as (
    select parent_well_id id from public.irrigation_devices where id=p_device_id
    union select supply_well_id from public.irrigation_device_events where device_id=p_device_id and supply_well_id is not null
  ), ordered as (
    select e.*,lag(active) over(partition by device_id order by occurred_at,sequence) as previous
    from public.irrigation_device_events e
    where device_id=p_device_id or device_id in (select id from wells)
  ), changes as (
    select * from ordered where active is distinct from previous
  ), intervals as (
    select *,lead(occurred_at) over(partition by device_id order by occurred_at,sequence) as finish from changes
  )
  select i.id,i.occurred_at,i.finish,
    extract(epoch from(coalesce(i.finish,statement_timestamp())-i.occurred_at)),
    case when d.kind='well' then extract(epoch from(coalesce(i.finish,statement_timestamp())-i.occurred_at))
      else coalesce((select sum(greatest(0,extract(epoch from(least(coalesce(w.finish,statement_timestamp()),coalesce(i.finish,statement_timestamp()))-greatest(w.occurred_at,i.occurred_at)))))
        from intervals w where w.device_id=coalesce(i.supply_well_id,d.parent_well_id) and w.active),0) end,
    i.actor_name,statement_timestamp()
  from intervals i join public.irrigation_devices d on d.id=i.device_id
  where i.device_id=p_device_id and i.active and coalesce(i.finish,statement_timestamp())>=p_from
  order by i.occurred_at desc,i.sequence desc limit least(greatest(p_limit,1),100) offset greatest(p_offset,0);
$$;
