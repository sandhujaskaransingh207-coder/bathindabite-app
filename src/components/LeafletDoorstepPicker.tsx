import React, { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { LocateFixed, MapPin } from 'lucide-react';
import {
  BATHINDA_CENTER,
  getCurrentGPSPosition,
  reverseGeocodeBathinda,
} from '../lib/location';

export interface DoorstepPinResult {
  lat: number;
  lng: number;
  label: string;
  streetAddress: string;
  locality: string;
  mapsLink: string;
  source: 'gps' | 'manual';
}

interface LeafletDoorstepPickerProps {
  initialLat?: number | null;
  initialLng?: number | null;
  autoDetectOnMount?: boolean;
  heightClassName?: string;
  externalCenter?: { lat: number; lng: number; nonce: number } | null;
  onPinResolved: (result: DoorstepPinResult) => void;
  onCoordsChange?: (lat: number, lng: number) => void;
}

export const LeafletDoorstepPicker: React.FC<LeafletDoorstepPickerProps> = ({
  initialLat,
  initialLng,
  autoDetectOnMount = true,
  heightClassName = 'h-52',
  externalCenter,
  onPinResolved,
  onCoordsChange,
}) => {
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapInstanceRef = useRef<L.Map | null>(null);
  const debounceTimerRef = useRef<number | null>(null);
  const geocodeSeqRef = useRef(0);
  const sourceModeRef = useRef<'gps' | 'manual'>('manual');
  const onPinResolvedRef = useRef(onPinResolved);
  const onCoordsChangeRef = useRef(onCoordsChange);

  onPinResolvedRef.current = onPinResolved;
  onCoordsChangeRef.current = onCoordsChange;

  const startLat = initialLat ?? BATHINDA_CENTER.lat;
  const startLng = initialLng ?? BATHINDA_CENTER.lng;

  const [coords, setCoords] = useState<{ lat: number; lng: number }>({
    lat: Number(startLat.toFixed(6)),
    lng: Number(startLng.toFixed(6)),
  });
  const [isDragging, setIsDragging] = useState(false);
  const [locatingGPS, setLocatingGPS] = useState(false);
  const [geocoding, setGeocoding] = useState(false);
  const [gpsNotice, setGpsNotice] = useState<string | null>(null);

  const resolveCoordinates = async (
    lat: number,
    lng: number,
    source: 'gps' | 'manual'
  ) => {
    const seq = ++geocodeSeqRef.current;
    setGeocoding(true);
    const geo = await reverseGeocodeBathinda(lat, lng);
    if (seq !== geocodeSeqRef.current) return;
    setGeocoding(false);

    onPinResolvedRef.current({
      lat: Number(lat.toFixed(6)),
      lng: Number(lng.toFixed(6)),
      label: geo.label,
      streetAddress: geo.streetAddress,
      locality: geo.locality,
      mapsLink: `https://www.google.com/maps?q=${lat.toFixed(6)},${lng.toFixed(6)}`,
      source,
    });
  };

  const centerOnLiveGPS = async () => {
    setLocatingGPS(true);
    setGpsNotice(null);
    try {
      const live = await getCurrentGPSPosition();
      sourceModeRef.current = 'gps';
      setCoords(live);
      onCoordsChangeRef.current?.(live.lat, live.lng);

      const map = mapInstanceRef.current;
      if (map) {
        map.setView([live.lat, live.lng], 17, { animate: true });
      }
      await resolveCoordinates(live.lat, live.lng, 'gps');
    } catch {
      setGpsNotice(
        'GPS permission unavailable. Drag the map to place the pin at your Bathinda doorstep.'
      );
      // Resolve fallback center if we haven't resolved yet
      const map = mapInstanceRef.current;
      if (map) {
        const c = map.getCenter();
        void resolveCoordinates(c.lat, c.lng, 'manual');
      }
    } finally {
      setLocatingGPS(false);
    }
  };

  useEffect(() => {
    const container = mapContainerRef.current;
    if (!container) return;

    const map = L.map(container, {
      center: [startLat, startLng],
      zoom: initialLat && initialLng ? 17 : 15,
      zoomControl: false,
      attributionControl: false,
    });

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
    }).addTo(map);

    L.control.zoom({ position: 'bottomright' }).addTo(map);

    mapInstanceRef.current = map;

    map.on('movestart', () => {
      setIsDragging(true);
    });

    map.on('move', () => {
      const center = map.getCenter();
      const nextLat = Number(center.lat.toFixed(6));
      const nextLng = Number(center.lng.toFixed(6));
      setCoords({ lat: nextLat, lng: nextLng });
      onCoordsChangeRef.current?.(nextLat, nextLng);
    });

    map.on('moveend', () => {
      setIsDragging(false);
      const center = map.getCenter();
      const nextLat = Number(center.lat.toFixed(6));
      const nextLng = Number(center.lng.toFixed(6));

      if (debounceTimerRef.current) {
        window.clearTimeout(debounceTimerRef.current);
      }
      debounceTimerRef.current = window.setTimeout(() => {
        void resolveCoordinates(nextLat, nextLng, sourceModeRef.current);
        sourceModeRef.current = 'manual';
      }, 420);
    });

    // Ensure Leaflet calculates container dimensions cleanly after bottom-sheet slide-up
    const t1 = window.setTimeout(() => map.invalidateSize(), 60);
    const t2 = window.setTimeout(() => map.invalidateSize(), 300);

    if (autoDetectOnMount) {
      void centerOnLiveGPS();
    } else if (initialLat && initialLng) {
      void resolveCoordinates(initialLat, initialLng, 'manual');
    }

    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
      if (debounceTimerRef.current) window.clearTimeout(debounceTimerRef.current);
      map.remove();
      mapInstanceRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (!externalCenter || !mapInstanceRef.current) return;
    sourceModeRef.current = 'manual';
    mapInstanceRef.current.setView([externalCenter.lat, externalCenter.lng], 16, {
      animate: true,
    });
  }, [externalCenter?.nonce]);

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <p className="text-[11px] font-semibold text-neutral-600">
          Move the map to place the pin at your exact home doorstep
        </p>
      </div>

      <div
        className={`relative w-full ${heightClassName} rounded-2xl overflow-hidden border border-neutral-200 bg-neutral-100 shadow-inner`}
        onPointerDown={(e) => e.stopPropagation()}
      >
        <div ref={mapContainerRef} className="w-full h-full z-0" />

        {/* Fixed Center Doorstep Pin */}
        <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center">
          <div className="relative -mt-8 flex flex-col items-center">
            <div
              className={`w-10 h-10 rounded-full bg-[#E23744] text-white shadow-lg border-2 border-white flex items-center justify-center transition-transform duration-150 ${
                isDragging ? '-translate-y-2 scale-110' : 'translate-y-0 scale-100'
              }`}
            >
              <MapPin className="w-5 h-5 fill-white/25" />
            </div>
            <div className="w-0.5 h-3 bg-[#E23744]" />
            <div
              className={`w-3 h-1.5 rounded-full bg-black/35 blur-[1px] transition-all duration-150 ${
                isDragging ? 'scale-75 opacity-60' : 'scale-100 opacity-100'
              }`}
            />
          </div>
        </div>

        {/* Use My Current Location Button */}
        <button
          type="button"
          onClick={() => void centerOnLiveGPS()}
          disabled={locatingGPS}
          className="absolute top-2.5 left-2.5 z-20 min-h-[36px] px-3 py-1.5 rounded-xl bg-white/95 backdrop-blur-sm border border-neutral-200 shadow-md text-xs font-bold text-[#E23744] inline-flex items-center gap-1.5 active:scale-95 transition-transform disabled:opacity-70"
        >
          <LocateFixed className={`w-3.5 h-3.5 ${locatingGPS ? 'animate-spin' : ''}`} />
          <span>{locatingGPS ? 'Locating...' : '📍 Use My Current Location'}</span>
        </button>

        {/* Live Coordinates Pill */}
        <div className="pointer-events-none absolute bottom-2.5 left-2.5 z-20 rounded-lg bg-[#1C1C1C]/85 text-white px-2.5 py-1 text-[10px] font-mono tabular-nums backdrop-blur-xs">
          {geocoding
            ? 'Finding street...'
            : `${coords.lat.toFixed(5)}, ${coords.lng.toFixed(5)}`}
        </div>
      </div>

      {gpsNotice && (
        <p className="text-[11px] font-medium text-amber-700 bg-amber-50 border border-amber-200 rounded-xl px-3 py-1.5">
          {gpsNotice}
        </p>
      )}
    </div>
  );
};
