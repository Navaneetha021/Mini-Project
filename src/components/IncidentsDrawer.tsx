import React, { useState } from 'react';
import { RoadIncident } from '../types.ts';
import { AlertTriangle, AlertCircle, ShieldAlert, Check, X, Filter, Navigation } from 'lucide-react';

interface IncidentsDrawerProps {
  incidents: RoadIncident[];
  avoidClosures: boolean;
  onToggleAvoidClosures: () => void;
  onSelectIncident?: (incident: RoadIncident) => void;
  selectedIncident?: RoadIncident | null;
  onClose?: () => void;
}

export const IncidentsDrawer: React.FC<IncidentsDrawerProps> = ({
  incidents,
  avoidClosures,
  onToggleAvoidClosures,
  onSelectIncident,
  selectedIncident,
  onClose,
}) => {
  const [filterType, setFilterType] = useState<'all' | 'closure' | 'hazard'>('all');

  const filteredIncidents = incidents.filter((inc) => {
    if (filterType === 'all') return true;
    return inc.type === filterType;
  });

  return (
    <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 shadow-xl">
      {/* Header */}
      <div className="flex items-center justify-between pb-3 border-b border-slate-800">
        <div className="flex items-center gap-2">
          <div className="w-7 h-7 rounded-lg bg-red-500/20 border border-red-500/40 flex items-center justify-center text-red-400">
            <AlertTriangle className="w-4 h-4" />
          </div>
          <div>
            <h4 className="text-xs font-bold text-white uppercase tracking-wider">Live Route Bottlenecks</h4>
            <p className="text-[10px] text-slate-400">
              {incidents.length === 0
                ? 'All clear — 0 active congestion bottlenecks detected'
                : `${incidents.length} live congestion ${incidents.length === 1 ? 'zone' : 'zones'} detected`}
            </p>
          </div>
        </div>

        {onClose && (
          <button onClick={onClose} className="text-slate-400 hover:text-white p-1">
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      {/* Auto-Avoid Closures Master Toggle */}
      <div className="my-3 p-3 rounded-xl bg-slate-800/80 border border-slate-700/70 flex items-center justify-between gap-3">
        <div>
          <span className="text-xs font-semibold text-white block">Avoid Heavy Congestion</span>
          <span className="text-[10px] text-slate-400 block">
            Prefer green &amp; yellow corridors using live Google speed telemetry
          </span>
        </div>
        <button
          onClick={onToggleAvoidClosures}
          className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none ${
            avoidClosures ? 'bg-emerald-600' : 'bg-slate-700'
          }`}
          role="switch"
          aria-checked={avoidClosures}
        >
          <span
            className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow-lg ring-0 transition duration-200 ease-in-out ${
              avoidClosures ? 'translate-x-5' : 'translate-x-0'
            }`}
          />
        </button>
      </div>

      {/* Incident Type Filter Tabs */}
      <div className="flex items-center gap-1.5 mb-3">
        <button
          onClick={() => setFilterType('all')}
          className={`px-2.5 py-1 rounded-lg text-[11px] font-medium transition-all ${
            filterType === 'all'
              ? 'bg-slate-700 text-white'
              : 'bg-slate-800/50 text-slate-400 hover:text-slate-200'
          }`}
        >
          All ({incidents.length})
        </button>
        <button
          onClick={() => setFilterType('closure')}
          className={`px-2.5 py-1 rounded-lg text-[11px] font-medium transition-all ${
            filterType === 'closure'
              ? 'bg-red-600/30 text-red-300 border border-red-500/40'
              : 'bg-slate-800/50 text-slate-400 hover:text-slate-200'
          }`}
        >
          🔴 Heavy Jam ({incidents.filter((i) => i.type === 'closure').length})
        </button>
        <button
          onClick={() => setFilterType('hazard')}
          className={`px-2.5 py-1 rounded-lg text-[11px] font-medium transition-all ${
            filterType === 'hazard'
              ? 'bg-amber-600/30 text-amber-300 border border-amber-500/40'
              : 'bg-slate-800/50 text-slate-400 hover:text-slate-200'
          }`}
        >
          🟡 Slowdown ({incidents.filter((i) => i.type === 'hazard').length})
        </button>
      </div>

      {/* Incidents List */}
      <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
        {filteredIncidents.length === 0 ? (
          <div className="p-3 rounded-xl bg-emerald-950/30 border border-emerald-500/30 text-[11px] text-emerald-300 text-center">
            No live heavy congestion bottlenecks detected along your active route.
          </div>
        ) : filteredIncidents.map((inc) => {
          const isSelected = selectedIncident?.id === inc.id;
          const isClosure = inc.type === 'closure';
          const isAccident = inc.type === 'accident';

          return (
            <div
              key={inc.id}
              onClick={() => onSelectIncident && onSelectIncident(inc)}
              className={`p-2.5 rounded-xl border text-left cursor-pointer transition-all ${
                isSelected
                  ? 'bg-slate-800 border-sky-500 ring-1 ring-sky-500/40'
                  : 'bg-slate-800/50 hover:bg-slate-800 border-slate-700/50'
              }`}
            >
              <div className="flex items-start justify-between gap-2 mb-1">
                <div className="flex items-center gap-1.5">
                  <span
                    className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${
                      isClosure
                        ? 'bg-red-500/20 text-red-300 border border-red-500/30'
                        : isAccident
                        ? 'bg-orange-500/20 text-orange-300 border border-orange-500/30'
                        : 'bg-amber-500/20 text-amber-300 border border-amber-500/30'
                    }`}
                  >
                    {isClosure ? 'HEAVY TRAFFIC' : isAccident ? 'COLLISION' : 'SLOWDOWN'}
                  </span>
                  <span className="text-[10px] text-slate-400">{inc.reportedAgo}</span>
                </div>

                <span className="text-[10px] font-bold text-amber-400">
                  +{inc.delayMinutes}m delay
                </span>
              </div>

              <h5 className="text-xs font-semibold text-slate-200 leading-snug">{inc.title}</h5>
              <p className="text-[11px] text-slate-400 mt-0.5">{inc.affectedRoad}</p>
            </div>
          );
        })}
      </div>
    </div>
  );
};
