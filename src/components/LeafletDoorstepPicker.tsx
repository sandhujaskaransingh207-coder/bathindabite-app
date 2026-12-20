import React, { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import {
  Layers,
  LocateFixed,
  Map as MapIcon,
  MapPin,
  Maximize2,
  Minus,
  Plus,
} from 'lucide-react';
import {
  BATHINDA_CENTER,
  getCurrentGPSPosition,
  LOCALITY_COORDS,
  reverseGeocodeBathinda,
} from '../lib/location';

interface QuickLocalityChip {
  label: string;
  locality: string;
  lat: number;
  lng: number;
}

const QUICK_LOCALITY_CHIPS: QuickLocalityChip[] = [
  {
    label: '100 Feet Rd',
    locality: '100 Feet Road',
    ...LOCALITY_COORDS['100 Feet Road'],
  },
  {
    label: 'Model Town Phase 1',
    locality: 'Model Town Phase 1',
    ...LOCALITY_COORDS['Model Town Phase 1'],
  },
  {
    label: 'Model Town Phase 2',
    locality: 'Model Town Phase 2',
    ...LOCALITY_COORDS['Model Town Phase 2'],
  },
  {
    label: 'Model Town Phase 3',
    locality: 'Model Town Phase 3',
    ...LOCALITY_COORDS['Model Town Phase 3'],
  },
  {
    label: 'Power House Rd',
    locality: 'Power House Road',
    ...LOCALITY_COORDS['Power House Road'],
  },
  {
    label: 'Bibi Wala Rd',
    locality: 'Bibiwala Road',
    ...LOCALITY_COORDS['Bibiwala Road'],
  },
  {
    label: 'Goniana Rd',
    locality: 'Goniana Road',
    ...LOCALITY_COORDS['Goniana Road'],
  },
  {
    label: 'Civil Lines',
    locality: 'Civil Lines',
    ...LOCALITY_COORDS['Civil Lines'],
  },
  {
    label: 'Ajit Road',
    locality: 'Ajit Road',
    ...LOCALITY_COORDS['Ajit Road'],
  },
  {
    label: 'GT Road / Tinkoni',
    locality: 'GT Road / Tinkoni',
    ...LOCALITY_COORDS['GT Road / Tinkoni'],
  },
];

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
  fullHeight?: boolean;
  largePin?: boolean;
  externalCenter?: { lat: number; lng: number; nonce: number } | null;
  onPinResolved: (result: DoorstepPinResult) => void;
  onCoordsChange?: (lat: number, lng: number) => void;
  onUserDragPin?: (lat: number, lng: number) => void;
  onExpandMap?: () => void;
}

type MapLayerMode = 'satellite' | 'standard';

export const LeafletDoorstepPicker: React.FC<LeafletDoorstepPickerProps> = ({
  initialLat,
  initialLng,
  isOpen = true,
  autoDetectOnMount = false,
  heightClassName = 'h-52',
  fullHeight = false,
  largePin = false,
  externalCenter,
  onPinResolved,
  onCoordsChange,
  onUserDragPin,
  onExpandMap,
}) => {
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapInstanceRef = useRef<L.Map | null>(null);
  const satelliteBaseLayerRef = useRef<L.TileLayer | null>(null);
  const satelliteLabelsLayerRef = useRef<L.TileLayer | null>(null);
  const standardLayerRef = useRef<L.TileLayer | null>(null);
  const debounceTimerRef = useRef<number | null>(null);
  const skipResetTimerRef = useRef<number | null>(null);
  const geocodeSeqRef = useRef(0);
  const sourceModeRef = useRef<'gps' | 'manual'>('manual');
  const skipNextMoveEndReverseRef = useRef(false);
  const onPinResolvedRef = useRef(onPinResolved);
  const onCoordsChangeRef = useRef(onCoordsChange);
  const onUserDragPinRef = useRef(onUserDragPin);

  onPinResolvedRef.current = onPinResolved;
  onCoordsChangeRef.current = onCoordsChange;
  onUserDragPinRef.current = onUserDragPin;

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
  const [selectedChipLabel, setSelectedChipLabel] = useState<string | null>(null);

  const handleQuickLocalitySelect = (chip: QuickLocalityChip) => {
    const nextLat = Number(chip.lat.toFixed(6));
    const nextLng = Number(chip.lng.toFixed(6));
    sourceModeRef.current = 'manual';
    setSelectedChipLabel(chip.label);

    if (debounceTimerRef.current) {
      window.clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
    geocodeSeqRef.current += 1;
    setGeocoding(false);

    skipNextMoveEndReverseRef.current = true;
    setCoords({ lat: nextLat, lng: nextLng });
    onCoordsChangeRef.current?.(nextLat, nextLng);

    const map = mapInstanceRef.current;
    if (map) {
      map.flyTo([nextLat, nextLng], 17, {
        animate: true,
        duration: 0.7,
      });
    }

    onPinResolvedRef.current({
      lat: nextLat,
      lng: nextLng,
      label: `${chip.locality}, Bathinda`,
      streetAddress: `${chip.locality}, Bathinda, Punjab 151001`,
      locality: chip.locality,
      mapsLink: `https://www.google.com/maps?q=${nextLat},${nextLng}`,
      source: 'manual',
    });

    if (skipResetTimerRef.current) {
      window.clearTimeout(skipResetTimerRef.current);
    }
    skipResetTimerRef.current = window.setTimeout(() => {
      skipNextMoveEndReverseRef.current = false;
    }, 850);
  };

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
    setSelectedChipLabel(null);
    try {
      const live = await getCurrentGPSPosition();
      sourceModeRef.current = 'gps';
      skipNextMoveEndReverseRef.current = false;
      setCoords(live);
      onCoordsChangeRef.current?.(live.lat, live.lng);

      const map = mapInstanceRef.current;
      if (map) {
        map.setView([live.lat, live.lng], 17, { animate: true });
      }
      await resolveCoordinates(live.lat, live.lng, 'gps');
    } catch {
      setGpsNotice(
        'GPS is off—tap your Bathinda area below or drag the pin to your gate.'
      );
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

    mapInstanceRef.current = map;

    map.on('dragstart', () => {
      skipNextMoveEndReverseRef.current = false;
      if (skipResetTimerRef.current) {
        window.clearTimeout(skipResetTimerRef.current);
        skipResetTimerRef.current = null;
      }
      sourceModeRef.current = 'manual';
      setIsDragging(true);
      const center = map.getCenter();
      const dragLat = Number(center.lat.toFixed(6));
      const dragLng = Number(center.lng.toFixed(6));
      onUserDragPinRef.current?.(dragLat, dragLng);
    });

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
      if (skipResetTimerRef.current) window.clearTimeout(skipResetTimerRef.current);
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
    const map = mapInstanceRef.current;
    sourceModeRef.current = 'manual';
    skipNextMoveEndReverseRef.current = true;
    setCoords({
      lat: Number(externalCenter.lat.toFixed(6)),
      lng: Number(externalCenter.lng.toFixed(6)),
    });
    map.setView([externalCenter.lat, externalCenter.lng], 17, {
      animate: true,
    });
    if (skipResetTimerRef.current) {
      window.clearTimeout(skipResetTimerRef.current);
    }
    skipResetTimerRef.current = window.setTimeout(() => {
      skipNextMoveEndReverseRef.current = false;
    }, 650);
  }, [externalCenter?.nonce]);

  return (
    <div className={fullHeight ? 'h-full flex flex-col gap-2' : 'space-y-2'}>
      {!fullHeight && (
        <div className="flex items-center justify-between gap-2">
          <p className="text-[11px] font-semibold text-neutral-600">
            Drag the satellite map to center the red pin on your front gate or rooftop
          </p>
        </div>
      )}

      <div
        className={`relative w-full ${
          fullHeight ? 'flex-1 min-h-0 rounded-none border-y' : `${heightClassName} rounded-2xl border`
        } overflow-hidden border-neutral-200 bg-neutral-900 shadow-inner`}
        onPointerDown={(e) => e.stopPropagation()}
      >
        <div ref={mapContainerRef} className="w-full h-full z-0" />

        {/* Fixed Center Doorstep Pin */}
        <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center">
          <div className="relative flex flex-col items-center -translate-y-1/2">
            {largePin && (
              <div className="mb-1.5 rounded-lg bg-[#1C1C1C] text-white px-2.5 py-1 text-[11px] font-bold shadow-lg whitespace-nowrap">
                Your order will be delivered here
              </div>
            )}
            <div
              className={`${
                largePin ? 'w-13 h-13 border-[3px]' : 'w-10 h-10 border-2'
              } rounded-full bg-[#E23744] text-white shadow-xl border-white flex items-center justify-center transition-transform duration-150 ${
                isDragging ? '-translate-y-2 scale-110' : 'translate-y-0 scale-100'
              }`}
            >
              <MapPin
                className={`${largePin ? 'w-7 h-7' : 'w-5 h-5'} fill-white/25`}
              />
            </div>
            <div
              className={`${largePin ? 'w-1 h-4' : 'w-0.5 h-3'} bg-[#E23744] shadow-sm`}
            />
            <div
              className={`${
                largePin ? 'w-3.5 h-3.5' : 'w-2.5 h-2.5'
              } rounded-full bg-[#E23744] ring-2 ring-white shadow-md transition-transform duration-150 ${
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

        {/* Custom Zoom +/- Buttons (Right Edge) */}
        <div className="absolute top-14 right-2.5 z-20 flex flex-col rounded-xl bg-white/95 backdrop-blur-sm border border-neutral-200 shadow-md overflow-hidden">
          <button
            type="button"
            onClick={() => mapInstanceRef.current?.zoomIn()}
            aria-label="Zoom in map"
            className="w-8 h-8 flex items-center justify-center text-[#1C1C1C] hover:bg-neutral-100 active:scale-95 border-b border-neutral-200"
          >
            <Plus className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => mapInstanceRef.current?.zoomOut()}
            aria-label="Zoom out map"
            className="w-8 h-8 flex items-center justify-center text-[#1C1C1C] hover:bg-neutral-100 active:scale-95"
          >
            <Minus className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Live Pin Coordinates Readout (Bottom-Left) */}
        <div className="pointer-events-none absolute bottom-2.5 left-2.5 z-20 rounded-lg bg-[#1C1C1C]/85 text-white px-2.5 py-1 text-[10px] font-mono tabular-nums backdrop-blur-xs">
          {geocoding
            ? 'Finding street...'
            : `${coords.lat.toFixed(5)}, ${coords.lng.toFixed(5)}`}
        </div>

        {/* Expand Map to Adjust Pin Button (Bottom-Right) */}
        {onExpandMap && (
          <button
            type="button"
            onClick={onExpandMap}
            className="absolute bottom-2.5 right-2.5 z-20 min-h-[34px] px-2.5 py-1.5 rounded-xl bg-white/95 backdrop-blur-sm border border-neutral-200 shadow-md text-[11px] font-bold text-[#1C1C1C] inline-flex items-center gap-1.5 active:scale-95 transition-transform"
          >
            <Maximize2 className="w-3.5 h-3.5 text-[#E23744] shrink-0" />
            <span className="whitespace-nowrap">Expand Map to Adjust Pin</span>
          </button>
        )}
      </div>

      {gpsNotice && (
        <div
          className={`bg-neutral-100 border border-neutral-200/80 rounded-xl px-3 py-2.5 space-y-2 ${
            fullHeight ? 'mx-3' : ''
          }`}
        >
          <p className="text-[11px] font-medium text-neutral-600 leading-snug">
            {gpsNotice}
          </p>
          <div
            role="group"
            aria-label="Quick Bathinda locality shortcuts"
            className="flex flex-wrap gap-1.5"
          >
            {QUICK_LOCALITY_CHIPS.map((chip) => {
              const isSelected = selectedChipLabel === chip.label;
              return (
                <button
                  key={chip.label}
                  type="button"
                  onClick={() => handleQuickLocalitySelect(chip)}
                  className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-semibold transition-all active:scale-95 ${
                    isSelected
                      ? 'bg-[#E23744] border-[#E23744] text-white shadow-xs'
                      : 'bg-white border-neutral-200 text-neutral-700 hover:border-[#E23744]/50 hover:text-[#E23744]'
                  }`}
                >
                  <MapPin className="w-3 h-3 shrink-0" />
                  <span className="whitespace-nowrap">{chip.label}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};

