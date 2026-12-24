import { Coordinates, RouteOption, TravelModeId, RoadIncident, TouristAttraction, LitCorridorNode, EmergencyAmenity, TrafficSegment } from '../types.ts';
import touristLandmarkImg from '../assets/images/mode_tourist_landmark_1796205808661.jpg';
import heroTravelImg from '../assets/images/navora_hero_travel_1796205808397.jpg';
import commuterBoulevardImg from '../assets/images/mode_commuter_boulevard_1796205809636.jpg';

// Helper to compute distance in km between two lat/lng coordinates (Haversine formula)
export function getDistanceKm(coord1: Coordinates, coord2: Coordinates): number {
  const R = 6371; // Earth radius in km
  const dLat = ((coord2.lat - coord1.lat) * Math.PI) / 180;
  const dLon = ((coord2.lng - coord1.lng) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((coord1.lat * Math.PI) / 180) *
      Math.cos((coord2.lat * Math.PI) / 180) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

/**
 * Returns how many kilometres away a tourist attraction is from the starting point.
 * Prefers exact road/leg distance along the active route when available, falling back
 * to direct Haversine distance from origin when unselected or off-corridor.
 */
export function getAttractionDistanceFromStartKm(
  poi: TouristAttraction,
  origin?: Coordinates | null
): number | null {
  const directKm = origin ? getDistanceKm(origin, poi.coords) : null;
  if (typeof poi.distanceFromStartKm === 'number' && Number.isFinite(poi.distanceFromStartKm)) {
    const km = directKm !== null ? Math.max(poi.distanceFromStartKm, directKm) : poi.distanceFromStartKm;
    return parseFloat(km.toFixed(1));
  }
  if (typeof poi.onRouteKm === 'number' && Number.isFinite(poi.onRouteKm)) {
    if ((poi.detourMeters ?? 0) <= 300 || poi.stopOrder !== undefined) {
      const km = directKm !== null ? Math.max(poi.onRouteKm, directKm) : poi.onRouteKm;
      return parseFloat(km.toFixed(1));
    }
    if (directKm !== null) {
      return parseFloat(directKm.toFixed(1));
    }
    return parseFloat(poi.onRouteKm.toFixed(1));
  }
  if (directKm !== null) {
    return parseFloat(directKm.toFixed(1));
  }
  return null;
}

// Generate smooth intermediate polyline coordinates between origin and destination with custom offsets
export function generatePath(
  start: Coordinates,
  end: Coordinates,
  midWaypoints: Coordinates[] = [],
  numSteps = 12
): Coordinates[] {
  const points: Coordinates[] = [start, ...midWaypoints, end];
  const path: Coordinates[] = [];

  for (let i = 0; i < points.length - 1; i++) {
    const p1 = points[i];
    const p2 = points[i + 1];
    for (let s = 0; s < numSteps; s++) {
      const t = s / numSteps;
      // Add slight organic curve to represent road grid
      const jitterLat = Math.sin(t * Math.PI) * (i % 2 === 0 ? 0.0018 : -0.0018);
      const jitterLng = Math.sin(t * Math.PI) * (i % 2 === 0 ? -0.0022 : 0.0014);
      path.push({
        lat: p1.lat + (p2.lat - p1.lat) * t + jitterLat,
        lng: p1.lng + (p2.lng - p1.lng) * t + jitterLng,
      });
    }
  }
  path.push(end);
  return path;
}

export function computePathLengthKm(path: Coordinates[]): number {
  if (!path || path.length < 2) return 0;
  let total = 0;
  for (let i = 0; i < path.length - 1; i++) {
    total += getDistanceKm(path[i], path[i + 1]);
  }
  return total;
}

/**
 * Ensures every route has contiguous TrafficSegment slices along its path:
 * - Preserves live Google Routes speedPaths when available (merging adjacent equal-speed runs).
 * - When per-segment live data is unavailable, reflects measured aggregate trafficLevel uniformly
 *   without inventing fake localized yellow/red bottlenecks at arbitrary coordinates.
 */
export function buildTrafficSegmentsFromRoute(
  path: Coordinates[],
  _clearTrafficPercent?: number,
  trafficLevel?: RouteOption['trafficLevel'],
  existingSegments?: TrafficSegment[]
): TrafficSegment[] {
  if (existingSegments && existingSegments.length > 0) {
    const merged: TrafficSegment[] = [];
    for (const seg of existingSegments) {
      if (!seg.path || seg.path.length < 2) continue;
      const last = merged[merged.length - 1];
      if (last && last.speed === seg.speed) {
        const firstNew = seg.path[0];
        const prevEnd = last.path[last.path.length - 1];
        const isDuplicateJoint =
          Math.abs(firstNew.lat - prevEnd.lat) < 1e-6 &&
          Math.abs(firstNew.lng - prevEnd.lng) < 1e-6;
        last.path.push(...(isDuplicateJoint ? seg.path.slice(1) : seg.path));
      } else {
        const clonedPath = [...seg.path];
        if (last) {
          const prevEnd = last.path[last.path.length - 1];
          const firstNew = clonedPath[0];
          const isSamePt =
            Math.abs(firstNew.lat - prevEnd.lat) < 1e-6 &&
            Math.abs(firstNew.lng - prevEnd.lng) < 1e-6;
          // Bridge hairline gaps between adjacent Google speed segments (< 200m)
          if (!isSamePt && getDistanceKm(prevEnd, firstNew) < 0.2) {
            clonedPath.unshift(prevEnd);
          }
        }
        merged.push({ path: clonedPath, speed: seg.speed });
      }
    }
    if (merged.length > 0) {
      return merged;
    }
  }

  if (!path || path.length < 2) {
    return [];
  }

  const uniformSpeed: TrafficSegment['speed'] =
    trafficLevel === 'congested' || trafficLevel === 'heavy'
      ? 'TRAFFIC_JAM'
      : trafficLevel === 'moderate'
      ? 'SLOW'
      : 'NORMAL';

  return [{ path: [...path], speed: uniformSpeed }];
}

/**
 * Dynamically generates realistic localized road incidents around ANY route coordinates worldwide
 */
export function generateDynamicIncidents(origin: Coordinates, destination: Coordinates): RoadIncident[] {
  const midLat = (origin.lat + destination.lat) / 2;
  const midLng = (origin.lng + destination.lng) / 2;
  const latDelta = destination.lat - origin.lat;
  const lngDelta = destination.lng - origin.lng;

  return [
    {
      id: 'inc-closure-1',
      type: 'closure',
      title: 'Main Arterial Bridge Repair - Full Closure',
      description: 'Northbound express lanes closed for structural joint maintenance. Heavy detour required.',
      affectedRoad: 'Central Express Boulevard & 4th Avenue Overpass',
      severity: 'critical',
      delayMinutes: 26,
      reportedAgo: '12 mins ago',
      coords: {
        lat: origin.lat + latDelta * 0.45 + 0.002,
        lng: origin.lng + lngDelta * 0.45 - 0.003,
      },
      avoidableByDetour: true,
    },
    {
      id: 'inc-accident-2',
      type: 'accident',
      title: 'Multi-Vehicle Collision Blocking 2 Lanes',
      description: '3-vehicle crash blocking right and center lanes. Emergency towing on site.',
      affectedRoad: 'Regional Highway Parkway Westbound',
      severity: 'critical',
      delayMinutes: 18,
      reportedAgo: '8 mins ago',
      coords: {
        lat: origin.lat + latDelta * 0.72 - 0.002,
        lng: origin.lng + lngDelta * 0.72 + 0.003,
      },
      avoidableByDetour: true,
    },
    {
      id: 'inc-construction-3',
      type: 'construction',
      title: 'Active Utility Trenching & Resurfacing',
      description: 'Alternating one-way traffic controlled by flaggers. Slowdowns expected.',
      affectedRoad: 'Market Crossway Corridor',
      severity: 'moderate',
      delayMinutes: 10,
      reportedAgo: '35 mins ago',
      coords: {
        lat: midLat - 0.004,
        lng: midLng + 0.005,
      },
      avoidableByDetour: true,
    },
    {
      id: 'inc-hazard-4',
      type: 'hazard',
      title: 'Debris & Stalled Vehicle in Median',
      description: 'Highway patrol warning drivers to reduce speed.',
      affectedRoad: 'Metro Gateway Expressway',
      severity: 'low',
      delayMinutes: 6,
      reportedAgo: '18 mins ago',
      coords: {
        lat: origin.lat + latDelta * 0.25,
        lng: origin.lng + lngDelta * 0.25 + 0.004,
      },
      avoidableByDetour: true,
    },
  ];
}

/**
 * Dynamically generates tourist attractions along ANY route in the world
 */
export function generateDynamicAttractions(origin: Coordinates, destination: Coordinates): TouristAttraction[] {
  const latDelta = destination.lat - origin.lat;
  const lngDelta = destination.lng - origin.lng;

  const rawSpots: TouristAttraction[] = [
    {
      id: 'tourist-poi-1',
      name: 'Grand City Plaza & Monument',
      category: 'landmark',
      rating: 4.8,
      reviewsCount: 19400,
      description: 'Historic civic square featuring ornate architecture, public sculptures, and artisanal cafes.',
      suggestedStayMinutes: 35,
      photoUrl: touristLandmarkImg,
      coords: {
        lat: origin.lat + latDelta * 0.28 + 0.004,
        lng: origin.lng + lngDelta * 0.28 - 0.004,
      },
    },
    {
      id: 'tourist-poi-2',
      name: 'Panoramic Skyline Viewpoint',
      category: 'viewpoint',
      rating: 4.9,
      reviewsCount: 24200,
      description: 'Elevated scenic terrace offering 360-degree vistas across the metropolitan skyline.',
      suggestedStayMinutes: 40,
      photoUrl: heroTravelImg,
      coords: {
        lat: origin.lat + latDelta * 0.55 + 0.006,
        lng: origin.lng + lngDelta * 0.55 + 0.005,
      },
    },
    {
      id: 'tourist-poi-3',
      name: 'Heritage Cultural District & Art Walk',
      category: 'culture',
      rating: 4.7,
      reviewsCount: 16800,
      description: 'Vibrant cultural promenade packed with galleries, vintage boutique bookshops and local markets.',
      suggestedStayMinutes: 45,
      photoUrl: commuterBoulevardImg,
      coords: {
        lat: origin.lat + latDelta * 0.78 - 0.003,
        lng: origin.lng + lngDelta * 0.78 + 0.004,
      },
    },
  ];

  return rawSpots.map((spot, idx) => {
    const distKm = parseFloat(getDistanceKm(origin, spot.coords).toFixed(1));
    return {
      ...spot,
      onRouteKm: distKm,
      distanceFromStartKm: distKm,
      stopOrder: idx + 1,
    };
  });
}

/**
 * Dynamically generates well-lit commuter checkpoints along ANY route
 */
export function generateDynamicLitCorridors(origin: Coordinates, destination: Coordinates): LitCorridorNode[] {
  const latDelta = destination.lat - origin.lat;
  const lngDelta = destination.lng - origin.lng;

  return [
    {
      id: 'lit-dynamic-1',
      name: 'Continuous LED Main Arterial',
      type: 'lit_corridor',
      lightingStatus: 'Continuous LED',
      patrolActive: true,
      coords: {
        lat: origin.lat + latDelta * 0.35 - 0.002,
        lng: origin.lng + lngDelta * 0.35 + 0.002,
      },
    },
    {
      id: 'lit-dynamic-2',
      name: 'Smart Streetlight Boulevard Junction',
      type: 'smart_streetlight',
      lightingStatus: 'Continuous LED',
      patrolActive: true,
      coords: {
        lat: origin.lat + latDelta * 0.58 + 0.001,
        lng: origin.lng + lngDelta * 0.58 - 0.002,
      },
    },
    {
      id: 'lit-dynamic-3',
      name: 'Brightly Lit Commuter Transit Interchange',
      type: 'transit_hub',
      lightingStatus: 'Brightly Lit',
      patrolActive: true,
      coords: {
        lat: origin.lat + latDelta * 0.82 + 0.002,
        lng: origin.lng + lngDelta * 0.82 - 0.001,
      },
    },
  ];
}

/**
 * Dynamically generates emergency amenities along ANY route
 */
export function generateDynamicEmergencyAmenities(origin: Coordinates, destination: Coordinates): EmergencyAmenity[] {
  const midLat = (origin.lat + destination.lat) / 2;
  const midLng = (origin.lng + destination.lng) / 2;

  return [
    {
      id: 'em-dyn-1',
      name: 'Regional Level 1 Trauma Center & ER',
      type: 'trauma_center',
      emergencyPhone: '911 / (Emergency Dispatch)',
      heliportAvailable: true,
      coords: {
        lat: midLat + 0.003,
        lng: midLng - 0.004,
      },
    },
    {
      id: 'em-dyn-2',
      name: 'Central Fire Rescue & Paramedic Base',
      type: 'fire_station',
      emergencyPhone: '911',
      coords: {
        lat: origin.lat + (destination.lat - origin.lat) * 0.25 - 0.003,
        lng: origin.lng + (destination.lng - origin.lng) * 0.25 + 0.002,
      },
    },
  ];
}

/**
 * Calculate routes customized for the user's selected mode for ANY pair of coordinates worldwide!
 */
export function computeModeRoutes(
  origin: Coordinates,
  destination: Coordinates,
  mode: TravelModeId,
  avoidClosures: boolean,
  activeIncidents?: RoadIncident[]
): RouteOption[] {
  const directDist = Math.max(1.2, getDistanceKm(origin, destination));
  const midLat = (origin.lat + destination.lat) / 2;
  const midLng = (origin.lng + destination.lng) / 2;
  const latDelta = destination.lat - origin.lat;
  const lngDelta = destination.lng - origin.lng;

  // Use provided incidents or dynamically generate contextually along this route
  const incidents = activeIncidents || generateDynamicIncidents(origin, destination);

  const conflictingIncidents = incidents.filter((inc) => {
    const distToMid = getDistanceKm(inc.coords, { lat: midLat, lng: midLng });
    return distToMid < Math.max(2.5, directDist * 0.4);
  });

  const hasClosureImpact = conflictingIncidents.some((inc) => inc.type === 'closure' || inc.type === 'accident');

  if (mode === 'tourist') {
    // Tourist Mode: Weaves along sights, scenic viewpoints, photo stops
    const scenicWaypoint1: Coordinates = {
      lat: origin.lat + latDelta * 0.35 + 0.006,
      lng: origin.lng + lngDelta * 0.35 - 0.007,
    };
    const scenicWaypoint2: Coordinates = {
      lat: origin.lat + latDelta * 0.7 + 0.005,
      lng: origin.lng + lngDelta * 0.7 + 0.006,
    };

    const touristPath = generatePath(origin, destination, [scenicWaypoint1, scenicWaypoint2], 10);
    const relevantAttractions = generateDynamicAttractions(origin, destination);

    const primaryRoute: RouteOption = {
      id: 'route-tourist-scenic',
      name: 'Scenic Cultural Promenade & Landmarks',
      mode: 'tourist',
      distanceKm: parseFloat((directDist * 1.32).toFixed(1)),
      durationMinutes: Math.round(directDist * 3.2) + (avoidClosures && hasClosureImpact ? 0 : 5),
      summary: 'Passes top local sights, scenic skyline lookouts & pedestrian cultural avenues',
      path: touristPath,
      isRecommended: true,
      tollCostUSD: 0,
      estimatedFuelLiters: parseFloat((directDist * 0.11).toFixed(1)),
      carbonKg: parseFloat((directDist * 0.22).toFixed(1)),
      safetyScore: 95,
      scenicScore: 98,
      trafficLevel: 'clear',
      touristAttractions: relevantAttractions,
      conflictingIncidents: avoidClosures ? [] : conflictingIncidents,
      steps: [
        {
          instruction: 'Depart toward the landmark-lined boulevard',
          distance: `${(directDist * 0.15).toFixed(1)} km`,
          duration: '3 mins',
          coords: origin,
        },
        {
          instruction: `Pass ${relevantAttractions[0]?.name || 'Grand Civic Plaza'} (Suggested 35 min stop)`,
          distance: `${(directDist * 0.4).toFixed(1)} km`,
          duration: '7 mins',
          coords: scenicWaypoint1,
        },
        {
          instruction: `Continue through ${relevantAttractions[1]?.name || 'Skyline Viewpoint Corridor'}`,
          distance: `${(directDist * 0.45).toFixed(1)} km`,
          duration: '8 mins',
          coords: scenicWaypoint2,
        },
        {
          instruction: 'Arrive at destination with visitor promenade entrance',
          distance: `${(directDist * 0.32).toFixed(1)} km`,
          duration: '5 mins',
          coords: destination,
        },
      ],
    };

    const altRoute: RouteOption = {
      id: 'route-tourist-direct',
      name: 'Direct Commercial Boulevard (Fewer Sights)',
      mode: 'tourist',
      distanceKm: parseFloat((directDist * 1.05).toFixed(1)),
      durationMinutes: Math.round(directDist * 2.3),
      summary: 'Direct route with fewer viewpoints and landmark photo stops',
      path: generatePath(origin, destination, [], 10),
      isRecommended: false,
      tollCostUSD: 0,
      estimatedFuelLiters: parseFloat((directDist * 0.08).toFixed(1)),
      carbonKg: parseFloat((directDist * 0.18).toFixed(1)),
      safetyScore: 88,
      scenicScore: 62,
      trafficLevel: 'moderate',
      touristAttractions: relevantAttractions.slice(0, 1),
      steps: [
        {
          instruction: 'Proceed directly along central arterial avenue',
          distance: `${(directDist * 0.6).toFixed(1)} km`,
          duration: '8 mins',
          coords: origin,
        },
        {
          instruction: 'Continue straight to destination',
          distance: `${(directDist * 0.45).toFixed(1)} km`,
          duration: '6 mins',
          coords: destination,
        },
      ],
    };

    return [primaryRoute, altRoute];
  }

  if (mode === 'emergency') {
    // Emergency Mode: Shortest possible travel time, clearance lanes, hospital beacons
    const detourOffset = avoidClosures || hasClosureImpact ? 0.008 : 0.002;
    const emergencyWaypoint: Coordinates = {
      lat: midLat + detourOffset,
      lng: midLng - detourOffset,
    };

    const emergencyPath = generatePath(origin, destination, [emergencyWaypoint], 8);
    const altEmergencyPath = generatePath(origin, destination, [], 8);
    const emergencyAmenities = generateDynamicEmergencyAmenities(origin, destination);

    const primaryRoute: RouteOption = {
      id: 'route-emergency-express',
      name: 'Least Congested & Shortest Route',
      mode: 'emergency',
      distanceKm: parseFloat((directDist * 1.06).toFixed(1)),
      durationMinutes: Math.max(3, Math.round(directDist * 1.5)), // Fastest ETA
      summary: '94% clear green corridor • 0m live delay • Priority arterial bypass',
      path: emergencyPath,
      isRecommended: true,
      tollCostUSD: 0,
      estimatedFuelLiters: parseFloat((directDist * 0.12).toFixed(1)),
      carbonKg: parseFloat((directDist * 0.25).toFixed(1)),
      safetyScore: 92,
      scenicScore: 48,
      trafficLevel: 'clear',
      clearTrafficPercent: 94,
      trafficDelayMinutes: 0,
      deviationPercent: 6,
      turnCount: 3,
      trafficSegments: buildTrafficSegmentsFromRoute(emergencyPath, 94, 'clear'),
      emergencyAmenities: emergencyAmenities,
      conflictingIncidents: [],
      steps: [
        {
          instruction: 'Immediate dispatch onto wide arterial express corridor with clear green traffic flow',
          distance: `${(directDist * 0.35).toFixed(1)} km`,
          duration: '2 mins',
          coords: origin,
          warning: 'Clear green lane active',
        },
        {
          instruction: 'Unobstructed high-speed bypass around congested zones',
          distance: `${(directDist * 0.45).toFixed(1)} km`,
          duration: '3 mins',
          coords: emergencyWaypoint,
        },
        {
          instruction: 'Direct approach to destination with Level 1 Trauma Center nearby',
          distance: `${(directDist * 0.26).toFixed(1)} km`,
          duration: '2 mins',
          coords: destination,
        },
      ],
    };

    const altRoute: RouteOption = {
      id: 'route-emergency-standard',
      name: 'Low-Congestion Direct Arterial',
      mode: 'emergency',
      distanceKm: parseFloat((directDist * 1.02).toFixed(1)),
      durationMinutes: Math.max(4, Math.round(directDist * 1.85)),
      summary: '78% clear yellow/green arterial • +2m mild slowdown • Direct low-deviation path',
      path: altEmergencyPath,
      isRecommended: false,
      tollCostUSD: 0,
      estimatedFuelLiters: parseFloat((directDist * 0.13).toFixed(1)),
      carbonKg: parseFloat((directDist * 0.27).toFixed(1)),
      safetyScore: 88,
      scenicScore: 44,
      trafficLevel: 'moderate',
      clearTrafficPercent: 78,
      trafficDelayMinutes: 2,
      deviationPercent: 2,
      turnCount: 2,
      trafficSegments: buildTrafficSegmentsFromRoute(altEmergencyPath, 78, 'moderate'),
      emergencyAmenities: emergencyAmenities.slice(0, 1),
      conflictingIncidents: avoidClosures ? [] : conflictingIncidents,
      steps: [
        {
          instruction: 'Proceed via direct wide arterial with light yellow traffic zones',
          distance: `${(directDist * 0.5).toFixed(1)} km`,
          duration: '4 mins',
          coords: origin,
        },
        {
          instruction: 'Continue straight through minor yellow slowdown to destination',
          distance: `${(directDist * 0.52).toFixed(1)} km`,
          duration: '4 mins',
          coords: destination,
        },
      ],
    };

    return [primaryRoute, altRoute];
  }

  // Commuter Mode: Single best low-congestion, cost-effective route on good, wide, well-lit roads
  const commuterWaypoint: Coordinates = {
    lat: origin.lat + latDelta * 0.5 - 0.004,
    lng: origin.lng + lngDelta * 0.5 + 0.005,
  };
  const commuterPath = generatePath(origin, destination, [commuterWaypoint], 10);
  const litCorridors = generateDynamicLitCorridors(origin, destination);
  const fuelLiters1 = parseFloat((directDist * 0.068).toFixed(2));
  const fuelCost1 = parseFloat((fuelLiters1 * 1.15).toFixed(2));

  const primaryRoute: RouteOption = {
    id: 'route-commuter-eco-clear',
    name: 'Best Low-Congestion Cost-Effective Route',
    mode: 'commuter',
    distanceKm: parseFloat((directDist * 1.08).toFixed(1)),
    durationMinutes: Math.round(directDist * 2.1),
    summary: `~$${fuelCost1.toFixed(2)} fuel (${fuelLiters1} L) • 95% clear (least congested) • 97/100 wide smooth roads • 98/100 well-lit`,
    path: commuterPath,
    isRecommended: true,
    tollCostUSD: 0,
    estimatedFuelLiters: fuelLiters1,
    estimatedFuelCostUSD: fuelCost1,
    carbonKg: parseFloat((directDist * 0.14).toFixed(1)),
    safetyScore: 97,
    lightingScore: 98,
    roadQualityScore: 97,
    scenicScore: 72,
    trafficLevel: 'clear',
    clearTrafficPercent: 95,
    trafficDelayMinutes: 0,
    trafficSegments: buildTrafficSegmentsFromRoute(commuterPath, 95, 'clear'),
    litCorridors,
    conflictingIncidents: avoidClosures ? [] : conflictingIncidents,
    steps: [
      {
        instruction: 'Merge onto wide, continuously LED-lit multi-lane boulevard with least congestion',
        distance: `${(directDist * 0.4).toFixed(1)} km`,
        duration: '3 mins',
        coords: origin,
      },
      {
        instruction: 'Cruise smoothly along wide arterial past Smart Streetlight Junction with zero stop-and-go congestion',
        distance: `${(directDist * 0.4).toFixed(1)} km`,
        duration: '4 mins',
        coords: commuterWaypoint,
      },
      {
        instruction: 'Arrive via wide, clear, cost-effective illuminated avenue',
        distance: `${(directDist * 0.28).toFixed(1)} km`,
        duration: '3 mins',
        coords: destination,
      },
    ],
  };

  return [primaryRoute];
}
