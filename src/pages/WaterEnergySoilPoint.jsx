import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/lib/AuthContext';
import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ArrowLeft, CalendarDays, Droplets, Layers3, Sprout, Thermometer, Zap } from 'lucide-react';
import LoadingState from '@/components/LoadingState';
import ProbeChartCard from '@/components/waterEnergy/soil/ProbeChartCard';
import { EmptyChart, MoistureLines, PROBE_RANGES, WaterSumChart } from '@/components/waterEnergy/soil/ProbeCharts';
import { soilWaterService, CONFIG_LABELS } from '@/services/waterEnergy';
import { useIsMobile } from '@/hooks/use-mobile';
import { MobilePage, mobileNumber } from '@/components/mobile/MobileUI';
import { MobileDisclosure } from '@/components/mobile/MobileUI';
import LearnedScaleCard from '@/components/waterEnergy/LearnedScaleCard';
import RechargeLearningCard from '@/components/waterEnergy/RechargeLearningCard';

const SOURCE_LABEL = { LIVE: 'Lectura remota', CSV: 'Importado CSV', MANUAL: 'Manual', DEMO: 'Demo' };
const CHARTS = [
  { id: 'moisture', title: 'Humedad del suelo', icon: Droplets, subtitle: 'Lecturas por profundidad' },
  { id: 'profile', title: 'Suma del perfil', icon: Droplets, subtitle: 'Agua almacenada en todo el perfil' },
  { id: 'root', title: 'Suma de la zona de la raíz', icon: Sprout, subtitle: 'Agua útil en la zona radicular' },
  { id: 'temperature', title: 'Temperatura', icon: Thermometer, subtitle: 'Temperatura por profundidad' },
  { id: 'conductivity', title: 'Conductividad eléctrica', icon: Zap, subtitle: 'Conductividad por profundidad' },
  { id: 'stacked', title: 'Apilado de humedad del suelo', icon: Layers3, subtitle: 'Respuesta comparada entre profundidades' },
];

function dayChange(history) {
  if (!history?.length) return null;
  const last = history.at(-1);
  const previous = [...history].reverse().find(point => point.t <= last.t - 86400000);
  return previous ? Math.round((last.profile - previous.profile) * 10) / 10 : null;
}

function Summary({ data }) {
  const change = dayChange(data.history);
  return (
    <div className="grid gap-2 rounded-2xl border border-emerald-950/10 bg-white p-3 shadow-sm sm:grid-cols-3 sm:p-4">
      <div className="rounded-xl bg-[#f2f7ef] px-4 py-3">
        <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Estado hídrico</p>
        <p className="mt-1 text-lg font-extrabold text-emerald-900">{data.status || (data.configuration_status === 'unlinked' ? 'Solo medición' : 'Sin configurar')}</p>
      </div>
      <div className="rounded-xl bg-[#f2f7ef] px-4 py-3">
        <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Suma del perfil</p>
        <p className="mt-1 text-lg font-extrabold text-charcoal">{data.total_profile_water_mm ?? '—'} <span className="text-xs text-slate-500">mm</span></p>
      </div>
      <div className="rounded-xl bg-[#f2f7ef] px-4 py-3">
        <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Variación 24 h</p>
        <p className={`mt-1 text-lg font-extrabold ${change > 0 ? 'text-emerald-700' : change < 0 ? 'text-amber-700' : 'text-charcoal'}`}>{change == null ? '—' : `${change > 0 ? '+' : ''}${change} mm`}</p>
      </div>
    </div>
  );
}

function ChartContent({ id, data, range, compact }) {
  if (data.history_days === 0) return <p role="status" className="p-4 text-sm text-slate-500">Cargando historial…</p>;
  const height = compact ? 230 : 520;
  const measurementChannels = data.measurement_channels || data.channels || [];
  const typed = type => measurementChannels.filter(channel => channel.sensor_type === type);
  if (id === 'moisture') return <MoistureLines readings={data.readings} channels={data.channels} events={data.events} range={range} compact={compact} height={height} />;
  if (id === 'stacked') return <MoistureLines readings={data.readings} channels={data.channels} range={range} compact={compact} stacked height={height} />;
  if (id === 'profile') return <WaterSumChart history={data.history} range={range} compact={compact} height={height} recharge={data.recharge_storage_mm} target={data.target_storage_mm} capacity={data.field_capacity_storage_mm} learnedFull={data.learned_scale?.fullMm} learnedRefill={data.learned_scale?.refillMm} />;
  if (id === 'root') return <WaterSumChart history={data.history} range={range} compact={compact} height={height} mode="root" recharge={data.recharge_threshold_mm} target={data.target_water_mm} capacity={data.total_available_water_capacity_mm} />;
  if (id === 'temperature') {
    const channels = typed('soil_temperature');
    return channels.length
      ? <MoistureLines readings={data.readings} channels={channels} range={range} compact={compact} height={height} unit={channels[0]?.unit || '°C'} />
      : <EmptyChart message="Temperatura no disponible" />;
  }
  const channels = typed('electrical_conductivity');
  return channels.length
    ? <MoistureLines readings={data.readings} channels={channels} range={range} compact={compact} height={height} unit={channels[0]?.unit || 'VIC'} />
    : <EmptyChart message="Conductividad no disponible" />;
}

function ProbeDashboard({ data, openChart }) {
  return (
    <>
      <Summary data={data} />
      {data.configuration_status !== 'unlinked' || data.learned_scale ? <LearnedScaleCard scale={data.learned_scale} configured={data} /> : null}
      <RechargeLearningCard model={data.soil_model} probeId={data.probe?.id} configuredRootCm={data.profile?.root_zone_depth_cm ?? data.root_zone_depth_cm} />
      <div className="grid gap-4 lg:grid-cols-2 xl:grid-cols-3">
        {CHARTS.filter(chart => data.configuration_status !== 'unlinked' || chart.id !== 'root').map(chart => {
          const allChannels = data.measurement_channels || [];
          const available = chart.id === 'temperature'
            ? allChannels.some(channel => channel.sensor_type === 'soil_temperature')
            : chart.id === 'conductivity'
              ? allChannels.some(channel => channel.sensor_type === 'electrical_conductivity')
              : true;
          return (
            <ProbeChartCard key={chart.id} {...chart} available={available} onOpen={() => openChart(chart.id)}>
              <ChartContent id={chart.id} data={data} range="30d" compact />
            </ProbeChartCard>
          );
        })}
      </div>
    </>
  );
}

function ProbeChartDetail({ data, chartId, setChartId, range, setRange, loading }) {
  const selected = CHARTS.find(chart => chart.id === chartId) || CHARTS[0];
  const SelectedIcon = selected.icon;
  return (
    <div className="space-y-4">
      <div className="rounded-2xl border border-emerald-950/10 bg-white p-4 shadow-sm md:p-5">
        <div className="flex flex-col gap-4 xl:flex-row xl:items-end xl:justify-between">
          <div className="min-w-[240px]">
            <label className="mb-1.5 block text-[10px] font-extrabold uppercase tracking-wider text-slate-500">Medición</label>
            <select value={chartId} onChange={e => setChartId(e.target.value)} className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm font-bold text-charcoal outline-none focus:border-emerald-700 xl:w-72">
              {CHARTS.filter(chart => data.configuration_status !== 'unlinked' || chart.id !== 'root').map(chart => <option key={chart.id} value={chart.id}>{chart.title}</option>)}
            </select>
          </div>
          <div>
            <p className="mb-1.5 flex items-center gap-1.5 text-[10px] font-extrabold uppercase tracking-wider text-slate-500"><CalendarDays size={13} /> Rango de fechas</p>
            <div className="flex flex-wrap gap-1 rounded-xl bg-slate-100 p-1">
              {PROBE_RANGES.map(([id, , label]) => <button key={id} type="button" onClick={() => setRange(id)} className={`rounded-lg px-3 py-2 text-xs font-bold transition ${range === id ? 'bg-white text-emerald-900 shadow-sm' : 'text-slate-500 hover:text-charcoal'}`}>{label}</button>)}
            </div>
            {data.readings?.length > 0 && (
              <p className="mt-1.5 text-[11px] text-slate-500">
                Lecturas guardadas desde {new Date(data.readings[0].timestamp).toLocaleDateString('es-AR', { day: 'numeric', month: 'long', year: 'numeric' })}.
              </p>
            )}
          </div>
        </div>
      </div>
      <section className="rounded-2xl border border-emerald-950/10 bg-white p-4 shadow-sm md:p-6">
        <div className="mb-3 flex items-start gap-2.5 border-b border-slate-100 pb-4">
          <SelectedIcon size={21} className="mt-0.5 text-emerald-800" />
          <div><h2 className="text-lg font-extrabold text-charcoal">{selected.title}</h2><p className="text-xs text-slate-500">{selected.subtitle}</p></div>
        </div>
        <div className="min-h-[340px] overflow-hidden">{loading ? <LoadingState /> : <ChartContent id={chartId} data={data} range={range} compact={false} />}</div>
      </section>
    </div>
  );
}

export default function WaterEnergySoilPoint({ embedded = false, probeIdProp }) {
  const mobile = useIsMobile();
  const { probeId: routeProbeId } = useParams();
  const probeId = probeIdProp || routeProbeId;
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { user } = useAuth();
  const client = useQueryClient();
  const [range, setRange] = useState('30d');
  const historyDays = Math.max(32, (PROBE_RANGES.find(r => r[0] === range)?.[1] || 30) + 2);
  const chartId = searchParams.get('grafico');
  const current = useQuery({
    queryKey: ['sensor-current', user?.id, user?.role, probeId],
    retry: false,
    enabled: !!user && !!probeId, staleTime: 60000,
    queryFn: async () => {
      const result = await soilWaterService.getProbeAnalysis(probeId, { latestOnly: true });
      if (!result) throw new Error('Sonda no encontrada');
      return { ...result, history: [], history_days: 0 };
    },
  });
  const query = useQuery({
    queryKey: ['sensor-analysis', user?.id, user?.role, probeId, historyDays],
    enabled: !!user && !!probeId, staleTime: 60000,
    placeholderData: (previous, previousQuery) => previousQuery?.queryKey[1] === user?.id && previousQuery?.queryKey[2] === user?.role && previousQuery?.queryKey[3] === probeId ? previous : undefined,
    queryFn: async () => {
      const result = await soilWaterService.getProbeAnalysis(probeId, { days: historyDays });
      if (!result) throw new Error('Sonda no encontrada');
      return { ...result, history_days: historyDays };
    },
  });
  useEffect(() => {
    const refresh = () => {
      void client.invalidateQueries({ queryKey: ['sensor-analysis', user?.id, user?.role, probeId] });
      void client.invalidateQueries({ queryKey: ['sensor-current', user?.id, user?.role, probeId] });
    };
    window.addEventListener('lucient:data-mutated', refresh);
    return () => window.removeEventListener('lucient:data-mutated', refresh);
  }, [client, user?.id, user?.role, probeId]);
  const data = query.data || current.data, err = query.isError && current.isError;
  const validChart = useMemo(() => CHARTS.some(chart => chart.id === chartId && (data?.configuration_status !== 'unlinked' || chart.id !== 'root')), [chartId, data]);
  if (!data) return err ? <div className="p-6 text-sm text-slate-500">No se pudo cargar la sonda. <button onClick={()=>query.refetch()}>Reintentar</button></div> : <LoadingState />;
  const missingText = (data.missing_configuration || []).map(k => CONFIG_LABELS[k] || k).join(', ');
  const setChart = id => { const next = new URLSearchParams(searchParams); if (id) next.set("grafico", id); else next.delete("grafico"); setSearchParams(next); };
  if (mobile) return <MobilePage title={`Sonda ${data.probe?.name||''}`} subtitle={`Última lectura: ${data.lastReadingAt?new Date(data.lastReadingAt).toLocaleString('es-AR',{timeZone:'America/Argentina/Buenos_Aires'}):'Sin lectura'}`} back={{to:'/riego?tab=sensores',label:'Sensores'}}>{query.isError&&<p role="alert" className="mobile-note">No se pudo cargar el historial. <button onClick={()=>query.refetch()}>Reintentar</button></p>}{data.missing?<p className="mobile-note">{data.missing}</p>:<><div className="mobile-card"><p className="mobile-kicker">Perfil medido</p><div className="mobile-value">{mobileNumber(data.total_profile_water_mm)} <small>mm</small></div><p className="mobile-muted">Variación 24 h: {mobileNumber(dayChange(data.history))} mm</p><ChartContent id="profile" data={data} range="30d" compact/></div><LearnedScaleCard scale={data.learned_scale} configured={data} compact/><RechargeLearningCard model={data.soil_model} probeId={data.probe?.id} configuredRootCm={data.profile?.root_zone_depth_cm ?? data.root_zone_depth_cm} compact/>{data.configuration_status==='incomplete'&&<p className="mobile-note">Configuración incompleta: {missingText}.</p>}{data.coverage_status==='partial'&&<p className="mobile-note">Cobertura parcial: mide hasta {data.measured_profile_depth_cm} de los {data.root_zone_depth_cm} cm configurados.</p>}<MobileDisclosure title="Lecturas por profundidad"><ChartContent id="moisture" data={data} range="30d" compact/></MobileDisclosure><MobileDisclosure title="Otros gráficos"><ProbeDashboard data={data} openChart={setChart}/></MobileDisclosure>{validChart&&<ProbeChartDetail data={data} chartId={chartId} setChartId={setChart} range={range} setRange={setRange} loading={data.history_days < historyDays}/>}</>}</MobilePage>;

  return (
    <div className={embedded ? 'space-y-5' : `mx-auto space-y-5 p-4 md:p-6 ${validChart ? 'max-w-[1600px]' : 'max-w-[1500px]'}`} >
      <div>
        <button type="button" onClick={() => validChart ? setChart(null) : navigate('/riego?tab=sensores')} className="inline-flex items-center gap-1 text-xs font-bold text-emerald-900 hover:underline"><ArrowLeft size={13} /> {validChart ? 'Todos los gráficos' : 'Sensores'}</button>
        <div className="mt-2 flex flex-wrap items-start justify-between gap-3">
          <div><h1 className="text-xl font-extrabold text-charcoal md:text-2xl">{data.probe?.name}</h1><p className="mt-0.5 text-xs text-slate-500">{data.lot?.name || 'Sin lote vinculado'} · última lectura {data.lastReadingAt ? new Date(data.lastReadingAt).toLocaleString('es-AR', { dateStyle: 'short', timeStyle: 'short' }) : '—'}</p></div>
          <div className="flex items-center gap-2">{data.probe?.connection_status === 'disconnected' && <span className="rounded-full bg-red-100 px-2.5 py-1 text-[10px] font-bold uppercase text-red-700">Desconectada</span>}<span className="rounded-full bg-emerald-50 px-2.5 py-1 text-[10px] font-bold uppercase text-emerald-800">{SOURCE_LABEL[data.source] || data.source}</span></div>
        </div>
      </div>
      {query.isError && <p role="alert" className="rounded-xl bg-amber-50 p-3 text-sm">No se pudo cargar el historial. <button onClick={() => query.refetch()} className="underline">Reintentar</button></p>}
      {data.missing ? <div className="rounded-2xl border border-black/5 bg-white p-10 text-center shadow-sm"><p className="text-sm font-semibold text-charcoal">{data.missing}</p></div> : (
        <>
          {data.configuration_status === 'incomplete' && <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs font-semibold text-amber-800">Configuración incompleta: {missingText}. Completala en Configuración → Water & Energy.</div>}
          {validChart ? <ProbeChartDetail data={data} chartId={chartId} setChartId={setChart} range={range} setRange={setRange} loading={data.history_days < historyDays} /> : <ProbeDashboard data={data} openChart={setChart} />}
          {data.coverage_status === 'partial' && <p className="text-xs font-semibold text-amber-700">Cobertura parcial: la sonda mide hasta {data.measured_profile_depth_cm} cm de los {data.root_zone_depth_cm} cm configurados.</p>}
        </>
      )}
    </div>
  );
}
