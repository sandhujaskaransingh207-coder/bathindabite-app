import React, { lazy, Suspense, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Bike,
  CheckCircle2,
  ChefHat,
  Clock,
  ExternalLink,
  Navigation,
  Phone,
  RotateCcw,
  ShoppingBag,
  XCircle,
} from 'lucide-react';
import { triggerHaptic } from '../lib/haptics';
import {
  BATHINDA_CENTER,
  calculateHaversineKm,
  LOCALITY_COORDS,
} from '../lib/location';
import {
  fetchOrdersByPhone,
  fetchRestaurantCoordsById,
  isSupabaseConfigured,
  subscribeToCustomerOrders,
  subscribeToOrderById,
  updateLocalDemoOrderPatch,
  updateLocalDemoOrderStatus,
} from '../lib/supabase';
import { Order, OrderStatus, PendingBufferOrder, Restaurant } from '../types';
import { VegBadge } from './VegBadge';

const LiveOrderTrackingMap = lazy(() =>
  import('./LiveOrderTrackingMap').then((m) => ({
    default: m.LiveOrderTrackingMap,
  }))
);

interface OrdersScreenProps {
  customerPhone: string;
  restaurants?: Restaurant[];
  pendingBufferOrder: PendingBufferOrder | null;
  confirmedOrder?: Order | null;
  bufferSecondsLeft: number;
  dispatchingBuffer: boolean;
  dispatchError: { message: string; details?: string } | null;
  cancelledBufferOrder: PendingBufferOrder | null;
  onCancelBufferOrder: () => void;
  onRetryBufferDispatch: () => void;
  onBrowseHome: () => void;
}

const LIVE_MAP_STATUSES = new Set([
  'accepted',
  'preparing',
  'ready',
  'ready_for_pickup',
  'picked_up',
  'out_for_delivery',
]);

const TERMINAL_STATUSES = new Set(['delivered', 'completed', 'cancelled']);

function normalizeStatus(status?: string | null): string {
  return String(status || '')
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, '_');
}

function getStatusDisplayInfo(normStatus: string): {
  headline: string;
  badgeText: string;
  stepIdx: number;
} {
  switch (normStatus) {
    case 'accepted':
      return {
        headline: 'Restaurant accepted your order',
        badgeText: 'Accepted',
        stepIdx: 1,
      };
    case 'preparing':
      return {
        headline: 'Kitchen is preparing your meal',
        badgeText: 'Preparing',
        stepIdx: 1,
      };
    case 'ready':
    case 'ready_for_pickup':
      return {
        headline: 'Order packed & awaiting rider pickup',
        badgeText: 'Ready for Pickup',
        stepIdx: 1,
      };
    case 'picked_up':
      return {
        headline: 'Rider picked up your order',
        badgeText: 'Picked Up',
        stepIdx: 2,
      };
    case 'out_for_delivery':
      return {
        headline: 'Rider is out for delivery near you',
        badgeText: 'Out for Delivery',
        stepIdx: 2,
      };
    case 'delivered':
    case 'completed':
      return {
        headline: 'Order delivered — enjoy your meal!',
        badgeText: 'Delivered',
        stepIdx: 3,
      };
    case 'cancelled':
      return {
        headline: 'Order cancelled',
        badgeText: 'Cancelled',
        stepIdx: 0,
      };
    default:
      return {
        headline: 'Waiting for restaurant confirmation...',
        badgeText: 'Pending',
        stepIdx: 0,
      };
  }
}

const TIMELINE_STEPS = [
  {
    key: 'placed',
    label: 'Order sent to restaurant',
    icon: Clock,
  },
  {
    key: 'preparing',
    label: 'Accepted & preparing in kitchen',
    icon: ChefHat,
  },
  {
    key: 'delivery',
    label: 'Rider picked up & out for delivery',
    icon: Bike,
  },
] as const;

export const OrdersScreen: React.FC<OrdersScreenProps> = ({
  customerPhone,
  restaurants = [],
  pendingBufferOrder,
  confirmedOrder,
  bufferSecondsLeft,
  dispatchingBuffer,
  dispatchError,
  cancelledBufferOrder,
  onCancelBufferOrder,
  onRetryBufferDispatch,
  onBrowseHome,
}) => {
  const [orders, setOrders] = useState<Order[]>([]);
  const [loading, setLoading] = useState(true);
  const [fetchedRestCoords, setFetchedRestCoords] = useState<
    Record<string, { latitude: number; longitude: number }>
  >({});

  const latestOrder = orders[0] || confirmedOrder || null;
  const latestNormalizedStatus = normalizeStatus(latestOrder?.status);
  const hasActiveOrder = Boolean(
    pendingBufferOrder || (latestOrder && !TERMINAL_STATUSES.has(latestNormalizedStatus))
  );
  const isLiveTrackingActive = Boolean(
    latestOrder?.id && LIVE_MAP_STATUSES.has(latestNormalizedStatus)
  );

  const restaurantLookup = useMemo(() => {
    const map = new Map<string, Restaurant>();
    restaurants.forEach((r) => {
      map.set(r.id, r);
      if (r.restaurant_id) map.set(r.restaurant_id, r);
    });
    return map;
  }, [restaurants]);

  const loadOrders = async () => {
    const list = await fetchOrdersByPhone(customerPhone);
    setOrders(list);
    setLoading(false);
  };

  useEffect(() => {
    void loadOrders();
  }, [customerPhone, pendingBufferOrder, confirmedOrder?.id]);

  // Keep Supabase Realtime off unless an active order is open on Order Tracking
  useEffect(() => {
    if (!hasActiveOrder) return;
    const unsubscribe = subscribeToCustomerOrders(customerPhone, () => {
      void loadOrders();
    });
    return unsubscribe;
  }, [customerPhone, hasActiveOrder]);

  // Direct order.id Realtime subscription for smooth live rider_lat / rider_lng updates without page refresh
  useEffect(() => {
    const orderId = latestOrder?.id;
    if (!orderId || !isLiveTrackingActive) return;

    const unsubscribe = subscribeToOrderById(orderId, (updatedOrder) => {
      setOrders((prev) => {
        const exists = prev.some((o) => o.id === updatedOrder.id);
        if (!exists) return [updatedOrder, ...prev];
        return prev.map((o) => (o.id === updatedOrder.id ? { ...o, ...updatedOrder } : o));
      });
    });

    return unsubscribe;
  }, [latestOrder?.id, isLiveTrackingActive]);

  // Fetch restaurant coordinates on-demand if not present on the order or cached restaurants list
  useEffect(() => {
    if (!latestOrder?.restaurant_id || !isLiveTrackingActive) return;
    if (latestOrder.restaurant_lat != null && latestOrder.restaurant_lng != null) return;
    const fromList = restaurantLookup.get(latestOrder.restaurant_id);
    if (fromList?.latitude != null && fromList?.longitude != null) return;
    if (fetchedRestCoords[latestOrder.restaurant_id]) return;

    void fetchRestaurantCoordsById(latestOrder.restaurant_id).then((coords) => {
      if (coords) {
        setFetchedRestCoords((prev) => ({
          ...prev,
          [latestOrder.restaurant_id]: coords,
        }));
      }
    });
  }, [
    latestOrder?.restaurant_id,
    latestOrder?.restaurant_lat,
    latestOrder?.restaurant_lng,
    isLiveTrackingActive,
    restaurantLookup,
    fetchedRestCoords,
  ]);

  // Smooth local demo progression & simulated rider GPS when running without external Supabase credentials
  useEffect(() => {
    if (isSupabaseConfigured) return;

    const latest = orders[0];
    if (!latest) return;
    const norm = normalizeStatus(latest.status);
    if (TERMINAL_STATUSES.has(norm)) return;

    const sequence: OrderStatus[] = [
      'Pending',
      'accepted',
      'preparing',
      'picked_up',
      'out_for_delivery',
      'Delivered',
    ];
    const currentIndex = sequence.findIndex((s) => normalizeStatus(s) === norm);
    if (currentIndex === -1 || currentIndex >= sequence.length - 1) return;

    const delayMs = norm === 'pending' ? 5000 : 7500;
    const timer = window.setTimeout(() => {
      const nextStatus = sequence[currentIndex + 1];
      const restInfo = restaurantLookup.get(latest.restaurant_id);
      const cLat = latest.latitude ?? BATHINDA_CENTER.lat;
      const cLng = latest.longitude ?? BATHINDA_CENTER.lng;
      const rLat = latest.restaurant_lat ?? restInfo?.latitude ?? cLat + 0.012;
      const rLng = latest.restaurant_lng ?? restInfo?.longitude ?? cLng - 0.012;

      if (normalizeStatus(nextStatus) === 'picked_up') {
        updateLocalDemoOrderPatch(latest.id, {
          status: nextStatus,
          rider_name: latest.rider_name || 'Harpreet Singh',
          rider_phone: latest.rider_phone || '+919876543210',
          rider_lat: Number((rLat + (cLat - rLat) * 0.25).toFixed(6)),
          rider_lng: Number((rLng + (cLng - rLng) * 0.25).toFixed(6)),
        });
      } else if (normalizeStatus(nextStatus) === 'out_for_delivery') {
        updateLocalDemoOrderPatch(latest.id, {
          status: nextStatus,
          rider_name: latest.rider_name || 'Harpreet Singh',
          rider_phone: latest.rider_phone || '+919876543210',
          rider_lat: Number((rLat + (cLat - rLat) * 0.65).toFixed(6)),
          rider_lng: Number((rLng + (cLng - rLng) * 0.65).toFixed(6)),
        });
      } else {
        void updateLocalDemoOrderStatus(latest.id, nextStatus);
      }
    }, delayMs);

    return () => window.clearTimeout(timer);
  }, [orders, restaurantLookup]);

  const formatTime = (iso: string) => {
    try {
      return new Date(iso).toLocaleString('en-IN', {
        day: 'numeric',
        month: 'short',
        hour: 'numeric',
        minute: '2-digit',
      });
    } catch {
      return '';
    }
  };

  const computeEtaDisplay = (
    order: Order,
    normStatus: string,
    restLat: number,
    restLng: number,
    custLat: number,
    custLng: number
  ): { rangeText: string; clockText: string } => {
    if (order.eta_minutes != null && Number.isFinite(order.eta_minutes) && order.eta_minutes > 0) {
      const mins = Math.round(order.eta_minutes);
      const arrivalDate = new Date(Date.now() + mins * 60000);
      const clockText =
        order.estimated_arrival ||
        arrivalDate.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });
      return {
        rangeText: `${mins}–${mins + 4} mins`,
        clockText,
      };
    }

    const hasRider =
      order.rider_lat != null &&
      order.rider_lng != null &&
      Number.isFinite(order.rider_lat) &&
      Number.isFinite(order.rider_lng);

    const originLat = hasRider ? (order.rider_lat as number) : restLat;
    const originLng = hasRider ? (order.rider_lng as number) : restLng;
    const roadKm = calculateHaversineKm(originLat, originLng, custLat, custLng) * 1.3;
    const rideMinutes = Math.max(3, Math.round((roadKm / 22) * 60));

    const prepBuffer =
      normStatus === 'accepted'
        ? 12
        : normStatus === 'preparing'
          ? 8
          : normStatus === 'ready' || normStatus === 'ready_for_pickup'
            ? 4
            : 1;

    const totalMins = Math.min(45, Math.max(3, rideMinutes + prepBuffer));
    const arrivalDate = new Date(Date.now() + totalMins * 60000);
    const clockText =
      order.estimated_arrival ||
      arrivalDate.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });

    return {
      rangeText: `${totalMins}–${totalMins + 4} mins`,
      clockText,
    };
  };

  const renderTimeline = (currentStepIdx: number, isDelivered: boolean) => (
    <div className="space-y-0.5 pl-1">
      {TIMELINE_STEPS.map((step, index) => {
        const Icon = step.icon;
        const isCompleted = index < currentStepIdx || (index === 2 && isDelivered);
        const isCurrent = index === currentStepIdx && !isDelivered;
        const isUpcoming = index > currentStepIdx;

        return (
          <div key={step.key} className="flex items-start gap-3">
            <div className="flex flex-col items-center">
              <div
                className={`w-8 h-8 rounded-full flex items-center justify-center transition-all duration-300 ${
                  isCompleted
                    ? 'bg-[#24963F] text-white shadow-sm'
                    : isCurrent
                      ? 'bg-[#E23744] text-white shadow-md shadow-[#E23744]/30 scale-105'
                      : 'bg-neutral-100 text-neutral-400'
                }`}
              >
                <Icon className="w-4 h-4" />
              </div>
              {index < TIMELINE_STEPS.length - 1 && (
                <div
                  className={`w-0.5 h-5 transition-colors duration-300 ${
                    isCompleted ? 'bg-[#24963F]' : 'bg-neutral-200'
                  }`}
                />
              )}
            </div>

            <div className="pt-1.5 min-w-0 flex-1">
              <p
                className={`text-xs leading-snug transition-colors ${
                  isCurrent
                    ? 'font-extrabold text-[#1C1C1C]'
                    : isCompleted
                      ? 'font-bold text-[#24963F]'
                      : isUpcoming
                        ? 'font-medium text-neutral-400'
                        : 'text-neutral-600'
                }`}
              >
                {step.label}
              </p>
            </div>
          </div>
        );
      })}
    </div>
  );

  const renderPendingBufferCard = (pending: PendingBufferOrder) => {
    const progressPercent = Math.max(0, Math.min(100, (bufferSecondsLeft / 30) * 100));

    return (
      <section className="space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-sm font-extrabold text-[#1C1C1C]">
            Confirming Your Order
          </h2>
          <span className="text-xs font-extrabold text-[#E23744] tabular-nums">
            {dispatchingBuffer
              ? 'Sending to kitchen...'
              : `Sending in ${bufferSecondsLeft}s`}
          </span>
        </div>

        <div className="rounded-2xl bg-white p-4 shadow-sm space-y-4 border border-neutral-100">
          <div className="flex items-start justify-between gap-3 pb-3 border-b border-neutral-100">
            <div className="min-w-0">
              <h3 className="font-display text-base font-extrabold text-[#1C1C1C] truncate">
                {pending.payload.restaurant_name}
              </h3>
              <p className="text-xs text-neutral-500 mt-0.5 tabular-nums">
                {pending.order_id} · {formatTime(pending.created_at)} ·{' '}
                {pending.payload.payment_method}
              </p>
            </div>
            <span className="font-display text-base font-extrabold text-[#1C1C1C] tabular-nums shrink-0">
              ₹{pending.payload.grand_total}
            </span>
          </div>

          {renderTimeline(0, false)}

          {/* Live 30s Countdown Progress Bar */}
          <div className="space-y-2">
            <div className="flex items-center justify-between text-[11px] font-semibold text-neutral-600">
              <span>Changed your mind? Cancel before timer ends.</span>
              <span className="font-bold text-[#E23744] tabular-nums">
                {bufferSecondsLeft}s left
              </span>
            </div>
            <div className="h-2 w-full rounded-full bg-neutral-100 overflow-hidden">
              <div
                className="h-full bg-[#E23744] rounded-full transition-all duration-300 ease-linear"
                style={{ width: `${progressPercent}%` }}
              />
            </div>
          </div>

          {/* Items & Delivery Summary */}
          <div className="rounded-xl bg-[#F4F5F7] p-3 space-y-2 text-xs">
            <div className="space-y-1">
              {pending.payload.items_json.map((it) => (
                <div
                  key={it.id}
                  className="flex items-center justify-between gap-2 text-neutral-700"
                >
                  <div className="flex items-center gap-1.5 min-w-0">
                    <VegBadge isVeg={it.is_veg} size="sm" />
                    <span className="truncate font-medium">
                      {it.quantity} × {it.name}
                    </span>
                  </div>
                  <span className="font-semibold tabular-nums shrink-0">
                    ₹{it.price * it.quantity}
                  </span>
                </div>
              ))}
            </div>

            {Array.isArray(pending.payload.grocery_items) &&
              pending.payload.grocery_items.length > 0 && (
                <div className="pt-2 border-t border-neutral-200/80 space-y-1">
                  <p className="text-[11px] font-bold text-[#24963F]">
                    Daily Essentials Add-On
                  </p>
                  {pending.payload.grocery_items.map((g, idx) => (
                    <div
                      key={`${g.name}-${idx}`}
                      className="flex items-center justify-between gap-2 text-neutral-700"
                    >
                      <span className="truncate font-medium">
                        {g.qty} × {g.name}
                      </span>
                      <span className="font-semibold tabular-nums shrink-0">
                        ₹{g.price * g.qty}
                      </span>
                    </div>
                  ))}
                  {(pending.payload.grocery_addon_fee ?? 0) > 0 && (
                    <div className="flex items-center justify-between text-neutral-600">
                      <span>Multi-Stop Rider Fee</span>
                      <span className="font-semibold tabular-nums">
                        ₹{pending.payload.grocery_addon_fee}
                      </span>
                    </div>
                  )}
                </div>
              )}

            <div className="pt-2 border-t border-neutral-200/80 text-neutral-600 space-y-1">
              {(pending.payload.delivery_tip ?? 0) > 0 && (
                <div className="flex items-center justify-between text-[#FF5200] font-bold">
                  <span>Delivery Tip (100% to rider)</span>
                  <span className="tabular-nums">₹{pending.payload.delivery_tip}</span>
                </div>
              )}
              <p className="leading-relaxed">
                <span className="font-semibold text-[#1C1C1C]">Deliver to:</span>{' '}
                {pending.payload.delivery_address} ({pending.payload.locality})
              </p>
            </div>
          </div>

          {dispatchError && (
            <div
              role="alert"
              className="rounded-2xl bg-red-600 text-white p-4 shadow-lg border-2 border-red-700 space-y-1.5"
            >
              <div className="flex items-center gap-2 font-display text-sm font-extrabold">
                <AlertCircle className="w-5 h-5 shrink-0" />
                <span>Order Error</span>
              </div>
              <p className="text-xs font-bold break-words leading-relaxed">
                error.message: {dispatchError.message}
              </p>
              {dispatchError.details && (
                <p className="text-xs text-red-100 font-mono break-words bg-red-700/70 rounded-lg p-2">
                  error.details: {dispatchError.details}
                </p>
              )}
            </div>
          )}

          {dispatchError ? (
            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={onCancelBufferOrder}
                className="min-h-[48px] rounded-xl border border-neutral-300 text-neutral-700 text-xs font-bold active:scale-[0.98] transition-transform"
              >
                Cancel Order
              </button>
              <button
                type="button"
                disabled={dispatchingBuffer}
                onClick={onRetryBufferDispatch}
                className="min-h-[48px] rounded-xl bg-[#E23744] text-white text-xs font-extrabold inline-flex items-center justify-center gap-1.5 shadow-md active:scale-[0.98] transition-transform disabled:opacity-60"
              >
                <RotateCcw className="w-4 h-4" />
                Retry Send
              </button>
            </div>
          ) : bufferSecondsLeft > 0 && !dispatchingBuffer ? (
            <button
              type="button"
              onClick={onCancelBufferOrder}
              className="w-full min-h-[50px] rounded-xl bg-[#E23744] text-white font-display text-sm font-extrabold shadow-md shadow-[#E23744]/25 tabular-nums active:scale-[0.98] transition-transform"
            >
              Cancel Order ({bufferSecondsLeft}s)
            </button>
          ) : (
            <div className="rounded-xl bg-neutral-100 px-3.5 py-3 text-xs font-semibold text-neutral-600 text-center">
              Sending order to {pending.payload.restaurant_name}...
            </div>
          )}
        </div>
      </section>
    );
  };

  const renderCancelledBufferCard = (cancelled: PendingBufferOrder) => (
    <section className="space-y-4">
      <div className="rounded-2xl bg-white p-5 shadow-sm border border-neutral-100 space-y-4">
        <div className="rounded-xl bg-[#E23744]/10 border border-[#E23744]/20 p-4 flex items-start gap-3 text-[#E23744]">
          <XCircle className="w-6 h-6 shrink-0 mt-0.5" />
          <div>
            <h2 className="font-display text-base font-extrabold">Order Cancelled</h2>
            <p className="text-xs text-[#E23744]/85 mt-1 leading-relaxed">
              Your order ({cancelled.order_id}) from {cancelled.payload.restaurant_name} was
              cancelled within the 30-second window. Nothing was sent to the restaurant.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={onBrowseHome}
          className="w-full min-h-[48px] rounded-xl bg-[#E23744] text-white font-display text-sm font-bold shadow-sm active:scale-[0.98] transition-transform"
        >
          Browse Restaurants
        </button>
      </div>
    </section>
  );

  const renderLatestOrder = (order: Order) => {
    const normStatus = normalizeStatus(order.status);
    const isCancelled = normStatus === 'cancelled';
    const isDelivered = normStatus === 'delivered' || normStatus === 'completed';
    const showLiveMap = LIVE_MAP_STATUSES.has(normStatus);
    const statusInfo = getStatusDisplayInfo(normStatus);

    const restMeta = restaurantLookup.get(order.restaurant_id);
    const fetchedCoords = fetchedRestCoords[order.restaurant_id];
    const localityFallback = LOCALITY_COORDS[order.locality] || BATHINDA_CENTER;

    const custLat = order.latitude ?? localityFallback.lat;
    const custLng = order.longitude ?? localityFallback.lng;
    const restLat =
      order.restaurant_lat ??
      restMeta?.latitude ??
      fetchedCoords?.latitude ??
      custLat + 0.011;
    const restLng =
      order.restaurant_lng ??
      restMeta?.longitude ??
      fetchedCoords?.longitude ??
      custLng - 0.011;

    const eta = computeEtaDisplay(order, normStatus, restLat, restLng, custLat, custLng);
    const cleanRiderPhone = (order.rider_phone || '').replace(/[^\d+]/g, '');

    return (
      <section className="space-y-4">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-display text-sm font-extrabold text-[#1C1C1C]">
            Live Order Tracking
          </h2>
          {showLiveMap && (
            <span className="inline-flex items-center gap-1.5 rounded-lg bg-[#24963F]/10 border border-[#24963F]/25 px-2.5 py-1 text-[11px] font-extrabold text-[#24963F]">
              <span className="w-1.5 h-1.5 rounded-full bg-[#24963F] animate-pulse" />
              {statusInfo.badgeText}
            </span>
          )}
        </div>

        <div className="rounded-2xl bg-white p-4 shadow-sm space-y-4 border border-neutral-100">
          <div className="flex items-start justify-between gap-3 pb-3 border-b border-neutral-100">
            <div className="min-w-0">
              <h3 className="font-display text-base font-extrabold text-[#1C1C1C] truncate">
                {order.restaurant_name}
              </h3>
              <p className="text-xs text-neutral-500 mt-0.5 tabular-nums">
                {order.order_id ? `${order.order_id} · ` : ''}
                {formatTime(order.created_at)} · {order.payment_method}
              </p>
            </div>
            <span className="font-display text-base font-extrabold text-[#1C1C1C] tabular-nums shrink-0">
              ₹{order.grand_total}
            </span>
          </div>

          {/* Interactive Live Leaflet (OpenStreetMap) Map & Rider/ETA Bar */}
          {showLiveMap && (
            <div className="space-y-3">
              <div className="rounded-xl bg-gradient-to-r from-[#24963F]/10 via-[#24963F]/5 to-transparent border border-[#24963F]/20 px-3.5 py-2.5 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-[11px] font-bold uppercase tracking-wide text-[#24963F]">
                    Estimated Arrival
                  </p>
                  <p className="font-display text-base font-extrabold text-[#1C1C1C] tabular-nums">
                    {eta.rangeText}
                  </p>
                </div>
                <div className="text-right shrink-0">
                  <p className="text-[11px] font-medium text-neutral-500">Arriving by</p>
                  <p className="text-xs font-extrabold text-[#1C1C1C] tabular-nums inline-flex items-center gap-1">
                    <Navigation className="w-3 h-3 text-[#24963F]" />
                    {eta.clockText}
                  </p>
                </div>
              </div>

              <Suspense
                fallback={
                  <div className="h-56 w-full rounded-2xl bg-neutral-100 border border-neutral-200 animate-pulse flex items-center justify-center text-xs font-semibold text-neutral-400">
                    Loading live OpenStreetMap tracker...
                  </div>
                }
              >
                <LiveOrderTrackingMap
                  restaurantName={order.restaurant_name}
                  restaurantLat={restLat}
                  restaurantLng={restLng}
                  customerLat={custLat}
                  customerLng={custLng}
                  riderLat={order.rider_lat}
                  riderLng={order.rider_lng}
                  riderName={order.rider_name}
                  statusLabel={statusInfo.badgeText}
                />
              </Suspense>

              {/* Rider Info + Direct Call Rider Button */}
              <div className="rounded-xl bg-[#F4F5F7] border border-neutral-200/80 p-3 flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-10 h-10 rounded-full bg-[#24963F] text-white flex items-center justify-center shrink-0 shadow-xs">
                    <Bike className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs font-extrabold text-[#1C1C1C] truncate">
                      {order.rider_name || 'BathindaBite Rider'}
                    </p>
                    <p className="text-[11px] font-medium text-neutral-500 truncate">
                      {statusInfo.headline}
                    </p>
                  </div>
                </div>

                {cleanRiderPhone ? (
                  <a
                    href={`tel:${cleanRiderPhone}`}
                    onClick={() => triggerHaptic(15)}
                    className="min-h-[42px] px-3.5 py-2 rounded-xl bg-[#24963F] text-white text-xs font-extrabold inline-flex items-center gap-1.5 shrink-0 shadow-sm active:scale-95 transition-transform"
                  >
                    <Phone className="w-3.5 h-3.5" />
                    <span>Call Rider</span>
                  </a>
                ) : (
                  <button
                    type="button"
                    disabled
                    title="Rider contact becomes active once a delivery partner is assigned"
                    className="min-h-[42px] px-3.5 py-2 rounded-xl bg-neutral-200 text-neutral-500 text-xs font-bold inline-flex items-center gap-1.5 shrink-0 cursor-not-allowed"
                  >
                    <Phone className="w-3.5 h-3.5" />
                    <span>Call Rider</span>
                  </button>
                )}
              </div>
            </div>
          )}

          {!isCancelled &&
            (order.payment_status?.toLowerCase() === 'paid' ||
              Boolean(order.razorpay_payment_id)) && (
              <div className="rounded-xl bg-[#24963F]/10 border border-[#24963F]/25 px-3 py-2.5 flex items-center gap-2.5 text-[#24963F]">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <div className="min-w-0 text-xs">
                  <p className="font-extrabold">Order Confirmed · Paid Online</p>
                  {order.razorpay_payment_id && (
                    <p className="text-[11px] font-mono text-[#24963F]/90 truncate">
                      Payment ID: {order.razorpay_payment_id}
                    </p>
                  )}
                </div>
              </div>
            )}

          {isCancelled ? (
            <div className="rounded-xl bg-[#E23744]/10 border border-[#E23744]/20 p-3.5 flex items-center gap-2.5 text-[#E23744]">
              <XCircle className="w-5 h-5 shrink-0" />
              <div>
                <p className="text-xs font-extrabold">Order Cancelled</p>
                <p className="text-[11px] text-[#E23744]/85">
                  This order was cancelled.
                </p>
              </div>
            </div>
          ) : (
            renderTimeline(statusInfo.stepIdx, isDelivered)
          )}

          {/* Items & Delivery Summary */}
          <div className="rounded-xl bg-[#F4F5F7] p-3 space-y-2 text-xs">
            <div className="space-y-1">
              {order.items_json.map((it) => (
                <div
                  key={it.id}
                  className="flex items-center justify-between gap-2 text-neutral-700"
                >
                  <div className="flex items-center gap-1.5 min-w-0">
                    <VegBadge isVeg={it.is_veg} size="sm" />
                    <span className="truncate font-medium">
                      {it.quantity} × {it.name}
                    </span>
                  </div>
                  <span className="font-semibold tabular-nums shrink-0">
                    ₹{it.price * it.quantity}
                  </span>
                </div>
              ))}
            </div>

            {Array.isArray(order.grocery_items) && order.grocery_items.length > 0 && (
              <div className="pt-2 border-t border-neutral-200/80 space-y-1">
                <p className="text-[11px] font-bold text-[#24963F]">
                  Daily Essentials Add-On
                </p>
                {order.grocery_items.map((g, idx) => (
                  <div
                    key={`${g.name}-${idx}`}
                    className="flex items-center justify-between gap-2 text-neutral-700"
                  >
                    <span className="truncate font-medium">
                      {g.qty} × {g.name}
                    </span>
                    <span className="font-semibold tabular-nums shrink-0">
                      ₹{g.price * g.qty}
                    </span>
                  </div>
                ))}
                {(order.grocery_addon_fee ?? 0) > 0 && (
                  <div className="flex items-center justify-between text-neutral-600">
                    <span>Multi-Stop Rider Fee</span>
                    <span className="font-semibold tabular-nums">
                      ₹{order.grocery_addon_fee}
                    </span>
                  </div>
                )}
              </div>
            )}

            <div className="pt-2 border-t border-neutral-200/80 text-neutral-600 space-y-1">
              {(order.delivery_tip ?? 0) > 0 && (
                <div className="flex items-center justify-between text-[#FF5200] font-bold">
                  <span>Delivery Tip (100% to rider)</span>
                  <span className="tabular-nums">₹{order.delivery_tip}</span>
                </div>
              )}
              <p className="leading-relaxed">
                <span className="font-semibold text-[#1C1C1C]">Deliver to:</span>{' '}
                {order.delivery_address} ({order.locality})
              </p>
              {order.maps_link && (
                <a
                  href={order.maps_link}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-[11px] font-bold text-[#E23744]"
                >
                  View Delivery Pin
                  <ExternalLink className="w-3 h-3" />
                </a>
              )}
            </div>
          </div>

          {!isCancelled && (
            <div className="rounded-xl bg-neutral-100 px-3.5 py-2.5 text-xs font-semibold text-neutral-600 text-center">
              {isDelivered
                ? 'Delivered — Enjoy your meal!'
                : showLiveMap
                  ? `${statusInfo.headline} · Live GPS updates enabled`
                  : 'Order sent to restaurant — waiting for confirmation.'}
            </div>
          )}
        </div>
      </section>
    );
  };

  return (
    <div className="min-h-screen pb-32">
      <header className="sticky top-0 z-30 bg-white border-b border-neutral-200/70 px-4 py-3.5">
        <h1 className="font-display text-lg font-extrabold text-[#1C1C1C]">Your Order</h1>
        <p className="text-xs text-neutral-500">
          Live kitchen &amp; rider updates for +91 {customerPhone.slice(-10)}
        </p>
      </header>

      <div className="p-4 space-y-5">
        {pendingBufferOrder ? (
          renderPendingBufferCard(pendingBufferOrder)
        ) : cancelledBufferOrder ? (
          renderCancelledBufferCard(cancelledBufferOrder)
        ) : loading ? (
          <div className="rounded-2xl bg-white p-4 shadow-xs space-y-3">
            <div className="h-4 w-2/3 bg-neutral-200 rounded animate-pulse" />
            <div className="h-3 w-1/2 bg-neutral-100 rounded animate-pulse" />
            <div className="h-24 w-full bg-neutral-100 rounded-xl animate-pulse" />
          </div>
        ) : !latestOrder ? (
          <div className="rounded-2xl bg-white p-8 text-center shadow-sm space-y-3 mt-4">
            <div className="w-14 h-14 rounded-2xl bg-[#E23744]/10 text-[#E23744] flex items-center justify-center mx-auto">
              <ShoppingBag className="w-7 h-7" />
            </div>
            <h2 className="font-display text-base font-extrabold text-[#1C1C1C]">
              No orders placed yet
            </h2>
            <p className="text-xs text-neutral-500 leading-relaxed">
              Explore Bathinda&apos;s top kitchens at direct menu prices with flat ₹30 rider delivery.
            </p>
            <button
              type="button"
              onClick={onBrowseHome}
              className="min-h-[44px] px-6 py-2.5 rounded-xl bg-[#E23744] text-white text-xs font-bold shadow-sm active:scale-95 transition-transform"
            >
              Order Now
            </button>
          </div>
        ) : (
          renderLatestOrder(latestOrder)
        )}
      </div>
    </div>
  );
};
