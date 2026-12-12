import React, { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { Crosshair } from 'lucide-react';
import { BATHINDA_CENTER } from '../lib/location';

interface LiveOrderTrackingMapProps {
  restaurantName: string;
  restaurantLat?: number | null;
  restaurantLng?: number | null;
  customerLat?: number | null;
  customerLng?: number | null;
  riderLat?: number | null;
  riderLng?: number | null;
  riderName?: string | null;
  statusLabel: string;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function createRestaurantIcon(): L.DivIcon {
  return L.divIcon({
    className: 'bb-map-pin-restaurant',
    iconSize: [38, 44],
    iconAnchor: [19, 40],
    html: `
      <div style="display:flex;flex-direction:column;align-items:center;">
        <div style="width:34px;height:34px;border-radius:9999px;background:#FF5200;color:#fff;border:2.5px solid #fff;box-shadow:0 4px 12px rgba(0,0,0,0.28);display:flex;align-items:center;justify-content:center;">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round">
            <path d="M3 2v7c0 1.1.9 2 2 2h4a2 2 0 0 0 2-2V2"/><path d="M7 2v20"/><path d="M21 15V2v0a5 5 0 0 0-5 5v6c0 1.1.9 2 2 2h3Zm0 0v7"/>
          </svg>
        </div>
        <div style="width:0;height:0;border-left:5px solid transparent;border-right:5px solid transparent;border-top:6px solid #FF5200;margin-top:-1px;"></div>
      </div>
    `,
  });
}

function createCustomerIcon(): L.DivIcon {
  return L.divIcon({
    className: 'bb-map-pin-customer',
    iconSize: [38, 44],
    iconAnchor: [19, 40],
    html: `
      <div style="display:flex;flex-direction:column;align-items:center;">
        <div style="width:34px;height:34px;border-radius:9999px;background:#E23744;color:#fff;border:2.5px solid #fff;box-shadow:0 4px 12px rgba(226,55,68,0.4);display:flex;align-items:center;justify-content:center;">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round">
            <path d="M15 21v-8a1 1 0 0 0-1-1h-4a1 1 0 0 0-1 1v8"/><path d="M3 10a2 2 0 0 1 .709-1.528l7-5.999a2 2 0 0 1 2.582 0l7 5.999A2 2 0 0 1 21 10v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>
          </svg>
        </div>
        <div style="width:0;height:0;border-left:5px solid transparent;border-right:5px solid transparent;border-top:6px solid #E23744;margin-top:-1px;"></div>
      </div>
    `,
  });
}

function createRiderScooterIcon(): L.DivIcon {
  return L.divIcon({
    className: 'bb-map-pin-rider',
    iconSize: [44, 44],
    iconAnchor: [22, 22],
    html: `
      <div style="position:relative;width:44px;height:44px;display:flex;align-items:center;justify-content:center;">
        <span style="position:absolute;inset:2px;border-radius:9999px;background:rgba(36,150,63,0.32);animation:bbRiderPulse 1.6s cubic-bezier(0,0,0.2,1) infinite;"></span>
        <div style="position:relative;width:36px;height:36px;border-radius:9999px;background:#24963F;color:#fff;border:2.5px solid #fff;box-shadow:0 6px 14px rgba(36,150,63,0.45);display:flex;align-items:center;justify-content:center;">
          <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round">
            <circle cx="18.5" cy="17.5" r="3.5"/><circle cx="5.5" cy="17.5" r="3.5"/>
            <circle cx="15" cy="5" r="1"/><path d="M12 17.5V14l-3-3 4-3 2 3h2"/>
          </svg>
        </div>
      </div>
    `,
  });
}

export const LiveOrderTrackingMap: React.FC<LiveOrderTrackingMapProps> = ({
  restaurantName,
  restaurantLat,
  restaurantLng,
  customerLat,
  customerLng,
  riderLat,
  riderLng,
  riderName,
  statusLabel,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const restMarkerRef = useRef<L.Marker | null>(null);
  const custMarkerRef = useRef<L.Marker | null>(null);
  const riderMarkerRef = useRef<L.Marker | null>(null);
  const routeLineRef = useRef<L.Polyline | null>(null);
  const animFrameRef = useRef<number | null>(null);
  const hasFittedRef = useRef(false);
  const userInteractedRef = useRef(false);
  const [hasMovedMap, setHasMovedMap] = useState(false);

  const safeCustLat = customerLat ?? BATHINDA_CENTER.lat;
  const safeCustLng = customerLng ?? BATHINDA_CENTER.lng;
  const safeRestLat = restaurantLat ?? safeCustLat + 0.012;
  const safeRestLng = restaurantLng ?? safeCustLng - 0.012;
  const hasRiderCoords =
    riderLat != null &&
    riderLng != null &&
    Number.isFinite(riderLat) &&
    Number.isFinite(riderLng);

  const fitAllPoints = (animate = true) => {
    const map = mapRef.current;
    if (!map) return;

    const points: [number, number][] = [
      [safeRestLat, safeRestLng],
      [safeCustLat, safeCustLng],
    ];
    if (hasRiderCoords && riderLat != null && riderLng != null) {
      points.push([riderLat, riderLng]);
    }

    const bounds = L.latLngBounds(points);
    map.fitBounds(bounds, {
      padding: [42, 42],
      maxZoom: 16,
      animate,
    });
  };

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const map = L.map(container, {
      center: [safeCustLat, safeCustLng],
      zoom: 14,
      maxZoom: 19,
      zoomControl: false,
      attributionControl: false,
    });

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
    }).addTo(map);

    L.control.zoom({ position: 'bottomright' }).addTo(map);

    map.on('dragstart zoomstart', () => {
      userInteractedRef.current = true;
      setHasMovedMap(true);
    });

    mapRef.current = map;
    hasFittedRef.current = false;

    const t1 = window.setTimeout(() => map.invalidateSize(), 60);
    const t2 = window.setTimeout(() => map.invalidateSize(), 260);

    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(() => {
        map.invalidateSize();
      });
      observer.observe(container);
    }

    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
      observer?.disconnect();
      if (animFrameRef.current) cancelAnimationFrame(animFrameRef.current);
      map.remove();
      mapRef.current = null;
      restMarkerRef.current = null;
      custMarkerRef.current = null;
      riderMarkerRef.current = null;
      routeLineRef.current = null;
    };
  }, []);

  // Update Restaurant & Customer pins and dashed route line
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const safeRestTitle = escapeHtml(restaurantName || 'Restaurant');

    if (!restMarkerRef.current) {
      restMarkerRef.current = L.marker([safeRestLat, safeRestLng], {
        icon: createRestaurantIcon(),
      })
        .bindTooltip(safeRestTitle, { direction: 'top', offset: [0, -34] })
        .addTo(map);
    } else {
      restMarkerRef.current.setLatLng([safeRestLat, safeRestLng]);
    }

    if (!custMarkerRef.current) {
      custMarkerRef.current = L.marker([safeCustLat, safeCustLng], {
        icon: createCustomerIcon(),
      })
        .bindTooltip('Delivery Location', { direction: 'top', offset: [0, -34] })
        .addTo(map);
    } else {
      custMarkerRef.current.setLatLng([safeCustLat, safeCustLng]);
    }

    const linePoints: [number, number][] = hasRiderCoords
      ? [
          [safeRestLat, safeRestLng],
          [riderLat as number, riderLng as number],
          [safeCustLat, safeCustLng],
        ]
      : [
          [safeRestLat, safeRestLng],
          [safeCustLat, safeCustLng],
        ];

    if (!routeLineRef.current) {
      routeLineRef.current = L.polyline(linePoints, {
        color: '#1C1C1C',
        weight: 3,
        opacity: 0.55,
        dashArray: '6, 8',
      }).addTo(map);
    } else {
      routeLineRef.current.setLatLngs(linePoints);
    }

    if (!hasFittedRef.current) {
      hasFittedRef.current = true;
      fitAllPoints(false);
    }
  }, [safeRestLat, safeRestLng, safeCustLat, safeCustLng, restaurantName, hasRiderCoords]);

  // Smoothly animate Rider scooter marker whenever realtime coordinates update
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (!hasRiderCoords || riderLat == null || riderLng == null) {
      if (riderMarkerRef.current) {
        riderMarkerRef.current.remove();
        riderMarkerRef.current = null;
      }
      return;
    }

    const targetLat = riderLat;
    const targetLng = riderLng;
    const safeRiderLabel = escapeHtml(riderName ? `${riderName} (Rider)` : 'Rider on the way');

    if (!riderMarkerRef.current) {
      riderMarkerRef.current = L.marker([targetLat, targetLng], {
        icon: createRiderScooterIcon(),
        zIndexOffset: 500,
      })
        .bindTooltip(safeRiderLabel, { direction: 'top', offset: [0, -18] })
        .addTo(map);

      if (!userInteractedRef.current) {
        fitAllPoints(true);
      }
      return;
    }

    if (animFrameRef.current) {
      cancelAnimationFrame(animFrameRef.current);
    }

    const startLatLng = riderMarkerRef.current.getLatLng();
    const startLat = startLatLng.lat;
    const startLng = startLatLng.lng;
    const durationMs = 900;
    const startTime = performance.now();

    const step = (now: number) => {
      const elapsed = now - startTime;
      const t = Math.min(1, elapsed / durationMs);
      const eased = 1 - Math.pow(1 - t, 3);

      const currentLat = startLat + (targetLat - startLat) * eased;
      const currentLng = startLng + (targetLng - startLng) * eased;

      riderMarkerRef.current?.setLatLng([currentLat, currentLng]);
      routeLineRef.current?.setLatLngs([
        [safeRestLat, safeRestLng],
        [currentLat, currentLng],
        [safeCustLat, safeCustLng],
      ]);

      if (t < 1) {
        animFrameRef.current = requestAnimationFrame(step);
      } else {
        animFrameRef.current = null;
      }
    };

    animFrameRef.current = requestAnimationFrame(step);

    if (!userInteractedRef.current) {
      fitAllPoints(true);
    }
  }, [riderLat, riderLng, hasRiderCoords, riderName, safeRestLat, safeRestLng, safeCustLat, safeCustLng]);

  return (
    <div className="space-y-2">
      <div
        className="relative w-full h-56 rounded-2xl overflow-hidden border border-neutral-200 bg-neutral-100 shadow-inner"
        onPointerDown={(e) => e.stopPropagation()}
      >
        <div ref={containerRef} className="w-full h-full z-0" />

        {/* Live Status Pill Overlay */}
        <div className="pointer-events-none absolute top-2.5 left-2.5 z-10 inline-flex items-center gap-1.5 rounded-xl bg-white/95 backdrop-blur-sm border border-neutral-200 px-2.5 py-1.5 shadow-sm">
          <span className="w-2 h-2 rounded-full bg-[#24963F] animate-pulse" />
          <span className="text-[11px] font-extrabold text-[#1C1C1C]">
            {hasRiderCoords ? statusLabel : `${statusLabel} · Waiting for rider GPS`}
          </span>
        </div>

        {/* Re-center Button */}
        {hasMovedMap && (
          <button
            type="button"
            onClick={() => {
              userInteractedRef.current = false;
              setHasMovedMap(false);
              fitAllPoints(true);
            }}
            aria-label="Re-center tracking map"
            className="absolute top-2.5 right-2.5 z-10 min-h-[34px] px-2.5 py-1 rounded-xl bg-white/95 backdrop-blur-sm border border-neutral-200 shadow-sm text-[11px] font-bold text-[#E23744] inline-flex items-center gap-1 active:scale-95 transition-transform"
          >
            <Crosshair className="w-3.5 h-3.5" />
            <span>Re-center</span>
          </button>
        )}

        {/* Map Pin Legend */}
        <div className="pointer-events-none absolute bottom-2.5 left-2.5 z-10 flex items-center gap-2.5 rounded-xl bg-white/95 backdrop-blur-sm border border-neutral-200 px-2.5 py-1 text-[10px] font-bold text-neutral-700 shadow-sm">
          <span className="inline-flex items-center gap-1">
            <span className="w-2 h-2 rounded-full bg-[#FF5200]" />
            Kitchen
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="w-2 h-2 rounded-full bg-[#24963F]" />
            Rider
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="w-2 h-2 rounded-full bg-[#E23744]" />
            You
          </span>
        </div>
      </div>
    </div>
  );
};
