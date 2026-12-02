import React, { useState, useEffect, useMemo, useRef } from 'react';
import { RouteOption, Coordinates, TravelModeId } from '../types.ts';
import {
  GpsTelemetry,
  matchGpsToRoute,
  formatDistanceMeters,
} from '../services/gpsNavigationService.ts';
import {
  Navigation,
  Play,
  Pause,
  X,
  Volume2,
  VolumeX,
  ShieldAlert,
  CheckCircle2,
  LocateFixed,
  RefreshCw,
  ArrowUp,
  CornerUpLeft,
  CornerUpRight,
  RotateCcw,
  Flag,
  Radio,
  AlertTriangle,
} from 'lucide-react';

interface TurnByTurnNavigatorProps {
  route: RouteOption;
  mode: TravelModeId;
  navSource: 'gps' | 'sim';
  onChangeNavSource: (src: 'gps' | 'sim') => void;
  gpsTelemetry: GpsTelemetry | null;
  gpsError: string | null;
  isGpsActive: boolean;
  followGps: boolean;
  onToggleFollowGps: () => void;
  onRequestEnableGps: () => void;
  onUseGpsAsOriginAndReroute: (coords: Coordinates) => void;
  onRerouteFromGps: (coords: Coordinates) => void;
  isRerouting: boolean;
  rerouteReason?: string | null;
  emergencyDetourAlert?: {
    reason: string;
    previousRouteName: string;
    newRouteName: string;
    minutesSaved: number;
    previousEtaMinutes: number;
    newEtaMinutes: number;
    triggeredAt: string;
  } | null;
  onDismissDetourAlert?: () => void;
  onClose: () => void;
  onUpdateCarPosition: (pos: Coordinates | null) => void;
  onActiveStepChange?: (stepIdx: number | null) => void;
}

function getManeuverIcon(instruction: string) {
  const lower = instruction.toLowerCase();
  if (lower.includes('arrive') || lower.includes('destination')) {
    return <Flag className="w-6 h-6" />;
  }
  if (lower.includes('u-turn') || lower.includes('uturn')) {
    return <RotateCcw className="w-6 h-6" />;
  }
  if (lower.includes('left')) {
    return <CornerUpLeft className="w-6 h-6" />;
  }
  if (lower.includes('right')) {
    return <CornerUpRight className="w-6 h-6" />;
  }
  return <ArrowUp className="w-6 h-6" />;
}

export const TurnByTurnNavigator: React.FC<TurnByTurnNavigatorProps> = ({
  route,
  mode,
  navSource,
  onChangeNavSource,
  gpsTelemetry,
  gpsError,
  isGpsActive,
  followGps,
  onToggleFollowGps,
  onRequestEnableGps,
  onUseGpsAsOriginAndReroute,
  onRerouteFromGps,
  isRerouting,
  rerouteReason,
  emergencyDetourAlert,
  onDismissDetourAlert,
  onClose,
  onUpdateCarPosition,
  onActiveStepChange,
}) => {
  const [simStepIdx, setSimStepIdx] = useState(0);
  const [isPlaying, setIsPlaying] = useState(true);
  const [soundEnabled, setSoundEnabled] = useState(true);

  const wasReroutingRef = useRef(false);
  const lastSpokenKeyRef = useRef<string>('');

  const steps = route.steps || [];

  const modeRerouteStrategy =
    mode === 'commuter'
      ? 'cost-effective & least congested'
      : mode === 'emergency'
      ? 'fastest & least time-consuming'
      : 'most tourist attractions';

  // Speak guidance safely via Web Speech API
  const speakPrompt = (text: string, key: string) => {
    if (!soundEnabled || typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    if (lastSpokenKeyRef.current === key) return;
    lastSpokenKeyRef.current = key;
    try {
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.rate = 1.02;
      utterance.pitch = 1.0;
      window.speechSynthesis.speak(utterance);
    } catch {
      // Ignore speech synthesis errors on restricted webviews
    }
  };

  // Stop speech when muted or unmounted
  useEffect(() => {
    if (!soundEnabled && typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    return () => {
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, [soundEnabled]);

  // Reset simulation index if route changes
  useEffect(() => {
    setSimStepIdx(0);
    lastSpokenKeyRef.current = '';
  }, [route.id]);

  // Compute live GPS match against route (including heading/direction bearing check)
  const gpsMatch = useMemo(() => {
    if (navSource !== 'gps' || !gpsTelemetry) return null;
    return matchGpsToRoute(gpsTelemetry.coords, route.path || [], steps, gpsTelemetry.heading);
  }, [navSource, gpsTelemetry, route.path, steps]);

  // Simulation timer when in Preview Sim mode
  useEffect(() => {
    if (navSource !== 'sim' || !isPlaying || steps.length <= 1) return;

    const interval = setInterval(() => {
      setSimStepIdx((prev) => {
        const next = prev + 1;
        if (next >= steps.length) {
          setIsPlaying(false);
          return prev;
        }
        return next;
      });
    }, 4500);

    return () => clearInterval(interval);
  }, [navSource, isPlaying, steps.length]);

  // Update vehicle marker & active step sync for both modes
  useEffect(() => {
    if (navSource === 'sim') {
      if (route.path && route.path.length > 0) {
        const pathIdx = Math.min(
          route.path.length - 1,
          Math.floor((simStepIdx / Math.max(1, steps.length - 1)) * (route.path.length - 1))
        );
        onUpdateCarPosition(route.path[pathIdx]);
      }
      onActiveStepChange?.(simStepIdx);
      const step = steps[simStepIdx];
      if (step) {
        speakPrompt(step.instruction, `sim-${route.id}-${simStepIdx}`);
      }
    } else if (navSource === 'gps') {
      if (gpsMatch && gpsTelemetry) {
        // Road-snap lightly when close to polyline so dot rides the street smoothly
        const displayPos =
          gpsMatch.distanceToRouteMeters <= 25 ? gpsMatch.snappedCoords : gpsTelemetry.coords;
        onUpdateCarPosition(displayPos);
        onActiveStepChange?.(gpsMatch.upcomingStepIdx);
      } else {
        onUpdateCarPosition(null);
      }
    }
  }, [navSource, simStepIdx, gpsMatch, gpsTelemetry, route.id, route.path, steps]);

  // Clear vehicle marker on exit
  useEffect(() => {
    return () => {
      onUpdateCarPosition(null);
      onActiveStepChange?.(null);
    };
  }, []);

  // Speak voice prompts cleanly when rerouting or approaching turns in Live GPS mode
  useEffect(() => {
    if (navSource !== 'gps') {
      wasReroutingRef.current = false;
      return;
    }
    if (isRerouting && !wasReroutingRef.current) {
      wasReroutingRef.current = true;
      speakPrompt(`Off route. Recalculating ${modeRerouteStrategy} route.`, `reroute-${Date.now()}`);
      return;
    }
    if (!isRerouting) {
      wasReroutingRef.current = false;
    }

    if (!gpsTelemetry || !gpsMatch) return;

    if (gpsMatch.isNearDestination) {
      speakPrompt('You have arrived at your destination.', `arrive-${route.id}`);
      return;
    }

    const upcomingStep = steps[gpsMatch.upcomingStepIdx];
    if (upcomingStep && gpsMatch.distanceToRouteMeters <= 120 && !gpsMatch.isWrongDirection) {
      if (gpsMatch.distanceToUpcomingStepMeters <= 95) {
        speakPrompt(
          upcomingStep.instruction,
          `gps-now-${route.id}-${gpsMatch.upcomingStepIdx}`
        );
      } else {
        speakPrompt(
          `In ${formatDistanceMeters(gpsMatch.distanceToUpcomingStepMeters)}, ${upcomingStep.instruction}`,
          `gps-lead-${route.id}-${gpsMatch.upcomingStepIdx}`
        );
      }
    }
  }, [navSource, gpsTelemetry, gpsMatch, isRerouting, route.id, steps, modeRerouteStrategy]);

  // Announce automatic Emergency Mode crash / traffic-surge detours immediately via voice
  useEffect(() => {
    if (mode !== 'emergency' || !emergencyDetourAlert) return;
    const savedText =
      emergencyDetourAlert.minutesSaved > 0
        ? `, saving ${emergencyDetourAlert.minutesSaved} minutes`
        : '';
    speakPrompt(
      `Emergency detour activated. ${emergencyDetourAlert.reason}. Switching to ${emergencyDetourAlert.newRouteName}${savedText}.`,
      `emergency-detour-${emergencyDetourAlert.triggeredAt}-${emergencyDetourAlert.newRouteName}`
    );
  }, [mode, emergencyDetourAlert, soundEnabled]);

  // Derived display telemetry
  const activeIdx =
    navSource === 'gps' && gpsMatch ? gpsMatch.upcomingStepIdx : simStepIdx;
  const activeStep = steps[activeIdx] || steps[0];
  const currentLegStep =
    navSource === 'gps' && gpsMatch ? steps[gpsMatch.currentLegIdx] : null;

  const isFarFromRoute =
    navSource === 'gps' && gpsMatch !== null && gpsMatch.distanceToRouteMeters > 50000;
  const isWrongWayMoving =
    navSource === 'gps' &&
    gpsMatch !== null &&
    gpsMatch.isWrongDirection &&
    (gpsTelemetry?.speedKmh ?? 0) >= 4;
  const isOffRouteLocal =
    navSource === 'gps' &&
    gpsMatch !== null &&
    gpsMatch.distanceToRouteMeters > 65 &&
    gpsMatch.distanceToRouteMeters <= 50000;
  const hasArrived =
    navSource === 'gps'
      ? Boolean(gpsMatch?.isNearDestination)
      : simStepIdx >= Math.max(0, steps.length - 1);

  const baselineSpeedKmh = Math.max(
    18,
    route.distanceKm / Math.max(0.05, route.durationMinutes / 60)
  );
  const displaySpeedKmh =
    navSource === 'gps'
      ? gpsTelemetry?.speedKmh ?? 0
      : isPlaying
      ? Math.round(baselineSpeedKmh)
      : 0;

  const remainingKm =
    navSource === 'gps' && gpsMatch
      ? parseFloat(gpsMatch.remainingDistanceKm.toFixed(1))
      : parseFloat(
          (
            route.distanceKm *
            (1 - simStepIdx / Math.max(1, steps.length - 1))
          ).toFixed(1)
        );

  const effectiveEtaSpeed =
    navSource === 'gps' && (gpsTelemetry?.speedKmh ?? 0) >= 8
      ? (gpsTelemetry!.speedKmh! * 0.55 + baselineSpeedKmh * 0.45)
      : baselineSpeedKmh;

  const etaMinutes = hasArrived
    ? 0
    : Math.max(1, Math.round((remainingKm / Math.max(12, effectiveEtaSpeed)) * 60));

  const arrivalTimeText = useMemo(() => {
    const dt = new Date(Date.now() + etaMinutes * 60000);
    return dt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }, [etaMinutes]);

  return (
    <div className="absolute top-4 left-4 right-4 sm:left-6 sm:w-[400px] bg-slate-900/95 backdrop-blur-xl border border-slate-700/80 rounded-2xl p-4 shadow-2xl text-white z-30 animate-in fade-in slide-in-from-top-4">
      {/* Top Bar: Mode Switcher + Voice + Close */}
      <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-800">
        <div className="flex items-center gap-2">
          <div
            className={`w-7 h-7 rounded-lg flex items-center justify-center ${
              navSource === 'gps'
                ? 'bg-emerald-500/20 border border-emerald-400/40 text-emerald-400'
                : 'bg-sky-500/20 border border-sky-400/40 text-sky-400'
            }`}
          >
            {navSource === 'gps' ? (
              <Radio className="w-4 h-4 animate-pulse" />
            ) : (
              <Navigation className="w-4 h-4" />
            )}
          </div>
          <div>
            <span
              className={`text-xs font-bold uppercase tracking-wider ${
                navSource === 'gps' ? 'text-emerald-400' : 'text-sky-400'
              }`}
            >
              {navSource === 'gps' ? 'Live GPS Navigation' : 'Route Preview Sim'}
            </span>
            <p className="text-[10px] text-slate-400">
              Step {Math.min(activeIdx + 1, Math.max(1, steps.length))} of {steps.length}
              {navSource === 'gps' && gpsTelemetry?.accuracyMeters
                ? ` • ±${Math.round(gpsTelemetry.accuracyMeters)}m GPS`
                : ''}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setSoundEnabled(!soundEnabled)}
            className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 cursor-pointer"
            title={soundEnabled ? 'Mute voice turn prompts' : 'Enable voice turn prompts'}
          >
            {soundEnabled ? (
              <Volume2 className="w-3.5 h-3.5 text-sky-400" />
            ) : (
              <VolumeX className="w-3.5 h-3.5 text-slate-500" />
            )}
          </button>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white cursor-pointer"
            title="Exit navigation"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Live GPS vs Preview Sim Source Switcher */}
      <div className="mt-2.5 grid grid-cols-2 gap-1 p-1 rounded-xl bg-slate-950 border border-slate-800 text-[11px] font-bold">
        <button
          type="button"
          onClick={() => {
            onChangeNavSource('gps');
            if (!isGpsActive) onRequestEnableGps();
          }}
          className={`py-1.5 px-2 rounded-lg flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
            navSource === 'gps'
              ? 'bg-emerald-600 text-white shadow'
              : 'text-slate-400 hover:text-white'
          }`}
        >
          <LocateFixed className="w-3.5 h-3.5" />
          <span>Live GPS Travel</span>
        </button>
        <button
          type="button"
          onClick={() => onChangeNavSource('sim')}
          className={`py-1.5 px-2 rounded-lg flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
            navSource === 'sim'
              ? 'bg-sky-600 text-white shadow'
              : 'text-slate-400 hover:text-white'
          }`}
        >
          <Play className="w-3.5 h-3.5" />
          <span>Preview Sim</span>
        </button>
      </div>

      {/* Live GPS Acquisition / Error / Far-from-Route States */}
      {navSource === 'gps' && gpsError && (
        <div className="mt-3 p-2.5 rounded-xl bg-rose-950/60 border border-rose-500/40 text-xs text-rose-200 space-y-2">
          <div className="flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
            <span>{gpsError}</span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onRequestEnableGps}
              className="px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-500 text-white font-semibold text-[11px] cursor-pointer"
            >
              Retry GPS
            </button>
            <button
              type="button"
              onClick={() => onChangeNavSource('sim')}
              className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 font-semibold text-[11px] cursor-pointer"
            >
              Switch to Preview Sim
            </button>
          </div>
        </div>
      )}

      {navSource === 'gps' && !gpsError && !gpsTelemetry && (
        <div className="mt-3 p-2.5 rounded-xl bg-sky-950/50 border border-sky-500/30 text-xs text-sky-200 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <RefreshCw className="w-4 h-4 text-sky-400 animate-spin shrink-0" />
            <span>Acquiring real-time GPS lock...</span>
          </div>
          {!isGpsActive && (
            <button
              type="button"
              onClick={onRequestEnableGps}
              className="px-2.5 py-1 rounded-lg bg-sky-500 text-slate-950 font-bold text-[11px] cursor-pointer"
            >
              Allow GPS
            </button>
          )}
        </div>
      )}

      {isFarFromRoute && gpsTelemetry && (
        <div className="mt-3 p-2.5 rounded-xl bg-amber-950/60 border border-amber-500/40 text-[11px] text-amber-200 space-y-2">
          <p className="font-semibold">
            You are {(gpsMatch!.distanceToRouteMeters / 1000).toFixed(1)} km away from this route.
          </p>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => onUseGpsAsOriginAndReroute(gpsTelemetry.coords)}
              className="flex-1 py-1.5 px-2.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold cursor-pointer"
            >
              Route From My GPS
            </button>
            <button
              type="button"
              onClick={() => onChangeNavSource('sim')}
              className="py-1.5 px-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 font-semibold cursor-pointer"
            >
              Preview Sim
            </button>
          </div>
        </div>
      )}

      {mode === 'emergency' && emergencyDetourAlert && (
        <div className="mt-3 p-2.5 rounded-xl bg-rose-950/80 border border-rose-400/60 text-xs text-rose-100 flex items-start justify-between gap-2 shadow-lg">
          <div className="flex items-start gap-2">
            <ShieldAlert className="w-4 h-4 text-rose-400 shrink-0 mt-0.5 animate-pulse" />
            <div>
              <p className="font-bold text-white">
                Auto-Detoured to Faster Route
                {emergencyDetourAlert.minutesSaved > 0
                  ? ` (-${emergencyDetourAlert.minutesSaved} min)`
                  : ''}
              </p>
              <p className="text-[11px] text-rose-200 mt-0.5">
                {emergencyDetourAlert.reason} • Now on {emergencyDetourAlert.newRouteName} ({emergencyDetourAlert.newEtaMinutes}m)
              </p>
            </div>
          </div>
          {onDismissDetourAlert && (
            <button
              type="button"
              onClick={onDismissDetourAlert}
              className="text-rose-300 hover:text-white p-0.5 cursor-pointer"
              title="Dismiss detour notice"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      )}

      {(isRerouting || isOffRouteLocal || isWrongWayMoving) && (
        <div className="mt-3 p-2.5 rounded-xl bg-sky-500/15 border border-sky-400/40 text-xs text-sky-200 flex items-center gap-2">
          <RefreshCw className={`w-4 h-4 text-sky-400 shrink-0 ${isRerouting ? 'animate-spin' : ''}`} />
          <span>
            {isRerouting
              ? `${rerouteReason || 'Off route'} — recalculating ${modeRerouteStrategy} route from live GPS...`
              : isWrongWayMoving
              ? `Wrong direction detected — preparing ${modeRerouteStrategy} reroute...`
              : `Off route (${formatDistanceMeters(gpsMatch!.distanceToRouteMeters)} away) — preparing ${modeRerouteStrategy} reroute...`}
          </span>
        </div>
      )}

      {/* Primary Maneuver Banner (Google Maps Style) */}
      {activeStep && (
        <div className="my-3 p-3.5 rounded-xl bg-emerald-950/40 border border-emerald-500/30 flex items-start gap-3">
          <div className="w-11 h-11 rounded-xl bg-emerald-600 flex items-center justify-center text-white shrink-0 shadow-md">
            {getManeuverIcon(activeStep.instruction)}
          </div>
          <div className="flex-1 min-w-0">
            <div className="flex items-center justify-between text-xs text-emerald-300 font-bold mb-0.5">
              <span>
                {navSource === 'gps' && gpsMatch
                  ? `In ${formatDistanceMeters(gpsMatch.distanceToUpcomingStepMeters)}`
                  : `In ${activeStep.distance}`}
              </span>
              <span className="text-[10px] text-slate-400 font-medium">
                ~{activeStep.duration}
              </span>
            </div>
            <p className="text-sm font-bold text-white leading-snug">
              {activeStep.instruction}
            </p>
            {navSource === 'gps' &&
              currentLegStep &&
              currentLegStep.instruction !== activeStep.instruction && (
                <p className="text-[10px] text-slate-400 mt-1 truncate">
                  Current: {currentLegStep.instruction}
                </p>
              )}

            {activeStep.warning && (
              <div className="mt-2 flex items-center gap-1.5 text-[11px] text-amber-300 bg-amber-500/10 px-2 py-1 rounded border border-amber-500/30">
                <ShieldAlert className="w-3.5 h-3.5 shrink-0 text-amber-400" />
                <span>{activeStep.warning}</span>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Live Telemetry Bar: Speed, Remaining km, ETA + Clock Arrival */}
      <div className="grid grid-cols-3 gap-2 py-2 border-t border-slate-800 text-center">
        <div className="bg-slate-800/40 p-2 rounded-lg">
          <span className="text-[10px] text-slate-400 uppercase tracking-wider block">
            {navSource === 'gps' ? 'Live Speed' : 'Sim Speed'}
          </span>
          <span className="text-base font-extrabold text-white">{displaySpeedKmh}</span>
          <span className="text-[9px] text-slate-400 ml-1">km/h</span>
        </div>
        <div className="bg-slate-800/40 p-2 rounded-lg">
          <span className="text-[10px] text-slate-400 uppercase tracking-wider block">
            Remaining
          </span>
          <span className="text-base font-extrabold text-white">{remainingKm}</span>
          <span className="text-[9px] text-slate-400 ml-1">km</span>
        </div>
        <div className="bg-slate-800/40 p-2 rounded-lg">
          <span className="text-[10px] text-slate-400 uppercase tracking-wider block">
            ETA ({arrivalTimeText})
          </span>
          <span className="text-base font-extrabold text-emerald-400">
            {etaMinutes < 60
              ? `${etaMinutes}`
              : `${Math.floor(etaMinutes / 60)}h ${etaMinutes % 60}m`}
          </span>
          {etaMinutes < 60 && <span className="text-[9px] text-slate-400 ml-1">mins</span>}
        </div>
      </div>

      {/* Mode-Specific Footer Controls */}
      {navSource === 'gps' ? (
        <div className="mt-3 flex items-center justify-between gap-2 pt-2 border-t border-slate-800">
          <button
            type="button"
            onClick={onToggleFollowGps}
            className={`flex-1 py-2 px-3 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
              followGps
                ? 'bg-sky-500/20 text-sky-300 border border-sky-500/40'
                : 'bg-sky-500 text-slate-950 hover:bg-sky-400 font-bold'
            }`}
          >
            <Navigation className={`w-3.5 h-3.5 ${followGps ? '' : 'fill-current'}`} />
            <span>{followGps ? 'Camera Following GPS' : 'Re-center on Me'}</span>
          </button>

          {gpsTelemetry && (
            <button
              type="button"
              onClick={() => onRerouteFromGps(gpsTelemetry.coords)}
              disabled={isRerouting}
              className="py-2 px-3 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold flex items-center gap-1.5 disabled:opacity-40 cursor-pointer"
              title="Recalculate route starting from your live GPS location"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isRerouting ? 'animate-spin' : ''}`} />
              <span>Reroute</span>
            </button>
          )}
        </div>
      ) : (
        <div className="mt-3 flex items-center justify-between gap-2 pt-2 border-t border-slate-800">
          <button
            type="button"
            onClick={() => setIsPlaying(!isPlaying)}
            className={`flex-1 py-2 px-3 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
              isPlaying
                ? 'bg-amber-500/20 text-amber-300 hover:bg-amber-500/30 border border-amber-500/40'
                : 'bg-emerald-600 text-white hover:bg-emerald-500'
            }`}
          >
            {isPlaying ? (
              <>
                <Pause className="w-3.5 h-3.5" /> Pause Preview
              </>
            ) : (
              <>
                <Play className="w-3.5 h-3.5" /> Resume Preview
              </>
            )}
          </button>

          <button
            type="button"
            onClick={() => {
              if (simStepIdx < steps.length - 1) {
                setSimStepIdx(simStepIdx + 1);
              }
            }}
            disabled={simStepIdx >= steps.length - 1}
            className="py-2 px-3 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold disabled:opacity-40 cursor-pointer"
          >
            Next Turn &rarr;
          </button>
        </div>
      )}

      {hasArrived && (
        <div className="mt-3 p-2 rounded-lg bg-emerald-500/20 border border-emerald-500/40 text-emerald-300 text-xs flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-400" />
          <span>You have arrived at your destination!</span>
        </div>
      )}
    </div>
  );
};
