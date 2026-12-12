import React, { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { Layers, LocateFixed, Map as MapIcon, MapPin } from 'lucide-react';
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
  isOpen?: boolean;
  autoDetectOnMount?: boolean;
  heightClassName?: string;
  externalCenter?: { lat: number; lng: number; nonce: number } | null;
  onPinResolved: (result: DoorstepPinResult) => void;
  onCoordsChange?: (lat: number, lng: number) => void;
}

type MapLayerMode = 'satellite' | 'standard';

export const LeafletDoorstepPicker: React.FC<LeafletDoorstepPickerProps> = ({
  initialLat,
  initialLng,
  isOpen = true,
  autoDetectOnMount = false,
  heightClassName = 'h-52',
  externalCenter,
  onPinResolved,
  onCoordsChange,
}) => {
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapInstanceRef = useRef<L.Map | null>(null);
  const satelliteBaseLayerRef = useRef<L.TileLayer | null>(null);
  const satelliteLabelsLayerRef = useRef<L.TileLayer | null>(null);
  const standardLayerRef = useRef<L.TileLayer | null>(null);
  const debounceTimerRef = useRef<number | null>(null);
  const geocodeSeqRef = useRef(0);
  const sourceModeRef = useRef<'gps' | 'manual'>('manual');
  const skipNextMoveEndReverseRef = useRef(false);
  const onPinResolvedRef = useRef(onPinResolved);
  const onCoordsChangeRef = useRef(onCoordsChange);

  onPinResolvedRef.current = onPinResolved;
  onCoordsChangeRef.current = onCoordsChange;

  const startLat = initialLat ?? BATHINDA_CENTER.lat;
  const startLng = initialLng ?? BATHINDA_CENTER.lng;

  const [mapMode, setMapMode] = useState<MapLayerMode>('satellite');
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
        'GPS permission unavailable. Drag the satellite map to place the pin on your Bathinda rooftop or front gate.'
      );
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
      zoom: 17,
      maxZoom: 18,
      zoomControl: false,
      attributionControl: false,
    });

    const satelliteBase = L.tileLayer(
      'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
      {
        maxZoom: 18,
      }
    );

    const satelliteLabels = L.tileLayer(
      'https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}',
      {
        maxZoom: 18,
      }
    );

    const standardOsm = L.tileLayer(
      'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',
      {
        maxZoom: 18,
      }
    );

    satelliteBaseLayerRef.current = satelliteBase;
    satelliteLabelsLayerRef.current = satelliteLabels;
    standardLayerRef.current = standardOsm;

    satelliteBase.addTo(map);
    satelliteLabels.addTo(map);
    satelliteLabels.bringToFront();

    L.control.zoom({ position: 'bottomright' }).addTo(map);

    mapInstanceRef.current = map;

    map.on('movestart', () => {
      if (!skipNextMoveEndReverseRef.current) {
        setIsDragging(true);
      }
    });

    map.on('move', () => {
      const center = map.getCenter();
      const nextLat = Number(center.lat.toFixed(6));
      const nextLng = Number(center.lng.toFixed(6));
      setCoords({ lat: nextLat, lng: nextLng });
      if (!skipNextMoveEndReverseRef.current) {
        onCoordsChangeRef.current?.(nextLat, nextLng);
      }
    });

    map.on('moveend', () => {
      setIsDragging(false);
      if (skipNextMoveEndReverseRef.current) {
        skipNextMoveEndReverseRef.current = false;
        return;
      }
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

    // Ensure Leaflet calculates container dimensions cleanly after bottom-sheet/drawer opens
    const t1 = window.setTimeout(() => map.invalidateSize(), 60);
    const t2 = window.setTimeout(() => map.invalidateSize(), 260);
    const t3 = window.setTimeout(() => map.invalidateSize(), 520);

    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(() => {
        map.invalidateSize();
      });
      observer.observe(container);
    }

    if (autoDetectOnMount) {
      void centerOnLiveGPS();
    }

    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
      window.clearTimeout(t3);
      observer?.disconnect();
      if (debounceTimerRef.current) window.clearTimeout(debounceTimerRef.current);
      map.remove();
      mapInstanceRef.current = null;
      satelliteBaseLayerRef.current = null;
      satelliteLabelsLayerRef.current = null;
      standardLayerRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (!isOpen || !mapInstanceRef.current) return;
    const map = mapInstanceRef.current;
    map.invalidateSize();
    const t1 = window.setTimeout(() => map.invalidateSize(), 120);
    const t2 = window.setTimeout(() => map.invalidateSize(), 340);
    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
    };
  }, [isOpen]);

  useEffect(() => {
    const map = mapInstanceRef.current;
    const satBase = satelliteBaseLayerRef.current;
    const satLabels = satelliteLabelsLayerRef.current;
    const stdLayer = standardLayerRef.current;
    if (!map || !satBase || !satLabels || !stdLayer) return;

    if (mapMode === 'satellite') {
      if (map.hasLayer(stdLayer)) map.removeLayer(stdLayer);
      if (!map.hasLayer(satBase)) satBase.addTo(map);
      if (!map.hasLayer(satLabels)) satLabels.addTo(map);
      satLabels.bringToFront();
    } else {
      if (map.hasLayer(satLabels)) map.removeLayer(satLabels);
      if (map.hasLayer(satBase)) map.removeLayer(satBase);
      if (!map.hasLayer(stdLayer)) stdLayer.addTo(map);
    }
  }, [mapMode]);

  useEffect(() => {
    if (!externalCenter || !mapInstanceRef.current) return;
    sourceModeRef.current = 'manual';
    skipNextMoveEndReverseRef.current = true;
    setCoords({
      lat: Number(externalCenter.lat.toFixed(6)),
      lng: Number(externalCenter.lng.toFixed(6)),
    });
    mapInstanceRef.current.setView([externalCenter.lat, externalCenter.lng], 17, {
      animate: true,
    });
  }, [externalCenter?.nonce]);

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <p className="text-[11px] font-semibold text-neutral-600">
          Drag the satellite map to center the red pin on your front gate or rooftop
        </p>
      </div>

      <div
        className={`relative w-full ${heightClassName} rounded-2xl overflow-hidden border border-neutral-200 bg-neutral-900 shadow-inner`}
        onPointerDown={(e) => e.stopPropagation()}
      >
        <div ref={mapContainerRef} className="w-full h-full z-0" />

        {/* Fixed Center Doorstep Pin */}
        <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center">
          <div className="relative flex flex-col items-center -translate-y-1/2">
            <div
              className={`w-10 h-10 rounded-full bg-[#E23744] text-white shadow-xl border-2 border-white flex items-center justify-center transition-transform duration-150 ${
                isDragging ? '-translate-y-2 scale-110' : 'translate-y-0 scale-100'
              }`}
            >
              <MapPin className="w-5 h-5 fill-white/25" />
            </div>
            <div className="w-0.5 h-3 bg-[#E23744] shadow-sm" />
            <div
              className={`w-2.5 h-2.5 rounded-full bg-[#E23744] ring-2 ring-white shadow-md transition-transform duration-150 ${
                isDragging ? 'scale-75 opacity-75' : 'scale-100 opacity-100'
              }`}
            />
          </div>
        </div>

        {/* Use Current Location GPS Button (Top-Left) */}
        <button
          type="button"
          onClick={() => void centerOnLiveGPS()}
          disabled={locatingGPS}
          className="absolute top-2.5 left-2.5 z-20 min-h-[36px] px-2.5 py-1.5 rounded-xl bg-white/95 backdrop-blur-sm border border-neutral-200 shadow-md text-[11px] font-bold text-[#E23744] inline-flex items-center gap-1.5 active:scale-95 transition-transform disabled:opacity-70"
        >
          <LocateFixed className={`w-3.5 h-3.5 shrink-0 ${locatingGPS ? 'animate-spin' : ''}`} />
          <span className="whitespace-nowrap">
            {locatingGPS ? 'Locating GPS...' : 'Use Current Location'}
          </span>
        </button>

        {/* Satellite / Standard Map Toggle Button (Top-Right) */}
        <button
          type="button"
          onClick={() =>
            setMapMode((prev) => (prev === 'satellite' ? 'standard' : 'satellite'))
          }
          aria-label={
            mapMode === 'satellite'
              ? 'Switch to Standard Map'
              : 'Switch to Satellite View'
          }
          className="absolute top-2.5 right-2.5 z-20 min-h-[36px] px-2.5 py-1.5 rounded-xl bg-white/95 backdrop-blur-sm border border-neutral-200 shadow-md text-[11px] font-bold text-[#1C1C1C] inline-flex items-center gap-1.5 active:scale-95 transition-transform"
        >
          {mapMode === 'satellite' ? (
            <>
              <MapIcon className="w-3.5 h-3.5 text-[#E23744] shrink-0" />
              <span className="whitespace-nowrap">Standard Map</span>
            </>
          ) : (
            <>
              <Layers className="w-3.5 h-3.5 text-[#24963F] shrink-0" />
              <span className="whitespace-nowrap">Satellite View</span>
            </>
          )}
        </button>

        {/* Live customer_lat & customer_lng Coordinates Readout */}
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
