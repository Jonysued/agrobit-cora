import React from 'react';

const fmt = value => (value == null || !Number.isFinite(Number(value)) ? '—' : Number(value).toLocaleString('es-AR', { maximumFractionDigits: 1 }));
const fmtDate = value => {
  const time = Date.parse(value);
  return Number.isFinite(time)
    ? new Intl.DateTimeFormat('es-AR', { timeZone: 'America/Argentina/Buenos_Aires', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }).format(new Date(time))
    : '—';
};

// Barra de 0–100 % entre recarga y lleno; la lectura puede quedar fuera.
function ScaleBar({ percent }) {
  const position = Math.max(-10, Math.min(110, percent ?? 0));
  const left = `${((position + 10) / 120) * 100}%`;
  return (
    <div className="relative mt-3 h-3 rounded-full bg-slate-100" aria-hidden="true">
      <div className="absolute inset-y-0 rounded-full bg-emerald-100" style={{ left: `${(10 / 120) * 100}%`, right: `${(10 / 120) * 100}%` }} />
      <div className="absolute inset-y-[-3px] w-0.5 bg-rose-500" style={{ left: `${(10 / 120) * 100}%` }} />
      <div className="absolute inset-y-[-3px] w-0.5 bg-sky-500" style={{ left: `${(110 / 120) * 100}%` }} />
      {percent != null && <div className="absolute top-1/2 h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white bg-emerald-900 shadow" style={{ left }} />}
    </div>
  );
}

// Escala aprendida de la sonda al lado de los valores configurados.
// `configured` trae los umbrales actuales del perfil (mm de perfil
// completo). `lucientPercent` es el estado del lote según el balance.
export default function LearnedScaleCard({ scale, configured, probeName, lucientPercent, compact = false }) {
  if (!scale) {
    return (
      <section className="rounded-2xl border border-slate-200 bg-white p-4 text-sm text-slate-500">
        <h3 className="font-bold text-charcoal">Escala aprendida de la sonda</h3>
        <p className="mt-1">Todavía no hay al menos 3 recargas medidas por la sonda para aprender su lleno.</p>
      </section>
    );
  }
  return (
    <section className="rounded-2xl border border-indigo-200 bg-white p-4 text-sm shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="font-bold text-charcoal">Escala aprendida de la sonda{probeName ? ` ${probeName}` : ''}</h3>
          <p className="mt-0.5 text-xs text-slate-500">Lleno y recarga calculados de lo que mide la sonda, como hace CropX. Es una comparación: todavía no cambia las recomendaciones.</p>
        </div>
        <span className="rounded-full bg-indigo-50 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-indigo-700">En prueba</span>
      </div>
      <div className={`mt-3 grid gap-2 ${compact ? 'grid-cols-1' : 'sm:grid-cols-3'}`}>
        <div className="rounded-xl bg-[#f2f7ef] px-3 py-2.5">
          <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Sonda hoy</p>
          <p className="mt-0.5 text-lg font-extrabold text-emerald-900">{scale.percent == null ? '—' : `${scale.percent}%`}</p>
          <p className="text-xs text-slate-500">{scale.status || 'Sin lectura'} · {fmt(scale.currentMm)} mm</p>
          {lucientPercent != null && <p className="mt-1 text-xs text-slate-600">Balance de Lucient: <b>{fmt(lucientPercent)}%</b> de la capacidad útil</p>}
        </div>
        <div className="rounded-xl bg-sky-50 px-3 py-2.5">
          <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Lleno</p>
          <p className="mt-0.5 text-lg font-extrabold text-sky-800">{fmt(scale.fullMm)} mm</p>
          <p className="text-xs text-slate-500">Configurado hoy (capacidad de campo): {fmt(configured?.field_capacity_storage_mm)} mm</p>
        </div>
        <div className="rounded-xl bg-rose-50 px-3 py-2.5">
          <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Recarga</p>
          <p className="mt-0.5 text-lg font-extrabold text-rose-800">{fmt(scale.refillMm)} mm</p>
          <p className="text-xs text-slate-500">{scale.ratio ? `${Math.round(scale.ratio * 100)}% del lleno · ` : ''}configurado hoy: {fmt(configured?.recharge_storage_mm)} mm</p>
        </div>
      </div>
      <ScaleBar percent={scale.percent} />
      <div className="mt-1 flex justify-between text-[10px] font-semibold text-slate-500"><span>Recarga</span><span>Lleno</span></div>
      <p className="mt-2 text-xs text-slate-500">
        Aprendido de {scale.samples ?? 0} recargas medidas (nivel 24 h después de cada pico, últimos 60 días) · actualizado {fmtDate(scale.learnedAt)}.
        {' '}Última lectura de la sonda: {fmtDate(scale.currentAt)}.
      </p>
      {scale.stale && <p className="mt-1 text-xs font-semibold text-amber-700">La sonda no manda datos recientes: el porcentaje corresponde a su última lectura.</p>}
    </section>
  );
}
