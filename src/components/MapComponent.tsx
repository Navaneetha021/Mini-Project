/// <reference types="google.maps" />
import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
  Map as GoogleMap,
  AdvancedMarker,
  InfoWindow,
  useMap,
  useAdvancedMarkerRef,
} from '@vis.gl/react-google-maps';
import { Coordinates, RouteOption, RoadIncident, TravelModeId, TouristAttraction, LitCorridorNode, EmergencyAmenity, TrafficSegment } from '../types.ts';
import { matchGpsToRoute } from '../services/gpsNavigationService.ts';
import { getDistanceKm, computePathLengthKm, buildTrafficSegmentsFromRoute, getAttractionDistanceFromStartKm } from '../services/routingService.ts';
import { AlertTriangle, Camera, Navigation, MapPin, Flame, LocateFixed, LocateOff, Compass, Lightbulb, Layers } from 'lucide-react';

interface MapComponentProps {
  apiKey?: string;
  center: Coordinates;
  zoom: number;
  origin?: Coordinates | null;
  destination?: Coordinates | null;
  selectedRoute?: RouteOption | null;
  incidents: RoadIncident[];
  mode: TravelModeId;
  onSelectIncident?: (incident: RoadIncident) => void;
  selectedIncident?: RoadIncident | null;
  selectedAttraction?: TouristAttraction | null;
  onSelectAttraction?: (poi: TouristAttraction | null) => void;
  onRouteViaAttraction?: (poi: TouristAttraction) => void;
  onRemoveAttraction?: (poi: TouristAttraction) => void;
  carPosition?: Coordinates | null;
  gpsPosition?: Coordinates | null;
  gpsHeading?: number | null;
  gpsAccuracyMeters?: number | null;
  gpsModeLabel?: string | null;
  gpsError?: string | null;
  isGpsTracking?: boolean;
  followGps?: boolean;
  isNavigating?: boolean;
  isPinningLocation?: boolean;
  onTogglePinLocation?: () => void;
  onMapClickPin?: (coords: Coordinates) => void;
  onRetryGps?: () => void;
  onUseNetworkApproxLocation?: () => void;
  onStartNavigation?: () => void;
  onToggleGpsTracking?: () => void;
  onToggleFollowGps?: () => void;
  onDisableFollowGps?: () => void;
}

// Polyline renderer using native google.maps.Polyline within the GoogleMap context
const GoogleMapPolyline: React.FC<{
  path: Coordinates[];
  color: string;
  weight?: number;
  opacity?: number;
  zIndex?: number;
  dashed?: boolean;
}> = ({
  path,
  color,
  weight = 6,
  opacity = 0.9,
  zIndex = 1,
  dashed = false,
}) => {
  const map = useMap('main-map') || useMap();
  const polylineRef = useRef<google.maps.Polyline | null>(null);

  useEffect(() => {
    if (!map || !path || path.length < 2) return;

    if (polylineRef.current) {
      polylineRef.current.setMap(null);
    }

    const line = new google.maps.Polyline({
      path: path.map((p) => ({ lat: p.lat, lng: p.lng })),
      geodesic: true,
      strokeColor: color,
      strokeOpacity: opacity,
      strokeWeight: weight,
      zIndex,
      icons: dashed
        ? [
            {
              icon: { path: 'M 0,-1 0,1', strokeOpacity: 1, scale: 3 },
              offset: '0',
              repeat: '16px',
            },
          ]
        : undefined,
    });

    line.setMap(map);
    polylineRef.current = line;

    return () => {
      if (polylineRef.current) {
        polylineRef.current.setMap(null);
      }
    };
  }, [map, path, color, weight, opacity, zIndex, dashed]);

  return null;
};

// Live Google Maps road-level TrafficLayer (exact red/yellow/green congestion on every road)
const GoogleMapTrafficLayer: React.FC<{ enabled: boolean }> = ({ enabled }) => {
  const map = useMap('main-map') || useMap();
  const layerRef = useRef<google.maps.TrafficLayer | null>(null);

  useEffect(() => {
    if (!map || !enabled) {
      if (layerRef.current) {
        layerRef.current.setMap(null);
      }
      return;
    }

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
        console.warn('Unable to attach Google Maps TrafficLayer:', err);
      }
    };

    attach();

    return () => {
      cancelled = true;
      if (layerRef.current) {
        layerRef.current.setMap(null);
      }
    };
  }, [map, enabled]);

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

// Meter-scale Google Maps blue GPS accuracy radius circle
const GoogleMapAccuracyCircle: React.FC<{
  center: Coordinates;
  accuracyMeters?: number | null;
}> = ({ center, accuracyMeters }) => {
  const map = useMap('main-map') || useMap();
  const circleRef = useRef<google.maps.Circle | null>(null);

  useEffect(() => {
    if (!map) return;
    const radius = Math.min(350, Math.max(10, accuracyMeters ?? 25));

    if (!circleRef.current) {
      circleRef.current = new google.maps.Circle({
        map,
        center: { lat: center.lat, lng: center.lng },
        radius,
        fillColor: '#38bdf8',
        fillOpacity: 0.14,
        strokeColor: '#0ea5e9',
        strokeOpacity: 0.45,
        strokeWeight: 1,
        clickable: false,
        zIndex: 10,
      });
    } else {
      circleRef.current.setCenter({ lat: center.lat, lng: center.lng });
      circleRef.current.setRadius(radius);
    }
  }, [map, center.lat, center.lng, accuracyMeters]);

  useEffect(() => {
    return () => {
      if (circleRef.current) {
        circleRef.current.setMap(null);
        circleRef.current = null;
      }
    };
  }, []);

  return null;
};

// Smooth Camera Controller for the main Google Map (supports Route Overview + Follow GPS + 3D Heading-Up)
const MainMapCameraController: React.FC<{
  center: Coordinates;
  zoom: number;
  origin?: Coordinates | null;
  destination?: Coordinates | null;
  path?: Coordinates[];
  activePosition?: Coordinates | null;
  gpsHeading?: number | null;
  headingUp?: boolean;
  followGps?: boolean;
  fitOverviewTrigger?: number;
  onDisableFollowGps?: () => void;
}> = ({
  center,
  zoom,
  origin,
  destination,
  path,
  activePosition,
  gpsHeading = null,
  headingUp = false,
  followGps = false,
  fitOverviewTrigger = 0,
  onDisableFollowGps,
}) => {
  const map = useMap('main-map') || useMap();
  const lastBoundsKeyRef = useRef<string>('');
  const lastOverviewTriggerRef = useRef<number>(fitOverviewTrigger);
  const prevHeadingUpRef = useRef<boolean>(headingUp);

  // Pause auto-follow when user drags the map manually, just like Google Maps
  useEffect(() => {
    if (!map) return;
    const listener = map.addListener('dragstart', () => {
      if (followGps && onDisableFollowGps) {
        onDisableFollowGps();
      }
    });
    return () => {
      listener.remove();
    };
  }, [map, followGps, onDisableFollowGps]);

  // Fit bounds when route changes (if not actively following GPS) or when overview is requested
  useEffect(() => {
    if (!map) return;
    const overviewRequested = fitOverviewTrigger !== lastOverviewTriggerRef.current;
    lastOverviewTriggerRef.current = fitOverviewTrigger;

    if (overviewRequested) {
      try {
        map.moveCamera({ heading: 0, tilt: 0 });
      } catch {
        // Ignore if vector camera not available
      }
    }

    if (followGps && activePosition && !overviewRequested) {
      return;
    }

    const firstPt = path && path.length > 0 ? path[0] : origin;
    const lastPt = path && path.length > 0 ? path[path.length - 1] : destination;
    const boundsKey = `${path?.length || 0}:${firstPt?.lat.toFixed(4)},${firstPt?.lng.toFixed(4)}->${lastPt?.lat.toFixed(4)},${lastPt?.lng.toFixed(4)}`;

    if (!overviewRequested && boundsKey === lastBoundsKeyRef.current) {
      return;
    }
    lastBoundsKeyRef.current = boundsKey;

    if (path && path.length > 1) {
      const bounds = new google.maps.LatLngBounds();
      path.forEach((p) => bounds.extend(new google.maps.LatLng(p.lat, p.lng)));
      map.fitBounds(bounds, { top: 70, bottom: 80, left: 70, right: 70 });
    } else if (origin && destination) {
      const bounds = new google.maps.LatLngBounds();
      bounds.extend(new google.maps.LatLng(origin.lat, origin.lng));
      bounds.extend(new google.maps.LatLng(destination.lat, destination.lng));
      map.fitBounds(bounds, { top: 80, bottom: 80, left: 80, right: 80 });
    } else if (center) {
      map.panTo(new google.maps.LatLng(center.lat, center.lng));
      map.setZoom(zoom);
    }
  }, [map, center, zoom, origin, destination, path, followGps, activePosition, fitOverviewTrigger]);

  // Follow live GPS or simulated navigation position smoothly (with optional 3D heading-up view)
  useEffect(() => {
    if (!map || !followGps || !activePosition) {
      prevHeadingUpRef.current = headingUp;
      return;
    }

    const currentZoom = map.getZoom();
    const targetZoom = typeof currentZoom === 'number' && currentZoom >= 16 ? currentZoom : 17;

    if (headingUp) {
      prevHeadingUpRef.current = true;
      try {
        map.moveCamera({
          center: { lat: activePosition.lat, lng: activePosition.lng },
          zoom: targetZoom,
          heading: gpsHeading ?? 0,
          tilt: 45,
        });
        return;
      } catch {
        // Fall back to standard 2D panTo if vector tilt/heading isn't active
      }
    }

    // Only reset 3D camera tilt/heading when transitioning from 3D Heading-Up back to 2D North-Up
    if (prevHeadingUpRef.current && !headingUp) {
      try {
        map.moveCamera({ heading: 0, tilt: 0 });
      } catch {
        // Ignore
      }
    }
    prevHeadingUpRef.current = false;

    map.panTo(new google.maps.LatLng(activePosition.lat, activePosition.lng));
    if (typeof currentZoom === 'number' && currentZoom < 16) {
      map.setZoom(17);
    }
  }, [map, followGps, activePosition, gpsHeading, headingUp]);

  return null;
};

// Smooth 60fps interpolated GPS AdvancedMarker that glides cleanly as coordinates update
const SmoothGpsMarker: React.FC<{
  position: Coordinates;
  heading: number | null;
  isGpsTracking: boolean;
}> = ({ position, heading, isGpsTracking }) => {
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

    // Snap immediately if jump is huge (>= 2 km) or practically zero
    if (distKm >= 2 || distKm < 0.0001) {
      renderedPosRef.current = target;
      marker.position = target;
      return;
    }

    const durationMs = 420;
    const startTime = performance.now();

    const step = (now: number) => {
      const elapsed = now - startTime;
      const t = Math.min(1, elapsed / durationMs);
      const eased = 1 - Math.pow(1 - t, 3); // easeOutCubic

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
      title={isGpsTracking ? 'Your Live GPS Position' : 'Simulated Vehicle'}
      zIndex={999}
    >
      <div className="relative flex items-center justify-center w-14 h-14 pointer-events-none">
        {/* Accuracy / live pulse ring */}
        <div className="absolute w-12 h-12 rounded-full bg-sky-400/25 border border-sky-400/40 animate-ping" />
        <div className="absolute w-10 h-10 rounded-full bg-sky-500/20 border border-sky-400/40" />

        {/* Directional heading beam + arrow when heading is known */}
        {heading !== null && heading !== undefined ? (
          <div
            className="relative flex items-center justify-center w-10 h-10 transition-transform duration-300"
            style={{ transform: `rotate(${Math.round(heading)}deg)` }}
          >
            {/* Heading cone */}
            <div
              className="absolute -top-2.5 w-6 h-5 opacity-75"
              style={{
                background: 'linear-gradient(to top, rgba(14,165,233,0.7), rgba(14,165,233,0))',
                clipPath: 'polygon(50% 0%, 100% 100%, 0% 100%)',
              }}
            />
            {/* Navigation arrow puck */}
            <div className="w-7 h-7 rounded-full bg-sky-500 border-[3px] border-white shadow-xl flex items-center justify-center text-white">
              <svg viewBox="0 0 24 24" className="w-3.5 h-3.5 fill-current">
                <path d="M12 2L4.5 20.29l.71.71L12 18l6.79 3 .71-.71z" />
              </svg>
            </div>
          </div>
        ) : (
          /* Stationary / Non-directional blue GPS dot */
          <div className="w-6 h-6 rounded-full bg-sky-500 border-[3px] border-white shadow-xl flex items-center justify-center">
            <div className="w-2 h-2 rounded-full bg-white" />
          </div>
        )}
      </div>
    </AdvancedMarker>
  );
};

// Fallback Interactive Canvas Vector Map when Google Maps JS API key is absent or loading
const FallbackCanvasMap: React.FC<MapComponentProps & { onMarkerClick: (item: any, type: string) => void }> = ({
  center,
  origin,
  destination,
  selectedRoute,
  incidents,
  mode,
  carPosition,
  gpsPosition,
  onMarkerClick,
}) => {
  const trackerPos = gpsPosition || carPosition;
  // Compute dynamic bounding box for any coordinates worldwide
  const allPoints: Coordinates[] = [];
  if (origin) allPoints.push(origin);
  if (destination) allPoints.push(destination);
  if (trackerPos) allPoints.push(trackerPos);
  if (selectedRoute?.path) allPoints.push(...selectedRoute.path);
  incidents.forEach((i) => allPoints.push(i.coords));

  const validPoints = allPoints.length > 0 ? allPoints : [center];
  let minLat = Math.min(...validPoints.map((p) => p.lat));
  let maxLat = Math.max(...validPoints.map((p) => p.lat));
  let minLng = Math.min(...validPoints.map((p) => p.lng));
  let maxLng = Math.max(...validPoints.map((p) => p.lng));

  // Add 20% padding
  const latMargin = Math.max(0.015, (maxLat - minLat) * 0.2);
  const lngMargin = Math.max(0.015, (maxLng - minLng) * 0.2);
  minLat -= latMargin;
  maxLat += latMargin;
  minLng -= lngMargin;
  maxLng += lngMargin;

  const project = (coord: Coordinates) => {
    const x = ((coord.lng - minLng) / (maxLng - minLng)) * 800;
    const y = 600 - ((coord.lat - minLat) / (maxLat - minLat)) * 600;
    return { x: Math.max(30, Math.min(770, x)), y: Math.max(30, Math.min(570, y)) };
  };

  const routePoints = selectedRoute ? selectedRoute.path.map(project) : [];
  const svgPathData =
    routePoints.length > 0
      ? `M ${routePoints[0].x} ${routePoints[0].y} ` +
        routePoints
          .slice(1)
          .map((p) => `L ${p.x} ${p.y}`)
          .join(' ')
      : '';

  return (
    <div className="relative w-full h-full min-h-[480px] bg-slate-900 overflow-hidden select-none">
      {/* Background road network grid simulation */}
      <svg className="w-full h-full" viewBox="0 0 800 600" preserveAspectRatio="xMidYMid meet">
        <defs>
          <linearGradient id="gridGrad" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#1e293b" />
            <stop offset="100%" stopColor="#0f172a" />
          </linearGradient>
          <filter id="glow">
            <feGaussianBlur stdDeviation="3" result="coloredBlur" />
            <feMerge>
              <feMergeNode in="coloredBlur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        </defs>

        {/* Base map fill */}
        <rect width="800" height="600" fill="url(#gridGrad)" />

        {/* Coastline / water feature simulation (San Francisco Bay outline) */}
        <path
          d="M 450 0 C 470 120, 520 220, 560 300 C 600 380, 680 440, 750 490 L 800 520 L 800 0 Z"
          fill="#0c4a6e"
          opacity="0.35"
        />

        {/* Arterial grid lines */}
        <path
          d="M 100 120 L 700 120 M 80 260 L 720 260 M 120 420 L 740 420 M 200 60 L 200 550 M 420 40 L 420 560 M 600 80 L 600 520"
          stroke="#334155"
          strokeWidth="1.5"
          strokeDasharray="4 4"
        />

        {/* Main expressways */}
        <path
          d="M 150 500 Q 380 320 650 180"
          stroke="#475569"
          strokeWidth="6"
          strokeLinecap="round"
          fill="none"
        />
        <path
          d="M 280 50 Q 360 280 480 550"
          stroke="#475569"
          strokeWidth="5"
          strokeLinecap="round"
          fill="none"
        />

        {/* Selected Route Polyline (Color-coded Traffic: Red = Heavy, Yellow = Lesser, Green = No Traffic) */}
        {svgPathData && (() => {
          const canvasSegments = selectedRoute
            ? buildTrafficSegmentsFromRoute(
                selectedRoute.path,
                selectedRoute.clearTrafficPercent,
                selectedRoute.trafficLevel,
                selectedRoute.trafficSegments
              )
            : [];

          return (
            <>
              {/* Outer dark casing */}
              <path
                d={svgPathData}
                fill="none"
                stroke="#0f172a"
                strokeWidth="11"
                strokeOpacity="0.85"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              {canvasSegments.length > 0 ? (
                canvasSegments.map((seg, idx) => {
                  if (seg.path.length < 2) return null;
                  const segD = seg.path
                    .map((p, i) => {
                      const pt = project(p);
                      return `${i === 0 ? 'M' : 'L'} ${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`;
                    })
                    .join(' ');
                  const isJam = seg.speed === 'TRAFFIC_JAM';
                  const isSlow = seg.speed === 'SLOW';
                  const segColor = isJam ? '#ef4444' : isSlow ? '#facc15' : '#22c55e';
                  return (
                    <path
                      key={`canvas-tseg-${idx}`}
                      d={segD}
                      fill="none"
                      stroke={segColor}
                      strokeWidth={isJam ? '6.5' : isSlow ? '6' : '5.5'}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  );
                })
              ) : (
                <path
                  d={svgPathData}
                  fill="none"
                  stroke="#22c55e"
                  strokeWidth="5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              )}
            </>
          );
        })()}

        {/* Road Incident Markers on Canvas */}
        {incidents.map((inc) => {
          const pt = project(inc.coords);
          const isClosure = inc.type === 'closure';
          const isAccident = inc.type === 'accident';
          return (
            <g
              key={inc.id}
              transform={`translate(${pt.x}, ${pt.y})`}
              className="cursor-pointer group"
              onClick={() => onMarkerClick(inc, 'incident')}
            >
              <circle
                r="14"
                fill={isClosure ? '#ef4444' : isAccident ? '#f97316' : '#eab308'}
                fillOpacity="0.25"
                className="animate-ping"
              />
              <circle
                r="11"
                fill={isClosure ? '#dc2626' : isAccident ? '#ea580c' : '#ca8a04'}
                stroke="#ffffff"
                strokeWidth="1.5"
              />
              <text x="0" y="3.5" textAnchor="middle" fill="#ffffff" fontSize="9" fontWeight="bold">
                {isClosure ? '⛔' : isAccident ? '💥' : '⚠️'}
              </text>
            </g>
          );
        })}

        {/* Selected Tourist Attractions Pins on Canvas */}
        {mode === 'tourist' &&
          selectedRoute?.touristAttractions?.map((poi, idx) => {
            const pt = project(poi.coords);
            const distKm = getAttractionDistanceFromStartKm(poi, origin || selectedRoute?.path?.[0]);
            return (
              <g
                key={poi.id}
                transform={`translate(${pt.x}, ${pt.y})`}
                className="cursor-pointer group"
                onClick={() => onMarkerClick(poi, 'attraction')}
              >
                <title>
                  {poi.stopOrder ?? idx + 1}. {poi.name}
                  {distKm !== null ? ` (${distKm.toFixed(1)} km from starting point)` : ''}
                </title>
                <circle r="11" fill="#d97706" stroke="#ffffff" strokeWidth="1.75" />
                <text x="0" y="3.5" textAnchor="middle" fill="#ffffff" fontSize="9" fontWeight="bold">
                  {poi.stopOrder ?? idx + 1}
                </text>
              </g>
            );
          })}

        {/* Commuter Well-Lit Corridor Pins on Canvas */}
        {mode === 'commuter' &&
          selectedRoute?.litCorridors?.map((node) => {
            const pt = project(node.coords);
            return (
              <g
                key={node.id}
                transform={`translate(${pt.x}, ${pt.y})`}
                className="cursor-pointer"
                onClick={() => onMarkerClick(node, 'litcorridor')}
              >
                <circle r="9" fill="#059669" stroke="#ffffff" strokeWidth="1.5" />
                <text x="0" y="3" textAnchor="middle" fill="#ffffff" fontSize="8" fontWeight="bold">
                  💡
                </text>
              </g>
            );
          })}

        {/* Emergency Medical Beacons on Canvas */}
        {mode === 'emergency' &&
          selectedRoute?.emergencyAmenities?.map((em) => {
            const pt = project(em.coords);
            return (
              <g
                key={em.id}
                transform={`translate(${pt.x}, ${pt.y})`}
                className="cursor-pointer"
                onClick={() => onMarkerClick(em, 'emergency')}
              >
                <circle r="10" fill="#b91c1c" stroke="#ffffff" strokeWidth="1.5" />
                <text x="0" y="3" textAnchor="middle" fill="#ffffff" fontSize="9" fontWeight="bold">
                  ✚
                </text>
              </g>
            );
          })}

        {/* Origin Marker */}
        {origin && (
          <g transform={`translate(${project(origin).x}, ${project(origin).y})`}>
            <circle r="14" fill="#10b981" fillOpacity="0.3" className="animate-pulse" />
            <circle r="9" fill="#10b981" stroke="#ffffff" strokeWidth="2" />
            <text x="0" y="3" textAnchor="middle" fill="#ffffff" fontSize="8" fontWeight="bold">
              A
            </text>
          </g>
        )}

        {/* Destination Marker */}
        {destination && (
          <g transform={`translate(${project(destination).x}, ${project(destination).y})`}>
            <circle r="14" fill="#ef4444" fillOpacity="0.3" className="animate-pulse" />
            <circle r="9" fill="#ef4444" stroke="#ffffff" strokeWidth="2" />
            <text x="0" y="3" textAnchor="middle" fill="#ffffff" fontSize="8" fontWeight="bold">
              B
            </text>
          </g>
        )}

        {/* Animated Live GPS / Simulated Vehicle Position */}
        {trackerPos && (
          <g transform={`translate(${project(trackerPos).x}, ${project(trackerPos).y})`}>
            <circle r="15" fill="#38bdf8" fillOpacity="0.35" className="animate-ping" />
            <circle r="9" fill="#0284c7" stroke="#ffffff" strokeWidth="2.5" />
            <circle r="3" fill="#ffffff" />
          </g>
        )}
      </svg>

      {/* Interactive Legend Overlay */}
      <div className="absolute bottom-4 left-4 bg-slate-900/90 backdrop-blur-md border border-slate-700/80 rounded-xl p-3 text-xs text-slate-300 shadow-xl max-w-xs space-y-1.5">
        <div className="font-semibold text-white flex items-center justify-between border-b border-slate-800 pb-1">
          <span>Map Overlay & Legend</span>
          <span className="text-[10px] text-emerald-400 font-mono">Live Sync</span>
        </div>
        <div className="grid grid-cols-2 gap-x-3 gap-y-1 text-[11px]">
          <div className="flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-emerald-500"></span>
            <span>Origin (A)</span>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-rose-500"></span>
            <span>Destination (B)</span>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-red-600"></span>
            <span>Heavy Jam</span>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-amber-500"></span>
            <span>Slowdown</span>
          </div>
          <div className="flex items-center gap-1.5 col-span-2 pt-1 mt-0.5 border-t border-slate-800">
            <span className="w-2.5 h-2.5 rounded-full bg-green-500"></span>
            <span>Least Traffic</span>
            <span className="w-2.5 h-2.5 rounded-full bg-yellow-400 ml-2"></span>
            <span>Less Heavy</span>
            <span className="w-2.5 h-2.5 rounded-full bg-red-500 ml-2"></span>
            <span>Heavy</span>
          </div>
          {mode === 'tourist' && (
            <div className="flex items-center gap-1.5 col-span-2 text-amber-400">
              <Camera className="w-3 h-3" /> <span>Selected Tourist Stops</span>
            </div>
          )}
          {mode === 'commuter' && (
            <div className="flex items-center gap-1.5 col-span-2 text-emerald-400">
              <Lightbulb className="w-3 h-3" /> <span>Cost-Effective Well-Lit Corridors</span>
            </div>
          )}
          {mode === 'emergency' && (
            <div className="flex items-center gap-1.5 col-span-2 text-rose-400">
              <Flame className="w-3 h-3" /> <span>Fast Clear Lane</span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

const getTouristIcon = (category: string) => {
  switch (category) {
    case 'planetarium':
      return '🪐';
    case 'museum':
      return '🏛️';
    case 'temple':
      return '🛕';
    case 'park':
      return '🌳';
    case 'historic':
      return '🏰';
    case 'viewpoint':
      return '🔭';
    default:
      return '🗽';
  }
};

const getTouristBg = (category: string) => {
  switch (category) {
    case 'planetarium':
      return 'bg-purple-600 ring-2 ring-purple-300';
    case 'museum':
      return 'bg-amber-600 ring-2 ring-amber-300';
    case 'temple':
      return 'bg-orange-600 ring-2 ring-orange-300';
    case 'park':
      return 'bg-emerald-600 ring-2 ring-emerald-300';
    case 'historic':
      return 'bg-red-700 ring-2 ring-red-300';
    default:
      return 'bg-sky-600 ring-2 ring-sky-300';
  }
};

export const MapComponent: React.FC<MapComponentProps> = (props) => {
  const {
    apiKey = (typeof process !== 'undefined' ? process.env.GOOGLE_MAPS_API_KEY : '') || (import.meta.env ? (import.meta.env as any).VITE_GOOGLE_MAPS_API_KEY : ''),
    center,
    zoom,
    origin,
    destination,
    selectedRoute,
    incidents,
    mode,
    carPosition,
    gpsPosition,
    gpsHeading,
    gpsAccuracyMeters,
    gpsModeLabel,
    gpsError,
    isGpsTracking = false,
    followGps = false,
    isNavigating = false,
    isPinningLocation = false,
    onTogglePinLocation,
    onMapClickPin,
    onRetryGps,
    onUseNetworkApproxLocation,
    onStartNavigation,
    onToggleGpsTracking,
    onToggleFollowGps,
    onDisableFollowGps,
    onSelectIncident,
    selectedAttraction,
    onSelectAttraction,
  } = props;

  const activeTrackerPos = carPosition || gpsPosition || null;
  const [fitOverviewTrigger, setFitOverviewTrigger] = useState(0);
  const [headingUp, setHeadingUp] = useState(false);
  const [showTrafficLayer, setShowTrafficLayer] = useState(true);

  const effectiveTrafficSegments = useMemo(() => {
    if (!selectedRoute?.path || selectedRoute.path.length < 2) return [];
    return buildTrafficSegmentsFromRoute(
      selectedRoute.path,
      selectedRoute.clearTrafficPercent,
      selectedRoute.trafficLevel,
      selectedRoute.trafficSegments
    );
  }, [selectedRoute]);

  const trafficBreakdownKm = useMemo(() => {
    let clearKm = 0;
    let slowKm = 0;
    let jamKm = 0;
    effectiveTrafficSegments.forEach((seg) => {
      const len = computePathLengthKm(seg.path);
      if (seg.speed === 'TRAFFIC_JAM') jamKm += len;
      else if (seg.speed === 'SLOW') slowKm += len;
      else clearKm += len;
    });
    return { clearKm, slowKm, jamKm };
  }, [effectiveTrafficSegments]);

  const splitPolyline = useMemo(() => {
    if (
      !isNavigating ||
      !activeTrackerPos ||
      !selectedRoute?.path ||
      selectedRoute.path.length < 2
    ) {
      return null;
    }
    const match = matchGpsToRoute(activeTrackerPos, selectedRoute.path, selectedRoute.steps || []);
    if (match.distanceToRouteMeters > 120) return null;

    const traveled = [
      ...selectedRoute.path.slice(0, match.nearestSegmentIdx + 1),
      match.snappedCoords,
    ];
    const remaining = [
      match.snappedCoords,
      ...selectedRoute.path.slice(match.nearestSegmentIdx + 1),
    ];

    // Slice traffic segments using exact point-to-segment projection so upcoming route keeps exact red/yellow/green transitions
    const remainingTrafficSegments: TrafficSegment[] = [];
    if (effectiveTrafficSegments.length > 0) {
      let bestSegIdx = 0;
      let bestEdgeIdx = 0;
      let bestDistSq = Infinity;
      const cosLat = Math.cos((match.snappedCoords.lat * Math.PI) / 180);

      effectiveTrafficSegments.forEach((seg, sIdx) => {
        for (let i = 0; i < seg.path.length - 1; i++) {
          const a = seg.path[i];
          const b = seg.path[i + 1];
          const ax = (a.lng - match.snappedCoords.lng) * cosLat;
          const ay = a.lat - match.snappedCoords.lat;
          const bx = (b.lng - match.snappedCoords.lng) * cosLat;
          const by = b.lat - match.snappedCoords.lat;
          const dx = bx - ax;
          const dy = by - ay;
          const lenSq = dx * dx + dy * dy;
          const t = lenSq > 1e-12 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / lenSq)) : 0;
          const px = ax + t * dx;
          const py = ay + t * dy;
          const dSq = px * px + py * py;
          if (dSq < bestDistSq) {
            bestDistSq = dSq;
            bestSegIdx = sIdx;
            bestEdgeIdx = i;
          }
        }
      });

      const firstSlicedPath = [
        match.snappedCoords,
        ...effectiveTrafficSegments[bestSegIdx].path.slice(bestEdgeIdx + 1),
      ];
      if (firstSlicedPath.length >= 2) {
        remainingTrafficSegments.push({
          speed: effectiveTrafficSegments[bestSegIdx].speed,
          path: firstSlicedPath,
        });
      }
      remainingTrafficSegments.push(...effectiveTrafficSegments.slice(bestSegIdx + 1));
    }

    return { traveled, remaining, remainingTrafficSegments };
  }, [isNavigating, activeTrackerPos, selectedRoute, effectiveTrafficSegments]);

  const [activeInfoWindow, setActiveInfoWindow] = useState<{
    position: Coordinates;
    title: string;
    description: string;
    category?: string;
    badge?: string;
    photoUrl?: string;
    highlights?: string[];
    suggestedStay?: number;
    distanceFromStartKm?: number | null;
    rawPoi?: TouristAttraction;
  } | null>(null);

  const [mapError] = useState(false);

  useEffect(() => {
    if (!selectedAttraction) {
      setActiveInfoWindow((prev) => (prev?.rawPoi ? null : prev));
      return;
    }
    const ratingBadge =
      typeof selectedAttraction.rating === 'number'
        ? `${selectedAttraction.rating.toFixed(1)} ★${typeof selectedAttraction.reviewsCount === 'number' ? ` (${selectedAttraction.reviewsCount.toLocaleString()})` : ''}`
        : undefined;
    const distFromStartKm = getAttractionDistanceFromStartKm(
      selectedAttraction,
      origin || selectedRoute?.path?.[0]
    );
    setActiveInfoWindow({
      position: selectedAttraction.coords,
      title: selectedAttraction.name,
      description: `${selectedAttraction.description} (Stay: ~${selectedAttraction.suggestedStayMinutes} mins)`,
      category: `${getTouristIcon(selectedAttraction.category)} ${selectedAttraction.category.toUpperCase()}`,
      badge: ratingBadge,
      photoUrl: selectedAttraction.photoUrl,
      highlights: selectedAttraction.highlights,
      suggestedStay: selectedAttraction.suggestedStayMinutes,
      distanceFromStartKm: distFromStartKm,
      rawPoi: selectedAttraction,
    });
  }, [selectedAttraction, origin, selectedRoute]);

  const handleMarkerClick = (item: any, type: string) => {
    if (type === 'incident') {
      setActiveInfoWindow({
        position: item.coords,
        title: item.title,
        description: `${item.description} (Delay: +${item.delayMinutes} mins • Reported ${item.reportedAgo})`,
        category: item.type.toUpperCase(),
        badge: item.severity.toUpperCase(),
      });
      if (onSelectIncident) onSelectIncident(item);
    } else if (type === 'attraction') {
      const ratingBadge =
        typeof item.rating === 'number'
          ? `${item.rating.toFixed(1)} ★${typeof item.reviewsCount === 'number' ? ` (${item.reviewsCount.toLocaleString()})` : ''}`
          : undefined;
      const distFromStartKm = getAttractionDistanceFromStartKm(
        item,
        origin || selectedRoute?.path?.[0]
      );
      setActiveInfoWindow({
        position: item.coords,
        title: item.name,
        description: `${item.description} (Stay: ~${item.suggestedStayMinutes} mins)`,
        category: `${getTouristIcon(item.category)} ${item.category.toUpperCase()}`,
        badge: ratingBadge,
        photoUrl: item.photoUrl,
        highlights: item.highlights,
        suggestedStay: item.suggestedStayMinutes,
        distanceFromStartKm: distFromStartKm,
        rawPoi: item,
      });
      if (onSelectAttraction) onSelectAttraction(item);
    } else if (type === 'litcorridor') {
      setActiveInfoWindow({
        position: item.coords,
        title: item.name,
        description: `Cost-Effective Commuter Corridor: ${item.lightingStatus} street illumination & least-congested flow monitoring.`,
        category: 'WELL-LIT CORRIDOR',
        badge: 'LED LIT • ECO FLOW',
      });
    } else if (type === 'emergency') {
      setActiveInfoWindow({
        position: item.coords,
        title: item.name,
        description: `Emergency Medical Center: 24/7 Trauma Service. Tel: ${item.emergencyPhone}`,
        category: 'EMERGENCY TRAUMA',
        badge: 'OPEN 24/7',
      });
    }
  };

  // Render full Google Maps Platform experience
  if (!mapError) {
    return (
      <div className={`relative w-full h-full min-h-[480px] bg-slate-900 overflow-hidden ${isPinningLocation ? 'cursor-crosshair' : ''}`}>
        <GoogleMap
          id="main-map"
          style={{ width: '100%', height: '100%' }}
          defaultCenter={center}
          defaultZoom={zoom}
          gestureHandling={'greedy'}
          disableDefaultUI={false}
          mapId="DEMO_MAP_ID"
          onClick={(e) => {
            if (isPinningLocation && e.detail.latLng && onMapClickPin) {
              onMapClickPin({
                lat: e.detail.latLng.lat,
                lng: e.detail.latLng.lng,
              });
            }
          }}
          // Required attribution per Google Maps Platform instructions
          internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
        >
          {/* Live Google Maps road-level red/yellow/green TrafficLayer underneath route overlay */}
          <GoogleMapTrafficLayer enabled={showTrafficLayer} />

          {/* Main Map Camera Controller to dynamically fit route or follow live GPS */}
          <MainMapCameraController
            center={center}
            zoom={zoom}
            origin={origin}
            destination={destination}
            path={selectedRoute?.path}
            activePosition={activeTrackerPos}
            gpsHeading={gpsHeading}
            headingUp={headingUp && isNavigating}
            followGps={followGps}
            fitOverviewTrigger={fitOverviewTrigger}
            onDisableFollowGps={onDisableFollowGps}
          />
            {/* Origin Marker */}
            {origin && (
              <AdvancedMarker position={origin} title="Starting Point">
                <div className="flex flex-col items-center">
                  <div className="w-8 h-8 rounded-full bg-emerald-600 border-2 border-white flex items-center justify-center text-white font-bold text-xs shadow-lg shadow-emerald-600/40">
                    A
                  </div>
                  <div className="w-2 h-2 bg-emerald-600 rotate-45 -mt-1"></div>
                </div>
              </AdvancedMarker>
            )}

            {/* Destination Marker */}
            {destination && (
              <AdvancedMarker position={destination} title="Destination">
                <div className="flex flex-col items-center">
                  <div className="w-8 h-8 rounded-full bg-rose-600 border-2 border-white flex items-center justify-center text-white font-bold text-xs shadow-lg shadow-rose-600/40">
                    B
                  </div>
                  <div className="w-2 h-2 bg-rose-600 rotate-45 -mt-1"></div>
                </div>
              </AdvancedMarker>
            )}

            {/* Live Route Traffic Bottlenecks */}
            {incidents.map((incident) => {
              const isLiveTrafficSeg = incident.id.startsWith('live-seg-');
              const isClosure = incident.type === 'closure';
              const isAccident = incident.type === 'accident';
              return (
                <AdvancedMarker
                  key={incident.id}
                  position={incident.coords}
                  title={incident.title}
                  onClick={() => handleMarkerClick(incident, 'incident')}
                >
                  <div className="cursor-pointer group flex flex-col items-center">
                    <div
                      className={`px-2 py-1 rounded-lg border-2 border-white shadow-xl flex items-center gap-1 text-[11px] font-bold text-white transition-transform group-hover:scale-110 ${
                        isClosure ? 'bg-red-600' : isAccident ? 'bg-orange-600' : 'bg-amber-600'
                      }`}
                    >
                      <span>
                        {isLiveTrafficSeg
                          ? isClosure
                            ? '🔴 Heavy Jam'
                            : '🟡 Slowdown'
                          : isClosure
                          ? '⛔ Closure'
                          : isAccident
                          ? '💥 Crash'
                          : '⚠️ Hazard'}
                      </span>
                    </div>
                  </div>
                </AdvancedMarker>
              );
            })}

            {/* Tourist Mode Attraction Pins: STRICTLY ONLY Selected Tour Stops */}
            {mode === 'tourist' &&
              selectedRoute?.touristAttractions?.map((poi, idx) => {
                const stopNum = poi.stopOrder ?? idx + 1;
                const distFromStartKm = getAttractionDistanceFromStartKm(
                  poi,
                  origin || selectedRoute?.path?.[0]
                );
                return (
                  <AdvancedMarker
                    key={poi.id}
                    position={poi.coords}
                    title={`Stop #${stopNum}: ${poi.name} (${poi.category})${distFromStartKm !== null ? ` • ${distFromStartKm.toFixed(1)} km from start` : ''}`}
                    zIndex={70}
                    onClick={() => handleMarkerClick(poi, 'attraction')}
                  >
                    <div className="cursor-pointer group flex flex-col items-center">
                      <div
                        className={`relative w-9 h-9 rounded-2xl ${getTouristBg(
                          poi.category
                        )} border-2 border-white shadow-xl flex items-center justify-center text-sm group-hover:scale-125 transition-transform`}
                      >
                        <span>{getTouristIcon(poi.category)}</span>
                        <span className="absolute -top-1.5 -right-1.5 w-4 h-4 rounded-full bg-amber-400 text-slate-950 font-black text-[9px] flex items-center justify-center border border-white shadow">
                          {stopNum}
                        </span>
                      </div>
                      <span className="text-[11px] bg-slate-900/95 text-amber-200 px-2.5 py-0.5 rounded-md border border-amber-500/40 whitespace-nowrap mt-1 font-semibold shadow-md">
                        {stopNum}. {poi.name.split(' ').slice(0, 2).join(' ')}
                        {distFromStartKm !== null ? (
                          <span className="text-xs font-extrabold text-sky-300 ml-1.5">
                            • {distFromStartKm.toFixed(1)} km
                          </span>
                        ) : null}
                      </span>
                    </div>
                  </AdvancedMarker>
                );
              })}

            {/* Commuter Mode Well-Lit Corridor Checkpoints */}
            {mode === 'commuter' &&
              selectedRoute?.litCorridors?.map((node) => (
                <AdvancedMarker
                  key={node.id}
                  position={node.coords}
                  title={`${node.name} (${node.lightingStatus})`}
                  onClick={() => handleMarkerClick(node, 'litcorridor')}
                >
                  <div className="cursor-pointer group flex flex-col items-center">
                    <div className="w-7 h-7 rounded-full bg-emerald-600 border-2 border-white shadow-lg flex items-center justify-center text-amber-200 group-hover:scale-110 transition-transform">
                      <Lightbulb className="w-3.5 h-3.5" />
                    </div>
                  </div>
                </AdvancedMarker>
              ))}

            {/* Emergency Hospital Beacons */}
            {mode === 'emergency' &&
              selectedRoute?.emergencyAmenities?.map((em) => (
                <AdvancedMarker
                  key={em.id}
                  position={em.coords}
                  title={em.name}
                  onClick={() => handleMarkerClick(em, 'emergency')}
                >
                  <div className="cursor-pointer group flex flex-col items-center">
                    <div className="w-7 h-7 rounded-lg bg-rose-700 border-2 border-white shadow-lg flex items-center justify-center text-white font-black text-xs group-hover:scale-110 transition-transform">
                      ✚
                    </div>
                  </div>
                </AdvancedMarker>
              ))}

            {/* Render route polyline colored by live traffic (Red = Heavy, Yellow = Lesser, Green = No Traffic) */}
            {selectedRoute && selectedRoute.path.length > 1 && (
              splitPolyline ? (
                <>
                  {splitPolyline.traveled.length > 1 && (
                    <GoogleMapPolyline
                      path={splitPolyline.traveled}
                      color="#64748b"
                      weight={5}
                      opacity={0.7}
                      zIndex={1}
                    />
                  )}
                  {splitPolyline.remaining.length > 1 && (
                    <>
                      <GoogleMapPolyline
                        path={splitPolyline.remaining}
                        color="#0f172a"
                        weight={9}
                        opacity={0.85}
                        zIndex={2}
                      />
                      {splitPolyline.remainingTrafficSegments.length > 0 ? (
                        splitPolyline.remainingTrafficSegments.map((seg, idx) => {
                          const isJam = seg.speed === 'TRAFFIC_JAM';
                          const isSlow = seg.speed === 'SLOW';
                          return (
                            <GoogleMapPolyline
                              key={`rem-tseg-${idx}`}
                              path={seg.path}
                              color={isJam ? '#ef4444' : isSlow ? '#facc15' : '#22c55e'}
                              weight={isJam ? 7 : isSlow ? 6.5 : 6}
                              opacity={0.97}
                              zIndex={(isJam ? 200 : isSlow ? 100 : 10) + idx}
                            />
                          );
                        })
                      ) : (
                        <GoogleMapPolyline
                          path={splitPolyline.remaining}
                          color="#22c55e"
                          weight={6}
                          opacity={0.95}
                          zIndex={10}
                        />
                      )}
                    </>
                  )}
                </>
              ) : effectiveTrafficSegments.length > 0 ? (
                <>
                  <GoogleMapPolyline path={selectedRoute.path} color="#0f172a" weight={9} opacity={0.85} zIndex={1} />
                  {effectiveTrafficSegments.map((seg, idx) => {
                    const isJam = seg.speed === 'TRAFFIC_JAM';
                    const isSlow = seg.speed === 'SLOW';
                    return (
                      <GoogleMapPolyline
                        key={`tseg-${idx}`}
                        path={seg.path}
                        color={isJam ? '#ef4444' : isSlow ? '#facc15' : '#22c55e'}
                        weight={isJam ? 7 : isSlow ? 6.5 : 6}
                        opacity={0.97}
                        zIndex={(isJam ? 200 : isSlow ? 100 : 10) + idx}
                      />
                    );
                  })}
                </>
              ) : (
                <GoogleMapPolyline
                  path={selectedRoute.path}
                  color="#22c55e"
                  weight={6}
                />
              )
            )}

            {/* Real-scale GPS Accuracy Halo Circle */}
            {gpsPosition && isGpsTracking && (
              <GoogleMapAccuracyCircle
                center={gpsPosition}
                accuracyMeters={gpsAccuracyMeters}
              />
            )}

            {/* Real-Time GPS / Live Navigation Blue Location Puck with Smooth 60fps Interpolation */}
            {activeTrackerPos && (
              <SmoothGpsMarker
                position={activeTrackerPos}
                heading={gpsHeading ?? null}
                isGpsTracking={isGpsTracking}
              />
            )}

            {/* InfoWindow on click */}
            {activeInfoWindow && (
              <InfoWindow
                position={activeInfoWindow.position}
                onCloseClick={() => {
                  if (activeInfoWindow.rawPoi && onSelectAttraction) {
                    onSelectAttraction(null);
                  }
                  setActiveInfoWindow(null);
                }}
              >
                <div className="p-1 max-w-[260px] text-slate-900">
                  {activeInfoWindow.photoUrl && (
                    <img
                      src={activeInfoWindow.photoUrl}
                      alt={activeInfoWindow.title}
                      className="w-full h-28 rounded-lg object-cover mb-2 border border-slate-200"
                    />
                  )}
                  <div className="flex items-center gap-1.5 mb-1">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-indigo-700 bg-indigo-50 px-1.5 py-0.5 rounded">
                      {activeInfoWindow.category}
                    </span>
                    {activeInfoWindow.badge && (
                      <span className="text-[9px] px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 font-bold">
                        {activeInfoWindow.badge}
                      </span>
                    )}
                  </div>
                  <h4 className="font-bold text-sm text-slate-900 leading-tight mb-1">
                    {activeInfoWindow.title}
                  </h4>
                  {activeInfoWindow.distanceFromStartKm !== undefined &&
                    activeInfoWindow.distanceFromStartKm !== null && (
                      <div className="inline-flex items-center gap-1 text-xs font-extrabold text-sky-800 bg-sky-100 border border-sky-300 px-2.5 py-1 rounded-md mb-2">
                        <span>📍 {activeInfoWindow.distanceFromStartKm.toFixed(1)} km from starting point</span>
                      </div>
                    )}
                  <p className="text-xs text-slate-600 leading-normal mb-1.5 line-clamp-3">
                    {activeInfoWindow.description}
                  </p>
                  {activeInfoWindow.highlights && activeInfoWindow.highlights.length > 0 && (
                    <div className="flex flex-wrap gap-1 mb-2">
                      {activeInfoWindow.highlights.map((h, i) => (
                        <span
                          key={i}
                          className="text-[9px] bg-slate-100 text-slate-700 px-1.5 py-0.5 rounded font-medium border border-slate-200"
                        >
                          {h}
                        </span>
                      ))}
                    </div>
                  )}
                  {activeInfoWindow.rawPoi && (props.onRemoveAttraction || props.onRouteViaAttraction) && (
                    <div className="flex items-center gap-1.5 mt-1">
                      {props.onRemoveAttraction && (
                        <button
                          type="button"
                          onClick={() => {
                            props.onRemoveAttraction?.(activeInfoWindow.rawPoi!);
                            setActiveInfoWindow(null);
                          }}
                          className="flex-1 py-1.5 px-2 bg-rose-600 hover:bg-rose-500 text-white font-bold rounded-lg text-[11px] flex items-center justify-center gap-1 shadow transition-colors cursor-pointer"
                        >
                          <span>✕ Deselect Spot</span>
                        </button>
                      )}
                      {props.onRouteViaAttraction && (
                        <button
                          type="button"
                          onClick={() => {
                            props.onRouteViaAttraction?.(activeInfoWindow.rawPoi!);
                            setActiveInfoWindow(null);
                          }}
                          className="py-1.5 px-2 bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold rounded-lg text-[11px] flex items-center justify-center gap-1 shadow transition-colors cursor-pointer"
                          title="Select only this spot & find easiest route"
                        >
                          <span>★ Only This</span>
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </InfoWindow>
            )}
          </GoogleMap>

          {/* Pinning Location Helper Banner */}
          {isPinningLocation && (
            <div className="absolute top-4 left-1/2 -translate-x-1/2 z-30 bg-sky-500 text-slate-950 px-4 py-2 rounded-xl shadow-2xl font-bold text-xs flex items-center gap-2 border border-white/50">
              <MapPin className="w-4 h-4 shrink-0" />
              <span>Click anywhere on the map to set your current position</span>
              {onTogglePinLocation && (
                <button
                  type="button"
                  onClick={onTogglePinLocation}
                  className="ml-2 px-2 py-0.5 rounded bg-slate-950 text-white text-[10px] cursor-pointer"
                >
                  Cancel
                </button>
              )}
            </div>
          )}

          {/* Floating Live GPS & Camera Controls */}
          <div className="absolute bottom-6 left-4 right-16 z-20 flex flex-col items-start gap-2 pointer-events-none">
            {gpsError && (
              <div className="pointer-events-auto max-w-lg px-3 py-2.5 rounded-xl bg-rose-950/95 border border-rose-500/50 text-rose-100 text-[11px] font-medium shadow-xl backdrop-blur-md space-y-2">
                <div className="flex items-start gap-2">
                  <AlertTriangle className="w-3.5 h-3.5 text-rose-400 shrink-0 mt-0.5" />
                  <span>{gpsError}</span>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  {onRetryGps && (
                    <button
                      type="button"
                      onClick={onRetryGps}
                      className="px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-500 text-white font-bold text-[10px] cursor-pointer"
                    >
                      Retry GPS
                    </button>
                  )}
                  {onUseNetworkApproxLocation && (
                    <button
                      type="button"
                      onClick={onUseNetworkApproxLocation}
                      className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-sky-300 border border-slate-600 font-semibold text-[10px] cursor-pointer"
                    >
                      Use Network Approx. City
                    </button>
                  )}
                  {onTogglePinLocation && (
                    <button
                      type="button"
                      onClick={onTogglePinLocation}
                      className="px-2.5 py-1 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 font-bold text-[10px] cursor-pointer"
                    >
                      Pin Location on Map
                    </button>
                  )}
                </div>
              </div>
            )}

            {/* Active Route Traffic Color Legend */}
            {selectedRoute && (
              <div className="pointer-events-auto inline-flex flex-wrap items-center gap-3 px-3 py-1.5 rounded-xl bg-slate-900/95 border border-slate-700/80 text-[11px] font-semibold text-slate-200 shadow-xl backdrop-blur-md">
                <span className="text-[10px] uppercase tracking-wider text-slate-400 font-bold flex items-center gap-1.5">
                  <span
                    className={`w-2 h-2 rounded-full ${
                      selectedRoute.trafficDataSource === 'estimated' && !showTrafficLayer
                        ? 'bg-amber-400'
                        : 'bg-emerald-400 animate-pulse'
                    }`}
                  />
                  {selectedRoute.trafficDataSource === 'live_google_segments'
                    ? 'Live Traffic:'
                    : selectedRoute.trafficDataSource === 'live_google_duration'
                    ? showTrafficLayer
                      ? 'Live Traffic Map + ETA:'
                      : 'Live Traffic ETA:'
                    : showTrafficLayer
                    ? 'Live Traffic Map:'
                    : 'Route Flow (Estimated):'}
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-full bg-green-500 shadow-sm shadow-green-500/50" />
                  <span>
                    Clear
                    {selectedRoute.trafficDataSource === 'live_google_segments' && trafficBreakdownKm.clearKm > 0
                      ? ` ${trafficBreakdownKm.clearKm.toFixed(1)} km`
                      : ''}
                  </span>
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-full bg-yellow-400 shadow-sm shadow-yellow-400/50" />
                  <span>
                    Slow
                    {selectedRoute.trafficDataSource === 'live_google_segments' && trafficBreakdownKm.slowKm > 0
                      ? ` ${trafficBreakdownKm.slowKm.toFixed(1)} km`
                      : ''}
                  </span>
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-full bg-red-500 shadow-sm shadow-red-500/50" />
                  <span>
                    Heavy
                    {selectedRoute.trafficDataSource === 'live_google_segments' && trafficBreakdownKm.jamKm > 0
                      ? ` ${trafficBreakdownKm.jamKm.toFixed(1)} km`
                      : ''}
                  </span>
                </span>
                {selectedRoute.clearTrafficPercent !== undefined && (
                  <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-800 text-emerald-300 border border-slate-700 font-bold">
                    {selectedRoute.clearTrafficPercent}% Clear
                    {(selectedRoute.trafficDelayMinutes ?? 0) > 0
                      ? ` • +${selectedRoute.trafficDelayMinutes}m`
                      : ''}
                  </span>
                )}
                {selectedRoute.trafficUpdatedAt && (
                  <span className="text-[10px] font-mono text-slate-400">
                    {selectedRoute.trafficUpdatedAt}
                  </span>
                )}
              </div>
            )}

            <div className="pointer-events-auto flex flex-wrap items-center gap-2">
              {selectedRoute && !isNavigating && onStartNavigation && (
                <button
                  type="button"
                  onClick={onStartNavigation}
                  className="px-3.5 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 border border-emerald-300 text-slate-950 text-xs font-extrabold shadow-xl flex items-center gap-1.5 transition-all cursor-pointer"
                  title="Start real-time turn-by-turn GPS navigation"
                >
                  <Navigation className="w-3.5 h-3.5 fill-current" />
                  <span>Start Live Nav</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => setShowTrafficLayer((prev) => !prev)}
                className={`px-3 py-2 rounded-xl border text-xs font-bold shadow-xl backdrop-blur-md flex items-center gap-1.5 transition-all cursor-pointer ${
                  showTrafficLayer
                    ? 'bg-emerald-950/90 border-emerald-500/60 text-emerald-200 hover:bg-emerald-900/90'
                    : 'bg-slate-900/95 border-slate-700 text-slate-300 hover:bg-slate-800'
                }`}
                title="Toggle live Google Maps street traffic layer (red = heavy, yellow = slow, green = clear)"
              >
                <Layers className={`w-3.5 h-3.5 ${showTrafficLayer ? 'text-emerald-400' : 'text-slate-400'}`} />
                <span>{showTrafficLayer ? 'Live Traffic Map: ON' : 'Live Traffic Map: OFF'}</span>
              </button>

              {onToggleGpsTracking && (
                <button
                  type="button"
                  onClick={onToggleGpsTracking}
                  className={`px-3 py-2 rounded-xl border text-xs font-bold shadow-xl backdrop-blur-md flex items-center gap-2 transition-all cursor-pointer ${
                    isGpsTracking
                      ? gpsPosition
                        ? 'bg-emerald-950/90 border-emerald-500/60 text-emerald-300 hover:bg-emerald-900/90'
                        : 'bg-amber-950/90 border-amber-500/60 text-amber-200 hover:bg-amber-900/90'
                      : 'bg-slate-900/95 border-slate-700 text-slate-200 hover:bg-slate-800 hover:text-white'
                  }`}
                  title={isGpsTracking ? 'Disconnect live GPS tracking' : 'Connect real-time device GPS to the map'}
                >
                  {isGpsTracking ? (
                    <>
                      <span
                        className={`w-2 h-2 rounded-full animate-pulse ${
                          gpsPosition ? 'bg-emerald-400' : 'bg-amber-400'
                        }`}
                      />
                      <LocateFixed
                        className={`w-4 h-4 ${gpsPosition ? 'text-emerald-400' : 'text-amber-400'}`}
                      />
                      <span>
                        {gpsPosition
                          ? `Live GPS${
                              gpsModeLabel ? ` (${gpsModeLabel})` : ' ON'
                            }${typeof gpsAccuracyMeters === 'number' ? ` • ±${Math.round(gpsAccuracyMeters)}m` : ''}`
                          : gpsModeLabel || 'GPS Acquiring...'}
                      </span>
                    </>
                  ) : (
                    <>
                      <LocateOff className="w-4 h-4 text-sky-400" />
                      <span>Connect Live GPS</span>
                    </>
                  )}
                </button>
              )}

              {onTogglePinLocation && (
                <button
                  type="button"
                  onClick={onTogglePinLocation}
                  className={`px-3 py-2 rounded-xl border text-xs font-semibold shadow-xl backdrop-blur-md flex items-center gap-1.5 transition-all cursor-pointer ${
                    isPinningLocation
                      ? 'bg-sky-500 border-white text-slate-950 font-bold'
                      : 'bg-slate-900/95 border-slate-700 text-slate-200 hover:bg-slate-800'
                  }`}
                  title="Click on the map to manually set your location"
                >
                  <MapPin className="w-3.5 h-3.5 text-sky-400" />
                  <span>{isPinningLocation ? 'Click Map...' : 'Pin My Spot'}</span>
                </button>
              )}

              {activeTrackerPos && onToggleFollowGps && (
                <button
                  type="button"
                  onClick={onToggleFollowGps}
                  className={`px-3 py-2 rounded-xl border text-xs font-bold shadow-xl backdrop-blur-md flex items-center gap-1.5 transition-all cursor-pointer ${
                    followGps
                      ? 'bg-sky-500 border-sky-300 text-slate-950'
                      : 'bg-slate-900/95 border-slate-700 text-sky-300 hover:bg-slate-800'
                  }`}
                  title={followGps ? 'Camera following your live position' : 'Re-center camera on your position'}
                >
                  <Navigation className={`w-3.5 h-3.5 ${followGps ? 'fill-current' : ''}`} />
                  <span>{followGps ? 'Following Me' : 'Re-center GPS'}</span>
                </button>
              )}

              {isNavigating && followGps && (
                <button
                  type="button"
                  onClick={() => setHeadingUp((h) => !h)}
                  className={`px-3 py-2 rounded-xl border text-xs font-bold shadow-xl backdrop-blur-md flex items-center gap-1.5 transition-all cursor-pointer ${
                    headingUp
                      ? 'bg-indigo-500 border-indigo-300 text-white'
                      : 'bg-slate-900/95 border-slate-700 text-slate-200 hover:bg-slate-800'
                  }`}
                  title="Toggle 3D Heading-Up driver camera vs North-Up 2D map"
                >
                  <Compass className="w-3.5 h-3.5" />
                  <span>{headingUp ? '3D Heading' : 'North Up'}</span>
                </button>
              )}

              {selectedRoute && followGps && (
                <button
                  type="button"
                  onClick={() => {
                    onDisableFollowGps?.();
                    setHeadingUp(false);
                    setFitOverviewTrigger((n) => n + 1);
                  }}
                  className="px-3 py-2 rounded-xl border border-slate-700 bg-slate-900/95 hover:bg-slate-800 text-slate-200 text-xs font-semibold shadow-xl backdrop-blur-md flex items-center gap-1.5 cursor-pointer"
                  title="Zoom out to inspect the full route corridor"
                >
                  <Compass className="w-3.5 h-3.5 text-amber-400" />
                  <span>Full Route</span>
                </button>
              )}

            </div>
          </div>
      </div>
    );
  }

  // Fallback to high-performance Vector Canvas Map
  return (
    <div className="relative w-full h-full min-h-[480px]">
      <FallbackCanvasMap
        {...props}
        onMarkerClick={(item, type) => handleMarkerClick(item, type)}
      />

      {/* Info drawer on fallback click */}
      {activeInfoWindow && (
        <div className="absolute top-4 right-4 max-w-sm bg-slate-900/95 backdrop-blur-md border border-slate-700 rounded-xl p-4 text-xs text-slate-200 shadow-2xl z-20">
          <div className="flex items-center justify-between mb-2">
            <span className="text-[10px] font-bold uppercase tracking-wider text-sky-400">
              {activeInfoWindow.category}
            </span>
            <button
              onClick={() => setActiveInfoWindow(null)}
              className="text-slate-400 hover:text-white"
            >
              ✕
            </button>
          </div>
          <h4 className="font-bold text-sm text-white mb-1">{activeInfoWindow.title}</h4>
          <p className="text-xs text-slate-300 leading-relaxed">{activeInfoWindow.description}</p>
        </div>
      )}
    </div>
  );
};
