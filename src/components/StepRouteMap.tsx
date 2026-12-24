/// <reference types="google.maps" />
import React, { useEffect, useRef, useState } from 'react';
import { Map as GoogleMap, AdvancedMarker, InfoWindow, useMap, useAdvancedMarkerRef } from '@vis.gl/react-google-maps';
import { RouteOption, RouteStep, Coordinates, TravelModeId, TouristAttraction } from '../types.ts';
import { getDistanceKm, buildTrafficSegmentsFromRoute, getAttractionDistanceFromStartKm } from '../services/routingService.ts';
import { Navigation, MapPin, Eye, Check, ZoomIn, ZoomOut, RotateCcw } from 'lucide-react';

interface StepRouteMapProps {
  route: RouteOption;
  mode: TravelModeId;
  activeStepIdx?: number | null;
  onSelectStep?: (idx: number) => void;
  carPosition?: Coordinates | null;
  gpsHeading?: number | null;
  isGpsLive?: boolean;
}

// Live Google Maps road-level TrafficLayer on the embedded step map
const StepMapTrafficLayer: React.FC = () => {
  const map = useMap('step-route-map') || useMap();
  const layerRef = useRef<google.maps.TrafficLayer | null>(null);

  useEffect(() => {
    if (!map) return;
    let cancelled = false;

    const attach = async () => {
      try {
        let TrafficLayerCtor = (window as any).google?.maps?.TrafficLayer as
          | (new () => google.maps.TrafficLayer)
          | undefined;
        if (!TrafficLayerCtor && typeof (window as any).google?.maps?.importLibrary === 'function') {
          const mapsLib = (await (window as any).google.maps.importLibrary('maps')) as google.maps.MapsLibrary;
          TrafficLayerCtor = mapsLib.TrafficLayer;
        }
        if (cancelled || !TrafficLayerCtor) return;
        if (!layerRef.current) {
          layerRef.current = new TrafficLayerCtor();
        }
        layerRef.current.setMap(map);
      } catch (err) {
        console.warn('Unable to attach step map TrafficLayer:', err);
      }
    };

    attach();

    return () => {
      cancelled = true;
      if (layerRef.current) {
        layerRef.current.setMap(null);
      }
    };
  }, [map]);

  useEffect(() => {
    return () => {
      if (layerRef.current) {
        layerRef.current.setMap(null);
        layerRef.current = null;
      }
    };
  }, []);

  return null;
};

// Traffic-colored Polyline renderer on the step Google Map (Red = Heavy, Yellow = Lesser, Green = No Traffic)
const StepMapTrafficPolylines: React.FC<{ route: RouteOption }> = ({ route }) => {
  const map = useMap('step-route-map') || useMap();
  const polylinesRef = useRef<google.maps.Polyline[]>([]);

  useEffect(() => {
    const path = route.path || [];
    if (!map || path.length < 2) return;

    polylinesRef.current.forEach((p) => p.setMap(null));
    polylinesRef.current = [];

    const segments = buildTrafficSegmentsFromRoute(
      path,
      route.clearTrafficPercent,
      route.trafficLevel,
      route.trafficSegments
    );

    // Dark casing line so green/yellow/red traffic colors pop sharply
    const casing = new google.maps.Polyline({
      path: path.map((p) => ({ lat: p.lat, lng: p.lng })),
      geodesic: true,
      strokeColor: '#0f172a',
      strokeOpacity: 0.85,
      strokeWeight: 8,
      zIndex: 1,
    });
    casing.setMap(map);
    polylinesRef.current.push(casing);

    segments.forEach((seg, idx) => {
      if (seg.path.length < 2) return;
      const isJam = seg.speed === 'TRAFFIC_JAM';
      const isSlow = seg.speed === 'SLOW';
      const strokeColor = isJam ? '#ef4444' : isSlow ? '#facc15' : '#22c55e';
      const segLine = new google.maps.Polyline({
        path: seg.path.map((p) => ({ lat: p.lat, lng: p.lng })),
        geodesic: true,
        strokeColor,
        strokeOpacity: 0.97,
        strokeWeight: isJam ? 6 : isSlow ? 5.5 : 5,
        zIndex: (isJam ? 200 : isSlow ? 100 : 10) + idx,
      });
      segLine.setMap(map);
      polylinesRef.current.push(segLine);
    });

    const bounds = new google.maps.LatLngBounds();
    path.forEach((p) => bounds.extend(new google.maps.LatLng(p.lat, p.lng)));
    map.fitBounds(bounds, { top: 35, bottom: 35, left: 35, right: 35 });

    return () => {
      polylinesRef.current.forEach((p) => p.setMap(null));
      polylinesRef.current = [];
    };
  }, [map, route]);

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

const SmoothStepGpsMarker: React.FC<{
  position: Coordinates;
  heading: number | null;
  isGpsLive: boolean;
}> = ({ position, heading, isGpsLive }) => {
  const [markerRef, marker] = useAdvancedMarkerRef();
  const initialPosRef = useRef<Coordinates>(position);
  const renderedPosRef = useRef<Coordinates>(position);
  const rafRef = useRef<number | null>(null);

  useEffect(() => {
    if (!marker) return;
    const start = { ...renderedPosRef.current };
    const target = { lat: position.lat, lng: position.lng };
    const distKm = getDistanceKm(start, target);

    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }

    if (distKm >= 2 || distKm < 0.0001) {
      renderedPosRef.current = target;
      marker.position = target;
      return;
    }

    const durationMs = 420;
    const startTime = performance.now();

    const step = (now: number) => {
      const t = Math.min(1, (now - startTime) / durationMs);
      const eased = 1 - Math.pow(1 - t, 3);
      const nextPos: Coordinates = {
        lat: start.lat + (target.lat - start.lat) * eased,
        lng: start.lng + (target.lng - start.lng) * eased,
      };
      renderedPosRef.current = nextPos;
      marker.position = nextPos;
      if (t < 1) {
        rafRef.current = requestAnimationFrame(step);
      } else {
        renderedPosRef.current = target;
        rafRef.current = null;
      }
    };

    rafRef.current = requestAnimationFrame(step);
    return () => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, [marker, position.lat, position.lng]);

  return (
    <AdvancedMarker
      ref={markerRef}
      position={initialPosRef.current}
      title={isGpsLive ? 'Live GPS Position' : 'Vehicle Position'}
      zIndex={999}
    >
      <div className="relative flex items-center justify-center w-10 h-10 pointer-events-none">
        <div className="absolute w-9 h-9 rounded-full bg-sky-400/25 animate-ping" />
        {heading !== null && heading !== undefined ? (
          <div
            className="w-7 h-7 rounded-full bg-sky-500 border-2 border-white shadow-lg flex items-center justify-center text-white transition-transform duration-300"
            style={{ transform: `rotate(${Math.round(heading)}deg)` }}
          >
            <svg viewBox="0 0 24 24" className="w-3.5 h-3.5 fill-current">
              <path d="M12 2L4.5 20.29l.71.71L12 18l6.79 3 .71-.71z" />
            </svg>
          </div>
        ) : (
          <div className="w-6 h-6 rounded-full bg-sky-500 border-2 border-white shadow-lg flex items-center justify-center">
            <div className="w-2 h-2 rounded-full bg-white" />
          </div>
        )}
      </div>
    </AdvancedMarker>
  );
};

export const StepRouteMap: React.FC<StepRouteMapProps> = ({
  route,
  mode,
  activeStepIdx = null,
  onSelectStep,
  carPosition,
  gpsHeading = null,
  isGpsLive = false,
}) => {
  const [selectedStep, setSelectedStep] = useState<RouteStep | null>(null);
  const [selectedPoi, setSelectedPoi] = useState<TouristAttraction | null>(null);
  const steps = route.steps || [];
  const path = route.path || [];

  const defaultCenter =
    path.length > 0 ? path[0] : { lat: 40.758, lng: -73.9855 };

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
              {route.trafficDataSource === 'live_google_segments'
                ? `Live Google speed segments${route.trafficUpdatedAt ? ` • ${route.trafficUpdatedAt}` : ''}`
                : route.trafficDataSource === 'live_google_duration'
                ? `Live Google traffic ETA${route.trafficUpdatedAt ? ` • ${route.trafficUpdatedAt}` : ''}`
                : 'Estimated corridor flow • Turn maneuvers & intersections'}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <div className="hidden sm:flex items-center gap-2 text-[9px] font-semibold text-slate-300 bg-slate-900/90 px-2 py-0.5 rounded border border-slate-700">
            <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-green-500 inline-block" /> Least</span>
            <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-yellow-400 inline-block" /> Less Heavy</span>
            <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-red-500 inline-block" /> Heavy</span>
          </div>
          <span className="text-[10px] text-emerald-400 font-medium px-2 py-0.5 rounded bg-emerald-500/10 border border-emerald-500/20 flex items-center gap-1.5">
            {isGpsLive && <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />}
            {isGpsLive ? 'Live GPS Active' : route.trafficDataSource === 'estimated' ? 'Estimated Flow' : 'Live Traffic'}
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
          {/* Live Google Maps road-level red/yellow/green traffic layer */}
          <StepMapTrafficLayer />

          {/* Traffic-colored Google Map Route Polylines */}
          {path.length > 1 && <StepMapTrafficPolylines route={route} />}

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

          {/* Selected Tourist Mode Spots on Step Map */}
          {mode === 'tourist' &&
            route.touristAttractions?.map((poi, idx) => {
              const distKm = getAttractionDistanceFromStartKm(poi, route.path?.[0]);
              return (
              <AdvancedMarker
                key={poi.id}
                position={poi.coords}
                title={`${poi.stopOrder ?? idx + 1}. ${poi.name}${distKm !== null ? ` • ${distKm.toFixed(1)} km from starting point` : ''}`}
                zIndex={60}
                onClick={() => {
                  setSelectedStep(null);
                  setSelectedPoi(poi);
                }}
              >
                <div className="cursor-pointer flex flex-col items-center group">
                  <div className="relative w-8 h-8 rounded-xl bg-amber-600 border-2 border-white shadow-lg flex items-center justify-center text-xs group-hover:scale-110 transition-transform">
                    <span>
                      {poi.category === 'planetarium'
                        ? '🪐'
                        : poi.category === 'museum'
                        ? '🏛️'
                        : poi.category === 'temple'
                        ? '🛕'
                        : poi.category === 'park'
                        ? '🌳'
                        : poi.category === 'historic'
                        ? '🏰'
                        : poi.category === 'viewpoint'
                        ? '🔭'
                        : '🗽'}
                    </span>
                    <span className="absolute -top-1.5 -right-1.5 w-4 h-4 rounded-full bg-amber-300 text-slate-950 font-black text-[9px] flex items-center justify-center border border-white shadow">
                      {poi.stopOrder ?? idx + 1}
                    </span>
                  </div>
                </div>
              </AdvancedMarker>
              );
            })}

          {/* Live GPS / Simulated Driving Vehicle */}
          {carPosition && (
            <SmoothStepGpsMarker
              position={carPosition}
              heading={gpsHeading}
              isGpsLive={isGpsLive}
            />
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

          {/* Selected Tourist Spot InfoWindow */}
          {selectedPoi && (() => {
            const distKm = getAttractionDistanceFromStartKm(selectedPoi, route.path?.[0]);
            return (
              <InfoWindow
                position={selectedPoi.coords}
                onCloseClick={() => setSelectedPoi(null)}
              >
                <div className="p-1 max-w-[230px] text-slate-900">
                  <span className="text-[10px] font-bold text-amber-600 block uppercase">
                    Selected Stop #{selectedPoi.stopOrder ?? 1} • {selectedPoi.category}
                  </span>
                  <p className="font-bold text-xs text-slate-900 leading-snug mt-0.5">
                    {selectedPoi.name}
                  </p>
                  {distKm !== null && (
                    <span className="inline-block text-xs font-extrabold text-sky-800 bg-sky-100 border border-sky-300 px-2 py-1 rounded-md mt-1.5">
                      📍 {distKm.toFixed(1)} km from starting point
                    </span>
                  )}
                  <p className="text-[10px] text-slate-600 mt-1 line-clamp-2">
                    {selectedPoi.description}
                  </p>
                </div>
              </InfoWindow>
            );
          })()}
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
