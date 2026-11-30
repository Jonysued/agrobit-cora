import React, { createContext, useContext, useEffect } from 'react';
import { useQueries, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/lib/AuthContext';
import { useLocation } from 'react-router-dom';
import { useIsMobile } from '@/hooks/use-mobile';
import { backend } from '@/api/backendClient';
const FarmContext = createContext(null);
const names=['Lot','Campaign','ProductionRecord','Objective','HealthRecord','IrrigationDesign','IrrigationProgram','IrrigationLog','LotDocument','Observation','PruningRecord'];
export function FarmProvider({children}){
  const {user}=useAuth();
  const client=useQueryClient();
  useEffect(()=>{const refresh=()=>client.invalidateQueries({queryKey:['farm-data',user?.id,user?.role]});window.addEventListener('lucient:data-mutated',refresh);return()=>window.removeEventListener('lucient:data-mutated',refresh);},[client,user?.id,user?.role]);
  const regador=user?.role==='regador';
  const {pathname}=useLocation();
  const mobile=useIsMobile();
  // Each screen waits only for its own entities; histories and documents
  // are requested when their sections are opened, not at app startup.
  const required=pathname==='/dashboard'
    ? (mobile ? ['Lot','IrrigationProgram'] : ['Lot','IrrigationProgram','ProductionRecord','Objective','HealthRecord'])
    : pathname.startsWith('/water-energy/sensores/') ? ['Lot'] : names;
  const queries=useQueries({queries:names.map(name=>({
    queryKey:['farm-data',user?.id,user?.role,name],
    enabled:!!user && !regador && required.includes(name),
    staleTime:60000,
    queryFn:()=>backend.entities[name].list(),
  }))});
  const data=Object.fromEntries(names.map((name,i)=>[name,queries[i].data??[]]));
  const active=queries.filter((_,i)=>required.includes(names[i]));
  const refetch=()=>Promise.all(active.map(query=>query.refetch()));
  return <FarmContext.Provider value={{...data,loading:!regador && active.some(query=>query.isLoading),error:active.find(query=>query.error)?.error,refetch}}>{children}</FarmContext.Provider>;
}
export const useFarm=()=>useContext(FarmContext);
