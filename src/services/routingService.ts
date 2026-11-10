import { Coordinates, RouteOption, TravelModeId, RoadIncident, TouristAttraction, StudentSafeZone, EmergencyAmenity } from '../types.ts';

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

  return [
    {
      id: 'tourist-poi-1',
      name: 'Grand City Plaza & Monument',
      category: 'landmark',
      rating: 4.8,
      reviewsCount: 19400,
      description: 'Historic civic square featuring ornate architecture, public sculptures, and artisanal cafes.',
      suggestedStayMinutes: 35,
      photoUrl: 'https://images.unsplash.com/photo-1518709268805-4e9042af9f23?w=600&auto=format&fit=crop&q=80',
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
      photoUrl: 'https://images.unsplash.com/photo-1501594907352-04cda38ebc29?w=600&auto=format&fit=crop&q=80',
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
      photoUrl: 'https://images.unsplash.com/photo-1541872703-74c5e44368f9?w=600&auto=format&fit=crop&q=80',
      coords: {
        lat: origin.lat + latDelta * 0.78 - 0.003,
        lng: origin.lng + lngDelta * 0.78 + 0.004,
      },
    },
  ];
}

/**
 * Dynamically generates student safe zones along ANY route
 */
export function generateDynamicSafeZones(origin: Coordinates, destination: Coordinates): StudentSafeZone[] {
  const latDelta = destination.lat - origin.lat;
  const lngDelta = destination.lng - origin.lng;

  return [
    {
      id: 'sz-dynamic-1',
      name: 'University Campus Safety Escort Station',
      type: 'campus_hub',
      lightingStatus: 'Continuous LED',
      patrolActive: true,
      coords: {
        lat: origin.lat + latDelta * 0.35 - 0.002,
        lng: origin.lng + lngDelta * 0.35 + 0.002,
      },
    },
    {
      id: 'sz-dynamic-2',
      name: 'Emergency Blue-Light Call Box #22',
      type: 'blue_light_phone',
      lightingStatus: 'Continuous LED',
      patrolActive: true,
      coords: {
        lat: origin.lat + latDelta * 0.58 + 0.001,
        lng: origin.lng + lngDelta * 0.58 - 0.002,
      },
    },
    {
      id: 'sz-dynamic-3',
      name: 'Rapid Student Transit Interchange',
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

  if (mode === 'student') {
    // Student Mode: Highest safety score, 100% lit streets, university escort hubs
    const safeWaypoint: Coordinates = {
      lat: origin.lat + latDelta * 0.5 - 0.003,
      lng: origin.lng + lngDelta * 0.5 + 0.004,
    };

    const studentPath = generatePath(origin, destination, [safeWaypoint], 10);
    const relevantSafeZones = generateDynamicSafeZones(origin, destination);

    const primaryRoute: RouteOption = {
      id: 'route-student-safest',
      name: 'Verified Safe Student Corridor',
      mode: 'student',
      distanceKm: parseFloat((directDist * 1.14).toFixed(1)),
      durationMinutes: Math.round(directDist * 2.6),
      summary: '100% continuous street lighting, 3 Blue-Light emergency phones & security patrol',
      path: studentPath,
      isRecommended: true,
      tollCostUSD: 0,
      estimatedFuelLiters: parseFloat((directDist * 0.07).toFixed(1)),
      carbonKg: parseFloat((directDist * 0.15).toFixed(1)),
      safetyScore: 99,
      scenicScore: 78,
      trafficLevel: 'clear',
      safeZones: relevantSafeZones,
      conflictingIncidents: avoidClosures ? [] : conflictingIncidents,
      steps: [
        {
          instruction: 'Follow University Avenue equipped with high-intensity LED streetlamps',
          distance: `${(directDist * 0.3).toFixed(1)} km`,
          duration: '3 mins',
          coords: origin,
        },
        {
          instruction: 'Pass Campus Safety Escort Station & Blue-Light Call Box #22',
          distance: `${(directDist * 0.5).toFixed(1)} km`,
          duration: '6 mins',
          coords: safeWaypoint,
        },
        {
          instruction: 'Cross at signalized pedestrian sanctuary into Student Transit Hub',
          distance: `${(directDist * 0.34).toFixed(1)} km`,
          duration: '4 mins',
          coords: destination,
        },
      ],
    };

    const altRoute: RouteOption = {
      id: 'route-student-transit',
      name: 'Campus Rapid Bus Link & Walk',
      mode: 'student',
      distanceKm: parseFloat((directDist * 1.08).toFixed(1)),
      durationMinutes: Math.round(directDist * 2.1),
      summary: 'Free student pass transit line with monitored camera stations',
      path: generatePath(origin, destination, [], 10),
      isRecommended: false,
      tollCostUSD: 0,
      estimatedFuelLiters: 0,
      carbonKg: 0.04,
      safetyScore: 93,
      scenicScore: 68,
      trafficLevel: 'clear',
      safeZones: relevantSafeZones.slice(0, 1),
      steps: [
        {
          instruction: 'Walk 100m to monitored transit platform',
          distance: '0.1 km',
          duration: '2 mins',
          coords: origin,
        },
        {
          instruction: 'Board Rapid Student Express Bus (Direct route)',
          distance: `${directDist.toFixed(1)} km`,
          duration: '7 mins',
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
    const emergencyAmenities = generateDynamicEmergencyAmenities(origin, destination);

    const primaryRoute: RouteOption = {
      id: 'route-emergency-express',
      name: 'Priority Rapid Emergency Corridor',
      mode: 'emergency',
      distanceKm: parseFloat((directDist * 1.06).toFixed(1)),
      durationMinutes: Math.max(3, Math.round(directDist * 1.5)), // Fastest ETA
      summary: `Fastest possible ETA. Bypasses all road closures & collisions (Saves ~14 mins)`,
      path: emergencyPath,
      isRecommended: true,
      tollCostUSD: 0,
      estimatedFuelLiters: parseFloat((directDist * 0.12).toFixed(1)),
      carbonKg: parseFloat((directDist * 0.25).toFixed(1)),
      safetyScore: 92,
      scenicScore: 48,
      trafficLevel: 'clear',
      emergencyAmenities: emergencyAmenities,
      conflictingIncidents: [],
      steps: [
        {
          instruction: 'Immediate dispatch onto wide arterial express corridor with green wave signals',
          distance: `${(directDist * 0.35).toFixed(1)} km`,
          duration: '2 mins',
          coords: origin,
          warning: 'Priority lane active',
        },
        {
          instruction: 'Unobstructed high-speed bypass around construction / accident zones',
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
      name: 'Standard Route (Heavy Traffic Jam)',
      mode: 'emergency',
      distanceKm: parseFloat((directDist * 1.0).toFixed(1)),
      durationMinutes: Math.round(directDist * 3.4),
      summary: 'Shorter distance but suffers from +18m backlog due to multi-vehicle incident',
      path: generatePath(origin, destination, [], 8),
      isRecommended: false,
      tollCostUSD: 0,
      estimatedFuelLiters: parseFloat((directDist * 0.16).toFixed(1)),
      carbonKg: parseFloat((directDist * 0.32).toFixed(1)),
      safetyScore: 78,
      scenicScore: 42,
      trafficLevel: 'congested',
      emergencyAmenities: emergencyAmenities.slice(0, 1),
      conflictingIncidents: conflictingIncidents,
      steps: [
        {
          instruction: 'Proceed via downtown expressway',
          distance: `${(directDist * 0.5).toFixed(1)} km`,
          duration: '4 mins',
          coords: origin,
        },
        {
          instruction: 'Severe congestion: 2 lanes blocked due to crash. Expect heavy delays (+18m)',
          distance: `${(directDist * 0.5).toFixed(1)} km`,
          duration: '14 mins',
          coords: destination,
          warning: 'High congestion ahead',
        },
      ],
    };

    return [primaryRoute, altRoute];
  }

  // Commuter Mode: $0.00 Tolls, minimal stop-and-go, fuel efficiency
  const commuterWaypoint: Coordinates = {
    lat: origin.lat + latDelta * 0.5 - 0.004,
    lng: origin.lng + lngDelta * 0.5 + 0.005,
  };

  const primaryRoute: RouteOption = {
    id: 'route-commuter-tollfree',
    name: 'Toll-Free Smooth Flow Parkway',
    mode: 'commuter',
    distanceKm: parseFloat((directDist * 1.1).toFixed(1)),
    durationMinutes: Math.round(directDist * 2.2),
    summary: 'Zero tolls ($0.00 saved $7.50), optimized for fuel economy and smooth traffic flow',
    path: generatePath(origin, destination, [commuterWaypoint], 10),
    isRecommended: true,
    tollCostUSD: 0.0,
    estimatedFuelLiters: parseFloat((directDist * 0.065).toFixed(1)),
    carbonKg: parseFloat((directDist * 0.14).toFixed(1)),
    safetyScore: 92,
    scenicScore: 70,
    trafficLevel: 'clear',
    conflictingIncidents: avoidClosures ? [] : conflictingIncidents,
    steps: [
      {
        instruction: 'Merge onto free highway bypass toward outer ring boulevard',
        distance: `${(directDist * 0.4).toFixed(1)} km`,
        duration: '3 mins',
        coords: origin,
      },
      {
        instruction: 'Bypass electronic toll collection gantry (Saved $7.50 peak fee)',
        distance: `${(directDist * 0.4).toFixed(1)} km`,
        duration: '4 mins',
        coords: commuterWaypoint,
      },
      {
        instruction: 'Exit smoothly onto destination avenue without bottleneck delays',
        distance: `${(directDist * 0.3).toFixed(1)} km`,
        duration: '3 mins',
        coords: destination,
      },
    ],
  };

  const altRoute: RouteOption = {
    id: 'route-commuter-tollway',
    name: 'Express Tollway (Toll: $7.50)',
    mode: 'commuter',
    distanceKm: parseFloat((directDist * 0.98).toFixed(1)),
    durationMinutes: Math.round(directDist * 2.0),
    summary: 'Slightly shorter but incurs high peak-period express lane tolls ($7.50)',
    path: generatePath(origin, destination, [], 10),
    isRecommended: false,
    tollCostUSD: 7.5,
    estimatedFuelLiters: parseFloat((directDist * 0.09).toFixed(1)),
    carbonKg: parseFloat((directDist * 0.19).toFixed(1)),
    safetyScore: 90,
    scenicScore: 60,
    trafficLevel: 'moderate',
    steps: [
      {
        instruction: 'Enter Toll Express Lane (Electronic transponder required)',
        distance: `${(directDist * 0.6).toFixed(1)} km`,
        duration: '5 mins',
        coords: origin,
      },
      {
        instruction: 'Toll Gantry ($7.50 charged) & continue to destination',
        distance: `${(directDist * 0.38).toFixed(1)} km`,
        duration: '2 mins',
        coords: destination,
      },
    ],
  };

  return [primaryRoute, altRoute];
}
