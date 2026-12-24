export type TravelModeId = 'tourist' | 'emergency' | 'commuter';

export interface TravelModeConfig {
  id: TravelModeId;
  title: string;
  subtitle: string;
  tagline: string;
  iconName: 'Compass' | 'Siren' | 'Briefcase';
  badge: string;
  theme: {
    primary: string;
    primaryBg: string;
    borderColor: string;
    badgeBg: string;
    badgeText: string;
    gradient: string;
    accentColor: string;
  };
  corePriority: string;
  keyFeatures: string[];
}

export interface Coordinates {
  lat: number;
  lng: number;
}

export interface LocationItem {
  id?: string;
  name: string;
  address: string;
  coords?: Coordinates;
  placeId?: string;
  source?: 'google' | 'osm' | 'preset';
  resolvePlace?: () => Promise<{ name: string; address: string; coords: Coordinates } | null>;
}

export type TouristCategory =
  | 'museum'
  | 'planetarium'
  | 'temple'
  | 'park'
  | 'landmark'
  | 'historic'
  | 'viewpoint'
  | 'culture';

export interface TouristAttraction {
  id: string;
  name: string;
  category: TouristCategory;
  rating?: number;
  reviewsCount?: number;
  description: string;
  suggestedStayMinutes: number;
  photoUrl: string;
  coords: Coordinates;
  address?: string;
  source?: 'google' | 'osm' | 'wikipedia';
  googleMapsUri?: string;
  highlights?: string[];
  bestTimeToVisit?: string;
  ticketInfo?: string;
  onRouteKm?: number;
  distanceFromStartKm?: number;
  onRoutePercent?: number;
  detourMeters?: number;
  stopOrder?: number;
}

export interface LitCorridorNode {
  id: string;
  name: string;
  type: 'lit_corridor' | 'smart_streetlight' | 'monitored_junction' | 'transit_hub';
  coords: Coordinates;
  lightingStatus: 'Continuous LED' | 'Brightly Lit' | 'Standard';
  patrolActive: boolean;
}

export interface EmergencyAmenity {
  id: string;
  name: string;
  type: 'trauma_center' | 'hospital' | 'fire_station' | 'urgent_care';
  coords: Coordinates;
  emergencyPhone: string;
  heliportAvailable?: boolean;
}

export interface RoadIncident {
  id: string;
  type: 'closure' | 'accident' | 'hazard' | 'construction';
  title: string;
  description: string;
  affectedRoad: string;
  severity: 'low' | 'moderate' | 'critical';
  delayMinutes: number;
  reportedAgo: string;
  coords: Coordinates;
  avoidableByDetour: boolean;
}

export interface RouteStep {
  instruction: string;
  distance: string;
  duration: string;
  coords: Coordinates;
  warning?: string;
}

export interface TrafficSegment {
  path: Coordinates[];
  speed: 'NORMAL' | 'SLOW' | 'TRAFFIC_JAM';
}

export interface RouteOption {
  id: string;
  name: string;
  mode: TravelModeId;
  distanceKm: number;
  durationMinutes: number;
  durationSeconds?: number;
  summary: string;
  path: Coordinates[];
  steps: RouteStep[];
  isRecommended: boolean;
  tollCostUSD: number;
  estimatedFuelLiters: number;
  estimatedFuelCostUSD?: number;
  carbonKg: number;
  safetyScore: number; // 0 - 100
  lightingScore?: number; // 0 - 100
  roadQualityScore?: number; // 0 - 100 (wide, good roads for easy travel)
  scenicScore: number; // 0 - 100
  trafficLevel: 'clear' | 'moderate' | 'heavy' | 'congested';
  trafficDelayMinutes?: number;
  staticDurationMinutes?: number;
  clearTrafficPercent?: number;
  deviationPercent?: number;
  turnCount?: number;
  easeScore?: number;
  simpleTurnsCount?: number;
  warnings?: string[];
  hasCrashOrClosure?: boolean;
  trafficSegments?: TrafficSegment[];
  trafficDataSource?: 'live_google_segments' | 'live_google_duration' | 'estimated';
  trafficUpdatedAt?: string;
  touristAttractions?: TouristAttraction[];
  litCorridors?: LitCorridorNode[];
  emergencyAmenities?: EmergencyAmenity[];
  conflictingIncidents?: RoadIncident[];
}
