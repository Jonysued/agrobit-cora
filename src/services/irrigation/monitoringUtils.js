export const stateLabel = (device, active = device?.current_active) => active == null ? 'Sin registro'
  : device.kind === 'well' ? (active ? 'Encendido' : 'Apagado') : (active ? 'Abierta' : 'Cerrada');
export function deviceStatus(device, devices) {
  if (device.current_active == null) return { color: '#64748b', label: 'Sin registro', effective: false };
  if (!device.current_active) return { color: '#dc2626', label: stateLabel(device), effective: false };
  if (device.kind === 'well') return { color: '#16a34a', label: 'Encendido', effective: true };
  const well = devices.find(d => d.id === (device.current_supply_well_id || device.parent_well_id));
  const via = device.current_supply_well_id && well ? ` con Pozo ${well.name}` : '';
  if (well?.current_active === true) return { color: '#16a34a', label: `Abierta · regando${via}`, effective: true };
  return { color: '#f97316', label: well?.current_active === false ? 'Abierta · pozo apagado' : 'Abierta · pozo sin registro', effective: false };
}
export function duration(seconds) {
  if (seconds == null) return '—';
  const s = Math.max(0, Math.floor(Number(seconds)));
  return `${Math.floor(s / 3600)} h ${String(Math.floor(s / 60) % 60).padStart(2, '0')} min ${String(s % 60).padStart(2, '0')} s`;
}
export const dateTime = value => value ? new Date(value).toLocaleString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit' }) : '—';
export const qrUrl = (token, origin = 'https://lucient-v1.vercel.app') => `${origin}/riego?tab=monitoreo&equipo=${encodeURIComponent(token)}`;
export function parseQr(value) {
  try {
    const url = new URL(value);
    // QR links are data, never navigation instructions from arbitrary websites.
    if (url.pathname !== '/riego' || url.searchParams.get('tab') !== 'monitoreo') return null;
    const token = url.searchParams.get('equipo');
    return /^[0-9a-f-]{36}$/i.test(token || '') ? token : null;
  } catch { return /^[0-9a-f-]{36}$/i.test(value.trim()) ? value.trim() : null; }
}
export function liveSessionSeconds(session, device, devices, now = Date.now()) {
  const elapsed = session.ended_at || session._offline_cached ? 0 : Math.max(0, (now - (session.client_received_at ?? Date.parse(session.calculated_at))) / 1000);
  return {
    duration: Number(session.duration_seconds) + elapsed,
    effective: Number(session.effective_seconds) + (deviceStatus(device, devices).effective ? elapsed : 0),
  };
}

// Al abrir una válvula se pregunta con qué pozo se riega cuando su pozo
// asignado no figura encendido (roto o sin registro). Si está encendido,
// se sugiere el asignado y se puede cambiar.
export function supplyWellChoice(device, wells = []) {
  const list = (wells || []).filter(w => w?.id).map(w => ({ ...w, assigned: w.id === device?.parent_well_id }));
  if (device?.kind !== 'valve' || !list.length) return { ask: false, required: false, defaultId: null, options: [] };
  const assigned = list.find(w => w.assigned) || null;
  const options = [...list].sort((a, b) => Number(b.current_active === true) - Number(a.current_active === true)
    || Number(b.assigned) - Number(a.assigned) || String(a.name).localeCompare(String(b.name), undefined, { numeric: true }));
  const assignedOn = assigned?.current_active === true;
  return { ask: true, required: !assignedOn, defaultId: assignedOn ? assigned.id : null, assigned, options };
}
// El pozo asignado no se envía: equivale a no indicar nada.
export const supplyWellParam = (device, wellId) => wellId && wellId !== device?.parent_well_id ? wellId : null;
