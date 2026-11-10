/// <reference types="google.maps" />
import React, { useState, useEffect, useRef } from 'react';
import {
  Map as GoogleMap,
  AdvancedMarker,
  InfoWindow,
  useMap,
} from '@vis.gl/react-google-maps';
import { Coordinates, RouteOption, RoadIncident, TravelModeId, TouristAttraction, StudentSafeZone, EmergencyAmenity } from '../types.ts';
import { AlertTriangle, ShieldCheck, Camera, Navigation, MapPin, XCircle, Info, Flame, AlertCircle } from 'lucide-react';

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
  carPosition?: Coordinates | null;
}

// Polyline renderer using native google.maps.Polyline within the GoogleMap context
const GoogleMapPolyline: React.FC<{ path: Coordinates[]; color: string; weight?: number; dashed?: boolean }> = ({
  path,
  color,
  weight = 6,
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
      strokeOpacity: 0.9,
      strokeWeight: weight,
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
  }, [map, path, color, weight, dashed]);

  return null;
};

// Smooth Camera Controller for the main Google Map
const MainMapCameraController: React.FC<{
  center: Coordinates;
  zoom: number;
  origin?: Coordinates | null;
  destination?: Coordinates | null;
  path?: Coordinates[];
}> = ({ center, zoom, origin, destination, path }) => {
  const map = useMap('main-map') || useMap();

  useEffect(() => {
    if (!map) return;

    if (path && path.length > 1) {
      const bounds = new google.maps.LatLngBounds();
      path.forEach((p) => bounds.extend(new google.maps.LatLng(p.lat, p.lng)));
      map.fitBounds(bounds, { top: 70, bottom: 70, left: 70, right: 70 });
    } else if (origin && destination) {
      const bounds = new google.maps.LatLngBounds();
      bounds.extend(new google.maps.LatLng(origin.lat, origin.lng));
      bounds.extend(new google.maps.LatLng(destination.lat, destination.lng));
      map.fitBounds(bounds, { top: 80, bottom: 80, left: 80, right: 80 });
    } else if (center) {
      map.panTo(new google.maps.LatLng(center.lat, center.lng));
      map.setZoom(zoom);
    }
  }, [map, center, zoom, origin, destination, path]);

  return null;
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
  onMarkerClick,
}) => {
  // Compute dynamic bounding box for any coordinates worldwide
  const allPoints: Coordinates[] = [];
  if (origin) allPoints.push(origin);
  if (destination) allPoints.push(destination);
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

        {/* Selected Route Polyline */}
        {svgPathData && (
          <>
            {/* Outer glow */}
            <path
              d={svgPathData}
              fill="none"
              stroke={
                mode === 'tourist'
                  ? '#f59e0b'
                  : mode === 'student'
                  ? '#6366f1'
                  : mode === 'emergency'
                  ? '#ef4444'
                  : '#10b981'
              }
              strokeWidth="12"
              strokeOpacity="0.3"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            {/* Main line */}
            <path
              d={svgPathData}
              fill="none"
              stroke={
                mode === 'tourist'
                  ? '#f59e0b'
                  : mode === 'student'
                  ? '#6366f1'
                  : mode === 'emergency'
                  ? '#ef4444'
                  : '#10b981'
              }
              strokeWidth="5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </>
        )}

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

        {/* Tourist Attractions Pins on Canvas */}
        {mode === 'tourist' &&
          selectedRoute?.touristAttractions?.map((poi) => {
            const pt = project(poi.coords);
            return (
              <g
                key={poi.id}
                transform={`translate(${pt.x}, ${pt.y})`}
                className="cursor-pointer group"
                onClick={() => onMarkerClick(poi, 'attraction')}
              >
                <circle r="10" fill="#d97706" stroke="#ffffff" strokeWidth="1.5" />
                <text x="0" y="3.5" textAnchor="middle" fill="#ffffff" fontSize="8" fontWeight="bold">
                  ★
                </text>
              </g>
            );
          })}

        {/* Student Safe Zones Pins on Canvas */}
        {mode === 'student' &&
          selectedRoute?.safeZones?.map((sz) => {
            const pt = project(sz.coords);
            return (
              <g
                key={sz.id}
                transform={`translate(${pt.x}, ${pt.y})`}
                className="cursor-pointer"
                onClick={() => onMarkerClick(sz, 'safezone')}
              >
                <circle r="9" fill="#4f46e5" stroke="#ffffff" strokeWidth="1.5" />
                <text x="0" y="3" textAnchor="middle" fill="#ffffff" fontSize="7" fontWeight="bold">
                  🛡️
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

        {/* Animated Simulated Vehicle Position */}
        {carPosition && (
          <g transform={`translate(${project(carPosition).x}, ${project(carPosition).y})`}>
            <circle r="12" fill="#38bdf8" fillOpacity="0.4" className="animate-ping" />
            <circle r="8" fill="#0284c7" stroke="#ffffff" strokeWidth="2" />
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
            <span>Road Closure</span>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-orange-500"></span>
            <span>Live Collision</span>
          </div>
          {mode === 'tourist' && (
            <div className="flex items-center gap-1.5 col-span-2 text-amber-400">
              <Camera className="w-3 h-3" /> <span>Tourist Landmarks</span>
            </div>
          )}
          {mode === 'student' && (
            <div className="flex items-center gap-1.5 col-span-2 text-indigo-400">
              <ShieldCheck className="w-3 h-3" /> <span>Safe Lit Corridors</span>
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
    onSelectIncident,
    onSelectAttraction,
  } = props;

  const [activeInfoWindow, setActiveInfoWindow] = useState<{
    position: Coordinates;
    title: string;
    description: string;
    category?: string;
    badge?: string;
    photoUrl?: string;
    highlights?: string[];
    suggestedStay?: number;
    rawPoi?: TouristAttraction;
  } | null>(null);

  const [mapError, setMapError] = useState(false);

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
      setActiveInfoWindow({
        position: item.coords,
        title: item.name,
        description: `${item.description} (Suggested stay: ~${item.suggestedStayMinutes} mins)`,
        category: `${getTouristIcon(item.category)} ${item.category.toUpperCase()}`,
        badge: `${item.rating} ★`,
        photoUrl: item.photoUrl,
        highlights: item.highlights,
        suggestedStay: item.suggestedStayMinutes,
        rawPoi: item,
      });
      if (onSelectAttraction) onSelectAttraction(item);
    }
 else if (type === 'safezone') {
      setActiveInfoWindow({
        position: item.coords,
        title: item.name,
        description: `Campus Safety Zone: ${item.lightingStatus}. Patrol Active: ${item.patrolActive ? 'Yes' : 'On Call'}`,
        category: 'STUDENT SAFETY',
        badge: 'PATROLLED',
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

  const routeStrokeColor =
    mode === 'tourist'
      ? '#f59e0b'
      : mode === 'student'
      ? '#6366f1'
      : mode === 'emergency'
      ? '#ef4444'
      : '#10b981';

  // Render full Google Maps Platform experience
  if (!mapError) {
    return (
      <div className="relative w-full h-full min-h-[480px] bg-slate-900 overflow-hidden">
        <GoogleMap
          id="main-map"
          style={{ width: '100%', height: '100%' }}
          defaultCenter={center}
          defaultZoom={zoom}
          gestureHandling={'greedy'}
          disableDefaultUI={false}
          mapId="DEMO_MAP_ID"
          // Required attribution per Google Maps Platform instructions
          internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
        >
          {/* Main Map Camera Controller to dynamically fit route and origin/destination */}
          <MainMapCameraController
            center={center}
            zoom={zoom}
            origin={origin}
            destination={destination}
            path={selectedRoute?.path}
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

            {/* Road Closures & Incidents */}
            {incidents.map((incident) => {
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
                      <span>{isClosure ? '⛔ Closure' : isAccident ? '💥 Crash' : '⚠️ Hazard'}</span>
                    </div>
                  </div>
                </AdvancedMarker>
              );
            })}

            {/* Tourist Mode Attraction Pins with distinct category icons */}
            {mode === 'tourist' &&
              selectedRoute?.touristAttractions?.map((poi) => (
                <AdvancedMarker
                  key={poi.id}
                  position={poi.coords}
                  title={`${poi.name} (${poi.category})`}
                  onClick={() => handleMarkerClick(poi, 'attraction')}
                >
                  <div className="cursor-pointer group flex flex-col items-center">
                    <div
                      className={`w-9 h-9 rounded-2xl ${getTouristBg(
                        poi.category
                      )} border-2 border-white shadow-xl flex items-center justify-center text-sm group-hover:scale-125 transition-transform`}
                    >
                      <span>{getTouristIcon(poi.category)}</span>
                    </div>
                    <span className="text-[10px] bg-slate-900/95 text-amber-200 px-2 py-0.5 rounded-md border border-amber-500/40 whitespace-nowrap mt-1 font-semibold shadow-md">
                      {poi.name.split(' ').slice(0, 2).join(' ')}
                    </span>
                  </div>
                </AdvancedMarker>
              ))}

            {/* Student Mode Safe Zones */}
            {mode === 'student' &&
              selectedRoute?.safeZones?.map((sz) => (
                <AdvancedMarker
                  key={sz.id}
                  position={sz.coords}
                  title={sz.name}
                  onClick={() => handleMarkerClick(sz, 'safezone')}
                >
                  <div className="cursor-pointer group flex flex-col items-center">
                    <div className="w-7 h-7 rounded-full bg-indigo-600 border-2 border-white shadow-lg flex items-center justify-center text-white group-hover:scale-110 transition-transform">
                      <ShieldCheck className="w-3.5 h-3.5" />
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

            {/* Render route polyline */}
            {selectedRoute && selectedRoute.path.length > 1 && (
              <GoogleMapPolyline path={selectedRoute.path} color={routeStrokeColor} weight={6} />
            )}

            {/* InfoWindow on click */}
            {activeInfoWindow && (
              <InfoWindow
                position={activeInfoWindow.position}
                onCloseClick={() => setActiveInfoWindow(null)}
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
                  {activeInfoWindow.rawPoi && props.onRouteViaAttraction && (
                    <button
                      onClick={() => {
                        props.onRouteViaAttraction?.(activeInfoWindow.rawPoi!);
                        setActiveInfoWindow(null);
                      }}
                      className="w-full py-1.5 px-2 bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold rounded-lg text-xs flex items-center justify-center gap-1.5 shadow transition-colors cursor-pointer mt-1"
                    >
                      <span>★ Route Via This Spot</span>
                    </button>
                  )}
                </div>
              </InfoWindow>
            )}
          </GoogleMap>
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
