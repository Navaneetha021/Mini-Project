export type TravelModeId = 'tourist' | 'student' | 'emergency' | 'commuter';

export interface TravelModeConfig {
  id: TravelModeId;
  title: string;
  subtitle: string;
  tagline: string;
  iconName: 'Compass' | 'GraduationCap' | 'Siren' | 'Briefcase';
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
  coords: Coordinates;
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
  rating: number;
  reviewsCount: number;
  description: string;
  suggestedStayMinutes: number;
  photoUrl: string;
  highlights?: string[];
  bestTimeToVisit?: string;
  ticketInfo?: string;
  onRouteKm?: number;
  onRoutePercent?: number;
  detourMeters?: number;
  stopOrder?: number;
}

export interface StudentSafeZone {
  id: string;
  name: string;
  type: 'campus_hub' | 'blue_light_phone' | 'police_kiosk' | 'transit_hub';
  coords: Coordinates;
  lightingStatus: 'Brightly Lit' | 'Continuous LED' | 'Standard';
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

export interface RouteOption {
  id: string;
  name: string;
  mode: TravelModeId;
  distanceKm: number;
  durationMinutes: number;
  summary: string;
  path: Coordinates[];
  steps: RouteStep[];
  isRecommended: boolean;
  tollCostUSD: number;
  estimatedFuelLiters: number;
  carbonKg: number;
  safetyScore: number; // 0 - 100
  scenicScore: number; // 0 - 100
  trafficLevel: 'clear' | 'moderate' | 'heavy' | 'congested';
  touristAttractions?: TouristAttraction[];
  safeZones?: StudentSafeZone[];
  emergencyAmenities?: EmergencyAmenity[];
  conflictingIncidents?: RoadIncident[];
}
