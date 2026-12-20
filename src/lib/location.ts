import { BATHINDA_LOCALITIES } from '../data/bathindaData';
import { AppSettings, LocationData } from '../types';

const LOCATION_STORAGE_KEY = 'bathindabite_location_v1';

export const BATHINDA_CENTER = {
  lat: 30.2110,
  lng: 74.9455,
};

export const LOCALITY_COORDS: Record<string, { lat: number; lng: number }> = {
  'Model Town Phase 1': { lat: 30.2035, lng: 74.9559 },
  'Model Town Phase 2': { lat: 30.1992, lng: 74.9618 },
  'Model Town Phase 3': { lat: 30.1955, lng: 74.9685 },
  'Ajit Road': { lat: 30.2134, lng: 74.9502 },
  'Bibiwala Road': { lat: 30.2238, lng: 74.9608 },
  'Power House Road': { lat: 30.2185, lng: 74.9542 },
  'Goniana Road': { lat: 30.2312, lng: 74.9438 },
  'Civil Lines': { lat: 30.2148, lng: 74.9415 },
  'Bhagu Road': { lat: 30.2036, lng: 74.9488 },
  'Parasram Nagar': { lat: 30.2065, lng: 74.9295 },
  'Thermal Colony': { lat: 30.2368, lng: 74.9315 },
  'Green City': { lat: 30.1905, lng: 74.9512 },
  'Cantt Area': { lat: 30.1985, lng: 74.9965 },
  'Barnala Bypass': { lat: 30.2180, lng: 74.9825 },
  'Mall Road': { lat: 30.2112, lng: 74.9455 },
  '100 Feet Road': { lat: 30.2079, lng: 74.9628 },
  'GT Road / Tinkoni': { lat: 30.2116, lng: 74.9436 },
};

export function loadSavedLocation(): LocationData | null {
  try {
    const raw = localStorage.getItem(LOCATION_STORAGE_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as LocationData;
  } catch {
    return null;
  }
}

export function saveLocation(loc: LocationData): void {
  try {
    localStorage.setItem(LOCATION_STORAGE_KEY, JSON.stringify(loc));
  } catch {
    // ignore storage errors
  }
}

export function matchBathindaLocality(text: string): string {
  const lower = text.toLowerCase();
  const matched = BATHINDA_LOCALITIES.find((loc) => lower.includes(loc.toLowerCase()));
  if (matched) return matched;
  if (lower.includes('model town')) {
    if (lower.includes('3') || lower.includes('three') || lower.includes('iii')) {
      return 'Model Town Phase 3';
    }
    if (lower.includes('2') || lower.includes('two') || lower.includes('ii')) {
      return 'Model Town Phase 2';
    }
    return 'Model Town Phase 1';
  }
  if (lower.includes('ajit')) return 'Ajit Road';
  if (lower.includes('bibiwala')) return 'Bibiwala Road';
  if (lower.includes('power house')) return 'Power House Road';
  if (lower.includes('goniana')) return 'Goniana Road';
  if (lower.includes('civil lines')) return 'Civil Lines';
  if (lower.includes('bhagu')) return 'Bhagu Road';
  if (lower.includes('parasram') || lower.includes('multania')) return 'Parasram Nagar';
  if (lower.includes('thermal')) return 'Thermal Colony';
  if (lower.includes('green city')) return 'Green City';
  if (lower.includes('cantt') || lower.includes('cantonment')) return 'Cantt Area';
  if (lower.includes('barnala')) return 'Barnala Bypass';
  if (lower.includes('mall road') || lower.includes('dhobi bazar')) return 'Mall Road';
  return 'Model Town Phase 1';
}

export function resolveBathindaLocalityFromText(
  text: string,
  fallbackLocality = 'Model Town Phase 1'
): string {
  const lower = text.toLowerCase();
  const exact = BATHINDA_LOCALITIES.find((loc) => lower.includes(loc.toLowerCase()));
  if (exact) return exact;
  if (lower.includes('model town')) {
    if (lower.includes('3') || lower.includes('three') || lower.includes('iii')) {
      return 'Model Town Phase 3';
    }
    if (lower.includes('2') || lower.includes('two') || lower.includes('ii')) {
      return 'Model Town Phase 2';
    }
    return 'Model Town Phase 1';
  }
  if (lower.includes('ajit')) return 'Ajit Road';
  if (lower.includes('bibiwala')) return 'Bibiwala Road';
  if (lower.includes('power house')) return 'Power House Road';
  if (lower.includes('goniana')) return 'Goniana Road';
  if (lower.includes('civil lines')) return 'Civil Lines';
  if (lower.includes('bhagu')) return 'Bhagu Road';
  if (lower.includes('parasram') || lower.includes('multania')) return 'Parasram Nagar';
  if (lower.includes('thermal')) return 'Thermal Colony';
  if (lower.includes('green city')) return 'Green City';
  if (lower.includes('cantt') || lower.includes('cantonment')) return 'Cantt Area';
  if (lower.includes('barnala')) return 'Barnala Bypass';
  if (lower.includes('mall road') || lower.includes('dhobi bazar')) return 'Mall Road';
  return fallbackLocality;
}

export async function geocodeBathindaAddress(
  rawAddress: string,
  selectedLocality = 'Model Town Phase 1',
  signal?: AbortSignal
): Promise<{
  lat: number;
  lng: number;
  locality: string;
  source: 'nominatim' | 'locality';
}> {
  const cleanedInput = rawAddress.trim();
  const matchedLocality = resolveBathindaLocalityFromText(cleanedInput, selectedLocality);
  const localityToUse = selectedLocality || matchedLocality;

  const hasLocalityInInput =
    Boolean(localityToUse) &&
    cleanedInput.toLowerCase().includes(localityToUse.toLowerCase());

  const primaryQuery = cleanedInput
    ? [
        cleanedInput,
        !hasLocalityInInput && localityToUse ? localityToUse : null,
        !/bathinda/i.test(cleanedInput) ? 'Bathinda' : null,
        !/punjab/i.test(cleanedInput) ? 'Punjab' : null,
      ]
        .filter(Boolean)
        .join(', ')
    : `${localityToUse}, Bathinda, Punjab`;

  const tryNominatim = async (queryText: string) => {
    const url = `https://nominatim.openstreetmap.org/search?format=json&limit=1&countrycodes=in&viewbox=74.82,30.30,75.08,30.12&q=${encodeURIComponent(queryText)}`;
    const res = await fetch(url, {
      signal,
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) return null;
    const data = (await res.json()) as Array<{ lat?: string; lon?: string; display_name?: string }>;
    const first = data?.[0];
    if (!first?.lat || !first?.lon) return null;
    const lat = Number(first.lat);
    const lng = Number(first.lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
    const distFromBathinda = calculateHaversineKm(BATHINDA_CENTER.lat, BATHINDA_CENTER.lng, lat, lng);
    if (distFromBathinda > 35) return null;
    return {
      lat: Number(lat.toFixed(6)),
      lng: Number(lng.toFixed(6)),
      displayName: first.display_name || '',
    };
  };

  try {
    const primaryMatch = await tryNominatim(primaryQuery);
    if (primaryMatch) {
      return {
        lat: primaryMatch.lat,
        lng: primaryMatch.lng,
        locality: resolveBathindaLocalityFromText(
          `${cleanedInput} ${primaryMatch.displayName}`,
          localityToUse
        ),
        source: 'nominatim',
      };
    }

    if (cleanedInput && !hasLocalityInInput) {
      const secondaryMatch = await tryNominatim(
        /bathinda/i.test(cleanedInput)
          ? `${cleanedInput}, Punjab`
          : `${cleanedInput}, Bathinda, Punjab`
      );
      if (secondaryMatch) {
        return {
          lat: secondaryMatch.lat,
          lng: secondaryMatch.lng,
          locality: resolveBathindaLocalityFromText(
            `${cleanedInput} ${secondaryMatch.displayName}`,
            localityToUse
          ),
          source: 'nominatim',
        };
      }
    }

    if (localityToUse && cleanedInput.toLowerCase() !== localityToUse.toLowerCase()) {
      const localityMatch = await tryNominatim(`${localityToUse}, Bathinda, Punjab`);
      if (localityMatch) {
        return {
          lat: localityMatch.lat,
          lng: localityMatch.lng,
          locality: localityToUse,
          source: 'nominatim',
        };
      }
    }
  } catch {
    // Fallback to known Bathinda locality coordinates if Nominatim fails or aborts
  }

  const fallbackCoords = LOCALITY_COORDS[localityToUse] || BATHINDA_CENTER;
  return {
    lat: fallbackCoords.lat,
    lng: fallbackCoords.lng,
    locality: localityToUse,
    source: 'locality',
  };
}

export async function reverseGeocodeBathinda(
  lat: number,
  lon: number
): Promise<{
  label: string;
  streetAddress: string;
  fullAddress: string;
  locality: string;
}> {
  const roundedLat = Number(lat.toFixed(6));
  const roundedLon = Number(lon.toFixed(6));

  let label = 'Bathinda, Punjab';
  let streetAddress = `Pin (${roundedLat}, ${roundedLon}), Bathinda`;
  let fullAddress = `GPS Pin (${roundedLat}, ${roundedLon}), Bathinda, Punjab`;
  let locality = 'Model Town Phase 1';

  try {
    const res = await fetch(
      `https://nominatim.openstreetmap.org/reverse?format=json&lat=${roundedLat}&lon=${roundedLon}&zoom=18&addressdetails=1`,
      {
        headers: {
          Accept: 'application/json',
        },
      }
    );

    if (res.ok) {
      const data = await res.json();
      const addr = data?.address || {};
      const neighbourhood =
        addr.neighbourhood ||
        addr.suburb ||
        addr.residential ||
        addr.quarter ||
        addr.road ||
        addr.village ||
        'Model Town';
      const city = addr.city || addr.town || addr.state_district || 'Bathinda';

      const streetParts = [
        addr.house_number,
        addr.road,
        addr.neighbourhood || addr.suburb || addr.residential || addr.quarter,
        city,
        addr.postcode,
      ].filter(Boolean);

      label = `${neighbourhood}, ${city}`;
      streetAddress =
        streetParts.length > 0
          ? streetParts.join(', ')
          : data?.display_name || `${neighbourhood}, ${city}`;
      fullAddress = data?.display_name || streetAddress;
      locality = matchBathindaLocality(`${neighbourhood} ${fullAddress}`);
    }
  } catch {
    // Keep clean coordinate-backed Bathinda fallback if Nominatim fails offline
  }

  return { label, streetAddress, fullAddress, locality };
}

export async function getCurrentGPSPosition(): Promise<{ lat: number; lng: number }> {
  if (typeof navigator === 'undefined' || !navigator.geolocation) {
    throw new Error('GPS location is not supported on this device.');
  }

  const position = await new Promise<GeolocationPosition>((resolve, reject) => {
    navigator.geolocation.getCurrentPosition(resolve, reject, {
      enableHighAccuracy: true,
      timeout: 9000,
      maximumAge: 30000,
    });
  });

  return {
    lat: Number(position.coords.latitude.toFixed(6)),
    lng: Number(position.coords.longitude.toFixed(6)),
  };
}

export async function detectBathindaLocation(): Promise<LocationData> {
  const { lat, lng } = await getCurrentGPSPosition();
  const mapsLink = `https://www.google.com/maps?q=${lat},${lng}`;
  const geo = await reverseGeocodeBathinda(lat, lng);

  const locationData: LocationData = {
    label: geo.label,
    full_address: geo.streetAddress || geo.fullAddress,
    locality: geo.locality,
    latitude: lat,
    longitude: lng,
    maps_link: mapsLink,
    source: 'gps',
    updated_at: new Date().toISOString(),
  };

  saveLocation(locationData);
  return locationData;
}

export function setManualBathindaLocality(locality: string): LocationData {
  const coords = LOCALITY_COORDS[locality] || BATHINDA_CENTER;
  const locationData: LocationData = {
    label: `${locality}, Bathinda`,
    full_address: `${locality}, Bathinda, Punjab 151001`,
    locality,
    latitude: coords.lat,
    longitude: coords.lng,
    maps_link: `https://www.google.com/maps?q=${coords.lat},${coords.lng}`,
    source: 'manual',
    updated_at: new Date().toISOString(),
  };
  saveLocation(locationData);
  return locationData;
}

export function calculateHaversineKm(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const R = 6371;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

export function computeTieredDeliveryFee(
  distanceKm: number,
  settings?: Pick<
    AppSettings,
    'base_delivery_fee' | 'base_delivery_km' | 'extra_per_km_fee' | 'rain_surge_fee'
  > | null
): number {
  const baseDeliveryFee = settings?.base_delivery_fee ?? 30;
  const baseDeliveryKm = settings?.base_delivery_km ?? 3;
  const extraPerKmFee = settings?.extra_per_km_fee ?? 8;
  const rainSurge = settings?.rain_surge_fee ?? 0;

  const safeDistance = Number.isFinite(distanceKm) ? Math.max(0, distanceKm) : 0;
  const standardFee =
    safeDistance <= baseDeliveryKm
      ? baseDeliveryFee
      : Math.round(baseDeliveryFee + (safeDistance - baseDeliveryKm) * extraPerKmFee);

  return standardFee + rainSurge;
}

export function estimateRoadDistanceKmFallback(
  restLat: number,
  restLng: number,
  custLat: number,
  custLng: number
): number {
  const straightLineKm = calculateHaversineKm(restLat, restLng, custLat, custLng);
  return Math.round(straightLineKm * 1.3 * 10) / 10;
}

export async function calculateDrivingDistanceAndFee(
  restLat: number,
  restLng: number,
  custLat: number,
  custLng: number,
  externalSignal?: AbortSignal
): Promise<{ distanceKm: number; deliveryFee: number; source: 'osrm' | 'haversine' }> {
  const fallbackKm = estimateRoadDistanceKmFallback(restLat, restLng, custLat, custLng);

  const timeoutController = new AbortController();
  const timeoutId = window.setTimeout(() => timeoutController.abort(), 4500);
  const onExternalAbort = () => timeoutController.abort();

  if (externalSignal) {
    if (externalSignal.aborted) {
      window.clearTimeout(timeoutId);
      return {
        distanceKm: fallbackKm,
        deliveryFee: computeTieredDeliveryFee(fallbackKm),
        source: 'haversine',
      };
    }
    externalSignal.addEventListener('abort', onExternalAbort, { once: true });
  }

  try {
    const url = `https://router.project-osrm.org/route/v1/driving/${restLng},${restLat};${custLng},${custLat}?overview=false`;
    const res = await fetch(url, { signal: timeoutController.signal });
    if (res.ok) {
      const data = (await res.json()) as {
        code?: string;
        routes?: Array<{ distance?: number }>;
      };
      const meters = data?.routes?.[0]?.distance;
      if (data?.code === 'Ok' && typeof meters === 'number' && Number.isFinite(meters)) {
        const distanceKm = Math.round((meters / 1000) * 10) / 10;
        return {
          distanceKm,
          deliveryFee: computeTieredDeliveryFee(distanceKm),
          source: 'osrm',
        };
      }
    }
  } catch {
    // OSRM unreachable or aborted — fall back cleanly to 1.3x Haversine road distance
  } finally {
    window.clearTimeout(timeoutId);
    externalSignal?.removeEventListener('abort', onExternalAbort);
  }

  return {
    distanceKm: fallbackKm,
    deliveryFee: computeTieredDeliveryFee(fallbackKm),
    source: 'haversine',
  };
}

