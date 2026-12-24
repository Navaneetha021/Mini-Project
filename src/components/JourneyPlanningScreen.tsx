import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
  TravelModeId,
  LocationItem,
  RouteOption,
  RoadIncident,
  Coordinates,
  TouristAttraction,
} from '../types.ts';
import { TRAVEL_MODES } from '../data/mockData.ts';
import { fetchRealRoadRoute } from '../services/realDataService.ts';
import {
  searchLocationsWorldwide,
  geocodeSingleLocation,
  resolveLocationItem,
  reverseGeocodeCoords,
  createAutocompleteSessionToken,
  GLOBAL_PRESET_LOCATIONS,
} from '../services/geocodingService.ts';
import {
  GpsTelemetry,
  computeBearingDegrees,
  matchGpsToRoute,
} from '../services/gpsNavigationService.ts';
import { getDistanceKm, getAttractionDistanceFromStartKm } from '../services/routingService.ts';
import { MapComponent } from './MapComponent.tsx';
import { TurnByTurnNavigator } from './TurnByTurnNavigator.tsx';
import { IncidentsDrawer } from './IncidentsDrawer.tsx';
import { StepRouteMap } from './StepRouteMap.tsx';
import {
  ArrowLeft,
  Navigation,
  MapPin,
  ArrowUpDown,
  Search,
  Compass,
  Siren,
  Briefcase,
  AlertTriangle,
  Play,
  Camera,
  Globe2,
  Loader2,
  Check,
  Building,
  Trash2,
  RotateCcw,
  RefreshCw,
  ShieldAlert,
  X,
} from 'lucide-react';

interface JourneyPlanningScreenProps {
  initialMode: TravelModeId;
  initialDestination?: string;
  onBackToHome: () => void;
}

export const JourneyPlanningScreen: React.FC<JourneyPlanningScreenProps> = ({
  initialMode,
  initialDestination,
  onBackToHome,
}) => {
  const [selectedMode, setSelectedMode] = useState<TravelModeId>(initialMode);

  // Default start & destination
  const [originText, setOriginText] = useState('Times Square, Manhattan, New York, NY');
  const [destinationText, setDestinationText] = useState(
    initialDestination || 'Central Park South, New York, NY'
  );

  const [originCoords, setOriginCoords] = useState<Coordinates>({ lat: 40.758, lng: -73.9855 });
  const [destCoords, setDestCoords] = useState<Coordinates | null>({ lat: 40.7661, lng: -73.9772 });

  // Autocomplete state
  const [originSuggestions, setOriginSuggestions] = useState<LocationItem[]>(GLOBAL_PRESET_LOCATIONS.slice(0, 6));
  const [destSuggestions, setDestSuggestions] = useState<LocationItem[]>(GLOBAL_PRESET_LOCATIONS.slice(0, 6));
  const [showOriginDropdown, setShowOriginDropdown] = useState(false);
  const [showDestDropdown, setShowDestDropdown] = useState(false);
  const [isSearchingOrigin, setIsSearchingOrigin] = useState(false);
  const [isSearchingDest, setIsSearchingDest] = useState(false);

  // Geocoding and route calculation state
  const [isResolvingRoute, setIsResolvingRoute] = useState(false);
  const [isLocating, setIsLocating] = useState(false);
  const [locationStatus, setLocationStatus] = useState<string | null>(null);

  const [avoidClosures, setAvoidClosures] = useState(true);
  const [routes, setRoutes] = useState<RouteOption[]>([]);
  const [activeIncidents, setActiveIncidents] = useState<RoadIncident[]>([]);
  const [selectedRouteId, setSelectedRouteId] = useState<string>('');
  const [isNavigating, setIsNavigating] = useState(false);
  const [navSource, setNavSource] = useState<'gps' | 'sim'>('gps');
  const [simulatedCarPosition, setSimulatedCarPosition] = useState<Coordinates | null>(null);

  // Real-time continuous GPS state (auto-connects on map load like Google Maps)
  const [isGpsTracking, setIsGpsTracking] = useState(true);
  const [followGps, setFollowGps] = useState(false);
  const [gpsTelemetry, setGpsTelemetry] = useState<GpsTelemetry | null>(null);
  const [gpsModeLabel, setGpsModeLabel] = useState<string | null>('Acquiring...');
  const [gpsError, setGpsError] = useState<string | null>(null);
  const [gpsRetryCounter, setGpsRetryCounter] = useState(0);
  const [isPinningLocation, setIsPinningLocation] = useState(false);
  const [isRerouting, setIsRerouting] = useState(false);
  const [rerouteReason, setRerouteReason] = useState<string | null>(null);
  const [emergencyDetourAlert, setEmergencyDetourAlert] = useState<{
    reason: string;
    previousRouteName: string;
    newRouteName: string;
    minutesSaved: number;
    previousEtaMinutes: number;
    newEtaMinutes: number;
    triggeredAt: string;
  } | null>(null);

  const [showIncidentsDrawer, setShowIncidentsDrawer] = useState(false);
  const [selectedIncident, setSelectedIncident] = useState<RoadIncident | null>(null);
  const [selectedAttraction, setSelectedAttraction] = useState<TouristAttraction | null>(null);
  const [activeStepIdx, setActiveStepIdx] = useState<number | null>(null);

  const formatDurationDisplay = (mins: number) => {
    if (mins < 60) return `${mins} mins`;
    const h = Math.floor(mins / 60);
    const m = mins % 60;
    return m > 0 ? `${h} hr ${m} mins` : `${h} hr`;
  };

  const originInputRef = useRef<HTMLDivElement>(null);
  const destInputRef = useRef<HTMLDivElement>(null);
  const originTextareaRef = useRef<HTMLTextAreaElement>(null);
  const destTextareaRef = useRef<HTMLTextAreaElement>(null);
  const originLockedTextRef = useRef<string | null>('Times Square, Manhattan, New York, NY');
  const destLockedTextRef = useRef<string | null>(
    initialDestination ? null : 'Central Park South, New York, NY'
  );
  const userHasCustomOriginRef = useRef<boolean>(false);
  const userHasCustomDestRef = useRef<boolean>(Boolean(initialDestination));
  const hasInitializedFromGpsRef = useRef<boolean>(false);
  const originSessionTokenRef = useRef<google.maps.places.AutocompleteSessionToken | undefined>(undefined);
  const destSessionTokenRef = useRef<google.maps.places.AutocompleteSessionToken | undefined>(undefined);
  const prevGpsCoordRef = useRef<Coordinates | null>(null);
  const lastBearingRef = useRef<number | null>(null);
  const preserveAttractionOnOriginChangeRef = useRef<boolean>(false);
  const hasUserEditedTouristSpotsRef = useRef<boolean>(false);
  const hasJoinedRouteAreaRef = useRef<boolean>(false);
  const offRouteStreakRef = useRef<number>(0);
  const wrongWayStreakRef = useRef<number>(0);
  const slowTrafficStreakRef = useRef<number>(0);
  const lastAutoRerouteAtRef = useRef<number>(0);
  const lastEmergencySurgeCheckRef = useRef<number>(0);
  const progressAnchorRef = useRef<{ coords: Coordinates; traveledKm: number } | null>(null);
  const prevMonitoredRouteIdRef = useRef<string>('');
  const wakeLockRef = useRef<any>(null);
  const compassHeadingRef = useRef<number | null>(null);
  const latestSelectedRouteIdRef = useRef<string>('');
  const emergencySnapshotRef = useRef<{
    destKey: string;
    corridorSignature: string;
    name: string;
    durationMinutes: number;
    trafficDelayMinutes: number;
    clearTrafficPercent: number;
    trafficLevel: RouteOption['trafficLevel'];
    hasCrashOrClosure: boolean;
  } | null>(null);

  // Auto-resize address inputs so the entire selected address stays visible without clipping
  useEffect(() => {
    const el = originTextareaRef.current;
    if (el) {
      el.style.height = 'auto';
      el.style.height = `${el.scrollHeight}px`;
    }
  }, [originText]);

  useEffect(() => {
    const el = destTextareaRef.current;
    if (el) {
      el.style.height = 'auto';
      el.style.height = `${el.scrollHeight}px`;
    }
  }, [destinationText]);

  // Close dropdowns on outside click
  useEffect(() => {
    const handleOutsideClick = (e: MouseEvent) => {
      if (originInputRef.current && !originInputRef.current.contains(e.target as Node)) {
        setShowOriginDropdown(false);
      }
      if (destInputRef.current && !destInputRef.current.contains(e.target as Node)) {
        setShowDestDropdown(false);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, []);

  // Live search for Origin with debouncing (skips re-searching locked/picked address)
  useEffect(() => {
    if (originLockedTextRef.current !== null && originLockedTextRef.current === originText) {
      return;
    }

    if (!originText || originText.trim().length < 2) {
      setOriginSuggestions(GLOBAL_PRESET_LOCATIONS.slice(0, 6));
      return;
    }

    let cancelled = false;
    const timer = setTimeout(async () => {
      setIsSearchingOrigin(true);
      if (!originSessionTokenRef.current) {
        originSessionTokenRef.current = await createAutocompleteSessionToken();
      }
      const results = await searchLocationsWorldwide(originText, {
        sessionToken: originSessionTokenRef.current,
        biasCenter: userHasCustomDestRef.current && destCoords ? destCoords : gpsTelemetry?.coords,
      });
      if (!cancelled) {
        setOriginSuggestions(results);
        setIsSearchingOrigin(false);
      }
    }, 260);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [originText]);

  // Live search for Destination with debouncing (skips re-searching locked/picked address)
  useEffect(() => {
    if (destLockedTextRef.current !== null && destLockedTextRef.current === destinationText) {
      return;
    }

    if (!destinationText || destinationText.trim().length < 2) {
      setDestSuggestions(GLOBAL_PRESET_LOCATIONS.slice(0, 6));
      return;
    }

    let cancelled = false;
    const timer = setTimeout(async () => {
      setIsSearchingDest(true);
      if (!destSessionTokenRef.current) {
        destSessionTokenRef.current = await createAutocompleteSessionToken();
      }
      const results = await searchLocationsWorldwide(destinationText, {
        sessionToken: destSessionTokenRef.current,
        biasCenter: userHasCustomOriginRef.current ? originCoords : gpsTelemetry?.coords || originCoords,
      });
      if (!cancelled) {
        setDestSuggestions(results);
        setIsSearchingDest(false);
      }
    }, 260);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [destinationText]);

  const [selectedAttractionCategory, setSelectedAttractionCategory] = useState<string>('all');
  const [activeCustomTouristAttraction, setActiveCustomTouristAttraction] = useState<TouristAttraction | null>(null);
  const [discoveredAttractions, setDiscoveredAttractions] = useState<TouristAttraction[]>([]);
  const [selectedAttractionIds, setSelectedAttractionIds] = useState<string[] | null>(null);
  const [trafficCollectedAt, setTrafficCollectedAt] = useState<string | null>(null);
  const selectedIdsRef = useRef<string[] | null>(null);
  const lastTripKeyRef = useRef<string>('');

  // Geocode initialDestination on mount if provided from HomeScreen preset
  useEffect(() => {
    if (initialDestination && initialDestination !== 'Central Park South, New York, NY') {
      geocodeSingleLocation(initialDestination).then((loc) => {
        if (loc) {
          destLockedTextRef.current = loc.address || initialDestination;
          userHasCustomDestRef.current = true;
          setDestinationText(loc.address || initialDestination);
          setDestCoords(loc.coords);
        }
      });
    }
  }, [initialDestination]);

  // Resilient real-time GPS watchPosition + 2.5s active heartbeat + passive compass heading
  useEffect(() => {
    if (!isGpsTracking) {
      return;
    }

    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setGpsError('Real-time GPS is not supported by this browser.');
      setGpsModeLabel('Unavailable');
      return;
    }

    let cancelled = false;
    let watchId: number | null = null;
    let upgradeTimer: ReturnType<typeof setTimeout> | null = null;
    let receivedHighAccuracyFix = false;
    let usingCoarseFallback = false;
    let lastFixTime = 0;

    setGpsError(null);
    setGpsModeLabel('Acquiring GPS...');

    const handlePositionUpdate = (pos: GeolocationPosition, tierLabel: string) => {
      if (cancelled) return;
      lastFixTime = Date.now();

      const newCoords: Coordinates = {
        lat: pos.coords.latitude,
        lng: pos.coords.longitude,
      };

      const rawSpeedMs = pos.coords.speed;
      const speedKmh =
        typeof rawSpeedMs === 'number' && Number.isFinite(rawSpeedMs) && rawSpeedMs >= 0
          ? Math.round(rawSpeedMs * 3.6)
          : null;

      let resolvedHeading = lastBearingRef.current ?? compassHeadingRef.current;
      if (
        typeof pos.coords.heading === 'number' &&
        !Number.isNaN(pos.coords.heading) &&
        (rawSpeedMs === null || rawSpeedMs >= 0.5)
      ) {
        resolvedHeading = pos.coords.heading;
      } else if (prevGpsCoordRef.current) {
        const movedMeters = getDistanceKm(prevGpsCoordRef.current, newCoords) * 1000;
        if (movedMeters >= 2.5) {
          resolvedHeading = computeBearingDegrees(prevGpsCoordRef.current, newCoords);
          prevGpsCoordRef.current = newCoords;
        }
      }

      if (!prevGpsCoordRef.current) {
        prevGpsCoordRef.current = newCoords;
      }
      lastBearingRef.current = resolvedHeading;

      const accuracyMeters =
        typeof pos.coords.accuracy === 'number' && Number.isFinite(pos.coords.accuracy)
          ? pos.coords.accuracy
          : null;

      setGpsTelemetry({
        coords: newCoords,
        heading: resolvedHeading,
        speedKmh,
        accuracyMeters,
        timestamp: pos.timestamp || Date.now(),
      });
      setGpsModeLabel(tierLabel);
      setGpsError(null);

      // First GPS lock: center map on the user's real location just like opening Google Maps
      if (
        !hasInitializedFromGpsRef.current &&
        !initialDestination &&
        !userHasCustomOriginRef.current &&
        !userHasCustomDestRef.current
      ) {
        hasInitializedFromGpsRef.current = true;
        const label = `My Live GPS (${newCoords.lat.toFixed(4)}, ${newCoords.lng.toFixed(4)})`;
        originLockedTextRef.current = label;
        setOriginText(label);
        setOriginCoords(newCoords);
        setDestCoords(null);
        destLockedTextRef.current = null;
        setDestinationText('');
        setRoutes([]);
        setActiveIncidents([]);
        setFollowGps(true);
        setLocationStatus('Live GPS locked! Enter any destination to route from here.');
        setTimeout(() => setLocationStatus(null), 4000);

        reverseGeocodeCoords(newCoords).then((streetAddress) => {
          if (streetAddress && originLockedTextRef.current === label) {
            originLockedTextRef.current = streetAddress;
            setOriginText(streetAddress);
          }
        });
      }
    };

    const startWatch = (highAccuracy: boolean) => {
      if (watchId !== null) {
        navigator.geolocation.clearWatch(watchId);
        watchId = null;
      }
      if (upgradeTimer !== null) {
        clearTimeout(upgradeTimer);
        upgradeTimer = null;
      }
      usingCoarseFallback = !highAccuracy;

      watchId = navigator.geolocation.watchPosition(
        (pos) => {
          const isPrecise =
            highAccuracy ||
            (typeof pos.coords.accuracy === 'number' && pos.coords.accuracy <= 65);
          if (isPrecise) {
            receivedHighAccuracyFix = true;
          }
          handlePositionUpdate(pos, isPrecise ? 'GPS' : 'Wi-Fi');
        },
        (err) => {
          if (cancelled) return;
          if (err.code === err.PERMISSION_DENIED) {
            const msg = (err.message || '').toLowerCase();
            if (msg.includes('permissions policy')) {
              setGpsError(
                'Embedded preview blocks browser GPS. Open the Shared App URL in your phone/browser tab for live GPS, or use Pin on Map / Network City below.'
              );
            } else {
              setGpsError(
                'Location access denied. Allow Location permission in browser site settings and tap Retry GPS (or Pin on Map).'
              );
            }
            setGpsModeLabel('Blocked');
            setIsGpsTracking(false);
          } else if (highAccuracy) {
            if (!receivedHighAccuracyFix && !usingCoarseFallback) {
              // Hardware GPS has not locked yet — temporarily use Wi-Fi positioning, then automatically re-upgrade
              setGpsModeLabel('Wi-Fi GPS...');
              startWatch(false);
              upgradeTimer = setTimeout(() => {
                if (!cancelled) {
                  startWatch(true);
                }
              }, 15000);
            } else if (err.code === err.TIMEOUT) {
              // Keep high-accuracy watch running when already locked (e.g., stationary or brief tunnel)
              setGpsModeLabel('GPS (Live)');
            } else if (err.code === err.POSITION_UNAVAILABLE) {
              setGpsModeLabel('Re-acquiring GPS...');
            }
          } else if (err.code === err.POSITION_UNAVAILABLE) {
            setGpsError(
              'Device GPS signal unavailable indoors or disabled in OS settings. Try Network Approx. City or Pin on Map.'
            );
            setGpsModeLabel('No Signal');
          } else if (err.code === err.TIMEOUT) {
            setGpsModeLabel('GPS Timed Out...');
          }
        },
        {
          enableHighAccuracy: highAccuracy,
          maximumAge: 0,
          timeout: highAccuracy ? 15000 : 12000,
        }
      );
    };

    // Fast network/Wi-Fi initial fix so user sees location immediately while high-accuracy GPS locks
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        if (!receivedHighAccuracyFix) {
          handlePositionUpdate(pos, 'Wi-Fi');
        }
      },
      () => {
        // Ignore silent quick-fix failures; main watchPosition handles diagnostics & fallback
      },
      {
        enableHighAccuracy: false,
        maximumAge: 15000,
        timeout: 8000,
      }
    );

    startWatch(true);

    // Active 2.5s heartbeat ensures mobile browsers & WebViews don't stall after the initial watch fix
    const heartbeatInterval = setInterval(() => {
      if (cancelled) return;
      if (Date.now() - lastFixTime < 2200) return;

      navigator.geolocation.getCurrentPosition(
        (pos) => {
          if (cancelled) return;
          const isPrecise = typeof pos.coords.accuracy === 'number' && pos.coords.accuracy <= 65;
          if (isPrecise) {
            receivedHighAccuracyFix = true;
            if (usingCoarseFallback) {
              startWatch(true);
            }
          }
          handlePositionUpdate(pos, isPrecise ? 'GPS' : 'Wi-Fi');
        },
        () => {
          // Heartbeat timeout is non-fatal; primary watchPosition continues listening
        },
        {
          enableHighAccuracy: true,
          maximumAge: 0,
          timeout: 7500,
        }
      );
    }, 2500);

    // Passive absolute compass listener to rotate pointer cone smoothly when turning on foot
    const handleCompassOrientation = (event: DeviceOrientationEvent) => {
      if (cancelled) return;
      const evtAny = event as DeviceOrientationEvent & { webkitCompassHeading?: number };
      let headingDeg: number | null = null;

      if (
        typeof evtAny.webkitCompassHeading === 'number' &&
        Number.isFinite(evtAny.webkitCompassHeading)
      ) {
        headingDeg = evtAny.webkitCompassHeading;
      } else if (event.absolute === true && typeof event.alpha === 'number' && Number.isFinite(event.alpha)) {
        headingDeg = (360 - event.alpha) % 360;
      }

      if (headingDeg === null) return;
      const normalized = ((headingDeg % 360) + 360) % 360;
      const prevCompass = compassHeadingRef.current;
      if (prevCompass !== null) {
        const diff = Math.abs(((normalized - prevCompass + 540) % 360) - 180);
        if (diff < 5) return;
      }
      compassHeadingRef.current = normalized;

      setGpsTelemetry((prev) => {
        if (!prev) return prev;
        // Only override heading with device compass when stationary or walking slowly
        if (prev.speedKmh !== null && prev.speedKmh >= 4) return prev;
        lastBearingRef.current = normalized;
        return { ...prev, heading: normalized };
      });
    };

    if (typeof window !== 'undefined' && 'addEventListener' in window) {
      window.addEventListener('deviceorientationabsolute' as any, handleCompassOrientation);
      window.addEventListener('deviceorientation', handleCompassOrientation);
    }

    return () => {
      cancelled = true;
      clearInterval(heartbeatInterval);
      if (upgradeTimer !== null) {
        clearTimeout(upgradeTimer);
      }
      if (watchId !== null) {
        navigator.geolocation.clearWatch(watchId);
      }
      if (typeof window !== 'undefined' && 'removeEventListener' in window) {
        window.removeEventListener('deviceorientationabsolute' as any, handleCompassOrientation);
        window.removeEventListener('deviceorientation', handleCompassOrientation);
      }
    };
  }, [isGpsTracking, gpsRetryCounter, initialDestination]);

  // Keep screen awake while actively traveling with Live GPS Navigation (Wake Lock API)
  useEffect(() => {
    let released = false;
    const requestWakeLock = async () => {
      try {
        const navAny = navigator as any;
        if (isNavigating && navSource === 'gps' && navAny?.wakeLock?.request) {
          const lock = await navAny.wakeLock.request('screen');
          if (!released) {
            wakeLockRef.current = lock;
          } else {
            lock.release?.();
          }
        }
      } catch {
        // WakeLock optional — ignore if unsupported or blocked
      }
    };

    requestWakeLock();

    return () => {
      released = true;
      if (wakeLockRef.current) {
        try {
          wakeLockRef.current.release?.();
        } catch {
          // ignore
        }
        wakeLockRef.current = null;
      }
    };
  }, [isNavigating, navSource]);

  useEffect(() => {
    latestSelectedRouteIdRef.current = selectedRouteId;
  }, [selectedRouteId]);

  useEffect(() => {
    if (selectedMode !== 'emergency') {
      emergencySnapshotRef.current = null;
      setEmergencyDetourAlert(null);
      slowTrafficStreakRef.current = 0;
    }
  }, [selectedMode]);

  const getEmergencyCorridorSignature = (route: RouteOption, fallbackOrigin: Coordinates) => {
    const midPt = route.path?.[Math.floor((route.path?.length || 0) / 2)] || fallbackOrigin;
    return `${midPt.lat.toFixed(3)},${midPt.lng.toFixed(3)}-${route.distanceKm.toFixed(1)}`;
  };

  // Re-compute routes when mode or coordinates change
  useEffect(() => {
    if (!destCoords) {
      setRoutes([]);
      setActiveIncidents([]);
      emergencySnapshotRef.current = null;
      setEmergencyDetourAlert(null);
      return;
    }
    const tripKey = `${originCoords.lat.toFixed(4)},${originCoords.lng.toFixed(4)}->${destCoords.lat.toFixed(4)},${destCoords.lng.toFixed(4)}`;
    const tripChanged = lastTripKeyRef.current !== tripKey;
    lastTripKeyRef.current = tripKey;

    if (preserveAttractionOnOriginChangeRef.current) {
      preserveAttractionOnOriginChangeRef.current = false;
      handleComputeRoutes(
        originCoords,
        destCoords,
        selectedIdsRef.current ? activeCustomTouristAttraction : null,
        selectedIdsRef.current
      );
      return;
    }

    if (tripChanged) {
      selectedIdsRef.current = null;
      setSelectedAttractionIds(null);
      setDiscoveredAttractions([]);
      setSelectedAttractionCategory('all');
      hasUserEditedTouristSpotsRef.current = false;
      hasJoinedRouteAreaRef.current = false;
      emergencySnapshotRef.current = null;
      setEmergencyDetourAlert(null);
    }
    setActiveCustomTouristAttraction(null);
    handleComputeRoutes(
      originCoords,
      destCoords,
      null,
      tripChanged ? null : selectedIdsRef.current
    );
  }, [selectedMode, originCoords, destCoords, avoidClosures]);

  // When Google Maps SDK (Places & Routes libraries) finishes loading in window, immediately re-compute routes
  useEffect(() => {
    if (!destCoords) return;
    const isGoogleReady = () =>
      typeof window !== 'undefined' &&
      (typeof (window as any).google?.maps?.importLibrary === 'function' ||
        Boolean((window as any).google?.maps?.DirectionsService));

    if (!isGoogleReady()) {
      const interval = setInterval(() => {
        if (isGoogleReady() && destCoords) {
          clearInterval(interval);
          handleComputeRoutes(
            originCoords,
            destCoords,
            activeCustomTouristAttraction,
            selectedIdsRef.current
          );
        }
      }, 350);
      const timeout = setTimeout(() => clearInterval(interval), 8000);
      return () => {
        clearInterval(interval);
        clearTimeout(timeout);
      };
    }
  }, [originCoords, destCoords, selectedMode, avoidClosures]);

  const handleComputeRoutes = async (
    orig: Coordinates,
    dest: Coordinates | null,
    customAttraction?: TouristAttraction | null,
    selectedIdsOverride?: string[] | null,
    silent = false
  ) => {
    if (!dest) {
      setRoutes([]);
      setActiveIncidents([]);
      return;
    }
    if (!silent) {
      setIsResolvingRoute(true);
    }
    try {
      const targetAttraction = customAttraction !== undefined ? customAttraction : activeCustomTouristAttraction;
      const effectiveSelectedIds =
        selectedIdsOverride !== undefined ? selectedIdsOverride : selectedIdsRef.current;
      const {
        routes: realRoutes,
        incidents: realIncidents,
        discoveredAttractions: realDiscovered,
      } = await fetchRealRoadRoute(
        orig,
        dest,
        selectedMode,
        avoidClosures,
        targetAttraction ? targetAttraction.coords : null,
        targetAttraction,
        effectiveSelectedIds
      );
      setActiveIncidents(realIncidents);
      setRoutes(realRoutes);
      if (realDiscovered) {
        setDiscoveredAttractions(realDiscovered);
      }
      if (selectedMode === 'tourist' && effectiveSelectedIds === null && realRoutes[0]?.touristAttractions) {
        const autoSelectedIds = realRoutes[0].touristAttractions.map((p) => p.id);
        selectedIdsRef.current = autoSelectedIds;
        setSelectedAttractionIds(autoSelectedIds);
      }
      setTrafficCollectedAt(
        realRoutes[0]?.trafficUpdatedAt ||
          new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })
      );
      if (realRoutes.length > 0) {
        if (selectedMode === 'emergency') {
          const destKey = `${dest.lat.toFixed(4)},${dest.lng.toFixed(4)}`;
          const bestRoute = realRoutes[0];
          const bestSig = getEmergencyCorridorSignature(bestRoute, orig);
          const prevSnap = emergencySnapshotRef.current;
          const prevSelectedId = latestSelectedRouteIdRef.current;

          if (silent && prevSnap && prevSnap.destKey === destKey) {
            const oldCorridorUpdated = realRoutes.find(
              (r) => getEmergencyCorridorSignature(r, orig) === prevSnap.corridorSignature
            );
            const crashOrClosureDetected =
              Boolean(oldCorridorUpdated?.hasCrashOrClosure) ||
              (!oldCorridorUpdated &&
                bestSig !== prevSnap.corridorSignature &&
                realRoutes.some((r) => r.hasCrashOrClosure));

            const etaJump = oldCorridorUpdated
              ? oldCorridorUpdated.durationMinutes - prevSnap.durationMinutes
              : 0;
            const delayJump = oldCorridorUpdated
              ? (oldCorridorUpdated.trafficDelayMinutes ?? 0) - prevSnap.trafficDelayMinutes
              : 0;
            const clearDrop = oldCorridorUpdated
              ? prevSnap.clearTrafficPercent - (oldCorridorUpdated.clearTrafficPercent ?? 100)
              : 0;
            const surgeDetected = Boolean(
              oldCorridorUpdated &&
                (etaJump >= 2 ||
                  delayJump >= 2 ||
                  clearDrop >= 12 ||
                  ((oldCorridorUpdated.trafficLevel === 'heavy' ||
                    oldCorridorUpdated.trafficLevel === 'congested') &&
                    prevSnap.trafficLevel !== 'heavy' &&
                    prevSnap.trafficLevel !== 'congested'))
            );

            const switchedToFasterCorridor =
              bestSig !== prevSnap.corridorSignature &&
              (crashOrClosureDetected ||
                surgeDetected ||
                (oldCorridorUpdated
                  ? bestRoute.durationMinutes < oldCorridorUpdated.durationMinutes
                  : bestRoute.durationMinutes <= prevSnap.durationMinutes));

            if (switchedToFasterCorridor || ((crashOrClosureDetected || surgeDetected) && bestRoute.id !== prevSelectedId)) {
              const oldEta = oldCorridorUpdated?.durationMinutes ?? prevSnap.durationMinutes;
              const minutesSaved = Math.max(0, oldEta - bestRoute.durationMinutes);
              const reason = crashOrClosureDetected
                ? 'Crash / blockage advisory detected ahead'
                : surgeDetected
                ? 'Sudden traffic surge detected ahead'
                : 'Faster clear corridor available';

              setSelectedRouteId(bestRoute.id);
              setEmergencyDetourAlert({
                reason,
                previousRouteName: prevSnap.name,
                newRouteName: bestRoute.name,
                minutesSaved,
                previousEtaMinutes: oldEta,
                newEtaMinutes: bestRoute.durationMinutes,
                triggeredAt:
                  bestRoute.trafficUpdatedAt ||
                  new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
              });
              setLocationStatus(
                `⚡ Emergency Auto-Detour: ${reason} — switched to ${bestRoute.name}${
                  minutesSaved > 0 ? ` (-${minutesSaved} mins)` : ''
                }.`
              );
              setTimeout(() => setLocationStatus(null), 5000);
              emergencySnapshotRef.current = {
                destKey,
                corridorSignature: bestSig,
                name: bestRoute.name,
                durationMinutes: bestRoute.durationMinutes,
                trafficDelayMinutes: bestRoute.trafficDelayMinutes ?? 0,
                clearTrafficPercent: bestRoute.clearTrafficPercent ?? 100,
                trafficLevel: bestRoute.trafficLevel,
                hasCrashOrClosure: Boolean(bestRoute.hasCrashOrClosure),
              };
            } else {
              const activeUpdated =
                (prevSelectedId && realRoutes.find((r) => r.id === prevSelectedId)) || bestRoute;
              setSelectedRouteId(activeUpdated.id);
              emergencySnapshotRef.current = {
                destKey,
                corridorSignature: getEmergencyCorridorSignature(activeUpdated, orig),
                name: activeUpdated.name,
                durationMinutes: activeUpdated.durationMinutes,
                trafficDelayMinutes: activeUpdated.trafficDelayMinutes ?? 0,
                clearTrafficPercent: activeUpdated.clearTrafficPercent ?? 100,
                trafficLevel: activeUpdated.trafficLevel,
                hasCrashOrClosure: Boolean(activeUpdated.hasCrashOrClosure),
              };
            }
          } else {
            setSelectedRouteId(bestRoute.id);
            emergencySnapshotRef.current = {
              destKey,
              corridorSignature: bestSig,
              name: bestRoute.name,
              durationMinutes: bestRoute.durationMinutes,
              trafficDelayMinutes: bestRoute.trafficDelayMinutes ?? 0,
              clearTrafficPercent: bestRoute.clearTrafficPercent ?? 100,
              trafficLevel: bestRoute.trafficLevel,
              hasCrashOrClosure: Boolean(bestRoute.hasCrashOrClosure),
            };
          }
        } else {
          setSelectedRouteId((prevId) => {
            if (silent && prevId && realRoutes.some((r) => r.id === prevId)) {
              return prevId;
            }
            return realRoutes[0].id;
          });
        }
      }
    } catch (err) {
      console.error('Failed to compute real road route:', err);
    } finally {
      if (!silent) {
        setIsResolvingRoute(false);
        setIsRerouting(false);
        setRerouteReason(null);
      }
    }
  };

  const liveTrafficStateRef = useRef({
    gpsTelemetry,
    isResolvingRoute,
    isRerouting,
    isNavigating,
    navSource,
    activeCustomTouristAttraction,
  });
  liveTrafficStateRef.current = {
    gpsTelemetry,
    isResolvingRoute,
    isRerouting,
    isNavigating,
    navSource,
    activeCustomTouristAttraction,
  };

  // Periodically refresh live Google traffic for ALL modes (every 15s in Emergency, every 30s in Tourist & Commuter)
  useEffect(() => {
    if (!destCoords) return;

    const pollMs = selectedMode === 'emergency' ? 15000 : 30000;
    const refreshInterval = setInterval(() => {
      const snap = liveTrafficStateRef.current;
      if (snap.isResolvingRoute || snap.isRerouting) return;
      const liveEvalOrigin =
        snap.isNavigating &&
        snap.navSource === 'gps' &&
        snap.gpsTelemetry &&
        hasJoinedRouteAreaRef.current
          ? snap.gpsTelemetry.coords
          : originCoords;
      handleComputeRoutes(
        liveEvalOrigin,
        destCoords,
        snap.activeCustomTouristAttraction,
        selectedIdsRef.current,
        true
      );
    }, pollMs);

    return () => clearInterval(refreshInterval);
  }, [destCoords, originCoords, selectedMode, avoidClosures]);

  // Select an autocomplete item for Origin & resolve exact place coordinates
  const handleSelectOriginSuggestion = async (loc: LocationItem) => {
    const previewLabel = loc.address || loc.name;
    originLockedTextRef.current = previewLabel;
    setOriginText(previewLabel);
    setShowOriginDropdown(false);
    setIsSearchingOrigin(true);
    const resolved = await resolveLocationItem(loc);
    setIsSearchingOrigin(false);
    originSessionTokenRef.current = undefined;

    if (resolved) {
      const fullLabel = resolved.address || resolved.name || previewLabel;
      originLockedTextRef.current = fullLabel;
      userHasCustomOriginRef.current = true;
      setOriginText(fullLabel);
      setOriginCoords(resolved.coords);
    } else {
      setLocationStatus('Could not resolve coordinates for the selected place.');
      setTimeout(() => setLocationStatus(null), 3500);
    }
  };

  // Select an autocomplete item for Destination & resolve exact place coordinates
  const handleSelectDestSuggestion = async (loc: LocationItem) => {
    const previewLabel = loc.address || loc.name;
    destLockedTextRef.current = previewLabel;
    setDestinationText(previewLabel);
    setShowDestDropdown(false);
    setIsSearchingDest(true);
    const resolved = await resolveLocationItem(loc);
    setIsSearchingDest(false);
    destSessionTokenRef.current = undefined;

    if (resolved) {
      const fullLabel = resolved.address || resolved.name || previewLabel;
      destLockedTextRef.current = fullLabel;
      userHasCustomDestRef.current = true;
      setDestinationText(fullLabel);
      setDestCoords(resolved.coords);
    } else {
      setLocationStatus('Could not resolve coordinates for the selected place.');
      setTimeout(() => setLocationStatus(null), 3500);
    }
  };

  // Find Routes with on-the-fly geocoding ONLY for unpicked typed text
  const handleFindRoutes = async () => {
    if (!destinationText.trim()) {
      setLocationStatus('Please enter a destination address or landmark first.');
      setTimeout(() => setLocationStatus(null), 3500);
      return;
    }

    setIsResolvingRoute(true);
    setActiveCustomTouristAttraction(null);
    setSelectedAttractionCategory('all');
    setLocationStatus('Verifying route locations...');

    let resolvedOrigin = originCoords;
    let resolvedDest = destCoords;
    let changed = false;

    try {
      // 1. Only geocode origin if user edited it without picking a dropdown suggestion
      if (originLockedTextRef.current !== originText) {
        const origResult = await geocodeSingleLocation(
          originText,
          userHasCustomDestRef.current && destCoords ? destCoords : gpsTelemetry?.coords
        );
        if (origResult) {
          resolvedOrigin = origResult.coords;
          originLockedTextRef.current = origResult.address || originText;
          userHasCustomOriginRef.current = true;
          originSessionTokenRef.current = undefined;
          setOriginText(origResult.address || originText);
          setOriginCoords(resolvedOrigin);
          changed = true;
        }
      }

      // 2. Only geocode destination if user edited it without picking a dropdown suggestion
      if (destLockedTextRef.current !== destinationText || !resolvedDest) {
        const destResult = await geocodeSingleLocation(
          destinationText,
          userHasCustomOriginRef.current ? resolvedOrigin : gpsTelemetry?.coords || resolvedOrigin
        );
        if (destResult) {
          resolvedDest = destResult.coords;
          destLockedTextRef.current = destResult.address || destinationText;
          userHasCustomDestRef.current = true;
          destSessionTokenRef.current = undefined;
          setDestinationText(destResult.address || destinationText);
          setDestCoords(resolvedDest);
          changed = true;
        }
      }

      if (!changed && resolvedDest) {
        await handleComputeRoutes(resolvedOrigin, resolvedDest, null);
      }
      if (resolvedDest) {
        setLocationStatus(`Route mapped: ${originText.split(',')[0]} → ${destinationText.split(',')[0]}`);
      } else {
        setLocationStatus('Please select a destination from the dropdown suggestions.');
      }
      setTimeout(() => setLocationStatus(null), 3500);
    } catch (err) {
      console.error('Error finding routes:', err);
      setLocationStatus('Could not resolve location. Please pick a suggestion from the dropdown.');
      setTimeout(() => setLocationStatus(null), 4000);
    } finally {
      setIsResolvingRoute(false);
      setShowOriginDropdown(false);
      setShowDestDropdown(false);
    }
  };

  // Toggle live continuous GPS connection on the route map
  const handleToggleGpsTracking = () => {
    if (isGpsTracking) {
      setIsGpsTracking(false);
      setFollowGps(false);
      setGpsModeLabel(null);
      setLocationStatus('Live GPS disconnected.');
      setTimeout(() => setLocationStatus(null), 2500);
    } else {
      setGpsError(null);
      setIsGpsTracking(true);
      setFollowGps(true);
      setGpsRetryCounter((c) => c + 1);
      setLocationStatus('Connecting real-time GPS to route map...');
      setTimeout(() => setLocationStatus(null), 3000);
    }
  };

  const handleRetryGps = () => {
    setGpsError(null);
    setIsGpsTracking(true);
    setFollowGps(true);
    setGpsRetryCounter((c) => c + 1);
  };

  // Resolve readable street address in background for live GPS coordinates
  const applyGpsOriginWithReverseGeocode = (coords: Coordinates, fallbackLabel: string) => {
    originLockedTextRef.current = fallbackLabel;
    userHasCustomOriginRef.current = true;
    setOriginText(fallbackLabel);
    setOriginCoords(coords);

    reverseGeocodeCoords(coords).then((streetAddress) => {
      if (streetAddress && originLockedTextRef.current === fallbackLabel) {
        originLockedTextRef.current = streetAddress;
        setOriginText(streetAddress);
      }
    });
  };

  // Fallback IP-based approximate city lookup ONLY when browser geolocation is blocked/unavailable
  const handleUseNetworkApproxLocation = async () => {
    setIsLocating(true);
    setLocationStatus('Detecting approximate network city...');
    try {
      const res = await fetch('https://get.geojs.io/v1/ip/geo.json');
      if (res.ok) {
        const data = await res.json();
        const lat = parseFloat(data.latitude);
        const lng = parseFloat(data.longitude);
        if (Number.isFinite(lat) && Number.isFinite(lng)) {
          const coords = { lat, lng };
          const cityLabel = [data.city, data.region, data.country].filter(Boolean).join(', ') || `${lat.toFixed(3)}, ${lng.toFixed(3)}`;
          setGpsTelemetry({
            coords,
            heading: null,
            speedKmh: null,
            accuracyMeters: 2500,
            timestamp: Date.now(),
          });
          setGpsModeLabel('Network Approx.');
          setGpsError(null);
          setFollowGps(true);
          applyGpsOriginWithReverseGeocode(coords, `${cityLabel} (Network Approx.)`);
          if (!userHasCustomDestRef.current && !initialDestination) {
            setDestCoords(null);
            destLockedTextRef.current = null;
            setDestinationText('');
          }
          setLocationStatus(`Centered near ${cityLabel}. Pin your exact street on map if needed.`);
          setTimeout(() => setLocationStatus(null), 4500);
          setIsLocating(false);
          return;
        }
      }
    } catch {
      // ignore network error
    }
    setIsLocating(false);
    setLocationStatus('Could not detect network location. Use "Pin My Spot" on the map.');
    setTimeout(() => setLocationStatus(null), 4000);
  };

  // Manual click-on-map handler to set current position when GPS is blocked indoors/iframe
  const handleMapClickPin = (coords: Coordinates) => {
    setIsPinningLocation(false);
    setGpsTelemetry({
      coords,
      heading: null,
      speedKmh: null,
      accuracyMeters: 15,
      timestamp: Date.now(),
    });
    setGpsModeLabel('Pinned');
    setGpsError(null);
    setFollowGps(true);
    const label = `Pinned Location (${coords.lat.toFixed(4)}, ${coords.lng.toFixed(4)})`;
    applyGpsOriginWithReverseGeocode(coords, label);
    if (!userHasCustomDestRef.current && !initialDestination) {
      setDestCoords(null);
      destLockedTextRef.current = null;
      setDestinationText('');
    }
    setLocationStatus('Location pinned! Enter any destination to route from here.');
    setTimeout(() => setLocationStatus(null), 3500);
  };

  // Automatic or manual rerouting from live GPS coordinates while traveling (tailored per mode)
  const handleRerouteFromGps = (
    coords: Coordinates,
    preserveUserSpotEdits = hasUserEditedTouristSpotsRef.current,
    reason = 'Off route'
  ) => {
    setIsRerouting(true);
    setRerouteReason(reason);
    const label = `My Live GPS (${coords.lat.toFixed(4)}, ${coords.lng.toFixed(4)})`;
    preserveAttractionOnOriginChangeRef.current = true;

    if (selectedMode === 'tourist' && !preserveUserSpotEdits) {
      // Re-discover and cover the most tourist attractions along the rerouted corridor
      selectedIdsRef.current = null;
      setSelectedAttractionIds(null);
      setActiveCustomTouristAttraction(null);
    }

    applyGpsOriginWithReverseGeocode(coords, label);

    const modeMsg =
      selectedMode === 'commuter'
        ? 'most cost-effective & least congested route'
        : selectedMode === 'emergency'
        ? 'fastest, least time-consuming & least congested route'
        : preserveUserSpotEdits
        ? 'best route covering your selected tourist stops'
        : 'route covering the most tourist attractions';

    setLocationStatus(`${reason} — recalculating ${modeMsg} from your live GPS location...`);
    setTimeout(() => setLocationStatus(null), 4000);
  };

  // Geolocation handler for "Use Current Location" (uses active stream or 2-tier fast lookup)
  const handleUseCurrentLocation = () => {
    if (!navigator.geolocation) {
      setLocationStatus('Geolocation is not supported by your browser. Try Pin My Spot.');
      return;
    }

    setGpsError(null);
    setIsGpsTracking(true);
    setFollowGps(true);

    if (gpsTelemetry && Date.now() - gpsTelemetry.timestamp < 30000) {
      const userCoords = gpsTelemetry.coords;
      const label = `My Current GPS Location (${userCoords.lat.toFixed(4)}, ${userCoords.lng.toFixed(4)})`;
      applyGpsOriginWithReverseGeocode(userCoords, label);
      setLocationStatus('Live GPS position locked as starting point.');
      setTimeout(() => setLocationStatus(null), 3000);
      return;
    }

    setIsLocating(true);
    setLocationStatus('Acquiring your current location...');

    // Use coarse/fast positioning first so laptops & indoor devices respond immediately
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setIsLocating(false);
        const userCoords: Coordinates = {
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
        };
        setGpsTelemetry({
          coords: userCoords,
          heading: pos.coords.heading ?? null,
          speedKmh: typeof pos.coords.speed === 'number' ? Math.round(pos.coords.speed * 3.6) : null,
          accuracyMeters: pos.coords.accuracy ?? null,
          timestamp: pos.timestamp || Date.now(),
        });
        const label = `My Current Location (${userCoords.lat.toFixed(4)}, ${userCoords.lng.toFixed(4)})`;
        applyGpsOriginWithReverseGeocode(userCoords, label);
        setLocationStatus('Current location locked!');
        setTimeout(() => setLocationStatus(null), 3000);
      },
      (err) => {
        setIsLocating(false);
        console.warn('Geolocation quick-fix error:', err);
        if (err.code === err.PERMISSION_DENIED) {
          setLocationStatus('Location blocked in browser/preview. Use "Pin My Spot" or open Shared URL on phone.');
        } else {
          setLocationStatus('GPS taking longer than expected — still watching, or tap "Pin My Spot".');
        }
        setTimeout(() => setLocationStatus(null), 4500);
      },
      { timeout: 12000, maximumAge: 60000, enableHighAccuracy: false }
    );
  };

  // Swap locations
  const handleSwapLocations = () => {
    if (!destCoords) return;
    const tempText = originText;
    const tempCoords = originCoords;
    const tempLocked = originLockedTextRef.current;
    const tempCustom = userHasCustomOriginRef.current;

    originLockedTextRef.current = destLockedTextRef.current;
    destLockedTextRef.current = tempLocked;
    userHasCustomOriginRef.current = userHasCustomDestRef.current;
    userHasCustomDestRef.current = tempCustom;

    setOriginText(destinationText);
    setOriginCoords(destCoords);
    setDestinationText(tempText);
    setDestCoords(tempCoords);
  };

  // One-click city presets
  const handleSelectCityPreset = (originName: string, destName: string) => {
    const orig = GLOBAL_PRESET_LOCATIONS.find((l) => l.name.includes(originName)) || GLOBAL_PRESET_LOCATIONS[0];
    const dest = GLOBAL_PRESET_LOCATIONS.find((l) => l.name.includes(destName)) || GLOBAL_PRESET_LOCATIONS[1];

    setActiveCustomTouristAttraction(null);
    setSelectedAttractionCategory('all');
    originLockedTextRef.current = orig.address;
    destLockedTextRef.current = dest.address;
    userHasCustomOriginRef.current = true;
    userHasCustomDestRef.current = true;
    setOriginText(orig.address);
    if (orig.coords) setOriginCoords(orig.coords);
    setDestinationText(dest.address);
    if (dest.coords) setDestCoords(dest.coords);
  };

  const handleRouteViaAttraction = async (poi: TouristAttraction) => {
    hasUserEditedTouristSpotsRef.current = true;
    const nextIds = [poi.id];
    selectedIdsRef.current = nextIds;
    setSelectedAttractionIds(nextIds);
    setActiveCustomTouristAttraction(poi);
    setSelectedAttraction(poi);
    setLocationStatus(`Marking only ${poi.name} & calculating easiest route...`);
    await handleComputeRoutes(originCoords, destCoords, poi, nextIds);
    setLocationStatus(`✓ Easiest route updated covering ${poi.name}.`);
    setTimeout(() => setLocationStatus(null), 3500);
  };

  const handleToggleSelectAttraction = async (poi: TouristAttraction) => {
    hasUserEditedTouristSpotsRef.current = true;
    const currentIds = selectedIdsRef.current || [];
    const isAlreadySelected = currentIds.includes(poi.id);

    if (!isAlreadySelected && currentIds.length >= 10) {
      setLocationStatus('Up to 10 tourist spots can be selected per tour for optimal routing.');
      setTimeout(() => setLocationStatus(null), 3200);
      return;
    }

    const nextIds = isAlreadySelected
      ? currentIds.filter((id) => id !== poi.id)
      : [...currentIds, poi.id];

    selectedIdsRef.current = nextIds;
    setSelectedAttractionIds(nextIds);
    setActiveCustomTouristAttraction(null);

    if (isAlreadySelected && selectedAttraction?.id === poi.id) {
      setSelectedAttraction(null);
    }

    setLocationStatus(
      isAlreadySelected
        ? `Deselected "${poi.name}" — updating map markers & easiest route...`
        : `Selected "${poi.name}" — marking on map & calculating easiest route...`
    );
    await handleComputeRoutes(originCoords, destCoords, null, nextIds);
    setLocationStatus(
      nextIds.length === 0
        ? '✓ 0 spots selected — showing easiest direct route.'
        : `✓ Map & easiest route updated for ${nextIds.length} selected ${nextIds.length === 1 ? 'spot' : 'spots'}.`
    );
    setTimeout(() => setLocationStatus(null), 3200);
  };

  const handleRemoveAttraction = async (poi: TouristAttraction) => {
    const currentIds = selectedIdsRef.current || [];
    if (currentIds.includes(poi.id)) {
      await handleToggleSelectAttraction(poi);
    }
  };

  const handleSelectTopEasyAttractions = async () => {
    hasUserEditedTouristSpotsRef.current = true;
    const topIds = discoveredAttractions.slice(0, Math.min(5, discoveredAttractions.length)).map((p) => p.id);
    selectedIdsRef.current = topIds;
    setSelectedAttractionIds(topIds);
    setActiveCustomTouristAttraction(null);
    setSelectedAttraction(null);
    setLocationStatus(`Selecting top ${topIds.length} easiest stops & calculating tour...`);
    await handleComputeRoutes(originCoords, destCoords, null, topIds);
    setLocationStatus(`✓ Top ${topIds.length} easy tourist spots marked on map!`);
    setTimeout(() => setLocationStatus(null), 3000);
  };

  const handleSelectAllAttractions = async () => {
    hasUserEditedTouristSpotsRef.current = true;
    const allIds = discoveredAttractions.slice(0, 10).map((p) => p.id);
    selectedIdsRef.current = allIds;
    setSelectedAttractionIds(allIds);
    setActiveCustomTouristAttraction(null);
    setLocationStatus(`Selecting ${allIds.length} tourist spots & calculating easiest route...`);
    await handleComputeRoutes(originCoords, destCoords, null, allIds);
    setLocationStatus(`✓ Marked ${allIds.length} selected spots on map & calculated easiest tour!`);
    setTimeout(() => setLocationStatus(null), 3000);
  };

  const handleClearAttractions = async () => {
    hasUserEditedTouristSpotsRef.current = true;
    selectedIdsRef.current = [];
    setSelectedAttractionIds([]);
    setActiveCustomTouristAttraction(null);
    setSelectedAttraction(null);
    setLocationStatus('Clearing tourist pins & finding easiest direct route...');
    await handleComputeRoutes(originCoords, destCoords, null, []);
    setLocationStatus('✓ Tourist pins cleared — direct route active.');
    setTimeout(() => setLocationStatus(null), 3000);
  };

  const getTouristCategoryPill = (cat: string) => {
    switch (cat) {
      case 'planetarium':
        return { label: '🪐 Planetarium & Space', style: 'bg-purple-500/20 text-purple-300 border-purple-500/40' };
      case 'museum':
        return { label: '🏛️ Museum & Art', style: 'bg-amber-500/20 text-amber-300 border-amber-500/40' };
      case 'temple':
        return { label: '🛕 Temple & Heritage', style: 'bg-orange-500/20 text-orange-300 border-orange-500/40' };
      case 'park':
        return { label: '🌳 Park & Gardens', style: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40' };
      case 'historic':
        return { label: '🏰 Historic Monument', style: 'bg-red-500/20 text-red-300 border-red-500/40' };
      default:
        return { label: '🗽 Landmark & Plaza', style: 'bg-sky-500/20 text-sky-300 border-sky-500/40' };
    }
  };

  const touristCategories = [
    { id: 'all', label: 'All Sights' },
    { id: 'museum', label: '🏛️ Museums' },
    { id: 'planetarium', label: '🪐 Planetariums' },
    { id: 'temple', label: '🛕 Temples' },
    { id: 'park', label: '🌳 Parks' },
    { id: 'landmark', label: '🗽 Landmarks' },
  ];

  const currentRoute = routes.find((r) => r.id === selectedRouteId) || routes[0];
  const modeConfig = TRAVEL_MODES[selectedMode];

  // Continuous live GPS route-match (detects going off-route or wrong direction along the route)
  const liveRouteMatch = useMemo(() => {
    if (!isGpsTracking || !gpsTelemetry || !currentRoute?.path || currentRoute.path.length < 2) {
      return null;
    }
    return matchGpsToRoute(
      gpsTelemetry.coords,
      currentRoute.path,
      currentRoute.steps || [],
      gpsTelemetry.heading
    );
  }, [isGpsTracking, gpsTelemetry, currentRoute]);

  // Automatic Wrong-Way & Off-Route Rerouting using continuous Live GPS
  useEffect(() => {
    const routeId = currentRoute?.id || '';
    if (prevMonitoredRouteIdRef.current !== routeId) {
      prevMonitoredRouteIdRef.current = routeId;
      offRouteStreakRef.current = 0;
      wrongWayStreakRef.current = 0;
      progressAnchorRef.current = null;
    }

    if (
      !destCoords ||
      !currentRoute ||
      !isGpsTracking ||
      !gpsTelemetry ||
      !liveRouteMatch ||
      isResolvingRoute ||
      isRerouting ||
      (isNavigating && navSource === 'sim')
    ) {
      return;
    }

    const distFromOriginKm = getDistanceKm(gpsTelemetry.coords, originCoords);
    if (
      distFromOriginKm <= 3.0 ||
      liveRouteMatch.distanceToRouteMeters <= 1200 ||
      (isNavigating && navSource === 'gps' && liveRouteMatch.distanceToRouteMeters <= 50000)
    ) {
      hasJoinedRouteAreaRef.current = true;
    }

    if (!hasJoinedRouteAreaRef.current || liveRouteMatch.isNearDestination) {
      return;
    }

    const acc = gpsTelemetry.accuracyMeters ?? 25;
    if (acc > 250) return;

    const offRouteThresholdMeters = Math.max(55, Math.min(180, 45 + acc * 0.6));
    const isOffRoute =
      liveRouteMatch.distanceToRouteMeters > offRouteThresholdMeters &&
      liveRouteMatch.distanceToRouteMeters <= 50000;

    if (isOffRoute) {
      offRouteStreakRef.current += 1;
    } else {
      offRouteStreakRef.current = 0;
    }

    // Wrong-direction detection: check physical backward movement or driving heading >= 120° opposite
    if (!progressAnchorRef.current) {
      progressAnchorRef.current = {
        coords: gpsTelemetry.coords,
        traveledKm: liveRouteMatch.traveledKm,
      };
    } else {
      const movedFromAnchorMeters =
        getDistanceKm(progressAnchorRef.current.coords, gpsTelemetry.coords) * 1000;
      if (movedFromAnchorMeters >= 15) {
        const traveledDeltaMeters =
          (liveRouteMatch.traveledKm - progressAnchorRef.current.traveledKm) * 1000;
        const moveBearing = computeBearingDegrees(
          progressAnchorRef.current.coords,
          gpsTelemetry.coords
        );
        const dirDiff = Math.abs(
          ((moveBearing - liveRouteMatch.segmentBearingDegrees + 540) % 360) - 180
        );
        progressAnchorRef.current = {
          coords: gpsTelemetry.coords,
          traveledKm: liveRouteMatch.traveledKm,
        };

        if (traveledDeltaMeters < -45 || (dirDiff >= 125 && traveledDeltaMeters < -15)) {
          wrongWayStreakRef.current += 1;
        } else {
          wrongWayStreakRef.current = 0;
        }
      }
    }

    if (
      liveRouteMatch.isWrongDirection &&
      (gpsTelemetry.speedKmh ?? 0) >= 6 &&
      !isOffRoute
    ) {
      wrongWayStreakRef.current += 1;
    }

    const shouldRerouteOffRoute =
      offRouteStreakRef.current >= 2 ||
      (isOffRoute &&
        liveRouteMatch.distanceToRouteMeters > Math.max(120, offRouteThresholdMeters * 1.6));
    const shouldRerouteWrongWay = wrongWayStreakRef.current >= 2;

    // Emergency Mode live speed-drop surge check: if vehicle slows to <= 8 km/h on route, re-scan live Google traffic for a faster detour
    if (
      !shouldRerouteOffRoute &&
      !shouldRerouteWrongWay &&
      selectedMode === 'emergency' &&
      isNavigating &&
      navSource === 'gps' &&
      !isOffRoute &&
      liveRouteMatch.remainingDistanceKm > 0.3 &&
      gpsTelemetry.speedKmh !== null &&
      gpsTelemetry.speedKmh <= 8
    ) {
      slowTrafficStreakRef.current += 1;
      const nowSurge = Date.now();
      if (
        slowTrafficStreakRef.current >= 3 &&
        nowSurge - lastEmergencySurgeCheckRef.current >= 35000
      ) {
        lastEmergencySurgeCheckRef.current = nowSurge;
        slowTrafficStreakRef.current = 0;
        handleComputeRoutes(gpsTelemetry.coords, destCoords, null, null, true);
      }
    } else {
      slowTrafficStreakRef.current = 0;
    }

    if (!shouldRerouteOffRoute && !shouldRerouteWrongWay) {
      return;
    }

    const now = Date.now();
    if (now - lastAutoRerouteAtRef.current < 10000) {
      return;
    }

    lastAutoRerouteAtRef.current = now;
    offRouteStreakRef.current = 0;
    wrongWayStreakRef.current = 0;
    progressAnchorRef.current = null;

    handleRerouteFromGps(
      gpsTelemetry.coords,
      selectedMode === 'tourist' ? hasUserEditedTouristSpotsRef.current : true,
      shouldRerouteWrongWay ? 'Wrong way detected' : 'Off route'
    );
  }, [
    destCoords,
    originCoords,
    currentRoute,
    isGpsTracking,
    gpsTelemetry,
    liveRouteMatch,
    isResolvingRoute,
    isRerouting,
    isNavigating,
    navSource,
    selectedMode,
  ]);

  const renderModeIcon = (id: TravelModeId, className = 'w-4 h-4') => {
    switch (id) {
      case 'tourist':
        return <Compass className={className} />;
      case 'emergency':
        return <Siren className={className} />;
      case 'commuter':
        return <Briefcase className={className} />;
    }
  };

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col">
      {/* Top Header */}
      <header className="border-b border-slate-800/80 bg-slate-900/80 backdrop-blur-md sticky top-0 z-40 px-4 py-3">
        <div className="max-w-7xl mx-auto flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <button
              onClick={onBackToHome}
              className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white transition-colors"
              title="Return to Home Mode Selection"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <div>
              <div className="flex items-center gap-2">
                <span className="font-bold text-base text-white">Navora</span>
                <span
                  className={`text-[11px] font-semibold px-2 py-0.5 rounded-full border ${modeConfig.theme.badgeBg}`}
                >
                  {modeConfig.title}
                </span>
              </div>
              <p className="text-[11px] text-slate-400 hidden sm:block">Navigate Your Way • {modeConfig.subtitle}</p>
            </div>
          </div>

          {/* Quick Mode Switcher Tabs */}
          <div className="flex items-center gap-1 bg-slate-950 p-1 rounded-xl border border-slate-800">
            {(['tourist', 'emergency', 'commuter'] as TravelModeId[]).map((mId) => {
              const active = selectedMode === mId;
              const cfg = TRAVEL_MODES[mId];
              return (
                <button
                  key={mId}
                  onClick={() => setSelectedMode(mId)}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                    active
                      ? `${cfg.theme.badgeBg} shadow-sm`
                      : 'text-slate-400 hover:text-slate-200 hover:bg-slate-900'
                  }`}
                >
                  {renderModeIcon(mId, 'w-3.5 h-3.5')}
                  <span className="hidden md:inline">{cfg.title.replace(' Mode', '')}</span>
                </button>
              );
            })}
          </div>
        </div>
      </header>

      {/* Main Split Layout: Left Control Panel & Right Google Map View */}
      <div className="flex-1 flex flex-col lg:flex-row overflow-hidden relative">
        {/* Left Side: Planning Controls & Routes Drawer */}
        <div className="w-full lg:w-[480px] xl:w-[520px] bg-slate-900/90 border-r border-slate-800 flex flex-col shrink-0 overflow-y-auto max-h-[calc(100vh-65px)]">
          <div className="p-4 sm:p-6 space-y-5">
            {/* Quick City Presets Row */}
            <div className="flex items-center gap-2 overflow-x-auto pb-1 text-xs text-slate-400">
              <span className="flex items-center gap-1 font-semibold text-slate-300 shrink-0">
                <Globe2 className="w-3.5 h-3.5 text-sky-400" /> Quick Cities:
              </span>
              <button
                onClick={() => handleSelectCityPreset('Times Square', 'Central Park')}
                className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 whitespace-nowrap border border-slate-700"
              >
                New York
              </button>
              <button
                onClick={() => handleSelectCityPreset('Ferry Building', 'Golden Gate')}
                className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 whitespace-nowrap border border-slate-700"
              >
                San Francisco
              </button>
              <button
                onClick={() => handleSelectCityPreset('Big Ben', 'Tower Bridge')}
                className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 whitespace-nowrap border border-slate-700"
              >
                London
              </button>
              <button
                onClick={() => handleSelectCityPreset('Eiffel Tower', 'Louvre')}
                className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 whitespace-nowrap border border-slate-700"
              >
                Paris
              </button>
              <button
                onClick={() => handleSelectCityPreset('Shibuya', 'Tokyo Tower')}
                className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 whitespace-nowrap border border-slate-700"
              >
                Tokyo
              </button>
            </div>

            {/* Universal Location Input Card */}
            <div className="bg-slate-950/80 rounded-2xl p-4 border border-slate-800/80 shadow-lg space-y-3 relative">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                  <Building className="w-3.5 h-3.5 text-sky-400" /> Enter Any Worldwide Location
                </span>
                <span className="text-[10px] text-emerald-400 font-mono">Live Search Enabled</span>
              </div>

              {/* Origin Field */}
              <div className="relative" ref={originInputRef}>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-xs font-semibold text-slate-300 flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-full bg-emerald-500"></span>
                    Starting Location
                  </label>
                  <button
                    onClick={handleUseCurrentLocation}
                    disabled={isLocating}
                    className="text-[11px] text-sky-400 hover:text-sky-300 flex items-center gap-1 font-medium transition-colors"
                  >
                    <Navigation className={`w-3 h-3 ${isLocating ? 'animate-spin' : ''}`} />
                    <span>{isLocating ? 'Locating...' : 'Use Current Location'}</span>
                  </button>
                </div>

                <div className="relative">
                  <textarea
                    ref={originTextareaRef}
                    rows={1}
                    value={originText}
                    title={originText}
                    onChange={(e) => {
                      originLockedTextRef.current = null;
                      setOriginText(e.target.value.replace(/\r?\n/g, ' '));
                      setShowOriginDropdown(true);
                    }}
                    onFocus={() => setShowOriginDropdown(true)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleFindRoutes();
                      }
                    }}
                    placeholder="Type ANY city, street address, or landmark worldwide..."
                    className="w-full pl-3 pr-8 py-2.5 rounded-xl bg-slate-900 border border-slate-700/80 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-sky-500 focus:ring-1 focus:ring-sky-500 resize-none overflow-hidden leading-relaxed block"
                  />
                  {isSearchingOrigin ? (
                    <Loader2 className="w-4 h-4 text-sky-400 absolute right-3 top-3 animate-spin" />
                  ) : (
                    <MapPin className="w-4 h-4 text-emerald-500 absolute right-3 top-3 pointer-events-none" />
                  )}
                </div>

                {/* Origin Worldwide Autocomplete Dropdown */}
                {showOriginDropdown && (
                  <div className="absolute top-full left-0 right-0 mt-1 bg-slate-900 border border-slate-700 rounded-xl shadow-2xl z-30 max-h-64 overflow-y-auto">
                    <div className="p-2 text-[10px] uppercase font-bold text-slate-400 bg-slate-800/80 px-3 flex items-center justify-between">
                      <span>Matching Locations Worldwide</span>
                      {isSearchingOrigin && <span className="text-sky-400">Searching...</span>}
                    </div>
                    {originSuggestions.length === 0 && !isSearchingOrigin ? (
                      <div className="px-3 py-3 text-xs text-slate-400">
                        No matching locations found. Try adding city or area name.
                      </div>
                    ) : (
                      originSuggestions.map((loc, idx) => (
                        <button
                          key={loc.id || loc.placeId || idx}
                          type="button"
                          onClick={() => handleSelectOriginSuggestion(loc)}
                          className="w-full text-left px-3 py-2.5 text-xs hover:bg-slate-800 text-slate-200 hover:text-white flex flex-col border-b border-slate-800/60 last:border-0 transition-colors cursor-pointer"
                        >
                          <div className="flex items-start gap-1.5 font-semibold text-white">
                            <MapPin className="w-3 h-3 text-emerald-400 shrink-0 mt-0.5" />
                            <span className="break-words leading-snug">{loc.name}</span>
                          </div>
                          <span className="text-[11px] text-slate-400 break-words leading-snug mt-0.5 pl-4.5">{loc.address}</span>
                        </button>
                      ))
                    )}
                  </div>
                )}
              </div>

              {/* Swap Button Divider */}
              <div className="flex items-center justify-center -my-1">
                <button
                  type="button"
                  onClick={handleSwapLocations}
                  className="p-1.5 rounded-full bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white border border-slate-700 shadow transition-transform hover:rotate-180"
                  title="Swap Origin and Destination"
                >
                  <ArrowUpDown className="w-3.5 h-3.5" />
                </button>
              </div>

              {/* Destination Field */}
              <div className="relative" ref={destInputRef}>
                <label className="text-xs font-semibold text-slate-300 flex items-center gap-1.5 mb-1">
                  <span className="w-2.5 h-2.5 rounded-full bg-rose-500"></span>
                  Destination
                </label>

                <div className="relative">
                  <textarea
                    ref={destTextareaRef}
                    rows={1}
                    value={destinationText}
                    title={destinationText}
                    onChange={(e) => {
                      destLockedTextRef.current = null;
                      setDestinationText(e.target.value.replace(/\r?\n/g, ' '));
                      setShowDestDropdown(true);
                    }}
                    onFocus={() => setShowDestDropdown(true)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleFindRoutes();
                      }
                    }}
                    placeholder="Type ANY destination address, airport, or attraction worldwide..."
                    className="w-full pl-3 pr-8 py-2.5 rounded-xl bg-slate-900 border border-slate-700/80 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-rose-500 focus:ring-1 focus:ring-rose-500 resize-none overflow-hidden leading-relaxed block"
                  />
                  {isSearchingDest ? (
                    <Loader2 className="w-4 h-4 text-sky-400 absolute right-3 top-3 animate-spin" />
                  ) : (
                    <MapPin className="w-4 h-4 text-rose-500 absolute right-3 top-3 pointer-events-none" />
                  )}
                </div>

                {/* Destination Worldwide Autocomplete Dropdown */}
                {showDestDropdown && (
                  <div className="absolute top-full left-0 right-0 mt-1 bg-slate-900 border border-slate-700 rounded-xl shadow-2xl z-30 max-h-64 overflow-y-auto">
                    <div className="p-2 text-[10px] uppercase font-bold text-slate-400 bg-slate-800/80 px-3 flex items-center justify-between">
                      <span>Matching Locations Worldwide</span>
                      {isSearchingDest && <span className="text-sky-400">Searching...</span>}
                    </div>
                    {destSuggestions.length === 0 && !isSearchingDest ? (
                      <div className="px-3 py-3 text-xs text-slate-400">
                        No matching locations found. Try adding city or area name.
                      </div>
                    ) : (
                      destSuggestions.map((loc, idx) => (
                        <button
                          key={loc.id || loc.placeId || idx}
                          type="button"
                          onClick={() => handleSelectDestSuggestion(loc)}
                          className="w-full text-left px-3 py-2.5 text-xs hover:bg-slate-800 text-slate-200 hover:text-white flex flex-col border-b border-slate-800/60 last:border-0 transition-colors cursor-pointer"
                        >
                          <div className="flex items-start gap-1.5 font-semibold text-white">
                            <MapPin className="w-3 h-3 text-rose-400 shrink-0 mt-0.5" />
                            <span className="break-words leading-snug">{loc.name}</span>
                          </div>
                          <span className="text-[11px] text-slate-400 break-words leading-snug mt-0.5 pl-4.5">{loc.address}</span>
                        </button>
                      ))
                    )}
                  </div>
                )}
              </div>

              {/* Status message */}
              {locationStatus && (
                <p className="text-[11px] text-sky-300 bg-sky-950/50 px-2.5 py-1.5 rounded-lg border border-sky-800/50 flex items-center gap-1.5">
                  <Check className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                  <span>{locationStatus}</span>
                </p>
              )}

              {/* Find Routes Button */}
              <button
                onClick={handleFindRoutes}
                disabled={isResolvingRoute}
                className="w-full py-3 px-4 rounded-xl bg-gradient-to-r from-sky-500 to-indigo-600 hover:from-sky-400 hover:to-indigo-500 text-white font-bold text-xs flex items-center justify-center gap-2 shadow-lg shadow-indigo-500/20 transition-all hover:shadow-indigo-500/30 cursor-pointer disabled:opacity-50"
              >
                {isResolvingRoute ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Resolving Location & Routing...</span>
                  </>
                ) : (
                  <>
                    <Search className="w-4 h-4" />
                    <span>Find Routes in {modeConfig.title}</span>
                  </>
                )}
              </button>
            </div>

            {/* Live Traffic Bottlenecks & Route Advisories Strip */}
            <div className="p-3.5 rounded-xl bg-slate-950/80 border border-slate-800 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className={`w-8 h-8 rounded-lg flex items-center justify-center border ${
                  activeIncidents.length > 0
                    ? 'bg-amber-500/15 border-amber-500/30 text-amber-400'
                    : 'bg-emerald-500/15 border-emerald-500/30 text-emerald-400'
                }`}>
                  <AlertTriangle className="w-4 h-4" />
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-semibold text-white">Live Route Bottlenecks</span>
                    <span className={`text-[10px] px-1.5 py-0.2 rounded font-mono ${
                      activeIncidents.length > 0
                        ? 'bg-amber-500/20 text-amber-300'
                        : 'bg-emerald-500/20 text-emerald-300'
                    }`}>
                      {activeIncidents.length > 0 ? `${activeIncidents.length} detected` : 'All clear'}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-400">
                    {activeIncidents.length > 0
                      ? 'Slowdowns detected by live Google speed telemetry'
                      : avoidClosures
                      ? 'Auto-routing around congested corridors'
                      : 'Direct corridor monitoring active'}
                  </p>
                </div>
              </div>

              <button
                onClick={() => setShowIncidentsDrawer(!showIncidentsDrawer)}
                className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-medium border border-slate-700 shrink-0"
              >
                {showIncidentsDrawer ? 'Hide Details' : 'Details'}
              </button>
            </div>

            {/* Incidents Drawer (Toggleable) */}
            {showIncidentsDrawer && (
              <IncidentsDrawer
                incidents={activeIncidents}
                avoidClosures={avoidClosures}
                onToggleAvoidClosures={() => setAvoidClosures(!avoidClosures)}
                selectedIncident={selectedIncident}
                onSelectIncident={(inc) => setSelectedIncident(inc)}
                onClose={() => setShowIncidentsDrawer(false)}
              />
            )}

            {/* Mode-Specific Guidance Banner */}
            <div className={`p-4 rounded-2xl border ${modeConfig.theme.primaryBg} ${modeConfig.theme.borderColor} relative overflow-hidden`}>
              <div className="flex items-start gap-3">
                <div className="p-2 rounded-xl bg-slate-900/60 shadow-md">
                  {renderModeIcon(selectedMode, 'w-5 h-5 text-white')}
                </div>
                <div>
                  <h4 className="text-xs font-bold text-white uppercase tracking-wider mb-1">
                    {modeConfig.title} Active Strategy
                  </h4>
                  <p className="text-xs text-slate-200 leading-relaxed mb-2">{modeConfig.corePriority}</p>

                  <div className="flex flex-wrap gap-2 text-[10px]">
                    {selectedMode === 'tourist' && (
                      <span className="px-2 py-0.5 rounded bg-amber-500/20 text-amber-200 border border-amber-500/30 font-medium">
                        ★ Selected-Only Map Pins & Easiest Tour Ranking
                      </span>
                    )}
                    {selectedMode === 'emergency' && (
                      <>
                        <span className="px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-200 border border-emerald-500/30 font-medium">
                          ⚡ Least Time-Consuming Route • Live Google Traffic
                        </span>
                        <span className="px-2 py-0.5 rounded bg-rose-500/20 text-rose-200 border border-rose-500/40 font-semibold">
                          🛡️ Auto-Detour Active • 15s Crash &amp; Surge Scan
                        </span>
                      </>
                    )}
                    {selectedMode === 'commuter' && (
                      <span className="px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-200 border border-emerald-500/30 font-medium">
                        ⛽ Cost-Effective • 🚦 Least Congested • 🛣️ Wide & Easy Roads • 💡 Well-Lit
                      </span>
                    )}
                    {trafficCollectedAt && (
                      <span
                        className={`px-2 py-0.5 rounded border font-mono flex items-center gap-1.5 ${
                          currentRoute?.trafficDataSource === 'estimated'
                            ? 'bg-amber-950/70 text-amber-300 border-amber-500/40'
                            : 'bg-slate-900/90 text-emerald-300 border-emerald-500/30'
                        }`}
                      >
                        <span
                          className={`w-1.5 h-1.5 rounded-full ${
                            currentRoute?.trafficDataSource === 'estimated'
                              ? 'bg-amber-400'
                              : 'bg-emerald-400 animate-pulse'
                          }`}
                        />
                        {currentRoute?.trafficDataSource === 'live_google_segments'
                          ? `Live Google Traffic • ${trafficCollectedAt}`
                          : currentRoute?.trafficDataSource === 'live_google_duration'
                          ? `Live Traffic ETA • ${trafficCollectedAt}`
                          : `Estimated Flow • ${trafficCollectedAt}`}
                      </span>
                    )}
                  </div>
                </div>
              </div>
            </div>

            {selectedMode === 'emergency' && emergencyDetourAlert && (
              <div className="p-3.5 rounded-2xl bg-rose-950/70 border border-rose-400/60 shadow-lg flex items-start justify-between gap-3">
                <div className="flex items-start gap-2.5">
                  <div className="w-8 h-8 rounded-xl bg-rose-500/25 border border-rose-400/50 flex items-center justify-center text-rose-300 shrink-0 mt-0.5">
                    <ShieldAlert className="w-4 h-4 animate-pulse" />
                  </div>
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-bold text-white">
                        Emergency Auto-Detour Activated
                      </span>
                      {emergencyDetourAlert.minutesSaved > 0 && (
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/40">
                          Saved {emergencyDetourAlert.minutesSaved} min ({emergencyDetourAlert.previousEtaMinutes}m → {emergencyDetourAlert.newEtaMinutes}m)
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-rose-200 mt-1">
                      {emergencyDetourAlert.reason} • Switched to <strong className="text-white">{emergencyDetourAlert.newRouteName}</strong> at {emergencyDetourAlert.triggeredAt}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setEmergencyDetourAlert(null)}
                  className="text-rose-300 hover:text-white p-1 cursor-pointer"
                  title="Dismiss alert"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            )}

            {/* Route Options Comparison List */}
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h4 className="text-xs font-bold uppercase tracking-wider text-slate-400">
                  {selectedMode === 'commuter' ? 'Best Commuter Route' : `Calculated Routes (${routes.length})`}
                </h4>
                {destCoords ? (
                  <button
                    type="button"
                    disabled={isResolvingRoute}
                    onClick={() => handleComputeRoutes(originCoords, destCoords, activeCustomTouristAttraction, selectedIdsRef.current)}
                    className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-emerald-300 border border-emerald-500/30 text-[11px] font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                    title="Re-collect live Google traffic telemetry and refresh route timings"
                  >
                    <RefreshCw className={`w-3 h-3 ${isResolvingRoute ? 'animate-spin' : ''}`} />
                    <span>Refresh Live Traffic</span>
                  </button>
                ) : (
                  <span className="text-[11px] text-slate-400">
                    {selectedMode === 'emergency'
                      ? 'Auto-scans every 15s for crashes & surges'
                      : 'Auto-updates live traffic every 30s'}
                  </span>
                )}
              </div>

              {routes.length === 0 && !isResolvingRoute && !destCoords && (
                <div className="p-4 rounded-2xl border border-emerald-500/30 bg-emerald-950/20 text-xs text-emerald-200 space-y-1.5">
                  <p className="font-bold text-emerald-300 flex items-center gap-1.5">
                    <Navigation className="w-3.5 h-3.5" />
                    <span>Live Location Ready</span>
                  </p>
                  <p className="text-slate-300 leading-relaxed">
                    Your current location is set as Starting Location. Type any destination above to calculate live routes and start real-time GPS navigation.
                  </p>
                </div>
              )}

              {routes.map((route) => {
                const isSelected = selectedRouteId === route.id;
                const trafficBadgeStyle =
                  route.trafficLevel === 'clear'
                    ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40'
                    : route.trafficLevel === 'moderate'
                    ? 'bg-amber-500/15 text-amber-300 border-amber-500/40'
                    : 'bg-rose-500/15 text-rose-300 border-rose-500/40';
                const trafficLabel =
                  route.trafficLevel === 'clear'
                    ? 'Least Congested'
                    : route.trafficLevel === 'moderate'
                    ? 'Moderate Traffic'
                    : route.trafficLevel === 'heavy'
                    ? 'Heavy Traffic'
                    : 'Congested';

                return (
                  <div
                    key={route.id}
                    onClick={() => {
                      setSelectedRouteId(route.id);
                      if (selectedMode === 'emergency' && destCoords) {
                        emergencySnapshotRef.current = {
                          destKey: `${destCoords.lat.toFixed(4)},${destCoords.lng.toFixed(4)}`,
                          corridorSignature: getEmergencyCorridorSignature(route, originCoords),
                          name: route.name,
                          durationMinutes: route.durationMinutes,
                          trafficDelayMinutes: route.trafficDelayMinutes ?? 0,
                          clearTrafficPercent: route.clearTrafficPercent ?? 100,
                          trafficLevel: route.trafficLevel,
                          hasCrashOrClosure: Boolean(route.hasCrashOrClosure),
                        };
                      }
                    }}
                    className={`p-4 rounded-2xl border text-left cursor-pointer transition-all ${
                      isSelected
                        ? 'bg-slate-800/90 border-sky-400 ring-2 ring-sky-400/20 shadow-xl'
                        : 'bg-slate-950/60 hover:bg-slate-800/50 border-slate-800'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 mb-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-bold text-sm text-white">{route.name}</span>
                        {route.isRecommended && (
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-sky-500/20 text-sky-300 border border-sky-500/40">
                            {selectedMode === 'tourist' ? 'Low-Traffic Tour' : 'Recommended'}
                          </span>
                        )}
                        {selectedMode === 'tourist' && (
                          <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${trafficBadgeStyle}`}>
                            {route.clearTrafficPercent !== undefined ? `${route.clearTrafficPercent}% Clear • ` : ''}
                            {trafficLabel}
                          </span>
                        )}
                        {selectedMode === 'tourist' && route.easeScore !== undefined && (
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-300 border border-amber-500/40">
                            ✨ {route.easeScore}/100 Ease
                          </span>
                        )}
                        {selectedMode === 'emergency' && (
                          <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${trafficBadgeStyle}`}>
                            {route.clearTrafficPercent !== undefined ? `${route.clearTrafficPercent}% Clear • ` : ''}
                            {trafficLabel}
                          </span>
                        )}
                        {selectedMode === 'commuter' && (
                          <>
                            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/40">
                              ⛽ ~${(route.estimatedFuelCostUSD ?? Number((route.estimatedFuelLiters * 1.15).toFixed(2))).toFixed(2)} Fuel
                            </span>
                            <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${trafficBadgeStyle}`}>
                              {route.clearTrafficPercent ?? 92}% Clear
                            </span>
                            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-sky-500/15 text-sky-300 border border-sky-500/40">
                              🛣️ {route.roadQualityScore ?? 96}/100 Wide Roads
                            </span>
                            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-300 border border-amber-500/40">
                              💡 {route.lightingScore ?? 97}/100 Well-Lit
                            </span>
                          </>
                        )}
                      </div>
                      <span className="text-base font-extrabold text-emerald-400 shrink-0">
                        {formatDurationDisplay(route.durationMinutes)}
                      </span>
                    </div>

                    <p className="text-xs text-slate-400 mb-3">{route.summary}</p>

                    {/* Metric Pills */}
                    {selectedMode === 'emergency' ? (
                      <div className="grid grid-cols-4 gap-2 text-center text-[10px] pt-2 border-t border-slate-800">
                        <div className="bg-slate-900 p-1.5 rounded-lg">
                          <span className="text-slate-500 block">Distance</span>
                          <span className="font-bold text-slate-200">{route.distanceKm} km</span>
                        </div>
                        <div className="bg-slate-900 p-1.5 rounded-lg">
                          <span className="text-slate-500 block">Live Delay</span>
                          <span
                            className={`font-bold ${
                              (route.trafficDelayMinutes ?? 0) === 0 ? 'text-emerald-400' : 'text-amber-400'
                            }`}
                          >
                            {(route.trafficDelayMinutes ?? 0) === 0 ? '0 mins' : `+${route.trafficDelayMinutes} mins`}
                          </span>
                        </div>
                        <div className="bg-slate-900 p-1.5 rounded-lg">
                          <span className="text-slate-500 block">Deviation</span>
                          <span className="font-bold text-sky-300">
                            +{route.deviationPercent ?? 0}%
                          </span>
                        </div>
                        <div className="bg-slate-900 p-1.5 rounded-lg">
                          <span className="text-slate-500 block">Turns</span>
                          <span className="font-bold text-slate-300">
                            {route.turnCount ?? route.steps.length}
                          </span>
                        </div>
                      </div>
                    ) : selectedMode === 'tourist' ? (
                      <div className="grid grid-cols-4 gap-2 text-center text-[10px] pt-2 border-t border-slate-800">
                        <div className="bg-slate-900 p-1.5 rounded-lg">
                          <span className="text-slate-500 block">Marked Stops</span>
                          <span className="font-bold text-amber-300">
                            {route.touristAttractions?.length ?? 0} Selected
                          </span>
                        </div>
                        <div className="bg-slate-900 p-1.5 rounded-lg">
                          <span className="text-slate-500 block">Turns</span>
                          <span className="font-bold text-emerald-400">
                            {route.simpleTurnsCount ?? route.turnCount ?? route.steps.length} turns
                          </span>
                        </div>
                        <div className="bg-slate-900 p-1.5 rounded-lg">
                          <span className="text-slate-500 block">Distance</span>
                          <span className="font-bold text-slate-200">{route.distanceKm} km</span>
                        </div>
                        <div className="bg-slate-900 p-1.5 rounded-lg">
                          <span className="text-slate-500 block">Ease Score</span>
                          <span className="font-bold text-sky-300">{route.easeScore ?? 94}/100</span>
                        </div>
                      </div>
                    ) : (
                      <div className="grid grid-cols-4 gap-2 text-center text-[10px] pt-2 border-t border-slate-800">
                        <div className="bg-slate-900 p-1.5 rounded-lg">
                          <span className="text-slate-500 block">Fuel Cost</span>
                          <span className="font-bold text-emerald-400">
                            ~${(route.estimatedFuelCostUSD ?? Number((route.estimatedFuelLiters * 1.15).toFixed(2))).toFixed(2)}
                          </span>
                        </div>
                        <div className="bg-slate-900 p-1.5 rounded-lg">
                          <span className="text-slate-500 block">Congestion</span>
                          <span
                            className={`font-bold ${
                              (route.trafficDelayMinutes ?? 0) <= 2 ? 'text-emerald-400' : 'text-amber-400'
                            }`}
                          >
                            {route.clearTrafficPercent ?? 92}% Clear
                          </span>
                        </div>
                        <div className="bg-slate-900 p-1.5 rounded-lg">
                          <span className="text-slate-500 block">Wide Roads</span>
                          <span className="font-bold text-sky-300">
                            {route.roadQualityScore ?? 96}/100
                          </span>
                        </div>
                        <div className="bg-slate-900 p-1.5 rounded-lg">
                          <span className="text-slate-500 block">Lighting</span>
                          <span className="font-bold text-amber-300">
                            {route.lightingScore ?? 97}/100 Lit
                          </span>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Tourist Mode Spot Selector (Strictly Only Selected Spots Are Marked on Map & Covered by Easiest Route) */}
            {selectedMode === 'tourist' && (discoveredAttractions.length > 0 || (currentRoute?.touristAttractions?.length || 0) > 0) && (() => {
              const routeSelectedList = currentRoute?.touristAttractions || [];
              const selectedMap = new Map<string, TouristAttraction>(routeSelectedList.map((p) => [p.id, p]));
              const activeIdSet = new Set(
                selectedAttractionIds !== null ? selectedAttractionIds : routeSelectedList.map((p) => p.id)
              );

              // Merge order: Selected spots first in route stop order (#1, #2...), followed by unselected spots
              const unselectedList = discoveredAttractions.filter((p) => !activeIdSet.has(p.id));
              const orderedCatalog: TouristAttraction[] = [
                ...routeSelectedList,
                ...discoveredAttractions.filter((p) => activeIdSet.has(p.id) && !selectedMap.has(p.id)),
                ...unselectedList,
              ];

              const selectedCount = activeIdSet.size;

              return (
                <div className="bg-slate-950/80 rounded-2xl p-4 border border-slate-800 space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h4 className="text-xs font-bold uppercase tracking-wider text-amber-400 flex items-center gap-1.5">
                        <Camera className="w-4 h-4" />
                        Select Tourist Spots ({selectedCount} Marked on Map)
                      </h4>
                      <span className="text-[10px] text-slate-400">
                        Only checked spots appear on the map & easiest route • {orderedCatalog.length} discovered
                      </span>
                    </div>
                  </div>

                  {/* Quick Selection Toolbar */}
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      disabled={isResolvingRoute}
                      onClick={handleSelectTopEasyAttractions}
                      className="px-2 py-1 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border border-amber-500/30 text-[10px] font-semibold cursor-pointer disabled:opacity-50"
                    >
                      ★ Top 5 Easy Picks
                    </button>
                    <button
                      type="button"
                      disabled={isResolvingRoute}
                      onClick={handleSelectAllAttractions}
                      className="px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-[10px] font-semibold cursor-pointer disabled:opacity-50"
                    >
                      Select All ({Math.min(10, orderedCatalog.length)})
                    </button>
                    {selectedCount > 0 && (
                      <button
                        type="button"
                        disabled={isResolvingRoute}
                        onClick={handleClearAttractions}
                        className="px-2 py-1 rounded-lg bg-slate-900 hover:bg-rose-950/60 text-slate-400 hover:text-rose-300 border border-slate-800 text-[10px] font-semibold cursor-pointer disabled:opacity-50 flex items-center gap-1"
                      >
                        <RotateCcw className="w-3 h-3" />
                        <span>Clear All</span>
                      </button>
                    )}
                  </div>

                  {/* Category Filter Pills */}
                  <div className="flex items-center gap-1.5 overflow-x-auto pb-1 scrollbar-none">
                    {touristCategories.map((cat) => {
                      const isCatActive = selectedAttractionCategory === cat.id;
                      const count = orderedCatalog.filter((p) => {
                        if (cat.id === 'all') return true;
                        if (cat.id === 'landmark') return p.category === 'landmark' || p.category === 'historic' || p.category === 'viewpoint';
                        return p.category === cat.id;
                      }).length;

                      return (
                        <button
                          key={cat.id}
                          type="button"
                          onClick={() => setSelectedAttractionCategory(cat.id)}
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold whitespace-nowrap transition-colors shrink-0 cursor-pointer ${
                            isCatActive
                              ? 'bg-amber-500 text-slate-950 shadow-md font-bold'
                              : 'bg-slate-900 text-slate-300 hover:bg-slate-800 border border-slate-800'
                          }`}
                        >
                          {cat.label} ({count})
                        </button>
                      );
                    })}
                  </div>

                  {/* Selectable Attractions List */}
                  <div className="space-y-2.5 max-h-[400px] overflow-y-auto pr-1">
                    {(() => {
                      const filteredPois = orderedCatalog.filter((poi) => {
                        if (selectedAttractionCategory === 'all') return true;
                        if (selectedAttractionCategory === 'landmark')
                          return (
                            poi.category === 'landmark' ||
                            poi.category === 'historic' ||
                            poi.category === 'viewpoint'
                          );
                        return poi.category === selectedAttractionCategory;
                      });

                      if (filteredPois.length === 0) {
                        return (
                          <div className="p-4 rounded-xl bg-slate-900/70 border border-slate-800 text-center text-xs text-slate-400">
                            No verified {selectedAttractionCategory === 'all' ? 'tourist spots' : `${selectedAttractionCategory}s`} found along this corridor.
                          </div>
                        );
                      }

                      return filteredPois.map((poi) => {
                        const pill = getTouristCategoryPill(poi.category);
                        const isSpotSelected = activeIdSet.has(poi.id);
                        const isRoutedSolo = activeCustomTouristAttraction?.id === poi.id;
                        const activePoi = selectedMap.get(poi.id) || poi;
                        const stopNum = activePoi.stopOrder ?? poi.stopOrder;
                        const distFromStartKm = getAttractionDistanceFromStartKm(activePoi, originCoords);

                        return (
                          <div
                            key={poi.id}
                            onClick={() => {
                              if (isSpotSelected) {
                                setSelectedAttraction(activePoi);
                              } else {
                                handleToggleSelectAttraction(poi);
                              }
                            }}
                            className={`p-3 rounded-xl border transition-all cursor-pointer ${
                              isSpotSelected
                                ? isRoutedSolo
                                  ? 'bg-amber-500/15 border-amber-400 ring-1 ring-amber-400/40 shadow-lg'
                                  : 'bg-slate-900 border-amber-500/60 hover:border-amber-400 shadow-md'
                                : 'bg-slate-950/60 border-slate-800/70 opacity-75 hover:opacity-100 hover:border-slate-700'
                            }`}
                          >
                            <div className="flex items-start gap-3">
                              {/* Selection Checkbox Column */}
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleToggleSelectAttraction(poi);
                                }}
                                aria-label={isSpotSelected ? `Deselect ${poi.name}` : `Select ${poi.name}`}
                                className={`mt-1 w-5 h-5 rounded-md border flex items-center justify-center shrink-0 transition-colors cursor-pointer ${
                                  isSpotSelected
                                    ? 'bg-amber-500 border-amber-400 text-slate-950 font-black shadow'
                                    : 'bg-slate-900 border-slate-600 text-transparent hover:border-amber-400'
                                }`}
                                title={isSpotSelected ? 'Uncheck to hide from map & route' : 'Check to mark on map & include in route'}
                              >
                                <Check className="w-3.5 h-3.5 stroke-[3]" />
                              </button>

                              <img
                                src={poi.photoUrl}
                                alt={poi.name}
                                className={`w-14 h-14 rounded-xl object-cover shrink-0 border border-slate-700/60 shadow ${
                                  isSpotSelected ? '' : 'grayscale-[40%]'
                                }`}
                              />

                              <div className="flex-1 min-w-0">
                                <div className="flex items-center justify-between gap-1 mb-1">
                                  <span
                                    className={`text-[9px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded border ${pill.style}`}
                                  >
                                    {pill.label}
                                  </span>
                                  {poi.rating !== undefined && (
                                    <span className="text-[10px] text-amber-400 font-bold shrink-0">
                                      {poi.rating.toFixed(1)} ★
                                      {poi.reviewsCount !== undefined ? (
                                        <span className="text-slate-400 font-normal ml-1">
                                          ({poi.reviewsCount.toLocaleString()})
                                        </span>
                                      ) : null}
                                    </span>
                                  )}
                                </div>

                                <h5 className="text-xs font-bold text-white leading-tight mb-1 truncate">
                                  {isSpotSelected && stopNum ? `Stop ${stopNum}: ` : ''}{poi.name}
                                </h5>

                                <div className="flex flex-wrap items-center gap-1.5 mb-2">
                                  {distFromStartKm !== null && (
                                    <span className="text-xs font-extrabold px-2.5 py-0.5 rounded-md bg-sky-500/20 text-sky-200 border border-sky-400/50 shadow-sm">
                                      📍 {distFromStartKm.toFixed(1)} km from start
                                    </span>
                                  )}
                                  {isSpotSelected ? (
                                    <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                                      ✓ Marked on Map
                                    </span>
                                  ) : (
                                    <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-slate-800 text-slate-400 border border-slate-700">
                                      Not Marked on Map
                                    </span>
                                  )}
                                  {activePoi.detourMeters !== undefined && (
                                    <span className="text-[10px] text-slate-400">
                                      {activePoi.detourMeters <= 120 ? 'Right on route' : `+${(activePoi.detourMeters / 1000).toFixed(1)} km detour`}
                                    </span>
                                  )}
                                </div>

                                <p className="text-[11px] text-slate-300 line-clamp-2 leading-relaxed mb-1.5">
                                  {poi.description}
                                </p>

                                <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-slate-800/80">
                                  <span className="text-[10px] text-slate-400 font-medium">
                                    Stay: ~{poi.suggestedStayMinutes} mins
                                  </span>

                                  <div className="flex items-center gap-1.5">
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        handleToggleSelectAttraction(poi);
                                      }}
                                      className={`px-2 py-1 rounded-md font-bold text-[10px] transition-colors cursor-pointer ${
                                        isSpotSelected
                                          ? 'bg-rose-500/15 hover:bg-rose-600 text-rose-300 hover:text-white border border-rose-500/30'
                                          : 'bg-emerald-500/15 hover:bg-emerald-500 text-emerald-300 hover:text-slate-950 border border-emerald-500/40'
                                      }`}
                                    >
                                      {isSpotSelected ? 'Deselect' : '+ Select Spot'}
                                    </button>

                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        handleRouteViaAttraction(poi);
                                      }}
                                      className="px-2 py-1 rounded-md bg-amber-500/15 hover:bg-amber-500 text-amber-300 hover:text-slate-950 border border-amber-500/40 font-bold text-[10px] transition-colors cursor-pointer"
                                      title="Select only this spot & calculate easiest route"
                                    >
                                      ★ Only This
                                    </button>
                                  </div>
                                </div>
                              </div>
                            </div>
                          </div>
                        );
                      });
                    })()}
                  </div>
                </div>
              );
            })()}

            {/* Turn-by-Turn Guidance Expandable List */}
            {currentRoute && (
              <div className="bg-slate-950/80 rounded-2xl p-4 border border-slate-800 space-y-3">
                <div className="flex items-center justify-between">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-slate-300 flex items-center gap-1.5">
                    <Navigation className="w-3.5 h-3.5 text-sky-400" />
                    Turn-By-Turn Navigation Steps ({currentRoute.steps.length})
                  </h4>
                  <button
                    onClick={() => {
                      setNavSource('gps');
                      setIsGpsTracking(true);
                      setFollowGps(true);
                      setIsNavigating(true);
                    }}
                    className="px-3 py-1 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs flex items-center gap-1.5 shadow cursor-pointer"
                  >
                    <Navigation className="w-3.5 h-3.5 fill-current" />
                    <span>Start Live GPS Nav</span>
                  </button>
                </div>

                <div className="space-y-2">
                  {currentRoute.steps.map((st, idx) => (
                    <div
                      key={idx}
                      onClick={() => setActiveStepIdx(idx === activeStepIdx ? null : idx)}
                      className={`p-2.5 rounded-xl border flex items-start gap-3 cursor-pointer transition-all ${
                        activeStepIdx === idx
                          ? 'bg-slate-800/90 border-sky-400 ring-2 ring-sky-400/20 shadow-md'
                          : 'bg-slate-900 hover:bg-slate-850 border-slate-800/80'
                      }`}
                    >
                      <div
                        className={`w-6 h-6 rounded-full flex items-center justify-center font-bold text-[10px] shrink-0 mt-0.5 ${
                          activeStepIdx === idx
                            ? 'bg-sky-500 text-slate-950 font-black'
                            : 'bg-slate-800 text-sky-400'
                        }`}
                      >
                        {idx + 1}
                      </div>
                      <div className="flex-1">
                        <p className={`text-xs font-medium ${activeStepIdx === idx ? 'text-white font-semibold' : 'text-slate-200'}`}>
                          {st.instruction}
                        </p>
                        <div className="flex items-center gap-3 text-[10px] text-slate-500 mt-1">
                          <span>{st.distance}</span>
                          <span>•</span>
                          <span>~{st.duration}</span>
                        </div>
                        {st.warning && (
                          <div className="mt-1 text-[10px] text-amber-300 bg-amber-500/10 px-2 py-0.5 rounded border border-amber-500/20">
                            {st.warning}
                          </div>
                        )}
                      </div>
                    </div>
                  ))}
                </div>

                {/* Attached Route & Maneuvers Map RIGHT BELOW Turn-by-Turn Navigation Steps */}
                <StepRouteMap
                  route={currentRoute}
                  mode={selectedMode}
                  activeStepIdx={activeStepIdx}
                  onSelectStep={(idx) => setActiveStepIdx(idx)}
                  carPosition={(isNavigating ? simulatedCarPosition : null) || gpsTelemetry?.coords || null}
                  gpsHeading={isGpsTracking ? gpsTelemetry?.heading ?? null : null}
                  isGpsLive={isGpsTracking && Boolean(gpsTelemetry)}
                />
              </div>
            )}
          </div>
        </div>

        {/* Right Side: Interactive Google Maps Component */}
        <div className="flex-1 min-h-[500px] lg:min-h-0 relative flex flex-col">
          <MapComponent
            center={originCoords}
            zoom={13}
            origin={originCoords}
            destination={destCoords}
            selectedRoute={currentRoute}
            incidents={activeIncidents}
            mode={selectedMode}
            onSelectIncident={(inc) => {
              setSelectedIncident(inc);
              setShowIncidentsDrawer(true);
            }}
            selectedIncident={selectedIncident}
            selectedAttraction={selectedAttraction}
            onSelectAttraction={(poi) => setSelectedAttraction(poi)}
            onRouteViaAttraction={(poi) => handleRouteViaAttraction(poi)}
            onRemoveAttraction={(poi) => handleRemoveAttraction(poi)}
            carPosition={isNavigating ? simulatedCarPosition : null}
            gpsPosition={gpsTelemetry?.coords || null}
            gpsHeading={isGpsTracking ? gpsTelemetry?.heading ?? null : null}
            gpsAccuracyMeters={gpsTelemetry?.accuracyMeters ?? null}
            gpsModeLabel={gpsModeLabel}
            gpsError={gpsError}
            isGpsTracking={isGpsTracking}
            followGps={followGps}
            isNavigating={isNavigating}
            isPinningLocation={isPinningLocation}
            onTogglePinLocation={() => setIsPinningLocation((p) => !p)}
            onMapClickPin={handleMapClickPin}
            onRetryGps={handleRetryGps}
            onUseNetworkApproxLocation={handleUseNetworkApproxLocation}
            onStartNavigation={() => {
              setNavSource('gps');
              setIsGpsTracking(true);
              setFollowGps(true);
              setIsNavigating(true);
            }}
            onToggleGpsTracking={handleToggleGpsTracking}
            onToggleFollowGps={() => setFollowGps((prev) => !prev)}
            onDisableFollowGps={() => setFollowGps(false)}
          />

          {/* Floating Emergency Auto-Detour Toast on Map when sidebar alert triggers before active turn nav */}
          {!isNavigating && selectedMode === 'emergency' && emergencyDetourAlert && (
            <div className="absolute top-16 left-1/2 -translate-x-1/2 z-30 max-w-md w-[92%] p-3 rounded-2xl bg-slate-900/95 backdrop-blur-xl border border-rose-400/60 shadow-2xl flex items-start justify-between gap-2">
              <div className="flex items-start gap-2.5">
                <ShieldAlert className="w-4 h-4 text-rose-400 shrink-0 mt-0.5 animate-pulse" />
                <div>
                  <p className="text-xs font-bold text-white">
                    Auto-Detoured to Faster Route
                    {emergencyDetourAlert.minutesSaved > 0
                      ? ` (-${emergencyDetourAlert.minutesSaved} min)`
                      : ''}
                  </p>
                  <p className="text-[11px] text-rose-200 mt-0.5">
                    {emergencyDetourAlert.reason} • {emergencyDetourAlert.newRouteName}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setEmergencyDetourAlert(null)}
                className="text-slate-400 hover:text-white p-0.5 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* Floating Real-Time GPS & Preview Navigation Overlay */}
          {isNavigating && currentRoute && (
            <TurnByTurnNavigator
              route={currentRoute}
              mode={selectedMode}
              navSource={navSource}
              onChangeNavSource={(src) => {
                setNavSource(src);
                if (src === 'gps') {
                  handleRetryGps();
                }
              }}
              gpsTelemetry={gpsTelemetry}
              gpsError={gpsError}
              isGpsActive={isGpsTracking}
              followGps={followGps}
              onToggleFollowGps={() => setFollowGps((prev) => !prev)}
              onRequestEnableGps={handleRetryGps}
              onUseGpsAsOriginAndReroute={(coords) => handleRerouteFromGps(coords, false, 'Routing from GPS')}
              onRerouteFromGps={(coords) => handleRerouteFromGps(coords, hasUserEditedTouristSpotsRef.current, 'Manual reroute')}
              isRerouting={isRerouting}
              rerouteReason={rerouteReason}
              emergencyDetourAlert={emergencyDetourAlert}
              onDismissDetourAlert={() => setEmergencyDetourAlert(null)}
              onClose={() => {
                setIsNavigating(false);
                setFollowGps(false);
                setSimulatedCarPosition(null);
              }}
              onUpdateCarPosition={(pos) => setSimulatedCarPosition(pos)}
              onActiveStepChange={(idx) => setActiveStepIdx(idx)}
            />
          )}
        </div>
      </div>
    </div>
  );
};
