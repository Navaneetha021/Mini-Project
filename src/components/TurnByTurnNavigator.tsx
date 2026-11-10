import React, { useState, useEffect } from 'react';
import { RouteOption, Coordinates } from '../types.ts';
import { Navigation, Play, Pause, X, ChevronRight, Volume2, VolumeX, ShieldAlert, CheckCircle2 } from 'lucide-react';

interface TurnByTurnNavigatorProps {
  route: RouteOption;
  onClose: () => void;
  onUpdateCarPosition: (pos: Coordinates | null) => void;
}

export const TurnByTurnNavigator: React.FC<TurnByTurnNavigatorProps> = ({
  route,
  onClose,
  onUpdateCarPosition,
}) => {
  const [currentStepIdx, setCurrentStepIdx] = useState(0);
  const [isPlaying, setIsPlaying] = useState(true);
  const [speedKmh, setSpeedKmh] = useState(48);
  const [soundEnabled, setSoundEnabled] = useState(true);

  const steps = route.steps;
  const currentStep = steps[currentStepIdx] || steps[0];

  // Auto-progress simulation
  useEffect(() => {
    if (!isPlaying) return;

    const interval = setInterval(() => {
      setCurrentStepIdx((prev) => {
        const next = prev + 1;
        if (next >= steps.length) {
          setIsPlaying(false);
          return prev;
        }
        return next;
      });
    }, 4500);

    return () => clearInterval(interval);
  }, [isPlaying, steps.length]);

  // Update car position along route path
  useEffect(() => {
    if (route.path && route.path.length > 0) {
      const pathIdx = Math.min(
        route.path.length - 1,
        Math.floor((currentStepIdx / Math.max(1, steps.length - 1)) * (route.path.length - 1))
      );
      onUpdateCarPosition(route.path[pathIdx]);
    }

    return () => {
      onUpdateCarPosition(null);
    };
  }, [currentStepIdx, route.path, steps.length, onUpdateCarPosition]);

  return (
    <div className="absolute top-4 left-4 right-4 sm:left-6 sm:w-96 bg-slate-900/95 backdrop-blur-xl border border-slate-700/80 rounded-2xl p-4 shadow-2xl text-white z-30 animate-in fade-in slide-in-from-top-4">
      {/* Top Bar: Navigating Mode & Close */}
      <div className="flex items-center justify-between pb-3 border-b border-slate-800">
        <div className="flex items-center gap-2">
          <div className="w-7 h-7 rounded-lg bg-sky-500/20 border border-sky-400/40 flex items-center justify-center text-sky-400 animate-pulse">
            <Navigation className="w-4 h-4" />
          </div>
          <div>
            <span className="text-xs font-bold text-sky-400 uppercase tracking-wider">Live Route Guidance</span>
            <p className="text-[10px] text-slate-400">Step {currentStepIdx + 1} of {steps.length}</p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={() => setSoundEnabled(!soundEnabled)}
            className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300"
            title={soundEnabled ? 'Mute voice prompts' : 'Enable voice prompts'}
          >
            {soundEnabled ? <Volume2 className="w-3.5 h-3.5 text-sky-400" /> : <VolumeX className="w-3.5 h-3.5 text-slate-500" />}
          </button>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white"
            title="Exit navigation"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Primary Maneuver Card */}
      <div className="my-3 p-3.5 rounded-xl bg-slate-800/80 border border-slate-700/60 flex items-start gap-3">
        <div className="w-10 h-10 rounded-xl bg-indigo-600 flex items-center justify-center text-white shrink-0 shadow-md">
          <ChevronRight className="w-6 h-6 rotate-[-45deg]" />
        </div>
        <div className="flex-1">
          <div className="flex items-center justify-between text-xs text-sky-300 font-semibold mb-0.5">
            <span>In {currentStep.distance}</span>
            <span className="text-[10px] text-slate-400">~{currentStep.duration}</span>
          </div>
          <p className="text-sm font-bold text-white leading-snug">
            {currentStep.instruction}
          </p>

          {currentStep.warning && (
            <div className="mt-2 flex items-center gap-1.5 text-[11px] text-amber-300 bg-amber-500/10 px-2 py-1 rounded border border-amber-500/30">
              <ShieldAlert className="w-3.5 h-3.5 shrink-0 text-amber-400" />
              <span>{currentStep.warning}</span>
            </div>
          )}
        </div>
      </div>

      {/* Progress & Speedometer Stats */}
      <div className="grid grid-cols-3 gap-2 py-2 border-t border-slate-800 text-center">
        <div className="bg-slate-800/40 p-2 rounded-lg">
          <span className="text-[10px] text-slate-400 uppercase tracking-wider block">Speed</span>
          <span className="text-base font-extrabold text-white">{speedKmh}</span>
          <span className="text-[9px] text-slate-400 ml-1">km/h</span>
        </div>
        <div className="bg-slate-800/40 p-2 rounded-lg">
          <span className="text-[10px] text-slate-400 uppercase tracking-wider block">Remaining</span>
          <span className="text-base font-extrabold text-white">{route.distanceKm}</span>
          <span className="text-[9px] text-slate-400 ml-1">km</span>
        </div>
        <div className="bg-slate-800/40 p-2 rounded-lg">
          <span className="text-[10px] text-slate-400 uppercase tracking-wider block">ETA</span>
          <span className="text-base font-extrabold text-emerald-400">
            {route.durationMinutes < 60
              ? `${route.durationMinutes}`
              : `${Math.floor(route.durationMinutes / 60)}h ${route.durationMinutes % 60}m`}
          </span>
          {route.durationMinutes < 60 && <span className="text-[9px] text-slate-400 ml-1">mins</span>}
        </div>
      </div>

      {/* Simulation Controls */}
      <div className="mt-3 flex items-center justify-between gap-2 pt-2 border-t border-slate-800">
        <button
          onClick={() => setIsPlaying(!isPlaying)}
          className={`flex-1 py-2 px-3 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors ${
            isPlaying
              ? 'bg-amber-500/20 text-amber-300 hover:bg-amber-500/30 border border-amber-500/40'
              : 'bg-emerald-600 text-white hover:bg-emerald-500'
          }`}
        >
          {isPlaying ? (
            <>
              <Pause className="w-3.5 h-3.5" /> Pause Drive
            </>
          ) : (
            <>
              <Play className="w-3.5 h-3.5" /> Resume Drive
            </>
          )}
        </button>

        <button
          onClick={() => {
            if (currentStepIdx < steps.length - 1) {
              setCurrentStepIdx(currentStepIdx + 1);
            }
          }}
          disabled={currentStepIdx >= steps.length - 1}
          className="py-2 px-3 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold disabled:opacity-40"
        >
          Next Turn &rarr;
        </button>
      </div>

      {currentStepIdx >= steps.length - 1 && (
        <div className="mt-3 p-2 rounded-lg bg-emerald-500/20 border border-emerald-500/40 text-emerald-300 text-xs flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-400" />
          <span>You have arrived at your destination!</span>
        </div>
      )}
    </div>
  );
};
