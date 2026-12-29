import React, { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  BellOff,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  DoorOpen,
  Heart,
  Lock,
  MapPin,
  Minus,
  PhoneOff,
  Plus,
  Receipt,
  ShieldCheck,
  ShoppingBasket,
  Trash2,
  Truck,
  X,
} from 'lucide-react';
import {
  BATHINDA_LOCALITIES,
  DELIVERY_GST_RATE,
  FOOD_GST_RATE,
  GROCERY_ADDON_FEE,
  MAX_GROCERY_ITEMS,
  PLATFORM_GST_RATE,
  QUICK_INSTRUCTIONS,
} from '../data/bathindaData';
import {
  BATHINDA_CENTER,
  calculateDrivingDistanceAndFee,
  computeTieredDeliveryFee,
  estimateRoadDistanceKmFallback,
  geocodeBathindaAddress,
  LOCALITY_COORDS,
  resolveBathindaLocalityFromText,
  saveLocation,
} from '../lib/location';
import { triggerHaptic } from '../lib/haptics';
import {
  createOrder,
  fetchActiveGroceryStoreByZone,
  fetchAppSettings,
  fetchGroceryItems,
  generatePickupPin,
  getCachedAppSettings,
  subscribeToGroceryItems,
  upsertCustomerProfile,
} from '../lib/supabase';
import {
  AppSettings,
  CartItem,
  CustomerSession,
  GroceryItem,
  LocationData,
  Order,
  PendingBufferOrder,
  Restaurant,
} from '../types';
import type { DoorstepPinResult } from './LeafletDoorstepPicker';
import { getItemSellingPrice } from './PriceComparisonLine';
import { VegBadge } from './VegBadge';

const LazyLeafletDoorstepPicker = React.lazy(() =>
  import('./LeafletDoorstepPicker').then((m) => ({
    default: m.LeafletDoorstepPicker,
  }))
);

interface CartCheckoutSheetProps {
  isOpen: boolean;
  onClose: () => void;
  cart: CartItem[];
  restaurant: Restaurant | null;
  session: CustomerSession;
  location: LocationData | null;
  onLocationUpdated: (loc: LocationData) => void;
  onIncrementItem: (itemId: string) => void;
  onDecrementItem: (itemId: string) => void;
  onRemoveItem: (itemId: string) => void;
  onClearCart: () => void;
  onStagePendingOrder: (
    pending: PendingBufferOrder,
    updatedSession: CustomerSession
  ) => void;
  onOnlineOrderConfirmed: (
    order: Order,
    updatedSession: CustomerSession
  ) => void;
}

function deriveStreetWithoutLandmark(address: string, landmark?: string): string {
  const cleanAddr = address.trim();
  const cleanLandmark = (landmark || '').trim();
  if (!cleanAddr || !cleanLandmark) return cleanAddr;
  if (cleanAddr.toLowerCase().startsWith(cleanLandmark.toLowerCase())) {
    return cleanAddr.slice(cleanLandmark.length).replace(/^[\s,]+/, '').trim();
  }
  return cleanAddr;
}

function isLocalityPlaceholderAddress(street: string): boolean {
  const lower = street.trim().toLowerCase();
  if (!lower) return true;
  return BATHINDA_LOCALITIES.some((loc) => {
    const l = loc.toLowerCase();
    return (
      lower === l ||
      lower === `${l}, bathinda` ||
      lower === `${l}, bathinda, punjab`
    );
  });
}

function formatFullDeliveryAddress(
  landmark: string,
  localityName: string,
  street: string
): string {
  const cleanLandmark = landmark.trim();
  const cleanLocality = localityName.trim();
  const cleanStreet = street.trim();

  const parts: string[] = [];
  if (cleanLandmark) {
    parts.push(cleanLandmark);
  }
  if (
    cleanLocality &&
    !cleanLandmark.toLowerCase().includes(cleanLocality.toLowerCase()) &&
    !cleanStreet.toLowerCase().includes(cleanLocality.toLowerCase())
  ) {
    parts.push(cleanLocality);
  }
  if (
    cleanStreet &&
    cleanStreet.toLowerCase() !== cleanLandmark.toLowerCase() &&
    cleanStreet.toLowerCase() !== cleanLocality.toLowerCase()
  ) {
    const strippedStreet = cleanLandmark &&
      cleanStreet.toLowerCase().startsWith(cleanLandmark.toLowerCase())
      ? cleanStreet.slice(cleanLandmark.length).replace(/^[\s,]+/, '').trim()
      : cleanStreet;
    if (strippedStreet) {
      parts.push(strippedStreet);
    }
  }

  return parts.join(', ');
}

const round2 = (value: number): number =>
  Math.round((value + Number.EPSILON) * 100) / 100;

const formatCurrencyValue = (amount: number): string => {
  const rounded = round2(amount);
  return Math.abs(rounded - Math.round(rounded)) > 0.001
    ? rounded.toFixed(2)
    : String(Math.round(rounded));
};

interface SelectedGroceryEntry {
  item: GroceryItem;
  qty: number;
}

function deduplicateGroceryItems(items: GroceryItem[]): GroceryItem[] {
  const seen = new Set<string>();
  const unique: GroceryItem[] = [];
  for (const item of items) {
    if (!item?.id || seen.has(item.id)) continue;
    seen.add(item.id);
    unique.push(item);
  }
  return unique;
}

interface CheckoutBillBreakdown {
  foodSubtotal: number;
  groceryItemCount: number;
  grocerySubtotal: number;
  multiStopRiderFee: number;
  deliveryFee: number;
  rainSurge: number;
  deliveryTip: number;
  basePlatformFee: number;
  platformGst: number;
  platformFeeInclGst: number;
  itemGst: number;
  deliveryGst: number;
  packagingAndHandlingFee: number;
  platformAndHandlingCharges: number;
  totalGst: number;
  toPay: number;
}

function computeCheckoutBill(params: {
  foodCart: CartItem[];
  selectedGroceries: SelectedGroceryEntry[];
  distanceKm: number;
  deliveryTip: number;
  settings: AppSettings | null;
}): CheckoutBillBreakdown {
  const foodSubtotal = round2(
    params.foodCart.reduce(
      (sum, entry) => sum + getItemSellingPrice(entry.item) * entry.quantity,
      0
    )
  );

  const uniqueGroceryMap = new Map<string, SelectedGroceryEntry>();
  for (const entry of params.selectedGroceries) {
    if (!entry.item?.id || entry.item.in_stock === false || entry.qty <= 0) continue;
    const safeQty = Math.max(0, Math.floor(entry.qty));
    if (safeQty <= 0) continue;
    uniqueGroceryMap.set(entry.item.id, { item: entry.item, qty: safeQty });
  }
  const cleanGroceries = Array.from(uniqueGroceryMap.values());

  const groceryItemCount = cleanGroceries.reduce((sum, entry) => sum + entry.qty, 0);
  const grocerySubtotal = round2(
    cleanGroceries.reduce((sum, entry) => sum + (Number(entry.item.price) || 0) * entry.qty, 0)
  );
  const multiStopRiderFee = groceryItemCount > 0 ? GROCERY_ADDON_FEE : 0;

  const rainSurge = round2(params.settings?.rain_surge_fee ?? 0);
  const deliveryFee = round2(computeTieredDeliveryFee(params.distanceKm, params.settings));
  const deliveryTip = round2(Math.max(0, Number(params.deliveryTip) || 0));

  const basePlatformFee =
    foodSubtotal < (params.settings?.order_threshold ?? 130)
      ? (params.settings?.platform_fee_small ?? 12)
      : (params.settings?.platform_fee_large ?? 12);
  const platformGst = round2(basePlatformFee * PLATFORM_GST_RATE);
  const platformFeeInclGst = round2(basePlatformFee + platformGst);
  const itemGst = round2(foodSubtotal * FOOD_GST_RATE);
  const deliveryGst = round2(deliveryFee * DELIVERY_GST_RATE);
  const packagingAndHandlingFee = round2(deliveryGst + itemGst);
  const platformAndHandlingCharges = round2(platformFeeInclGst + packagingAndHandlingFee);
  const totalGst = round2(itemGst + deliveryGst + platformGst);

  const toPay = round2(
    foodSubtotal +
      grocerySubtotal +
      multiStopRiderFee +
      deliveryFee +
      deliveryTip +
      platformAndHandlingCharges
  );

  return {
    foodSubtotal,
    groceryItemCount,
    grocerySubtotal,
    multiStopRiderFee,
    deliveryFee,
    rainSurge,
    deliveryTip,
    basePlatformFee,
    platformGst,
    platformFeeInclGst,
    itemGst,
    deliveryGst,
    packagingAndHandlingFee,
    platformAndHandlingCharges,
    totalGst,
    toPay,
  };
}

type DeliveryCardTab = 'delivery_type' | 'instructions';

interface DeliveryInstructionCardDef {
  id: 'directions' | 'leave_at_door' | 'avoid_calling' | 'avoid_bell' | 'leave_with_security';
  label: string;
}

const DELIVERY_INSTRUCTION_CARDS: readonly DeliveryInstructionCardDef[] = [
  { id: 'directions', label: 'Directions to reach' },
  { id: 'leave_at_door', label: 'Leave at the door' },
  { id: 'avoid_calling', label: 'Avoid calling' },
  { id: 'avoid_bell', label: 'Avoid ringing bell' },
  { id: 'leave_with_security', label: 'Leave with security' },
] as const;

function renderDeliveryInstructionIcon(id: DeliveryInstructionCardDef['id']) {
  switch (id) {
    case 'directions':
      return <MapPin className="w-5 h-5 stroke-[1.75]" />;
    case 'leave_at_door':
      return <DoorOpen className="w-5 h-5 stroke-[1.75]" />;
    case 'avoid_calling':
      return <PhoneOff className="w-5 h-5 stroke-[1.75]" />;
    case 'avoid_bell':
      return <BellOff className="w-5 h-5 stroke-[1.75]" />;
    case 'leave_with_security':
      return <ShieldCheck className="w-5 h-5 stroke-[1.75]" />;
  }
}

export const CartCheckoutSheet: React.FC<CartCheckoutSheetProps> = ({
  isOpen,
  onClose,
  cart,
  restaurant,
  session,
  location,
  onLocationUpdated,
  onIncrementItem,
  onDecrementItem,
  onRemoveItem,
  onClearCart,
  onStagePendingOrder,
  onOnlineOrderConfirmed,
}) => {
  const initialLocality =
    location?.locality || session.locality || 'Model Town Phase 1';
  const initialFallbackCoords =
    LOCALITY_COORDS[initialLocality] || BATHINDA_CENTER;

  const [customerName, setCustomerName] = useState(session.name || 'Bathinda Foodie');
  const [locality, setLocality] = useState(initialLocality);
  const [houseLandmark, setHouseLandmark] = useState(session.house_landmark || '');
  const [streetAddress, setStreetAddress] = useState(() =>
    deriveStreetWithoutLandmark(
      session.saved_address || location?.full_address || '',
      session.house_landmark
    )
  );
  const [pinLat, setPinLat] = useState<number>(
    location?.latitude ?? session.customer_lat ?? initialFallbackCoords.lat
  );
  const [pinLng, setPinLng] = useState<number>(
    location?.longitude ?? session.customer_lng ?? initialFallbackCoords.lng
  );
  const [pinSource, setPinSource] = useState<'gps' | 'manual'>(
    location?.source === 'gps' ? 'gps' : 'manual'
  );
  const [externalCenter, setExternalCenter] = useState<{
    lat: number;
    lng: number;
    nonce: number;
  } | null>(null);
  const [geocodingAddress, setGeocodingAddress] = useState(false);
  const [pinStatusNote, setPinStatusNote] = useState<string | null>(null);
  const [selectedPills, setSelectedPills] = useState<string[]>([]);
  const [customNote, setCustomNote] = useState('');
  const [deliveryCardTab, setDeliveryCardTab] = useState<DeliveryCardTab>('delivery_type');
  const [selectedDeliveryInstructions, setSelectedDeliveryInstructions] = useState<
    DeliveryInstructionCardDef['id'][]
  >([]);
  const [directionsText, setDirectionsText] = useState('');
  const [deliveryTip, setDeliveryTip] = useState<number>(0);
  const [showTipSelector, setShowTipSelector] = useState<boolean>(false);
  const [isOtherTipMode, setIsOtherTipMode] = useState<boolean>(false);
  const [customTipInput, setCustomTipInput] = useState<string>('');
  const [showGstBreakdown, setShowGstBreakdown] = useState<boolean>(false);
  const [isPlacingOrder, setIsPlacingOrder] = useState<boolean>(false);
  const [errorInfo, setErrorInfo] = useState<{ message: string; details?: string } | null>(null);
  const [groceryItems, setGroceryItems] = useState<GroceryItem[]>([]);
  const [resolvedGroceryStoreId, setResolvedGroceryStoreId] = useState<string | null>(null);
  const [loadingGroceries, setLoadingGroceries] = useState<boolean>(false);
  const [groceryQuantities, setGroceryQuantities] = useState<Record<string, number>>({});
  const [isGroceriesExpanded, setIsGroceriesExpanded] = useState<boolean>(false);
  const [settings, setSettings] = useState<AppSettings | null>(() => getCachedAppSettings());
  const [loadingSettings, setLoadingSettings] = useState<boolean>(() => !getCachedAppSettings());
  const [optimisticQtyOverrides, setOptimisticQtyOverrides] = useState<Record<string, number>>({});
  const [showExpandedMapModal, setShowExpandedMapModal] = useState<boolean>(false);
  const [expandedDraftPin, setExpandedDraftPin] = useState<DoorstepPinResult | null>(null);

  const activeOpen = isOpen && cart.length > 0 && Boolean(restaurant);
  const [shouldRender, setShouldRender] = useState<boolean>(activeOpen);
  const [isTransitionVisible, setIsTransitionVisible] = useState<boolean>(false);

  const wasOpenRef = useRef(false);
  const lastRestaurantIdRef = useRef<string | null>(null);
  const needsGeocodeRef = useRef(false);
  const userManuallyDraggedRef = useRef(false);
  const geocodeSeqRef = useRef(0);
  const typingGeocodeTimerRef = useRef<number | null>(null);
  const activeGeocodeAbortRef = useRef<AbortController | null>(null);
  const errorRef = useRef<HTMLDivElement | null>(null);
  const pinResolvedRef = useRef<(res: DoorstepPinResult) => void>(() => {});

  const restLat = restaurant?.latitude ?? BATHINDA_CENTER.lat;
  const restLng = restaurant?.longitude ?? BATHINDA_CENTER.lng;

  const [distanceKm, setDistanceKm] = useState<number>(() =>
    estimateRoadDistanceKmFallback(
      restLat,
      restLng,
      location?.latitude ?? session.customer_lat ?? initialFallbackCoords.lat,
      location?.longitude ?? session.customer_lng ?? initialFallbackCoords.lng
    )
  );

  useEffect(() => {
    const justOpened = isOpen && !wasOpenRef.current;
    wasOpenRef.current = isOpen;

    if (justOpened) {
      setErrorInfo(null);
      setShowGstBreakdown(false);
      setShowExpandedMapModal(false);
      setIsGroceriesExpanded(false);
      setDeliveryCardTab('delivery_type');
      setPinStatusNote(null);
      needsGeocodeRef.current = false;
      userManuallyDraggedRef.current = false;
      if (typingGeocodeTimerRef.current) {
        window.clearTimeout(typingGeocodeTimerRef.current);
        typingGeocodeTimerRef.current = null;
      }
      activeGeocodeAbortRef.current?.abort();
      setCustomerName(session.name || 'Bathinda Foodie');
      setHouseLandmark(session.house_landmark || '');
      const nextLoc = location?.locality || session.locality || 'Model Town Phase 1';
      setLocality(nextLoc);
      setStreetAddress(
        deriveStreetWithoutLandmark(
          session.saved_address || location?.full_address || '',
          session.house_landmark
        )
      );
      const savedLat = location?.latitude ?? session.customer_lat;
      const savedLng = location?.longitude ?? session.customer_lng;
      const locCoords = LOCALITY_COORDS[nextLoc] || BATHINDA_CENTER;
      setPinLat(savedLat ?? locCoords.lat);
      setPinLng(savedLng ?? locCoords.lng);
      setPinSource(location?.source === 'gps' ? 'gps' : 'manual');
    }
  }, [
    isOpen,
    session.name,
    session.house_landmark,
    session.saved_address,
    session.locality,
    session.customer_lat,
    session.customer_lng,
    location?.locality,
    location?.full_address,
    location?.latitude,
    location?.longitude,
    location?.source,
  ]);

  useEffect(() => {
    if (!isOpen || !restaurant) return;

    const estKm = estimateRoadDistanceKmFallback(restLat, restLng, pinLat, pinLng);
    setDistanceKm(estKm);

    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      void calculateDrivingDistanceAndFee(
        restLat,
        restLng,
        pinLat,
        pinLng,
        controller.signal
      ).then((res) => {
        if (!controller.signal.aborted) {
          setDistanceKm(res.distanceKm);
        }
      });
    }, 280);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [isOpen, restaurant?.id, restLat, restLng, pinLat, pinLng]);

  useEffect(() => {
    const currentRestId = restaurant?.id || null;
    if (lastRestaurantIdRef.current !== currentRestId) {
      lastRestaurantIdRef.current = currentRestId;
      setGroceryQuantities({});
    }
  }, [restaurant?.id]);

  const customerLocationContext = useMemo(
    () =>
      [
        locality,
        location?.locality,
        location?.full_address,
        houseLandmark,
        streetAddress,
        session.locality,
        session.saved_address,
      ]
        .filter((part): part is string => typeof part === 'string' && part.trim().length > 0)
        .join(' '),
    [
      locality,
      location?.locality,
      location?.full_address,
      houseLandmark,
      streetAddress,
      session.locality,
      session.saved_address,
    ]
  );

  useEffect(() => {
    if (!isOpen || !restaurant) {
      return;
    }

    // Priority 1: Restaurant-linked grocery store (works for any customer in Bathinda)
    const linkedStoreId =
      typeof restaurant.linked_grocery_store_id === 'string' &&
      restaurant.linked_grocery_store_id.trim()
        ? restaurant.linked_grocery_store_id.trim()
        : null;

    if (linkedStoreId) {
      setResolvedGroceryStoreId(linkedStoreId);
      return;
    }

    // Priority 2: Customer delivery zone (Dabwali Road Corridor)
    const inDabwaliCorridor =
      /\bganpati\s+enclave\b/i.test(customerLocationContext) ||
      /\bsushant\s+city\b/i.test(customerLocationContext) ||
      /\baiims(\s+hospital)?\b/i.test(customerLocationContext) ||
      /\bdabwali\s+(road|rd)\b/i.test(customerLocationContext);

    if (!inDabwaliCorridor) {
      setResolvedGroceryStoreId(null);
      return;
    }

    let cancelled = false;
    void fetchActiveGroceryStoreByZone('dabwali_road').then((zoneStoreId) => {
      if (cancelled) return;
      setResolvedGroceryStoreId(zoneStoreId);
    });

    return () => {
      cancelled = true;
    };
  }, [isOpen, restaurant?.id, restaurant?.linked_grocery_store_id, customerLocationContext]);

  const lastGroceryStoreIdRef = useRef<string | null>(null);
  useEffect(() => {
    if (lastGroceryStoreIdRef.current !== resolvedGroceryStoreId) {
      lastGroceryStoreIdRef.current = resolvedGroceryStoreId;
      setGroceryItems([]);
      setGroceryQuantities({});
    }
  }, [resolvedGroceryStoreId]);

  useEffect(() => {
    const storeId = resolvedGroceryStoreId;
    if (!isOpen || !storeId) {
      if (!storeId) {
        setGroceryItems([]);
        setGroceryQuantities({});
      }
      return;
    }

    let cancelled = false;
    const syncOutOfStockFromCart = (items: GroceryItem[]) => {
      const outOfStockIds = new Set(
        items.filter((item) => item.in_stock === false).map((item) => item.id)
      );
      if (outOfStockIds.size === 0) return;
      setGroceryQuantities((prev) => {
        let changed = false;
        const next = { ...prev };
        for (const id of outOfStockIds) {
          if (id in next) {
            delete next[id];
            changed = true;
          }
        }
        return changed ? next : prev;
      });
    };

    const loadGroceries = (showLoader: boolean) => {
      if (showLoader) setLoadingGroceries(true);
      void fetchGroceryItems(storeId).then((items) => {
        if (cancelled) return;
        setGroceryItems(items);
        syncOutOfStockFromCart(items);
        if (showLoader) setLoadingGroceries(false);
      });
    };

    loadGroceries(true);

    const unsubscribe = subscribeToGroceryItems((change) => {
      if (cancelled) return;
      if (change.eventType === 'DELETE') {
        if (!change.oldId) return;
        const deletedId = change.oldId;
        setGroceryItems((prev) => prev.filter((item) => item.id !== deletedId));
        setGroceryQuantities((prev) => {
          if (!(deletedId in prev)) return prev;
          const next = { ...prev };
          delete next[deletedId];
          return next;
        });
        return;
      }

      const updatedItem = change.item;
      if (!updatedItem) return;

      if (
        updatedItem.grocery_store_id &&
        updatedItem.grocery_store_id !== storeId
      ) {
        return;
      }

      setGroceryItems((prev) => {
        const exists = prev.some((item) => item.id === updatedItem.id);
        if (!exists) {
          if (change.eventType === 'INSERT') {
            return [...prev, updatedItem].sort((a, b) =>
              a.name.localeCompare(b.name)
            );
          }
          return prev;
        }
        return prev.map((item) =>
          item.id === updatedItem.id ? updatedItem : item
        );
      });

      if (updatedItem.in_stock === false) {
        setGroceryQuantities((prev) => {
          if (!(updatedItem.id in prev)) return prev;
          const next = { ...prev };
          delete next[updatedItem.id];
          return next;
        });
      }
    });

    const handleVisibilityOrFocus = () => {
      if (document.visibilityState === 'visible') {
        loadGroceries(false);
      }
    };
    window.addEventListener('focus', handleVisibilityOrFocus);
    document.addEventListener('visibilitychange', handleVisibilityOrFocus);

    const pollInterval = window.setInterval(() => {
      loadGroceries(false);
    }, 15_000);

    return () => {
      cancelled = true;
      unsubscribe();
      window.removeEventListener('focus', handleVisibilityOrFocus);
      document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
      window.clearInterval(pollInterval);
    };
  }, [isOpen, resolvedGroceryStoreId]);

  useEffect(() => {
    setOptimisticQtyOverrides({});
  }, [cart]);

  useEffect(() => {
    if (activeOpen) {
      setShouldRender(true);
      let raf2 = 0;
      const raf1 = window.requestAnimationFrame(() => {
        raf2 = window.requestAnimationFrame(() => {
          setIsTransitionVisible(true);
        });
      });
      return () => {
        window.cancelAnimationFrame(raf1);
        window.cancelAnimationFrame(raf2);
      };
    } else {
      setIsTransitionVisible(false);
      const timer = window.setTimeout(() => {
        setShouldRender(false);
      }, 220);
      return () => window.clearTimeout(timer);
    }
  }, [activeOpen]);

  useEffect(() => {
    if (!shouldRender) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [shouldRender]);

  useEffect(() => {
    if (errorInfo && errorRef.current) {
      errorRef.current.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [errorInfo]);

  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    if (!getCachedAppSettings()) {
      setLoadingSettings(true);
    }
    void fetchAppSettings().then((res) => {
      if (!cancelled) {
        if (res) {
          setSettings(res);
        }
        setLoadingSettings(false);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [isOpen]);

  const effectiveCart = useMemo(() => {
    return cart
      .map((entry) => {
        const override = optimisticQtyOverrides[entry.item.id];
        return override !== undefined ? { ...entry, quantity: override } : entry;
      })
      .filter((entry) => entry.quantity > 0);
  }, [cart, optimisticQtyOverrides]);

  const handleInlineMapDragOrMove = (lat: number, lng: number) => {
    if (typingGeocodeTimerRef.current) {
      window.clearTimeout(typingGeocodeTimerRef.current);
      typingGeocodeTimerRef.current = null;
    }
    activeGeocodeAbortRef.current?.abort();
    geocodeSeqRef.current += 1;
    userManuallyDraggedRef.current = true;
    needsGeocodeRef.current = false;
    setGeocodingAddress(false);
    setPinSource('manual');
    setPinLat(lat);
    setPinLng(lng);
  };

  const openExpandedMapModal = () => {
    triggerHaptic(12);
    setExpandedDraftPin({
      lat: pinLat,
      lng: pinLng,
      label: `${locality}, Bathinda`,
      streetAddress: streetAddress || `${locality}, Bathinda, Punjab`,
      locality,
      mapsLink: `https://www.google.com/maps?q=${pinLat.toFixed(6)},${pinLng.toFixed(6)}`,
      source: pinSource,
    });
    setShowExpandedMapModal(true);
  };

  useEffect(() => {
    return () => {
      if (typingGeocodeTimerRef.current) {
        window.clearTimeout(typingGeocodeTimerRef.current);
      }
      activeGeocodeAbortRef.current?.abort();
    };
  }, []);

  const memoizedDoorstepPicker = useMemo(
    () => (
      <Suspense
        fallback={
          <div className="h-52 w-full rounded-2xl bg-neutral-200/80 animate-pulse flex items-center justify-center text-xs font-semibold text-neutral-500">
            Loading Satellite Map...
          </div>
        }
      >
        <LazyLeafletDoorstepPicker
          initialLat={pinLat}
          initialLng={pinLng}
          isOpen={activeOpen}
          autoDetectOnMount={false}
          heightClassName="h-52"
          externalCenter={externalCenter}
          onUserDragPin={handleInlineMapDragOrMove}
          onCoordsChange={handleInlineMapDragOrMove}
          onPinResolved={(res) => pinResolvedRef.current(res)}
          onExpandMap={openExpandedMapModal}
        />
      </Suspense>
    ),
    [pinLat, pinLng, activeOpen, externalCenter, locality, streetAddress, pinSource]
  );

  if (!shouldRender || effectiveCart.length === 0 || !restaurant) return null;

  const totalCartItems = effectiveCart.reduce((sum, c) => sum + c.quantity, 0);

  const uniqueGroceryItems = deduplicateGroceryItems(groceryItems);
  const selectedGroceryEntries: SelectedGroceryEntry[] = resolvedGroceryStoreId
    ? uniqueGroceryItems
        .filter((item) => item.in_stock !== false)
        .map((item) => ({
          item,
          qty: Math.max(0, Math.floor(groceryQuantities[item.id] || 0)),
        }))
        .filter((entry) => entry.qty > 0)
    : [];

  const bill = computeCheckoutBill({
    foodCart: effectiveCart,
    selectedGroceries: selectedGroceryEntries,
    distanceKm,
    deliveryTip,
    settings,
  });

  const itemTotal = bill.foodSubtotal;
  const totalGroceryQty = bill.groceryItemCount;
  const groceryTotal = bill.grocerySubtotal;
  const groceryAddonFee = bill.multiStopRiderFee;
  const rainSurge = bill.rainSurge;
  const deliveryFee = bill.deliveryFee;
  const platformFeeInclGst = bill.platformFeeInclGst;
  const restaurantAndDeliveryGst = bill.packagingAndHandlingFee;
  const gstAndOtherChargesTotal = bill.platformAndHandlingCharges;
  const toPay = bill.toPay;

  const handleIncrementGrocery = (itemId: string) => {
    const targetItem = uniqueGroceryItems.find((item) => item.id === itemId);
    if (!targetItem || targetItem.in_stock === false) return;
    setGroceryQuantities((prev) => {
      const currentTotal = uniqueGroceryItems.reduce((sum, item) => {
        if (item.in_stock === false) return sum;
        return sum + Math.max(0, Math.floor(prev[item.id] || 0));
      }, 0);
      if (currentTotal >= MAX_GROCERY_ITEMS) return prev;
      triggerHaptic(20);
      return {
        ...prev,
        [itemId]: Math.max(0, Math.floor(prev[itemId] || 0)) + 1,
      };
    });
  };

  const handleDecrementGrocery = (itemId: string) => {
    setGroceryQuantities((prev) => {
      const nextQty = (prev[itemId] || 0) - 1;
      if (nextQty <= 0) {
        const copy = { ...prev };
        delete copy[itemId];
        return copy;
      }
      return {
        ...prev,
        [itemId]: nextQty,
      };
    });
  };

  const handleRemoveGrocery = (itemId: string) => {
    triggerHaptic(15);
    setGroceryQuantities((prev) => {
      const copy = { ...prev };
      delete copy[itemId];
      return copy;
    });
  };

  const handleSelectPresetTip = (amount: number) => {
    setDeliveryTip(amount);
    setIsOtherTipMode(false);
    setCustomTipInput('');
  };

  const handleApplyCustomTip = () => {
    const parsed = Math.round(Number(customTipInput));
    if (!Number.isFinite(parsed) || parsed <= 0) {
      setDeliveryTip(0);
      return;
    }
    setDeliveryTip(Math.min(parsed, 5000));
  };

  const handleClearTip = () => {
    setDeliveryTip(0);
    setIsOtherTipMode(false);
    setCustomTipInput('');
  };

  const toggleInstructionPill = (pill: string) => {
    setSelectedPills((prev) =>
      prev.includes(pill) ? prev.filter((p) => p !== pill) : [...prev, pill]
    );
  };

  const buildCombinedTypedAddress = (landmarkVal: string, streetVal: string, locVal: string) => {
    const tLandmark = landmarkVal.trim();
    const tStreet = streetVal.trim();
    if (tLandmark && tStreet && !tStreet.toLowerCase().startsWith(tLandmark.toLowerCase())) {
      return `${tLandmark}, ${tStreet}`;
    }
    return tStreet || tLandmark || `${locVal}, Bathinda, Punjab`;
  };

  const runForwardGeocodeForAddress = async (
    rawText: string,
    targetLocality: string,
    moveMap = true,
    forcePinMove = false
  ) => {
    if (typingGeocodeTimerRef.current) {
      window.clearTimeout(typingGeocodeTimerRef.current);
      typingGeocodeTimerRef.current = null;
    }
    if (forcePinMove) {
      userManuallyDraggedRef.current = false;
    }
    activeGeocodeAbortRef.current?.abort();
    const seq = ++geocodeSeqRef.current;
    const controller = new AbortController();
    activeGeocodeAbortRef.current = controller;
    setGeocodingAddress(true);

    const geo = await geocodeBathindaAddress(rawText, targetLocality, controller.signal);
    if (
      controller.signal.aborted ||
      seq !== geocodeSeqRef.current ||
      (!forcePinMove && userManuallyDraggedRef.current)
    ) {
      setGeocodingAddress(false);
      return null;
    }

    setGeocodingAddress(false);
    needsGeocodeRef.current = false;
    setPinSource('manual');
    setPinLat(geo.lat);
    setPinLng(geo.lng);
    setLocality(geo.locality);
    setPinStatusNote(
      geo.source === 'nominatim'
        ? `Map pin matched "${rawText.trim()}" (${geo.lat.toFixed(4)}, ${geo.lng.toFixed(4)})`
        : `Map pin centered on ${geo.locality}, Bathinda`
    );

    if (moveMap) {
      setExternalCenter({
        lat: geo.lat,
        lng: geo.lng,
        nonce: Date.now(),
      });
    }

    return geo;
  };

  const handlePinResolved = (res: DoorstepPinResult) => {
    needsGeocodeRef.current = false;
    setPinLat(res.lat);
    setPinLng(res.lng);
    const keepTypedStreet =
      res.source === 'manual' &&
      !isLocalityPlaceholderAddress(streetAddress) &&
      isLocalityPlaceholderAddress(res.streetAddress);
    const resolvedStreet = keepTypedStreet ? streetAddress : res.streetAddress;
    if (!keepTypedStreet) {
      setStreetAddress(res.streetAddress);
    }
    setLocality(res.locality);
    setPinSource(res.source);
    if (res.source === 'gps') {
      userManuallyDraggedRef.current = false;
    }
    setPinStatusNote(
      res.source === 'gps'
        ? `Using live GPS pin (${res.lat.toFixed(4)}, ${res.lng.toFixed(4)})`
        : `Pinned on map (${res.lat.toFixed(4)}, ${res.lng.toFixed(4)})`
    );

    const combinedAddress = formatFullDeliveryAddress(
      houseLandmark,
      res.locality,
      resolvedStreet
    );

    const updatedLoc: LocationData = {
      label: res.label,
      full_address: combinedAddress || resolvedStreet,
      locality: res.locality,
      latitude: res.lat,
      longitude: res.lng,
      maps_link: res.mapsLink,
      source: res.source,
      updated_at: new Date().toISOString(),
    };
    saveLocation(updatedLoc);
    onLocationUpdated(updatedLoc);
  };
  pinResolvedRef.current = handlePinResolved;

  const handleOptimisticIncrement = (itemId: string, currentQty: number) => {
    triggerHaptic(12);
    setOptimisticQtyOverrides((prev) => ({ ...prev, [itemId]: currentQty + 1 }));
    onIncrementItem(itemId);
  };

  const handleOptimisticDecrement = (itemId: string, currentQty: number) => {
    triggerHaptic(12);
    setOptimisticQtyOverrides((prev) => ({
      ...prev,
      [itemId]: Math.max(0, currentQty - 1),
    }));
    onDecrementItem(itemId);
  };

  const handleOptimisticRemove = (itemId: string) => {
    triggerHaptic(15);
    setOptimisticQtyOverrides((prev) => ({ ...prev, [itemId]: 0 }));
    onRemoveItem(itemId);
  };

  const scheduleGeocodeFromTypedInputs = (
    nextLandmark: string,
    nextStreet: string,
    nextLocality: string
  ) => {
    if (typingGeocodeTimerRef.current) {
      window.clearTimeout(typingGeocodeTimerRef.current);
      typingGeocodeTimerRef.current = null;
    }
    activeGeocodeAbortRef.current?.abort();
    userManuallyDraggedRef.current = false;
    setPinSource('manual');
    needsGeocodeRef.current = true;

    const typedStreet = nextStreet.trim();
    const typedLandmark = nextLandmark.trim();
    const queryText = typedStreet || typedLandmark;
    if (queryText.length < 4 || isLocalityPlaceholderAddress(queryText)) {
      needsGeocodeRef.current = false;
      return;
    }

    const inferredLoc = resolveBathindaLocalityFromText(
      `${typedLandmark} ${typedStreet}`,
      nextLocality
    );

    const seq = ++geocodeSeqRef.current;
    typingGeocodeTimerRef.current = window.setTimeout(() => {
      if (seq !== geocodeSeqRef.current || userManuallyDraggedRef.current) return;
      void runForwardGeocodeForAddress(queryText, inferredLoc, true, false);
    }, 1000);
  };

  const handleLocalityChange = (nextLoc: string) => {
    if (typingGeocodeTimerRef.current) {
      window.clearTimeout(typingGeocodeTimerRef.current);
      typingGeocodeTimerRef.current = null;
    }
    activeGeocodeAbortRef.current?.abort();
    geocodeSeqRef.current += 1;
    userManuallyDraggedRef.current = false;
    needsGeocodeRef.current = false;
    setGeocodingAddress(false);

    setLocality(nextLoc);
    setPinSource('manual');
    const locCoords = LOCALITY_COORDS[nextLoc] || BATHINDA_CENTER;
    setPinLat(locCoords.lat);
    setPinLng(locCoords.lng);
    setExternalCenter({
      lat: locCoords.lat,
      lng: locCoords.lng,
      nonce: Date.now(),
    });
    setPinStatusNote(`Map pin centered on ${nextLoc}, Bathinda`);

    if (!streetAddress.trim() || isLocalityPlaceholderAddress(streetAddress)) {
      setStreetAddress(`${nextLoc}, Bathinda, Punjab`);
    }

    const updatedLoc: LocationData = {
      label: `${nextLoc}, Bathinda`,
      full_address:
        formatFullDeliveryAddress(
          houseLandmark,
          nextLoc,
          !streetAddress.trim() || isLocalityPlaceholderAddress(streetAddress)
            ? `${nextLoc}, Bathinda, Punjab`
            : streetAddress
        ) || `${nextLoc}, Bathinda, Punjab`,
      locality: nextLoc,
      latitude: locCoords.lat,
      longitude: locCoords.lng,
      maps_link: `https://www.google.com/maps?q=${locCoords.lat.toFixed(6)},${locCoords.lng.toFixed(6)}`,
      source: 'manual',
      updated_at: new Date().toISOString(),
    };
    saveLocation(updatedLoc);
    onLocationUpdated(updatedLoc);
  };

  const submitOrder = async () => {
    triggerHaptic(20);
    setErrorInfo(null);
    const cleanName = customerName.trim();
    const trimmedLandmark = houseLandmark.trim();
    const trimmedStreet = streetAddress.trim();
    const cleanAddress = formatFullDeliveryAddress(
      trimmedLandmark,
      locality,
      trimmedStreet
    );

    if (!cleanName) {
      setErrorInfo({ message: 'Please enter your name for the rider.' });
      return;
    }
    if (cleanAddress.length < 5) {
      setErrorInfo({
        message: 'Please pin your doorstep or enter your House / Street address in Bathinda.',
      });
      return;
    }

    setIsPlacingOrder(true);

    let finalLat = Number(pinLat.toFixed(6));
    let finalLng = Number(pinLng.toFixed(6));
    let finalLocality = locality;
    let finalDistanceKm = Number(distanceKm.toFixed(1));
    let finalDeliveryFee = deliveryFee;

    // Only auto-geocode if the user typed an address and did NOT manually drag the pin afterward
    if (pinSource === 'manual' && needsGeocodeRef.current && !userManuallyDraggedRef.current) {
      const geo = await geocodeBathindaAddress(
        buildCombinedTypedAddress(trimmedLandmark, trimmedStreet, locality),
        locality
      );
      if (!userManuallyDraggedRef.current) {
        finalLat = geo.lat;
        finalLng = geo.lng;
        finalLocality = geo.locality;
        setPinLat(finalLat);
        setPinLng(finalLng);
        setLocality(finalLocality);
        needsGeocodeRef.current = false;

        const driveRes = await calculateDrivingDistanceAndFee(restLat, restLng, finalLat, finalLng);
        finalDistanceKm = Number(driveRes.distanceKm.toFixed(1));
        finalDeliveryFee = round2(computeTieredDeliveryFee(finalDistanceKm, settings));
      }
    }

    const finalFormattedAddress = formatFullDeliveryAddress(
      trimmedLandmark,
      finalLocality,
      trimmedStreet
    );

    const instructionsCombined = [...selectedPills, customNote.trim()]
      .filter(Boolean)
      .join(', ');

    const deliveryInstructionParts: string[] = [];
    const trimmedDirections = directionsText.trim();
    for (const card of DELIVERY_INSTRUCTION_CARDS) {
      if (!selectedDeliveryInstructions.includes(card.id)) continue;
      if (card.id === 'directions') {
        deliveryInstructionParts.push(
          trimmedDirections ? `Directions to reach: ${trimmedDirections}` : card.label
        );
      } else {
        deliveryInstructionParts.push(card.label);
      }
    }
    if (trimmedDirections && !selectedDeliveryInstructions.includes('directions')) {
      deliveryInstructionParts.push(`Directions to reach: ${trimmedDirections}`);
    }
    const deliveryInstructionsCombined = deliveryInstructionParts.join(', ');

    const mapsLink = `https://www.google.com/maps?q=${finalLat},${finalLng}`;
    const persistedLocation: LocationData = {
      label: `${finalLocality}, Bathinda`,
      full_address: finalFormattedAddress,
      locality: finalLocality,
      latitude: finalLat,
      longitude: finalLng,
      maps_link: mapsLink,
      source: pinSource,
      updated_at: new Date().toISOString(),
    };
    saveLocation(persistedLocation);
    onLocationUpdated(persistedLocation);

    const updatedSession: CustomerSession = {
      ...session,
      name: cleanName,
      saved_address: finalFormattedAddress,
      house_landmark: houseLandmark.trim(),
      locality: finalLocality,
      customer_lat: finalLat,
      customer_lng: finalLng,
      is_logged_in: true,
    };

    try {
      await upsertCustomerProfile(updatedSession);
      const generatedOrderId = `BB-${Date.now().toString().slice(-6)}`;
      const pickupPin = generatePickupPin();
      const restaurantAddress = restaurant.locality
        ? `${restaurant.locality}, Bathinda`
        : 'Bathinda';
      const normalizedCartItems = effectiveCart.map((c) => {
        const customerItemPrice = getItemSellingPrice(c.item);
        return {
          id: c.item.base_item_id || c.item.id,
          name: c.item.name,
          price: customerItemPrice,
          app_price: customerItemPrice,
          quantity: c.quantity,
          is_veg: c.item.is_veg,
        };
      });
      const hasFoodItems = normalizedCartItems.length > 0;
      const hasGroceryAddon =
        Boolean(resolvedGroceryStoreId) && selectedGroceryEntries.length > 0;
      const groceryOrderItems = hasGroceryAddon
        ? selectedGroceryEntries.map(({ item, qty }) => ({
            name: item.name,
            qty,
            price: item.price,
          }))
        : [];
      const groceryStoreId = hasGroceryAddon ? resolvedGroceryStoreId : null;
      const foodStatus = hasFoodItems ? 'pending' : null;
      const groceryStatus = hasGroceryAddon ? 'waiting_for_food' : null;

      const finalBill = computeCheckoutBill({
        foodCart: effectiveCart,
        selectedGroceries: selectedGroceryEntries,
        distanceKm: finalDistanceKm,
        deliveryTip,
        settings,
      });

      const createdOrder = await createOrder({
        order_id: generatedOrderId,
        restaurant_id: restaurant.id,
        restaurant_name: restaurant.name,
        restaurant_address: restaurantAddress,
        restaurant_lat: restLat,
        restaurant_lng: restLng,
        customer_name: cleanName,
        customer_phone: session.phone,
        delivery_address: finalFormattedAddress,
        locality: finalLocality,
        latitude: finalLat,
        longitude: finalLng,
        delivery_lat: finalLat,
        delivery_lng: finalLng,
        maps_link: mapsLink,
        items_json: normalizedCartItems,
        item_total: finalBill.foodSubtotal,
        food_subtotal: finalBill.foodSubtotal,
        delivery_fee: finalBill.deliveryFee,
        distance_km: finalDistanceKm,
        rider_payout: finalBill.deliveryFee,
        platform_fee: finalBill.basePlatformFee,
        food_gst: finalBill.itemGst,
        delivery_gst: finalBill.deliveryGst,
        platform_gst: finalBill.platformGst,
        total_gst: finalBill.totalGst,
        delivery_tip: finalBill.deliveryTip,
        has_grocery: hasGroceryAddon,
        grocery_store_id: groceryStoreId,
        grocery_items: groceryOrderItems,
        grocery_total: finalBill.grocerySubtotal,
        grocery_addon_fee: finalBill.multiStopRiderFee,
        grocery_picked_up: false,
        food_status: foodStatus,
        grocery_status: groceryStatus,
        grand_total: finalBill.toPay,
        payment_method: 'cod',
        doorstep_payment_method: 'cod',
        is_doorstep_paid: false,
        payment_status: 'Pending',
        pickup_pin: pickupPin,
        status: 'pending',
        instructions: instructionsCombined,
        delivery_instructions: deliveryInstructionsCombined,
      });

      setIsPlacingOrder(false);
      setGroceryQuantities({});
      setSelectedDeliveryInstructions([]);
      setDirectionsText('');
      onOnlineOrderConfirmed(createdOrder, updatedSession);
    } catch (err) {
      setIsPlacingOrder(false);
      const errObj = err as { message?: string; details?: string | null };
      setErrorInfo({
        message:
          errObj?.message ||
          'Unable to place your order right now. Please try again.',
        details: errObj?.details || undefined,
      });
    }
  };

  return (
    <div
      className={`fixed inset-0 z-50 bg-gray-50 flex flex-col transition-[transform,opacity] duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] ${
        isTransitionVisible
          ? 'translate-y-0 opacity-100'
          : 'translate-y-6 opacity-0 pointer-events-none'
      }`}
    >
      <div className="w-full max-w-md mx-auto h-full flex flex-col bg-gray-50">
        {/* Sticky Solid White Top Header */}
        <header className="sticky top-0 z-10 bg-white border-b border-gray-200/80 px-3 py-2.5 flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-1.5 min-w-0 flex-1">
            <button
              type="button"
              onClick={onClose}
              aria-label="Back to restaurant menu"
              className="min-h-[44px] min-w-[44px] rounded-full flex items-center justify-center text-[#1C1C1C] hover:bg-neutral-100 active:scale-95 transition-transform shrink-0"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <h2 className="font-display text-base font-extrabold text-[#1C1C1C] truncate">
                {restaurant.name}
              </h2>
              <p className="text-[11px] font-medium text-neutral-500 truncate tabular-nums">
                {totalCartItems} {totalCartItems === 1 ? 'item' : 'items'} · {restaurant.delivery_time}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClearCart}
            aria-label="Clear cart"
            title="Clear cart"
            className="min-h-[44px] min-w-[44px] rounded-full flex items-center justify-center text-neutral-500 hover:text-[#E23744] hover:bg-[#E23744]/10 active:scale-95 transition-colors shrink-0"
          >
            <Trash2 className="w-4 h-4" />
          </button>
        </header>

        {/* Smoothly Scrollable Middle Section */}
        <div className="flex-1 overflow-y-auto px-4 pt-4 pb-28 space-y-4 overscroll-contain">
          {/* Cart Items Card */}
          <div className="rounded-2xl bg-white p-4 shadow-xs space-y-3.5">
            {effectiveCart.map(({ item, quantity }) => (
              <div key={item.id} className="flex items-center justify-between gap-3">
                <div className="flex items-start gap-2.5 min-w-0 flex-1">
                  <div className="pt-0.5">
                    <VegBadge isVeg={item.is_veg} size="sm" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-[#1C1C1C] leading-snug">
                      {item.name}
                    </p>
                    <p className="text-xs text-neutral-500 tabular-nums mt-0.5">
                      ₹{getItemSellingPrice(item)} each
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <div className="h-8 rounded-xl border border-[#E23744]/40 bg-[#E23744]/5 text-[#E23744] flex items-center gap-1 px-1.5">
                    <button
                      type="button"
                      onClick={() => handleOptimisticDecrement(item.id, quantity)}
                      className="w-6 h-7 flex items-center justify-center active:scale-90 transition-transform"
                      aria-label={
                        quantity === 1
                          ? `Remove ${item.name} from cart`
                          : `Decrease quantity of ${item.name}`
                      }
                    >
                      <Minus className="w-3.5 h-3.5" />
                    </button>
                    <span className="text-xs font-extrabold tabular-nums min-w-[14px] text-center">
                      {quantity}
                    </span>
                    <button
                      type="button"
                      onClick={() => handleOptimisticIncrement(item.id, quantity)}
                      className="w-6 h-7 flex items-center justify-center active:scale-90 transition-transform"
                      aria-label={`Increase quantity of ${item.name}`}
                    >
                      <Plus className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <span className="text-sm font-bold text-[#1C1C1C] tabular-nums min-w-[44px] text-right">
                    ₹{getItemSellingPrice(item) * quantity}
                  </span>
                  <button
                    type="button"
                    onClick={() => handleOptimisticRemove(item.id)}
                    aria-label={`Delete ${item.name} from cart`}
                    title="Remove item"
                    className="w-8 h-8 rounded-lg flex items-center justify-center text-neutral-400 hover:text-[#E23744] hover:bg-[#E23744]/10 active:scale-90 transition-colors"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>

          {/* Daily Essentials Grocery Add-On (Collapsible Dropdown, Closed by Default) */}
          {Boolean(resolvedGroceryStoreId) && (
            <section
              aria-label="Daily Essentials Grocery Add-On"
              className="rounded-2xl bg-white shadow-xs border border-[#24963F]/20 overflow-hidden"
            >
              <button
                type="button"
                aria-expanded={isGroceriesExpanded}
                onClick={() => {
                  triggerHaptic(10);
                  setIsGroceriesExpanded((prev) => !prev);
                }}
                className="w-full p-4 flex items-center justify-between gap-3 text-left hover:bg-neutral-50/70 active:bg-neutral-100/70 transition-colors"
              >
                <div className="flex items-start gap-3 min-w-0 flex-1">
                  <div className="w-9 h-9 rounded-xl bg-[#24963F]/10 text-[#24963F] flex items-center justify-center shrink-0 mt-0.5">
                    <ShoppingBasket className="w-4 h-4" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="font-display text-xs font-extrabold text-[#1C1C1C] leading-snug">
                      Need Milk, Bread, Cold Drinks or Snacks?
                    </p>
                    <p className="text-[11px] text-neutral-600 mt-0.5 tabular-nums">
                      {totalGroceryQty > 0
                        ? `₹${formatCurrencyValue(groceryTotal)} + ₹${groceryAddonFee} Multi-Stop Rider Fee`
                        : `Add up to ${MAX_GROCERY_ITEMS} daily essentials · ₹${GROCERY_ADDON_FEE} Multi-Stop Rider Fee`}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {totalGroceryQty > 0 && (
                    <span className="inline-flex items-center rounded-md bg-[#24963F] text-white px-2 py-0.5 text-[11px] font-extrabold tabular-nums whitespace-nowrap">
                      {totalGroceryQty} added
                    </span>
                  )}
                  <span
                    aria-hidden="true"
                    className="w-7 h-7 rounded-full bg-neutral-100 text-neutral-700 flex items-center justify-center"
                  >
                    <ChevronDown
                      className={`w-4 h-4 transition-transform duration-200 ${
                        isGroceriesExpanded ? 'rotate-180' : 'rotate-0'
                      }`}
                    />
                  </span>
                </div>
              </button>

              <div
                className={`grid transition-[grid-template-rows,opacity] duration-200 ease-out ${
                  isGroceriesExpanded
                    ? 'grid-rows-[1fr] opacity-100'
                    : 'grid-rows-[0fr] opacity-0'
                }`}
              >
                <div className="overflow-hidden">
                  <div className="px-4 pb-4 pt-1 border-t border-neutral-100 space-y-2.5">
                    {loadingGroceries ? (
                      <div className="space-y-2 pt-2">
                        <div className="h-12 rounded-xl bg-[#F4F5F7] animate-pulse" />
                        <div className="h-12 rounded-xl bg-[#F4F5F7] animate-pulse" />
                      </div>
                    ) : uniqueGroceryItems.length === 0 ? (
                      <p className="text-xs text-neutral-500 pt-2">
                        No daily essentials are currently available at the paired store.
                      </p>
                    ) : (
                      <div className="space-y-2 pt-2 max-h-60 overflow-y-auto pr-0.5">
                        {uniqueGroceryItems.map((gItem) => {
                          const isOutOfStock = gItem.in_stock === false;
                          const qty = isOutOfStock
                            ? 0
                            : Math.max(0, Math.floor(groceryQuantities[gItem.id] || 0));
                          const limitReached = totalGroceryQty >= MAX_GROCERY_ITEMS;
                          return (
                            <div
                              key={gItem.id}
                              aria-disabled={isOutOfStock}
                              className={`rounded-xl border px-3 py-2 flex items-center justify-between gap-2.5 transition-opacity ${
                                isOutOfStock
                                  ? 'bg-neutral-100/90 border-neutral-200 opacity-65 grayscale'
                                  : 'bg-[#F4F5F7]/75 border-neutral-200/70'
                              }`}
                            >
                              <div className="min-w-0 flex-1">
                                <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                                  <p
                                    className={`text-xs font-bold truncate ${
                                      isOutOfStock ? 'text-neutral-500' : 'text-[#1C1C1C]'
                                    }`}
                                  >
                                    {gItem.name}
                                  </p>
                                  {isOutOfStock && (
                                    <span className="inline-flex items-center px-1.5 py-0.5 rounded-md bg-neutral-200 border border-neutral-300 text-[10px] font-extrabold text-neutral-700 whitespace-nowrap shrink-0">
                                      Out of Stock
                                    </span>
                                  )}
                                </div>
                                <p className="text-[11px] text-neutral-500 tabular-nums mt-0.5">
                                  ₹{gItem.price}
                                  {gItem.unit ? ` · ${gItem.unit}` : ''}
                                  {gItem.category ? ` · ${gItem.category}` : ''}
                                </p>
                              </div>

                              {qty === 0 || isOutOfStock ? (
                                <button
                                  type="button"
                                  disabled={isOutOfStock || limitReached}
                                  onClick={() => handleIncrementGrocery(gItem.id)}
                                  aria-label={
                                    isOutOfStock
                                      ? `${gItem.name} is out of stock`
                                      : `Add ${gItem.name}`
                                  }
                                  title={
                                    isOutOfStock
                                      ? 'Out of Stock'
                                      : limitReached
                                        ? `Maximum ${MAX_GROCERY_ITEMS} grocery items reached`
                                        : `Add ${gItem.name}`
                                  }
                                  className={`min-h-[36px] px-3 rounded-lg border text-xs font-extrabold whitespace-nowrap shrink-0 transition-transform ${
                                    isOutOfStock
                                      ? 'border-neutral-300 bg-neutral-200/70 text-neutral-500 cursor-not-allowed'
                                      : 'border-[#24963F] bg-white text-[#24963F] active:scale-95 disabled:opacity-40 disabled:border-neutral-300 disabled:text-neutral-400 disabled:cursor-not-allowed'
                                  }`}
                                >
                                  + Add
                                </button>
                              ) : (
                                <div className="flex items-center gap-1.5 shrink-0">
                                  <div className="min-h-[36px] rounded-lg bg-[#24963F] text-white flex items-center gap-1.5 px-1.5">
                                    <button
                                      type="button"
                                      onClick={() => handleDecrementGrocery(gItem.id)}
                                      className="w-6 h-7 flex items-center justify-center"
                                      aria-label={
                                        qty === 1
                                          ? `Remove ${gItem.name}`
                                          : `Decrease ${gItem.name}`
                                      }
                                    >
                                      <Minus className="w-3.5 h-3.5" />
                                    </button>
                                    <span className="text-xs font-extrabold tabular-nums min-w-[14px] text-center">
                                      {qty}
                                    </span>
                                    <button
                                      type="button"
                                      disabled={limitReached}
                                      onClick={() => handleIncrementGrocery(gItem.id)}
                                      className="w-6 h-7 flex items-center justify-center disabled:opacity-40"
                                      aria-label={`Add one more ${gItem.name}`}
                                    >
                                      <Plus className="w-3.5 h-3.5" />
                                    </button>
                                  </div>
                                  <button
                                    type="button"
                                    onClick={() => handleRemoveGrocery(gItem.id)}
                                    aria-label={`Delete ${gItem.name} from cart`}
                                    title="Remove item"
                                    className="w-8 h-8 rounded-lg flex items-center justify-center text-neutral-400 hover:text-[#E23744] hover:bg-[#E23744]/10 active:scale-90 transition-colors"
                                  >
                                    <Trash2 className="w-4 h-4" />
                                  </button>
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}

                    {totalGroceryQty >= MAX_GROCERY_ITEMS && (
                      <p className="text-[11px] font-semibold text-[#FF5200]">
                        Maximum {MAX_GROCERY_ITEMS} grocery items limit reached for this order.
                      </p>
                    )}
                  </div>
                </div>
              </div>
            </section>
          )}

          {/* Inline Swiggy-Style Delivery Tip Selector right above Bill Summary */}
          {showTipSelector && (
            <div className="rounded-2xl bg-white p-4 shadow-xs border border-[#FF5200]/25 space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-start gap-2.5 min-w-0">
                  <div className="w-8 h-8 rounded-xl bg-[#FF5200]/10 text-[#FF5200] flex items-center justify-center shrink-0 mt-0.5">
                    <Heart className="w-4 h-4 fill-[#FF5200]" />
                  </div>
                  <div className="min-w-0">
                    <p className="font-display text-xs font-extrabold text-[#1C1C1C]">
                      Tip your delivery partner
                    </p>
                    <p className="text-[11px] text-neutral-600 leading-relaxed mt-0.5">
                      You&apos;ve made their day! 100% of the tip will go to your delivery
                      partner.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setShowTipSelector(false)}
                  aria-label="Close tip selector"
                  className="w-7 h-7 rounded-full flex items-center justify-center text-neutral-400 hover:bg-neutral-100 shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="grid grid-cols-4 gap-2">
                {([20, 30, 50] as const).map((amt) => {
                  const selected = !isOtherTipMode && deliveryTip === amt;
                  return (
                    <button
                      key={amt}
                      type="button"
                      onClick={() => handleSelectPresetTip(amt)}
                      className={`min-h-[40px] rounded-xl text-xs font-extrabold border tabular-nums transition-all active:scale-95 ${
                        selected
                          ? 'bg-[#FF5200]/10 border-[#FF5200] text-[#FF5200] shadow-xs'
                          : 'bg-[#F4F5F7] border-neutral-200 text-[#1C1C1C] hover:border-[#FF5200]/50'
                      }`}
                    >
                      ₹{amt}
                    </button>
                  );
                })}
                <button
                  type="button"
                  onClick={() => {
                    setIsOtherTipMode(true);
                    if (deliveryTip > 0 && ![20, 30, 50].includes(deliveryTip)) {
                      setCustomTipInput(String(deliveryTip));
                    }
                  }}
                  className={`min-h-[40px] rounded-xl text-xs font-extrabold border transition-all active:scale-95 ${
                    isOtherTipMode ||
                    (deliveryTip > 0 && ![20, 30, 50].includes(deliveryTip))
                      ? 'bg-[#FF5200]/10 border-[#FF5200] text-[#FF5200] shadow-xs'
                      : 'bg-[#F4F5F7] border-neutral-200 text-[#1C1C1C] hover:border-[#FF5200]/50'
                  }`}
                >
                  Other
                </button>
              </div>

              {isOtherTipMode && (
                <div className="flex items-center gap-2 pt-0.5">
                  <div className="flex-1 flex items-center rounded-xl border border-neutral-200 bg-[#F4F5F7]/70 px-3 min-h-[42px] focus-within:border-[#FF5200] focus-within:bg-white">
                    <span className="text-sm font-bold text-neutral-500 mr-1">₹</span>
                    <input
                      type="number"
                      min={1}
                      max={5000}
                      inputMode="numeric"
                      value={customTipInput}
                      onChange={(e) => {
                        setCustomTipInput(e.target.value);
                        const num = Math.round(Number(e.target.value));
                        if (Number.isFinite(num) && num > 0) {
                          setDeliveryTip(Math.min(num, 5000));
                        } else if (!e.target.value) {
                          setDeliveryTip(0);
                        }
                      }}
                      placeholder="Enter custom tip"
                      className="w-full bg-transparent text-sm font-bold text-[#1C1C1C] placeholder:text-neutral-400 focus:outline-none tabular-nums"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={handleApplyCustomTip}
                    className="min-h-[42px] px-4 rounded-xl bg-[#FF5200] text-white text-xs font-extrabold active:scale-95 transition-transform shrink-0"
                  >
                    Apply
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Swiggy-Style Delivery Type & Instructions Tabbed Card */}
          <section
            aria-label="Delivery Type and Instructions"
            className="rounded-2xl bg-white p-3.5 shadow-xs border border-neutral-100 space-y-3"
          >
            {/* Top Segmented Tab Bar */}
            <div
              role="tablist"
              aria-label="Delivery options"
              className="grid grid-cols-2 gap-1 rounded-xl bg-neutral-100 p-1"
            >
              <button
                type="button"
                role="tab"
                aria-selected={deliveryCardTab === 'delivery_type'}
                onClick={() => {
                  triggerHaptic(8);
                  setDeliveryCardTab('delivery_type');
                }}
                className={`min-h-[38px] rounded-lg px-3 text-xs transition-all flex items-center justify-center ${
                  deliveryCardTab === 'delivery_type'
                    ? 'bg-[#111827] text-white font-bold shadow-xs'
                    : 'text-neutral-500 font-semibold hover:text-[#111827]'
                }`}
              >
                Delivery Type
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={deliveryCardTab === 'instructions'}
                onClick={() => {
                  triggerHaptic(8);
                  setDeliveryCardTab('instructions');
                }}
                className={`min-h-[38px] rounded-lg px-3 text-xs transition-all flex items-center justify-center gap-1.5 ${
                  deliveryCardTab === 'instructions'
                    ? 'bg-[#111827] text-white font-bold shadow-xs'
                    : 'text-neutral-500 font-semibold hover:text-[#111827]'
                }`}
              >
                <span>Instructions</span>
                {selectedDeliveryInstructions.length > 0 && (
                  <span
                    className={`min-w-[18px] h-[18px] px-1 rounded-full text-[10px] font-extrabold tabular-nums flex items-center justify-center ${
                      deliveryCardTab === 'instructions'
                        ? 'bg-white text-[#111827]'
                        : 'bg-[#111827] text-white'
                    }`}
                  >
                    {selectedDeliveryInstructions.length}
                  </span>
                )}
              </button>
            </div>

            {deliveryCardTab === 'delivery_type' ? (
              <div
                role="tabpanel"
                aria-label="Delivery Type"
                className="rounded-xl border-2 border-[#111827] bg-[#111827]/[0.03] p-3.5 flex items-start gap-3"
              >
                <div className="w-9 h-9 rounded-xl bg-[#111827] text-white flex items-center justify-center shrink-0 mt-0.5">
                  <Truck className="w-4 h-4" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <p className="font-display text-xs font-extrabold text-[#111827] leading-snug">
                      Standard Doorstep Delivery (25–30 mins)
                    </p>
                    <span
                      aria-hidden="true"
                      className="w-5 h-5 rounded-full bg-[#111827] text-white flex items-center justify-center shrink-0"
                    >
                      <Check className="w-3 h-3 stroke-[3]" />
                    </span>
                  </div>
                  <p className="text-[11px] font-medium text-neutral-600 mt-1 leading-snug">
                    Pay on Doorstep via UPI QR or Cash when rider arrives
                  </p>
                </div>
              </div>
            ) : (
              <div role="tabpanel" aria-label="Delivery Instructions" className="space-y-3">
                <div className="flex gap-2.5 overflow-x-auto no-scrollbar pb-1">
                  {DELIVERY_INSTRUCTION_CARDS.map((card) => {
                    const isSelected = selectedDeliveryInstructions.includes(card.id);
                    return (
                      <button
                        key={card.id}
                        type="button"
                        aria-pressed={isSelected}
                        onClick={() => {
                          triggerHaptic(10);
                          setSelectedDeliveryInstructions((prev) =>
                            prev.includes(card.id)
                              ? prev.filter((item) => item !== card.id)
                              : [...prev, card.id]
                          );
                        }}
                        className={`relative w-[100px] h-[100px] shrink-0 rounded-2xl border p-2.5 flex flex-col items-start justify-between text-left transition-all active:scale-95 ${
                          isSelected
                            ? 'border-[#111827] bg-[#111827]/[0.05] text-[#111827] ring-1 ring-[#111827]'
                            : 'border-neutral-200 bg-neutral-50/70 text-neutral-600 hover:border-neutral-300'
                        }`}
                      >
                        <div className="w-full flex items-start justify-between gap-1">
                          <span
                            className={
                              isSelected ? 'text-[#111827]' : 'text-neutral-700'
                            }
                          >
                            {renderDeliveryInstructionIcon(card.id)}
                          </span>
                          {isSelected && (
                            <span
                              aria-hidden="true"
                              className="w-4 h-4 rounded-full bg-[#111827] text-white flex items-center justify-center shrink-0"
                            >
                              <Check className="w-2.5 h-2.5 stroke-[3]" />
                            </span>
                          )}
                        </div>
                        <span
                          className={`text-[11px] leading-tight ${
                            isSelected
                              ? 'font-extrabold text-[#111827]'
                              : 'font-semibold text-neutral-700'
                          }`}
                        >
                          {card.label}
                        </span>
                      </button>
                    );
                  })}
                </div>

                {selectedDeliveryInstructions.includes('directions') && (
                  <div className="space-y-1">
                    <label
                      htmlFor="delivery-directions-input"
                      className="block text-[11px] font-bold text-[#111827]"
                    >
                      Directions to reach
                    </label>
                    <input
                      id="delivery-directions-input"
                      type="text"
                      value={directionsText}
                      onChange={(e) => setDirectionsText(e.target.value)}
                      placeholder="e.g. Take right after park, blue gate opposite ATM"
                      className="w-full min-h-[42px] rounded-xl border border-neutral-300 bg-neutral-50 px-3 text-xs font-medium text-[#1C1C1C] placeholder:text-neutral-400 focus:border-[#111827] focus:bg-white focus:outline-none"
                    />
                  </div>
                )}
              </div>
            )}
          </section>

          {/* Swiggy-Style Bill Summary Card */}
          <div className="rounded-2xl bg-white p-4 shadow-xs space-y-2.5 relative">
            <div className="flex items-center gap-2 text-xs font-bold text-[#1C1C1C]">
              <Receipt className="w-4 h-4 text-[#E23744]" />
              <span>Bill Summary</span>
            </div>

            <div className="space-y-2 text-sm pt-1">
              <div className="flex justify-between text-neutral-600">
                <span>Item Total</span>
                <span className="font-semibold text-[#1C1C1C] tabular-nums">
                  ₹{formatCurrencyValue(itemTotal)}
                </span>
              </div>

              {totalGroceryQty > 0 && (
                <>
                  <div className="flex justify-between text-neutral-600">
                    <span>
                      Daily Essentials ({totalGroceryQty}{' '}
                      {totalGroceryQty === 1 ? 'item' : 'items'})
                    </span>
                    <span className="font-semibold text-[#1C1C1C] tabular-nums">
                      ₹{formatCurrencyValue(groceryTotal)}
                    </span>
                  </div>
                  <div className="flex justify-between text-neutral-600">
                    <span>Multi-Stop Rider Fee</span>
                    <span className="font-semibold text-[#24963F] tabular-nums">
                      ₹{groceryAddonFee}
                    </span>
                  </div>
                </>
              )}

              <div className="flex items-center justify-between text-neutral-600 gap-2">
                <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                  <span className="whitespace-nowrap">
                    Delivery Fee |{' '}
                    <span className="font-semibold text-[#1C1C1C] tabular-nums">
                      {distanceKm.toFixed(1)} km
                    </span>
                  </span>
                  {rainSurge > 0 && (
                    <span className="inline-flex items-center rounded-md bg-sky-50 border border-sky-200 px-1.5 py-0.5 text-[10px] font-bold text-sky-700 whitespace-nowrap tabular-nums">
                      🌧️ Incl. ₹{formatCurrencyValue(rainSurge)} Rain Surge
                    </span>
                  )}
                </div>
                {loadingSettings && !settings ? (
                  <span className="h-4 w-12 rounded bg-neutral-200 animate-pulse shrink-0" />
                ) : (
                  <span className="font-semibold text-[#1C1C1C] tabular-nums shrink-0">
                    ₹{formatCurrencyValue(deliveryFee)}
                  </span>
                )}
              </div>

              {/* Delivery Tip Row */}
              <div className="flex items-center justify-between text-neutral-600">
                <span>Delivery Tip</span>
                {deliveryTip > 0 ? (
                  <div className="inline-flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setShowTipSelector(true)}
                      className="font-bold text-[#FF5200] tabular-nums hover:underline"
                    >
                      ₹{deliveryTip}
                    </button>
                    <button
                      type="button"
                      onClick={handleClearTip}
                      aria-label="Remove delivery tip"
                      className="w-5 h-5 rounded-full bg-neutral-100 text-neutral-500 hover:bg-[#E23744]/10 hover:text-[#E23744] flex items-center justify-center transition-colors"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setShowTipSelector((prev) => !prev)}
                    className="font-bold text-[#FF5200] hover:text-[#E23744] text-sm transition-colors"
                  >
                    Add tip
                  </button>
                )}
              </div>

              {/* Tappable Platform & Handling Charges Row */}
              <div className="flex items-center justify-between text-neutral-600">
                <button
                  type="button"
                  onClick={() => setShowGstBreakdown(true)}
                  className="text-left text-neutral-600 border-b border-dotted border-neutral-400 hover:text-[#1C1C1C] hover:border-[#1C1C1C] transition-colors pb-0.5"
                >
                  Platform &amp; Handling Charges
                </button>
                {loadingSettings && !settings ? (
                  <span className="h-4 w-14 rounded bg-neutral-200 animate-pulse shrink-0" />
                ) : (
                  <span className="font-semibold text-[#1C1C1C] tabular-nums">
                    ₹{gstAndOtherChargesTotal.toFixed(2)}
                  </span>
                )}
              </div>

              <div className="pt-2.5 border-t border-dashed border-neutral-200 flex justify-between items-center">
                <span className="font-display text-base font-extrabold text-[#1C1C1C]">
                  To Pay
                </span>
                {loadingSettings && !settings ? (
                  <span className="h-5 w-16 rounded bg-neutral-200 animate-pulse shrink-0" />
                ) : (
                  <span className="font-display text-lg font-extrabold text-[#1C1C1C] tabular-nums">
                    ₹{toPay.toFixed(2)}
                  </span>
                )}
              </div>
            </div>
          </div>

          {showGstBreakdown && (
            <div
              className="fixed inset-0 z-[70] flex items-center justify-center bg-black/50 backdrop-blur-[1px] px-4"
              onClick={(e) => {
                e.stopPropagation();
                setShowGstBreakdown(false);
              }}
            >
              <div
                role="dialog"
                aria-modal="true"
                aria-label="Platform & Handling Charges breakdown"
                onClick={(e) => e.stopPropagation()}
                className="w-full max-w-[390px] rounded-2xl bg-white p-5 shadow-2xl border border-neutral-100 space-y-4"
              >
                <div className="flex items-center justify-between gap-2 pb-3 border-b border-neutral-100">
                  <h4 className="font-display text-base font-extrabold text-[#1C1C1C]">
                    Platform &amp; Handling Charges
                  </h4>
                  <button
                    type="button"
                    onClick={() => setShowGstBreakdown(false)}
                    aria-label="Close Platform & Handling Charges breakdown"
                    className="w-7 h-7 rounded-full bg-neutral-100 text-neutral-600 hover:bg-neutral-200 hover:text-[#1C1C1C] flex items-center justify-center transition-colors"
                  >
                    <ChevronUp className="w-4 h-4" />
                  </button>
                </div>

                <div className="space-y-4">
                  <div>
                    <div className="flex items-center justify-between gap-3">
                      <span className="text-sm font-semibold text-[#1C1C1C]">
                        Platform Fee
                      </span>
                      <span className="text-sm font-bold text-[#1C1C1C] tabular-nums shrink-0">
                        ₹{platformFeeInclGst.toFixed(2)}
                      </span>
                    </div>
                    <p className="text-xs text-neutral-500 leading-relaxed mt-1">
                      This fee helps us operate and maintain the BathindaBite platform
                    </p>
                  </div>

                  <div>
                    <div className="flex items-center justify-between gap-3">
                      <span className="text-sm font-semibold text-[#1C1C1C]">
                        Packaging &amp; Handling Fee
                      </span>
                      <span className="text-sm font-bold text-[#1C1C1C] tabular-nums shrink-0">
                        ₹{restaurantAndDeliveryGst.toFixed(2)}
                      </span>
                    </div>
                    <p className="text-xs text-neutral-500 leading-relaxed mt-1">
                      Covers restaurant packaging and order handling charges
                    </p>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Doorstep Map Picker & Auto-Filled Checkout Form */}
          <div className="rounded-2xl bg-white p-4 shadow-xs space-y-3.5">
            <h3 className="font-display text-sm font-extrabold text-[#1C1C1C]">
              Delivery Location &amp; Details
            </h3>

            {/* Memoized Interactive Satellite + Street Labels Leaflet Pin Picker */}
            {memoizedDoorstepPicker}

            {(geocodingAddress || pinStatusNote) && (
              <div className="rounded-xl bg-[#F4F5F7] border border-neutral-200/80 px-3 py-2 flex items-center justify-between gap-2 text-[11px]">
                <span className="inline-flex items-center gap-1.5 font-semibold text-neutral-700 truncate">
                  <MapPin className="w-3.5 h-3.5 text-[#E23744] shrink-0" />
                  <span className="truncate">
                    {geocodingAddress
                      ? 'Locating typed address on Bathinda map...'
                      : pinStatusNote}
                  </span>
                </span>
              </div>
            )}

            <div className="grid grid-cols-1 gap-3 pt-1">
              <div>
                <label className="block text-[11px] font-semibold text-neutral-500 mb-1">
                  Customer Name
                </label>
                <input
                  type="text"
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  placeholder="Your full name"
                  className="w-full min-h-[44px] rounded-xl border border-neutral-200 bg-[#F4F5F7]/60 px-3 text-sm font-medium text-[#1C1C1C] focus:border-[#E23744] focus:bg-white focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-neutral-500 mb-1">
                  Verified Mobile Number
                </label>
                <div className="w-full min-h-[44px] rounded-xl border border-neutral-200 bg-neutral-100 px-3 flex items-center justify-between text-sm font-bold text-neutral-600 tabular-nums">
                  <span>+91 {session.phone.slice(-10)}</span>
                  <Lock className="w-3.5 h-3.5 text-[#24963F]" />
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-neutral-500 mb-1">
                  House No. / Street / Landmark
                </label>
                <input
                  type="text"
                  value={houseLandmark}
                  onChange={(e) => {
                    const val = e.target.value;
                    setHouseLandmark(val);
                    scheduleGeocodeFromTypedInputs(val, streetAddress, locality);
                  }}
                  placeholder="e.g. House No. 114, Street 4, Near Park"
                  className="w-full min-h-[44px] rounded-xl border border-neutral-200 bg-[#F4F5F7]/60 px-3 text-sm font-medium text-[#1C1C1C] focus:border-[#E23744] focus:bg-white focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-neutral-500 mb-1.5">
                  Cooking &amp; Delivery Instructions
                </label>
                <div className="flex flex-wrap gap-1.5 mb-2">
                  {QUICK_INSTRUCTIONS.map((pill) => {
                    const active = selectedPills.includes(pill);
                    return (
                      <button
                        key={pill}
                        type="button"
                        onClick={() => toggleInstructionPill(pill)}
                        className={`min-h-[34px] px-2.5 py-1 rounded-xl text-xs font-semibold border transition-colors inline-flex items-center gap-1 ${
                          active
                            ? 'bg-[#1C1C1C] text-white border-[#1C1C1C]'
                            : 'bg-[#F4F5F7] text-neutral-700 border-neutral-200'
                        }`}
                      >
                        {active && <Check className="w-3 h-3" />}
                        {pill}
                      </button>
                    );
                  })}
                </div>
                <input
                  type="text"
                  value={customNote}
                  onChange={(e) => setCustomNote(e.target.value)}
                  placeholder="Any other note for kitchen or rider..."
                  className="w-full min-h-[42px] rounded-xl border border-neutral-200 bg-[#F4F5F7]/60 px-3 text-xs font-medium text-[#1C1C1C] focus:border-[#E23744] focus:bg-white focus:outline-none"
                />
              </div>
            </div>
          </div>

          {errorInfo && (
            <div
              ref={errorRef}
              role="alert"
              className="rounded-2xl bg-red-600 text-white p-4 shadow-lg border-2 border-red-700 space-y-1.5"
            >
              <div className="flex items-center gap-2 font-display text-sm font-extrabold">
                <AlertCircle className="w-5 h-5 shrink-0" />
                <span>Order Error</span>
              </div>
              <p className="text-xs font-bold break-words leading-relaxed">
                error.message: {errorInfo.message}
              </p>
              {errorInfo.details && (
                <p className="text-xs text-red-100 font-mono break-words bg-red-700/70 rounded-lg p-2">
                  error.details: {errorInfo.details}
                </p>
              )}
            </div>
          )}

        </div>

        {/* Sticky Solid White Bottom Checkout Bar with Doorstep Payment Trust Layout */}
        <div className="sticky bottom-0 z-10 bg-white border-t border-gray-200 shadow-[0_-4px_20px_rgba(0,0,0,0.06)] shrink-0">
          {/* Full-width Soft Mint-Green Trust Banner */}
          <div className="w-full bg-emerald-50 text-emerald-800 border-b border-emerald-100 px-3.5 py-2 flex items-center justify-center gap-1.5 text-center">
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
            <p className="text-[11px] font-semibold leading-tight">
              Pay After Delivery • Scan GPay / PhonePe / Paytm QR or Cash when rider arrives
            </p>
          </div>

          <div className="px-4 py-3 pb-[max(env(safe-area-inset-bottom,0px),12px)] flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-[11px] font-semibold text-neutral-500 leading-tight">
                Pay on Doorstep • UPI QR / Cash
              </p>
              {loadingSettings && !settings ? (
                <div className="h-6 w-20 rounded bg-neutral-200 animate-pulse mt-0.5" />
              ) : (
                <p className="font-display text-lg font-extrabold text-[#1C1C1C] tabular-nums leading-tight">
                  ₹{toPay.toFixed(2)}
                </p>
              )}
            </div>

            <button
              type="button"
              disabled={isPlacingOrder}
              onClick={() => void submitOrder()}
              className="min-h-[48px] px-5 rounded-2xl bg-[#E23744] hover:bg-[#d12d3a] text-white font-display text-sm font-extrabold shadow-md shadow-[#E23744]/25 flex items-center justify-center gap-1 active:scale-[0.98] transition-transform disabled:opacity-60 shrink-0 whitespace-nowrap"
            >
              <span>{isPlacingOrder ? 'Placing Order...' : 'Place Order'}</span>
              <ChevronRight className="w-4 h-4 stroke-[2.75]" />
            </button>
          </div>
        </div>
      </div>

      {/* Full-Screen Expand Map to Adjust Pin Modal */}
      {showExpandedMapModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Adjust Doorstep Pin"
          className="fixed inset-0 z-[80] bg-white flex flex-col"
        >
          <header className="bg-white border-b border-neutral-200 px-3 py-2.5 flex items-center justify-between gap-2 shrink-0">
            <div className="flex items-center gap-1.5 min-w-0">
              <button
                type="button"
                onClick={() => setShowExpandedMapModal(false)}
                aria-label="Close expanded map"
                className="min-h-[42px] min-w-[42px] rounded-full flex items-center justify-center text-[#1C1C1C] hover:bg-neutral-100 active:scale-95 shrink-0"
              >
                <ArrowLeft className="w-5 h-5" />
              </button>
              <div className="min-w-0">
                <h3 className="font-display text-sm font-extrabold text-[#1C1C1C] truncate">
                  Adjust Doorstep Pin
                </h3>
                <p className="text-[11px] text-neutral-500 truncate">
                  Drag map so the red pin points to your exact front gate
                </p>
              </div>
            </div>
          </header>

          <div className="flex-1 min-h-0 flex flex-col">
            <Suspense
              fallback={
                <div className="flex-1 bg-neutral-200 animate-pulse flex items-center justify-center text-xs font-semibold text-neutral-500">
                  Loading Full-Screen Satellite Map...
                </div>
              }
            >
              <LazyLeafletDoorstepPicker
                initialLat={expandedDraftPin?.lat ?? pinLat}
                initialLng={expandedDraftPin?.lng ?? pinLng}
                isOpen={showExpandedMapModal}
                autoDetectOnMount={false}
                fullHeight
                largePin
                onUserDragPin={(lat, lng) => {
                  setExpandedDraftPin((prev) => ({
                    lat,
                    lng,
                    label: prev?.label || `${locality}, Bathinda`,
                    streetAddress:
                      prev?.streetAddress ||
                      streetAddress ||
                      `${locality}, Bathinda, Punjab`,
                    locality: prev?.locality || locality,
                    mapsLink: `https://www.google.com/maps?q=${lat.toFixed(6)},${lng.toFixed(6)}`,
                    source: 'manual',
                  }));
                }}
                onCoordsChange={(lat, lng) => {
                  setExpandedDraftPin((prev) => ({
                    lat,
                    lng,
                    label: prev?.label || `${locality}, Bathinda`,
                    streetAddress:
                      prev?.streetAddress ||
                      streetAddress ||
                      `${locality}, Bathinda, Punjab`,
                    locality: prev?.locality || locality,
                    mapsLink: `https://www.google.com/maps?q=${lat.toFixed(6)},${lng.toFixed(6)}`,
                    source: prev?.source || 'manual',
                  }));
                }}
                onPinResolved={(res) => setExpandedDraftPin(res)}
              />
            </Suspense>
          </div>

          <div className="bg-white border-t border-neutral-200 px-4 py-3.5 pb-[max(env(safe-area-inset-bottom,0px),14px)] shadow-[0_-6px_24px_rgba(0,0,0,0.08)] space-y-3 shrink-0">
            <div className="flex items-start gap-2.5">
              <div className="w-8 h-8 rounded-xl bg-[#E23744]/10 text-[#E23744] flex items-center justify-center shrink-0 mt-0.5">
                <MapPin className="w-4 h-4" />
              </div>
              <div className="min-w-0 flex-1">
                <p className="font-display text-xs font-extrabold text-[#1C1C1C] truncate">
                  {expandedDraftPin?.locality || locality}, Bathinda
                </p>
                <p className="text-[11px] text-neutral-600 line-clamp-2 mt-0.5">
                  {expandedDraftPin?.streetAddress ||
                    streetAddress ||
                    `${locality}, Bathinda, Punjab`}
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => {
                triggerHaptic(18);
                const chosen = expandedDraftPin || {
                  lat: pinLat,
                  lng: pinLng,
                  label: `${locality}, Bathinda`,
                  streetAddress: streetAddress || `${locality}, Bathinda, Punjab`,
                  locality,
                  mapsLink: `https://www.google.com/maps?q=${pinLat.toFixed(6)},${pinLng.toFixed(6)}`,
                  source: pinSource,
                };
                if (typingGeocodeTimerRef.current) {
                  window.clearTimeout(typingGeocodeTimerRef.current);
                  typingGeocodeTimerRef.current = null;
                }
                activeGeocodeAbortRef.current?.abort();
                geocodeSeqRef.current += 1;
                userManuallyDraggedRef.current = true;
                needsGeocodeRef.current = false;
                setPinLat(chosen.lat);
                setPinLng(chosen.lng);
                setPinSource(chosen.source);
                setLocality(chosen.locality);
                const keepTyped =
                  !isLocalityPlaceholderAddress(streetAddress) &&
                  isLocalityPlaceholderAddress(chosen.streetAddress);
                const finalStreet = keepTyped ? streetAddress : chosen.streetAddress;
                if (!keepTyped) {
                  setStreetAddress(chosen.streetAddress);
                }
                setExternalCenter({
                  lat: chosen.lat,
                  lng: chosen.lng,
                  nonce: Date.now(),
                });
                setPinStatusNote(
                  `Doorstep pin confirmed (${chosen.lat.toFixed(4)}, ${chosen.lng.toFixed(4)})`
                );
                const updatedLoc: LocationData = {
                  label: `${chosen.locality}, Bathinda`,
                  full_address:
                    formatFullDeliveryAddress(
                      houseLandmark,
                      chosen.locality,
                      finalStreet
                    ) || finalStreet,
                  locality: chosen.locality,
                  latitude: chosen.lat,
                  longitude: chosen.lng,
                  maps_link: chosen.mapsLink,
                  source: chosen.source,
                  updated_at: new Date().toISOString(),
                };
                saveLocation(updatedLoc);
                onLocationUpdated(updatedLoc);
                setShowExpandedMapModal(false);
              }}
              className="w-full min-h-[50px] rounded-2xl bg-[#E23744] text-white font-display text-sm font-extrabold shadow-lg shadow-[#E23744]/25 active:scale-[0.98] transition-transform"
            >
              Confirm Doorstep Pin
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
