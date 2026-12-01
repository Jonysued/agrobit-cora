import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { rechargeRow, rechargeSummary, rootZoneSummary, soilWaterService } from '@/services/waterEnergy';

const fmt = (value, digits = 1) => (value == null ? '—' : Number(value).toLocaleString('es-AR', { maximumFractionDigits: digits }));
const fmtDate = value => {
  const time = Date.parse(value);
  return Number.isFinite(time)
    ? new Intl.DateTimeFormat('es-AR', { timeZone: 'America/Argentina/Buenos_Aires', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }).format(new Date(time))
    : '—';
};

function RootZone({ zone }) {
  const max = Math.max(...zone.layers.map(layer => layer.lossMm), 0.01);
  return (
    <div className="rounded-xl bg-[#f2f7ef] p-3">
      <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Zona radicular activa</p>
      <p className="mt-0.5 text-lg font-extrabold text-emerald-900">{zone.activeDepthCm != null ? `0–${fmt(zone.activeDepthCm, 0)} cm` : 'Aprendiendo'}</p>
      <p className="text-xs text-slate-600">
        De acá sale el 90% del consumo diario{zone.dailyLossMm != null ? ` (${fmt(zone.dailyLossMm)} mm/día en la sonda)` : ''}.
        {zone.configuredDepthCm != null && <> Configurada en el perfil: <b>{fmt(zone.configuredDepthCm, 0)} cm</b>.</>}
      </p>
      {zone.shallowerThanConfigured && <p className="mt-1 text-xs font-semibold text-amber-700">Las raíces activas están más arriba de lo configurado.</p>}
      <div className="mt-2 space-y-0.5" aria-label="Consumo diario por profundidad">
        {zone.layers.map(layer => (
          <div key={layer.depthCm} className="flex items-center gap-2 text-[10px] text-slate-500">
            <span className="w-10 text-right tabular-nums">{fmt(layer.depthCm, 0)} cm</span>
            <div className="h-2 flex-1 rounded bg-white">
              <div className={`h-2 rounded ${zone.activeDepthCm != null && layer.depthCm < zone.activeDepthCm ? 'bg-emerald-600' : 'bg-slate-300'}`} style={{ width: `${(layer.lossMm / max) * 100}%` }} />
            </div>
            <span className="w-14 tabular-nums">{fmt(layer.lossMm, 2)} mm</span>
          </div>
        ))}
      </div>
      {zone.samples != null && <p className="mt-1 text-[10px] text-slate-400">Mediana de {zone.samples} días sin recarga (últimos 45 días).</p>}
    </div>
  );
}

function Effective({ summary }) {
  return (
    <div className="rounded-xl bg-sky-50 p-3">
      <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Recarga efectiva · últimos 60 días</p>
      <p className="mt-0.5 text-lg font-extrabold text-sky-900">{fmt(summary.rootRetainedMm)} mm <span className="text-xs font-semibold text-slate-500">quedan en las raíces a las 24 h</span></p>
      <ul className="mt-1 space-y-0.5 text-xs text-slate-600">
        <li>El perfil sube {fmt(summary.riseMm)} mm en el pico{summary.retainedShare != null ? `; a las 24 h queda el ${summary.retainedShare}% en la zona activa` : ''}.</li>
        <li>El agua llega hasta {fmt(summary.wettingDepthCm, 0)} cm (mediana).</li>
        {summary.drainageShare != null && <li>En el {Math.round(summary.drainageShare * 100)}% de las recargas pasan al menos 2 mm por debajo de las raíces.</li>}
        {summary.rootRetainedPerHourMm != null
          ? <li>Por hora de riego registrado quedan {fmt(summary.rootRetainedPerHourMm, 2)} mm en las raíces ({summary.irrigationEvents} riegos con registro).</li>
          : <li>Todavía no hay riegos registrados con QR (válvula y pozo) que coincidan con estas recargas.</li>}
      </ul>
      <p className="mt-1 text-[10px] text-slate-400">{summary.events} recargas medidas.</p>
    </div>
  );
}

// Lo que aprende la sonda de su perfil: zona radicular activa y
// recargas efectivas. Se recalcula cada hora en el servidor.
export default function RechargeLearningCard({ model, probeId, probeName, configuredRootCm, compact = false }) {
  const recharges = useQuery({
    queryKey: ['probe-recharges', probeId],
    enabled: !!probeId,
    staleTime: 300000,
    queryFn: () => soilWaterService.getProbeRecharges(probeId, compact ? 6 : 12),
  });
  const zone = rootZoneSummary(model, configuredRootCm);
  const summary = rechargeSummary(model);
  const rows = (recharges.data || []).map(rechargeRow);
  if (!zone && !summary && !rows.length) return null;
  return (
    <section className="rounded-2xl border border-emerald-950/10 bg-white p-4 text-sm shadow-sm">
      <h3 className="font-bold text-charcoal">Lo que aprende la sonda{probeName ? ` ${probeName}` : ''}</h3>
      <p className="mt-0.5 text-xs text-slate-500">Se recalcula cada hora con las lecturas nuevas. Es información para entender el suelo: todavía no cambia las recomendaciones.</p>
      <div className={`mt-3 grid gap-2 ${compact ? 'grid-cols-1' : 'md:grid-cols-2'}`}>
        {zone && <RootZone zone={zone} />}
        {summary && <Effective summary={summary} />}
      </div>
      {rows.length > 0 && (
        <div className="mt-3">
          <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Últimas recargas</p>
          {compact ? (
            <ul className="mt-1 divide-y divide-slate-100">
              {rows.map(row => (
                <li key={row.id} className="py-1.5 text-xs">
                  <b>{fmtDate(row.startedAt)}</b> · {row.source}{row.hours ? ` · ${fmt(row.hours)} h` : ''}
                  <br />Subió {fmt(row.riseMm)} mm · quedaron {row.complete ? `${fmt(row.rootRetainedMm)} mm` : '(en curso)'} en raíces · llegó a {fmt(row.wettingDepthCm, 0)} cm
                </li>
              ))}
            </ul>
          ) : (
            <div className="mt-1 overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="text-[10px] uppercase tracking-wider text-slate-400">
                  <tr><th className="py-1 pr-3">Inicio</th><th className="pr-3">Origen</th><th className="pr-3">Riego</th><th className="pr-3">Subió</th><th className="pr-3">Quedó en raíces (24 h)</th><th className="pr-3">Bajó de raíces</th><th>Llegó a</th></tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {rows.map(row => (
                    <tr key={row.id}>
                      <td className="py-1.5 pr-3 font-semibold text-charcoal">{fmtDate(row.startedAt)}</td>
                      <td className={`pr-3 ${row.irrigated ? 'text-emerald-800' : 'text-slate-500'}`}>{row.source}</td>
                      <td className="pr-3">{row.hours ? `${fmt(row.hours)} h${row.appliedMm != null ? ` · ${fmt(row.appliedMm)} mm` : ''}` : row.rainMm >= 2 ? `${fmt(row.rainMm)} mm lluvia` : '—'}</td>
                      <td className="pr-3">{fmt(row.riseMm)} mm</td>
                      <td className="pr-3">{row.complete ? `${fmt(row.rootRetainedMm)} mm${row.retainedShare != null ? ` (${row.retainedShare}%)` : ''}` : 'En curso'}</td>
                      <td className="pr-3">{row.complete ? `${fmt(row.belowRootMm)} mm` : '—'}</td>
                      <td>{fmt(row.wettingDepthCm, 0)} cm</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <p className="mt-1 text-[10px] text-slate-400">"Quedó en raíces" es el cambio en la zona activa entre el inicio y 24 h después del pico; ya descuenta el consumo de ese día. "Sin riego registrado": la sonda vio la recarga pero no hay registro QR de válvula y pozo.</p>
        </div>
      )}
    </section>
  );
}
