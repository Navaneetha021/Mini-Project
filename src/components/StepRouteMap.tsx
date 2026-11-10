/// <reference types="google.maps" />
import React, { useEffect, useRef, useState } from 'react';
import { Map as GoogleMap, AdvancedMarker, InfoWindow, useMap } from '@vis.gl/react-google-maps';
import { RouteOption, RouteStep, Coordinates, TravelModeId } from '../types.ts';
import { Navigation, MapPin, Eye, Check, ZoomIn, ZoomOut, RotateCcw } from 'lucide-react';

interface StepRouteMapProps {
  route: RouteOption;
  mode: TravelModeId;
  activeStepIdx?: number | null;
  onSelectStep?: (idx: number) => void;
  carPosition?: Coordinates | null;
}

// Polyline renderer on the step Google Map
const StepMapPolyline: React.FC<{ path: Coordinates[]; color: string }> = ({ path, color }) => {
  const map = useMap('step-route-map') || useMap();
  const polylineRef = useRef<google.maps.Polyline | null>(null);

  useEffect(() => {
    if (!map || !path || path.length < 2) return;

    if (polylineRef.current) {
      polylineRef.current.setMap(null);
    }

    const polyline = new google.maps.Polyline({
      path: path.map((p) => ({ lat: p.lat, lng: p.lng })),
      geodesic: true,
      strokeColor: color,
      strokeOpacity: 0.95,
      strokeWeight: 5,
    });

    polyline.setMap(map);
    polylineRef.current = polyline;

    // Fit bounds around path with padding
    const bounds = new google.maps.LatLngBounds();
    path.forEach((p) => bounds.extend(new google.maps.LatLng(p.lat, p.lng)));
    map.fitBounds(bounds, { top: 35, bottom: 35, left: 35, right: 35 });

    return () => {
      if (polylineRef.current) {
        polylineRef.current.setMap(null);
      }
    };
  }, [map, path, color]);

  return null;
};

// Camera controller that focuses on active step turn
const StepMapCameraController: React.FC<{
  activeStep: RouteStep | null;
  routePath: Coordinates[];
}> = ({ activeStep, routePath }) => {
  const map = useMap('step-route-map') || useMap();

  useEffect(() => {
    if (!map) return;

    if (activeStep && activeStep.coords) {
      map.panTo(new google.maps.LatLng(activeStep.coords.lat, activeStep.coords.lng));
      map.setZoom(16);
    } else if (routePath.length > 1) {
      const bounds = new google.maps.LatLngBounds();
      routePath.forEach((p) => bounds.extend(new google.maps.LatLng(p.lat, p.lng)));
      map.fitBounds(bounds, { top: 35, bottom: 35, left: 35, right: 35 });
    }
  }, [map, activeStep, routePath]);

  return null;
};

export const StepRouteMap: React.FC<StepRouteMapProps> = ({
  route,
  mode,
  activeStepIdx = null,
  onSelectStep,
  carPosition,
}) => {
  const [selectedStep, setSelectedStep] = useState<RouteStep | null>(null);
  const steps = route.steps || [];
  const path = route.path || [];

  const defaultCenter =
    path.length > 0 ? path[0] : { lat: 40.758, lng: -73.9855 };

  const themeColor =
    mode === 'tourist'
      ? '#f59e0b'
      : mode === 'student'
      ? '#6366f1'
      : mode === 'emergency'
      ? '#ef4444'
      : '#10b981';

  // Sync external step index selection
  useEffect(() => {
    if (activeStepIdx !== null && activeStepIdx !== undefined && steps[activeStepIdx]) {
      setSelectedStep(steps[activeStepIdx]);
    } else {
      setSelectedStep(null);
    }
  }, [activeStepIdx, steps]);

  const originCoord = path[0];
  const destCoord = path[path.length - 1];

  return (
    <div className="mt-4 rounded-xl overflow-hidden border border-slate-700/80 bg-slate-900 shadow-xl relative">
      {/* Header bar above embedded Google Map */}
      <div className="px-3.5 py-2.5 bg-slate-850/90 border-b border-slate-700 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <div className="w-5 h-5 rounded-md bg-sky-500/20 text-sky-400 flex items-center justify-center">
            <Eye className="w-3 h-3" />
          </div>
          <div>
            <span className="text-[11px] font-bold text-white uppercase tracking-wider block leading-none">
              Attached Google Route Map
            </span>
            <span className="text-[9px] text-slate-400">
              Live Google Maps view of all turn maneuvers & intersections
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <span className="text-[10px] text-emerald-400 font-medium px-2 py-0.5 rounded bg-emerald-500/10 border border-emerald-500/20">
            Google Maps Active
          </span>
        </div>
      </div>

      {/* Real Google Map Container */}
      <div className="relative w-full h-72 sm:h-80 bg-slate-950 overflow-hidden">
        <GoogleMap
          id="step-route-map"
          style={{ width: '100%', height: '100%' }}
          defaultCenter={defaultCenter}
          defaultZoom={14}
          gestureHandling="greedy"
          disableDefaultUI={false}
          mapId="DEMO_MAP_ID"
          internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
        >
          {/* Real Google Map Polyline */}
          {path.length > 1 && <StepMapPolyline path={path} color={themeColor} />}

          {/* Camera sync controller */}
          <StepMapCameraController activeStep={selectedStep} routePath={path} />

          {/* Starting Location Marker (A) */}
          {originCoord && (
            <AdvancedMarker position={originCoord} title="Start Point A">
              <div className="flex flex-col items-center">
                <div className="w-7 h-7 rounded-full bg-emerald-600 border-2 border-white flex items-center justify-center text-white font-bold text-xs shadow-md">
                  A
                </div>
                <div className="w-2 h-2 bg-emerald-600 rotate-45 -mt-1"></div>
              </div>
            </AdvancedMarker>
          )}

          {/* Destination Marker (B) */}
          {destCoord && (
            <AdvancedMarker position={destCoord} title="Destination Point B">
              <div className="flex flex-col items-center">
                <div className="w-7 h-7 rounded-full bg-rose-600 border-2 border-white flex items-center justify-center text-white font-bold text-xs shadow-md">
                  B
                </div>
                <div className="w-2 h-2 bg-rose-600 rotate-45 -mt-1"></div>
              </div>
            </AdvancedMarker>
          )}

          {/* Numbered Turn Step Markers (1, 2, 3...) */}
          {steps.map((st, idx) => {
            const isSelected = activeStepIdx === idx;
            return (
              <AdvancedMarker
                key={idx}
                position={st.coords}
                title={`Step ${idx + 1}: ${st.instruction}`}
                onClick={() => {
                  setSelectedStep(st);
                  if (onSelectStep) onSelectStep(idx);
                }}
              >
                <div className="cursor-pointer flex flex-col items-center group">
                  <div
                    className={`w-6 h-6 rounded-full flex items-center justify-center font-bold text-[10px] text-white border border-white shadow-md transition-transform group-hover:scale-125 ${
                      isSelected
                        ? 'bg-sky-500 scale-125 ring-2 ring-white'
                        : 'bg-slate-800'
                    }`}
                  >
                    {idx + 1}
                  </div>
                </div>
              </AdvancedMarker>
            );
          })}

          {/* Simulated Driving Vehicle */}
          {carPosition && (
            <AdvancedMarker position={carPosition} title="Vehicle Position">
              <div className="w-7 h-7 rounded-full bg-sky-500 border-2 border-white shadow-lg flex items-center justify-center text-slate-950 animate-pulse">
                <Navigation className="w-4 h-4 fill-current" />
              </div>
            </AdvancedMarker>
          )}

          {/* Turn Detail InfoWindow */}
          {selectedStep && (
            <InfoWindow
              position={selectedStep.coords}
              onCloseClick={() => setSelectedStep(null)}
            >
              <div className="p-1 max-w-[220px] text-slate-900">
                <span className="text-[10px] font-bold text-sky-600 block uppercase">
                  Turn Maneuver
                </span>
                <p className="font-bold text-xs text-slate-900 leading-snug mt-0.5">
                  {selectedStep.instruction}
                </p>
                <div className="flex items-center gap-2 text-[10px] text-slate-500 mt-1">
                  <span>Distance: {selectedStep.distance}</span>
                  <span>•</span>
                  <span>~{selectedStep.duration}</span>
                </div>
              </div>
            </InfoWindow>
          )}
        </GoogleMap>

        {/* Selected Step Banner Overlay */}
        {selectedStep ? (
          <div className="absolute top-2.5 left-2.5 right-2.5 bg-slate-900/95 backdrop-blur-md border border-slate-700/90 rounded-lg p-2 text-xs text-white shadow-xl flex items-center justify-between gap-2 z-10">
            <div className="flex items-center gap-2 overflow-hidden">
              <div className="w-5 h-5 rounded-full bg-sky-500 text-slate-950 font-black text-[10px] flex items-center justify-center shrink-0">
                {(activeStepIdx !== null && activeStepIdx !== undefined ? activeStepIdx : 0) + 1}
              </div>
              <p className="font-bold text-white text-[11px] truncate">
                {selectedStep.instruction}
              </p>
            </div>
            <span className="text-[10px] px-2 py-0.5 rounded bg-sky-500/20 text-sky-300 font-semibold shrink-0">
              Focusing Turn
            </span>
          </div>
        ) : (
          <div className="absolute bottom-2 right-2 bg-slate-900/85 backdrop-blur px-2.5 py-1 rounded text-[10px] text-slate-300 border border-slate-800 z-10">
            Click any step above to focus turn on Google Maps
          </div>
        )}
      </div>
    </div>
  );
};
