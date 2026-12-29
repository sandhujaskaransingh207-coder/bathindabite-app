import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronRight, Home, ReceiptText, Search, Trash2, User } from 'lucide-react';
import { HomeFeed } from './components/HomeFeed';
import { LoginScreen } from './components/LoginScreen';
import { OrdersScreen } from './components/OrdersScreen';
import {
  buildPortionMenuItem,
  getItemSellingPrice,
  isCustomisablePortionItem,
} from './components/PriceComparisonLine';
import { PortionSelectorSheet } from './components/PortionSelectorSheet';
import { ProfileScreen } from './components/ProfileScreen';
import { ReplaceCartSheet } from './components/ReplaceCartSheet';
import { RestaurantMenu } from './components/RestaurantMenu';
import { SearchScreen } from './components/SearchScreen';
import { SplashScreen } from './components/SplashScreen';
import { OfflineIndicator } from './components/VegBadge';
import {
  loadSavedLocation,
  saveLocation,
} from './lib/location';
import { triggerHaptic } from './lib/haptics';
import {
  getMsUntilNextBreakExpiry,
  isRestaurantOpen,
} from './lib/restaurantAvailability';
import {
  createOrder,
  fetchCustomerProfile,
  fetchMenuItemsByRestaurant,
  fetchOrdersByPhone,
  fetchRestaurants,
  getCachedMenuCache,
  getCachedRestaurants,
  getSavedSession,
  saveRestaurantsCache,
  saveSessionLocally,
  sortRestaurants,
  subscribeToRestaurants,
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
  PortalMode,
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

const RestaurantPanel = lazy(() =>
  import('./components/RestaurantPanel').then((m) => ({
    default: m.RestaurantPanel,
  }))
);

const RiderApp = lazy(() =>
  import('./components/RiderApp').then((m) => ({
    default: m.RiderApp,
  }))
);

const PORTAL_MODE_KEY = 'bathindabite_portal_mode_v1';

function loadInitialPortalMode(): PortalMode {
  try {
    const params = new URLSearchParams(window.location.search);
    const urlPortal = params.get('portal');
    if (urlPortal === 'restaurant' || urlPortal === 'rider' || urlPortal === 'customer') {
      localStorage.setItem(PORTAL_MODE_KEY, urlPortal);
      return urlPortal;
    }
    const saved = localStorage.getItem(PORTAL_MODE_KEY);
    if (saved === 'restaurant' || saved === 'rider' || saved === 'customer') {
      return saved;
    }
  } catch {
    // ignore URL/storage errors
  }
  return 'customer';
}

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
  const [portalMode, setPortalMode] = useState<PortalMode>(() => loadInitialPortalMode());
  const [session, setSession] = useState<CustomerSession | null>(() => getSavedSession());
  const [activeTab, setActiveTab] = useState<AppTab>('home');
  const [restaurants, setRestaurants] = useState<Restaurant[]>(() => getCachedRestaurants());
  const [loadingRestaurants, setLoadingRestaurants] = useState<boolean>(
    () => getCachedRestaurants().length === 0
  );
  const [menuCache, setMenuCache] = useState<Record<string, MenuItem[]>>(() =>
    getCachedMenuCache()
  );
  const menuCacheRef = useRef<Record<string, MenuItem[]>>(menuCache);
  menuCacheRef.current = menuCache;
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
  const [cartRestaurantName, setCartRestaurantName] = useState<string | null>(null);
  const [pendingReplaceItems, setPendingReplaceItems] = useState<
    { item: MenuItem; quantity: number }[] | null
  >(null);
  const [customisingItem, setCustomisingItem] = useState<MenuItem | null>(null);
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

  // Homepage: render cached restaurants instantly, refresh from Supabase (select('*')), and subscribe to Realtime UPDATE/INSERT/DELETE events
  useEffect(() => {
    let cancelled = false;
    const syncRestaurants = () => {
      void fetchRestaurants().then((data) => {
        if (!cancelled) {
          setRestaurants(data);
          setLoadingRestaurants(false);
        }
      });
    };

    syncRestaurants();

    const unsubscribe = subscribeToRestaurants((change) => {
      if (cancelled) return;
      if (change.eventType === 'DELETE' && change.oldId) {
        setRestaurants((prev) => {
          const next = sortRestaurants(prev.filter((r) => r.id !== change.oldId));
          saveRestaurantsCache(next);
          return next;
        });
        return;
      }
      if (change.restaurant) {
        const updated = change.restaurant;
        setRestaurants((prev) => {
          const exists = prev.some((r) => r.id === updated.id);
          const mergedList = exists
            ? prev.map((r) => (r.id === updated.id ? { ...r, ...updated } : r))
            : [...prev, updated];
          const next = sortRestaurants(mergedList);
          saveRestaurantsCache(next);
          return next;
        });
        setLoadingRestaurants(false);
      }
    }, syncRestaurants);

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        syncRestaurants();
      }
    };
    const handleOnline = () => {
      syncRestaurants();
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('online', handleOnline);

    return () => {
      cancelled = true;
      unsubscribe();
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('online', handleOnline);
    };
  }, []);

  // Automatically re-sort restaurants right when the earliest break_until expires
  useEffect(() => {
    const msUntilExpiry = getMsUntilNextBreakExpiry(restaurants);
    if (msUntilExpiry === null) return;
    const delay = Math.min(msUntilExpiry + 250, 2_147_483_647);
    const timer = window.setTimeout(() => {
      setRestaurants((prev) => sortRestaurants([...prev]));
    }, delay);
    return () => window.clearTimeout(timer);
  }, [restaurants]);

  const loadMenuForRestaurant = useCallback((rest: Restaurant, forceRefresh = false) => {
    const hasCached = Boolean(menuCacheRef.current[rest.id]?.length);
    if (!hasCached || forceRefresh) {
      setLoadingMenuForId(hasCached ? null : rest.id);
    }
    setMenuErrors((prev) => ({ ...prev, [rest.id]: null }));

    void fetchMenuItemsByRestaurant(rest.id).then(({ items, error }) => {
      if (error) {
        if (!hasCached) {
          setMenuErrors((prev) => ({ ...prev, [rest.id]: error }));
        }
      } else {
        setMenuCache((prev) => ({
          ...prev,
          [rest.id]: items,
        }));
      }
      setLoadingMenuForId((current) => (current === rest.id ? null : current));
    });
  }, []);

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
      const liveRest =
        restaurants.find(
          (r) =>
            r.id === rest.id ||
            Boolean(rest.restaurant_id && r.id === rest.restaurant_id) ||
            Boolean(r.restaurant_id && r.restaurant_id === rest.id)
        ) || rest;
      setSelectedRestaurant(liveRest);
      setShowCartBar(true);
      window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
      loadMenuForRestaurant(liveRest);
    },
    [restaurants, loadMenuForRestaurant]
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

  const liveSelectedRestaurant = useMemo(() => {
    if (!selectedRestaurant) return null;
    const byId =
      restaurantMap.get(selectedRestaurant.id) ||
      (selectedRestaurant.restaurant_id
        ? restaurantMap.get(selectedRestaurant.restaurant_id)
        : undefined);
    if (byId) return byId;
    const normName = selectedRestaurant.name.trim().toLowerCase();
    return (
      restaurants.find((r) => r.name.trim().toLowerCase() === normName) ||
      selectedRestaurant
    );
  }, [selectedRestaurant, restaurantMap, restaurants]);

  const cartRestaurant = useMemo(() => {
    if (!cartRestaurantId) return null;
    const found = restaurantMap.get(cartRestaurantId);
    if (found) return found;
    if (liveSelectedRestaurant && liveSelectedRestaurant.id === cartRestaurantId) {
      return liveSelectedRestaurant;
    }
    const firstCartItem = cart[0]?.item;
    if (firstCartItem) {
      return {
        id: cartRestaurantId,
        name: firstCartItem.restaurant_name || 'Bathinda Kitchen',
        locality: 'Bathinda',
        cuisines: [],
        image_url: firstCartItem.image || firstCartItem.image_url || '',
        is_online: false,
        break_until: null,
        rating: 4.3,
        delivery_time: '25-30 mins',
        min_order: 99,
        is_pure_veg: firstCartItem.is_veg,
        starting_price: getItemSellingPrice(firstCartItem) || 99,
        delivery_minutes_max: 30,
      };
    }
    return null;
  }, [cartRestaurantId, restaurantMap, liveSelectedRestaurant, cart]);
  const cartItemCount = cart.reduce((sum, c) => sum + c.quantity, 0);
  const cartItemTotal = cart.reduce(
    (sum, c) => sum + getItemSellingPrice(c.item) * c.quantity,
    0
  );

  // Always keep View Cart bar visible whenever cart has 1 or more items (never hide on scroll down/pause)
  useEffect(() => {
    setShowCartBar(cartItemCount > 0);
    if (cartItemCount > 0) {
      void import('./components/CartCheckoutSheet');
    }
  }, [cartItemCount]);

  const addResolvedItemToCart = (item: MenuItem) => {
    const itemRestaurant =
      restaurantMap.get(item.restaurant_id) ||
      (liveSelectedRestaurant &&
      (liveSelectedRestaurant.id === item.restaurant_id ||
        liveSelectedRestaurant.restaurant_id === item.restaurant_id)
        ? liveSelectedRestaurant
        : undefined);
    if (!itemRestaurant || !isRestaurantOpen(itemRestaurant)) return;
    if (item.is_available === false || item.in_stock === false) return;

    const itemCanonicalId = itemRestaurant?.id || item.restaurant_id;
    const itemCanonicalName =
      itemRestaurant?.name || item.restaurant_name || 'this restaurant';
    const cartCanonicalId = cartRestaurant?.id || cartRestaurantId;

    if (cart.length > 0 && cartCanonicalId && cartCanonicalId !== itemCanonicalId) {
      setPendingReplaceItems([{ item, quantity: 1 }]);
      return;
    }

    triggerHaptic(20);
    setShowCartBar(true);
    setCartRestaurantId(itemCanonicalId);
    setCartRestaurantName(itemCanonicalName);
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

  const handleAddItem = (item: MenuItem) => {
    const itemRestaurant =
      restaurantMap.get(item.restaurant_id) ||
      (liveSelectedRestaurant &&
      (liveSelectedRestaurant.id === item.restaurant_id ||
        liveSelectedRestaurant.restaurant_id === item.restaurant_id)
        ? liveSelectedRestaurant
        : undefined);
    if (!itemRestaurant || !isRestaurantOpen(itemRestaurant)) return;
    if (item.is_available === false || item.in_stock === false) return;

    if (!item.selected_portion && isCustomisablePortionItem(item)) {
      triggerHaptic(12);
      setCustomisingItem(item);
      return;
    }

    addResolvedItemToCart(item);
  };

  const handleReorderItems = (entries: { item: MenuItem; quantity: number }[]) => {
    const validEntries = entries.filter((entry) => {
      const itemRest =
        restaurantMap.get(entry.item.restaurant_id) ||
        (liveSelectedRestaurant &&
        (liveSelectedRestaurant.id === entry.item.restaurant_id ||
          liveSelectedRestaurant.restaurant_id === entry.item.restaurant_id)
          ? liveSelectedRestaurant
          : undefined);
      if (!itemRest || !isRestaurantOpen(itemRest)) return false;
      if (entry.item.is_available === false || entry.item.in_stock === false) return false;
      return entry.quantity > 0;
    });

    if (validEntries.length === 0) return;

    const firstItem = validEntries[0].item;
    const itemRestaurant =
      restaurantMap.get(firstItem.restaurant_id) ||
      (liveSelectedRestaurant &&
      (liveSelectedRestaurant.id === firstItem.restaurant_id ||
        liveSelectedRestaurant.restaurant_id === firstItem.restaurant_id)
        ? liveSelectedRestaurant
        : undefined);
    const itemCanonicalId = itemRestaurant?.id || firstItem.restaurant_id;
    const itemCanonicalName =
      itemRestaurant?.name || firstItem.restaurant_name || 'this restaurant';
    const cartCanonicalId = cartRestaurant?.id || cartRestaurantId;

    if (cart.length > 0 && cartCanonicalId && cartCanonicalId !== itemCanonicalId) {
      setPendingReplaceItems(validEntries);
      return;
    }

    triggerHaptic(20);
    setShowCartBar(true);
    setCartRestaurantId(itemCanonicalId);
    setCartRestaurantName(itemCanonicalName);
    setCart((prev) => {
      const next = [...prev];
      for (const entry of validEntries) {
        const idx = next.findIndex((c) => c.item.id === entry.item.id);
        if (idx >= 0) {
          next[idx] = {
            item: entry.item,
            quantity: next[idx].quantity + entry.quantity,
          };
        } else {
          next.push({ item: entry.item, quantity: entry.quantity });
        }
      }
      return next;
    });
  };

  const handleDecrementItem = (itemId: string) => {
    setShowCartBar(true);
    setCart((prev) => {
      let targetIndex = prev.findIndex((c) => c.item.id === itemId);
      if (targetIndex === -1) {
        for (let i = prev.length - 1; i >= 0; i -= 1) {
          if ((prev[i].item.base_item_id || prev[i].item.id) === itemId) {
            targetIndex = i;
            break;
          }
        }
      }
      if (targetIndex === -1) return prev;

      const next = prev
        .map((c, idx) =>
          idx === targetIndex ? { ...c, quantity: c.quantity - 1 } : c
        )
        .filter((c) => c.quantity > 0);
      if (next.length === 0) {
        setCartRestaurantId(null);
        setCartRestaurantName(null);
      }
      return next;
    });
  };

  const handleRemoveItem = (itemId: string) => {
    triggerHaptic(15);
    setCart((prev) => {
      const next = prev.filter((c) => c.item.id !== itemId);
      if (next.length === 0) {
        setCartRestaurantId(null);
        setCartRestaurantName(null);
        setShowCartSheet(false);
      }
      return next;
    });
  };

  const handleConfirmReplaceCart = () => {
    if (!pendingReplaceItems || pendingReplaceItems.length === 0) return;
    triggerHaptic(20);
    setShowCartBar(true);
    const leadItem = pendingReplaceItems[0].item;
    const itemRestaurant =
      restaurantMap.get(leadItem.restaurant_id) ||
      (liveSelectedRestaurant &&
      (liveSelectedRestaurant.id === leadItem.restaurant_id ||
        liveSelectedRestaurant.restaurant_id === leadItem.restaurant_id)
        ? liveSelectedRestaurant
        : undefined);
    const canonicalRestId = itemRestaurant?.id || leadItem.restaurant_id;
    const canonicalRestName =
      itemRestaurant?.name || leadItem.restaurant_name || 'this restaurant';
    setCart(pendingReplaceItems.map((entry) => ({ item: entry.item, quantity: entry.quantity })));
    setCartRestaurantId(canonicalRestId);
    setCartRestaurantName(canonicalRestName);
    setPendingReplaceItems(null);
  };

  const handleClearCart = () => {
    triggerHaptic(15);
    setCart([]);
    setCartRestaurantId(null);
    setCartRestaurantName(null);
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
    setCartRestaurantName(null);
    setSelectedRestaurant(null);
    setActiveTab('home');
  };

  const selectedRestaurantItems = useMemo(() => {
    if (!liveSelectedRestaurant) return [];
    return (
      menuCache[liveSelectedRestaurant.id] ||
      (liveSelectedRestaurant.restaurant_id
        ? menuCache[liveSelectedRestaurant.restaurant_id]
        : undefined) ||
      []
    );
  }, [liveSelectedRestaurant, menuCache]);

  const openLocationSheet = useCallback(() => {
    setHasOpenedLocationSheet(true);
    setShowLocationSheet(true);
  }, []);

  const openCartSheet = useCallback(() => {
    setHasOpenedCartSheet(true);
    setShowCartSheet(true);
  }, []);

  const switchPortal = useCallback((mode: PortalMode) => {
    setPortalMode(mode);
    try {
      localStorage.setItem(PORTAL_MODE_KEY, mode);
    } catch {
      // ignore storage errors
    }
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
  }, []);

  const isRestaurantMenuOpen = Boolean(selectedRestaurant);

  return (
    <div className="min-h-screen w-full bg-[#E8EAEE]">
      {portalMode === 'customer' && <SplashScreen />}
      {/* Strictly Mobile-App-Styled Centered Container */}
      <div className="max-w-md mx-auto w-full min-h-screen bg-[#F4F5F7] shadow-2xl relative overflow-x-clip">
        <OfflineIndicator />

        {portalMode === 'restaurant' ? (
          <Suspense
            fallback={
              <div className="min-h-screen flex items-center justify-center text-xs font-bold text-neutral-500">
                Loading Restaurant Panel...
              </div>
            }
          >
            <RestaurantPanel
              restaurants={restaurants}
              onSwitchPortal={switchPortal}
            />
          </Suspense>
        ) : portalMode === 'rider' ? (
          <Suspense
            fallback={
              <div className="min-h-screen flex items-center justify-center text-xs font-bold text-neutral-500">
                Loading Rider App...
              </div>
            }
          >
            <RiderApp
              restaurants={restaurants}
              onSwitchPortal={switchPortal}
            />
          </Suspense>
        ) : !session ? (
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
            {liveSelectedRestaurant ? (
              <RestaurantMenu
                restaurant={liveSelectedRestaurant}
                items={selectedRestaurantItems}
                loading={loadingMenuForId === liveSelectedRestaurant.id}
                error={menuErrors[liveSelectedRestaurant.id] || null}
                onRetry={() => loadMenuForRestaurant(liveSelectedRestaurant, true)}
                cart={cart}
                hasCartItems={cartItemCount > 0}
                isCartBarVisible={cartItemCount > 0 && !showCartSheet}
                onBack={() => {
                  setSelectedRestaurant(null);
                  setShowCartBar(true);
                }}
                onAddItem={handleAddItem}
                onDecrementItem={handleDecrementItem}
                customerName={session.is_logged_in === false ? null : session.name}
              />
            ) : activeTab === 'home' ? (
              <HomeFeed
                restaurants={restaurants}
                customerPhone={session.phone}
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
                onReorderItems={handleReorderItems}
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

            {/* Persistent View Cart Bar (pinned cleanly to bottom on Restaurant Menu, floating above tabs elsewhere) */}
            {cart.length > 0 && !showCartSheet && (
              <div
                className={
                  isRestaurantMenuOpen
                    ? 'fixed bottom-0 left-0 right-0 z-40 mx-auto max-w-md bg-[#1BA672] text-white shadow-[0_-4px_20px_rgba(0,0,0,0.14)] pb-[env(safe-area-inset-bottom)]'
                    : `fixed left-3 right-3 bottom-[calc(72px+env(safe-area-inset-bottom))] z-40 mx-auto max-w-[424px] transition-all duration-200 ease-out ${
                        showCartBar
                          ? 'translate-y-0 opacity-100 pointer-events-auto'
                          : 'translate-y-24 opacity-0 pointer-events-none'
                      }`
                }
              >
                <div
                  className={
                    isRestaurantMenuOpen
                      ? 'w-full min-h-[60px] pl-4 pr-2.5 py-2.5 flex items-center justify-between gap-2'
                      : 'w-full min-h-[54px] rounded-2xl bg-[#1C1C1C] text-white shadow-xl shadow-black/25 border border-white/10 pl-4 pr-2 py-2 flex items-center justify-between gap-2'
                  }
                >
                  <button
                    type="button"
                    onClick={openCartSheet}
                    className="flex-1 min-w-0 flex items-center justify-between gap-2 text-left active:opacity-90 transition-opacity"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 text-xs font-extrabold tracking-wide uppercase tabular-nums">
                        <span>
                          {cartItemCount} {cartItemCount === 1 ? 'ITEM' : 'ITEMS'}
                        </span>
                        <span className="text-white/50">|</span>
                        <span className="text-sm font-extrabold">₹{cartItemTotal}</span>
                      </div>
                      {(cartRestaurantName || cartRestaurant?.name) && (
                        <p className="text-[11px] font-medium text-white/85 truncate leading-tight">
                          From {cartRestaurantName || cartRestaurant?.name}
                        </p>
                      )}
                    </div>
                    <div
                      className={`flex items-center gap-0.5 text-sm font-extrabold shrink-0 ${
                        isRestaurantMenuOpen ? 'text-white' : 'text-[#22C55E]'
                      }`}
                    >
                      <span>View Cart</span>
                      <ChevronRight className="w-4 h-4 stroke-[2.75]" />
                    </div>
                  </button>

                  <div className="w-px h-6 bg-white/20 shrink-0" />

                  <button
                    type="button"
                    onClick={handleClearCart}
                    aria-label="Clear cart"
                    title="Clear cart"
                    className="w-9 h-9 rounded-xl flex items-center justify-center text-white/85 hover:text-white hover:bg-white/15 active:scale-90 transition-all shrink-0"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            )}

            {/* Rock-Solid Fixed Bottom Navigation Bar (hidden inside Restaurant Menu or Checkout Page) */}
            {!isRestaurantMenuOpen && !showCartSheet && (
              <nav
                aria-label="Primary navigation"
                className="fixed bottom-0 left-0 right-0 z-40 mx-auto max-w-md bg-white border-t border-gray-200 pb-[env(safe-area-inset-bottom)]"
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
            )}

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

            <PortionSelectorSheet
              item={customisingItem}
              onClose={() => setCustomisingItem(null)}
              onConfirmPortion={(baseItem, portion) => {
                setCustomisingItem(null);
                addResolvedItemToCart(buildPortionMenuItem(baseItem, portion));
              }}
            />

            <ReplaceCartSheet
              isOpen={Boolean(pendingReplaceItems && pendingReplaceItems.length > 0)}
              existingRestaurantName={
                cartRestaurantName || cartRestaurant?.name || 'another restaurant'
              }
              newRestaurantName={
                pendingReplaceItems && pendingReplaceItems.length > 0
                  ? restaurantMap.get(pendingReplaceItems[0].item.restaurant_id)?.name ||
                    (liveSelectedRestaurant &&
                    (liveSelectedRestaurant.id === pendingReplaceItems[0].item.restaurant_id ||
                      liveSelectedRestaurant.restaurant_id ===
                        pendingReplaceItems[0].item.restaurant_id)
                      ? liveSelectedRestaurant.name
                      : undefined) ||
                    pendingReplaceItems[0].item.restaurant_name ||
                    'this restaurant'
                  : ''
              }
              pendingItemCount={
                pendingReplaceItems
                  ? pendingReplaceItems.reduce((sum, entry) => sum + entry.quantity, 0)
                  : 1
              }
              onCancel={() => setPendingReplaceItems(null)}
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
                    if (found) addResolvedItemToCart(found.item);
                  }}
                  onDecrementItem={handleDecrementItem}
                  onRemoveItem={handleRemoveItem}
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
