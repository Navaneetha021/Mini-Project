import React, { useState, useEffect, useRef } from 'react';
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
import { searchLocationsWorldwide, geocodeSingleLocation, GLOBAL_PRESET_LOCATIONS } from '../services/geocodingService.ts';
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
  GraduationCap,
  Siren,
  Briefcase,
  AlertTriangle,
  Play,
  Camera,
  Globe2,
  Loader2,
  Check,
  Building,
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
  const [destCoords, setDestCoords] = useState<Coordinates>({ lat: 40.7661, lng: -73.9772 });

  // Autocomplete state
  const [originSuggestions, setOriginSuggestions] = useState<LocationItem[]>([]);
  const [destSuggestions, setDestSuggestions] = useState<LocationItem[]>([]);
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
  const [simulatedCarPosition, setSimulatedCarPosition] = useState<Coordinates | null>(null);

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

  // Live search for Origin with debouncing
  useEffect(() => {
    if (!originText || originText.trim().length < 2) {
      setOriginSuggestions(GLOBAL_PRESET_LOCATIONS.slice(0, 6));
      return;
    }

    const timer = setTimeout(async () => {
      setIsSearchingOrigin(true);
      const results = await searchLocationsWorldwide(originText);
      setOriginSuggestions(results);
      setIsSearchingOrigin(false);
    }, 280);

    return () => clearTimeout(timer);
  }, [originText]);

  // Live search for Destination with debouncing
  useEffect(() => {
    if (!destinationText || destinationText.trim().length < 2) {
      setDestSuggestions(GLOBAL_PRESET_LOCATIONS.slice(0, 6));
      return;
    }

    const timer = setTimeout(async () => {
      setIsSearchingDest(true);
      const results = await searchLocationsWorldwide(destinationText);
      setDestSuggestions(results);
      setIsSearchingDest(false);
    }, 280);

    return () => clearTimeout(timer);
  }, [destinationText]);

  const [selectedAttractionCategory, setSelectedAttractionCategory] = useState<string>('all');
  const [activeCustomTouristAttraction, setActiveCustomTouristAttraction] = useState<TouristAttraction | null>(null);

  // Re-compute routes when mode or coordinates change
  useEffect(() => {
    setActiveCustomTouristAttraction(null);
    handleComputeRoutes(originCoords, destCoords, null);
  }, [selectedMode, originCoords, destCoords, avoidClosures]);

  // When Google Maps SDK finishes loading in window, immediately re-compute routes with Google Maps DirectionsService
  useEffect(() => {
    if (typeof window !== 'undefined' && !(window as any).google?.maps?.DirectionsService) {
      const interval = setInterval(() => {
        if ((window as any).google?.maps?.DirectionsService) {
          clearInterval(interval);
          handleComputeRoutes(originCoords, destCoords, activeCustomTouristAttraction);
        }
      }, 350);
      const timeout = setTimeout(() => clearInterval(interval), 6000);
      return () => {
        clearInterval(interval);
        clearTimeout(timeout);
      };
    }
  }, [originCoords, destCoords, selectedMode, avoidClosures]);

  const handleComputeRoutes = async (
    orig: Coordinates,
    dest: Coordinates,
    customAttraction?: TouristAttraction | null
  ) => {
    setIsResolvingRoute(true);
    try {
      const targetAttraction = customAttraction !== undefined ? customAttraction : activeCustomTouristAttraction;
      const { routes: realRoutes, incidents: realIncidents } = await fetchRealRoadRoute(
        orig,
        dest,
        selectedMode,
        avoidClosures,
        targetAttraction ? targetAttraction.coords : null,
        targetAttraction
      );
      setActiveIncidents(realIncidents);
      setRoutes(realRoutes);
      if (realRoutes.length > 0) {
        setSelectedRouteId(realRoutes[0].id);
      }
    } catch (err) {
      console.error('Failed to compute real road route:', err);
    } finally {
      setIsResolvingRoute(false);
    }
  };

  // Find Routes with on-the-fly geocoding for ANY custom typed text
  const handleFindRoutes = async () => {
    setIsResolvingRoute(true);
    setLocationStatus('Locating coordinates for specified locations...');

    let resolvedOrigin = originCoords;
    let resolvedDest = destCoords;

    try {
      // 1. Geocode origin text if needed
      const origResult = await geocodeSingleLocation(originText);
      if (origResult) {
        resolvedOrigin = origResult.coords;
        setOriginCoords(resolvedOrigin);
      }

      // 2. Geocode destination text if needed
      const destResult = await geocodeSingleLocation(destinationText);
      if (destResult) {
        resolvedDest = destResult.coords;
        setDestCoords(resolvedDest);
      }

      handleComputeRoutes(resolvedOrigin, resolvedDest);
      setLocationStatus(`Route mapped: ${originText.split(',')[0]} → ${destinationText.split(',')[0]}`);
      setTimeout(() => setLocationStatus(null), 3500);
    } catch (err) {
      console.error('Error finding routes:', err);
      setLocationStatus('Could not resolve location. Using nearest landmark.');
      setTimeout(() => setLocationStatus(null), 4000);
    } finally {
      setIsResolvingRoute(false);
      setShowOriginDropdown(false);
      setShowDestDropdown(false);
    }
  };

  // Geolocation handler for "Use Current Location"
  const handleUseCurrentLocation = () => {
    if (!navigator.geolocation) {
      setLocationStatus('Geolocation is not supported by your browser.');
      return;
    }

    setIsLocating(true);
    setLocationStatus('Acquiring your precise GPS coordinates...');

    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setIsLocating(false);
        const userCoords: Coordinates = {
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
        };
        setOriginCoords(userCoords);
        setOriginText(`My Current Location (${userCoords.lat.toFixed(4)}, ${userCoords.lng.toFixed(4)})`);
        setLocationStatus('GPS position locked.');
        setTimeout(() => setLocationStatus(null), 3000);
      },
      (err) => {
        setIsLocating(false);
        console.warn('Geolocation error:', err);
        const fallback = GLOBAL_PRESET_LOCATIONS[0];
        setOriginCoords(fallback.coords);
        setOriginText(fallback.address);
        setLocationStatus('Location permission denied; using metro hub.');
        setTimeout(() => setLocationStatus(null), 3500);
      },
      { timeout: 8000, enableHighAccuracy: true }
    );
  };

  // Swap locations
  const handleSwapLocations = () => {
    const tempText = originText;
    const tempCoords = originCoords;
    setOriginText(destinationText);
    setOriginCoords(destCoords);
    setDestinationText(tempText);
    setDestCoords(tempCoords);
  };

  // One-click city presets
  const handleSelectCityPreset = (originName: string, destName: string) => {
    const orig = GLOBAL_PRESET_LOCATIONS.find((l) => l.name.includes(originName)) || GLOBAL_PRESET_LOCATIONS[0];
    const dest = GLOBAL_PRESET_LOCATIONS.find((l) => l.name.includes(destName)) || GLOBAL_PRESET_LOCATIONS[1];

    setOriginText(orig.address);
    setOriginCoords(orig.coords);
    setDestinationText(dest.address);
    setDestCoords(dest.coords);
    handleComputeRoutes(orig.coords, dest.coords);
  };

  const handleRouteViaAttraction = async (poi: TouristAttraction) => {
    setActiveCustomTouristAttraction(poi);
    setSelectedAttraction(poi);
    setLocationStatus(`Re-routing tour to visit ${poi.name}...`);
    await handleComputeRoutes(originCoords, destCoords, poi);
    setLocationStatus(`✓ Tour path updated! Route now visits ${poi.name}.`);
    setTimeout(() => setLocationStatus(null), 3500);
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

  const renderModeIcon = (id: TravelModeId, className = 'w-4 h-4') => {
    switch (id) {
      case 'tourist':
        return <Compass className={className} />;
      case 'student':
        return <GraduationCap className={className} />;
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
                <span className="font-bold text-base text-white">Journey Planner</span>
                <span
                  className={`text-[11px] font-semibold px-2 py-0.5 rounded-full border ${modeConfig.theme.badgeBg}`}
                >
                  {modeConfig.title}
                </span>
              </div>
              <p className="text-[11px] text-slate-400 hidden sm:block">{modeConfig.subtitle}</p>
            </div>
          </div>

          {/* Quick Mode Switcher Tabs */}
          <div className="flex items-center gap-1 bg-slate-950 p-1 rounded-xl border border-slate-800">
            {(['tourist', 'student', 'emergency', 'commuter'] as TravelModeId[]).map((mId) => {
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
                  <input
                    type="text"
                    value={originText}
                    onChange={(e) => {
                      setOriginText(e.target.value);
                      setShowOriginDropdown(true);
                    }}
                    onFocus={() => setShowOriginDropdown(true)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') handleFindRoutes();
                    }}
                    placeholder="Type ANY city, street address, or landmark worldwide..."
                    className="w-full pl-3 pr-8 py-2.5 rounded-xl bg-slate-900 border border-slate-700/80 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-sky-500 focus:ring-1 focus:ring-sky-500"
                  />
                  {isSearchingOrigin ? (
                    <Loader2 className="w-4 h-4 text-sky-400 absolute right-3 top-3 animate-spin" />
                  ) : (
                    <MapPin className="w-4 h-4 text-emerald-500 absolute right-3 top-3 pointer-events-none" />
                  )}
                </div>

                {/* Origin Worldwide Autocomplete Dropdown */}
                {showOriginDropdown && (
                  <div className="absolute top-full left-0 right-0 mt-1 bg-slate-900 border border-slate-700 rounded-xl shadow-2xl z-30 max-h-56 overflow-y-auto">
                    <div className="p-2 text-[10px] uppercase font-bold text-slate-400 bg-slate-800/80 px-3 flex items-center justify-between">
                      <span>Matching Locations Worldwide</span>
                      {isSearchingOrigin && <span className="text-sky-400">Searching...</span>}
                    </div>
                    {originSuggestions.map((loc) => (
                      <button
                        key={loc.id}
                        type="button"
                        onClick={() => {
                          setOriginText(loc.address || loc.name);
                          setOriginCoords(loc.coords);
                          setShowOriginDropdown(false);
                          handleComputeRoutes(loc.coords, destCoords);
                        }}
                        className="w-full text-left px-3 py-2.5 text-xs hover:bg-slate-800 text-slate-200 hover:text-white flex flex-col border-b border-slate-800/60 last:border-0 transition-colors"
                      >
                        <div className="flex items-center gap-1.5 font-semibold text-white">
                          <MapPin className="w-3 h-3 text-emerald-400 shrink-0" />
                          <span className="truncate">{loc.name}</span>
                        </div>
                        <span className="text-[11px] text-slate-400 truncate mt-0.5 pl-4.5">{loc.address}</span>
                      </button>
                    ))}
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
                  <input
                    type="text"
                    value={destinationText}
                    onChange={(e) => {
                      setDestinationText(e.target.value);
                      setShowDestDropdown(true);
                    }}
                    onFocus={() => setShowDestDropdown(true)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') handleFindRoutes();
                    }}
                    placeholder="Type ANY destination address, airport, or attraction worldwide..."
                    className="w-full pl-3 pr-8 py-2.5 rounded-xl bg-slate-900 border border-slate-700/80 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-rose-500 focus:ring-1 focus:ring-rose-500"
                  />
                  {isSearchingDest ? (
                    <Loader2 className="w-4 h-4 text-sky-400 absolute right-3 top-3 animate-spin" />
                  ) : (
                    <MapPin className="w-4 h-4 text-rose-500 absolute right-3 top-3 pointer-events-none" />
                  )}
                </div>

                {/* Destination Worldwide Autocomplete Dropdown */}
                {showDestDropdown && (
                  <div className="absolute top-full left-0 right-0 mt-1 bg-slate-900 border border-slate-700 rounded-xl shadow-2xl z-30 max-h-56 overflow-y-auto">
                    <div className="p-2 text-[10px] uppercase font-bold text-slate-400 bg-slate-800/80 px-3 flex items-center justify-between">
                      <span>Matching Locations Worldwide</span>
                      {isSearchingDest && <span className="text-sky-400">Searching...</span>}
                    </div>
                    {destSuggestions.map((loc) => (
                      <button
                        key={loc.id}
                        type="button"
                        onClick={() => {
                          setDestinationText(loc.address || loc.name);
                          setDestCoords(loc.coords);
                          setShowDestDropdown(false);
                          handleComputeRoutes(originCoords, loc.coords);
                        }}
                        className="w-full text-left px-3 py-2.5 text-xs hover:bg-slate-800 text-slate-200 hover:text-white flex flex-col border-b border-slate-800/60 last:border-0 transition-colors"
                      >
                        <div className="flex items-center gap-1.5 font-semibold text-white">
                          <MapPin className="w-3 h-3 text-rose-400 shrink-0" />
                          <span className="truncate">{loc.name}</span>
                        </div>
                        <span className="text-[11px] text-slate-400 truncate mt-0.5 pl-4.5">{loc.address}</span>
                      </button>
                    ))}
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

            {/* Road Closures & Incidents Warning Strip */}
            <div className="p-3.5 rounded-xl bg-slate-950/80 border border-slate-800 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-red-500/15 border border-red-500/30 flex items-center justify-center text-red-400">
                  <AlertTriangle className="w-4 h-4" />
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-semibold text-white">Road Closures & Accidents</span>
                    <span className="text-[10px] px-1.5 py-0.2 rounded bg-red-500/20 text-red-300 font-mono">
                      {activeIncidents.length} active
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-400">
                    {avoidClosures ? 'Smart detour enabled around blocked segments' : 'Showing direct route without detour'}
                  </p>
                </div>
              </div>

              <button
                onClick={() => setShowIncidentsDrawer(!showIncidentsDrawer)}
                className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-medium border border-slate-700 shrink-0"
              >
                {showIncidentsDrawer ? 'Hide Details' : 'Manage'}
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
                        ★ Landmark & Scenic Viewpoints Priority
                      </span>
                    )}
                    {selectedMode === 'student' && (
                      <span className="px-2 py-0.5 rounded bg-indigo-500/20 text-indigo-200 border border-indigo-500/30 font-medium">
                        🛡️ 99/100 Safe Index & Well-Lit Corridors
                      </span>
                    )}
                    {selectedMode === 'emergency' && (
                      <span className="px-2 py-0.5 rounded bg-red-500/20 text-red-200 border border-red-500/30 font-medium">
                        ⚡ Fastest Clearance ETA & Hospital Beacons
                      </span>
                    )}
                    {selectedMode === 'commuter' && (
                      <span className="px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-200 border border-emerald-500/30 font-medium">
                        💵 $0.00 Tolls & Low Emissions
                      </span>
                    )}
                  </div>
                </div>
              </div>
            </div>

            {/* Route Options Comparison List */}
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <h4 className="text-xs font-bold uppercase tracking-wider text-slate-400">
                  Calculated Routes ({routes.length})
                </h4>
                <span className="text-[11px] text-slate-400">Click to compare path on map</span>
              </div>

              {routes.map((route) => {
                const isSelected = selectedRouteId === route.id;
                return (
                  <div
                    key={route.id}
                    onClick={() => setSelectedRouteId(route.id)}
                    className={`p-4 rounded-2xl border text-left cursor-pointer transition-all ${
                      isSelected
                        ? 'bg-slate-800/90 border-sky-400 ring-2 ring-sky-400/20 shadow-xl'
                        : 'bg-slate-950/60 hover:bg-slate-800/50 border-slate-800'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 mb-2">
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-sm text-white">{route.name}</span>
                        {route.isRecommended && (
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-sky-500/20 text-sky-300 border border-sky-500/40">
                            Recommended
                          </span>
                        )}
                      </div>
                      <span className="text-base font-extrabold text-emerald-400">
                        {formatDurationDisplay(route.durationMinutes)}
                      </span>
                    </div>

                    <p className="text-xs text-slate-400 mb-3">{route.summary}</p>

                    {/* Metric Pills */}
                    <div className="grid grid-cols-4 gap-2 text-center text-[10px] pt-2 border-t border-slate-800">
                      <div className="bg-slate-900 p-1.5 rounded-lg">
                        <span className="text-slate-500 block">Distance</span>
                        <span className="font-bold text-slate-200">{route.distanceKm} km</span>
                      </div>
                      <div className="bg-slate-900 p-1.5 rounded-lg">
                        <span className="text-slate-500 block">Tolls</span>
                        <span className={`font-bold ${route.tollCostUSD === 0 ? 'text-emerald-400' : 'text-amber-400'}`}>
                          ${route.tollCostUSD.toFixed(2)}
                        </span>
                      </div>
                      <div className="bg-slate-900 p-1.5 rounded-lg">
                        <span className="text-slate-500 block">Safety</span>
                        <span className="font-bold text-indigo-300">{route.safetyScore}/100</span>
                      </div>
                      <div className="bg-slate-900 p-1.5 rounded-lg">
                        <span className="text-slate-500 block">Fuel/CO2</span>
                        <span className="font-bold text-slate-300">{route.carbonKg} kg</span>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Tourist Mode Attraction Cards */}
            {selectedMode === 'tourist' && currentRoute?.touristAttractions && (
              <div className="bg-slate-950/80 rounded-2xl p-4 border border-slate-800 space-y-3">
                <div className="flex items-center justify-between">
                  <div>
                    <h4 className="text-xs font-bold uppercase tracking-wider text-amber-400 flex items-center gap-1.5">
                      <Camera className="w-4 h-4" />
                      Famous Tourist Spots ({currentRoute.touristAttractions.length})
                    </h4>
                    <span className="text-[10px] text-slate-400">
                      Planetariums, museums, temples, parks & historic monuments
                    </span>
                  </div>
                  {activeCustomTouristAttraction && (
                    <button
                      onClick={() => {
                        setActiveCustomTouristAttraction(null);
                        handleComputeRoutes(originCoords, destCoords, null);
                      }}
                      className="text-[10px] text-amber-300 hover:text-white underline cursor-pointer"
                    >
                      Reset default tour
                    </button>
                  )}
                </div>

                {/* Category Filter Pills */}
                <div className="flex items-center gap-1.5 overflow-x-auto pb-1 scrollbar-none">
                  {touristCategories.map((cat) => {
                    const isSelected = selectedAttractionCategory === cat.id;
                    const count = (currentRoute.touristAttractions || []).filter((p) => {
                      if (cat.id === 'all') return true;
                      if (cat.id === 'landmark') return p.category === 'landmark' || p.category === 'historic' || p.category === 'viewpoint';
                      return p.category === cat.id;
                    }).length;

                    return (
                      <button
                        key={cat.id}
                        onClick={() => setSelectedAttractionCategory(cat.id)}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold whitespace-nowrap transition-colors shrink-0 cursor-pointer ${
                          isSelected
                            ? 'bg-amber-500 text-slate-950 shadow-md font-bold'
                            : 'bg-slate-900 text-slate-300 hover:bg-slate-800 border border-slate-800'
                        }`}
                      >
                        {cat.label} ({count})
                      </button>
                    );
                  })}
                </div>

                {/* Filtered Attractions List */}
                <div className="space-y-2.5 max-h-[380px] overflow-y-auto pr-1">
                  {(currentRoute.touristAttractions || [])
                    .filter((poi) => {
                      if (selectedAttractionCategory === 'all') return true;
                      if (selectedAttractionCategory === 'landmark')
                        return (
                          poi.category === 'landmark' ||
                          poi.category === 'historic' ||
                          poi.category === 'viewpoint'
                        );
                      return poi.category === selectedAttractionCategory;
                    })
                    .map((poi) => {
                      const pill = getTouristCategoryPill(poi.category);
                      const isRoutedWaypoint = activeCustomTouristAttraction?.id === poi.id;

                      return (
                        <div
                          key={poi.id}
                          onClick={() => setSelectedAttraction(poi)}
                          className={`p-3 rounded-xl border transition-all cursor-pointer ${
                            isRoutedWaypoint
                              ? 'bg-amber-500/10 border-amber-500/80 ring-1 ring-amber-500/50 shadow-lg'
                              : 'bg-slate-900 hover:bg-slate-850 border-slate-800/80 hover:border-slate-700'
                          }`}
                        >
                          <div className="flex items-start gap-3">
                            <img
                              src={poi.photoUrl}
                              alt={poi.name}
                              className="w-16 h-16 rounded-xl object-cover shrink-0 border border-slate-700/60 shadow"
                            />
                            <div className="flex-1 min-w-0">
                              <div className="flex items-center justify-between gap-1 mb-1">
                                <span
                                  className={`text-[9px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded border ${pill.style}`}
                                >
                                  {pill.label}
                                </span>
                                <span className="text-[10px] text-amber-400 font-bold shrink-0">
                                  {poi.rating} ★
                                </span>
                              </div>

                              <h5 className="text-xs font-bold text-white leading-tight mb-1 truncate">
                                {poi.name}
                              </h5>

                              <p className="text-[11px] text-slate-300 line-clamp-2 leading-relaxed mb-1.5">
                                {poi.description}
                              </p>

                              {/* Highlights badges */}
                              {poi.highlights && poi.highlights.length > 0 && (
                                <div className="flex flex-wrap gap-1 mb-2">
                                  {poi.highlights.map((h, i) => (
                                    <span
                                      key={i}
                                      className="text-[9px] bg-slate-800 text-slate-300 px-1.5 py-0.5 rounded border border-slate-700"
                                    >
                                      {h}
                                    </span>
                                  ))}
                                </div>
                              )}

                              <div className="flex items-center justify-between pt-1 border-t border-slate-800/80">
                                <span className="text-[10px] text-slate-400 font-medium">
                                  Stay: ~{poi.suggestedStayMinutes} mins
                                </span>

                                {isRoutedWaypoint ? (
                                  <span className="text-[10px] px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300 font-bold border border-emerald-500/30 flex items-center gap-1">
                                    <Check className="w-3 h-3" /> Active Waypoint
                                  </span>
                                ) : (
                                  <button
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      handleRouteViaAttraction(poi);
                                    }}
                                    className="px-2.5 py-1 rounded-md bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-[10px] shadow transition-colors cursor-pointer flex items-center gap-1"
                                  >
                                    <span>★ Route via this spot</span>
                                  </button>
                                )}
                              </div>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                </div>
              </div>
            )}

            {/* Turn-by-Turn Guidance Expandable List */}
            {currentRoute && (
              <div className="bg-slate-950/80 rounded-2xl p-4 border border-slate-800 space-y-3">
                <div className="flex items-center justify-between">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-slate-300 flex items-center gap-1.5">
                    <Navigation className="w-3.5 h-3.5 text-sky-400" />
                    Turn-By-Turn Navigation Steps ({currentRoute.steps.length})
                  </h4>
                  <button
                    onClick={() => setIsNavigating(true)}
                    className="px-3 py-1 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 font-bold text-xs flex items-center gap-1.5 shadow"
                  >
                    <Play className="w-3.5 h-3.5 fill-current" />
                    <span>Start Navigation</span>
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
                  carPosition={simulatedCarPosition}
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
            carPosition={simulatedCarPosition}
          />

          {/* Floating Navigation Simulator Overlay */}
          {isNavigating && currentRoute && (
            <TurnByTurnNavigator
              route={currentRoute}
              onClose={() => {
                setIsNavigating(false);
                setSimulatedCarPosition(null);
              }}
              onUpdateCarPosition={(pos) => setSimulatedCarPosition(pos)}
            />
          )}
        </div>
      </div>
    </div>
  );
};
