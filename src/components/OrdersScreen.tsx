import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  Bike,
  CheckCircle2,
  Clock,
  ExternalLink,
  RotateCcw,
  ShoppingBag,
  XCircle,
} from 'lucide-react';
import {
  fetchOrdersByPhone,
  isSupabaseConfigured,
  subscribeToCustomerOrders,
  updateLocalDemoOrderStatus,
} from '../lib/supabase';
import { Order, OrderStatus, PendingBufferOrder } from '../types';
import { VegBadge } from './VegBadge';

interface OrdersScreenProps {
  customerPhone: string;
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

const STEP_2_STATUSES = new Set([
  'ready',
  'ready_for_pickup',
  'picked_up',
  'out_for_delivery',
  'delivered',
  'completed',
]);

const TIMELINE_STEPS = [
  {
    key: 'confirmation',
    label: 'Waiting for restaurant confirmation...',
    icon: Clock,
  },
  {
    key: 'rider',
    label: 'Rider is on the way to your location',
    icon: Bike,
  },
] as const;

export const OrdersScreen: React.FC<OrdersScreenProps> = ({
  customerPhone,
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

  const latestOrder = orders[0] || confirmedOrder || null;
  const hasActiveOrder = Boolean(
    pendingBufferOrder ||
      (latestOrder &&
        !['delivered', 'completed', 'cancelled'].includes(
          String(latestOrder.status || '').trim().toLowerCase()
        ))
  );

  const loadOrders = async () => {
    const list = await fetchOrdersByPhone(customerPhone);
    setOrders(list);
    setLoading(false);
  };

  useEffect(() => {
    void loadOrders();
  }, [customerPhone, pendingBufferOrder, confirmedOrder?.id]);

  // Keep Supabase Realtime off until an active order is open on the Order Tracking screen
  useEffect(() => {
    if (!hasActiveOrder) return;
    const unsubscribe = subscribeToCustomerOrders(customerPhone, () => {
      void loadOrders();
    });
    return unsubscribe;
  }, [customerPhone, hasActiveOrder]);

  // Smooth local progression when running without external Supabase credentials
  useEffect(() => {
    if (isSupabaseConfigured) return;

    const latest = orders[0];
    if (!latest || latest.status === 'Delivered' || latest.status === 'Cancelled') return;

    const sequence: OrderStatus[] = [
      'Pending',
      'Ready_for_Pickup',
      'Out_for_Delivery',
      'Delivered',
    ];
    const currentIndex = sequence.indexOf(latest.status);
    if (currentIndex === -1 || currentIndex >= sequence.length - 1) return;

    const delayMs = latest.status === 'Pending' ? 10000 : 8000;
    const timer = window.setTimeout(() => {
      void updateLocalDemoOrderStatus(latest.id, sequence[currentIndex + 1]);
    }, delayMs);

    return () => window.clearTimeout(timer);
  }, [orders]);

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

  const renderTimeline = (currentStepIdx: number, isDelivered: boolean) => (
    <div className="space-y-0.5 pl-1">
      {TIMELINE_STEPS.map((step, index) => {
        const Icon = step.icon;
        const isCompleted = index < currentStepIdx || (index === 1 && isDelivered);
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
                  className={`w-0.5 h-6 transition-colors duration-300 ${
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
    const normalizedStatus = String(order.status || '').trim().toLowerCase();
    const isCancelled = normalizedStatus === 'cancelled';
    const isStep2Highlighted = STEP_2_STATUSES.has(normalizedStatus);
    const isDelivered = normalizedStatus === 'delivered' || normalizedStatus === 'completed';
    const currentStepIdx = isStep2Highlighted ? 1 : 0;

    return (
      <section className="space-y-4">
        <h2 className="font-display text-sm font-extrabold text-[#1C1C1C]">
          Live Order Tracking
        </h2>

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
            renderTimeline(currentStepIdx, isDelivered)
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
                  View Rider GPS Pin
                  <ExternalLink className="w-3 h-3" />
                </a>
              )}
            </div>
          </div>

          {!isCancelled && (
            <div className="rounded-xl bg-neutral-100 px-3.5 py-2.5 text-xs font-semibold text-neutral-600 text-center">
              {isDelivered
                ? 'Delivered — Enjoy your meal!'
                : 'Order sent to restaurant — live tracking active.'}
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
          Live kitchen &amp; rider updates for +91 {customerPhone}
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
