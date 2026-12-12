import React, { Suspense, useEffect, useState } from 'react';
import { Check, MapPin, X } from 'lucide-react';
import { BATHINDA_LOCALITIES } from '../data/bathindaData';
import {
  BATHINDA_CENTER,
  geocodeBathindaAddress,
  LOCALITY_COORDS,
  resolveBathindaLocalityFromText,
  saveLocation,
} from '../lib/location';
import { upsertCustomerProfile } from '../lib/supabase';
import { CustomerSession, LocationData } from '../types';
import type { DoorstepPinResult } from './LeafletDoorstepPicker';

const LazyLeafletDoorstepPicker = React.lazy(() =>
  import('./LeafletDoorstepPicker').then((m) => ({
    default: m.LeafletDoorstepPicker,
  }))
);

interface LocationSheetProps {
  isOpen: boolean;
  onClose: () => void;
  currentLocation: LocationData | null;
  session: CustomerSession;
  onSaveLocation: (loc: LocationData) => void;
  onSessionUpdated: (next: CustomerSession) => void;
}

function stripStreetPrefix(fullAddress: string, landmark?: string): string {
  const cleanAddr = fullAddress.trim();
  const cleanLandmark = (landmark || '').trim();
  if (!cleanAddr || !cleanLandmark) return cleanAddr;
  if (cleanAddr.toLowerCase().startsWith(cleanLandmark.toLowerCase())) {
    return cleanAddr.slice(cleanLandmark.length).replace(/^[\s,]+/, '').trim();
  }
  return cleanAddr;
}

export const LocationSheet: React.FC<LocationSheetProps> = ({
  isOpen,
  onClose,
  currentLocation,
  session,
  onSaveLocation,
  onSessionUpdated,
}) => {
  const [pinLat, setPinLat] = useState<number>(
    currentLocation?.latitude ?? session.customer_lat ?? BATHINDA_CENTER.lat
  );
  const [pinLng, setPinLng] = useState<number>(
    currentLocation?.longitude ?? session.customer_lng ?? BATHINDA_CENTER.lng
  );
  const [pinLabel, setPinLabel] = useState<string>(
    currentLocation?.label || `${session.locality || 'Model Town Phase 1'}, Bathinda`
  );
  const [locality, setLocality] = useState<string>(
    currentLocation?.locality || session.locality || 'Model Town Phase 1'
  );
  const [houseStreetInput, setHouseStreetInput] = useState<string>(
    session.house_landmark || ''
  );
  const [streetAddress, setStreetAddress] = useState<string>(() =>
    stripStreetPrefix(
      currentLocation?.full_address || session.saved_address || '',
      session.house_landmark
    )
  );
  const [pinSource, setPinSource] = useState<'gps' | 'manual'>(
    currentLocation?.source === 'gps' ? 'gps' : 'manual'
  );
  const [savingLocation, setSavingLocation] = useState(false);
  const [geocodingAddress, setGeocodingAddress] = useState(false);
  const [externalCenter, setExternalCenter] = useState<{
    lat: number;
    lng: number;
    nonce: number;
  } | null>(null);
  const needsGeocodeRef = React.useRef(false);
  const geocodeSeqRef = React.useRef(0);

  useEffect(() => {
    if (isOpen) {
      needsGeocodeRef.current = false;
      const nextLoc = currentLocation?.locality || session.locality || 'Model Town Phase 1';
      const fallbackCoords = LOCALITY_COORDS[nextLoc] || BATHINDA_CENTER;
      setPinLat(currentLocation?.latitude ?? session.customer_lat ?? fallbackCoords.lat);
      setPinLng(currentLocation?.longitude ?? session.customer_lng ?? fallbackCoords.lng);
      setLocality(nextLoc);
      setPinSource(currentLocation?.source === 'gps' ? 'gps' : 'manual');
      setHouseStreetInput(session.house_landmark || '');
      const initialStreet = stripStreetPrefix(
        currentLocation?.full_address || session.saved_address || '',
        session.house_landmark
      );
      if (initialStreet) {
        setStreetAddress(initialStreet);
      }
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const scheduleGeocodeFromInputs = (nextLandmark: string, nextStreet: string) => {
    setPinSource('manual');
    needsGeocodeRef.current = true;
    const combined = [nextLandmark.trim(), nextStreet.trim()].filter(Boolean).join(', ');
    const inferredLocality = resolveBathindaLocalityFromText(combined, locality);
    if (inferredLocality !== locality) {
      setLocality(inferredLocality);
    }

    if (combined.length < 4) return;
    const seq = ++geocodeSeqRef.current;
    window.setTimeout(() => {
      if (seq !== geocodeSeqRef.current) return;
      setGeocodingAddress(true);
      void geocodeBathindaAddress(combined, inferredLocality).then((geo) => {
        if (seq !== geocodeSeqRef.current) return;
        setGeocodingAddress(false);
        needsGeocodeRef.current = false;
        setPinLat(geo.lat);
        setPinLng(geo.lng);
        setLocality(geo.locality);
        setPinLabel(`${geo.locality}, Bathinda`);
        setExternalCenter({
          lat: geo.lat,
          lng: geo.lng,
          nonce: Date.now(),
        });
      });
    }, 650);
  };

  const handlePinResolved = (res: DoorstepPinResult) => {
    needsGeocodeRef.current = false;
    setPinLat(res.lat);
    setPinLng(res.lng);
    setPinLabel(res.label);
    setStreetAddress(res.streetAddress);
    setLocality(res.locality);
    setPinSource(res.source);
  };

  const handleConfirmLocation = async () => {
    setSavingLocation(true);
    const trimmedLandmark = houseStreetInput.trim();
    const trimmedStreet = streetAddress.trim();

    const combinedAddress =
      trimmedLandmark &&
      trimmedStreet &&
      !trimmedStreet.toLowerCase().startsWith(trimmedLandmark.toLowerCase())
        ? `${trimmedLandmark}, ${trimmedStreet}`
        : trimmedLandmark || trimmedStreet || `${locality}, Bathinda, Punjab`;

    let finalLat = pinLat;
    let finalLng = pinLng;
    let finalLocality = locality;

    if (pinSource === 'manual' && needsGeocodeRef.current) {
      const geo = await geocodeBathindaAddress(combinedAddress, locality);
      finalLat = geo.lat;
      finalLng = geo.lng;
      finalLocality = geo.locality;
      needsGeocodeRef.current = false;
    }

    const finalLocation: LocationData = {
      label: pinSource === 'gps' ? pinLabel : `${finalLocality}, Bathinda`,
      full_address: combinedAddress,
      locality: finalLocality,
      latitude: finalLat,
      longitude: finalLng,
      maps_link: `https://www.google.com/maps?q=${finalLat},${finalLng}`,
      source: pinSource,
      updated_at: new Date().toISOString(),
    };

    const updatedSession: CustomerSession = {
      ...session,
      saved_address: combinedAddress,
      house_landmark: trimmedLandmark,
      locality: finalLocality,
      customer_lat: finalLat,
      customer_lng: finalLng,
      is_logged_in: true,
    };

    saveLocation(finalLocation);
    await upsertCustomerProfile(updatedSession);
    onSessionUpdated(updatedSession);
    onSaveLocation(finalLocation);
    setSavingLocation(false);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-[60] flex items-end justify-center bg-black/50 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <div
        className="w-full max-w-[430px] max-h-[92vh] rounded-t-3xl bg-white shadow-2xl flex flex-col animate-sheet-up overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="pt-3 pb-2.5 px-5 border-b border-neutral-100 shrink-0">
          <div className="w-10 h-1.5 bg-neutral-300 rounded-full mx-auto mb-3" />
          <div className="flex items-center justify-between">
            <div>
              <h3 className="font-display text-lg font-bold text-[#1C1C1C]">
                Pin Your Bathinda Doorstep
              </h3>
              <p className="text-xs text-neutral-500">
                Drop the red pin directly on your rooftop or gate
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close location sheet"
              className="min-h-[44px] min-w-[44px] rounded-full flex items-center justify-center text-neutral-500 hover:bg-neutral-100"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        <div className="p-4 overflow-y-auto space-y-4">
          {/* Interactive Satellite + Street Labels Leaflet Doorstep Picker (Lazy-Loaded) */}
          <Suspense
            fallback={
              <div className="h-60 w-full rounded-2xl bg-neutral-200/80 animate-pulse flex items-center justify-center text-xs font-semibold text-neutral-500">
                Loading Satellite Map...
              </div>
            }
          >
            <LazyLeafletDoorstepPicker
              initialLat={pinLat}
              initialLng={pinLng}
              isOpen={isOpen}
              autoDetectOnMount={false}
              heightClassName="h-60"
              externalCenter={externalCenter}
              onCoordsChange={(lat, lng) => {
                geocodeSeqRef.current += 1;
                needsGeocodeRef.current = false;
                setPinSource('manual');
                setPinLat(lat);
                setPinLng(lng);
              }}
              onPinResolved={handlePinResolved}
            />
          </Suspense>

          {/* Address Input & Confirm Save */}
          <div className="space-y-2.5 rounded-2xl bg-[#F4F5F7] p-3.5">
            <div>
              <label className="block text-[11px] font-semibold text-neutral-700 mb-1">
                House No. / Street / Landmark
              </label>
              <input
                type="text"
                value={houseStreetInput}
                onChange={(e) => {
                  const val = e.target.value;
                  setHouseStreetInput(val);
                  scheduleGeocodeFromInputs(val, streetAddress);
                }}
                placeholder="e.g. House No. 114, Street 4, Near Gol Diggi"
                className="w-full min-h-[44px] rounded-xl border border-neutral-200 bg-white px-3 text-sm font-medium text-[#1C1C1C] focus:border-[#E23744] focus:outline-none"
              />
            </div>

            <div>
              <div className="flex items-center justify-between gap-2 mb-1">
                <label className="block text-[11px] font-semibold text-neutral-600">
                  Area / Colony (Or drag map pin)
                </label>
                {geocodingAddress && (
                  <span className="text-[10px] font-semibold text-[#E23744]">
                    Locating on map...
                  </span>
                )}
              </div>
              <textarea
                rows={2}
                value={streetAddress}
                onChange={(e) => {
                  const val = e.target.value;
                  setStreetAddress(val);
                  scheduleGeocodeFromInputs(houseStreetInput, val);
                }}
                placeholder="Move satellite map pin or type street/area in Bathinda"
                className="w-full rounded-xl border border-neutral-200 bg-white px-3 py-2 text-xs font-medium text-[#1C1C1C] focus:border-[#E23744] focus:outline-none"
              />
            </div>

            <button
              type="button"
              disabled={savingLocation}
              onClick={() => void handleConfirmLocation()}
              className="w-full min-h-[48px] rounded-xl bg-[#E23744] text-white font-display text-sm font-extrabold shadow-md shadow-[#E23744]/20 active:scale-[0.98] transition-transform disabled:opacity-65"
            >
              {savingLocation ? 'Saving Doorstep Location...' : 'Confirm Doorstep Location'}
            </button>
          </div>

          {/* Quick Jump to Popular Bathinda Localities */}
          <div>
            <p className="text-xs font-semibold text-neutral-500 mb-2">
              Jump to Popular Bathinda Localities
            </p>
            <div className="divide-y divide-neutral-100 rounded-2xl border border-neutral-100 bg-white overflow-hidden">
              {BATHINDA_LOCALITIES.map((loc) => {
                const isSelected = locality === loc;
                return (
                  <button
                    key={loc}
                    type="button"
                    onClick={() => {
                      geocodeSeqRef.current += 1;
                      needsGeocodeRef.current = false;
                      const coords = LOCALITY_COORDS[loc] || BATHINDA_CENTER;
                      setLocality(loc);
                      setPinLabel(`${loc}, Bathinda`);
                      setStreetAddress(`${loc}, Bathinda, Punjab 151001`);
                      setPinLat(coords.lat);
                      setPinLng(coords.lng);
                      setPinSource('manual');
                      setExternalCenter({
                        lat: coords.lat,
                        lng: coords.lng,
                        nonce: Date.now(),
                      });
                    }}
                    className="w-full min-h-[46px] px-4 py-2.5 flex items-center justify-between text-left hover:bg-neutral-50 active:bg-neutral-100 transition-colors"
                  >
                    <div className="flex items-center gap-3">
                      <MapPin
                        className={`w-4 h-4 shrink-0 ${
                          isSelected ? 'text-[#E23744]' : 'text-neutral-400'
                        }`}
                      />
                      <span
                        className={`text-sm ${
                          isSelected ? 'font-bold text-[#E23744]' : 'font-medium text-[#1C1C1C]'
                        }`}
                      >
                        {loc}
                      </span>
                    </div>
                    {isSelected && <Check className="w-4 h-4 text-[#E23744]" />}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
