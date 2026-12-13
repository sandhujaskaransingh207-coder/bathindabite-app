import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronRight, Home, ReceiptText, Search, User } from 'lucide-react';
import { HomeFeed } from './components/HomeFeed';
import { LoginScreen } from './components/LoginScreen';
import { OrdersScreen } from './components/OrdersScreen';
import { getItemSellingPrice } from './components/PriceComparisonLine';
import { ProfileScreen } from './components/ProfileScreen';
import { ReplaceCartSheet } from './components/ReplaceCartSheet';
import { RestaurantMenu } from './components/RestaurantMenu';
import { SearchScreen } from './components/SearchScreen';
import { OfflineIndicator } from './components/VegBadge';
import {
  loadSavedLocation,
  saveLocation,
} from './lib/location';
import { triggerHaptic } from './lib/haptics';
import {
  createOrder,
  fetchCustomerProfile,
  fetchMenuItemsByRestaurant,
  fetchOrdersByPhone,
  fetchRestaurants,
  getCachedRestaurants,
  getSavedSession,
  saveSessionLocally,
  SupabaseOrderError,
} from './lib/supabase';
import {
  AppTab,
  CartItem,
  CustomerSession,
  LocationData,
  MenuItem,
  Order,
  PendingBufferOrder,
  Restaurant,
} from './types';

const LocationSheet = lazy(() =>
  import('./components/LocationSheet').then((m) => ({
    default: m.LocationSheet,
  }))
);

const CartCheckoutSheet = lazy(() =>
  import('./components/CartCheckoutSheet').then((m) => ({
    default: m.CartCheckoutSheet,
  }))
);

const PENDING_BUFFER_KEY = 'bathindabite_pending_buffer_order_v1';

function loadPendingBuffer(phone?: string): PendingBufferOrder | null {
  if (!phone) return null;
  try {
    const raw = localStorage.getItem(PENDING_BUFFER_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as PendingBufferOrder;
    const bufPhone = String(parsed?.payload?.customer_phone || '').replace(/\D/g, '').slice(-10);
    const curPhone = String(phone).replace(/\D/g, '').slice(-10);
    if (!bufPhone || bufPhone !== curPhone) return null;
    return parsed;
  } catch {
    return null;
  }
}

function savePendingBuffer(order: PendingBufferOrder | null) {
  try {
    if (!order) {
      localStorage.removeItem(PENDING_BUFFER_KEY);
    } else {
      localStorage.setItem(PENDING_BUFFER_KEY, JSON.stringify(order));
    }
  } catch {
    // ignore storage errors
  }
}

export default function App() {
  const [session, setSession] = useState<CustomerSession | null>(() => getSavedSession());
  const [activeTab, setActiveTab] = useState<AppTab>('home');
  const [restaurants, setRestaurants] = useState<Restaurant[]>(() => getCachedRestaurants());
  const [loadingRestaurants, setLoadingRestaurants] = useState<boolean>(
    () => getCachedRestaurants().length === 0
  );
  const [menuCache, setMenuCache] = useState<Record<string, MenuItem[]>>({});
  const [menuErrors, setMenuErrors] = useState<Record<string, string | null>>({});
  const [loadingMenuForId, setLoadingMenuForId] = useState<string | null>(null);
  const [selectedRestaurant, setSelectedRestaurant] = useState<Restaurant | null>(null);

  const [location, setLocation] = useState<LocationData | null>(() => loadSavedLocation());
  const [detectingLocation, setDetectingLocation] = useState(false);
  const [gpsError, setGpsError] = useState<string | null>(null);
  const [showLocationSheet, setShowLocationSheet] = useState(false);
  const [hasOpenedLocationSheet, setHasOpenedLocationSheet] = useState(false);

  const [cart, setCart] = useState<CartItem[]>([]);
  const [cartRestaurantId, setCartRestaurantId] = useState<string | null>(null);
  const [pendingReplaceItem, setPendingReplaceItem] = useState<MenuItem | null>(null);
  const [showCartSheet, setShowCartSheet] = useState(false);
  const [hasOpenedCartSheet, setHasOpenedCartSheet] = useState(false);
  const [activeOrderCount, setActiveOrderCount] = useState(0);

  const [pendingBufferOrder, setPendingBufferOrder] = useState<PendingBufferOrder | null>(() =>
    loadPendingBuffer(getSavedSession()?.phone)
  );
  const [bufferSecondsLeft, setBufferSecondsLeft] = useState<number>(() => {
    const existing = loadPendingBuffer(getSavedSession()?.phone);
    return existing ? Math.max(0, Math.ceil((existing.expires_at - Date.now()) / 1000)) : 0;
  });
  const [dispatchingBuffer, setDispatchingBuffer] = useState(false);
  const [dispatchError, setDispatchError] = useState<{ message: string; details?: string } | null>(
    null
  );
  const [cancelledBufferOrder, setCancelledBufferOrder] = useState<PendingBufferOrder | null>(null);
  const [confirmedOnlineOrder, setConfirmedOnlineOrder] = useState<Order | null>(null);
  const [showCartBar, setShowCartBar] = useState(true);
  const dispatchLockRef = useRef(false);
  const lastScrollYRef = useRef(0);

  // Homepage: render cached restaurants instantly, then quietly refresh from Supabase in background (never preload menu_items)
  useEffect(() => {
    let cancelled = false;
    void fetchRestaurants().then((data) => {
      if (!cancelled) {
        setRestaurants(data);
        setLoadingRestaurants(false);
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const loadMenuForRestaurant = useCallback((rest: Restaurant, forceRefresh = false) => {
    if (!forceRefresh && menuCache[rest.id] && menuCache[rest.id].length > 0) {
      return;
    }

    setLoadingMenuForId(rest.id);
    setMenuErrors((prev) => ({ ...prev, [rest.id]: null }));

    void fetchMenuItemsByRestaurant(rest.id).then(({ items, error }) => {
      if (error) {
        setMenuErrors((prev) => ({ ...prev, [rest.id]: error }));
      } else {
        setMenuCache((prev) => ({
          ...prev,
          [rest.id]: items,
        }));
      }
      setLoadingMenuForId((current) => (current === rest.id ? null : current));
    });
  }, [menuCache]);

  // Keep in-memory menuCache order_count in sync immediately after orders complete
  useEffect(() => {
    const handleMenuCountsUpdated = (event: Event) => {
      const customEvent = event as CustomEvent<{ deltas?: Record<string, number> }>;
      const deltas = customEvent.detail?.deltas;
      if (!deltas || Object.keys(deltas).length === 0) return;

      setMenuCache((prev) => {
        let anyChanged = false;
        const next: Record<string, MenuItem[]> = {};
        for (const [restId, list] of Object.entries(prev)) {
          let listChanged = false;
          const updatedList = list.map((item) => {
            const delta = deltas[item.id];
            if (!delta) return item;
            listChanged = true;
            anyChanged = true;
            return {
              ...item,
              order_count: (item.order_count ?? 0) + delta,
            };
          });
          next[restId] = listChanged ? updatedList : list;
        }
        return anyChanged ? next : prev;
      });
    };

    window.addEventListener('bathindabite-menu-counts-updated', handleMenuCountsUpdated);
    return () => {
      window.removeEventListener('bathindabite-menu-counts-updated', handleMenuCountsUpdated);
    };
  }, []);

  // Load menu items on-demand only AFTER a user taps on a specific restaurant card
  const handleSelectRestaurant = useCallback(
    (rest: Restaurant) => {
      setRestaurants((prev) =>
        prev.some((r) => r.id === rest.id) ? prev : [...prev, rest]
      );
      setSelectedRestaurant(rest);
      setShowCartBar(true);
      window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
      loadMenuForRestaurant(rest);
    },
    [loadMenuForRestaurant]
  );

  // Restore saved customer profile and only auto-detect GPS if no location is saved yet
  useEffect(() => {
    if (!session) return;
    const savedLoc = loadSavedLocation();
    void fetchCustomerProfile(session.phone).then((profile) => {
      if (profile) {
        setSession(profile);
        if (!savedLoc && profile.customer_lat && profile.customer_lng) {
          const restoredLoc: LocationData = {
            label: `${profile.locality || 'Model Town Phase 1'}, Bathinda`,
            full_address: profile.saved_address || `${profile.locality}, Bathinda`,
            locality: profile.locality || 'Model Town Phase 1',
            latitude: profile.customer_lat,
            longitude: profile.customer_lng,
            maps_link: `https://www.google.com/maps?q=${profile.customer_lat},${profile.customer_lng}`,
            source: 'manual',
            updated_at: new Date().toISOString(),
          };
          saveLocation(restoredLoc);
          setLocation(restoredLoc);
        }
      }
    });
  }, [session?.phone]);

  const dispatchPendingOrderToSupabase = useCallback(async (buffered: PendingBufferOrder) => {
    if (dispatchLockRef.current) return;
    dispatchLockRef.current = true;
    setDispatchingBuffer(true);
    setDispatchError(null);

    try {
      await createOrder(buffered.payload);
      savePendingBuffer(null);
      setPendingBufferOrder(null);
      setBufferSecondsLeft(0);
    } catch (err) {
      if (err instanceof SupabaseOrderError) {
        const extra = [err.details, err.hint, err.code ? `Code: ${err.code}` : null]
          .filter(Boolean)
          .join(' | ');
        setDispatchError({
          message: err.message,
          details: extra || undefined,
        });
      } else if (err instanceof Error) {
        setDispatchError({ message: err.message });
      } else {
        setDispatchError({
          message: 'Unable to send order to Supabase. Please retry.',
        });
      }
    } finally {
      setDispatchingBuffer(false);
      dispatchLockRef.current = false;
    }
  }, []);

  // Tick 30-second countdown buffer and auto-send to Supabase when it hits 0
  useEffect(() => {
    if (!pendingBufferOrder) {
      setBufferSecondsLeft(0);
      return;
    }

    const updateRemaining = () => {
      const remaining = Math.max(0, Math.ceil((pendingBufferOrder.expires_at - Date.now()) / 1000));
      setBufferSecondsLeft(remaining);
      if (remaining === 0 && !dispatchError && !dispatchLockRef.current) {
        void dispatchPendingOrderToSupabase(pendingBufferOrder);
      }
    };

    updateRemaining();
    const intervalId = window.setInterval(updateRemaining, 250);
    return () => window.clearInterval(intervalId);
  }, [pendingBufferOrder, dispatchError, dispatchPendingOrderToSupabase]);

  // Track active order count for bottom nav badge without opening Realtime channels outside Order Tracking
  useEffect(() => {
    if (!session) return;
    const syncOrderCount = async () => {
      const orders = await fetchOrdersByPhone(session.phone);
      const activeDbOrders = orders.filter(
        (o) =>
          !['delivered', 'completed', 'cancelled'].includes(
            String(o.status || '').trim().toLowerCase()
          )
      ).length;
      setActiveOrderCount(activeDbOrders + (pendingBufferOrder ? 1 : 0));
    };
    void syncOrderCount();
    const handleOrdersUpdated = () => {
      void syncOrderCount();
    };
    window.addEventListener('bathindabite-orders-updated', handleOrdersUpdated);
    return () => {
      window.removeEventListener('bathindabite-orders-updated', handleOrdersUpdated);
    };
  }, [session?.phone, pendingBufferOrder, activeTab]);

  const restaurantMap = useMemo(() => {
    const map = new Map<string, Restaurant>();
    restaurants.forEach((r) => {
      map.set(r.id, r);
      if (r.restaurant_id) map.set(r.restaurant_id, r);
    });
    return map;
  }, [restaurants]);

  const cartRestaurant = useMemo(() => {
    if (!cartRestaurantId) return null;
    const found = restaurantMap.get(cartRestaurantId);
    if (found) return found;
    if (selectedRestaurant && selectedRestaurant.id === cartRestaurantId) {
      return selectedRestaurant;
    }
    const firstCartItem = cart[0]?.item;
    if (firstCartItem) {
      return {
        id: cartRestaurantId,
        name: firstCartItem.restaurant_name || 'Bathinda Kitchen',
        locality: 'Bathinda',
        cuisines: [],
        image_url: firstCartItem.image || firstCartItem.image_url || '',
        is_open: true,
        rating: 4.3,
        delivery_time: '25-30 mins',
        min_order: 99,
        is_pure_veg: firstCartItem.is_veg,
        starting_price: getItemSellingPrice(firstCartItem) || 99,
        delivery_minutes_max: 30,
      };
    }
    return null;
  }, [cartRestaurantId, restaurantMap, selectedRestaurant, cart]);
  const cartItemCount = cart.reduce((sum, c) => sum + c.quantity, 0);
  const cartItemTotal = cart.reduce(
    (sum, c) => sum + getItemSellingPrice(c.item) * c.quantity,
    0
  );

  // Track vertical scroll direction to hide View Cart bar while scrolling down and reveal immediately on scroll up
  useEffect(() => {
    lastScrollYRef.current = Math.max(0, window.scrollY);
    const handleScroll = () => {
      const currentScrollY = Math.max(0, window.scrollY);
      const lastScrollY = lastScrollYRef.current;

      if (currentScrollY <= 16) {
        setShowCartBar(true);
        lastScrollYRef.current = currentScrollY;
        return;
      }

      if (currentScrollY > lastScrollY + 8) {
        setShowCartBar(false);
        lastScrollYRef.current = currentScrollY;
      } else if (currentScrollY < lastScrollY - 3) {
        setShowCartBar(true);
        lastScrollYRef.current = currentScrollY;
      }
    };

    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => window.removeEventListener('scroll', handleScroll);
  }, []);

  // Immediately reveal View Cart bar whenever cart items are added/updated or views switch
  useEffect(() => {
    if (cartItemCount > 0) {
      setShowCartBar(true);
    }
  }, [cartItemCount, cartItemTotal]);

  const handleAddItem = (item: MenuItem) => {
    const itemRestaurant = restaurantMap.get(item.restaurant_id);
    if (itemRestaurant && !itemRestaurant.is_open) return;
    if (item.is_available === false || item.in_stock === false) return;

    const itemCanonicalId = itemRestaurant?.id || item.restaurant_id;
    const cartCanonicalId = cartRestaurant?.id || cartRestaurantId;

    if (cart.length > 0 && cartCanonicalId && cartCanonicalId !== itemCanonicalId) {
      setPendingReplaceItem(item);
      return;
    }

    triggerHaptic(20);
    setShowCartBar(true);
    setCartRestaurantId(itemCanonicalId);
    setCart((prev) => {
      const existing = prev.find((c) => c.item.id === item.id);
      if (existing) {
        return prev.map((c) =>
          c.item.id === item.id ? { ...c, quantity: c.quantity + 1 } : c
        );
      }
      return [...prev, { item, quantity: 1 }];
    });
  };

  const handleDecrementItem = (itemId: string) => {
    setShowCartBar(true);
    setCart((prev) => {
      const next = prev
        .map((c) => (c.item.id === itemId ? { ...c, quantity: c.quantity - 1 } : c))
        .filter((c) => c.quantity > 0);
      if (next.length === 0) {
        setCartRestaurantId(null);
      }
      return next;
    });
  };

  const handleConfirmReplaceCart = () => {
    if (!pendingReplaceItem) return;
    triggerHaptic(20);
    setShowCartBar(true);
    const itemRestaurant = restaurantMap.get(pendingReplaceItem.restaurant_id);
    const canonicalRestId = itemRestaurant?.id || pendingReplaceItem.restaurant_id;
    setCart([{ item: pendingReplaceItem, quantity: 1 }]);
    setCartRestaurantId(canonicalRestId);
    setPendingReplaceItem(null);
  };

  const handleClearCart = () => {
    setCart([]);
    setCartRestaurantId(null);
    setShowCartSheet(false);
  };

  const handleLogout = () => {
    saveSessionLocally(null);
    savePendingBuffer(null);
    setPendingBufferOrder(null);
    setCancelledBufferOrder(null);
    setConfirmedOnlineOrder(null);
    setDispatchError(null);
    setSession(null);
    setCart([]);
    setCartRestaurantId(null);
    setSelectedRestaurant(null);
    setActiveTab('home');
  };

  const selectedRestaurantItems = useMemo(() => {
    if (!selectedRestaurant) return [];
    return (
      menuCache[selectedRestaurant.id] ||
      (selectedRestaurant.restaurant_id
        ? menuCache[selectedRestaurant.restaurant_id]
        : undefined) ||
      []
    );
  }, [selectedRestaurant, menuCache]);

  const openLocationSheet = useCallback(() => {
    setHasOpenedLocationSheet(true);
    setShowLocationSheet(true);
  }, []);

  const openCartSheet = useCallback(() => {
    setHasOpenedCartSheet(true);
    setShowCartSheet(true);
  }, []);

  return (
    <div className="min-h-screen w-full bg-[#E8EAEE]">
      {/* Strictly Mobile-App-Styled Centered Container */}
      <div className="max-w-md mx-auto w-full min-h-screen bg-[#F4F5F7] shadow-2xl relative overflow-x-clip">
        <OfflineIndicator />

        {!session ? (
          <LoginScreen
            onVerified={(verifiedSession) => {
              saveSessionLocally(verifiedSession);
              setSession(verifiedSession);
              setActiveTab('home');
            }}
          />
        ) : (
          <>
            {/* Active Screen Content */}
            {selectedRestaurant ? (
              <RestaurantMenu
                restaurant={selectedRestaurant}
                items={selectedRestaurantItems}
                loading={loadingMenuForId === selectedRestaurant.id}
                error={menuErrors[selectedRestaurant.id] || null}
                onRetry={() => loadMenuForRestaurant(selectedRestaurant, true)}
                cart={cart}
                hasCartItems={cartItemCount > 0}
                isCartBarVisible={cartItemCount > 0 && !showCartSheet && showCartBar}
                onBack={() => {
                  setSelectedRestaurant(null);
                  setShowCartBar(true);
                }}
                onAddItem={handleAddItem}
                onDecrementItem={handleDecrementItem}
              />
            ) : activeTab === 'home' ? (
              <HomeFeed
                restaurants={restaurants}
                cart={cart}
                loading={loadingRestaurants}
                location={location}
                detectingLocation={detectingLocation}
                activeOrderCount={activeOrderCount}
                isCartBarVisible={cartItemCount > 0 && !showCartSheet && showCartBar}
                onOpenLocationSheet={openLocationSheet}
                onOpenSearch={() => setActiveTab('search')}
                onOpenOrders={() => {
                  setConfirmedOnlineOrder(null);
                  setSelectedRestaurant(null);
                  setActiveTab('orders');
                  setShowCartBar(true);
                  window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
                }}
                onSelectRestaurant={handleSelectRestaurant}
                onAddItem={handleAddItem}
                onDecrementItem={handleDecrementItem}
              />
            ) : activeTab === 'search' ? (
              <SearchScreen
                restaurants={restaurants}
                cart={cart}
                activeOrderCount={activeOrderCount}
                onSelectRestaurant={handleSelectRestaurant}
                onAddItem={handleAddItem}
                onDecrementItem={handleDecrementItem}
                onOpenOrders={() => {
                  setConfirmedOnlineOrder(null);
                  setSelectedRestaurant(null);
                  setActiveTab('orders');
                  setShowCartBar(true);
                  window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
                }}
              />
            ) : activeTab === 'orders' ? (
              <OrdersScreen
                customerPhone={session.phone}
                restaurants={restaurants}
                pendingBufferOrder={pendingBufferOrder}
                confirmedOrder={confirmedOnlineOrder}
                bufferSecondsLeft={bufferSecondsLeft}
                dispatchingBuffer={dispatchingBuffer}
                dispatchError={dispatchError}
                cancelledBufferOrder={cancelledBufferOrder}
                onCancelBufferOrder={() => {
                  if (pendingBufferOrder) {
                    setCancelledBufferOrder(pendingBufferOrder);
                  }
                  savePendingBuffer(null);
                  setPendingBufferOrder(null);
                  setBufferSecondsLeft(0);
                  setDispatchError(null);
                  dispatchLockRef.current = false;
                }}
                onRetryBufferDispatch={() => {
                  if (pendingBufferOrder) {
                    void dispatchPendingOrderToSupabase(pendingBufferOrder);
                  }
                }}
                onBrowseHome={() => {
                  setCancelledBufferOrder(null);
                  setActiveTab('home');
                }}
              />
            ) : (
              <ProfileScreen
                session={session}
                location={location}
                onUpdateSession={setSession}
                onOpenLocationSheet={openLocationSheet}
                onLogout={handleLogout}
              />
            )}

            {/* Scroll-Direction Smart Floating Dark Bottom Cart Pill */}
            {cartItemCount > 0 && !showCartSheet && (
              <div
                className={`fixed left-3 right-3 bottom-[72px] z-40 mx-auto max-w-[424px] transition-all duration-200 ease-out ${
                  showCartBar
                    ? 'translate-y-0 opacity-100 pointer-events-auto'
                    : 'translate-y-24 opacity-0 pointer-events-none'
                }`}
              >
                <button
                  type="button"
                  onClick={openCartSheet}
                  className="w-full min-h-[52px] rounded-2xl bg-[#1C1C1C] text-white px-4 py-3 shadow-xl shadow-black/25 border border-white/10 flex items-center justify-between active:scale-[0.98] transition-transform"
                >
                  <div className="flex items-center gap-2 text-xs font-extrabold tracking-wide uppercase tabular-nums">
                    <span>
                      {cartItemCount} {cartItemCount === 1 ? 'ITEM' : 'ITEMS'}
                    </span>
                    <span className="text-white/40">|</span>
                    <span className="text-sm font-extrabold">₹{cartItemTotal}</span>
                  </div>
                  <div className="flex items-center gap-1 text-sm font-extrabold text-[#22C55E]">
                    <span>View Cart</span>
                    <ChevronRight className="w-4 h-4 stroke-[2.75]" />
                  </div>
                </button>
              </div>
            )}

            {/* Rock-Solid Fixed Bottom Navigation Bar */}
            <nav
              aria-label="Primary navigation"
              className="fixed bottom-0 left-0 right-0 z-50 mx-auto max-w-md bg-white border-t border-gray-200 pb-[env(safe-area-inset-bottom)]"
            >
              <div className="grid grid-cols-4 items-center h-16 px-2">
                {(
                  [
                    { id: 'home', label: 'Home', icon: Home },
                    { id: 'search', label: 'Search', icon: Search },
                    { id: 'orders', label: 'My Orders', icon: ReceiptText },
                    { id: 'profile', label: 'Profile', icon: User },
                  ] as const
                ).map((tab) => {
                  const Icon = tab.icon;
                  const active = !selectedRestaurant && activeTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => {
                        triggerHaptic(15);
                        if (tab.id === 'orders') {
                          setConfirmedOnlineOrder(null);
                        }
                        setSelectedRestaurant(null);
                        setActiveTab(tab.id);
                        setShowCartBar(true);
                        window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
                      }}
                      className={`min-h-[44px] flex flex-col items-center justify-center gap-1 relative transition-[transform,color] active:scale-95 ${
                        active ? 'text-[#E23744]' : 'text-neutral-500 hover:text-[#1C1C1C]'
                      }`}
                    >
                      <div className="relative">
                        <Icon className={`w-5 h-5 ${active ? 'stroke-[2.5]' : 'stroke-[1.9]'}`} />
                        {tab.id === 'orders' && activeOrderCount > 0 && (
                          <span className="absolute -top-1.5 -right-2.5 min-w-[16px] h-4 px-1 rounded-full bg-[#E23744] text-white text-[10px] font-extrabold flex items-center justify-center tabular-nums">
                            {activeOrderCount}
                          </span>
                        )}
                      </div>
                      <span
                        className={`text-[11px] tracking-tight ${
                          active ? 'font-extrabold' : 'font-medium'
                        }`}
                      >
                        {tab.label}
                      </span>
                    </button>
                  );
                })}
              </div>
            </nav>

            {/* Modals & Bottom Sheets (Lazy-Loaded only when opened) */}
            {(showLocationSheet || hasOpenedLocationSheet) && (
              <Suspense fallback={null}>
                <LocationSheet
                  isOpen={showLocationSheet}
                  onClose={() => setShowLocationSheet(false)}
                  currentLocation={location}
                  session={session}
                  onSaveLocation={(loc) => {
                    setGpsError(null);
                    setLocation(loc);
                  }}
                  onSessionUpdated={setSession}
                />
              </Suspense>
            )}

            <ReplaceCartSheet
              isOpen={Boolean(pendingReplaceItem)}
              existingRestaurantName={cartRestaurant?.name || 'another restaurant'}
              newRestaurantName={
                pendingReplaceItem
                  ? restaurantMap.get(pendingReplaceItem.restaurant_id)?.name ||
                    pendingReplaceItem.restaurant_name ||
                    'this restaurant'
                  : ''
              }
              onCancel={() => setPendingReplaceItem(null)}
              onConfirmReplace={handleConfirmReplaceCart}
            />

            {(showCartSheet || hasOpenedCartSheet) && (
              <Suspense fallback={null}>
                <CartCheckoutSheet
                  isOpen={showCartSheet}
                  onClose={() => setShowCartSheet(false)}
                  cart={cart}
                  restaurant={cartRestaurant}
                  session={session}
                  location={location}
                  onLocationUpdated={(loc) => setLocation(loc)}
                  onIncrementItem={(itemId) => {
                    const found = cart.find((c) => c.item.id === itemId);
                    if (found) handleAddItem(found.item);
                  }}
                  onDecrementItem={handleDecrementItem}
                  onClearCart={handleClearCart}
                  onStagePendingOrder={(pending, updatedSession) => {
                    setSession(updatedSession);
                    setCancelledBufferOrder(null);
                    setConfirmedOnlineOrder(null);
                    setDispatchError(null);
                    dispatchLockRef.current = false;
                    savePendingBuffer(pending);
                    setPendingBufferOrder(pending);
                    setBufferSecondsLeft(30);
                    setCart([]);
                    setCartRestaurantId(null);
                    setShowCartSheet(false);
                    setSelectedRestaurant(null);
                    setActiveTab('orders');
                  }}
                  onOnlineOrderConfirmed={(confirmedOrder, updatedSession) => {
                    setSession(updatedSession);
                    setCancelledBufferOrder(null);
                    setConfirmedOnlineOrder(confirmedOrder);
                    setDispatchError(null);
                    dispatchLockRef.current = false;
                    savePendingBuffer(null);
                    setPendingBufferOrder(null);
                    setBufferSecondsLeft(0);
                    setCart([]);
                    setCartRestaurantId(null);
                    setShowCartSheet(false);
                    setSelectedRestaurant(null);
                    setActiveTab('orders');
                  }}
                />
              </Suspense>
            )}
          </>
        )}
      </div>
    </div>
  );
}
