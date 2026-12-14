import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  BellOff,
  BellRing,
  Bike,
  CheckCircle2,
  ChefHat,
  Clock,
  KeyRound,
  PackageCheck,
  RefreshCw,
  ShieldCheck,
  Store,
  Truck,
} from 'lucide-react';
import { triggerHaptic } from '../lib/haptics';
import {
  fetchOrdersForRestaurant,
  restaurantAcceptOrder,
  restaurantHandOverOrder,
  restaurantMarkOrderReady,
  subscribeToAllOrders,
} from '../lib/supabase';
import { Order, PortalMode, Restaurant } from '../types';
import { VegBadge } from './VegBadge';

interface RestaurantPanelProps {
  restaurants: Restaurant[];
  onSwitchPortal: (mode: PortalMode) => void;
}

const SELECTED_REST_STORAGE_KEY = 'bathindabite_restaurant_panel_id_v1';

type PanelTab = 'new' | 'preparing' | 'ready' | 'dispatched';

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

export const RestaurantPanel: React.FC<RestaurantPanelProps> = ({
  restaurants,
  onSwitchPortal,
}) => {
  const [selectedRestId, setSelectedRestId] = useState<string>(() => {
    try {
      return localStorage.getItem(SELECTED_REST_STORAGE_KEY) || 'all';
    } catch {
      return 'all';
    }
  });
  const [activeTab, setActiveTab] = useState<PanelTab>('new');
  const [orders, setOrders] = useState<Order[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyOrderId, setBusyOrderId] = useState<string | null>(null);
  const [pinInputs, setPinInputs] = useState<Record<string, string>>({});
  const [actionErrors, setActionErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    try {
      localStorage.setItem(SELECTED_REST_STORAGE_KEY, selectedRestId);
    } catch {
      // ignore storage errors
    }
  }, [selectedRestId]);

  const loadOrders = useCallback(async () => {
    const list = await fetchOrdersForRestaurant(selectedRestId);
    setOrders(list);
    setLoading(false);
  }, [selectedRestId]);

  useEffect(() => {
    setLoading(true);
    void loadOrders();
  }, [loadOrders]);

  // Real-time subscription + 5s polling for immediate customer order routing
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

  const grouped = useMemo(() => {
    const newOrders: Order[] = [];
    const preparingOrders: Order[] = [];
    const readyOrders: Order[] = [];
    const dispatchedOrders: Order[] = [];

    for (const order of orders) {
      const norm = normalizeStatus(order.status);
      if (norm === 'pending' || norm === 'placed') {
        newOrders.push(order);
      } else if (norm === 'accepted' || norm === 'preparing') {
        preparingOrders.push(order);
      } else if (norm === 'ready' || norm === 'ready_for_pickup') {
        readyOrders.push(order);
      } else if (norm !== 'cancelled') {
        dispatchedOrders.push(order);
      }
    }

    return {
      new: newOrders,
      preparing: preparingOrders,
      ready: readyOrders,
      dispatched: dispatchedOrders,
    };
  }, [orders]);

  const visibleOrders = grouped[activeTab];

  const handleAccept = async (order: Order) => {
    triggerHaptic(18);
    setBusyOrderId(order.id);
    setActionErrors((prev) => ({ ...prev, [order.id]: '' }));
    const res = await restaurantAcceptOrder(order.id, order.order_id);
    if (!res.ok) {
      setActionErrors((prev) => ({
        ...prev,
        [order.id]: res.error || 'Could not accept order.',
      }));
    } else {
      await loadOrders();
      setActiveTab('preparing');
    }
    setBusyOrderId(null);
  };

  const handleMarkReady = async (order: Order) => {
    triggerHaptic(20);
    setBusyOrderId(order.id);
    setActionErrors((prev) => ({ ...prev, [order.id]: '' }));
    const res = await restaurantMarkOrderReady(order.id, order.order_id);
    if (!res.ok) {
      setActionErrors((prev) => ({
        ...prev,
        [order.id]: res.error || 'Could not mark order ready.',
      }));
    } else {
      await loadOrders();
      setActiveTab('ready');
    }
    setBusyOrderId(null);
  };

  const handleHandOver = async (order: Order) => {
    triggerHaptic(20);
    const enteredPin = (pinInputs[order.id] || '').trim();
    setBusyOrderId(order.id);
    setActionErrors((prev) => ({ ...prev, [order.id]: '' }));
    const res = await restaurantHandOverOrder(order, enteredPin);
    if (!res.ok) {
      setActionErrors((prev) => ({
        ...prev,
        [order.id]: res.error || 'Pickup PIN verification failed.',
      }));
    } else {
      setPinInputs((prev) => {
        const next = { ...prev };
        delete next[order.id];
        return next;
      });
      await loadOrders();
    }
    setBusyOrderId(null);
  };

  return (
    <div className="min-h-screen pb-16 bg-[#F4F5F7]">
      {/* Dark Partner Header */}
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
                <Store className="w-4 h-4 text-[#FF5200] shrink-0" />
                <span>Restaurant Panel</span>
              </h1>
              <p className="text-[11px] text-white/65 truncate">
                Accept, prepare &amp; verify rider Pickup PIN
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => onSwitchPortal('rider')}
              className="px-2.5 py-1.5 rounded-xl bg-[#1BA672] text-white text-[11px] font-extrabold inline-flex items-center gap-1 active:scale-95 transition-transform"
            >
              <Bike className="w-3.5 h-3.5" />
              <span>Rider App</span>
            </button>
            <button
              type="button"
              onClick={() => void loadOrders()}
              aria-label="Refresh restaurant orders"
              className="w-8 h-8 rounded-xl bg-white/10 hover:bg-white/15 flex items-center justify-center"
            >
              <RefreshCw className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Kitchen Selector */}
        <select
          aria-label="Select restaurant kitchen"
          value={selectedRestId}
          onChange={(e) => setSelectedRestId(e.target.value)}
          className="w-full min-h-[40px] rounded-xl bg-white/10 border border-white/15 px-3 text-xs font-bold text-white focus:outline-none focus:border-[#FF5200]"
        >
          <option value="all" className="text-[#1C1C1C]">
            All Bathinda Kitchens ({orders.length} orders)
          </option>
          {restaurants.map((r) => (
            <option key={r.id} value={r.id} className="text-[#1C1C1C]">
              {r.name} ({r.locality})
            </option>
          ))}
        </select>

        {/* Lifecycle Stage Tabs */}
        <div className="grid grid-cols-4 gap-1.5">
          {(
            [
              { id: 'new', label: 'New', count: grouped.new.length },
              { id: 'preparing', label: 'Preparing', count: grouped.preparing.length },
              { id: 'ready', label: 'Ready', count: grouped.ready.length },
              { id: 'dispatched', label: 'Handed', count: grouped.dispatched.length },
            ] as const
          ).map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`min-h-[38px] rounded-xl px-2 py-1 text-[11px] font-extrabold flex items-center justify-center gap-1 transition-colors ${
                  active
                    ? 'bg-white text-[#111315]'
                    : 'bg-white/10 text-white/75 hover:bg-white/15'
                }`}
              >
                <span>{tab.label}</span>
                {tab.count > 0 && (
                  <span
                    className={`min-w-[18px] h-[18px] px-1 rounded-full text-[10px] font-extrabold flex items-center justify-center tabular-nums ${
                      active
                        ? 'bg-[#E23744] text-white'
                        : 'bg-white/20 text-white'
                    }`}
                  >
                    {tab.count}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </header>

      <div className="p-4 space-y-3.5">
        {loading ? (
          <div className="space-y-3">
            {[0, 1].map((idx) => (
              <div key={idx} className="rounded-2xl bg-white p-4 shadow-xs space-y-3 animate-pulse">
                <div className="h-4 w-1/2 bg-neutral-200 rounded" />
                <div className="h-16 w-full bg-neutral-100 rounded-xl" />
              </div>
            ))}
          </div>
        ) : visibleOrders.length === 0 ? (
          <div className="rounded-2xl bg-white p-8 text-center shadow-xs border border-neutral-200/70 space-y-2">
            <ChefHat className="w-8 h-8 text-neutral-300 mx-auto" />
            <h2 className="font-display text-sm font-extrabold text-[#1C1C1C]">
              No orders in this stage
            </h2>
            <p className="text-xs text-neutral-500">
              New customer orders appear here immediately without alerting riders until you mark them ready.
            </p>
          </div>
        ) : (
          visibleOrders.map((order) => {
            const norm = normalizeStatus(order.status);
            const displayId = order.order_id || `#${order.id.slice(0, 8).toUpperCase()}`;
            const expectedPin = String(order.pickup_pin || '').trim();
            const enteredPin = (pinInputs[order.id] || '').trim();
            const isPinMatched = !expectedPin || enteredPin === expectedPin;
            const isBusy = busyOrderId === order.id;
            const errMsg = actionErrors[order.id];

            return (
              <article
                key={order.id}
                className="rounded-2xl bg-white p-4 shadow-xs border border-neutral-200/80 space-y-3"
              >
                <div className="flex items-start justify-between gap-2 pb-2.5 border-b border-neutral-100">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 flex-wrap text-[11px]">
                      <span className="font-extrabold text-[#1C1C1C] tabular-nums">
                        {displayId}
                      </span>
                      <span className="text-neutral-300">·</span>
                      <span className="font-medium text-neutral-500">
                        {formatClock(order.created_at)}
                      </span>
                      <span className="text-neutral-300">·</span>
                      <span className="font-bold text-[#E23744] truncate">
                        {order.restaurant_name}
                      </span>
                    </div>
                    <p className="text-xs font-bold text-neutral-700 mt-0.5 truncate">
                      {order.customer_name} · {order.locality}
                    </p>
                  </div>

                  <span className="font-display text-sm font-extrabold text-[#1C1C1C] tabular-nums shrink-0">
                    ₹{order.grand_total}
                  </span>
                </div>

                {/* Items */}
                <div className="rounded-xl bg-[#F4F5F7] p-3 space-y-1.5 text-xs">
                  {order.items_json.map((it, idx) => (
                    <div
                      key={`${it.id}-${idx}`}
                      className="flex items-center justify-between gap-2"
                    >
                      <div className="flex items-center gap-1.5 min-w-0">
                        <VegBadge isVeg={it.is_veg} size="sm" />
                        <span className="font-semibold text-[#1C1C1C] truncate">
                          {it.quantity ?? it.qty ?? 1} × {it.name}
                        </span>
                      </div>
                      <span className="font-bold tabular-nums text-neutral-700 shrink-0">
                        ₹{it.price * (it.quantity ?? it.qty ?? 1)}
                      </span>
                    </div>
                  ))}
                  {order.instructions && (
                    <p className="text-[11px] font-medium text-amber-800 bg-amber-50 border border-amber-200/70 rounded-lg px-2 py-1 mt-1">
                      Note: {order.instructions}
                    </p>
                  )}
                </div>

                {/* Stage 1: Pending -> Accept Order (No Rider Alert Yet) */}
                {(norm === 'pending' || norm === 'placed') && (
                  <div className="space-y-2.5">
                    <div className="rounded-xl bg-neutral-100 px-3 py-2 flex items-center gap-2 text-[11px] font-semibold text-neutral-600">
                      <BellOff className="w-3.5 h-3.5 text-neutral-500 shrink-0" />
                      <span>Restaurant only — Riders are NOT alerted yet</span>
                    </div>
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleAccept(order)}
                      className="w-full min-h-[46px] rounded-xl bg-[#1BA672] text-white font-display text-sm font-extrabold flex items-center justify-center gap-2 shadow-sm active:scale-[0.98] transition-transform disabled:opacity-60"
                    >
                      <CheckCircle2 className="w-4 h-4" />
                      <span>{isBusy ? 'Accepting...' : 'Accept Order'}</span>
                    </button>
                  </div>
                )}

                {/* Stage 2: Accepted / Preparing -> Mark Ready (Triggers Rider Alert) */}
                {(norm === 'accepted' || norm === 'preparing') && (
                  <div className="space-y-2.5">
                    <div className="rounded-xl bg-amber-50 border border-amber-200/80 px-3 py-2 flex items-center justify-between gap-2 text-[11px] font-semibold text-amber-800">
                      <span className="inline-flex items-center gap-1.5">
                        <BellOff className="w-3.5 h-3.5 shrink-0" />
                        <span>Preparing · Rider alert held until Ready</span>
                      </span>
                      {order.accepted_at && (
                        <span className="tabular-nums text-[10px] text-amber-700">
                          {formatClock(order.accepted_at)}
                        </span>
                      )}
                    </div>
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleMarkReady(order)}
                      className="w-full min-h-[46px] rounded-xl bg-[#FF5200] text-white font-display text-sm font-extrabold flex items-center justify-center gap-2 shadow-sm active:scale-[0.98] transition-transform disabled:opacity-60"
                    >
                      <PackageCheck className="w-4 h-4" />
                      <span>{isBusy ? 'Updating...' : 'Mark Ready & Alert Rider'}</span>
                    </button>
                  </div>
                )}

                {/* Stage 3: Ready_for_Pickup -> PIN Verification & Hand Over to Rider */}
                {(norm === 'ready' || norm === 'ready_for_pickup') && (
                  <div className="space-y-3">
                    <div className="rounded-xl bg-teal-50 border border-teal-200 px-3 py-2.5 space-y-1">
                      <div className="flex items-center justify-between gap-2 text-[11px] font-bold text-teal-800">
                        <span className="inline-flex items-center gap-1.5">
                          <BellRing className="w-3.5 h-3.5 shrink-0" />
                          <span>
                            {order.rider_id
                              ? `Rider Assigned: ${order.rider_name || 'BathindaBite Rider'}`
                              : 'Alert sent to riders — waiting for acceptance'}
                          </span>
                        </span>
                        {order.ready_at && (
                          <span className="tabular-nums text-[10px]">
                            Ready {formatClock(order.ready_at)}
                          </span>
                        )}
                      </div>
                      {order.rider_phone && (
                        <p className="text-[11px] text-teal-700 tabular-nums">
                          Rider Phone: {order.rider_phone}
                        </p>
                      )}
                    </div>

                    {/* Pickup PIN Verification Box */}
                    <div className="rounded-xl border border-neutral-200 bg-[#F9FAFB] p-3 space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold text-[#1C1C1C] inline-flex items-center gap-1.5">
                          <KeyRound className="w-3.5 h-3.5 text-[#E23744]" />
                          <span>Expected Pickup PIN</span>
                        </span>
                        <span className="rounded-lg bg-[#111315] text-white font-mono text-sm font-extrabold tracking-[0.2em] px-2.5 py-1 tabular-nums">
                          {expectedPin || '----'}
                        </span>
                      </div>

                      {expectedPin && (
                        <div className="space-y-1">
                          <input
                            type="text"
                            inputMode="numeric"
                            maxLength={4}
                            value={pinInputs[order.id] || ''}
                            onChange={(e) => {
                              const digits = e.target.value.replace(/\D/g, '').slice(0, 4);
                              setPinInputs((prev) => ({ ...prev, [order.id]: digits }));
                              if (actionErrors[order.id]) {
                                setActionErrors((prev) => ({ ...prev, [order.id]: '' }));
                              }
                            }}
                            placeholder="Enter 4-digit PIN from rider"
                            aria-label={`Verify pickup PIN for order ${displayId}`}
                            className={`w-full min-h-[42px] rounded-xl border bg-white px-3 text-sm font-extrabold tracking-[0.2em] text-center tabular-nums focus:outline-none ${
                              enteredPin.length === 4
                                ? isPinMatched
                                  ? 'border-[#1BA672] text-[#1BA672]'
                                  : 'border-[#E23744] text-[#E23744]'
                                : 'border-neutral-300 text-[#1C1C1C] focus:border-[#111315]'
                            }`}
                          />
                          {enteredPin.length === 4 && (
                            <p
                              className={`text-[11px] font-bold text-center ${
                                isPinMatched ? 'text-[#1BA672]' : 'text-[#E23744]'
                              }`}
                            >
                              {isPinMatched
                                ? 'Pickup PIN matched — ready to hand over'
                                : 'PIN mismatch — check with rider'}
                            </p>
                          )}
                        </div>
                      )}

                      <button
                        type="button"
                        disabled={isBusy || (Boolean(expectedPin) && !isPinMatched)}
                        onClick={() => void handleHandOver(order)}
                        className={`w-full min-h-[46px] rounded-xl font-display text-sm font-extrabold flex items-center justify-center gap-2 transition-transform ${
                          Boolean(expectedPin) && !isPinMatched
                            ? 'bg-neutral-200 text-neutral-500 cursor-not-allowed'
                            : 'bg-[#1BA672] text-white shadow-sm active:scale-[0.98]'
                        }`}
                      >
                        <ShieldCheck className="w-4 h-4" />
                        <span>{isBusy ? 'Handing over...' : 'Hand Over to Rider'}</span>
                      </button>
                    </div>
                  </div>
                )}

                {/* Stage 4: Handed Over / Out for Delivery / Delivered */}
                {norm !== 'pending' &&
                  norm !== 'placed' &&
                  norm !== 'accepted' &&
                  norm !== 'preparing' &&
                  norm !== 'ready' &&
                  norm !== 'ready_for_pickup' && (
                    <div className="rounded-xl bg-[#24963F]/10 border border-[#24963F]/25 px-3 py-2.5 space-y-1 text-xs text-[#24963F]">
                      <div className="flex items-center justify-between gap-2 font-extrabold">
                        <span className="inline-flex items-center gap-1.5">
                          <Truck className="w-4 h-4" />
                          <span>
                            {norm === 'delivered' || norm === 'completed'
                              ? 'Delivered to Customer'
                              : norm === 'arriving_nearby'
                                ? 'Rider Arriving Nearby'
                                : 'Handed Over · Out for Delivery'}
                          </span>
                        </span>
                        {expectedPin && (
                          <span className="font-mono text-[11px] bg-white px-2 py-0.5 rounded-md border border-[#24963F]/20">
                            PIN {expectedPin}
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-3 text-[11px] text-[#24963F]/90 flex-wrap">
                        {order.rider_name && <span>Rider: {order.rider_name}</span>}
                        {order.handed_over_at && (
                          <span className="inline-flex items-center gap-1 tabular-nums">
                            <Clock className="w-3 h-3" />
                            Handed over {formatClock(order.handed_over_at)}
                          </span>
                        )}
                        {order.delivered_at && (
                          <span className="tabular-nums">
                            · Delivered {formatClock(order.delivered_at)}
                          </span>
                        )}
                      </div>
                    </div>
                  )}

                {errMsg && (
                  <p className="text-xs font-bold text-[#E23744] bg-[#E23744]/10 border border-[#E23744]/20 rounded-xl px-3 py-2">
                    {errMsg}
                  </p>
                )}
              </article>
            );
          })
        )}
      </div>
    </div>
  );
};
