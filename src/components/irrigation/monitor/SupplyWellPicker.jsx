import React from 'react';

const wellName = well => /^\d+$/.test(String(well.name)) ? `Pozo ${well.name}` : well.name;

// "¿Con qué pozo estás regando?" al abrir una válvula. Obligatorio cuando
// el pozo asignado no figura encendido (por ejemplo, porque está roto).
export default function SupplyWellPicker({ choice, value, onChange, large = false }) {
  if (!choice?.ask) return null;
  const assigned = choice.assigned;
  return <fieldset className="space-y-2">
    <legend className={`font-bold ${large ? 'text-lg' : 'text-sm'}`}>¿Con qué pozo estás regando?</legend>
    {choice.required && <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900">
      {assigned ? `${wellName(assigned)} (el asignado) figura ${assigned.current_active === false ? 'apagado' : 'sin registro'}.` : 'Esta válvula no tiene pozo asignado.'} Si está roto, elegí el pozo con el que estás regando.
    </p>}
    <div className="grid gap-2">{choice.options.map(well => {
      const selected = value === well.id;
      return <button type="button" key={well.id} aria-pressed={selected} onClick={() => onChange(well.id)}
        className={`flex items-center justify-between gap-3 rounded-xl border-2 px-4 text-left font-semibold ${large ? 'min-h-14 text-base' : 'min-h-11 text-sm'} ${selected ? 'border-emerald-700 bg-emerald-50 text-emerald-950' : 'border-slate-200 bg-white text-slate-800'}`}>
        <span>{wellName(well)}{well.assigned ? ' · asignado' : ''}</span>
        <span className={`text-xs font-bold ${well.current_active ? 'text-emerald-700' : 'text-slate-500'}`}>{well.current_active === true ? 'Encendido' : well.current_active === false ? 'Apagado' : 'Sin registro'}</span>
      </button>;
    })}</div>
  </fieldset>;
}
