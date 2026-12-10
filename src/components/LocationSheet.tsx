import React, { useEffect, useState } from 'react';
import { Check, MapPin, X } from 'lucide-react';
import { BATHINDA_LOCALITIES } from '../data/bathindaData';
import {
  BATHINDA_CENTER,
  LOCALITY_COORDS,
  saveLocation,
} from '../lib/location';
import { LocationData } from '../types';
import { DoorstepPinResult, LeafletDoorstepPicker } from './LeafletDoorstepPicker';

interface LocationSheetProps {
  isOpen: boolean;
  onClose: () => void;
  currentLocation: LocationData | null;
  onSaveLocation: (loc: LocationData) => void;
}

export const LocationSheet: React.FC<LocationSheetProps> = ({
  isOpen,
  onClose,
  currentLocation,
  onSaveLocation,
}) => {
  const [pinLat, setPinLat] = useState<number>(
    currentLocation?.latitude ?? BATHINDA_CENTER.lat
  );
  const [pinLng, setPinLng] = useState<number>(
    currentLocation?.longitude ?? BATHINDA_CENTER.lng
  );
  const [pinLabel, setPinLabel] = useState<string>(
    currentLocation?.label || 'Bathinda, Punjab'
  );
  const [locality, setLocality] = useState<string>(
    currentLocation?.locality || 'Model Town Phase 1'
  );
  const [streetAddress, setStreetAddress] = useState<string>(
    currentLocation?.full_address || ''
  );
  const [houseLandmark, setHouseLandmark] = useState<string>('');
  const [pinSource, setPinSource] = useState<'gps' | 'manual'>(
    currentLocation?.source || 'gps'
  );
  const [externalCenter, setExternalCenter] = useState<{
    lat: number;
    lng: number;
    nonce: number;
  } | null>(null);

  useEffect(() => {
    if (isOpen) {
      setPinLat(currentLocation?.latitude ?? BATHINDA_CENTER.lat);
      setPinLng(currentLocation?.longitude ?? BATHINDA_CENTER.lng);
      setLocality(currentLocation?.locality || 'Model Town Phase 1');
      if (currentLocation?.full_address) {
        setStreetAddress(currentLocation.full_address);
      }
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const handlePinResolved = (res: DoorstepPinResult) => {
    setPinLat(res.lat);
    setPinLng(res.lng);
    setPinLabel(res.label);
    setStreetAddress(res.streetAddress);
    setLocality(res.locality);
    setPinSource(res.source);
  };

  const handleConfirmLocation = () => {
    const combinedAddress = [houseLandmark.trim(), streetAddress.trim()]
      .filter(Boolean)
      .join(', ');

    const finalLocation: LocationData = {
      label: pinLabel || `${locality}, Bathinda`,
      full_address: combinedAddress || `${locality}, Bathinda, Punjab`,
      locality,
      latitude: pinLat,
      longitude: pinLng,
      maps_link: `https://www.google.com/maps?q=${pinLat},${pinLng}`,
      source: pinSource,
      updated_at: new Date().toISOString(),
    };

    saveLocation(finalLocation);
    onSaveLocation(finalLocation);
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
                Exact GPS coordinates help riders reach your home faster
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
          {/* Interactive Leaflet + OpenStreetMap Picker */}
          <LeafletDoorstepPicker
            initialLat={currentLocation?.latitude}
            initialLng={currentLocation?.longitude}
            autoDetectOnMount={true}
            heightClassName="h-56"
            externalCenter={externalCenter}
            onCoordsChange={(lat, lng) => {
              setPinLat(lat);
              setPinLng(lng);
            }}
            onPinResolved={handlePinResolved}
          />

          {/* Auto-Filled Street Address + House No./Landmark */}
          <div className="space-y-2.5 rounded-2xl bg-[#F4F5F7] p-3.5">
            <div>
              <label className="block text-[11px] font-semibold text-neutral-600 mb-1">
                House No. / Flat / Landmark (Optional)
              </label>
              <input
                type="text"
                value={houseLandmark}
                onChange={(e) => setHouseLandmark(e.target.value)}
                placeholder="e.g. H.No 42, Near Gol Diggi"
                className="w-full min-h-[42px] rounded-xl border border-neutral-200 bg-white px-3 text-sm font-medium text-[#1C1C1C] focus:border-[#E23744] focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-neutral-600 mb-1">
                Street / Area Address (Auto-filled from map pin)
              </label>
              <textarea
                rows={2}
                value={streetAddress}
                onChange={(e) => setStreetAddress(e.target.value)}
                placeholder="Move map pin or type street/area in Bathinda"
                className="w-full rounded-xl border border-neutral-200 bg-white px-3 py-2 text-xs font-medium text-[#1C1C1C] focus:border-[#E23744] focus:outline-none"
              />
            </div>

            <button
              type="button"
              onClick={handleConfirmLocation}
              className="w-full min-h-[48px] rounded-xl bg-[#E23744] text-white font-display text-sm font-extrabold shadow-md shadow-[#E23744]/20 active:scale-[0.98] transition-transform"
            >
              Confirm Doorstep Location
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
