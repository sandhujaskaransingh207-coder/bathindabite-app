import React, { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Bike,
  CheckCircle2,
  ChefHat,
  Clock,
  ExternalLink,
  Navigation,
  PackageCheck,
  Phone,
  ReceiptText,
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
  badgeClass: string;
  stepIdx: number;
  stageIndex: number;
} {
  switch (normStatus) {
    case 'accepted':
      return {
        headline: 'Restaurant accepted your order',
        badgeText: 'Accepted',
        badgeClass: 'bg-sky-50 text-sky-700 border-sky-200',
        stepIdx: 1,
        stageIndex: 1,
      };
    case 'preparing':
      return {
        headline: 'Kitchen is preparing your meal',
        badgeText: 'Preparing',
        badgeClass: 'bg-amber-50 text-amber-700 border-amber-200',
        stepIdx: 2,
        stageIndex: 2,
      };
    case 'ready':
    case 'ready_for_pickup':
      return {
        headline: 'Order packed & ready for rider pickup',
        badgeText: 'Ready',
        badgeClass: 'bg-teal-50 text-teal-700 border-teal-200',
        stepIdx: 3,
        stageIndex: 3,
      };
    case 'picked_up':
    case 'out_for_delivery':
      return {
        headline:
          normStatus === 'picked_up'
            ? 'Rider picked up your order'
            : 'Rider is out for delivery near you',
        badgeText: normStatus === 'picked_up' ? 'Picked Up' : 'Out for Delivery',
        badgeClass: 'bg-[#24963F]/10 text-[#24963F] border-[#24963F]/25',
        stepIdx: 4,
        stageIndex: 4,
      };
    case 'delivered':
    case 'completed':
      return {
        headline: 'Order delivered — enjoy your meal!',
        badgeText: 'Delivered',
        badgeClass: 'bg-[#24963F]/10 text-[#24963F] border-[#24963F]/25',
        stepIdx: 5,
        stageIndex: 5,
      };
    case 'cancelled':
      return {
        headline: 'Order cancelled',
        badgeText: 'Cancelled',
        badgeClass: 'bg-[#E23744]/10 text-[#E23744] border-[#E23744]/25',
        stepIdx: 0,
        stageIndex: 0,
      };
    default:
      return {
        headline: 'Waiting for restaurant confirmation...',
        badgeText: 'Pending',
        badgeClass: 'bg-neutral-100 text-neutral-700 border-neutral-200',
        stepIdx: 0,
        stageIndex: 0,
      };
  }
}

const TRACKING_STAGES = [
  'Pending',
  'Accepted',
  'Preparing',
  'Ready',
  'Out for Delivery',
  'Delivered',
] as const;

const TIMELINE_STEPS = [
  {
    key: 'placed',
    label: 'Order sent to restaurant (Pending)',
    icon: Clock,
  },
  {
    key: 'accepted',
    label: 'Restaurant accepted your order',
    icon: ReceiptText,
  },
  {
    key: 'preparing',
    label: 'Freshly preparing in kitchen',
    icon: ChefHat,
  },
  {
    key: 'ready',
    label: 'Packed & ready for rider pickup',
    icon: PackageCheck,
  },
  {
    key: 'delivery',
    label: 'Out for delivery to your doorstep',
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
  const [trackedOrderId, setTrackedOrderId] = useState<string | null>(
    confirmedOrder?.id || null
  );
  const [fetchedRestCoords, setFetchedRestCoords] = useState<
    Record<string, { latitude: number; longitude: number }>
  >({});
  const lastAutoOpenedConfirmedId = useRef<string | null>(confirmedOrder?.id || null);

  useEffect(() => {
    if (confirmedOrder?.id && confirmedOrder.id !== lastAutoOpenedConfirmedId.current) {
      lastAutoOpenedConfirmedId.current = confirmedOrder.id;
      setTrackedOrderId(confirmedOrder.id);
    }
  }, [confirmedOrder?.id]);

  const cleanDigits = customerPhone.replace(/\D/g, '');
  const isLoggedInCustomer = cleanDigits.length >= 10;

  const restaurantLookup = useMemo(() => {
    const map = new Map<string, Restaurant>();
    restaurants.forEach((r) => {
      map.set(r.id, r);
      if (r.restaurant_id) map.set(r.restaurant_id, r);
    });
    return map;
  }, [restaurants]);

  const loadOrders = async () => {
    if (!isLoggedInCustomer) {
      setOrders([]);
      setLoading(false);
      return;
    }
    const list = await fetchOrdersByPhone(customerPhone);
    setOrders(list);
    setLoading(false);
  };

  useEffect(() => {
    setLoading(true);
    void loadOrders();
  }, [customerPhone, pendingBufferOrder, confirmedOrder?.id]);

  // Subscribe to Supabase Realtime updates on "orders" for the logged-in customer's phone while My Orders is open
  useEffect(() => {
    if (!isLoggedInCustomer) return;
    const unsubscribe = subscribeToCustomerOrders(customerPhone, () => {
      void loadOrders();
    });
    return unsubscribe;
  }, [customerPhone, isLoggedInCustomer]);

  const mergedOrders = useMemo(() => {
    if (!confirmedOrder) return orders;
    const exists = orders.some((o) => o.id === confirmedOrder.id);
    if (exists) return orders;
    return [confirmedOrder, ...orders];
  }, [orders, confirmedOrder]);

  const { activeOrders, pastOrders } = useMemo(() => {
    const active: Order[] = [];
    const past: Order[] = [];
    mergedOrders.forEach((order) => {
      const norm = normalizeStatus(order.status);
      if (TERMINAL_STATUSES.has(norm)) {
        past.push(order);
      } else {
        active.push(order);
      }
    });
    return { activeOrders: active, pastOrders: past };
  }, [mergedOrders]);

  const trackedOrder = useMemo(() => {
    if (!trackedOrderId) return null;
    return mergedOrders.find((o) => o.id === trackedOrderId) || null;
  }, [trackedOrderId, mergedOrders]);

  const trackedNormalizedStatus = normalizeStatus(trackedOrder?.status);
  const isTrackedOrderLiveMap = Boolean(
    trackedOrder?.id && !TERMINAL_STATUSES.has(trackedNormalizedStatus)
  );

  // Direct order.id Realtime subscription for smooth live rider_lat / rider_lng updates without page refresh
  useEffect(() => {
    const orderId = trackedOrder?.id;
    if (!orderId || !isTrackedOrderLiveMap) return;

    const unsubscribe = subscribeToOrderById(orderId, (updatedOrder) => {
      setOrders((prev) => {
        const exists = prev.some((o) => o.id === updatedOrder.id);
        if (!exists) return [updatedOrder, ...prev];
        return prev.map((o) => (o.id === updatedOrder.id ? { ...o, ...updatedOrder } : o));
      });
    });

    return unsubscribe;
  }, [trackedOrder?.id, isTrackedOrderLiveMap]);

  // Fetch restaurant coordinates on-demand when opening live map for an order
  useEffect(() => {
    if (!trackedOrder?.restaurant_id) return;
    if (trackedOrder.restaurant_lat != null && trackedOrder.restaurant_lng != null) return;
    const fromList = restaurantLookup.get(trackedOrder.restaurant_id);
    if (fromList?.latitude != null && fromList?.longitude != null) return;
    if (fetchedRestCoords[trackedOrder.restaurant_id]) return;

    void fetchRestaurantCoordsById(trackedOrder.restaurant_id).then((coords) => {
      if (coords) {
        setFetchedRestCoords((prev) => ({
          ...prev,
          [trackedOrder.restaurant_id]: coords,
        }));
      }
    });
  }, [
    trackedOrder?.restaurant_id,
    trackedOrder?.restaurant_lat,
    trackedOrder?.restaurant_lng,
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
      'ready',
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
      normStatus === 'pending'
        ? 16
        : normStatus === 'accepted'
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
        const isCompleted = index < currentStepIdx || isDelivered;
        const isCurrent = index === currentStepIdx && !isDelivered;
        const isUpcoming = index > currentStepIdx && !isDelivered;

        return (
          <div key={step.key} className="flex items-start gap-3">
            <div className="flex flex-col items-center">
              <div
                className={`w-7 h-7 rounded-full flex items-center justify-center transition-all duration-300 ${
                  isCompleted
                    ? 'bg-[#24963F] text-white shadow-xs'
                    : isCurrent
                      ? 'bg-[#E23744] text-white shadow-md shadow-[#E23744]/30 scale-105'
                      : 'bg-neutral-100 text-neutral-400'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
              </div>
              {index < TIMELINE_STEPS.length - 1 && (
                <div
                  className={`w-0.5 h-4 transition-colors duration-300 ${
                    isCompleted ? 'bg-[#24963F]' : 'bg-neutral-200'
                  }`}
                />
              )}
            </div>

            <div className="pt-1 min-w-0 flex-1">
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
      <section className="space-y-3">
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

  const renderOrderCard = (order: Order, isActiveCard: boolean) => {
    const normStatus = normalizeStatus(order.status);
    const statusInfo = getStatusDisplayInfo(normStatus);
    const displayOrderId = order.order_id || `#${order.id.slice(0, 8).toUpperCase()}`;
    const isLiveTrackable = LIVE_MAP_STATUSES.has(normStatus) || isActiveCard;
    const isOutOrPreparing =
      normStatus === 'preparing' ||
      normStatus === 'out_for_delivery' ||
      normStatus === 'picked_up' ||
      normStatus === 'accepted' ||
      normStatus === 'ready' ||
      normStatus === 'ready_for_pickup';

    return (
      <article
        key={order.id}
        className={`rounded-2xl bg-white p-4 shadow-sm border space-y-3.5 ${
          isActiveCard ? 'border-[#E23744]/25' : 'border-neutral-100'
        }`}
      >
        {/* Card Header: Order ID, Restaurant Name, Status Badge */}
        <div className="flex items-start justify-between gap-2.5 pb-3 border-b border-neutral-100">
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-[11px] font-extrabold text-neutral-500 uppercase tracking-wide tabular-nums">
                {displayOrderId}
              </span>
              <span className="text-[11px] text-neutral-400">·</span>
              <span className="text-[11px] font-medium text-neutral-500">
                {formatTime(order.created_at)}
              </span>
            </div>
            <h3 className="font-display text-base font-extrabold text-[#1C1C1C] truncate mt-0.5">
              {order.restaurant_name}
            </h3>
          </div>

          <span
            className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-extrabold shrink-0 ${statusInfo.badgeClass}`}
          >
            {isOutOrPreparing && (
              <span className="w-1.5 h-1.5 rounded-full bg-current animate-pulse" />
            )}
            {statusInfo.badgeText}
          </span>
        </div>

        {/* Ordered Items & Quantities */}
        <div className="rounded-xl bg-[#F4F5F7] p-3 space-y-1.5 text-xs">
          {order.items_json.map((it, idx) => (
            <div
              key={`${it.id}-${idx}`}
              className="flex items-center justify-between gap-2 text-neutral-700"
            >
              <div className="flex items-center gap-1.5 min-w-0">
                <VegBadge isVeg={it.is_veg} size="sm" />
                <span className="truncate font-semibold">
                  {it.quantity ?? it.qty ?? 1} × {it.name}
                </span>
              </div>
              <span className="font-bold tabular-nums shrink-0 text-[#1C1C1C]">
                ₹{it.price * (it.quantity ?? it.qty ?? 1)}
              </span>
            </div>
          ))}

          {Array.isArray(order.grocery_items) && order.grocery_items.length > 0 && (
            <div className="pt-1.5 border-t border-neutral-200/80 space-y-1">
              <p className="text-[10px] font-bold uppercase tracking-wide text-[#24963F]">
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
            </div>
          )}
        </div>

        {/* Compact Status Progression Indicator for Active Orders */}
        {isActiveCard && (
          <div className="space-y-1.5">
            <div className="grid grid-cols-6 gap-1">
              {TRACKING_STAGES.map((stageLabel, idx) => {
                const filled = idx <= statusInfo.stageIndex;
                return (
                  <div key={stageLabel} className="space-y-1">
                    <div
                      className={`h-1.5 rounded-full transition-colors ${
                        filled ? 'bg-[#24963F]' : 'bg-neutral-200'
                      }`}
                    />
                  </div>
                );
              })}
            </div>
            <p className="text-[11px] font-semibold text-neutral-600">
              {statusInfo.headline}
            </p>
          </div>
        )}

        {/* Total Amount + Payment Method */}
        <div className="flex items-center justify-between gap-3 pt-1 text-xs">
          <div className="flex items-center gap-2 text-neutral-600">
            <span className="font-semibold">Payment:</span>
            <span className="rounded-md bg-neutral-100 px-2 py-0.5 font-bold text-[#1C1C1C]">
              {order.payment_method || 'COD'}
            </span>
            {(order.payment_status?.toLowerCase() === 'paid' ||
              Boolean(order.razorpay_payment_id)) && (
              <span className="text-[11px] font-bold text-[#24963F]">Paid</span>
            )}
          </div>

          <div className="text-right">
            <span className="text-[11px] font-medium text-neutral-500 mr-1.5">Total</span>
            <span className="font-display text-base font-extrabold text-[#1C1C1C] tabular-nums">
              ₹{order.grand_total}
            </span>
          </div>
        </div>

        {/* Track Live Order Button on Active Orders */}
        {isLiveTrackable && (
          <button
            type="button"
            onClick={() => {
              triggerHaptic(15);
              setTrackedOrderId(order.id);
              window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
            }}
            className={`w-full min-h-[46px] rounded-xl font-display text-sm font-extrabold flex items-center justify-center gap-2 shadow-sm active:scale-[0.98] transition-transform ${
              isOutOrPreparing
                ? 'bg-[#24963F] text-white shadow-[#24963F]/25'
                : 'bg-[#E23744] text-white shadow-[#E23744]/25'
            }`}
          >
            <Navigation className="w-4 h-4" />
            <span>Track Live Order</span>
          </button>
        )}
      </article>
    );
  };

  const renderLiveTrackingView = (order: Order) => {
    const normStatus = normalizeStatus(order.status);
    const isCancelled = normStatus === 'cancelled';
    const isDelivered = normStatus === 'delivered' || normStatus === 'completed';
    const showLiveMap = LIVE_MAP_STATUSES.has(normStatus);
    const statusInfo = getStatusDisplayInfo(normStatus);
    const displayOrderId = order.order_id || `#${order.id.slice(0, 8).toUpperCase()}`;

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
      <div className="min-h-screen pb-32">
        <header className="sticky top-0 z-30 bg-white border-b border-neutral-200/70 px-3 py-3 flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 min-w-0">
            <button
              type="button"
              onClick={() => {
                triggerHaptic(15);
                setTrackedOrderId(null);
              }}
              aria-label="Back to My Orders"
              className="min-h-[42px] min-w-[42px] rounded-full flex items-center justify-center text-[#1C1C1C] hover:bg-neutral-100 shrink-0 active:scale-95 transition-transform"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <h1 className="font-display text-base font-extrabold text-[#1C1C1C] truncate">
                Live Order Tracking
              </h1>
              <p className="text-[11px] text-neutral-500 truncate tabular-nums">
                {displayOrderId} · {order.restaurant_name}
              </p>
            </div>
          </div>

          <span
            className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-extrabold shrink-0 ${statusInfo.badgeClass}`}
          >
            {!isCancelled && !isDelivered && (
              <span className="w-1.5 h-1.5 rounded-full bg-current animate-pulse" />
            )}
            {statusInfo.badgeText}
          </span>
        </header>

        <div className="p-4 space-y-4">
          <div className="rounded-2xl bg-white p-4 shadow-sm space-y-4 border border-neutral-100">
            <div className="flex items-start justify-between gap-3 pb-3 border-b border-neutral-100">
              <div className="min-w-0">
                <h2 className="font-display text-base font-extrabold text-[#1C1C1C] truncate">
                  {order.restaurant_name}
                </h2>
                <p className="text-xs text-neutral-500 mt-0.5 tabular-nums">
                  {displayOrderId} · {formatTime(order.created_at)} · {order.payment_method}
                </p>
              </div>
              <span className="font-display text-base font-extrabold text-[#1C1C1C] tabular-nums shrink-0">
                ₹{order.grand_total}
              </span>
            </div>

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

            <div className="rounded-xl bg-[#F4F5F7] p-3 space-y-2 text-xs">
              <div className="space-y-1">
                {order.items_json.map((it, idx) => (
                  <div
                    key={`${it.id}-${idx}`}
                    className="flex items-center justify-between gap-2 text-neutral-700"
                  >
                    <div className="flex items-center gap-1.5 min-w-0">
                      <VegBadge isVeg={it.is_veg} size="sm" />
                      <span className="truncate font-medium">
                        {it.quantity ?? it.qty ?? 1} × {it.name}
                      </span>
                    </div>
                    <span className="font-semibold tabular-nums shrink-0">
                      ₹{it.price * (it.quantity ?? it.qty ?? 1)}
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
        </div>
      </div>
    );
  };

  if (trackedOrder) {
    return renderLiveTrackingView(trackedOrder);
  }

  return (
    <div className="min-h-screen pb-32">
      <header className="sticky top-0 z-30 bg-white border-b border-neutral-200/70 px-4 py-3.5 flex items-center justify-between gap-2">
        <div>
          <h1 className="font-display text-lg font-extrabold text-[#1C1C1C]">My Orders</h1>
          <p className="text-xs text-neutral-500">
            {isLoggedInCustomer
              ? `Live status & history for +91 ${customerPhone.slice(-10)}`
              : 'Sign in to view your BathindaBite orders'}
          </p>
        </div>
        {activeOrders.length > 0 && (
          <span className="inline-flex items-center gap-1.5 rounded-lg bg-[#24963F]/10 border border-[#24963F]/25 px-2.5 py-1 text-[11px] font-extrabold text-[#24963F] shrink-0">
            <span className="w-1.5 h-1.5 rounded-full bg-[#24963F] animate-pulse" />
            {activeOrders.length} Active
          </span>
        )}
      </header>

      <div className="p-4 space-y-5">
        {pendingBufferOrder && renderPendingBufferCard(pendingBufferOrder)}
        {!pendingBufferOrder && cancelledBufferOrder && renderCancelledBufferCard(cancelledBufferOrder)}

        {!isLoggedInCustomer ? (
          <div className="rounded-2xl bg-white p-8 text-center shadow-sm space-y-3 mt-4">
            <div className="w-14 h-14 rounded-2xl bg-[#E23744]/10 text-[#E23744] flex items-center justify-center mx-auto">
              <ShoppingBag className="w-7 h-7" />
            </div>
            <h2 className="font-display text-base font-extrabold text-[#1C1C1C]">
              No orders yet — Order delicious food in Bathinda!
            </h2>
            <p className="text-xs text-neutral-500 leading-relaxed">
              Log in and place your first order at direct restaurant menu prices.
            </p>
            <button
              type="button"
              onClick={onBrowseHome}
              className="min-h-[44px] px-6 py-2.5 rounded-xl bg-[#E23744] text-white text-xs font-bold shadow-sm active:scale-95 transition-transform"
            >
              Browse Restaurants
            </button>
          </div>
        ) : loading ? (
          <div className="space-y-4">
            {[0, 1].map((idx) => (
              <div key={idx} className="rounded-2xl bg-white p-4 shadow-xs space-y-3">
                <div className="h-4 w-2/3 bg-neutral-200 rounded animate-pulse" />
                <div className="h-3 w-1/2 bg-neutral-100 rounded animate-pulse" />
                <div className="h-20 w-full bg-neutral-100 rounded-xl animate-pulse" />
              </div>
            ))}
          </div>
        ) : mergedOrders.length === 0 && !pendingBufferOrder && !cancelledBufferOrder ? (
          <div className="rounded-2xl bg-white p-8 text-center shadow-sm space-y-3 mt-4">
            <div className="w-14 h-14 rounded-2xl bg-[#E23744]/10 text-[#E23744] flex items-center justify-center mx-auto">
              <ShoppingBag className="w-7 h-7" />
            </div>
            <h2 className="font-display text-base font-extrabold text-[#1C1C1C]">
              No orders yet — Order delicious food in Bathinda!
            </h2>
            <p className="text-xs text-neutral-500 leading-relaxed">
              Explore Bathinda&apos;s top kitchens at direct menu prices with flat ₹30 rider delivery.
            </p>
            <button
              type="button"
              onClick={onBrowseHome}
              className="min-h-[44px] px-6 py-2.5 rounded-xl bg-[#E23744] text-white text-xs font-bold shadow-sm active:scale-95 transition-transform"
            >
              Browse Restaurants
            </button>
          </div>
        ) : (
          <>
            {activeOrders.length > 0 && (
              <section className="space-y-3">
                <div className="flex items-center justify-between">
                  <h2 className="font-display text-sm font-extrabold text-[#1C1C1C]">
                    Active Orders ({activeOrders.length})
                  </h2>
                  <span className="text-[11px] font-semibold text-[#24963F]">
                    Live updates on
                  </span>
                </div>
                <div className="space-y-3.5">
                  {activeOrders.map((order) => renderOrderCard(order, true))}
                </div>
              </section>
            )}

            {pastOrders.length > 0 && (
              <section className="space-y-3">
                <h2 className="font-display text-sm font-extrabold text-neutral-700">
                  Past Orders ({pastOrders.length})
                </h2>
                <div className="space-y-3.5">
                  {pastOrders.map((order) => renderOrderCard(order, false))}
                </div>
              </section>
            )}
          </>
        )}
      </div>
    </div>
  );
};
