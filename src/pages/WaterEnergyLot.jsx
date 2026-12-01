import LotSoilProfileButton from '@/components/waterEnergy/LotSoilProfileButton';
import InitialMoistureNotice from '@/components/waterEnergy/InitialMoistureNotice';
import { monitoringService } from '@/services/irrigation/monitoringService';
import React, { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import ModuleHeader from '@/components/waterEnergy/ModuleHeader';
import MetricCard from '@/components/MetricCard';
import LoadingState from '@/components/LoadingState';
import MoistureChart from '@/components/waterEnergy/MoistureChart';
import RecommendationCard from '@/components/waterEnergy/RecommendationCard';
import ScheduledIrrigationPanel from '@/components/waterEnergy/ScheduledIrrigationPanel';
import InitialStateConfig from '@/components/waterEnergy/InitialStateConfig';
import { waterForecastService, CONFIG_LABELS, learnedScale } from '@/services/waterEnergy';
import LearnedScaleCard from '@/components/waterEnergy/LearnedScaleCard';
import RechargeLearningCard from '@/components/waterEnergy/RechargeLearningCard';
import { backend } from '@/api/backendClient';
import { useIsMobile } from '@/hooks/use-mobile';
import { MobilePage, MobileAction, mobileNumber } from '@/components/mobile/MobileUI';
import { MobileDisclosure } from '@/components/mobile/MobileUI';

const round1 = n => Math.round(n * 10) / 10;
const SOURCE_LABEL = {
  calculated: 'calculado con los eventos del lote',
  initialized: 'estado inicial guardado',
  manual_adjustment: 'inicialización manual',
};

// Por qué no hay forecast para el lote (sin perfil, configuración
// incompleta o estado inicial sin definir)
const noForecastReason = detail => {
  const { state } = detail;
  if (!detail.profile) return 'Este lote no tiene perfil de suelo configurado. Configuralo en Configuración → Water & Energy.';
  if (!state) return 'Este lote no tiene perfil de suelo configurado. Configuralo en Configuración → Water & Energy.';
  if (state.configuration_status === 'incomplete') {
    const missing = (state.missing_configuration || []).map(k => CONFIG_LABELS[k] || k).join(', ');
    return `Configuración del perfil incompleta — falta: ${missing}. Completala en Configuración → Water & Energy.`;
  }
  return 'Este lote todavía no tiene un estado hídrico inicial — definí un valor manual en la tarjeta de abajo, y a partir de ahí la curva evoluciona sola con los riegos, la lluvia y la demanda del cultivo.';
};

export default function WaterEnergyLot() {
  const mobile = useIsMobile();
  const { lotId } = useParams();
  const [detail, setDetail] = useState(null);
  const [error, setError] = useState(null);
  const [reloadKey, setReloadKey] = useState(0);
  useEffect(() => {
    let cancelled = false;
    setError(null);
    waterForecastService.getLotDetail(lotId)
      .then(d => { if (!cancelled) { if (d) setDetail(d); else setError(true); } })
      .catch(() => { if (!cancelled) setError(true); });
    return () => { cancelled = true; };
  }, [lotId, reloadKey]);
  // Si el productor modifica el cronograma (IrrigationProgram), la
  // curva futura de Suma de perfil se recalcula inmediatamente.
  useEffect(() => {
    const unsubscribe = backend.entities.IrrigationProgram.subscribe(() => setReloadKey(k => k + 1));
    const change = () => setReloadKey(k => k + 1);
    const stop = monitoringService.subscribe(change);
    window.addEventListener('lucient:data-mutated', change);
    const timer = setInterval(change, 60000);
    return () => { unsubscribe(); stop(); window.removeEventListener('lucient:data-mutated', change); clearInterval(timer); };
  }, []);
  if (error || !detail || detail.lot?.id !== lotId) return error ? <div className="p-6 text-sm text-slate-500">Lote no encontrado.</div> : <LoadingState />;
  const { lot, profile, state, model } = detail;
  // Comparación con la escala aprendida de la sonda de referencia del
  // modelo de suelo del lote (como CropX). No cambia la recomendación.
  const scale = learnedScale(model);
  const probeName = (model?.name || '').replace(/^Modelo de suelo\s*·\s*/, '');
  const scaleCard = (compact = false) => model?.reference_probe_id && state
    ? <>
        <LearnedScaleCard scale={scale} configured={state} probeName={probeName} lucientPercent={state.available_water_percent} compact={compact} />
        <RechargeLearningCard model={model} probeId={model.reference_probe_id} probeName={probeName} configuredRootCm={profile?.root_zone_depth_cm} compact={compact} />
      </>
    : null;
  if (mobile) return <MobilePage title={lot.name} subtitle={`${lot.farm} · ${lot.crop} · ${mobileNumber(lot.area_ha)} ha`} back={{to:'/riego?tab=balance',label:'Balance hídrico'}}><InitialMoistureNotice/><LotSoilProfileButton key={lot.id} lot={lot} onSaved={()=>setReloadKey(k=>k+1)}/>{detail.forecast_status==='ok'?<><div className="mobile-card"><p className="mobile-kicker">Humedad estimada</p><div className="mobile-pair"><div className="mobile-value">{mobileNumber(state.total_profile_water_mm)} <small>mm</small></div><span className={`mobile-badge ${state.status==='RECARGAR'?'warn':''}`}>{state.status==='RECARGAR'?'Bajo umbral':'Sobre umbral'}</span></div><p className="mobile-muted">{state.daily_change_mm!=null?`${state.daily_change_mm>0?'+':''}${mobileNumber(state.daily_change_mm)} mm en las últimas 24 h`:`${mobileNumber(state.available_water_percent)}% de agua útil`}</p></div><MoistureChart detail={detail} compact/>{scaleCard(true)}<MobileDisclosure title="Recomendación y calidad del pronóstico"><RecommendationCard detail={detail}/>{detail.forecast_quality?.warnings?.map(w=><p className="mobile-note" key={w}>{w}</p>)}{detail.below_wilting&&<p className="mobile-note">La proyección alcanza el punto de marchitez sin riego adicional.</p>}</MobileDisclosure><MobileAction to="/riego?tab=recomendaciones">Ver recomendación del turno</MobileAction></>:<p role="status" className="mobile-note">{noForecastReason(detail)}</p>}{profile&&<MobileDisclosure title="Parámetros y estado inicial"><p className="mobile-muted">Modelo: {model?.name||'Sin modelo vinculado'}</p><p className="mobile-muted">Capacidad de campo: {mobileNumber(state?.field_capacity_storage_mm)} mm · umbral: {mobileNumber(state?.recharge_storage_mm)} mm</p><p className="mobile-muted">Kc: {mobileNumber(detail.kc)} · objetivo: {mobileNumber(state?.target_storage_mm)} mm</p><InitialStateConfig detail={detail} onSaved={()=>setReloadKey(k=>k+1)}/></MobileDisclosure>}<MobileDisclosure title="Riegos y lluvias del lote">{(detail.events?.observed||[]).slice(-14).reverse().map(e=><div className="mobile-state-row" key={e.date}><span>{new Date(e.date+'T12:00:00').toLocaleDateString('es-AR')}</span><b>{mobileNumber(e.seconds/3600)} h · {e.mm==null?'Lámina desconocida':`${mobileNumber(e.mm)} mm`}{e.inProgress?' · en curso':''}</b></div>)}{(detail.events?.rain||[]).slice(-14).map(e=><p className="mobile-muted" key={e.date}>Lluvia {e.date}: {mobileNumber(e.mm)} mm</p>)}<MobileAction secondary to="/riego?tab=monitoreo">Ver en Monitoreo</MobileAction></MobileDisclosure><MobileDisclosure title="Riegos programados"><ScheduledIrrigationPanel detail={detail}/></MobileDisclosure></MobilePage>;
  return (
    <div className="mx-auto max-w-[1400px] space-y-5 p-4 md:p-6">
      <Link to="/riego?tab=balance" className="inline-flex items-center gap-1.5 text-sm font-semibold text-emerald-800 hover:underline"><ArrowLeft size={15} />Volver a Balance hídrico</Link>
      <ModuleHeader />
      <InitialMoistureNotice />
      <LotSoilProfileButton key={lot.id} lot={lot} onSaved={() => setReloadKey(k => k + 1)} />
      <div>
        <h2 className="text-lg font-bold text-charcoal">{lot.name}</h2>
        <p className="text-xs text-slate-500">{lot.farm} · {lot.crop} · {lot.area_ha} ha{lot.sector ? ` · ${lot.sector}` : ''}</p>
        {profile && (
          <p className="mt-1 text-xs text-slate-400">
            Modelo de suelo:{' '}
            <b className="text-slate-500">
              {model ? model.name : 'sin modelo de suelo vinculado'}
              {model?.recharge_efficiency != null ? ` · eficiencia de recarga ${Math.round(model.recharge_efficiency * 100)}%` : ''}
              {model?.calibration_status === 'calibrated' ? '' : model ? ' · sin calibrar' : ''}
            </b>
          </p>
        )}
      </div>
      <section className="rounded-2xl border bg-white p-4 text-sm">
        <h3 className="font-bold">Riego registrado en Monitoreo</h3>
        <p className="mt-1 text-xs text-slate-500">Tiempo con válvula abierta y pozo encendido. Lámina estimada según el diseño y las asignaciones actuales del equipo; las confirmaciones antiguas del cronograma no se suman.</p>
        <div className="mt-3 space-y-2">{(detail.events?.observed || []).slice(-7).reverse().map(e => <div key={e.date} className="flex flex-wrap justify-between gap-2 rounded-lg bg-slate-50 p-2"><b>{new Date(`${e.date}T12:00:00`).toLocaleDateString('es-AR')}</b><span>{(e.seconds / 3600).toLocaleString('es-AR', { maximumFractionDigits: 1 })} h · {e.mm == null ? 'Lámina sin calcular' : `${e.mm.toLocaleString('es-AR', { maximumFractionDigits: 1 })} mm`}{e.inProgress ? ' · En curso' : ''}</span></div>)}</div>
        {!detail.events?.observed?.length && <p className="mt-2 text-slate-500">Sin riegos registrados para este lote.</p>}
        <Link to="/riego?tab=monitoreo" className="mt-3 inline-block font-semibold text-emerald-800">Ver o corregir en Monitoreo de riegos</Link>
      </section>
      {!profile ? (
        <p className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">
          Este lote no tiene perfil de suelo configurado. Configuralo en Configuración → Water & Energy.
        </p>
      ) : (
        <>
          {detail.forecast_status !== 'ok' && (
            <p className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">{noForecastReason(detail)}</p>
          )}
          {detail.forecast_status === 'ok' && (
            <>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-8">
                <MetricCard
                  label="Suma de perfil"
                  value={`${state.total_profile_water_mm} mm`}
                  detail={`${state.available_water_percent}% de la capacidad útil · ${SOURCE_LABEL[state.state_source] || 'calculado'}`}
                  tone={state.status === 'RECARGAR' ? 'red' : 'light'}
                />
                <MetricCard label="Capacidad de campo" value={state.field_capacity_storage_mm != null ? `${state.field_capacity_storage_mm} mm` : '—'} detail={`Agua útil ${state.total_available_water_capacity_mm} mm · marchitez ${state.wilting_storage_mm} mm`} tone="light" />
                <MetricCard label="Umbral de recarga" value={state.recharge_storage_mm != null ? `${state.recharge_storage_mm} mm` : '—'} tone="light" />
                <MetricCard label="Objetivo de recarga" value={state.target_storage_mm != null ? `${state.target_storage_mm} mm` : '—'} tone="light" />
                <MetricCard
                  label="Kc actual"
                  value={detail.kc != null ? detail.kc.toFixed(3) : 'Falta Kc'}
                  detail={detail.kc_details?.stage ? `${detail.kc_details.stage} · ${detail.kc_details.age_years ?? '—'} años${detail.kc_details.phenology_delay_days ? ` · atraso ${detail.kc_details.phenology_delay_days} d` : ''}` : ''}
                  tone="light"
                />
                <MetricCard label="ETc · 15 días" value={detail.kc_missing ? 'Falta Kc' : `${round1(detail.scenarioWithoutIrrigation.slice(0, 15).reduce((s, p) => s + (p.etc_mm || 0), 0))} mm`} tone="light" />
                <MetricCard label="Lluvia prevista · 15 días" value={`${round1(detail.scenarioWithoutIrrigation.slice(0, 15).reduce((s, p) => s + (p.rainfall_mm || 0), 0))} mm`} tone="light" />
                <MetricCard label="Riego recomendado" value={detail.recommendation ? `${detail.recommendation.recommended_irrigation_mm} mm` : detail.forecast_quality?.level === 'blocked' ? 'Pausado' : detail.kc_missing ? 'Falta Kc' : 'No requerido'} tone={detail.recommendation ? 'amber' : 'light'} />
              </div>
              <MoistureChart detail={detail} />
              {scaleCard()}
              <ScheduledIrrigationPanel detail={detail} />
              <div id="recomendacion"><RecommendationCard detail={detail} /></div>
              {detail.forecast_confidence === 'partial' && (
                <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">
                  <p className="font-bold">Confianza del forecast: parcial</p>
                  <ul className="mt-1 list-disc space-y-0.5 pl-4">
                    {(detail.forecast_quality?.warnings || []).map(warning => <li key={warning}>{warning}</li>)}
                  </ul>
                </div>
              )}
              {detail.below_wilting && <p className="text-xs font-semibold text-red-600">Advertencia: la proyección del lote alcanza el punto de marchitez (agua útil agotada) sin riego adicional.</p>}
            </>
          )}
          <div id="estado-inicial"><InitialStateConfig detail={detail} onSaved={() => setReloadKey(k => k + 1)} /></div>
        </>
      )}
    </div>
  );
}
