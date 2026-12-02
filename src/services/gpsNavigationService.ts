import { Coordinates, RouteStep } from '../types.ts';
import { getDistanceKm } from './routingService.ts';

export interface GpsTelemetry {
  coords: Coordinates;
  heading: number | null; // Degrees clockwise from North (0..360)
  speedKmh: number | null;
  accuracyMeters: number | null;
  timestamp: number;
}

export interface RouteMatchResult {
  snappedCoords: Coordinates;
  distanceToRouteMeters: number;
  nearestSegmentIdx: number;
  traveledKm: number;
  remainingDistanceKm: number;
  segmentBearingDegrees: number;
  headingDiffDegrees: number | null;
  isWrongDirection: boolean;
  currentLegIdx: number;
  upcomingStepIdx: number;
  distanceToUpcomingStepMeters: number;
  isNearDestination: boolean;
}

/**
 * Computes compass bearing in degrees (0 = North, 90 = East, 180 = South, 270 = West)
 */
export function computeBearingDegrees(from: Coordinates, to: Coordinates): number {
  const lat1 = (from.lat * Math.PI) / 180;
  const lat2 = (to.lat * Math.PI) / 180;
  const dLng = ((to.lng - from.lng) * Math.PI) / 180;

  const y = Math.sin(dLng) * Math.cos(lat2);
  const x =
    Math.cos(lat1) * Math.sin(lat2) -
    Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLng);
  const brng = (Math.atan2(y, x) * 180) / Math.PI;
  return (brng + 360) % 360;
}

/**
 * Formats meter distances cleanly for turn-by-turn displays ("40 m", "350 m", "1.4 km").
 */
export function formatDistanceMeters(meters: number): string {
  if (!Number.isFinite(meters) || meters < 0) return '0 m';
  if (meters < 25) return 'Now';
  if (meters < 1000) {
    const rounded = Math.max(10, Math.round(meters / 10) * 10);
    return `${rounded} m`;
  }
  return `${(meters / 1000).toFixed(1)} km`;
}

/**
 * Projects point P onto line segment A -> B using local equirectangular meters.
 */
function projectPointToSegment(
  p: Coordinates,
  a: Coordinates,
  b: Coordinates
): { projected: Coordinates; distanceMeters: number; t: number } {
  const cosLat = Math.cos((p.lat * Math.PI) / 180);
  const metersPerDegLat = 111320;
  const metersPerDegLng = 111320 * Math.max(0.01, cosLat);

  const ax = (a.lng - p.lng) * metersPerDegLng;
  const ay = (a.lat - p.lat) * metersPerDegLat;
  const bx = (b.lng - p.lng) * metersPerDegLng;
  const by = (b.lat - p.lat) * metersPerDegLat;

  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;

  let t = 0;
  if (lenSq > 1e-6) {
    // P is at (0, 0), so dot(P - A, B - A) = -ax*dx - ay*dy
    t = Math.max(0, Math.min(1, (-ax * dx - ay * dy) / lenSq));
  }

  const projX = ax + t * dx;
  const projY = ay + t * dy;
  const distanceMeters = Math.hypot(projX, projY);

  const projected: Coordinates = {
    lat: a.lat + t * (b.lat - a.lat),
    lng: a.lng + t * (b.lng - a.lng),
  };

  return { projected, distanceMeters, t };
}

/**
 * Computes cumulative distance in km along a polyline path.
 */
function getCumulativeDistancesKm(path: Coordinates[]): number[] {
  const cum: number[] = [0];
  for (let i = 1; i < path.length; i++) {
    cum.push(cum[i - 1] + getDistanceKm(path[i - 1], path[i]));
  }
  return cum;
}

/**
 * Finds the nearest point along `path` to a step coordinate, respecting minimum index order.
 */
function findTraveledKmForPoint(
  point: Coordinates,
  path: Coordinates[],
  cumKm: number[],
  minSegmentIdx: number
): { segmentIdx: number; kmAlongRoute: number } {
  if (path.length === 0) return { segmentIdx: 0, kmAlongRoute: 0 };
  if (path.length === 1) return { segmentIdx: 0, kmAlongRoute: 0 };

  let bestDist = Infinity;
  let bestSeg = minSegmentIdx;
  let bestKm = cumKm[Math.min(minSegmentIdx, cumKm.length - 1)] || 0;

  for (let i = minSegmentIdx; i < path.length - 1; i++) {
    const { distanceMeters, t } = projectPointToSegment(point, path[i], path[i + 1]);
    if (distanceMeters < bestDist) {
      bestDist = distanceMeters;
      bestSeg = i;
      const segLenKm = cumKm[i + 1] - cumKm[i];
      bestKm = cumKm[i] + t * segLenKm;
    }
  }

  return { segmentIdx: bestSeg, kmAlongRoute: bestKm };
}

/**
 * Matches a live GPS coordinate against the active route polyline, direction bearing, and turn steps.
 */
export function matchGpsToRoute(
  pos: Coordinates,
  path: Coordinates[],
  steps: RouteStep[],
  userHeading?: number | null
): RouteMatchResult {
  if (!path || path.length === 0) {
    return {
      snappedCoords: pos,
      distanceToRouteMeters: 0,
      nearestSegmentIdx: 0,
      traveledKm: 0,
      remainingDistanceKm: 0,
      segmentBearingDegrees: 0,
      headingDiffDegrees: null,
      isWrongDirection: false,
      currentLegIdx: 0,
      upcomingStepIdx: 0,
      distanceToUpcomingStepMeters: 0,
      isNearDestination: false,
    };
  }

  if (path.length === 1) {
    const dKm = getDistanceKm(pos, path[0]);
    return {
      snappedCoords: path[0],
      distanceToRouteMeters: dKm * 1000,
      nearestSegmentIdx: 0,
      traveledKm: 0,
      remainingDistanceKm: dKm,
      segmentBearingDegrees: 0,
      headingDiffDegrees: null,
      isWrongDirection: false,
      currentLegIdx: 0,
      upcomingStepIdx: 0,
      distanceToUpcomingStepMeters: dKm * 1000,
      isNearDestination: dKm <= 0.045,
    };
  }

  const cumKm = getCumulativeDistancesKm(path);
  const totalKm = cumKm[cumKm.length - 1] || 0;

  let bestDistMeters = Infinity;
  let bestSnapped = path[0];
  let bestSegIdx = 0;
  let bestT = 0;

  for (let i = 0; i < path.length - 1; i++) {
    const { projected, distanceMeters, t } = projectPointToSegment(pos, path[i], path[i + 1]);
    if (distanceMeters < bestDistMeters) {
      bestDistMeters = distanceMeters;
      bestSnapped = projected;
      bestSegIdx = i;
      bestT = t;
    }
  }

  const traveledKm = cumKm[bestSegIdx] + bestT * (cumKm[bestSegIdx + 1] - cumKm[bestSegIdx]);
  const remainingDistanceKm = Math.max(0, totalKm - traveledKm);

  const segStart = path[bestSegIdx];
  const segEnd = path[Math.min(path.length - 1, bestSegIdx + 1)];
  const segmentBearingDegrees = computeBearingDegrees(segStart, segEnd);

  let headingDiffDegrees: number | null = null;
  let isWrongDirection = false;
  if (typeof userHeading === 'number' && Number.isFinite(userHeading)) {
    headingDiffDegrees = Math.abs(((userHeading - segmentBearingDegrees + 540) % 360) - 180);
    isWrongDirection = headingDiffDegrees >= 120;
  }

  // Map each step coordinate monotonically along the route
  let searchSegIdx = 0;
  const stepKmList: number[] = steps.map((st, idx) => {
    if (idx === 0) return 0;
    const match = findTraveledKmForPoint(st.coords, path, cumKm, searchSegIdx);
    searchSegIdx = match.segmentIdx;
    return match.kmAlongRoute;
  });

  // Determine which leg we are currently driving on (25m pre-advance buffer near intersection)
  let currentLegIdx = 0;
  for (let i = 0; i < stepKmList.length; i++) {
    if (traveledKm + 0.025 >= stepKmList[i]) {
      currentLegIdx = i;
    }
  }

  const hasNextStep = steps.length > 1 && currentLegIdx < steps.length - 1;
  const upcomingStepIdx = hasNextStep ? currentLegIdx + 1 : Math.max(0, steps.length - 1);

  const distanceToUpcomingStepMeters = hasNextStep
    ? Math.max(0, (stepKmList[upcomingStepIdx] - traveledKm) * 1000)
    : Math.max(0, remainingDistanceKm * 1000);

  const dest = path[path.length - 1];
  const directToDestMeters = getDistanceKm(pos, dest) * 1000;
  const isNearDestination =
    (remainingDistanceKm <= 0.045 && bestDistMeters <= 90) || directToDestMeters <= 45;

  return {
    snappedCoords: bestSnapped,
    distanceToRouteMeters: bestDistMeters,
    nearestSegmentIdx: bestSegIdx,
    traveledKm,
    remainingDistanceKm,
    segmentBearingDegrees,
    headingDiffDegrees,
    isWrongDirection,
    currentLegIdx,
    upcomingStepIdx,
    distanceToUpcomingStepMeters,
    isNearDestination,
  };
}
