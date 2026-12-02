import { Coordinates, LocationItem } from '../types.ts';

// Comprehensive popular world locations and metro hubs for instant typing suggestions
export const GLOBAL_PRESET_LOCATIONS: LocationItem[] = [
  // San Francisco
  {
    id: 'sf-ferry',
    name: 'Ferry Building Terminal',
    address: '1 Ferry Building, The Embarcadero, San Francisco, CA',
    coords: { lat: 37.7955, lng: -122.3937 },
  },
  {
    id: 'sf-union-square',
    name: 'Union Square Central',
    address: '333 Post St, San Francisco, CA 94108',
    coords: { lat: 37.7879, lng: -122.4075 },
  },
  {
    id: 'sf-gg-bridge',
    name: 'Golden Gate Bridge Vista Point',
    address: 'Golden Gate Bridge, San Francisco, CA 94129',
    coords: { lat: 37.8199, lng: -122.4783 },
  },
  {
    id: 'sf-sfo-airport',
    name: 'San Francisco International Airport (SFO)',
    address: 'San Francisco, CA 94128',
    coords: { lat: 37.6213, lng: -122.379 },
  },
  {
    id: 'sf-uc-berkeley',
    name: 'UC Berkeley Campus Plaza',
    address: 'Sather Gate, Telegraph Ave, Berkeley, CA 94720',
    coords: { lat: 37.8702, lng: -122.2595 },
  },
  // New York
  {
    id: 'ny-times-sq',
    name: 'Times Square & Broadway',
    address: 'Times Square, Manhattan, New York, NY 10036',
    coords: { lat: 40.758, lng: -73.9855 },
  },
  {
    id: 'ny-central-park',
    name: 'Central Park South',
    address: 'Central Park South, New York, NY 10019',
    coords: { lat: 40.7661, lng: -73.9772 },
  },
  {
    id: 'ny-brooklyn-bridge',
    name: 'Brooklyn Bridge Promenade',
    address: 'Brooklyn Bridge, New York, NY 10038',
    coords: { lat: 40.7061, lng: -73.9969 },
  },
  {
    id: 'ny-columbia-univ',
    name: 'Columbia University Campus',
    address: '116th St & Broadway, New York, NY 10027',
    coords: { lat: 40.8075, lng: -73.9626 },
  },
  {
    id: 'ny-jfk',
    name: 'JFK International Airport',
    address: 'Queens, New York, NY 11430',
    coords: { lat: 40.6413, lng: -73.7781 },
  },
  // London
  {
    id: 'uk-big-ben',
    name: 'Big Ben & Westminster Palace',
    address: 'Westminster, London SW1A 0AA, United Kingdom',
    coords: { lat: 51.5007, lng: -0.1246 },
  },
  {
    id: 'uk-tower-bridge',
    name: 'Tower Bridge & London Bridge',
    address: 'Tower Bridge Rd, London SE1 2UP, United Kingdom',
    coords: { lat: 51.5055, lng: -0.0754 },
  },
  {
    id: 'uk-king-cross',
    name: "King's Cross St. Pancras Station",
    address: 'Euston Rd, London N1 9AL, United Kingdom',
    coords: { lat: 51.5308, lng: -0.1238 },
  },
  // Paris
  {
    id: 'fr-eiffel-tower',
    name: 'Eiffel Tower Champ de Mars',
    address: 'Champ de Mars, 5 Av. Anatole France, 75007 Paris, France',
    coords: { lat: 48.8584, lng: 2.2945 },
  },
  {
    id: 'fr-louvre',
    name: 'Louvre Museum Pyramide',
    address: 'Rue de Rivoli, 75001 Paris, France',
    coords: { lat: 48.8606, lng: 2.3376 },
  },
  // Tokyo
  {
    id: 'jp-shibuya',
    name: 'Shibuya Scramble Crossing',
    address: '2 Chome-2-1 Dogenzaka, Shibuya City, Tokyo 150-0043, Japan',
    coords: { lat: 35.6595, lng: 139.7004 },
  },
  {
    id: 'jp-tokyo-tower',
    name: 'Tokyo Tower Observation Deck',
    address: '4 Chome-2-8 Shibakoen, Minato City, Tokyo 105-0011, Japan',
    coords: { lat: 35.6586, lng: 139.7454 },
  },
  // Los Angeles
  {
    id: 'la-santa-monica',
    name: 'Santa Monica Pier',
    address: '200 Santa Monica Pier, Santa Monica, CA 90401',
    coords: { lat: 34.0099, lng: -118.4965 },
  },
  {
    id: 'la-downtown',
    name: 'Downtown Los Angeles City Center',
    address: '200 N Spring St, Los Angeles, CA 90012',
    coords: { lat: 34.0537, lng: -118.2427 },
  },
  // Chicago
  {
    id: 'chi-millennium-park',
    name: 'Millennium Park & The Bean',
    address: '201 E Randolph St, Chicago, IL 60602',
    coords: { lat: 41.8826, lng: -87.6226 },
  },
  // Sydney
  {
    id: 'au-opera-house',
    name: 'Sydney Opera House',
    address: 'Bennelong Point, Sydney NSW 2000, Australia',
    coords: { lat: -33.8568, lng: 151.2153 },
  },
];

// In-memory cache for fast lookups
const geocodeCache: Record<string, LocationItem[]> = {};

export interface ResolvedLocation {
  name: string;
  address: string;
  coords: Coordinates;
}

export interface SearchLocationsOptions {
  sessionToken?: google.maps.places.AutocompleteSessionToken;
  biasCenter?: Coordinates;
}

/**
 * Creates a fresh Google Places AutocompleteSessionToken when Google Places SDK is loaded.
 */
export async function createAutocompleteSessionToken(): Promise<google.maps.places.AutocompleteSessionToken | undefined> {
  try {
    if (typeof window !== 'undefined' && typeof (window as any).google?.maps?.importLibrary === 'function') {
      const { AutocompleteSessionToken } = (await (window as any).google.maps.importLibrary('places')) as google.maps.PlacesLibrary;
      return new AutocompleteSessionToken();
    }
  } catch {
    return undefined;
  }
  return undefined;
}

/**
 * Resolves a LocationItem (either already carrying coords or a lazy Autocomplete PlacePrediction)
 * into concrete latitude/longitude coordinates and formatted address.
 */
export async function resolveLocationItem(item: LocationItem): Promise<ResolvedLocation | null> {
  if (item.coords) {
    return {
      name: item.name,
      address: item.address,
      coords: item.coords,
    };
  }
  if (item.resolvePlace) {
    try {
      return await item.resolvePlace();
    } catch (err) {
      console.warn('Failed to resolve selected autocomplete place:', err);
    }
  }
  return null;
}

function formatFullPlaceAddress(name?: string | null, formattedAddress?: string | null): string {
  const cleanName = (name || '').trim();
  const cleanAddr = (formattedAddress || '').trim();
  if (!cleanAddr) return cleanName;
  if (!cleanName) return cleanAddr;
  if (cleanAddr.toLowerCase().includes(cleanName.toLowerCase())) {
    return cleanAddr;
  }
  return `${cleanName}, ${cleanAddr}`;
}

/**
 * Searches for any location worldwide using Google Places AutocompleteSuggestion (New)
 * first when loaded, with Place.searchByText and OpenStreetMap Nominatim fallbacks.
 */
export async function searchLocationsWorldwide(
  query: string,
  options?: SearchLocationsOptions
): Promise<LocationItem[]> {
  const trimmed = query.trim();
  if (!trimmed || trimmed.length < 2) {
    return GLOBAL_PRESET_LOCATIONS.slice(0, 6);
  }

  const lowerQuery = trimmed.toLowerCase();
  const localMatches = GLOBAL_PRESET_LOCATIONS.filter(
    (loc) =>
      loc.name.toLowerCase().includes(lowerQuery) ||
      loc.address.toLowerCase().includes(lowerQuery)
  );

  // 1. Primary: Google Places API (New) AutocompleteSuggestion — gives exact neighborhood/locality disambiguation
  try {
    if (typeof window !== 'undefined' && typeof (window as any).google?.maps?.importLibrary === 'function') {
      const { AutocompleteSuggestion } = (await (window as any).google.maps.importLibrary('places')) as google.maps.PlacesLibrary;
      if (AutocompleteSuggestion && typeof AutocompleteSuggestion.fetchAutocompleteSuggestions === 'function') {
        const req: google.maps.places.AutocompleteRequest = {
          input: trimmed,
          internalUsageAttributionIds: ['gmp_mcp_codeassist_v1_aistudio'],
        };
        if (options?.sessionToken) {
          req.sessionToken = options.sessionToken;
        }
        if (options?.biasCenter) {
          req.locationBias = { center: options.biasCenter, radius: 50000 };
        }

        const { suggestions } = await AutocompleteSuggestion.fetchAutocompleteSuggestions(req);
        if (suggestions && suggestions.length > 0) {
          const mapped: LocationItem[] = suggestions
            .filter((s) => s.placePrediction)
            .map((s, idx) => {
              const pred = s.placePrediction!;
              const mainText = pred.mainText?.text || pred.text.text;
              const secondaryText = pred.secondaryText?.text || '';
              const fullText = pred.text.text || (secondaryText ? `${mainText}, ${secondaryText}` : mainText);

              return {
                id: `ac-${pred.placeId || idx}`,
                placeId: pred.placeId,
                name: mainText,
                address: secondaryText ? `${mainText}, ${secondaryText}` : fullText,
                source: 'google' as const,
                resolvePlace: async () => {
                  const place = pred.toPlace();
                  await place.fetchFields({
                    fields: ['id', 'displayName', 'formattedAddress', 'location'],
                  });
                  if (!place.location) return null;
                  const resolvedName = place.displayName || mainText;
                  const resolvedAddress = formatFullPlaceAddress(resolvedName, place.formattedAddress || fullText);
                  return {
                    name: resolvedName,
                    address: resolvedAddress,
                    coords: {
                      lat: place.location.lat(),
                      lng: place.location.lng(),
                    },
                  };
                },
              };
            });

          if (mapped.length > 0) {
            return mapped;
          }
        }
      }
    }
  } catch (err) {
    console.warn('Google Places AutocompleteSuggestion skipped, trying Place.searchByText:', err);
  }

  // 2. Secondary: Google Places API (New) Place.searchByText
  try {
    if (typeof window !== 'undefined' && typeof (window as any).google?.maps?.importLibrary === 'function') {
      const { Place } = (await (window as any).google.maps.importLibrary('places')) as google.maps.PlacesLibrary;
      const textReq: google.maps.places.SearchByTextRequest = {
        textQuery: trimmed,
        fields: ['id', 'displayName', 'formattedAddress', 'location'],
        maxResultCount: 6,
        internalUsageAttributionIds: ['gmp_mcp_codeassist_v1_aistudio'],
      };
      if (options?.biasCenter) {
        textReq.locationBias = { center: options.biasCenter, radius: 50000 };
      }
      const { places } = await Place.searchByText(textReq);

      if (places && places.length > 0) {
        const googleResults: LocationItem[] = places
          .filter((p) => p.location && p.displayName)
          .map((p, idx) => ({
            id: `gplace-${p.id || idx}`,
            placeId: p.id,
            name: p.displayName as string,
            address: formatFullPlaceAddress(p.displayName, p.formattedAddress),
            source: 'google' as const,
            coords: {
              lat: p.location!.lat(),
              lng: p.location!.lng(),
            },
          }));

        if (googleResults.length > 0) {
          return googleResults;
        }
      }
    }
  } catch (err) {
    console.warn('Google Places text search skipped, falling back to Nominatim:', err);
  }

  // 3. Tertiary Fallback: OpenStreetMap Nominatim for worldwide addresses
  const cacheKey = `${lowerQuery}|${options?.biasCenter ? `${options.biasCenter.lat.toFixed(1)},${options.biasCenter.lng.toFixed(1)}` : 'global'}`;
  if (geocodeCache[cacheKey]) {
    return geocodeCache[cacheKey];
  }

  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 5000);

    const response = await fetch(
      `https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(
        trimmed
      )}&limit=8&addressdetails=1`,
      {
        signal: controller.signal,
        headers: {
          'Accept-Language': 'en',
        },
      }
    );
    clearTimeout(timeoutId);

    if (response.ok) {
      const data = await response.json();
      if (Array.isArray(data) && data.length > 0) {
        const remoteResults: LocationItem[] = data.map((item: any, idx: number) => {
          const lat = parseFloat(item.lat);
          const lng = parseFloat(item.lon);
          const name = item.name || item.display_name.split(',')[0];
          return {
            id: `geo-${item.place_id || idx}`,
            name,
            address: item.display_name,
            source: 'osm' as const,
            coords: { lat, lng },
          };
        });

        const combined = [...remoteResults];
        for (const local of localMatches) {
          const localCoords = local.coords;
          if (localCoords && !combined.some((c) => c.coords && Math.abs(c.coords.lat - localCoords.lat) < 0.001)) {
            combined.push(local);
          }
        }

        geocodeCache[cacheKey] = combined;
        return combined;
      }
    }
  } catch (err) {
    console.warn('Live geocoding request bypassed or timed out, using fallback:', err);
  }

  if (localMatches.length > 0) {
    geocodeCache[cacheKey] = localMatches;
    return localMatches;
  }

  return [];
}

/**
 * Resolves a single typed text query into concrete Coordinates.
 */
export async function geocodeSingleLocation(
  query: string,
  biasCenter?: Coordinates
): Promise<ResolvedLocation | null> {
  const results = await searchLocationsWorldwide(query, { biasCenter });
  if (results.length === 0) return null;
  return resolveLocationItem(results[0]);
}

/**
 * Reverse-geocodes live GPS coordinates into a readable street/neighborhood address.
 */
export async function reverseGeocodeCoords(coords: Coordinates): Promise<string | null> {
  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 3500);
    const res = await fetch(
      `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${encodeURIComponent(
        coords.lat
      )}&lon=${encodeURIComponent(coords.lng)}&zoom=17&addressdetails=1`,
      {
        signal: controller.signal,
        headers: { 'Accept-Language': 'en' },
      }
    );
    clearTimeout(timeoutId);

    if (res.ok) {
      const data = await res.json();
      if (data?.display_name && typeof data.display_name === 'string') {
        return data.display_name;
      }
    }
  } catch {
    // Fallback cleanly to null so caller can format coordinate label
  }
  return null;
}

