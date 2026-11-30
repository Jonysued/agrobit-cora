import React from 'react';

const fmtDate = s => new Date(`${s}T00:00:00`).toLocaleDateString('es-AR', { weekday: 'long', day: 'numeric', month: 'long' });

// Tarjeta de recomendación de riego (agua útil en mm de la curva
// calculada del lote). Sin Kc configurado no se genera recomendación
// automática — se informa el motivo.
export default function RecommendationCard({ detail }) {
  const { lot, recommendation, energy, kc_missing, forecast_confidence, forecast_quality } = detail;
  if (kc_missing) {
    return (
      <section className="rounded-2xl border border-amber-200 bg-amber-50 p-5">
        <h3 className="font-bold text-amber-900">Recomendación</h3>
        <p className="mt-1 text-sm text-amber-800">Falta configurar Kc — granadas y olivos lo calculan automáticamente por cultivo, edad y etapa fenológica; para otros cultivos definí un override temporal en Configuración → Water & Energy → Perfiles de suelo.</p>
      </section>
    );
  }
  if (forecast_quality?.level === 'blocked') {
    return (
      <section className="rounded-2xl border border-red-200 bg-red-50 p-5">
        <h3 className="font-bold text-red-900">Recomendación pausada</h3>
        <p className="mt-1 text-sm text-red-800">No se genera una lámina automática hasta recuperar insumos confiables.</p>
        <ul className="mt-2 list-disc space-y-1 pl-5 text-xs font-semibold text-red-700">
          {(forecast_quality.blocked_reasons || []).map(reason => <li key={reason}>{reason}</li>)}
        </ul>
      </section>
    );
  }
  if (!recommendation) {
    return (
      <section className="rounded-2xl border border-emerald-200 bg-emerald-50 p-5">
        <h3 className="font-bold text-emerald-900">Recomendación</h3>
        <p className="mt-1 text-sm text-emerald-800">No se requiere riego adicional en los próximos 15 días: con lo ya programado el perfil se mantiene en su objetivo.</p>
      </section>
    );
  }
  const rows = [
    ['Recarga necesaria del perfil', `${recommendation.profile_recharge_needed_mm} mm`],
    ...(detail.efficiency != null ? [['Eficiencia de recarga del suelo', `${Math.round(detail.efficiency * 100)}%`]] : []),
    ['Volumen', `${recommendation.recommended_irrigation_m3.toLocaleString('es-AR')} m³`],
    ['Ventana recomendada', fmtDate(recommendation.recommended_start_date)],
    ['Tiempo estimado de bombeo', energy ? `${energy.hours} h` : 'Sin bomba asociada'],
    ...(detail.application_rate_mm_h ? [['Lámina por hora del equipo', `${detail.application_rate_mm_h} mm/h`]] : []),
    ['Consumo estimado', energy ? `${energy.kwh.toLocaleString('es-AR')} kWh` : '—'],
    ['Costo energético estimado', energy ? `$ ${energy.cost.toLocaleString('es-AR')}` : '—'],
  ];
  return (
    <section className="rounded-2xl bg-emerald-950 p-6 text-white shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="text-lg font-bold">Recomendación · Regar {lot.name}</h3>
        <span className="rounded-full bg-amber-400/20 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wide text-amber-300">Recomendación calculada{forecast_confidence === 'partial' ? ' · confianza parcial' : ''}</span>
      </div>
      <div className="mt-4 grid items-center gap-5 md:grid-cols-[auto_1fr]">
        <div className="text-center">
          <p className="text-4xl font-bold tracking-tight">{recommendation.recommended_irrigation_mm}<span className="ml-1 text-base font-semibold text-white/60">mm</span></p>
          <p className="mt-1 text-xs uppercase tracking-wider text-white/50">mm a aplicar</p>
        </div>
        <div className="grid gap-x-8 gap-y-2 text-sm sm:grid-cols-2">
          {rows.map(([k, v]) => (
            <div key={k} className="flex justify-between border-b border-white/10 pb-1.5"><span className="text-white/60">{k}</span><b>{v}</b></div>
          ))}
        </div>
      </div>
      {recommendation.reason && <p className="mt-4 text-xs leading-relaxed text-white/70">{recommendation.reason}</p>}
    </section>
  );
}
