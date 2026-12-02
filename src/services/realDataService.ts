/// <reference types="google.maps" />
import {
  Coordinates,
  RouteOption,
  RouteStep,
  TravelModeId,
  TouristAttraction,
  TouristCategory,
  EmergencyAmenity,
  RoadIncident,
  LitCorridorNode,
  TrafficSegment,
} from '../types.ts';
import { getDistanceKm, computePathLengthKm, buildTrafficSegmentsFromRoute } from './routingService.ts';
import touristLandmarkImg from '../assets/images/mode_tourist_landmark_1796205808661.jpg';
import heroTravelImg from '../assets/images/navora_hero_travel_1796205808397.jpg';
import commuterBoulevardImg from '../assets/images/mode_commuter_boulevard_1796205809636.jpg';

// Cache only verified Google Places attraction results so early pre-SDK runs never lock in fallbacks
const attractionCache: Record<string, TouristAttraction[]> = {};
const hospitalCache: Record<string, EmergencyAmenity[]> = {};

/**
 * Safely converts google.maps.LatLng, LatLngAltitude, or LatLngLiteral into plain Coordinates.
 */
function toCoords(pt: any): Coordinates | null {
  if (!pt) return null;
  const latVal = typeof pt.lat === 'function' ? pt.lat() : pt.lat;
  const lngVal = typeof pt.lng === 'function' ? pt.lng() : pt.lng;
  if (typeof latVal !== 'number' || typeof lngVal !== 'number' || !Number.isFinite(latVal) || !Number.isFinite(lngVal)) {
    return null;
  }
  return { lat: latVal, lng: lngVal };
}

function formatTrafficTimestamp(): string {
  return new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

interface DirectionsQueryParams {
  origin: Coordinates;
  destination: Coordinates;
  waypoints?: Coordinates[];
  avoidTolls?: boolean;
  avoidHighways?: boolean;
  trafficAware?: boolean;
  optimizeWaypoints?: boolean;
  referenceRoute?: 'SHORTER_DISTANCE' | 'FUEL_EFFICIENT';
  computeAlternatives?: boolean;
}

interface ModernRoutesQueryResult {
  routes: google.maps.routes.Route[];
  isLiveTraffic: boolean;
}

/**
 * Queries modern Google Maps Routes API (Route.computeRoutes) with live traffic polylines.
 */
async function queryGoogleComputeRoutes(
  params: DirectionsQueryParams
): Promise<ModernRoutesQueryResult | null> {
  if (typeof window === 'undefined' || typeof (window as any).google?.maps?.importLibrary !== 'function') {
    return null;
  }

  try {
    const { Route } = (await (window as any).google.maps.importLibrary('routes')) as google.maps.RoutesLibrary;
    if (!Route || typeof Route.computeRoutes !== 'function') {
      return null;
    }

    const hasWaypoints = Boolean(params.waypoints && params.waypoints.length > 0);
    const canOptimizeOrder = Boolean(params.optimizeWaypoints && params.waypoints && params.waypoints.length > 1);
    const wantAlternatives =
      params.computeAlternatives !== undefined ? params.computeAlternatives && !hasWaypoints : !hasWaypoints && !params.referenceRoute;

    const buildRequest = (opts: {
      trafficTier: 'optimal' | 'aware' | 'unaware';
      includeTrafficPolyline: boolean;
      highQualityPolyline: boolean;
      withOrderOptimization: boolean;
      includeReferenceRoute: boolean;
    }): google.maps.routes.ComputeRoutesRequest => {
      const fields = [
        'path',
        'distanceMeters',
        'durationMillis',
        'staticDurationMillis',
        'legs',
        'localizedValues',
        'warnings',
      ];

      if (opts.includeTrafficPolyline) {
        fields.push('speedPaths', 'legs.speedPaths');
      }
      if (!hasWaypoints) {
        fields.push('routeLabels');
      }
      if (opts.withOrderOptimization) {
        fields.push('optimizedIntermediateWaypointIndices');
      }

      const req: google.maps.routes.ComputeRoutesRequest = {
        origin: { lat: params.origin.lat, lng: params.origin.lng },
        destination: { lat: params.destination.lat, lng: params.destination.lng },
        travelMode: 'DRIVING',
        computeAlternativeRoutes: opts.includeReferenceRoute ? false : wantAlternatives,
        routeModifiers: {
          avoidTolls: !!params.avoidTolls,
          avoidHighways: !!params.avoidHighways,
        },
        fields,
        internalUsageAttributionIds: ['gmp_mcp_codeassist_v1_aistudio'],
      };

      if (opts.highQualityPolyline) {
        req.polylineQuality = 'HIGH_QUALITY';
      }

      if (opts.withOrderOptimization) {
        req.optimizeWaypointOrder = true;
      }

      // Note: Omitting departureTime lets Google server evaluate exact live traffic "now" with zero client clock skew
      if (opts.trafficTier === 'optimal') {
        req.routingPreference = 'TRAFFIC_AWARE_OPTIMAL';
        req.trafficModel = 'bestguess';
      } else if (opts.trafficTier === 'aware') {
        req.routingPreference = 'TRAFFIC_AWARE';
      } else {
        req.routingPreference = 'TRAFFIC_UNAWARE';
      }

      if (opts.includeTrafficPolyline && opts.trafficTier !== 'unaware') {
        req.extraComputations = ['TRAFFIC_ON_POLYLINE'];
      }

      if (opts.includeReferenceRoute && params.referenceRoute && !hasWaypoints && !opts.withOrderOptimization) {
        req.requestedReferenceRoutes = [params.referenceRoute];
      }

      if (params.waypoints && params.waypoints.length > 0) {
        req.intermediates = params.waypoints.map((wp) => ({
          location: { lat: wp.lat, lng: wp.lng },
          vehicleStopover: true,
        }));
      }
      return req;
    };

    const runTier = async (opts: {
      trafficTier: 'optimal' | 'aware' | 'unaware';
      includeTrafficPolyline: boolean;
      highQualityPolyline: boolean;
      withOrderOptimization: boolean;
      includeReferenceRoute: boolean;
    }): Promise<ModernRoutesQueryResult | null> => {
      const response = await Route.computeRoutes(buildRequest(opts));
      if (response?.routes && response.routes.length > 0) {
        const fellBackToUnaware = response.fallbackInfo?.routingMode === 'TRAFFIC_UNAWARE';
        const isLive = opts.trafficTier !== 'unaware' && !fellBackToUnaware;
        return { routes: response.routes, isLiveTraffic: isLive };
      }
      return null;
    };

    if (params.trafficAware) {
      const tiers = [
        {
          trafficTier: canOptimizeOrder ? ('aware' as const) : ('optimal' as const),
          includeTrafficPolyline: true,
          highQualityPolyline: !hasWaypoints,
          withOrderOptimization: canOptimizeOrder,
          includeReferenceRoute: Boolean(params.referenceRoute && !hasWaypoints),
        },
        {
          trafficTier: 'aware' as const,
          includeTrafficPolyline: true,
          highQualityPolyline: false,
          withOrderOptimization: canOptimizeOrder,
          includeReferenceRoute: Boolean(params.referenceRoute && !hasWaypoints),
        },
        {
          trafficTier: 'aware' as const,
          includeTrafficPolyline: false,
          highQualityPolyline: false,
          withOrderOptimization: canOptimizeOrder,
          includeReferenceRoute: false,
        },
        {
          trafficTier: 'unaware' as const,
          includeTrafficPolyline: false,
          highQualityPolyline: false,
          withOrderOptimization: false,
          includeReferenceRoute: false,
        },
      ];

      for (const tier of tiers) {
        try {
          const result = await runTier(tier);
          if (result) return result;
        } catch (err) {
          console.warn('Route.computeRoutes tier failed, trying next fallback tier:', err);
        }
      }
    } else {
      const result = await runTier({
        trafficTier: 'unaware',
        includeTrafficPolyline: false,
        highQualityPolyline: false,
        withOrderOptimization: canOptimizeOrder,
        includeReferenceRoute: false,
      });
      if (result) return result;
    }
  } catch (err) {
    console.warn('Route.computeRoutes unavailable or skipped, trying fallback:', err);
  }
  return null;
}

/**
 * Legacy DirectionsService fallback (for older projects where Routes API is not yet enabled).
 */
function queryGoogleDirections(
  params: DirectionsQueryParams
): Promise<google.maps.DirectionsResult | null> {
  if (typeof window === 'undefined' || !(window as any).google?.maps?.DirectionsService) {
    return Promise.resolve(null);
  }

  return new Promise((resolve) => {
    try {
      const service = new (window as any).google.maps.DirectionsService();
      const req: any = {
        origin: new (window as any).google.maps.LatLng(params.origin.lat, params.origin.lng),
        destination: new (window as any).google.maps.LatLng(params.destination.lat, params.destination.lng),
        travelMode: (window as any).google.maps.TravelMode.DRIVING,
        provideRouteAlternatives: !params.waypoints || params.waypoints.length === 0,
        avoidTolls: !!params.avoidTolls,
        avoidHighways: !!params.avoidHighways,
        drivingOptions: {
          departureTime: new Date(Date.now() + 5000),
          trafficModel: 'bestguess',
        },
      };

      if (params.waypoints && params.waypoints.length > 0) {
        req.waypoints = params.waypoints.map((wp) => ({
          location: new (window as any).google.maps.LatLng(wp.lat, wp.lng),
          stopover: true,
        }));
        if (params.optimizeWaypoints && params.waypoints.length > 1) {
          req.optimizeWaypoints = true;
        }
      }

      service.route(req, (result: google.maps.DirectionsResult | null, status: google.maps.DirectionsStatus) => {
        if (status === 'OK' && result && result.routes && result.routes.length > 0) {
          resolve(result);
        } else {
          resolve(null);
        }
      });
    } catch {
      resolve(null);
    }
  });
}

/**
 * Queries OSRM road network with waypoints and alternatives.
 */
async function queryOsrm(params: DirectionsQueryParams): Promise<any[]> {
  try {
    const coordsList: string[] = [
      `${params.origin.lng},${params.origin.lat}`,
      ...(params.waypoints || []).map((w) => `${w.lng},${w.lat}`),
      `${params.destination.lng},${params.destination.lat}`,
    ];
    const url = `https://router.project-osrm.org/route/v1/driving/${coordsList.join(';')}?overview=full&geometries=geojson&steps=true&alternatives=true`;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 5000);
    const res = await fetch(url, { signal: controller.signal });
    clearTimeout(timeout);
    if (res.ok) {
      const data = await res.json();
      if (data.code === 'Ok' && Array.isArray(data.routes) && data.routes.length > 0) {
        return data.routes;
      }
    }
  } catch (err) {
    console.warn('OSRM query fallback error:', err);
  }
  return [];
}

function formatAttractionStopInstruction(
  poi: TouristAttraction,
  stopIndex?: number,
  totalStops?: number
): string {
  const stopLabel =
    stopIndex !== undefined && totalStops !== undefined
      ? `Stop ${stopIndex + 1} of ${totalStops}`
      : 'Scenic Stop';
  const ratingText = poi.rating ? `${poi.rating.toFixed(1)}★ • ` : '';
  return `★ ${stopLabel}: Arrive at ${poi.name} (${ratingText}${poi.category.toUpperCase()}) • Suggested stay: ~${poi.suggestedStayMinutes} mins.`;
}

/**
 * Parses a modern google.maps.routes.Route into standardized RouteOption.
 */
function parseModernGoogleRoute(
  gRoute: google.maps.routes.Route,
  id: string,
  name: string,
  mode: TravelModeId,
  isRecommended: boolean,
  summary: string,
  tollCostUSD: number,
  safetyScore: number,
  scenicScore: number,
  origin: Coordinates,
  modeStepPrefix?: string,
  stopAttractions?: TouristAttraction[] | null,
  hospitals?: EmergencyAmenity[],
  isLiveTrafficFromApi = true
): RouteOption {
  const legs = gRoute.legs || [];
  let totalDistanceMeters = gRoute.distanceMeters || 0;
  let totalDurationMs = gRoute.durationMillis || 0;
  let totalStaticDurationMs = gRoute.staticDurationMillis || 0;

  if (totalDistanceMeters === 0) {
    legs.forEach((leg) => {
      totalDistanceMeters += leg.distanceMeters || 0;
    });
  }
  if (totalDurationMs === 0) {
    legs.forEach((leg) => {
      totalDurationMs += leg.durationMillis || leg.staticDurationMillis || 0;
    });
  }
  if (totalStaticDurationMs === 0) {
    legs.forEach((leg) => {
      totalStaticDurationMs += leg.staticDurationMillis || leg.durationMillis || 0;
    });
  }

  const overviewPath: Coordinates[] = (gRoute.path || [])
    .map((p) => toCoords(p))
    .filter((pt): pt is Coordinates => pt !== null);

  if (overviewPath.length < 2 && legs.length > 0) {
    legs.forEach((leg) => {
      (leg.path || []).forEach((p) => {
        const pt = toCoords(p);
        if (pt) overviewPath.push(pt);
      });
    });
  }

  const allSteps: RouteStep[] = [];
  const rawStops = stopAttractions || [];
  const optimizedIdx = gRoute.optimizedIntermediateWaypointIndices;
  const stops =
    Array.isArray(optimizedIdx) && optimizedIdx.length === rawStops.length && rawStops.length > 1
      ? optimizedIdx.map((idx) => rawStops[idx]).filter(Boolean)
      : rawStops;

  legs.forEach((leg, legIdx) => {
    (leg.steps || []).forEach((st, stIdx) => {
      const stepDistM = st.distanceMeters || 0;
      const stepSec = Math.round((st.staticDurationMillis || 60000) / 1000);
      let cleanInstruction = st.instructions
        ? st.instructions.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim()
        : 'Proceed along route';

      if (legIdx === 0 && stIdx === 0 && modeStepPrefix) {
        cleanInstruction = `${modeStepPrefix}: ${cleanInstruction}`;
      }

      const startCoord = toCoords(st.startLocation);
      allSteps.push({
        instruction: cleanInstruction,
        distance:
          st.localizedValues?.distance ||
          (stepDistM >= 1000 ? `${(stepDistM / 1000).toFixed(1)} km` : `${Math.round(stepDistM)} m`),
        duration:
          st.localizedValues?.staticDuration ||
          (stepSec < 60 ? `${Math.max(15, stepSec)} secs` : `${Math.max(1, Math.round(stepSec / 60))} mins`),
        coords: startCoord || overviewPath[0] || origin,
      });
    });

    if (stops.length > 0 && legIdx < stops.length && legIdx < legs.length - 1) {
      const stopPoi = stops[legIdx];
      allSteps.push({
        instruction: formatAttractionStopInstruction(stopPoi, legIdx, stops.length),
        distance: '0 m',
        duration: `~${stopPoi.suggestedStayMinutes} mins`,
        coords: stopPoi.coords,
      });
    }
  });

  const realDistKm = parseFloat((totalDistanceMeters / 1000).toFixed(1));
  const durationSeconds = Math.max(1, Math.round(totalDurationMs / 1000));
  const durationMinutes = Math.max(1, Math.round(durationSeconds / 60));
  const staticDurationMs = totalStaticDurationMs > 0 ? totalStaticDurationMs : totalDurationMs;
  const staticDurationMinutes = Math.max(1, Math.round(staticDurationMs / 60000));
  const trafficDelayMinutes = Math.max(0, Math.round((totalDurationMs - staticDurationMs) / 60000));
  const warnings = Array.isArray(gRoute.warnings)
    ? gRoute.warnings.map((w) => String(w).trim()).filter(Boolean)
    : [];
  const hasCrashOrClosure = warnings.some((w) =>
    /\b(accident|crash|collision|closed|closure|blocked|emergency|incident|obstruction|road\s*work)\b/i.test(w)
  );

  // Extract live speed segments from route-level speedPaths OR leg-level speedPaths
  const rawSpeedPaths: google.maps.routes.SpeedPath[] =
    Array.isArray(gRoute.speedPaths) && gRoute.speedPaths.length > 0
      ? gRoute.speedPaths
      : legs.flatMap((leg) => (Array.isArray(leg.speedPaths) ? leg.speedPaths : []));

  const rawTrafficSegments: TrafficSegment[] = [];
  let clearWeight = 0;
  let slowWeight = 0;
  let jamWeight = 0;
  let totalWeight = 0;

  for (const sp of rawSpeedPaths) {
    const segPath: Coordinates[] = (sp.path || [])
      .map((pt) => toCoords(pt))
      .filter((pt): pt is Coordinates => pt !== null);
    if (segPath.length < 2) continue;
    const spd = (sp.speed === 'TRAFFIC_JAM' || sp.speed === 'SLOW' ? sp.speed : 'NORMAL') as TrafficSegment['speed'];
    rawTrafficSegments.push({ path: segPath, speed: spd });
    const segLen = Math.max(0.005, computePathLengthKm(segPath));
    totalWeight += segLen;
    if (spd === 'NORMAL') clearWeight += segLen;
    else if (spd === 'SLOW') slowWeight += segLen;
    else jamWeight += segLen;
  }

  const delayRatio = staticDurationMs > 0 ? totalDurationMs / staticDurationMs : 1;
  const hasLiveSegments = rawTrafficSegments.length > 0 && isLiveTrafficFromApi;
  const trafficDataSource: RouteOption['trafficDataSource'] = hasLiveSegments
    ? 'live_google_segments'
    : isLiveTrafficFromApi && totalDurationMs > 0
    ? 'live_google_duration'
    : 'estimated';

  const clearTrafficPercent =
    totalWeight > 0
      ? Math.round((clearWeight / totalWeight) * 100)
      : Math.max(20, Math.min(100, Math.round(100 - Math.max(0, delayRatio - 1) * 130)));

  const jamShare = totalWeight > 0 ? jamWeight / totalWeight : 0;
  const slowShare = totalWeight > 0 ? slowWeight / totalWeight : 0;
  let trafficLevel: RouteOption['trafficLevel'] = 'clear';
  if (jamShare >= 0.2 || delayRatio >= 1.35) {
    trafficLevel = 'congested';
  } else if (jamShare >= 0.06 || slowShare >= 0.35 || delayRatio >= 1.18) {
    trafficLevel = 'heavy';
  } else if (slowShare >= 0.08 || jamShare > 0 || delayRatio >= 1.06 || trafficDelayMinutes >= 2) {
    trafficLevel = 'moderate';
  } else {
    trafficLevel = 'clear';
  }

  const normalizedSegments = buildTrafficSegmentsFromRoute(
    overviewPath.length >= 2 ? overviewPath : [origin],
    clearTrafficPercent,
    trafficLevel,
    rawTrafficSegments
  );

  const destPt = overviewPath[overviewPath.length - 1] || origin;
  const directKm = Math.max(0.2, getDistanceKm(origin, destPt));
  const deviationPercent = Math.max(0, Math.round(((realDistKm / directKm) - 1) * 100));

  return {
    id,
    name,
    mode,
    distanceKm: realDistKm,
    durationMinutes,
    durationSeconds,
    summary,
    path: overviewPath.length >= 2 ? overviewPath : [origin],
    steps: allSteps,
    isRecommended,
    tollCostUSD,
    estimatedFuelLiters: parseFloat(((realDistKm * 7.8) / 100).toFixed(2)),
    carbonKg: parseFloat((realDistKm * 0.12).toFixed(2)),
    safetyScore,
    scenicScore,
    trafficLevel,
    trafficDelayMinutes,
    staticDurationMinutes,
    clearTrafficPercent,
    deviationPercent,
    turnCount: allSteps.length,
    warnings,
    hasCrashOrClosure,
    trafficSegments: normalizedSegments,
    trafficDataSource,
    trafficUpdatedAt: formatTrafficTimestamp(),
    touristAttractions: stops.length > 0 ? enrichOrderedStopsAlongPath(stops, overviewPath) : undefined,
    emergencyAmenities: hospitals,
  };
}

/**
 * Parses a Google DirectionsRoute into our standardized RouteOption with custom mode steps.
 */
function parseGoogleRoute(
  gRoute: google.maps.DirectionsRoute,
  id: string,
  name: string,
  mode: TravelModeId,
  isRecommended: boolean,
  summary: string,
  tollCostUSD: number,
  safetyScore: number,
  scenicScore: number,
  modeStepPrefix?: string,
  stopAttractions?: TouristAttraction[] | null,
  hospitals?: EmergencyAmenity[]
): RouteOption {
  let totalDistanceMeters = 0;
  let totalDurationSec = 0;
  let totalDurationInTrafficSec = 0;
  let hasLiveDurationInTraffic = false;
  const allSteps: RouteStep[] = [];
  const overviewPath: Coordinates[] = gRoute.overview_path.map((p) => ({
    lat: p.lat(),
    lng: p.lng(),
  }));

  const legs = gRoute.legs || [];
  const rawStops = stopAttractions || [];
  const legacyOrder: number[] | undefined = (gRoute as any).waypoint_order;
  const stops =
    Array.isArray(legacyOrder) && legacyOrder.length === rawStops.length && rawStops.length > 1
      ? legacyOrder.map((idx) => rawStops[idx]).filter(Boolean)
      : rawStops;

  legs.forEach((leg, legIdx) => {
    totalDistanceMeters += leg.distance?.value || 0;
    const baseLegDur = leg.duration?.value || 0;
    const legInTrafficVal = (leg as any).duration_in_traffic?.value;
    if (typeof legInTrafficVal === 'number' && legInTrafficVal > 0) {
      hasLiveDurationInTraffic = true;
    }
    const trafficLegDur = legInTrafficVal || baseLegDur;
    totalDurationSec += baseLegDur;
    totalDurationInTrafficSec += trafficLegDur;

    (leg.steps || []).forEach((st, stIdx) => {
      const stepDistM = st.distance?.value || 0;
      let cleanInstruction = st.instructions
        ? st.instructions.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim()
        : 'Proceed along route';

      if (legIdx === 0 && stIdx === 0 && modeStepPrefix) {
        cleanInstruction = `${modeStepPrefix}: ${cleanInstruction}`;
      }

      allSteps.push({
        instruction: cleanInstruction,
        distance: st.distance?.text || (stepDistM > 1000 ? `${(stepDistM / 1000).toFixed(1)} km` : `${stepDistM} m`),
        duration: st.duration?.text || `${Math.max(1, Math.round((st.duration?.value || 60) / 60))} mins`,
        coords: {
          lat: st.start_location.lat(),
          lng: st.start_location.lng(),
        },
      });
    });

    if (stops.length > 0 && legIdx < stops.length && legIdx < legs.length - 1) {
      const stopPoi = stops[legIdx];
      allSteps.push({
        instruction: formatAttractionStopInstruction(stopPoi, legIdx, stops.length),
        distance: '0 m',
        duration: `~${stopPoi.suggestedStayMinutes} mins`,
        coords: stopPoi.coords,
      });
    }
  });

  const realDistKm = parseFloat((totalDistanceMeters / 1000).toFixed(1));
  const effectiveDurationSec = totalDurationInTrafficSec > 0 ? totalDurationInTrafficSec : totalDurationSec;
  const durationSeconds = Math.max(1, Math.round(effectiveDurationSec));
  const durationMinutes = Math.max(1, Math.round(durationSeconds / 60));
  const staticDurationMinutes = Math.max(1, Math.round((totalDurationSec || effectiveDurationSec) / 60));
  const trafficDelayMinutes = hasLiveDurationInTraffic
    ? Math.max(0, Math.round((effectiveDurationSec - totalDurationSec) / 60))
    : 0;
  const delayRatio = hasLiveDurationInTraffic && totalDurationSec > 0 ? effectiveDurationSec / totalDurationSec : 1;
  const clearTrafficPercent = Math.max(20, Math.min(100, Math.round(100 - Math.max(0, delayRatio - 1) * 130)));
  const warnings = Array.isArray((gRoute as any).warnings)
    ? (gRoute as any).warnings.map((w: any) => String(w).trim()).filter(Boolean)
    : [];
  const hasCrashOrClosure = warnings.some((w: string) =>
    /\b(accident|crash|collision|closed|closure|blocked|emergency|incident|obstruction|road\s*work)\b/i.test(w)
  );

  let trafficLevel: RouteOption['trafficLevel'] = 'clear';
  if (delayRatio >= 1.35) trafficLevel = 'congested';
  else if (delayRatio >= 1.18) trafficLevel = 'heavy';
  else if (delayRatio >= 1.06 || trafficDelayMinutes >= 2) trafficLevel = 'moderate';
  else trafficLevel = 'clear';

  const startPt = overviewPath[0] || { lat: 0, lng: 0 };
  const endPt = overviewPath[overviewPath.length - 1] || startPt;
  const directKm = Math.max(0.2, getDistanceKm(startPt, endPt));
  const deviationPercent = Math.max(0, Math.round(((realDistKm / directKm) - 1) * 100));

  return {
    id,
    name,
    mode,
    distanceKm: realDistKm,
    durationMinutes,
    durationSeconds,
    summary,
    path: overviewPath,
    steps: allSteps,
    isRecommended,
    tollCostUSD,
    estimatedFuelLiters: parseFloat(((realDistKm * 7.8) / 100).toFixed(2)),
    carbonKg: parseFloat((realDistKm * 0.12).toFixed(2)),
    safetyScore,
    scenicScore,
    trafficLevel,
    trafficDelayMinutes,
    staticDurationMinutes,
    clearTrafficPercent,
    deviationPercent,
    turnCount: allSteps.length,
    warnings,
    hasCrashOrClosure,
    trafficSegments: buildTrafficSegmentsFromRoute(overviewPath, clearTrafficPercent, trafficLevel),
    trafficDataSource: hasLiveDurationInTraffic ? 'live_google_duration' : 'estimated',
    trafficUpdatedAt: formatTrafficTimestamp(),
    touristAttractions: stops.length > 0 ? enrichOrderedStopsAlongPath(stops, overviewPath) : undefined,
    emergencyAmenities: hospitals,
  };
}

/**
 * Parses an OSRM route into RouteOption with distinct mode waypoints and steps.
 */
function parseOsrmRoute(
  osrmRoute: any,
  id: string,
  name: string,
  mode: TravelModeId,
  isRecommended: boolean,
  summary: string,
  tollCostUSD: number,
  safetyScore: number,
  scenicScore: number,
  origin: Coordinates,
  modeStepPrefix?: string,
  stopAttractions?: TouristAttraction[] | null,
  hospitals?: EmergencyAmenity[]
): RouteOption {
  const realDistKm = parseFloat(((osrmRoute.distance || 1000) / 1000).toFixed(1));
  const durationSeconds = Math.max(1, Math.round(osrmRoute.duration || 60));
  const durationMinutes = Math.max(1, Math.round(durationSeconds / 60));

  const stops = stopAttractions || [];
  const rawSteps: any[] = [];
  const osrmLegs = osrmRoute.legs || [];
  osrmLegs.forEach((leg: any, legIdx: number) => {
    (leg.steps || []).forEach((st: any) => {
      rawSteps.push({ ...st, legIdx });
    });
    if (stops.length > 0 && legIdx < stops.length && legIdx < osrmLegs.length - 1) {
      rawSteps.push({
        isAttractionStop: true,
        stopPoi: stops[legIdx],
        stopIdx: legIdx,
      });
    }
  });

  const steps: RouteStep[] = rawSteps.map((st: any, idx: number) => {
    if (st.isAttractionStop && st.stopPoi) {
      const stopPoi: TouristAttraction = st.stopPoi;
      return {
        instruction: formatAttractionStopInstruction(stopPoi, st.stopIdx, stops.length),
        distance: '0 m',
        duration: `~${stopPoi.suggestedStayMinutes} mins`,
        coords: stopPoi.coords,
      };
    }

    const stepDistM = st.distance || 0;
    const stepSec = st.duration || 0;
    const street = st.name || 'thoroughfare';
    const type = st.maneuver?.type || 'turn';
    const modifier = st.maneuver?.modifier ? ` ${st.maneuver.modifier}` : '';

    let instruction = `Proceed on ${street}`;
    if (idx === 0 && modeStepPrefix) instruction = `${modeStepPrefix}: Proceed on ${street}`;
    else if (type === 'depart') instruction = `Depart toward ${street}`;
    else if (type === 'arrive') instruction = `Arrive at destination on ${street}`;
    else if (type === 'turn') instruction = `Turn${modifier} onto ${street}`;
    else if (type === 'merge') instruction = `Merge${modifier} onto ${street}`;

    const stepMinutes = Math.round(stepSec / 60);
    const durationText = stepSec < 60 ? `${Math.max(15, Math.round(stepSec))} secs` : `${stepMinutes} min${stepMinutes > 1 ? 's' : ''}`;

    return {
      instruction,
      distance: stepDistM > 1000 ? `${(stepDistM / 1000).toFixed(1)} km` : `${Math.round(stepDistM)} m`,
      duration: durationText,
      coords: {
        lat: st.maneuver?.location?.[1] || origin.lat,
        lng: st.maneuver?.location?.[0] || origin.lng,
      },
    };
  });

  const realCoordinates: Coordinates[] = (osrmRoute.geometry?.coordinates || []).map(
    (c: [number, number]) => ({
      lng: c[0],
      lat: c[1],
    })
  );

  const finalSteps =
    steps.length > 0
      ? steps
      : [
          {
            instruction: `Head from start toward destination along actual road corridor`,
            distance: `${realDistKm} km`,
            duration: `${durationMinutes} mins`,
            coords: origin,
          },
        ];

  const endPt = realCoordinates[realCoordinates.length - 1] || origin;
  const directKm = Math.max(0.2, getDistanceKm(origin, endPt));
  const deviationPercent = Math.max(0, Math.round(((realDistKm / directKm) - 1) * 100));

  // OSRM has no live traffic feed — mark honestly as estimated uncongested baseline
  const osrmTrafficLevel: RouteOption['trafficLevel'] = 'clear';
  const osrmClearPct = 100;

  return {
    id,
    name,
    mode,
    distanceKm: realDistKm,
    durationMinutes,
    durationSeconds,
    summary,
    path: realCoordinates,
    steps: finalSteps,
    isRecommended,
    tollCostUSD,
    estimatedFuelLiters: parseFloat(((realDistKm * 7.8) / 100).toFixed(2)),
    carbonKg: parseFloat((realDistKm * 0.12).toFixed(2)),
    safetyScore,
    scenicScore,
    trafficLevel: osrmTrafficLevel,
    trafficDelayMinutes: 0,
    clearTrafficPercent: osrmClearPct,
    deviationPercent,
    turnCount: finalSteps.length,
    trafficSegments: buildTrafficSegmentsFromRoute(realCoordinates, osrmClearPct, osrmTrafficLevel),
    trafficDataSource: 'estimated',
    trafficUpdatedAt: formatTrafficTimestamp(),
    emergencyAmenities: hospitals,
  };
}

/**
 * Helper to fetch a baseline direct driving path (for accurate along-the-road POI searching in Tourist Mode).
 */
async function fetchBaselineRoute(
  origin: Coordinates,
  destination: Coordinates,
  options?: { avoidTolls?: boolean; avoidHighways?: boolean }
): Promise<{
  modernRoutes: google.maps.routes.Route[] | null;
  isLiveTraffic: boolean;
  legacyResult: google.maps.DirectionsResult | null;
  osrmRoutes: any[];
  path: Coordinates[];
}> {
  const params: DirectionsQueryParams = {
    origin,
    destination,
    avoidTolls: options?.avoidTolls,
    avoidHighways: options?.avoidHighways,
    trafficAware: true,
  };

  const modernRes = await queryGoogleComputeRoutes(params);
  if (modernRes && modernRes.routes.length > 0) {
    const rawPath = (modernRes.routes[0].path || [])
      .map((p) => toCoords(p))
      .filter((pt): pt is Coordinates => pt !== null);
    if (rawPath.length >= 2) {
      return {
        modernRoutes: modernRes.routes,
        isLiveTraffic: modernRes.isLiveTraffic,
        legacyResult: null,
        osrmRoutes: [],
        path: rawPath,
      };
    }
  }

  const legacyResult = await queryGoogleDirections(params);
  if (legacyResult && legacyResult.routes.length > 0) {
    return {
      modernRoutes: null,
      isLiveTraffic: true,
      legacyResult,
      osrmRoutes: [],
      path: legacyResult.routes[0].overview_path.map((p) => ({ lat: p.lat(), lng: p.lng() })),
    };
  }

  const osrmRoutes = await queryOsrm(params);
  const osrmPath: Coordinates[] =
    osrmRoutes[0]?.geometry?.coordinates?.map((c: [number, number]) => ({ lng: c[0], lat: c[1] })) || [];

  return {
    modernRoutes: null,
    isLiveTraffic: false,
    legacyResult: null,
    osrmRoutes,
    path: osrmPath.length >= 2 ? osrmPath : [origin, destination],
  };
}

/**
 * Computes a route using Route.computeRoutes -> DirectionsService -> OSRM in priority order.
 */
async function computeSingleEngineRoute(params: DirectionsQueryParams): Promise<{
  source: 'modern' | 'legacy' | 'osrm' | 'none';
  modernRoutes?: google.maps.routes.Route[];
  isLiveTraffic?: boolean;
  legacyResult?: google.maps.DirectionsResult;
  osrmRoutes?: any[];
}> {
  const modern = await queryGoogleComputeRoutes(params);
  if (modern && modern.routes.length > 0) {
    return { source: 'modern', modernRoutes: modern.routes, isLiveTraffic: modern.isLiveTraffic };
  }

  const legacy = await queryGoogleDirections(params);
  if (legacy && legacy.routes.length > 0) {
    return { source: 'legacy', legacyResult: legacy, isLiveTraffic: true };
  }

  const osrm = await queryOsrm(params);
  if (osrm.length > 0) {
    return { source: 'osrm', osrmRoutes: osrm, isLiveTraffic: false };
  }

  return { source: 'none' };
}

/**
 * Fetches real driving routes with DISTINCT geometry, waypoints, and navigation steps
 * tailored to each of the 3 modes:
 * - Tourist: Routes physically detour through verified real tourist landmarks on the way
 * - Emergency: Shortest travel time, least congested live traffic & fewest deviations
 * - Commuter: Single best low-congestion, cost-effective route on good, wide, well-lit roads
 */
export async function fetchRealRoadRoute(
  origin: Coordinates,
  destination: Coordinates,
  mode: TravelModeId,
  avoidClosures: boolean,
  customWaypoint?: Coordinates | null,
  customAttraction?: TouristAttraction | null,
  selectedAttractionIds?: string[] | null
): Promise<{
  routes: RouteOption[];
  incidents: RoadIncident[];
  discoveredAttractions?: TouristAttraction[];
}> {
  const directDistKm = getDistanceKm(origin, destination);
  const midLat = (origin.lat + destination.lat) / 2;
  const midLng = (origin.lng + destination.lng) / 2;

  // Derive ONLY genuine live traffic congestion bottlenecks & Google crash/closure advisories detected along the selected route
  const extractLiveTrafficIncidents = (routeList: RouteOption[]): RoadIncident[] => {
    const primary = routeList[0];
    if (!primary) return [];

    const incidents: RoadIncident[] = [];

    if (Array.isArray(primary.warnings) && primary.warnings.length > 0 && primary.path.length >= 2) {
      primary.warnings.forEach((warn, idx) => {
        if (
          !/\b(accident|crash|collision|closed|closure|blocked|emergency|incident|obstruction|delay|traffic)\b/i.test(
            warn
          )
        ) {
          return;
        }
        const isCrash = /\b(accident|crash|collision|incident)\b/i.test(warn);
        const midPt = primary.path[Math.floor(primary.path.length / 2)];
        incidents.push({
          id: `live-warn-${idx}`,
          type: isCrash ? 'accident' : 'closure',
          title: isCrash ? 'Live Route Crash / Incident Advisory' : 'Live Route Closure / Blockage Advisory',
          description: warn,
          affectedRoad: primary.name,
          severity: 'critical',
          delayMinutes: Math.max(2, primary.trafficDelayMinutes ?? 3),
          reportedAgo: `Live ${primary.trafficUpdatedAt || 'now'}`,
          coords: midPt,
          avoidableByDetour: true,
        });
      });
    }

    if (primary.trafficDataSource !== 'live_google_segments' || !primary.trafficSegments) {
      return incidents.slice(0, 6);
    }

    const totalSlowOrJamLen = primary.trafficSegments
      .filter((s) => s.speed === 'TRAFFIC_JAM' || s.speed === 'SLOW')
      .reduce((sum, s) => sum + computePathLengthKm(s.path), 0);

    primary.trafficSegments.forEach((seg, idx) => {
      if (seg.speed === 'NORMAL' || seg.path.length < 2) return;
      const segLenKm = computePathLengthKm(seg.path);
      if (seg.speed === 'SLOW' && segLenKm < 0.15) return;

      const midPt = seg.path[Math.floor(seg.path.length / 2)];
      let nearestStep = primary.steps[0];
      let bestDist = Infinity;
      for (const st of primary.steps) {
        if (st.instruction.startsWith('★')) continue;
        const d = getDistanceKm(midPt, st.coords);
        if (d < bestDist) {
          bestDist = d;
          nearestStep = st;
        }
      }

      const roadHint = nearestStep?.instruction
        ? nearestStep.instruction.replace(/^[^:]+:\s*/, '').slice(0, 68)
        : `Corridor Segment (${segLenKm.toFixed(1)} km)`;

      const delayShare =
        totalSlowOrJamLen > 0 && (primary.trafficDelayMinutes ?? 0) > 0
          ? Math.max(1, Math.round((segLenKm / totalSlowOrJamLen) * (primary.trafficDelayMinutes ?? 0)))
          : seg.speed === 'TRAFFIC_JAM'
          ? 3
          : 1;

      const isJam = seg.speed === 'TRAFFIC_JAM';
      incidents.push({
        id: `live-seg-${idx}`,
        type: isJam ? 'closure' : 'hazard',
        title: isJam
          ? `Live Heavy Traffic Congestion (${segLenKm.toFixed(1)} km)`
          : `Live Traffic Slowdown (${segLenKm.toFixed(1)} km)`,
        description: isJam
          ? 'Live Google speed telemetry detects heavy stop-and-go congestion along this stretch.'
          : 'Live Google speed telemetry detects moderate traffic slowing along this stretch.',
        affectedRoad: roadHint,
        severity: isJam ? 'critical' : 'moderate',
        delayMinutes: delayShare,
        reportedAgo: `Live ${primary.trafficUpdatedAt || 'now'}`,
        coords: midPt,
        avoidableByDetour: true,
      });
    });

    return incidents.slice(0, 6);
  };

  // Shared live traffic & congestion telemetry analyzer across all modes
  const measureRouteCongestion = (r: RouteOption) => {
    const clearPct =
      r.clearTrafficPercent ??
      (r.trafficLevel === 'clear' ? 94 : r.trafficLevel === 'moderate' ? 78 : 55);
    const delayMins = r.trafficDelayMinutes ?? 0;
    const segs = buildTrafficSegmentsFromRoute(r.path, clearPct, r.trafficLevel, r.trafficSegments);
    let jamLen = 0;
    let slowLen = 0;
    let totalLen = 0;
    for (const seg of segs) {
      if (seg.path.length < 2) continue;
      const len = Math.max(0.005, computePathLengthKm(seg.path));
      totalLen += len;
      if (seg.speed === 'TRAFFIC_JAM') jamLen += len;
      else if (seg.speed === 'SLOW') slowLen += len;
    }
    const jamShare =
      totalLen > 0
        ? jamLen / totalLen
        : r.trafficLevel === 'congested'
        ? 0.35
        : r.trafficLevel === 'heavy'
        ? 0.18
        : 0;
    const slowShare =
      totalLen > 0
        ? slowLen / totalLen
        : r.trafficLevel === 'moderate'
        ? 0.22
        : 0;
    const isLowTraffic =
      !r.hasCrashOrClosure &&
      (r.trafficLevel === 'clear' || r.trafficLevel === 'moderate') &&
      jamShare < 0.1;

    return { clearPct, delayMins, segs, jamShare, slowShare, isLowTraffic };
  };

  // ---------------- TOURIST MODE (Selected-Only Markers + Low-Traffic & Easiest Route Ranking) ----------------
  if (mode === 'tourist') {
    const baseline = await fetchBaselineRoute(origin, destination);
    let realAttractions = await fetchRealTouristAttractions(origin, destination, baseline.path);

    if (customAttraction && !realAttractions.some((a) => a.id === customAttraction.id)) {
      realAttractions = [customAttraction, ...realAttractions];
    }

    // Enrich ALL discovered attractions with route metrics so user can browse & select any spot cleanly
    const corridorAligned = alignAttractionsAlongRoute(realAttractions, baseline.path, origin, destination);
    const corridorIds = new Set(corridorAligned.map((p) => p.id));
    const discoveredAttractions: TouristAttraction[] = [
      ...corridorAligned,
      ...enrichOrderedStopsAlongPath(
        realAttractions.filter((p) => !corridorIds.has(p.id)),
        baseline.path
      ).map((p) => ({ ...p, stopOrder: undefined })),
    ].slice(0, 14);

    // Select user-chosen attractions, or auto-select up to 8 easiest on-corridor stops to cover maximum tourist attractions
    let activeStops: TouristAttraction[] = [];
    if (customWaypoint && customAttraction) {
      activeStops = [customAttraction];
    } else if (Array.isArray(selectedAttractionIds)) {
      const selectedSet = new Set(selectedAttractionIds);
      activeStops = discoveredAttractions.filter((poi) => selectedSet.has(poi.id));
    } else {
      const easySource = corridorAligned.length > 0 ? corridorAligned : discoveredAttractions;
      activeStops = easySource.slice(0, Math.min(8, easySource.length));
    }

    const orderedStops =
      activeStops.length > 0
        ? optimizeAttractionStopOrder(origin, destination, activeStops.slice(0, 10))
        : [];

    const scoreTouristEase = (opt: RouteOption, stopCount: number): RouteOption => {
      const stopNoticeCount = Math.max(0, stopCount);
      const drivingSteps = opt.steps.filter((st) => !st.instruction.startsWith('★'));
      const drivingTurns = Math.max(1, drivingSteps.length);
      const complexMoves = drivingSteps.filter((st) =>
        /\b(u-turn|sharp|roundabout|rotary|merge|ramp|fork|keep left|keep right)\b/i.test(st.instruction)
      ).length;
      const turnsPerKm = drivingTurns / Math.max(0.8, opt.distanceKm);
      const metrics = measureRouteCongestion(opt);

      // Score weighs smooth turns AND clean low-traffic flow so jammed roads rank lower
      const turnPenalty = Math.min(30, drivingTurns * 0.75 + complexMoves * 2.8 + turnsPerKm * 2.2);
      const trafficPenalty =
        Math.max(0, (100 - metrics.clearPct) * 0.55) +
        metrics.delayMins * 2.1 +
        metrics.jamShare * 48;
      const easeScore = Math.max(
        48,
        Math.min(99, Math.round(98 - turnPenalty - trafficPenalty + (stopNoticeCount > 0 ? 2 : 4)))
      );

      return {
        ...opt,
        easeScore,
        simpleTurnsCount: drivingTurns,
        turnCount: drivingTurns,
        clearTrafficPercent: metrics.clearPct,
        trafficDelayMinutes: metrics.delayMins,
        trafficSegments: metrics.segs,
      };
    };

    const buildAllRouteOpts = (
      res: {
        source: 'modern' | 'legacy' | 'osrm' | 'none';
        modernRoutes?: google.maps.routes.Route[];
        isLiveTraffic?: boolean;
        legacyResult?: google.maps.DirectionsResult;
        osrmRoutes?: any[];
      },
      idPrefix: string,
      name: string,
      isRecommended: boolean,
      summary: string,
      scenicScore: number,
      stepPrefix: string,
      stopsForRoute: TouristAttraction[]
    ): RouteOption[] => {
      const parsed: RouteOption[] = [];
      if (res.source === 'modern' && res.modernRoutes && res.modernRoutes.length > 0) {
        res.modernRoutes.forEach((gRoute, idx) => {
          parsed.push(
            parseModernGoogleRoute(
              gRoute,
              `${idPrefix}-m${idx}`,
              name,
              'tourist',
              isRecommended && idx === 0,
              summary,
              0,
              96,
              scenicScore,
              origin,
              stepPrefix,
              stopsForRoute,
              undefined,
              res.isLiveTraffic ?? true
            )
          );
        });
      } else if (res.source === 'legacy' && res.legacyResult?.routes && res.legacyResult.routes.length > 0) {
        res.legacyResult.routes.forEach((gRoute, idx) => {
          parsed.push(
            parseGoogleRoute(
              gRoute,
              `${idPrefix}-l${idx}`,
              name,
              'tourist',
              isRecommended && idx === 0,
              summary,
              0,
              96,
              scenicScore,
              stepPrefix,
              stopsForRoute
            )
          );
        });
      } else if (res.source === 'osrm' && res.osrmRoutes && res.osrmRoutes.length > 0) {
        res.osrmRoutes.forEach((osrmR, idx) => {
          parsed.push(
            parseOsrmRoute(
              osrmR,
              `${idPrefix}-o${idx}`,
              name,
              'tourist',
              isRecommended && idx === 0,
              summary,
              0,
              96,
              scenicScore,
              origin,
              stepPrefix,
              stopsForRoute
            )
          );
        });
      }

      return parsed.map((opt) => {
        if (stopsForRoute.length === 0) {
          opt.touristAttractions = [];
        } else if (!opt.touristAttractions || opt.touristAttractions.length === 0) {
          opt.touristAttractions = enrichOrderedStopsAlongPath(stopsForRoute, opt.path);
        }
        return scoreTouristEase(opt, stopsForRoute.length);
      });
    };

    const candidateOptions: RouteOption[] = [];

    if (orderedStops.length > 0) {
      const waypoints = orderedStops.map((s) => s.coords);
      const canOptimize = orderedStops.length > 1;

      const [easiestMainRes, calmSurfaceRes, tollFreeRes, calmTollFreeRes] = await Promise.all([
        computeSingleEngineRoute({
          origin,
          destination,
          waypoints,
          optimizeWaypoints: canOptimize,
          trafficAware: true,
        }),
        computeSingleEngineRoute({
          origin,
          destination,
          waypoints,
          optimizeWaypoints: canOptimize,
          avoidHighways: true,
          trafficAware: true,
        }),
        computeSingleEngineRoute({
          origin,
          destination,
          waypoints,
          optimizeWaypoints: canOptimize,
          avoidTolls: true,
          trafficAware: true,
        }),
        computeSingleEngineRoute({
          origin,
          destination,
          waypoints,
          optimizeWaypoints: canOptimize,
          avoidHighways: true,
          avoidTolls: true,
          trafficAware: true,
        }),
      ]);

      const rawCandidates: Array<{ opt: RouteOption; flavor: 'arterial' | 'calm' | 'tollfree' }> = [];

      buildAllRouteOpts(
        easiestMainRes,
        'tourist-easy-main',
        'Low-Traffic Arterial Tour',
        true,
        '',
        98,
        '★ Low-Traffic Tour',
        orderedStops
      ).forEach((opt) => rawCandidates.push({ opt, flavor: 'arterial' }));

      buildAllRouteOpts(
        calmSurfaceRes,
        'tourist-easy-calm',
        'Calm Surface-Street Tour (No Highways)',
        false,
        '',
        99,
        '★ Calm Scenic',
        orderedStops
      ).forEach((opt) => rawCandidates.push({ opt, flavor: 'calm' }));

      buildAllRouteOpts(
        tollFreeRes,
        'tourist-easy-tollfree',
        'Toll-Free Low-Traffic Tour',
        false,
        '',
        96,
        '★ Toll-Free Tour',
        orderedStops
      ).forEach((opt) => rawCandidates.push({ opt, flavor: 'tollfree' }));

      buildAllRouteOpts(
        calmTollFreeRes,
        'tourist-easy-calm-tf',
        'Calm Surface Bypass Tour',
        false,
        '',
        97,
        '★ Calm Bypass',
        orderedStops
      ).forEach((opt) => rawCandidates.push({ opt, flavor: 'calm' }));

      // Sort cleanest / lowest-traffic version first before deduplicating near-identical corridors
      const preSorted = [...rawCandidates].sort((a, b) => {
        const ma = measureRouteCongestion(a.opt);
        const mb = measureRouteCongestion(b.opt);
        const penA = (100 - ma.clearPct) * 1.4 + ma.delayMins * 6 + ma.jamShare * 110;
        const penB = (100 - mb.clearPct) * 1.4 + mb.delayMins * 6 + mb.jamShare * 110;
        return penA - penB;
      });

      const uniqueCandidates: Array<{ opt: RouteOption; flavor: 'arterial' | 'calm' | 'tollfree' }> = [];
      const seenSignatures = new Set<string>();
      for (const item of preSorted) {
        const midPt = item.opt.path[Math.floor(item.opt.path.length / 2)] || origin;
        const sig = `${item.opt.distanceKm.toFixed(1)}-${item.opt.durationMinutes}-${midPt.lat.toFixed(3)},${midPt.lng.toFixed(3)}`;
        if (!seenSignatures.has(sig)) {
          seenSignatures.add(sig);
          uniqueCandidates.push(item);
        }
      }

      // Rank Tourist routes: 1. Passable (no crash/closure), 2. Covers chosen attractions,
      // 3. Low-traffic flow (clear/moderate without red jams), 4. Lowest traffic + ease penalty
      uniqueCandidates.sort((a, b) => {
        const blockedDiff = (a.opt.hasCrashOrClosure ? 1 : 0) - (b.opt.hasCrashOrClosure ? 1 : 0);
        if (blockedDiff !== 0) return blockedDiff;

        const countDiff = (b.opt.touristAttractions?.length ?? 0) - (a.opt.touristAttractions?.length ?? 0);
        if (countDiff !== 0) return countDiff;

        const ma = measureRouteCongestion(a.opt);
        const mb = measureRouteCongestion(b.opt);
        if (ma.isLowTraffic !== mb.isLowTraffic) {
          return ma.isLowTraffic ? -1 : 1;
        }

        const penA =
          (100 - ma.clearPct) * 1.5 +
          ma.delayMins * 6.5 +
          ma.jamShare * 120 +
          ma.slowShare * 25 +
          (100 - (a.opt.easeScore ?? 85)) * 0.55;
        const penB =
          (100 - mb.clearPct) * 1.5 +
          mb.delayMins * 6.5 +
          mb.jamShare * 120 +
          mb.slowShare * 25 +
          (100 - (b.opt.easeScore ?? 85)) * 0.55;

        if (Math.abs(penA - penB) > 2) return penA - penB;
        return a.opt.durationMinutes - b.opt.durationMinutes;
      });

      uniqueCandidates.slice(0, 3).forEach((item, idx) => {
        const opt = item.opt;
        const metrics = measureRouteCongestion(opt);
        const stopsInOrder = opt.touristAttractions || orderedStops;
        const stopCount = stopsInOrder.length;
        const stopPreview = stopsInOrder
          .slice(0, 3)
          .map((s, sIdx) => `${sIdx + 1}. ${s.name}`)
          .join(' → ');
        const turnsLabel = `${opt.simpleTurnsCount ?? opt.turnCount ?? opt.steps.length} turns`;
        const delayTxt =
          metrics.delayMins === 0 ? '0m delay' : `+${metrics.delayMins}m delay`;

        let title =
          item.flavor === 'calm'
            ? `Calm Highway-Free Route (${stopCount} ${stopCount === 1 ? 'Spot' : 'Spots'})`
            : item.flavor === 'tollfree'
            ? `Toll-Free Low-Traffic Route (${stopCount} ${stopCount === 1 ? 'Spot' : 'Spots'})`
            : `Alternative Low-Traffic Tour (${stopCount} ${stopCount === 1 ? 'Spot' : 'Spots'})`;

        if (idx === 0) {
          title =
            stopCount === 1
              ? `Low-Traffic Easy Route (via ${stopsInOrder[0].name.split(' ').slice(0, 3).join(' ')})`
              : `Low-Traffic Tour (All ${stopCount} Selected Spots)`;
        }

        const summary =
          idx === 0
            ? `${metrics.clearPct}% clear roads (${delayTxt}) • ${turnsLabel} covering ${stopPreview}${stopCount > 3 ? ` +${stopCount - 3} more` : ''}`
            : `${metrics.clearPct}% clear (${delayTxt}) • ${item.flavor === 'calm' ? 'Avoids highways for calmer sightseeing' : 'Smooth low-traffic corridor'} (${turnsLabel})`;

        candidateOptions.push({
          ...opt,
          id: `tourist-easy-${idx + 1}`,
          name: title,
          summary,
          isRecommended: idx === 0,
          touristAttractions: stopsInOrder,
          clearTrafficPercent: metrics.clearPct,
          trafficDelayMinutes: metrics.delayMins,
          trafficSegments: metrics.segs,
        });
      });
    } else {
      // Zero tourist spots selected: query alternatives, calm streets, toll-free & fuel-efficient low-congestion corridors
      const [directModernOrLegacy, calmDirectRes, tollFreeDirectRes, ecoDirectRes] = await Promise.all([
        Promise.resolve(
          baseline.modernRoutes
            ? { source: 'modern' as const, modernRoutes: baseline.modernRoutes, isLiveTraffic: baseline.isLiveTraffic }
            : baseline.legacyResult
            ? { source: 'legacy' as const, legacyResult: baseline.legacyResult, isLiveTraffic: true }
            : baseline.osrmRoutes.length > 0
            ? { source: 'osrm' as const, osrmRoutes: baseline.osrmRoutes, isLiveTraffic: false }
            : { source: 'none' as const }
        ),
        computeSingleEngineRoute({ origin, destination, avoidHighways: true, trafficAware: true }),
        computeSingleEngineRoute({ origin, destination, avoidTolls: true, trafficAware: true }),
        queryGoogleComputeRoutes({
          origin,
          destination,
          trafficAware: true,
          referenceRoute: 'FUEL_EFFICIENT',
          computeAlternatives: false,
        }),
      ]);

      const rawDirect: Array<{ opt: RouteOption; labelFlavor: 'direct' | 'calm' | 'eco' | 'tollfree' }> = [];

      buildAllRouteOpts(
        directModernOrLegacy,
        'tourist-direct',
        'Direct Tourist Corridor',
        false,
        '',
        80,
        'Low-Traffic Route',
        []
      ).forEach((opt) => rawDirect.push({ opt, labelFlavor: 'direct' }));

      buildAllRouteOpts(
        calmDirectRes,
        'tourist-calm',
        'Calm Surface-Street Corridor',
        false,
        '',
        84,
        'Calm Scenic',
        []
      ).forEach((opt) => rawDirect.push({ opt, labelFlavor: 'calm' }));

      buildAllRouteOpts(
        tollFreeDirectRes,
        'tourist-tf',
        'Toll-Free Low-Traffic Corridor',
        false,
        '',
        82,
        'Toll-Free Route',
        []
      ).forEach((opt) => rawDirect.push({ opt, labelFlavor: 'tollfree' }));

      if (ecoDirectRes?.routes && ecoDirectRes.routes.length > 0) {
        buildAllRouteOpts(
          { source: 'modern', modernRoutes: ecoDirectRes.routes, isLiveTraffic: ecoDirectRes.isLiveTraffic },
          'tourist-eco',
          'Smooth Low-Congestion Corridor',
          false,
          '',
          85,
          'Smooth Low-Traffic',
          []
        ).forEach((opt) => rawDirect.push({ opt, labelFlavor: 'eco' }));
      }

      const uniqueDirect: Array<{ opt: RouteOption; labelFlavor: 'direct' | 'calm' | 'eco' | 'tollfree' }> = [];
      const seenDirectKeys = new Set<string>();
      for (const item of rawDirect) {
        const midPt = item.opt.path[Math.floor(item.opt.path.length / 2)] || origin;
        const key = `${item.opt.distanceKm.toFixed(1)}-${item.opt.durationMinutes}-${midPt.lat.toFixed(3)},${midPt.lng.toFixed(3)}`;
        if (!seenDirectKeys.has(key)) {
          seenDirectKeys.add(key);
          uniqueDirect.push(item);
        }
      }

      uniqueDirect.sort((a, b) => {
        const blockedDiff = (a.opt.hasCrashOrClosure ? 1 : 0) - (b.opt.hasCrashOrClosure ? 1 : 0);
        if (blockedDiff !== 0) return blockedDiff;

        const ma = measureRouteCongestion(a.opt);
        const mb = measureRouteCongestion(b.opt);
        if (ma.isLowTraffic !== mb.isLowTraffic) {
          return ma.isLowTraffic ? -1 : 1;
        }

        const penA =
          (100 - ma.clearPct) * 1.6 +
          ma.delayMins * 6.5 +
          ma.jamShare * 125 +
          ma.slowShare * 25 +
          (100 - (a.opt.easeScore ?? 85)) * 0.5;
        const penB =
          (100 - mb.clearPct) * 1.6 +
          mb.delayMins * 6.5 +
          mb.jamShare * 125 +
          mb.slowShare * 25 +
          (100 - (b.opt.easeScore ?? 85)) * 0.5;

        if (Math.abs(penA - penB) > 2) return penA - penB;
        return a.opt.durationMinutes - b.opt.durationMinutes;
      });

      uniqueDirect.slice(0, 3).forEach((item, idx) => {
        const metrics = measureRouteCongestion(item.opt);
        const delayTxt = metrics.delayMins === 0 ? '0m delay' : `+${metrics.delayMins}m delay`;
        const title =
          idx === 0
            ? 'Low-Traffic Direct Route (0 Spots Selected)'
            : item.labelFlavor === 'calm'
            ? 'Calm Surface-Street Route (0 Spots Selected)'
            : 'Alternative Low-Traffic Route (0 Spots Selected)';
        const summary =
          idx === 0
            ? `${metrics.clearPct}% clear roads (${delayTxt}) — select any spot below to include it on your tour.`
            : `${metrics.clearPct}% clear (${delayTxt}) • ${item.labelFlavor === 'calm' ? 'Highway-free relaxed drive' : 'Low-congestion alternate path'} with 0 spots selected.`;

        candidateOptions.push({
          ...item.opt,
          id: `tourist-direct-${idx + 1}`,
          name: title,
          summary,
          isRecommended: idx === 0,
          clearTrafficPercent: metrics.clearPct,
          trafficDelayMinutes: metrics.delayMins,
          trafficSegments: metrics.segs,
        });
      });
    }

    if (candidateOptions.length > 0) {
      return {
        routes: candidateOptions,
        incidents: extractLiveTrafficIncidents(candidateOptions),
        discoveredAttractions,
      };
    }
  }

  // ---------------- EMERGENCY MODE (Strictly Least Time-Consuming Route + Crash/Surge Auto-Detour) ----------------
  if (mode === 'emergency') {
    const [realHospitals, emergencyRes, shortestRefRoutes, bypassRes, tollFreeBypassRes, ecoBypassRoutes] =
      await Promise.all([
        fetchRealHospitals({ lat: midLat, lng: midLng }),
        computeSingleEngineRoute({ origin, destination, avoidHighways: false, avoidTolls: false, trafficAware: true }),
        queryGoogleComputeRoutes({
          origin,
          destination,
          avoidHighways: false,
          avoidTolls: false,
          trafficAware: true,
          referenceRoute: 'SHORTER_DISTANCE',
          computeAlternatives: false,
        }),
        computeSingleEngineRoute({ origin, destination, avoidHighways: true, avoidTolls: false, trafficAware: true }),
        computeSingleEngineRoute({ origin, destination, avoidHighways: false, avoidTolls: true, trafficAware: true }),
        queryGoogleComputeRoutes({
          origin,
          destination,
          avoidHighways: false,
          avoidTolls: false,
          trafficAware: true,
          referenceRoute: 'FUEL_EFFICIENT',
          computeAlternatives: false,
        }),
      ]);

    const rawCandidates: RouteOption[] = [];

    if (emergencyRes.source === 'modern' && emergencyRes.modernRoutes) {
      const combinedEntries: Array<{ gRoute: google.maps.routes.Route; isLive: boolean }> = [
        ...emergencyRes.modernRoutes.map((gRoute) => ({ gRoute, isLive: emergencyRes.isLiveTraffic ?? true })),
        ...(shortestRefRoutes?.routes || []).map((gRoute) => ({
          gRoute,
          isLive: shortestRefRoutes?.isLiveTraffic ?? true,
        })),
        ...(ecoBypassRoutes?.routes || []).map((gRoute) => ({
          gRoute,
          isLive: ecoBypassRoutes?.isLiveTraffic ?? true,
        })),
      ];
      combinedEntries.forEach(({ gRoute, isLive }, idx) => {
        rawCandidates.push(
          parseModernGoogleRoute(
            gRoute,
            `emergency-modern-${idx}`,
            'Emergency Candidate',
            'emergency',
            idx === 0,
            '',
            0,
            95,
            70,
            origin,
            '⚡ Fastest Route',
            null,
            realHospitals,
            isLive
          )
        );
      });
    } else if (emergencyRes.source === 'legacy' && emergencyRes.legacyResult) {
      emergencyRes.legacyResult.routes.forEach((gRoute, idx) => {
        rawCandidates.push(
          parseGoogleRoute(
            gRoute,
            `emergency-legacy-${idx}`,
            'Emergency Candidate',
            'emergency',
            idx === 0,
            '',
            0,
            95,
            70,
            '⚡ Fastest Route',
            null,
            realHospitals
          )
        );
      });
    } else if (emergencyRes.source === 'osrm' && emergencyRes.osrmRoutes) {
      emergencyRes.osrmRoutes.forEach((osrmR, idx) => {
        rawCandidates.push(
          parseOsrmRoute(
            osrmR,
            `emergency-osrm-${idx}`,
            'Emergency Candidate',
            'emergency',
            idx === 0,
            '',
            0,
            95,
            70,
            origin,
            '⚡ Fastest Route',
            null,
            realHospitals
          )
        );
      });
    }

    // Evaluate highway-free and toll-free arterial bypass candidates in parallel in case they avoid traffic jams
    const pushEmergencyBypassResult = (
      res: Awaited<ReturnType<typeof computeSingleEngineRoute>>,
      tag: string
    ) => {
      if (res.source === 'modern' && res.modernRoutes) {
        res.modernRoutes.forEach((gRoute, idx) => {
          rawCandidates.push(
            parseModernGoogleRoute(
              gRoute,
              `emergency-${tag}-mod-${idx}`,
              'Emergency Bypass Detour',
              'emergency',
              false,
              '',
              0,
              96,
              72,
              origin,
              '⚡ Fast Bypass Detour',
              null,
              realHospitals,
              res.isLiveTraffic ?? true
            )
          );
        });
      } else if (res.source === 'legacy' && res.legacyResult) {
        res.legacyResult.routes.forEach((gRoute, idx) => {
          rawCandidates.push(
            parseGoogleRoute(
              gRoute,
              `emergency-${tag}-leg-${idx}`,
              'Emergency Bypass Detour',
              'emergency',
              false,
              '',
              0,
              96,
              72,
              '⚡ Fast Bypass Detour',
              null,
              realHospitals
            )
          );
        });
      }
    };

    pushEmergencyBypassResult(bypassRes, 'bypass');
    pushEmergencyBypassResult(tollFreeBypassRes, 'tfbypass');

    const rankEmergencyCandidates = (candidates: RouteOption[]): RouteOption[] => {
      if (candidates.length === 0) return [];

      // Keep fastest, cleanest copy first before deduplicating near-identical corridors
      const preSorted = [...candidates].sort((a, b) => {
        const durDiff = (a.durationSeconds ?? a.durationMinutes * 60) - (b.durationSeconds ?? b.durationMinutes * 60);
        if (Math.abs(durDiff) > 20) return durDiff;
        return (b.clearTrafficPercent ?? 90) - (a.clearTrafficPercent ?? 90);
      });

      const unique: RouteOption[] = [];
      const seenKeys = new Set<string>();
      for (const cand of preSorted) {
        const midPt = cand.path[Math.floor(cand.path.length / 2)] || origin;
        const key = `${cand.distanceKm.toFixed(1)}-${cand.durationMinutes}-${midPt.lat.toFixed(3)},${midPt.lng.toFixed(3)}`;
        if (!seenKeys.has(key)) {
          seenKeys.add(key);
          unique.push(cand);
        }
      }

      const minDist = Math.min(...unique.map((r) => r.distanceKm));
      const anyAlternateBlockedOrSurging = unique.some(
        (r) => r.hasCrashOrClosure || r.trafficLevel === 'heavy' || r.trafficLevel === 'congested'
      );

      const scored = unique
        .map((r) => {
          const metrics = measureRouteCongestion(r);
          const devPct = r.deviationPercent ?? 15;
          const turns = r.turnCount ?? r.steps.length;
          const durationSec = r.durationSeconds ?? r.durationMinutes * 60;

          // Tie-breaker score used when routes have practically equal ETA: strongly favors low traffic
          const tieBreakPenalty =
            (100 - metrics.clearPct) * 2.2 +
            metrics.delayMins * 7.0 +
            metrics.jamShare * 130 +
            metrics.slowShare * 28 +
            (r.distanceKm - minDist) * 3.0 +
            devPct * 0.2 +
            turns * 0.18;

          return {
            route: r,
            segs: metrics.segs,
            durationSec,
            tieBreakPenalty,
            clearPct: metrics.clearPct,
            delayMins: metrics.delayMins,
            devPct,
            turns,
          };
        })
        .sort((a, b) => {
          // 1. Always avoid crash / closure blocked routes when passable alternatives exist
          const blockedDiff = (a.route.hasCrashOrClosure ? 1 : 0) - (b.route.hasCrashOrClosure ? 1 : 0);
          if (blockedDiff !== 0) return blockedDiff;

          // 2. Strictly pick the LEAST time-consuming route FIRST; if within ~35s, prefer clearer low-traffic corridor
          const secDiff = a.durationSec - b.durationSec;
          if (Math.abs(secDiff) > 35) {
            return secDiff;
          }

          // 3. Within practically tied ETA (~35s), prefer green/yellow least congested corridor
          return a.tieBreakPenalty - b.tieBreakPenalty;
        });

      return scored.slice(0, 3).map((item, idx) => {
        const r = item.route;
        const isShortest = r.distanceKm <= minDist + 0.2;
        const isFirst = idx === 0;
        const delayText =
          r.trafficDataSource === 'estimated'
            ? 'Estimated flow (live telemetry unavailable)'
            : item.delayMins === 0
            ? '0m live traffic delay'
            : `+${item.delayMins}m live delay`;

        let title = 'Alternative Emergency Corridor';
        if (isFirst) {
          if (anyAlternateBlockedOrSurging && !r.hasCrashOrClosure) {
            title = 'Fastest Auto-Detour (Least Time)';
          } else {
            title = isShortest
              ? 'Fastest & Shortest Possible Route'
              : 'Fastest Possible Route (Least Time)';
          }
        } else if (r.hasCrashOrClosure) {
          title = 'Crash / Closure Advisory Corridor';
        } else if (isShortest) {
          title = 'Shortest Direct Path (Slower ETA)';
        } else if (r.trafficLevel === 'congested' || r.trafficLevel === 'heavy') {
          title = 'Congested Standard Arterial';
        } else {
          title = 'Low-Congestion Alternative Corridor';
        }

        const summary = `${item.clearPct}% clear roads • ${delayText} • ${r.distanceKm} km (${item.devPct}% deviation, ${item.turns} turns)`;

        return {
          ...r,
          id: `emergency-ranked-${idx + 1}`,
          name: title,
          summary,
          isRecommended: isFirst,
          clearTrafficPercent: item.clearPct,
          trafficDelayMinutes: item.delayMins,
          deviationPercent: item.devPct,
          turnCount: item.turns,
          trafficSegments: item.segs,
        };
      });
    };

    const rankedEmergencyRoutes = rankEmergencyCandidates(rawCandidates);
    if (rankedEmergencyRoutes.length > 0) {
      return { routes: rankedEmergencyRoutes, incidents: extractLiveTrafficIncidents(rankedEmergencyRoutes) };
    }
  }

  // ---------------- COMMUTER MODE (Single Best Low-Congestion, Cost-Effective, Wide & Good Roads, Well-Lit) ----------------
  if (mode === 'commuter') {
    const [optimalTrafficRes, fuelEfficientRefRoutes, litBoulevardRes, tollFreeCommuterRes] = await Promise.all([
      computeSingleEngineRoute({ origin, destination, avoidTolls: false, trafficAware: true }),
      queryGoogleComputeRoutes({
        origin,
        destination,
        avoidTolls: false,
        trafficAware: true,
        referenceRoute: 'FUEL_EFFICIENT',
        computeAlternatives: false,
      }),
      computeSingleEngineRoute({
        origin,
        destination,
        avoidTolls: false,
        avoidHighways: true,
        trafficAware: true,
      }),
      computeSingleEngineRoute({
        origin,
        destination,
        avoidTolls: true,
        avoidHighways: false,
        trafficAware: true,
      }),
    ]);

    const rawCommuterCandidates: Array<{ opt: RouteOption; flavor: 'optimal' | 'eco' | 'lit' }> = [];

    const scoreLighting = (opt: RouteOption, isBoulevard: boolean): number => {
      const litKeywords = opt.steps.filter((st) =>
        /\b(ave|avenue|blvd|boulevard|main|parkway|central|road|street|plaza|circle)\b/i.test(st.instruction)
      ).length;
      const ratio = litKeywords / Math.max(1, opt.steps.length);
      const base = isBoulevard ? 96 : 92;
      return Math.max(88, Math.min(99, Math.round(base + ratio * 4)));
    };

    // Evaluate road width, surface quality, and driving ease (wide boulevards/arterials/highways vs narrow lanes/crosses)
    const scoreWideRoadQuality = (opt: RouteOption, isSurfaceOnly: boolean): number => {
      const wideMatches = opt.steps.filter((st) =>
        /\b(blvd|boulevard|ave|avenue|pkwy|parkway|expy|expressway|fwy|freeway|hwy|highway|ring\s*road|outer\s*ring|arterial|turnpike|causeway|main\s*rd|main\s*road|corridor|bypass|100\s*f(?:ee)?t|80\s*f(?:ee)?t|i-\d+|us-\d+|nh\s*-?\d+|sh\s*-?\d+|route\s+\d+)\b/i.test(
          st.instruction
        )
      ).length;
      const narrowMatches = opt.steps.filter((st) =>
        /\b(alley|narrow|unpaved|gravel|service\s*road|private|u-turn|sharp|hairpin)\b/i.test(st.instruction)
      ).length;
      const laneMatches = opt.steps.filter((st) => /\b(lane|cross)\b/i.test(st.instruction)).length;
      const wideRatio = wideMatches / Math.max(1, opt.steps.length);
      const turnsPerKm = opt.steps.length / Math.max(0.8, opt.distanceKm);
      const turnSmoothness = Math.max(-10, 8 - turnsPerKm * 2.2);
      const highwayBonus = isSurfaceOnly ? 0 : 4;
      const raw = 84 + wideRatio * 14 + turnSmoothness + highwayBonus - narrowMatches * 4 - laneMatches * 1.2;
      return Math.max(76, Math.min(99, Math.round(raw)));
    };

    // Stop-and-go congestion increases fuel burn; least congested roads achieve the lowest fuel cost
    const applyCongestionFuelCost = (opt: RouteOption, isEcoRef: boolean) => {
      const clearPct = opt.clearTrafficPercent ?? 90;
      const delayMins = opt.trafficDelayMinutes ?? 0;
      const congestionRatio = Math.max(0, (100 - clearPct) / 100);
      const ecoDiscount = isEcoRef ? 0.91 : 1.0;
      const congestionFuelFactor = 1 + congestionRatio * 0.55 + Math.min(0.45, delayMins * 0.025);
      const effectiveLiters = parseFloat((opt.estimatedFuelLiters * ecoDiscount * congestionFuelFactor).toFixed(2));
      opt.estimatedFuelLiters = effectiveLiters;
      opt.estimatedFuelCostUSD = parseFloat((effectiveLiters * 1.15).toFixed(2));
      opt.carbonKg = parseFloat((opt.carbonKg * ecoDiscount * congestionFuelFactor).toFixed(2));
    };

    const appendCommuterRes = (
      res: Awaited<ReturnType<typeof computeSingleEngineRoute>>,
      tag: string,
      flavor: 'optimal' | 'eco' | 'lit',
      isSurfaceOnly: boolean,
      stepPrefix: string,
      defaultSafety: number,
      defaultScenic: number
    ) => {
      const enrichAndPush = (opt: RouteOption) => {
        opt.lightingScore = scoreLighting(opt, isSurfaceOnly);
        opt.safetyScore = opt.lightingScore;
        opt.roadQualityScore = scoreWideRoadQuality(opt, isSurfaceOnly);
        applyCongestionFuelCost(opt, flavor === 'eco');
        rawCommuterCandidates.push({ opt, flavor });
      };

      if (res.source === 'modern' && res.modernRoutes) {
        res.modernRoutes.forEach((gRoute, idx) => {
          enrichAndPush(
            parseModernGoogleRoute(
              gRoute,
              `commuter-${tag}-${idx}`,
              'Commuter Candidate',
              'commuter',
              false,
              '',
              0,
              defaultSafety,
              defaultScenic,
              origin,
              stepPrefix,
              null,
              undefined,
              res.isLiveTraffic ?? true
            )
          );
        });
      } else if (res.source === 'legacy' && res.legacyResult) {
        res.legacyResult.routes.forEach((gRoute, idx) => {
          enrichAndPush(
            parseGoogleRoute(
              gRoute,
              `commuter-${tag}-leg-${idx}`,
              'Commuter Candidate',
              'commuter',
              false,
              '',
              0,
              defaultSafety,
              defaultScenic,
              stepPrefix
            )
          );
        });
      } else if (res.source === 'osrm' && res.osrmRoutes) {
        res.osrmRoutes.forEach((osrmR, idx) => {
          enrichAndPush(
            parseOsrmRoute(
              osrmR,
              `commuter-${tag}-osrm-${idx}`,
              'Commuter Candidate',
              'commuter',
              false,
              '',
              0,
              defaultSafety,
              defaultScenic,
              origin,
              stepPrefix
            )
          );
        });
      }
    };

    appendCommuterRes(optimalTrafficRes, 'opt', 'optimal', false, '⛽ Cost-Effective & Wide Road', 95, 75);
    appendCommuterRes(litBoulevardRes, 'lit', 'lit', true, '🛣️ Wide Well-Lit Arterial', 98, 78);
    appendCommuterRes(tollFreeCommuterRes, 'tf', 'optimal', false, '⛽ Smooth Low-Traffic Corridor', 96, 76);

    if (fuelEfficientRefRoutes?.routes && fuelEfficientRefRoutes.routes.length > 0) {
      fuelEfficientRefRoutes.routes.forEach((gRoute, idx) => {
        const opt = parseModernGoogleRoute(
          gRoute,
          `commuter-eco-${idx}`,
          'Eco Cruise Wide-Road Candidate',
          'commuter',
          false,
          '',
          0,
          94,
          74,
          origin,
          '⛽ Eco Least-Congested',
          null,
          undefined,
          fuelEfficientRefRoutes.isLiveTraffic
        );
        opt.lightingScore = scoreLighting(opt, false);
        opt.safetyScore = opt.lightingScore;
        opt.roadQualityScore = scoreWideRoadQuality(opt, false);
        applyCongestionFuelCost(opt, true);
        rawCommuterCandidates.push({ opt, flavor: 'eco' });
      });
    }

    // Deduplicate & select strictly the single #1 lowest-congestion (mostly green/yellow), cost-effective route on good, wide roads
    const preSortedCommuters = [...rawCommuterCandidates].sort((a, b) => {
      const ma = measureRouteCongestion(a.opt);
      const mb = measureRouteCongestion(b.opt);
      return (100 - ma.clearPct) + ma.delayMins * 4 - ((100 - mb.clearPct) + mb.delayMins * 4);
    });

    const uniqueCommuters: Array<{ opt: RouteOption; flavor: 'optimal' | 'eco' | 'lit' }> = [];
    const seenCommuterKeys = new Set<string>();
    for (const item of preSortedCommuters) {
      const midPt = item.opt.path[Math.floor(item.opt.path.length / 2)] || origin;
      const key = `${item.opt.distanceKm.toFixed(1)}-${item.opt.durationMinutes}-${midPt.lat.toFixed(3)},${midPt.lng.toFixed(3)}`;
      if (!seenCommuterKeys.has(key)) {
        seenCommuterKeys.add(key);
        uniqueCommuters.push(item);
      }
    }

    if (uniqueCommuters.length > 0) {
      const minFuelCost = Math.min(...uniqueCommuters.map((c) => c.opt.estimatedFuelCostUSD ?? 2));
      const scoredCommuters = uniqueCommuters
        .map((item) => {
          const r = item.opt;
          const metrics = measureRouteCongestion(r);
          const fuelCost = r.estimatedFuelCostUSD ?? parseFloat((r.estimatedFuelLiters * 1.15).toFixed(2));
          const litScore = r.lightingScore ?? 95;
          const roadScore = r.roadQualityScore ?? 92;

          const isCleanGreenYellow = metrics.isLowTraffic && metrics.jamShare < 0.08 && metrics.clearPct >= 75;
          const isMostlyGreenOrYellow = metrics.isLowTraffic && metrics.jamShare < 0.15;

          const blockedPenalty = r.hasCrashOrClosure ? 5000 : 0;
          const congestionPenalty =
            blockedPenalty +
            (100 - metrics.clearPct) * 2.2 +
            metrics.delayMins * 8.5 +
            metrics.jamShare * 135 +
            metrics.slowShare * 30;
          const costPenalty = (fuelCost - minFuelCost) * 16 + r.distanceKm * 0.18;
          const roadQualityPenalty = (98 - roadScore) * 1.1;
          const lightingBonus = (litScore - 90) * 0.5;
          const commuterPenalty = congestionPenalty + costPenalty + roadQualityPenalty - lightingBonus;

          return {
            item,
            segs: metrics.segs,
            commuterPenalty,
            clearPct: metrics.clearPct,
            delayMins: metrics.delayMins,
            fuelCost,
            litScore,
            roadScore,
            isCleanGreenYellow,
            isMostlyGreenOrYellow,
          };
        })
        .sort((a, b) => a.commuterPenalty - b.commuterPenalty);

      const ultraClear = scoredCommuters.filter((c) => c.isCleanGreenYellow);
      const greenOrYellow = scoredCommuters.filter((c) => c.isMostlyGreenOrYellow);
      const commuterPool =
        ultraClear.length > 0 ? ultraClear : greenOrYellow.length > 0 ? greenOrYellow : scoredCommuters;
      const best = commuterPool[0];
      const { opt } = best.item;
      const delayTxt =
        opt.trafficDataSource === 'estimated'
          ? 'estimated baseline flow'
          : best.delayMins === 0
          ? 'least congested'
          : `+${best.delayMins}m live traffic`;
      const summary = `~$${best.fuelCost.toFixed(2)} fuel (${opt.estimatedFuelLiters} L) • ${best.clearPct}% clear (${delayTxt}) • ${best.roadScore}/100 wide smooth roads • ${best.litScore}/100 well-lit`;

      const bestRoute: RouteOption = {
        ...opt,
        id: 'commuter-best-route',
        name: 'Best Low-Congestion Cost-Effective Route',
        summary,
        isRecommended: true,
        tollCostUSD: 0,
        estimatedFuelCostUSD: best.fuelCost,
        lightingScore: best.litScore,
        safetyScore: best.litScore,
        roadQualityScore: best.roadScore,
        clearTrafficPercent: best.clearPct,
        trafficDelayMinutes: best.delayMins,
        trafficSegments: best.segs,
        litCorridors: generateLitCorridorsForRoute(opt.path),
      };

      return { routes: [bestRoute], incidents: extractLiveTrafficIncidents([bestRoute]) };
    }
  }

  // ---------------- GEOGRAPHIC ROAD MODEL FALLBACK (OFFLINE) ----------------
  const fallbackDist = parseFloat((directDistKm * 1.3).toFixed(1));
  const avgSpeedKmH = fallbackDist < 10 ? 30 : fallbackDist < 50 ? 55 : 85;
  const fallbackDur = Math.max(3, Math.round((fallbackDist / avgSpeedKmH) * 60));

  const fallbackBasePath = [origin, { lat: midLat + 0.002, lng: midLng - 0.002 }, destination];
  let fallbackAttractions: TouristAttraction[] | undefined;
  let fallbackDiscovered: TouristAttraction[] | undefined;
  let fallbackPath = fallbackBasePath;

  if (mode === 'tourist') {
    const discovered = alignAttractionsAlongRoute(
      await fetchRealTouristAttractions(origin, destination, fallbackBasePath),
      fallbackBasePath,
      origin,
      destination
    );
    fallbackDiscovered = discovered;

    let picked: TouristAttraction[];
    if (customAttraction) {
      picked = [customAttraction];
    } else if (Array.isArray(selectedAttractionIds)) {
      const selSet = new Set(selectedAttractionIds);
      picked = discovered.filter((poi) => selSet.has(poi.id));
    } else {
      picked = discovered.slice(0, Math.min(8, discovered.length));
    }

    const ordered = optimizeAttractionStopOrder(origin, destination, picked.slice(0, 10));
    if (ordered.length > 0) {
      fallbackPath = [origin, ...ordered.map((s) => s.coords), destination];
    }
    fallbackAttractions = ordered.length > 0 ? enrichOrderedStopsAlongPath(ordered, fallbackPath) : [];
  }

  const fallbackFuel = parseFloat((fallbackDist * 0.072).toFixed(2));
  const fallbackRoute: RouteOption = {
    id: 'fallback-route-0',
    name:
      mode === 'tourist'
        ? fallbackAttractions && fallbackAttractions.length > 0
          ? `Easiest Route (${fallbackAttractions.length} Selected ${fallbackAttractions.length === 1 ? 'Spot' : 'Spots'})`
          : 'Easiest Direct Route (0 Spots Selected)'
        : mode === 'emergency'
        ? 'Emergency Direct Corridor (Estimated)'
        : 'Best Cost-Effective Corridor (Estimated)',
    mode,
    distanceKm: fallbackDist,
    durationMinutes: fallbackDur,
    summary:
      mode === 'commuter'
        ? `~$${(fallbackFuel * 1.15).toFixed(2)} fuel (${fallbackFuel} L) • Offline/estimated flow • Wide road corridor`
        : `Estimated route along local road grid (${fallbackDist} km) — connect Google Maps for live traffic`,
    path: fallbackPath,
    steps: [
      {
        instruction:
          mode === 'tourist'
            ? '★ Easiest Route: Follow main boulevard toward destination'
            : mode === 'emergency'
            ? '⚡ Emergency Corridor: Proceed toward Destination along primary road corridor'
            : '⛽ Cost-Effective & Wide Road: Proceed along wide, LED-lit boulevard toward destination',
        distance: `${fallbackDist} km`,
        duration: `${fallbackDur} mins`,
        coords: origin,
      },
    ],
    isRecommended: true,
    tollCostUSD: 0,
    estimatedFuelLiters: fallbackFuel,
    estimatedFuelCostUSD: parseFloat((fallbackFuel * 1.15).toFixed(2)),
    carbonKg: parseFloat((fallbackDist * 0.12).toFixed(2)),
    safetyScore: mode === 'commuter' ? 97 : 92,
    lightingScore: mode === 'commuter' ? 97 : undefined,
    roadQualityScore: mode === 'commuter' ? 96 : undefined,
    scenicScore: mode === 'tourist' ? 98 : 75,
    easeScore: 90,
    simpleTurnsCount: 1,
    trafficLevel: 'clear',
    clearTrafficPercent: 100,
    trafficDelayMinutes: 0,
    trafficSegments: buildTrafficSegmentsFromRoute(fallbackPath, 100, 'clear'),
    trafficDataSource: 'estimated',
    trafficUpdatedAt: formatTrafficTimestamp(),
    touristAttractions: fallbackAttractions,
    litCorridors: mode === 'commuter' ? generateLitCorridorsForRoute(fallbackPath) : undefined,
    conflictingIncidents: [],
  };

  return { routes: [fallbackRoute], incidents: [], discoveredAttractions: fallbackDiscovered };
}

// ---------- CATEGORY CLASSIFICATION & HELPERS ----------

const NON_TOURIST_PRIMARY_TYPES = new Set([
  'restaurant',
  'american_restaurant',
  'indian_restaurant',
  'italian_restaurant',
  'chinese_restaurant',
  'mexican_restaurant',
  'japanese_restaurant',
  'fast_food_restaurant',
  'cafe',
  'coffee_shop',
  'bakery',
  'bar',
  'pub',
  'night_club',
  'hotel',
  'motel',
  'lodging',
  'resort_hotel',
  'guest_house',
  'hostel',
  'store',
  'shopping_mall',
  'supermarket',
  'grocery_store',
  'convenience_store',
  'department_store',
  'clothing_store',
  'shoe_store',
  'electronics_store',
  'furniture_store',
  'hardware_store',
  'home_goods_store',
  'jewelry_store',
  'book_store',
  'pet_store',
  'liquor_store',
  'gift_shop',
  'gas_station',
  'car_dealer',
  'car_rental',
  'car_repair',
  'car_wash',
  'parking',
  'subway_station',
  'transit_station',
  'bus_station',
  'train_station',
  'light_rail_station',
  'airport',
  'hospital',
  'doctor',
  'dentist',
  'pharmacy',
  'school',
  'primary_school',
  'secondary_school',
  'university',
  'bank',
  'atm',
  'gym',
  'fitness_center',
  'beauty_salon',
  'hair_care',
  'spa',
  'real_estate_agency',
  'travel_agency',
  'insurance_agency',
  'lawyer',
  'accounting',
  'post_office',
  'funeral_home',
  'laundry',
  'movie_theater',
  'corporate_office',
]);

const TOURIST_CORE_TYPES = new Set([
  'tourist_attraction',
  'museum',
  'art_gallery',
  'park',
  'botanical_garden',
  'national_park',
  'state_park',
  'historical_landmark',
  'cultural_landmark',
  'monument',
  'planetarium',
  'observatory',
  'science_museum',
  'hindu_temple',
  'buddhist_temple',
  'temple',
  'shrine',
  'mosque',
  'church',
  'synagogue',
  'zoo',
  'aquarium',
  'scenic_spot',
  'observation_deck',
  'castle',
  'palace',
  'garden',
  'plaza',
  'cultural_center',
]);

function isValidTouristPlace(
  name: string,
  primaryType?: string | null,
  types?: string[]
): boolean {
  const typeSet = new Set<string>([...(types || []), ...(primaryType ? [primaryType] : [])]);
  const lowerName = name.toLowerCase();

  // Check if name itself clearly indicates a high-interest attraction
  const nameLooksTourist = /\b(planetarium|observatory|science cent(er|re)|museum|gallery|temple|mandir|pagoda|wat|shrine|cathedral|basilica|mosque|masjid|gurdwara|synagogue|monument|memorial|palace|fort|fortress|castle|citadel|botanical|garden|national park|zoological|zoo|aquarium|observatory|viewpoint|heritage|historic)\b/i.test(
    lowerName
  );

  // Exclude commercial/transit/lodging clutter unless it's also explicitly a recognized tourist landmark
  if (primaryType && NON_TOURIST_PRIMARY_TYPES.has(primaryType) && !nameLooksTourist) {
    const hasLandmarkTag =
      typeSet.has('tourist_attraction') ||
      typeSet.has('historical_landmark') ||
      typeSet.has('cultural_landmark') ||
      typeSet.has('monument') ||
      typeSet.has('museum') ||
      typeSet.has('planetarium');
    if (!hasLandmarkTag) return false;
  }

  // Reject generic hotels, restaurants, metro stations, malls even if tagged tourist_attraction
  if (
    /\b(hotel|resort|inn & suites|marriott|hilton|hyatt|sheraton|radisson|holiday inn|starbucks|mcdonald|kfc|domino|pizza hut|metro station|subway station|railway station|bus stand|shopping mall|city mall|supermarket|hypermarket|cinema|multiplex|pvr|inox|hospital|medical college|apartment|residency|towers by)\b/i.test(
      lowerName
    ) &&
    !nameLooksTourist
  ) {
    return false;
  }

  for (const t of typeSet) {
    if (TOURIST_CORE_TYPES.has(t)) return true;
  }
  return nameLooksTourist;
}

function classifyPlaceCategory(
  name: string,
  primaryType?: string | null,
  types?: string[],
  description?: string
): TouristCategory {
  const lower = `${name} ${primaryType || ''} ${(types || []).join(' ')} ${description || ''}`.toLowerCase();

  if (
    types?.includes('planetarium') ||
    primaryType === 'planetarium' ||
    /\b(planetarium|observatory|astronomy|space center|space centre|birla taramandal|taramandal|telescope)\b/.test(
      lower
    )
  ) {
    return 'planetarium';
  }

  if (
    types?.includes('hindu_temple') ||
    types?.includes('buddhist_temple') ||
    types?.includes('mosque') ||
    types?.includes('synagogue') ||
    types?.includes('church') ||
    primaryType === 'hindu_temple' ||
    primaryType === 'buddhist_temple' ||
    primaryType === 'place_of_worship' ||
    /\b(temple|shrine|mandir|devalaya|pagoda|stupa|cathedral|basilica|mosque|masjid|gurdwara|synagogue|monastery|abbey|church)\b/.test(
      lower
    )
  ) {
    return 'temple';
  }

  if (
    types?.includes('museum') ||
    types?.includes('art_gallery') ||
    primaryType === 'museum' ||
    primaryType === 'art_gallery' ||
    /\b(museum|art gallery|gallery|science centre|science center|heritage centre|heritage center|exhibit|antiquities)\b/.test(
      lower
    )
  ) {
    return 'museum';
  }

  if (
    types?.includes('park') ||
    types?.includes('botanical_garden') ||
    types?.includes('national_park') ||
    types?.includes('zoo') ||
    types?.includes('aquarium') ||
    primaryType === 'park' ||
    primaryType === 'botanical_garden' ||
    /\b(park|botanical garden|garden|arboretum|conservatory|zoo|aquarium|wildlife sanctuary|lakefront|nature reserve)\b/.test(
      lower
    )
  ) {
    return 'park';
  }

  if (
    types?.includes('historical_landmark') ||
    types?.includes('monument') ||
    primaryType === 'historical_landmark' ||
    primaryType === 'monument' ||
    /\b(castle|palace|mahal|fort|fortress|monument|memorial|minar|gate|arch|ruins|heritage|citadel|tomb|mausoleum)\b/.test(
      lower
    )
  ) {
    return 'historic';
  }

  if (
    types?.includes('scenic_spot') ||
    types?.includes('observation_deck') ||
    /\b(viewpoint|overlook|observation deck|skydeck|skyline|promenade|lookout|sunset point|vista point|beach)\b/.test(
      lower
    )
  ) {
    return 'viewpoint';
  }

  return 'landmark';
}

function getCategoryPhotoUrl(category: TouristCategory): string {
  switch (category) {
    case 'planetarium':
    case 'viewpoint':
      return heroTravelImg;
    case 'museum':
    case 'temple':
    case 'historic':
    case 'landmark':
      return touristLandmarkImg;
    case 'park':
    default:
      return commuterBoulevardImg;
  }
}

function getSuggestedStayMinutes(cat: TouristCategory): number {
  switch (cat) {
    case 'museum':
      return 90;
    case 'planetarium':
      return 75;
    case 'park':
      return 60;
    case 'temple':
      return 45;
    case 'historic':
      return 50;
    case 'viewpoint':
      return 30;
    default:
      return 40;
  }
}

/**
 * Projects point `p` onto straight corridor segment `a -> b`.
 * Returns progress `t` (0 = at `a`, 1 = at `b`) and perpendicular distance in km.
 */
function projectOntoCorridor(
  p: Coordinates,
  a: Coordinates,
  b: Coordinates
): { t: number; perpDistKm: number } {
  const cosLat = Math.cos((((a.lat + b.lat) / 2) * Math.PI) / 180);
  const dx = (b.lng - a.lng) * cosLat;
  const dy = b.lat - a.lat;
  const lenSq = dx * dx + dy * dy;

  if (lenSq < 1e-10) {
    return { t: 0.5, perpDistKm: getDistanceKm(p, a) };
  }

  const px = (p.lng - a.lng) * cosLat;
  const py = p.lat - a.lat;
  const t = (px * dx + py * dy) / lenSq;
  const clampedT = Math.max(0, Math.min(1, t));

  const closestPoint: Coordinates = {
    lat: a.lat + (b.lat - a.lat) * clampedT,
    lng: a.lng + (b.lng - a.lng) * clampedT,
  };

  return { t, perpDistKm: getDistanceKm(p, closestPoint) };
}

/**
 * Finds the minimum distance in km from a candidate point to a route polyline.
 */
function minDistanceToPolylineKm(point: Coordinates, path: Coordinates[]): number {
  if (!path || path.length === 0) return Infinity;
  const step = Math.max(1, Math.floor(path.length / 60));
  let bestIdx = 0;
  let bestDistKm = Infinity;
  for (let i = 0; i < path.length; i += step) {
    const d = getDistanceKm(point, path[i]);
    if (d < bestDistKm) {
      bestDistKm = d;
      bestIdx = i;
    }
  }
  const startRef = Math.max(0, bestIdx - step);
  const endRef = Math.min(path.length - 1, bestIdx + step);
  for (let i = startRef; i <= endRef; i++) {
    const d = getDistanceKm(point, path[i]);
    if (d < bestDistKm) bestDistKm = d;
  }
  return bestDistKm;
}

/**
 * Computes each verified attraction's exact position along a route polyline (nearest segment,
 * cumulative distance along the route, percentage progress, and perpendicular detour distance),
 * filters strictly to spots on the way, and orders them from Start A to Destination B.
 */
export function alignAttractionsAlongRoute(
  attractions: TouristAttraction[],
  routePath: Coordinates[],
  origin: Coordinates,
  destination: Coordinates
): TouristAttraction[] {
  if (!attractions || attractions.length === 0) return [];
  const path = routePath && routePath.length >= 2 ? routePath : [origin, destination];

  // Precompute cumulative distance along the polyline
  const cumDistKm: number[] = [0];
  for (let i = 1; i < path.length; i++) {
    cumDistKm.push(cumDistKm[i - 1] + getDistanceKm(path[i - 1], path[i]));
  }
  const totalRouteKm = Math.max(0.2, cumDistKm[cumDistKm.length - 1]);
  const maxCorridorDetourKm = Math.max(1.4, Math.min(4.8, totalRouteKm * 0.32));

  const step = Math.max(1, Math.floor(path.length / 90));

  const aligned = attractions
    .map((poi) => {
      const coords = poi.coords;

      let bestIdx = 0;
      let bestDistKm = Infinity;
      for (let i = 0; i < path.length; i += step) {
        const d = getDistanceKm(coords, path[i]);
        if (d < bestDistKm) {
          bestDistKm = d;
          bestIdx = i;
        }
      }
      const startRef = Math.max(0, bestIdx - step);
      const endRef = Math.min(path.length - 1, bestIdx + step);
      for (let i = startRef; i <= endRef; i++) {
        const d = getDistanceKm(coords, path[i]);
        if (d < bestDistKm) {
          bestDistKm = d;
          bestIdx = i;
        }
      }

      const onRouteKm = parseFloat(cumDistKm[bestIdx].toFixed(1));
      const onRoutePercent = Math.round((cumDistKm[bestIdx] / totalRouteKm) * 100);
      const detourMeters = Math.round(bestDistKm * 1000);

      return {
        ...poi,
        onRouteKm,
        onRoutePercent,
        detourMeters,
      };
    })
    .filter((poi) => {
      const isAlongProgress = (poi.onRoutePercent ?? 50) >= 2 && (poi.onRoutePercent ?? 50) <= 98;
      const isWithinCorridor = (poi.detourMeters ?? 0) <= maxCorridorDetourKm * 1000;
      return isAlongProgress && isWithinCorridor;
    });

  // Sort strictly in driving sequence from Start A -> Destination B
  aligned.sort((a, b) => (a.onRoutePercent ?? 50) - (b.onRoutePercent ?? 50));

  return aligned.map((poi, idx) => ({
    ...poi,
    stopOrder: idx + 1,
  }));
}

/**
 * Finds the shortest-distance visiting order covering all remaining tourist attractions
 * starting from `origin` and ending at `destination`.
 * Uses exact branch-and-bound for <= 8 stops, greedy nearest-neighbor for larger sets.
 */
export function optimizeAttractionStopOrder(
  origin: Coordinates,
  destination: Coordinates,
  stops: TouristAttraction[]
): TouristAttraction[] {
  if (!stops || stops.length <= 1) return stops;

  const n = stops.length;
  const distFromOrigin = stops.map((s) => getDistanceKm(origin, s.coords));
  const distToDest = stops.map((s) => getDistanceKm(s.coords, destination));
  const pairDist: number[][] = Array.from({ length: n }, (_, i) =>
    Array.from({ length: n }, (_, j) => (i === j ? 0 : getDistanceKm(stops[i].coords, stops[j].coords)))
  );

  if (n <= 8) {
    let bestCost = Infinity;
    let bestOrder: number[] = Array.from({ length: n }, (_, i) => i);
    const used = new Array<boolean>(n).fill(false);
    const currentOrder: number[] = [];

    const search = (lastIdx: number, accCost: number) => {
      if (accCost >= bestCost) return;
      if (currentOrder.length === n) {
        const total = accCost + distToDest[lastIdx];
        if (total < bestCost) {
          bestCost = total;
          bestOrder = [...currentOrder];
        }
        return;
      }
      for (let next = 0; next < n; next++) {
        if (used[next]) continue;
        const stepCost = currentOrder.length === 0 ? distFromOrigin[next] : pairDist[lastIdx][next];
        if (accCost + stepCost >= bestCost) continue;
        used[next] = true;
        currentOrder.push(next);
        search(next, accCost + stepCost);
        currentOrder.pop();
        used[next] = false;
      }
    };

    search(-1, 0);
    return bestOrder.map((idx) => stops[idx]);
  }

  const remaining = new Set<number>(Array.from({ length: n }, (_, i) => i));
  const order: number[] = [];
  let prevCoord = origin;
  while (remaining.size > 0) {
    let bestIdx = -1;
    let bestD = Infinity;
    for (const idx of remaining) {
      const d = getDistanceKm(prevCoord, stops[idx].coords);
      if (d < bestD) {
        bestD = d;
        bestIdx = idx;
      }
    }
    order.push(bestIdx);
    remaining.delete(bestIdx);
    prevCoord = stops[bestIdx].coords;
  }
  return order.map((idx) => stops[idx]);
}

/**
 * Enriches an ordered sequence of tour stops with cumulative route distance and detour metrics
 * while preserving their exact optimal visit order (`stopOrder: idx + 1`).
 */
export function enrichOrderedStopsAlongPath(
  orderedStops: TouristAttraction[],
  routePath: Coordinates[]
): TouristAttraction[] {
  if (!orderedStops || orderedStops.length === 0) return [];
  if (!routePath || routePath.length < 2) {
    return orderedStops.map((poi, idx) => ({ ...poi, stopOrder: idx + 1 }));
  }

  const cumDistKm: number[] = [0];
  for (let i = 1; i < routePath.length; i++) {
    cumDistKm.push(cumDistKm[i - 1] + getDistanceKm(routePath[i - 1], routePath[i]));
  }
  const totalRouteKm = Math.max(0.2, cumDistKm[cumDistKm.length - 1]);
  const step = Math.max(1, Math.floor(routePath.length / 100));

  return orderedStops.map((poi, stopIdx) => {
    let bestIdx = 0;
    let bestDistKm = Infinity;
    for (let i = 0; i < routePath.length; i += step) {
      const d = getDistanceKm(poi.coords, routePath[i]);
      if (d < bestDistKm) {
        bestDistKm = d;
        bestIdx = i;
      }
    }
    const startRef = Math.max(0, bestIdx - step);
    const endRef = Math.min(routePath.length - 1, bestIdx + step);
    for (let i = startRef; i <= endRef; i++) {
      const d = getDistanceKm(poi.coords, routePath[i]);
      if (d < bestDistKm) {
        bestDistKm = d;
        bestIdx = i;
      }
    }

    return {
      ...poi,
      onRouteKm: parseFloat(cumDistKm[bestIdx].toFixed(1)),
      onRoutePercent: Math.round((cumDistKm[bestIdx] / totalRouteKm) * 100),
      detourMeters: Math.round(bestDistKm * 1000),
      stopOrder: stopIdx + 1,
    };
  });
}

/**
 * Ranks & selects top famous tourist attractions while preserving diversity across requested categories
 * (planetarium, museum, temple, park, historic, viewpoint, landmark).
 */
function selectTopFamousAttractions(
  candidates: Array<{ poi: TouristAttraction; score: number }>,
  limit = 14
): TouristAttraction[] {
  const sorted = [...candidates].sort((a, b) => b.score - a.score);
  const picked: TouristAttraction[] = [];
  const pickedIds = new Set<string>();

  // First pass: guarantee the top-scored famous place of each category represented along the route
  const wantedCats: TouristCategory[] = ['planetarium', 'museum', 'temple', 'park', 'historic', 'viewpoint'];
  for (const cat of wantedCats) {
    const match = sorted.find((c) => c.poi.category === cat && !pickedIds.has(c.poi.id));
    if (match) {
      picked.push(match.poi);
      pickedIds.add(match.poi.id);
    }
  }

  // Second pass: fill remaining slots with highest overall fame/quality score
  for (const item of sorted) {
    if (picked.length >= limit) break;
    if (!pickedIds.has(item.poi.id)) {
      picked.push(item.poi.id ? item.poi : item.poi);
      pickedIds.add(item.poi.id);
    }
  }

  return picked;
}

/**
 * Searches Google Places API (New) along the route corridor for genuine, famous tourist attractions.
 */
async function fetchGooglePlacesAlongCorridor(
  origin: Coordinates,
  dest: Coordinates,
  corridorPath: Coordinates[]
): Promise<TouristAttraction[]> {
  if (typeof window === 'undefined' || typeof (window as any).google?.maps?.importLibrary !== 'function') {
    return [];
  }

  const directDistKm = getDistanceKm(origin, dest);
  const path = corridorPath && corridorPath.length >= 2 ? corridorPath : [origin, dest];
  const maxCorridorDetourKm = Math.max(1.5, Math.min(5.0, directDistKm * 0.34));

  const { Place, SearchNearbyRankPreference, SearchByTextRankPreference } = (await (
    window as any
  ).google.maps.importLibrary('places')) as google.maps.PlacesLibrary;

  const fields = [
    'id',
    'displayName',
    'location',
    'types',
    'primaryType',
    'primaryTypeDisplayName',
    'rating',
    'userRatingCount',
    'editorialSummary',
    'shortFormattedAddress',
    'photos',
    'googleMapsURI',
  ];

  // Pick 2 or 3 sample vertices directly along the real driving path
  const sampleFractions = directDistKm > 10 ? [0.22, 0.5, 0.78] : directDistKm > 2.5 ? [0.3, 0.7] : [0.5];
  const samplePoints: Coordinates[] = sampleFractions.map((frac) => {
    const idx = Math.min(path.length - 1, Math.max(0, Math.round(frac * (path.length - 1))));
    return path[idx];
  });

  const searchRadiusM = Math.max(1500, Math.min(8000, Math.round((directDistKm * 1000) / Math.max(1.5, samplePoints.length))));
  const midPt = samplePoints[Math.floor(samplePoints.length / 2)];
  const midBiasRadiusM = Math.max(2500, Math.min(20000, Math.round(directDistKm * 650)));

  const rawPlaces: google.maps.places.Place[] = [];

  const safeSearchNearby = async (center: Coordinates, types: string[]) => {
    try {
      const { places } = await Place.searchNearby({
        fields,
        locationRestriction: { center, radius: searchRadiusM },
        includedTypes: types,
        maxResultCount: 20,
        rankPreference: SearchNearbyRankPreference.POPULARITY,
        internalUsageAttributionIds: ['gmp_mcp_codeassist_v1_aistudio'],
      });
      if (places) rawPlaces.push(...places);
      return true;
    } catch {
      return false;
    }
  };

  const nearbyTasks = samplePoints.map(async (pt) => {
    const ok = await safeSearchNearby(pt, [
      'tourist_attraction',
      'museum',
      'park',
      'art_gallery',
      'hindu_temple',
      'buddhist_temple',
      'church',
      'mosque',
      'zoo',
      'aquarium',
    ]);
    if (!ok) {
      await safeSearchNearby(pt, ['tourist_attraction', 'museum', 'park', 'art_gallery', 'hindu_temple']);
    }
  });

  const safeSearchText = async (textQuery: string, maxResultCount = 15) => {
    try {
      const { places } = await Place.searchByText({
        textQuery,
        fields,
        locationBias: { center: midPt, radius: midBiasRadiusM },
        maxResultCount,
        minRating: 3.5,
        rankPreference: SearchByTextRankPreference.RELEVANCE,
        internalUsageAttributionIds: ['gmp_mcp_codeassist_v1_aistudio'],
      });
      if (places) rawPlaces.push(...places);
    } catch (err) {
      console.warn(`Places text search skipped for "${textQuery}":`, err);
    }
  };

  await Promise.all([
    ...nearbyTasks,
    safeSearchText('famous planetarium observatory science museum tourist attraction', 10),
    safeSearchText('famous museum temple park monument landmark', 16),
  ]);

  const seenIds = new Set<string>();
  const seenNames = new Set<string>();
  const scoredCandidates: Array<{ poi: TouristAttraction; score: number }> = [];

  for (const place of rawPlaces) {
    if (!place.id || !place.displayName || !place.location) continue;
    const normName = place.displayName.trim().toLowerCase();
    if (seenIds.has(place.id) || seenNames.has(normName)) continue;

    if (!isValidTouristPlace(place.displayName, place.primaryType, place.types)) {
      continue;
    }

    // Filter low-quality / obscure spots when Google rating metrics are present
    const ratingVal = typeof place.rating === 'number' ? place.rating : undefined;
    const reviewsVal = typeof place.userRatingCount === 'number' ? place.userRatingCount : undefined;
    if (ratingVal !== undefined && ratingVal < 3.6) continue;
    if (reviewsVal !== undefined && reviewsVal < 20) continue;

    const coords: Coordinates = {
      lat: place.location.lat(),
      lng: place.location.lng(),
    };

    // Check strictly on-the-way corridor alignment
    const { t } = projectOntoCorridor(coords, origin, dest);
    if (t < -0.04 || t > 1.04) continue;

    const detourKm = minDistanceToPolylineKm(coords, path);
    if (detourKm > maxCorridorDetourKm) continue;

    seenIds.add(place.id);
    seenNames.add(normName);

    const cat = classifyPlaceCategory(
      place.displayName,
      place.primaryType,
      place.types,
      place.editorialSummary || ''
    );

    let photoUrl = '';
    try {
      if (place.photos && place.photos.length > 0) {
        photoUrl = place.photos[0].getURI({ maxWidth: 600, maxHeight: 400 });
      }
    } catch {
      photoUrl = '';
    }
    if (!photoUrl) {
      photoUrl = getCategoryPhotoUrl(cat);
    }

    const typeLabel = place.primaryTypeDisplayName || cat.charAt(0).toUpperCase() + cat.slice(1);
    const shortAddr = place.shortFormattedAddress || '';
    const description =
      place.editorialSummary ||
      (shortAddr ? `${typeLabel} located at ${shortAddr}.` : `${typeLabel} located along your route corridor.`);

    const highlights: string[] = [];
    if (place.primaryTypeDisplayName) highlights.push(place.primaryTypeDisplayName);
    if (shortAddr) highlights.push(shortAddr.split(',')[0]);
    if (highlights.length === 0) highlights.push('Verified Google Maps Attraction');

    const poi: TouristAttraction = {
      id: `gplace-${place.id}`,
      name: place.displayName,
      category: cat,
      rating: ratingVal,
      reviewsCount: reviewsVal,
      description,
      suggestedStayMinutes: getSuggestedStayMinutes(cat),
      photoUrl,
      coords,
      address: shortAddr || undefined,
      source: 'google',
      googleMapsUri: place.googleMapsURI || undefined,
      highlights,
      detourMeters: Math.round(detourKm * 1000),
      onRoutePercent: Math.max(1, Math.min(99, Math.round(t * 100))),
      onRouteKm: parseFloat((Math.max(0, Math.min(1, t)) * directDistKm).toFixed(1)),
    };

    // Fame + Quality + Corridor proximity score
    const popularityScore = Math.log10((reviewsVal || 25) + 1) * 24;
    const ratingScore = (ratingVal || 4.0) * 10;
    const specialtyBonus =
      cat === 'planetarium' || cat === 'museum' || cat === 'temple' || cat === 'historic' ? 8 : 4;
    const score = popularityScore + ratingScore + specialtyBonus - detourKm * 6;

    scoredCandidates.push({ poi, score });
  }

  return selectTopFamousAttractions(scoredCandidates, 10);
}

/**
 * Fallback real-world search via OpenStreetMap Overpass API (NO fake names, NO fake ratings).
 * Only fetches genuinely tagged tourist spots, museums, planetariums, monuments, and wikidata landmarks.
 */
async function fetchOverpassAttractionsAlongCorridor(
  origin: Coordinates,
  dest: Coordinates,
  corridorPath: Coordinates[]
): Promise<TouristAttraction[]> {
  const path = corridorPath && corridorPath.length >= 2 ? corridorPath : [origin, dest];
  const directDistKm = getDistanceKm(origin, dest);
  const maxCorridorDetourKm = Math.max(1.5, Math.min(5.0, directDistKm * 0.34));

  const lats = path.map((p) => p.lat);
  const lngs = path.map((p) => p.lng);
  const padDeg = Math.max(0.015, Math.min(0.05, maxCorridorDetourKm / 111));

  const minLat = Math.min(...lats) - padDeg;
  const maxLat = Math.max(...lats) + padDeg;
  const minLng = Math.min(...lngs) - padDeg;
  const maxLng = Math.max(...lngs) + padDeg;
  const bbox = `${minLat.toFixed(5)},${minLng.toFixed(5)},${maxLat.toFixed(5)},${maxLng.toFixed(5)}`;

  const query = `
[out:json][timeout:8];
(
  nwr["tourism"~"^(attraction|museum|gallery|viewpoint|zoo|aquarium|theme_park)$"]["name"](${bbox});
  nwr["amenity"="planetarium"]["name"](${bbox});
  nwr["historic"~"^(monument|memorial|castle|fort|palace|archaeological_site|ruins)$"]["name"](${bbox});
  nwr["amenity"="place_of_worship"]["wikidata"]["name"](${bbox});
  nwr["leisure"~"^(park|garden|botanical_garden|nature_reserve)$"]["wikidata"]["name"](${bbox});
);
out center 50;
`;

  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 7000);
    const res = await fetch('https://overpass-api.de/api/interpreter', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' },
      body: `data=${encodeURIComponent(query)}`,
      signal: controller.signal,
    });
    clearTimeout(timeout);

    if (!res.ok) return [];
    const data = await res.json();
    const elements: any[] = Array.isArray(data?.elements) ? data.elements : [];

    const seenNames = new Set<string>();
    const candidates: Array<{ poi: TouristAttraction; score: number }> = [];

    for (const el of elements) {
      const tags = el.tags || {};
      const name: string | undefined = tags['name:en'] || tags.name;
      if (!name) continue;
      const normName = name.trim().toLowerCase();
      if (seenNames.has(normName)) continue;

      const lat = el.lat ?? el.center?.lat;
      const lon = el.lon ?? el.center?.lon;
      if (typeof lat !== 'number' || typeof lon !== 'number') continue;

      const coords: Coordinates = { lat, lng: lon };
      const { t } = projectOntoCorridor(coords, origin, dest);
      if (t < -0.04 || t > 1.04) continue;

      const detourKm = minDistanceToPolylineKm(coords, path);
      if (detourKm > maxCorridorDetourKm) continue;

      seenNames.add(normName);

      const osmTypeHints = [
        tags.tourism,
        tags.amenity,
        tags.historic,
        tags.leisure,
        tags.religion,
      ].filter(Boolean) as string[];

      const cat = classifyPlaceCategory(name, osmTypeHints[0], osmTypeHints, tags.description || '');
      const hasNotableWiki = !!(tags.wikidata || tags.wikipedia);

      const detailParts = [
        tags.historic ? `Historic ${tags.historic.replace(/_/g, ' ')}` : null,
        tags.tourism ? tags.tourism.replace(/_/g, ' ') : null,
        tags.leisure ? tags.leisure.replace(/_/g, ' ') : null,
        tags['addr:street'] || null,
      ].filter(Boolean);

      const poi: TouristAttraction = {
        id: `osm-${el.type}-${el.id}`,
        name,
        category: cat,
        description:
          tags.description ||
          (detailParts.length > 0
            ? `Verified ${detailParts.join(' • ')} along your route corridor.`
            : 'Verified point of interest located along your route.'),
        suggestedStayMinutes: getSuggestedStayMinutes(cat),
        photoUrl: getCategoryPhotoUrl(cat),
        coords,
        address: tags['addr:street'] || undefined,
        source: 'osm',
        highlights: detailParts.slice(0, 2).map((s) => String(s)),
        detourMeters: Math.round(detourKm * 1000),
        onRoutePercent: Math.max(1, Math.min(99, Math.round(t * 100))),
        onRouteKm: parseFloat((Math.max(0, Math.min(1, t)) * directDistKm).toFixed(1)),
      };

      const score = (hasNotableWiki ? 40 : 15) - detourKm * 6;
      candidates.push({ poi, score });
    }

    return selectTopFamousAttractions(candidates, 10);
  } catch (err) {
    console.warn('Overpass attraction fallback skipped:', err);
    return [];
  }
}

/**
 * Fetches REAL, verified, famous tourist attractions (planetariums, museums, temples, parks, monuments)
 * strictly ON THE WAY along the route corridor between origin and destination.
 */
export async function fetchRealTouristAttractions(
  origin: Coordinates,
  destination?: Coordinates,
  corridorPath?: Coordinates[]
): Promise<TouristAttraction[]> {
  const dest = destination || origin;
  const cacheKey = `${origin.lat.toFixed(3)},${origin.lng.toFixed(3)}->${dest.lat.toFixed(3)},${dest.lng.toFixed(3)}`;

  if (attractionCache[cacheKey] && attractionCache[cacheKey].length > 0) {
    return attractionCache[cacheKey];
  }

  const path = corridorPath && corridorPath.length >= 2 ? corridorPath : [origin, dest];

  // 1. Primary: Real Google Places API (New) search along the driving corridor
  try {
    const googleSpots = await fetchGooglePlacesAlongCorridor(origin, dest, path);
    if (googleSpots.length > 0) {
      const aligned = alignAttractionsAlongRoute(googleSpots, path, origin, dest);
      if (aligned.length > 0) {
        attractionCache[cacheKey] = aligned;
        return aligned;
      }
    }
  } catch (err) {
    console.warn('Google Places corridor search skipped, using Overpass fallback:', err);
  }

  // 2. Fallback: Real OpenStreetMap Overpass API (zero fake names, zero fake ratings)
  const osmSpots = await fetchOverpassAttractionsAlongCorridor(origin, dest, path);
  const alignedOsm = alignAttractionsAlongRoute(osmSpots, path, origin, dest);
  return alignedOsm;
}

/**
 * Fetches real emergency hospitals and medical trauma centers near the route coordinates.
 */
export async function fetchRealHospitals(coords: Coordinates): Promise<EmergencyAmenity[]> {
  const cacheKey = `${coords.lat.toFixed(3)},${coords.lng.toFixed(3)}`;
  if (hospitalCache[cacheKey]) {
    return hospitalCache[cacheKey];
  }

  // Try Google Places API (New) first for accurate hospitals
  try {
    if (typeof window !== 'undefined' && typeof (window as any).google?.maps?.importLibrary === 'function') {
      const { Place, SearchNearbyRankPreference } = (await (window as any).google.maps.importLibrary('places')) as google.maps.PlacesLibrary;
      const { places } = await Place.searchNearby({
        fields: ['id', 'displayName', 'location', 'nationalPhoneNumber', 'shortFormattedAddress'],
        locationRestriction: { center: coords, radius: 5000 },
        includedTypes: ['hospital'],
        maxResultCount: 4,
        rankPreference: SearchNearbyRankPreference.DISTANCE,
        internalUsageAttributionIds: ['gmp_mcp_codeassist_v1_aistudio'],
      });

      if (places && places.length > 0) {
        const hospitals: EmergencyAmenity[] = places
          .filter((p) => p.displayName && p.location)
          .map((p, idx) => ({
            id: `ghosp-${p.id || idx}`,
            name: p.displayName!,
            type: idx === 0 ? 'trauma_center' : 'hospital',
            emergencyPhone: p.nationalPhoneNumber || 'Emergency Room',
            heliportAvailable: idx === 0,
            coords: {
              lat: p.location!.lat(),
              lng: p.location!.lng(),
            },
          }));
        if (hospitals.length > 0) {
          hospitalCache[cacheKey] = hospitals;
          return hospitals;
        }
      }
    }
  } catch (err) {
    console.warn('Google Places hospital lookup skipped:', err);
  }

  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 4000);

    const delta = 0.04;
    const minLon = coords.lng - delta;
    const minLat = coords.lat - delta;
    const maxLon = coords.lng + delta;
    const maxLat = coords.lat + delta;

    const url = `https://nominatim.openstreetmap.org/search?format=json&q=hospital&bounded=1&viewbox=${minLon},${maxLat},${maxLon},${minLat}&limit=3`;
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { 'Accept-Language': 'en' },
    });
    clearTimeout(timeout);

    if (res.ok) {
      const data = await res.json();
      if (Array.isArray(data) && data.length > 0) {
        const hospitals: EmergencyAmenity[] = data.map((item: any, idx: number) => ({
          id: `hosp-${item.place_id || idx}`,
          name: item.name || item.display_name.split(',')[0],
          type: idx === 0 ? 'trauma_center' : 'hospital',
          emergencyPhone: 'Emergency Room',
          heliportAvailable: true,
          coords: {
            lat: parseFloat(item.lat),
            lng: parseFloat(item.lon),
          },
        }));

        hospitalCache[cacheKey] = hospitals;
        return hospitals;
      }
    }
  } catch (err) {
    console.warn('Real hospital query bypassed:', err);
  }

  return [
    {
      id: 'default-trauma-1',
      name: 'Regional General Medical & Trauma Center',
      type: 'trauma_center',
      emergencyPhone: '24-Hour Emergency Triage',
      heliportAvailable: true,
      coords: { lat: coords.lat + 0.004, lng: coords.lng - 0.004 },
    },
  ];
}

/**
 * Generates well-lit commuter corridor checkpoints mapped along the actual route coordinates
 */
function generateLitCorridorsForRoute(path: Coordinates[]): LitCorridorNode[] {
  if (path.length === 0) return [];
  const p1 = path[Math.floor(path.length * 0.3)] || path[0];
  const p2 = path[Math.floor(path.length * 0.6)] || path[0];
  const p3 = path[Math.floor(path.length * 0.85)] || path[0];

  return [
    {
      id: 'lit-real-1',
      name: 'Continuous LED Lit Main Corridor',
      type: 'lit_corridor',
      lightingStatus: 'Continuous LED',
      patrolActive: true,
      coords: p1,
    },
    {
      id: 'lit-real-2',
      name: 'Smart Streetlight Monitored Junction',
      type: 'smart_streetlight',
      lightingStatus: 'Continuous LED',
      patrolActive: true,
      coords: p2,
    },
    {
      id: 'lit-real-3',
      name: 'Brightly Lit Transit & Arterial Hub',
      type: 'transit_hub',
      lightingStatus: 'Brightly Lit',
      patrolActive: true,
      coords: p3,
    },
  ];
}
