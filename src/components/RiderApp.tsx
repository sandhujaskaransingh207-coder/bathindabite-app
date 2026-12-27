import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  BellRing,
  Bike,
  CheckCircle2,
  Clock,
  KeyRound,
  MapPin,
  Navigation,
  Phone,
  RefreshCw,
  ShieldCheck,
  Store,
} from 'lucide-react';
import { triggerHaptic } from '../lib/haptics';
import { BATHINDA_CENTER, LOCALITY_COORDS } from '../lib/location';
import {
  fetchRiderOrders,
  riderAcceptReadyOrder,
  riderUpdateDeliveryStatus,
  subscribeToAllOrders,
} from '../lib/supabase';
import { Order, PortalMode, Restaurant } from '../types';

interface RiderAppProps {
  restaurants: Restaurant[];
  onSwitchPortal: (mode: PortalMode) => void;
}

interface RiderIdentity {
  id: string;
  name: string;
  phone: string;
}

const RIDER_PROFILE_KEY = 'bathindabite_rider_profile_v1';

const DEFAULT_RIDERS: RiderIdentity[] = [
  { id: 'rider-harpreet-1', name: 'Harpreet Singh', phone: '+919876543210' },
  { id: 'rider-gurpreet-2', name: 'Gurpreet Gill', phone: '+919814011223' },
];

function loadSavedRider(): RiderIdentity {
  try {
    const raw = localStorage.getItem(RIDER_PROFILE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as RiderIdentity;
      if (parsed?.id && parsed?.name) return parsed;
    }
  } catch {
    // ignore storage errors
  }
  return DEFAULT_RIDERS[0];
}

function normalizeStatus(status?: string | null): string {
  return String(status || '')
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, '_');
}

function formatClock(iso?: string | null): string {
  if (!iso) return '';
  try {
    return new Date(iso).toLocaleTimeString('en-IN', {
      hour: 'numeric',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}

export const RiderApp: React.FC<RiderAppProps> = ({
  restaurants,
  onSwitchPortal,
}) => {
  const [rider, setRider] = useState<RiderIdentity>(() => loadSavedRider());
  const [orders, setOrders] = useState<Order[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyOrderId, setBusyOrderId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    try {
      localStorage.setItem(RIDER_PROFILE_KEY, JSON.stringify(rider));
    } catch {
      // ignore storage errors
    }
  }, [rider]);

  const restaurantLookup = useMemo(() => {
    const map = new Map<string, Restaurant>();
    restaurants.forEach((r) => {
      map.set(r.id, r);
      if (r.restaurant_id) map.set(r.restaurant_id, r);
    });
    return map;
  }, [restaurants]);

  const loadOrders = useCallback(async () => {
    const list = await fetchRiderOrders(rider.id);
    setOrders(list);
    setLoading(false);
  }, [rider.id]);

  useEffect(() => {
    setLoading(true);
    void loadOrders();
  }, [loadOrders]);

  // Real-time subscription + 5s polling for READY_FOR_PICKUP alerts and PIN handovers
  useEffect(() => {
    const unsubscribe = subscribeToAllOrders(() => {
      void loadOrders();
    });
    const timer = window.setInterval(() => {
      void loadOrders();
    }, 5000);
    return () => {
      unsubscribe();
      window.clearInterval(timer);
    };
  }, [loadOrders]);

  const { readyAlerts, myActiveOrders, completedOrders } = useMemo(() => {
    const alerts: Order[] = [];
    const active: Order[] = [];
    const done: Order[] = [];

    for (const order of orders) {
      const norm = normalizeStatus(order.status);
      if (norm === 'delivered' || norm === 'completed') {
        done.push(order);
      } else if ((norm === 'ready' || norm === 'ready_for_pickup') && !order.rider_id) {
        alerts.push(order);
      } else {
        active.push(order);
      }
    }

    return { readyAlerts: alerts, myActiveOrders: active, completedOrders: done };
  }, [orders]);

  const getRestaurantPickupInfo = (order: Order) => {
    const restMeta = restaurantLookup.get(order.restaurant_id);
    const pickupAddress =
      order.restaurant_address ||
      (restMeta?.locality ? `${restMeta.locality}, Bathinda` : 'Bathinda');
    const restLat = order.restaurant_lat ?? restMeta?.latitude ?? null;
    const restLng = order.restaurant_lng ?? restMeta?.longitude ?? null;

    const mapsDirectionsUrl =
      restLat != null && restLng != null
        ? `https://www.google.com/maps/dir/?api=1&destination=${restLat},${restLng}`
        : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
            `${order.restaurant_name} ${pickupAddress}`
          )}`;

    return { pickupAddress, restLat, restLng, mapsDirectionsUrl };
  };

  const getCustomerDropInfo = (order: Order) => {
    const fallback = LOCALITY_COORDS[order.locality] || BATHINDA_CENTER;
    const exactLat = order.delivery_lat ?? order.latitude ?? null;
    const exactLng = order.delivery_lng ?? order.longitude ?? null;
    const custLat = exactLat ?? fallback.lat;
    const custLng = exactLng ?? fallback.lng;
    const mapsDirectionsUrl =
      exactLat != null && exactLng != null
        ? `https://www.google.com/maps/dir/?api=1&destination=${exactLat},${exactLng}`
        : order.maps_link ||
          `https://www.google.com/maps/dir/?api=1&destination=${custLat},${custLng}`;
    return { custLat, custLng, mapsDirectionsUrl };
  };

  const handleAcceptPickup = async (order: Order) => {
    triggerHaptic(20);
    setBusyOrderId(order.id);
    setErrorMsg(null);
    const { restLat, restLng } = getRestaurantPickupInfo(order);
    const res = await riderAcceptReadyOrder(order, {
      id: rider.id,
      name: rider.name,
      phone: rider.phone,
      lat: restLat != null ? Number((restLat - 0.004).toFixed(6)) : undefined,
      lng: restLng != null ? Number((restLng + 0.004).toFixed(6)) : undefined,
    });
    if (!res.ok) {
      setErrorMsg(res.error || 'Could not accept pickup.');
    } else {
      await loadOrders();
    }
    setBusyOrderId(null);
  };

  const handleUpdateDelivery = async (
    order: Order,
    nextStatus: 'Arriving_Nearby' | 'Delivered'
  ) => {
    triggerHaptic(20);
    setBusyOrderId(order.id);
    setErrorMsg(null);
    const { custLat, custLng } = getCustomerDropInfo(order);
    const res = await riderUpdateDeliveryStatus(order, nextStatus, {
      lat:
        nextStatus === 'Delivered'
          ? custLat
          : Number((custLat - 0.0015).toFixed(6)),
      lng:
        nextStatus === 'Delivered'
          ? custLng
          : Number((custLng + 0.0015).toFixed(6)),
    });
    if (!res.ok) {
      setErrorMsg(res.error || 'Unable to update delivery status.');
    } else {
      await loadOrders();
    }
    setBusyOrderId(null);
  };

  return (
    <div className="min-h-screen pb-16 bg-[#F4F5F7]">
      {/* Dark Rider Partner Header */}
      <header className="sticky top-0 z-30 bg-[#111315] text-white px-4 pt-3.5 pb-3.5 shadow-md space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={() => onSwitchPortal('customer')}
              aria-label="Back to Customer App"
              className="w-9 h-9 rounded-full bg-white/10 hover:bg-white/15 flex items-center justify-center shrink-0 active:scale-95 transition-transform"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <div className="min-w-0">
              <h1 className="font-display text-base font-extrabold truncate flex items-center gap-1.5">
                <Bike className="w-4 h-4 text-[#1BA672] shrink-0" />
                <span>Rider App</span>
                <span className="inline-flex items-center gap-1 rounded-full bg-[#1BA672]/20 border border-[#1BA672]/40 px-2 py-0.5 text-[10px] font-bold text-[#4ADE80]">
                  <span className="w-1.5 h-1.5 rounded-full bg-[#4ADE80] animate-pulse" />
                  Online
                </span>
              </h1>
              <p className="text-[11px] text-white/65 truncate">
                Alerts trigger only when kitchen marks Ready
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => onSwitchPortal('restaurant')}
              className="px-2.5 py-1.5 rounded-xl bg-[#FF5200] text-white text-[11px] font-extrabold inline-flex items-center gap-1 active:scale-95 transition-transform"
            >
              <Store className="w-3.5 h-3.5" />
              <span>Restaurant</span>
            </button>
            <button
              type="button"
              onClick={() => void loadOrders()}
              aria-label="Refresh rider alerts"
              className="w-8 h-8 rounded-xl bg-white/10 hover:bg-white/15 flex items-center justify-center"
            >
              <RefreshCw className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Active Rider Identity */}
        <select
          aria-label="Active rider profile"
          value={rider.id}
          onChange={(e) => {
            const match = DEFAULT_RIDERS.find((r) => r.id === e.target.value);
            if (match) setRider(match);
          }}
          className="w-full min-h-[38px] rounded-xl bg-white/10 border border-white/15 px-3 text-xs font-bold text-white focus:outline-none focus:border-[#1BA672]"
        >
          {DEFAULT_RIDERS.map((r) => (
            <option key={r.id} value={r.id} className="text-[#1C1C1C]">
              Rider: {r.name} ({r.phone})
            </option>
          ))}
        </select>
      </header>

      <div className="p-4 space-y-5">
        {errorMsg && (
          <div className="rounded-xl bg-[#E23744]/10 border border-[#E23744]/25 px-3.5 py-2.5 text-xs font-bold text-[#E23744]">
            {errorMsg}
          </div>
        )}

        {/* Section 1: Ready Pickup Alerts */}
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-sm font-extrabold text-[#1C1C1C] flex items-center gap-1.5">
              <BellRing className="w-4 h-4 text-[#FF5200]" />
              <span>Ready Pickup Alerts ({readyAlerts.length})</span>
            </h2>
            <span className="text-[11px] font-semibold text-neutral-500">
              READY_FOR_PICKUP only
            </span>
          </div>

          {loading ? (
            <div className="rounded-2xl bg-white p-4 shadow-xs space-y-3 animate-pulse">
              <div className="h-4 w-2/3 bg-neutral-200 rounded" />
              <div className="h-12 w-full bg-neutral-100 rounded-xl" />
            </div>
          ) : readyAlerts.length === 0 ? (
            <div className="rounded-2xl bg-white p-6 text-center shadow-xs border border-neutral-200/70 space-y-1.5">
              <BellRing className="w-7 h-7 text-neutral-300 mx-auto" />
              <p className="text-xs font-bold text-[#1C1C1C]">No ready pickup alerts right now</p>
              <p className="text-[11px] text-neutral-500 leading-relaxed">
                Pending &amp; preparing orders remain hidden until the restaurant owner clicks Mark Ready.
              </p>
            </div>
          ) : (
            readyAlerts.map((order) => {
              const displayId = order.order_id || `#${order.id.slice(0, 8).toUpperCase()}`;
              const { pickupAddress, mapsDirectionsUrl } = getRestaurantPickupInfo(order);
              const isBusy = busyOrderId === order.id;

              return (
                <article
                  key={`alert-${order.id}`}
                  className="rounded-2xl bg-white p-4 shadow-sm border-2 border-[#FF5200]/40 space-y-3"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 rounded-lg bg-[#FF5200]/10 border border-[#FF5200]/25 px-2.5 py-1 text-[11px] font-extrabold text-[#FF5200]">
                      <span className="w-1.5 h-1.5 rounded-full bg-[#FF5200] animate-ping" />
                      Food Ready for Pickup
                    </span>
                    <span className="text-[11px] font-bold text-neutral-500 tabular-nums">
                      {displayId}
                    </span>
                  </div>

                  <div className="space-y-1">
                    <h3 className="font-display text-base font-extrabold text-[#1C1C1C]">
                      {order.restaurant_name}
                    </h3>
                    <p className="text-xs font-semibold text-neutral-600 flex items-start gap-1.5">
                      <MapPin className="w-3.5 h-3.5 text-[#E23744] shrink-0 mt-0.5" />
                      <span>Pickup: {pickupAddress}</span>
                    </p>
                    <p className="text-xs text-neutral-500 pl-5">
                      Drop: {order.locality} · {order.items_json.length} items · Earning ₹
                      {(order.rider_payout ?? order.delivery_fee) + (order.delivery_tip ?? 0)}
                    </p>
                  </div>

                  <div className="grid grid-cols-2 gap-2.5 pt-1">
                    <a
                      href={mapsDirectionsUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="min-h-[44px] rounded-xl border border-neutral-300 text-[#1C1C1C] text-xs font-extrabold flex items-center justify-center gap-1.5 hover:bg-neutral-50 active:scale-[0.98] transition-transform"
                    >
                      <Navigation className="w-3.5 h-3.5 text-[#E23744]" />
                      <span>Navigate</span>
                    </a>
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleAcceptPickup(order)}
                      className="min-h-[44px] rounded-xl bg-[#1BA672] text-white text-xs font-extrabold flex items-center justify-center gap-1.5 shadow-sm active:scale-[0.98] transition-transform disabled:opacity-60"
                    >
                      <CheckCircle2 className="w-4 h-4" />
                      <span>{isBusy ? 'Accepting...' : 'Accept Pickup'}</span>
                    </button>
                  </div>
                </article>
              );
            })
          )}
        </section>

        {/* Section 2: My Active Pickups & Deliveries */}
        {myActiveOrders.length > 0 && (
          <section className="space-y-3">
            <h2 className="font-display text-sm font-extrabold text-[#1C1C1C]">
              Active Pickups &amp; Deliveries ({myActiveOrders.length})
            </h2>

            {myActiveOrders.map((order) => {
              const norm = normalizeStatus(order.status);
              const displayId = order.order_id || `#${order.id.slice(0, 8).toUpperCase()}`;
              const isAwaitingHandover = norm === 'ready' || norm === 'ready_for_pickup';
              const isArriving = norm === 'arriving_nearby';
              const isBusy = busyOrderId === order.id;

              const { pickupAddress, mapsDirectionsUrl: restMapsUrl } =
                getRestaurantPickupInfo(order);
              const { mapsDirectionsUrl: custMapsUrl } = getCustomerDropInfo(order);

              return (
                <article
                  key={`active-${order.id}`}
                  className="rounded-2xl bg-white p-4 shadow-sm border border-[#1BA672]/30 space-y-3.5"
                >
                  <div className="flex items-start justify-between gap-2 pb-2.5 border-b border-neutral-100">
                    <div className="min-w-0">
                      <span className="text-[11px] font-extrabold text-neutral-500 uppercase tabular-nums">
                        {displayId}
                      </span>
                      <h3 className="font-display text-base font-extrabold text-[#1C1C1C] truncate">
                        {order.restaurant_name}
                      </h3>
                    </div>
                    <span
                      className={`rounded-lg px-2.5 py-1 text-[11px] font-extrabold shrink-0 ${
                        isAwaitingHandover
                          ? 'bg-teal-50 text-teal-700 border border-teal-200'
                          : 'bg-[#24963F]/10 text-[#24963F] border border-[#24963F]/25'
                      }`}
                    >
                      {isAwaitingHandover
                        ? 'Collect at Kitchen'
                        : isArriving
                          ? 'Arriving Nearby'
                          : 'Out for Delivery'}
                    </span>
                  </div>

                  {isAwaitingHandover ? (
                    <>
                      {/* Pickup Address + Navigate to Restaurant */}
                      <div className="rounded-xl bg-[#F4F5F7] p-3 space-y-2.5">
                        <div className="flex items-start gap-2 text-xs">
                          <Store className="w-4 h-4 text-[#FF5200] shrink-0 mt-0.5" />
                          <div className="min-w-0">
                            <p className="font-bold text-[#1C1C1C]">{order.restaurant_name}</p>
                            <p className="text-neutral-600">{pickupAddress}</p>
                          </div>
                        </div>
                        <a
                          href={restMapsUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="w-full min-h-[42px] rounded-xl bg-[#111315] text-white text-xs font-extrabold flex items-center justify-center gap-2 active:scale-[0.98] transition-transform"
                        >
                          <Navigation className="w-4 h-4 text-[#FF5200]" />
                          <span>Navigate to Restaurant</span>
                        </a>
                      </div>

                      {/* Prominent 4-Digit Pickup PIN for Restaurant Owner Verification */}
                      <div className="rounded-2xl bg-[#111315] text-white p-4 text-center space-y-1.5 shadow-sm">
                        <p className="text-[11px] font-bold uppercase tracking-wider text-white/70 inline-flex items-center gap-1.5">
                          <KeyRound className="w-3.5 h-3.5 text-[#4ADE80]" />
                          <span>Pickup PIN</span>
                        </p>
                        <p className="font-mono text-3xl font-black tracking-[0.35em] text-[#4ADE80] tabular-nums pl-2">
                          {order.pickup_pin || '----'}
                        </p>
                        <p className="text-[11px] text-white/75">
                          Tell this 4-digit PIN to the restaurant owner when collecting the food
                        </p>
                      </div>

                      <div className="rounded-xl bg-amber-50 border border-amber-200 px-3 py-2 text-[11px] font-semibold text-amber-800 text-center">
                        Waiting for restaurant owner to verify PIN &amp; click Hand Over to Rider
                      </div>
                    </>
                  ) : (
                    <>
                      {/* Handed Over -> Deliver to Customer */}
                      <div className="rounded-xl bg-[#F4F5F7] p-3 space-y-2 text-xs">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-extrabold text-[#1C1C1C]">
                            Deliver to: {order.customer_name}
                          </span>
                          <span className="font-bold text-[#E23744] tabular-nums">
                            {String(order.payment_method || '').toLowerCase() === 'cod'
                              ? `Collect ₹${order.grand_total} COD`
                              : 'Paid Online'}
                          </span>
                        </div>
                        <p className="text-neutral-700 leading-relaxed">
                          {order.delivery_address} ({order.locality})
                        </p>
                        {order.handed_over_at && (
                          <p className="text-[11px] font-semibold text-[#24963F] inline-flex items-center gap-1 tabular-nums">
                            <Clock className="w-3 h-3" />
                            Collected from kitchen at {formatClock(order.handed_over_at)}
                          </p>
                        )}
                        <div className="grid grid-cols-2 gap-2 pt-1">
                          <a
                            href={custMapsUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="min-h-[40px] rounded-xl bg-[#111315] text-white text-xs font-extrabold flex items-center justify-center gap-1.5"
                          >
                            <Navigation className="w-3.5 h-3.5 text-[#4ADE80]" />
                            <span>Navigate Drop</span>
                          </a>
                          <a
                            href={`tel:${order.customer_phone}`}
                            className="min-h-[40px] rounded-xl border border-neutral-300 bg-white text-[#1C1C1C] text-xs font-extrabold flex items-center justify-center gap-1.5"
                          >
                            <Phone className="w-3.5 h-3.5 text-[#24963F]" />
                            <span>Call Customer</span>
                          </a>
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-2.5">
                        <button
                          type="button"
                          disabled={isBusy || isArriving}
                          onClick={() => void handleUpdateDelivery(order, 'Arriving_Nearby')}
                          className={`min-h-[44px] rounded-xl text-xs font-extrabold flex items-center justify-center gap-1.5 transition-transform ${
                            isArriving
                              ? 'bg-neutral-100 text-neutral-400 border border-neutral-200 cursor-not-allowed'
                              : 'bg-amber-500 text-white shadow-sm active:scale-[0.98]'
                          }`}
                        >
                          <MapPin className="w-3.5 h-3.5" />
                          <span>{isArriving ? 'Marked Nearby' : 'Arriving Nearby'}</span>
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleUpdateDelivery(order, 'Delivered')}
                          className="min-h-[44px] rounded-xl bg-[#1BA672] text-white text-xs font-extrabold flex items-center justify-center gap-1.5 shadow-sm active:scale-[0.98] transition-transform disabled:opacity-60"
                        >
                          <ShieldCheck className="w-4 h-4" />
                          <span>{isBusy ? 'Updating...' : 'Mark Delivered'}</span>
                        </button>
                      </div>
                    </>
                  )}
                </article>
              );
            })}
          </section>
        )}

        {/* Section 3: Recent Completed Deliveries */}
        {completedOrders.length > 0 && (
          <section className="space-y-2.5">
            <h2 className="font-display text-sm font-extrabold text-neutral-600">
              Completed Deliveries ({completedOrders.length})
            </h2>
            <div className="space-y-2">
              {completedOrders.slice(0, 6).map((order) => (
                <div
                  key={`done-${order.id}`}
                  className="rounded-xl bg-white p-3 border border-neutral-200/80 flex items-center justify-between gap-2 text-xs"
                >
                  <div className="min-w-0">
                    <p className="font-bold text-[#1C1C1C] truncate">
                      {order.order_id || `#${order.id.slice(0, 6)}`} · {order.restaurant_name}
                    </p>
                    <p className="text-[11px] text-neutral-500 truncate">
                      Delivered to {order.customer_name} ({order.locality})
                      {order.delivered_at ? ` · ${formatClock(order.delivered_at)}` : ''}
                    </p>
                  </div>
                  <span className="rounded-md bg-[#24963F]/10 text-[#24963F] px-2 py-0.5 text-[11px] font-extrabold shrink-0">
                    Delivered
                  </span>
                </div>
              ))}
            </div>
          </section>
        )}
      </div>
    </div>
  );
};
