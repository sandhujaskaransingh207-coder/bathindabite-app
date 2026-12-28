import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Clock,
  LocateFixed,
  MapPin,
  Minus,
  Plus,
  ReceiptText,
  RotateCcw,
  Search,
  Sparkles,
  Star,
  Tag,
  Utensils,
  X,
} from 'lucide-react';
import { DEMO_REORDER_ITEMS, MIND_CATEGORIES } from '../data/bathindaData';
import {
  menuItemMatchesCategory,
  restaurantMatchesCategory,
} from '../lib/categoryMatch';
import { triggerHaptic } from '../lib/haptics';
import {
  getMsUntilNextBreakExpiry,
  getRestaurantAvailability,
  isRestaurantOpen,
} from '../lib/restaurantAvailability';
import {
  fetchMenuItemsByCategory,
  fetchMenuItemsByIds,
  fetchOrdersByPhone,
} from '../lib/supabase';
import { CartItem, LocationData, MenuItem, Order, Restaurant } from '../types';
import { LegalFooter } from './LegalFooter';
import {
  getCustomerAppPrice,
  getItemSellingPrice,
  getMenuItemPriceMetrics,
  isCustomisablePortionItem,
  PriceComparisonLine,
} from './PriceComparisonLine';
import { HomePWAInstallBanner, PWAInstallButton, VegBadge } from './VegBadge';

interface HomeFeedProps {
  restaurants: Restaurant[];
  customerPhone?: string;
  menuItems?: MenuItem[];
  cart?: CartItem[];
  loading?: boolean;
  location: LocationData | null;
  detectingLocation: boolean;
  activeOrderCount?: number;
  isCartBarVisible?: boolean;
  onOpenLocationSheet: () => void;
  onOpenSearch: () => void;
  onOpenOrders: () => void;
  onSelectRestaurant: (restaurant: Restaurant) => void;
  onAddItem?: (item: MenuItem) => void;
  onDecrementItem?: (itemId: string) => void;
}

type FilterKey = 'pure_veg' | 'open_now' | 'rating_4' | 'under_30';

export const HomeFeed: React.FC<HomeFeedProps> = ({
  restaurants,
  customerPhone = '',
  menuItems = [],
  cart = [],
  loading = false,
  location,
  detectingLocation,
  activeOrderCount = 0,
  isCartBarVisible = false,
  onOpenLocationSheet,
  onOpenSearch,
  onOpenOrders,
  onSelectRestaurant,
  onAddItem,
  onDecrementItem,
}) => {
  const [selectedCategory, setSelectedCategory] = useState<string | null>(null);
  const [categoryDishes, setCategoryDishes] = useState<MenuItem[]>([]);
  const [categoryRestIds, setCategoryRestIds] = useState<Set<string>>(new Set());
  const [loadingCategory, setLoadingCategory] = useState(false);
  const [pastOrders, setPastOrders] = useState<Order[]>([]);
  const [liveReorderItemsMap, setLiveReorderItemsMap] = useState<Record<string, MenuItem>>({});
  const [showDemoReorder, setShowDemoReorder] = useState(false);
  const [failedImageKeys, setFailedImageKeys] = useState<Record<string, boolean>>({});
  const [clockTick, setClockTick] = useState(() => Date.now());
  const [activeFilters, setActiveFilters] = useState<Record<FilterKey, boolean>>({
    pure_veg: false,
    open_now: false,
    rating_4: false,
    under_30: false,
  });

  useEffect(() => {
    const id = window.setInterval(() => setClockTick(Date.now()), 15_000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    const msUntilExpiry = getMsUntilNextBreakExpiry(restaurants, clockTick);
    if (msUntilExpiry === null) return;
    const delay = Math.min(msUntilExpiry + 250, 2_147_483_647);
    const timer = window.setTimeout(() => setClockTick(Date.now()), delay);
    return () => window.clearTimeout(timer);
  }, [restaurants, clockTick]);

  const restaurantsSectionRef = useRef<HTMLElement | null>(null);
  const categoryReqSeqRef = useRef(0);

  const toggleFilter = (key: FilterKey) => {
    setActiveFilters((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  useEffect(() => {
    let cancelled = false;

    const loadReorderHistory = async () => {
      if (!customerPhone) {
        if (!cancelled) {
          setPastOrders([]);
          setLiveReorderItemsMap({});
        }
        return;
      }

      const ordersList = await fetchOrdersByPhone(customerPhone);
      if (cancelled) return;

      const nonCancelled = ordersList.filter(
        (o) => String(o.status || '').trim().toLowerCase() !== 'cancelled'
      );
      setPastOrders(nonCancelled);

      const itemIds: string[] = [];
      for (const order of nonCancelled) {
        const snapshots = Array.isArray(order.items_json) ? order.items_json : [];
        for (const snap of snapshots) {
          if (snap?.id) itemIds.push(String(snap.id));
        }
      }

      if (itemIds.length > 0) {
        const liveMap = await fetchMenuItemsByIds(itemIds);
        if (!cancelled) {
          setLiveReorderItemsMap(liveMap);
        }
      } else {
        setLiveReorderItemsMap({});
      }
    };

    void loadReorderHistory();
    const handleOrdersUpdated = () => {
      void loadReorderHistory();
    };
    window.addEventListener('bathindabite-orders-updated', handleOrdersUpdated);
    return () => {
      cancelled = true;
      window.removeEventListener('bathindabite-orders-updated', handleOrdersUpdated);
    };
  }, [customerPhone]);

  useEffect(() => {
    if (!selectedCategory) {
      categoryReqSeqRef.current += 1;
      setCategoryDishes([]);
      setCategoryRestIds(new Set());
      setLoadingCategory(false);
      return;
    }

    const reqSeq = ++categoryReqSeqRef.current;
    setLoadingCategory(true);

    const cuisineMatchedRestIds = restaurants
      .filter((r) => restaurantMatchesCategory(r, selectedCategory))
      .map((r) => r.id);

    void fetchMenuItemsByCategory(selectedCategory, cuisineMatchedRestIds).then(
      ({ items, restaurantIds }) => {
        if (categoryReqSeqRef.current !== reqSeq) return;
        setCategoryDishes(items);
        setCategoryRestIds(new Set(restaurantIds));
        setLoadingCategory(false);
      }
    );
  }, [selectedCategory, restaurants]);

  const scrollToRestaurantsSection = () => {
    window.setTimeout(() => {
      const el = restaurantsSectionRef.current;
      if (!el) return;
      const topOffset = el.getBoundingClientRect().top + window.scrollY - 178;
      window.scrollTo({
        top: Math.max(0, topOffset),
        behavior: 'smooth',
      });
    }, 60);
  };

  const handleCategoryClick = (categoryId: string) => {
    triggerHaptic(15);
    setSelectedCategory((prev) => {
      const next = prev === categoryId ? null : categoryId;
      if (next) {
        scrollToRestaurantsSection();
      }
      return next;
    });
  };

  const getCartQty = (itemId: string) =>
    cart
      .filter((c) => (c.item.base_item_id || c.item.id) === itemId)
      .reduce((sum, c) => sum + c.quantity, 0);

  const restaurantLookup = useMemo(() => {
    const map = new Map<string, Restaurant>();
    restaurants.forEach((r) => {
      map.set(r.id, r);
      if (r.restaurant_id) map.set(r.restaurant_id, r);
    });
    return map;
  }, [restaurants]);

  const findLiveRestaurant = (restId?: string | null, restName?: string | null) => {
    if (restId) {
      const byId = restaurantLookup.get(restId);
      if (byId) return byId;
    }
    if (restName) {
      const normName = restName.trim().toLowerCase();
      const byName = restaurants.find((r) => r.name.trim().toLowerCase() === normName);
      if (byName) return byName;
    }
    return undefined;
  };

  const passesChipFilters = (rest: Restaurant) => {
    if (activeFilters.pure_veg && !rest.is_pure_veg) return false;
    if (activeFilters.open_now && !isRestaurantOpen(rest, new Date(clockTick))) return false;
    if (activeFilters.rating_4 && rest.rating < 4.0) return false;
    if (activeFilters.under_30 && rest.delivery_minutes_max > 30) return false;
    return true;
  };

  const visibleCategoryDishes = useMemo(() => {
    if (!selectedCategory) return [];
    const seen = new Set<string>();
    const combined: MenuItem[] = [];

    for (const item of categoryDishes) {
      if (!seen.has(item.id)) {
        seen.add(item.id);
        combined.push(item);
      }
    }

    for (const item of menuItems) {
      if (!seen.has(item.id) && menuItemMatchesCategory(item, selectedCategory)) {
        seen.add(item.id);
        combined.push(item);
      }
    }

    const now = new Date(clockTick);
    return combined.filter((dish) => {
      if (activeFilters.pure_veg && !dish.is_veg) return false;
      const rest = findLiveRestaurant(dish.restaurant_id, dish.restaurant_name);
      if (rest) {
        if (activeFilters.open_now && !isRestaurantOpen(rest, now)) return false;
        if (activeFilters.rating_4 && rest.rating < 4.0) return false;
        if (activeFilters.under_30 && rest.delivery_minutes_max > 30) return false;
      }
      return true;
    });
  }, [selectedCategory, categoryDishes, menuItems, activeFilters, restaurantLookup, restaurants, clockTick]);

  const filteredRestaurants = useMemo(() => {
    return restaurants.filter((rest) => {
      if (selectedCategory) {
        const matchesMetadata = restaurantMatchesCategory(rest, selectedCategory);
        const matchesLiveMenu =
          categoryRestIds.has(rest.id) ||
          Boolean(rest.restaurant_id && categoryRestIds.has(rest.restaurant_id));
        const matchesLoadedMenu = menuItems.some(
          (item) =>
            (item.restaurant_id === rest.id ||
              (rest.restaurant_id && item.restaurant_id === rest.restaurant_id)) &&
            menuItemMatchesCategory(item, selectedCategory)
        );
        if (!matchesMetadata && !matchesLiveMenu && !matchesLoadedMenu) {
          return false;
        }
      }
      return passesChipFilters(rest);
    });
  }, [restaurants, selectedCategory, categoryRestIds, menuItems, activeFilters, clockTick]);

  const fallbackAllRestaurants = useMemo(() => {
    const chipMatched = restaurants.filter(passesChipFilters);
    return chipMatched.length > 0 ? chipMatched : restaurants;
  }, [restaurants, activeFilters, clockTick]);

  const comparisonCards = useMemo(() => {
    const now = new Date(clockTick);
    const activeList = restaurants.filter((r) => isRestaurantOpen(r, now));
    const sourceList = activeList.length > 0 ? activeList : restaurants;

    return sourceList.map((rest) => {
      const restItems = menuItems.filter(
        (m) =>
          m.restaurant_id === rest.id ||
          Boolean(rest.restaurant_id && m.restaurant_id === rest.restaurant_id)
      );

      const availableItems = restItems.filter((m) => m.in_stock);
      const pool = availableItems.length > 0 ? availableItems : restItems;

      const lowestPrice =
        pool.length > 0
          ? Math.min(...pool.map((m) => getItemSellingPrice(m)))
          : rest.starting_price;

      const signatureDish =
        pool.find((m) => m.is_recommended) || pool[0] || null;

      const itemsWithOtherPrice = pool.filter(
        (m) => m.other_app_price && m.other_app_price > getCustomerAppPrice(m)
      );

      let percentLower = 35;
      if (itemsWithOtherPrice.length > 0) {
        const avgPct =
          itemsWithOtherPrice.reduce((sum, m) => {
            const other = m.other_app_price!;
            const appPrice = getCustomerAppPrice(m);
            return sum + ((other - appPrice) / other) * 100;
          }, 0) / itemsWithOtherPrice.length;
        percentLower = Math.max(10, Math.round(avgPct));
      }

      return {
        restaurant: rest,
        lowestPrice,
        signatureDish,
        percentLower,
      };
    });
  }, [restaurants, menuItems, clockTick]);

  const realReorderEntries = useMemo(() => {
    const seenIds = new Set<string>();
    const entries: { item: MenuItem; fallbackRestaurantName: string }[] = [];

    for (const order of pastOrders) {
      const snapshots = Array.isArray(order.items_json) ? order.items_json : [];
      for (const snap of snapshots) {
        const snapId = String(snap?.id || '').trim();
        if (!snapId || seenIds.has(snapId)) continue;
        seenIds.add(snapId);

        const liveItem = liveReorderItemsMap[snapId];
        const fallbackRest = restaurantLookup.get(order.restaurant_id);
        const itemObj: MenuItem = liveItem
          ? {
              ...liveItem,
              restaurant_name:
                liveItem.restaurant_name ||
                fallbackRest?.name ||
                order.restaurant_name,
            }
          : {
              id: snapId,
              restaurant_id: order.restaurant_id,
              restaurant_name: fallbackRest?.name || order.restaurant_name,
              name: snap.name || 'Ordered Dish',
              category: 'Recommended',
              price: Number(snap.price) || 0,
              app_price: Number(snap.app_price ?? snap.price) || 0,
              is_veg: Boolean(snap.is_veg),
              description: '',
              image_url: fallbackRest?.image_url || '',
              in_stock: true,
              is_available: true,
            };

        entries.push({
          item: itemObj,
          fallbackRestaurantName:
            itemObj.restaurant_name || fallbackRest?.name || order.restaurant_name,
        });

        if (entries.length >= 12) return entries;
      }
    }

    return entries;
  }, [pastOrders, liveReorderItemsMap, restaurantLookup]);

  const reorderCards = useMemo(() => {
    const source =
      realReorderEntries.length > 0
        ? realReorderEntries
        : showDemoReorder
          ? DEMO_REORDER_ITEMS.map((item) => ({
              item,
              fallbackRestaurantName: item.restaurant_name || 'Bathinda Kitchen',
            }))
          : [];

    return source.map(({ item, fallbackRestaurantName }) => {
      const rest = findLiveRestaurant(item.restaurant_id, fallbackRestaurantName);
      const restaurantName = rest?.name || item.restaurant_name || fallbackRestaurantName;
      const isOutOfStock = item.is_available === false || item.in_stock === false;
      const restAvailability = rest
        ? getRestaurantAvailability(rest, new Date(clockTick))
        : null;
      const isRestaurantUnavailable = !restAvailability || !restAvailability.isOpen;
      const isRestaurantOnBreak = Boolean(restAvailability?.isOnBreak);
      const appPrice = getCustomerAppPrice(item);
      const sellingPrice = getItemSellingPrice(item);

      const comparePrice =
        item.discount_price != null &&
        Number(item.discount_price) > 0 &&
        Number(item.discount_price) < appPrice
          ? Math.round(appPrice)
          : typeof item.other_app_price === 'number' && item.other_app_price > sellingPrice
            ? Math.round(item.other_app_price)
            : null;

      return {
        item: {
          ...item,
          restaurant_name: restaurantName,
        },
        restaurant: rest,
        restaurantName,
        isOutOfStock,
        isRestaurantClosed: isRestaurantUnavailable,
        isRestaurantOnBreak,
        restaurantStatusLabel: isRestaurantOnBreak ? 'On break' : 'Closed',
        sellingPrice,
        comparePrice,
      };
    });
  }, [realReorderEntries, showDemoReorder, restaurantLookup, restaurants, clockTick]);

  return (
    <div className="pb-32 max-w-md mx-auto w-full">
      {/* Compact Sticky App Header + Search Trigger */}
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-md border-b border-neutral-200/70 px-4 pt-3 pb-3 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={onOpenLocationSheet}
            className="min-h-[44px] flex items-center gap-2 text-left min-w-0 flex-1"
          >
            <div className="w-9 h-9 rounded-xl bg-[#E23744]/10 text-[#E23744] flex items-center justify-center shrink-0">
              {detectingLocation ? (
                <LocateFixed className="w-4 h-4 animate-spin" />
              ) : (
                <MapPin className="w-4 h-4 fill-[#E23744]/20" />
              )}
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1">
                <span className="font-display text-sm font-extrabold text-[#1C1C1C] truncate">
                  {detectingLocation
                    ? 'Detecting location...'
                    : location?.label || 'Model Town Phase 1, Bathinda'}
                </span>
                <ChevronDown className="w-4 h-4 text-[#E23744] shrink-0" />
              </div>
              <p className="text-[11px] text-neutral-500 truncate">
                {location?.source === 'gps'
                  ? 'GPS Pin Active · Bathinda, Punjab'
                  : 'Tap to detect GPS or change Bathinda area'}
              </p>
            </div>
          </button>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => {
                triggerHaptic(15);
                onOpenOrders();
              }}
              aria-label="My Orders"
              className="min-h-[38px] px-2.5 py-1.5 rounded-xl bg-[#F4F5F7] hover:bg-neutral-200/70 border border-neutral-200/80 text-[#1C1C1C] flex items-center gap-1.5 shrink-0 active:scale-95 transition-transform"
            >
              <ReceiptText className="w-3.5 h-3.5 text-[#E23744] shrink-0" />
              <span className="text-xs font-extrabold whitespace-nowrap">My Orders</span>
              {activeOrderCount > 0 && (
                <span className="min-w-[17px] h-[17px] px-1 rounded-full bg-[#E23744] text-white text-[10px] font-extrabold flex items-center justify-center tabular-nums">
                  {activeOrderCount}
                </span>
              )}
            </button>
            <PWAInstallButton variant="compact" />
          </div>
        </div>

        <button
          type="button"
          onClick={onOpenSearch}
          className="w-full min-h-[44px] rounded-2xl bg-[#F4F5F7] border border-neutral-200/80 px-3.5 flex items-center gap-2.5 text-left active:bg-neutral-200/60 active:scale-95 transition-transform"
        >
          <Search className="w-4 h-4 text-[#E23744] shrink-0" />
          <span className="text-sm text-neutral-500 truncate">
            Search &apos;Paneer Tikka&apos;, &apos;Momos&apos;, &apos;Burger&apos;...
          </span>
        </button>
      </header>

      {/* Single Full-Width BathindaBite Promise Banner */}
      <section className="px-4 pt-4">
        <div className="w-full rounded-2xl bg-gradient-to-br from-[#E23744] to-[#B91C2A] p-4 text-white shadow-md">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-white/90">
            <Tag className="w-3.5 h-3.5" />
            <span>BathindaBite Promise</span>
          </div>
          <h2 className="font-display text-lg font-extrabold leading-snug mt-1.5">
            Zero Extra Markup — Same Restaurant Menu Prices
          </h2>
          <p className="text-xs text-white/85 mt-1">
            No inflated 30% menu rates. Pay exact dine-in prices across Bathinda.
          </p>
        </div>
      </section>

      {/* "What's on your mind?" Balanced 4-Column Category Grid */}
      <section className="px-4 pt-5">
        <div className="flex items-center justify-between gap-2 mb-3">
          <h2 className="font-display text-base font-extrabold text-[#1C1C1C]">
            What&apos;s on your mind?
          </h2>
          {selectedCategory && (
            <button
              type="button"
              onClick={() => {
                triggerHaptic(15);
                setSelectedCategory(null);
              }}
              className="inline-flex items-center gap-1 rounded-xl bg-[#E23744]/10 border border-[#E23744]/25 px-2.5 py-1 text-xs font-extrabold text-[#E23744] min-h-[32px] active:scale-95 transition-transform shrink-0"
            >
              <X className="w-3.5 h-3.5" />
              <span>Clear Filter / Show All</span>
            </button>
          )}
        </div>

        <div className="grid grid-cols-4 gap-x-2 gap-y-3.5 w-full">
          {MIND_CATEGORIES.map((cat) => {
            const isActive = selectedCategory === cat.id;
            return (
              <button
                key={cat.id}
                type="button"
                aria-pressed={isActive}
                onClick={() => handleCategoryClick(cat.id)}
                className="flex flex-col items-center gap-1.5 group w-full min-w-0 active:scale-95 transition-transform"
              >
                <div
                  className={`w-16 h-16 sm:w-[68px] sm:h-[68px] rounded-full overflow-hidden p-0.5 transition-all ${
                    isActive
                      ? 'ring-2 ring-[#E23744] ring-offset-2 border-2 border-[#E23744] bg-[#E23744]/10 scale-105 shadow-md shadow-[#E23744]/20'
                      : 'ring-1 ring-neutral-200 hover:ring-[#E23744]/40'
                  }`}
                >
                  <img
                    src={cat.image}
                    alt={cat.label}
                    loading="lazy"
                    decoding="async"
                    referrerPolicy="no-referrer"
                    className="w-full h-full rounded-full object-cover"
                  />
                </div>
                <span
                  className={`text-xs text-center truncate w-full ${
                    isActive
                      ? 'font-extrabold text-[#E23744]'
                      : 'font-medium text-neutral-700'
                  }`}
                >
                  {cat.label}
                </span>
              </button>
            );
          })}
        </div>
      </section>

      {/* Order Again Horizontal Strip (shown when customer has past orders, or demo preview toggled) */}
      {reorderCards.length > 0 ? (
        <section className="pt-5 pb-1" aria-label="Order Again">
          <div className="px-4 mb-2.5 flex items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-base font-extrabold text-[#1C1C1C] flex items-center gap-1.5">
                <RotateCcw className="w-4 h-4 text-[#E23744]" />
                <span>Order Again</span>
              </h2>
              <p className="text-[11px] text-neutral-500">
                1-tap reorder at live Bathinda menu prices
              </p>
            </div>
            {realReorderEntries.length === 0 && showDemoReorder && (
              <button
                type="button"
                onClick={() => setShowDemoReorder(false)}
                className="text-[11px] font-bold text-neutral-500 hover:text-[#1C1C1C] px-2.5 py-1 rounded-lg bg-white border border-neutral-200 shrink-0"
              >
                Hide preview
              </button>
            )}
          </div>

          <div className="flex gap-3 overflow-x-auto no-scrollbar px-4 snap-x snap-mandatory">
            {reorderCards.map((card) => {
              const qty = getCartQty(card.item.id);
              const disabled = card.isOutOfStock || card.isRestaurantClosed;
              const dishImg = (card.item.image_url || card.item.image || '').trim();
              const dishImgFailKey = `reorder::${card.item.id}::${dishImg}`;
              const showDishImg = Boolean(dishImg) && !failedImageKeys[dishImgFailKey];

              return (
                <div
                  key={`reorder-${card.item.id}`}
                  className="snap-start shrink-0 w-[232px] rounded-2xl bg-white border border-neutral-200/80 shadow-xs p-3 flex flex-col justify-between gap-2.5"
                >
                  <button
                    type="button"
                    onClick={() => {
                      if (card.restaurant) {
                        onSelectRestaurant(card.restaurant);
                      }
                    }}
                    className="flex items-start justify-between gap-2.5 text-left w-full group"
                  >
                    <div className="min-w-0 flex-1 space-y-1">
                      <p className="text-[11px] font-bold text-neutral-500 truncate">
                        {card.restaurantName}
                      </p>
                      <div className="flex items-start gap-1.5">
                        <div className="pt-0.5 shrink-0">
                          <VegBadge isVeg={card.item.is_veg} size="sm" />
                        </div>
                        <h3 className="text-[13px] font-extrabold text-[#1C1C1C] line-clamp-2 leading-snug group-hover:text-[#E23744] transition-colors">
                          {card.item.name}
                        </h3>
                      </div>
                    </div>

                    <div className="w-14 h-14 rounded-xl bg-neutral-100 overflow-hidden shrink-0 border border-neutral-200/60">
                      {showDishImg ? (
                        <img
                          src={dishImg}
                          alt={card.item.name}
                          loading="lazy"
                          decoding="async"
                          referrerPolicy="no-referrer"
                          onError={() =>
                            setFailedImageKeys((prev) => ({
                              ...prev,
                              [dishImgFailKey]: true,
                            }))
                          }
                          className={`w-full h-full object-cover ${
                            card.isOutOfStock ? 'grayscale opacity-60' : ''
                          }`}
                        />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center text-neutral-400">
                          <Utensils className="w-5 h-5" />
                        </div>
                      )}
                    </div>
                  </button>

                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-neutral-100">
                    <div className="flex items-baseline gap-1.5 min-w-0">
                      <span className="text-sm font-extrabold text-[#1C1C1C] tabular-nums">
                        ₹{card.sellingPrice}
                      </span>
                      {card.comparePrice !== null && (
                        <span className="text-[11px] font-medium text-neutral-400 line-through tabular-nums">
                          ₹{card.comparePrice}
                        </span>
                      )}
                    </div>

                    {disabled ? (
                      <button
                        type="button"
                        disabled
                        className="px-2.5 py-1.5 rounded-xl bg-neutral-100 border border-neutral-200 text-neutral-400 text-[11px] font-bold cursor-not-allowed shrink-0"
                      >
                        {card.isOutOfStock ? 'Out of stock' : card.restaurantStatusLabel}
                      </button>
                    ) : qty > 0 ? (
                      <div className="inline-flex items-center rounded-xl border border-[#1BA672]/40 bg-[#1BA672]/5 overflow-hidden shrink-0">
                        <button
                          type="button"
                          onClick={() => onDecrementItem?.(card.item.id)}
                          aria-label={`Decrease quantity of ${card.item.name}`}
                          className="w-7 h-7 flex items-center justify-center text-[#1BA672] active:bg-[#1BA672]/15"
                        >
                          <Minus className="w-3.5 h-3.5 stroke-[2.5]" />
                        </button>
                        <span className="px-1.5 text-xs font-extrabold text-[#1BA672] tabular-nums">
                          {qty}
                        </span>
                        <button
                          type="button"
                          onClick={() => onAddItem?.(card.item)}
                          aria-label={`Increase quantity of ${card.item.name}`}
                          className="w-7 h-7 flex items-center justify-center text-[#1BA672] active:bg-[#1BA672]/15"
                        >
                          <Plus className="w-3.5 h-3.5 stroke-[2.5]" />
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => onAddItem?.(card.item)}
                        aria-label={`Reorder ${card.item.name}`}
                        className="px-3 py-1.5 rounded-xl bg-white border border-[#1BA672]/40 text-[#1BA672] hover:bg-[#1BA672]/5 font-display text-xs font-extrabold shadow-xs inline-flex items-center gap-1 active:scale-95 transition-transform shrink-0"
                      >
                        <span>Reorder</span>
                        <Plus className="w-3.5 h-3.5 stroke-[2.75]" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      ) : (
        DEMO_REORDER_ITEMS.length > 0 &&
        !loading && (
          <div className="px-4 pt-3 flex justify-end">
            <button
              type="button"
              onClick={() => setShowDemoReorder(true)}
              className="inline-flex items-center gap-1 text-[11px] font-semibold text-neutral-500 hover:text-[#1C1C1C] px-2.5 py-1 rounded-lg bg-white/80 border border-neutral-200/80"
            >
              <RotateCcw className="w-3 h-3 text-[#E23744]" />
              <span>Preview Order Again</span>
            </button>
          </div>
        )
      )}

      {/* BathindaBite vs Other Apps: 30-40% Lower Prices Carousel */}
      {loading && restaurants.length === 0 ? (
        <section className="pt-6 pb-2" aria-label="Loading featured deals">
          <div className="px-4 mb-3 space-y-1.5 animate-pulse">
            <div className="h-3 w-40 rounded bg-neutral-200" />
            <div className="h-5 w-48 rounded bg-neutral-200" />
          </div>
          <div className="flex gap-3.5 overflow-hidden px-4">
            {[0, 1].map((idx) => (
              <div
                key={idx}
                className="shrink-0 w-[252px] rounded-2xl bg-white shadow-sm border border-neutral-200/70 overflow-hidden animate-pulse"
              >
                <div className="h-32 w-full bg-neutral-200" />
                <div className="p-3 space-y-2">
                  <div className="h-4 w-3/4 rounded bg-neutral-200" />
                  <div className="h-3 w-1/2 rounded bg-neutral-200" />
                  <div className="h-7 w-full rounded-xl bg-neutral-100 mt-2" />
                </div>
              </div>
            ))}
          </div>
        </section>
      ) : (
        comparisonCards.length > 0 && (
        <section className="pt-6 pb-2">
          <div className="px-4 mb-3">
            <p className="text-[11px] font-extrabold tracking-wider text-[#1C1C1C] uppercase flex items-center gap-1">
              <span aria-hidden="true">👀</span>
              <span>BATHINDABITE vs OTHER APPS</span>
            </p>
            <h2 className="font-display text-xl font-black tracking-tight text-[#E6007A] leading-tight mt-0.5">
              30-40% LOWER PRICES
            </h2>
          </div>

          <div className="flex gap-3.5 overflow-x-auto no-scrollbar px-4 snap-x snap-mandatory">
            {comparisonCards.map(({ restaurant, lowestPrice, signatureDish, percentLower }) => {
              const nowDate = new Date(clockTick);
              const availability = getRestaurantAvailability(restaurant, nowDate);
              const { isClosed, isOnBreak } = availability;
              const imgStateClass = isClosed
                ? 'grayscale'
                : isOnBreak
                  ? 'opacity-80 brightness-[0.9]'
                  : '';
              return (
                <button
                  key={`cmp-${restaurant.id}`}
                  type="button"
                  onClick={() => onSelectRestaurant(restaurant)}
                  className="snap-start shrink-0 w-[252px] rounded-2xl bg-white shadow-sm border border-neutral-200/70 overflow-hidden text-left flex flex-col justify-between active:scale-95 transition-transform"
                >
                  <div>
                    <div className="relative h-32 w-full bg-neutral-200 overflow-hidden">
                      {signatureDish?.image_url || restaurant.image_url ? (
                        <img
                          src={signatureDish?.image_url || restaurant.image_url}
                          alt={signatureDish?.name || restaurant.name}
                          loading="lazy"
                          decoding="async"
                          referrerPolicy="no-referrer"
                          className={`w-full h-full object-cover transition-all ${imgStateClass}`}
                        />
                      ) : (
                        <div
                          className={`w-full h-full bg-gradient-to-br from-neutral-200 to-neutral-300 flex items-center justify-center text-neutral-400 transition-all ${imgStateClass}`}
                        >
                          <Utensils className="w-8 h-8" />
                        </div>
                      )}
                      <div
                        className={`absolute inset-0 ${
                          isClosed
                            ? 'bg-gradient-to-t from-black/90 via-black/40 to-transparent'
                            : isOnBreak
                              ? 'bg-gradient-to-t from-black/80 via-black/30 to-transparent'
                              : 'bg-gradient-to-t from-black/85 via-black/25 to-transparent'
                        }`}
                      />
                      <div className="absolute bottom-2.5 left-3 right-3 flex items-center justify-between gap-2">
                        {isClosed ? (
                          <span className="text-xs font-black tracking-wider text-white uppercase drop-shadow-sm">
                            CURRENTLY CLOSED
                          </span>
                        ) : isOnBreak ? (
                          <span className="inline-flex items-center gap-1 rounded-lg bg-amber-50/95 border border-amber-300/90 px-2 py-1 text-[11px] font-extrabold text-amber-900 shadow-sm tabular-nums">
                            <Clock className="w-3 h-3 text-amber-600 shrink-0" />
                            <span>{availability.badgeLabel}</span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center rounded-lg bg-white/15 backdrop-blur-md border border-white/25 px-2.5 py-1 text-xs font-black tracking-tight text-white tabular-nums">
                            ITEMS at ₹{lowestPrice}
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="p-3 space-y-1.5">
                      <div className="flex items-start justify-between gap-2">
                        <h3 className="font-display text-sm font-extrabold text-[#1C1C1C] truncate">
                          {restaurant.name}
                        </h3>
                        <span className="inline-flex items-center gap-0.5 rounded-md bg-[#24963F] text-white px-1.5 py-0.5 text-[11px] font-bold tabular-nums shrink-0">
                          {restaurant.rating.toFixed(1)}
                          <Star className="w-2.5 h-2.5 fill-white" />
                        </span>
                      </div>

                      <div className="flex items-center gap-1.5 text-[11px] text-neutral-500">
                        {isClosed ? (
                          <span className="font-semibold text-neutral-500 truncate">
                            Closed
                          </span>
                        ) : isOnBreak ? (
                          <span className="font-semibold text-amber-700 truncate tabular-nums">
                            {availability.badgeLabel}
                          </span>
                        ) : (
                          <>
                            <span className="inline-flex items-center gap-1 font-semibold text-neutral-700 shrink-0 tabular-nums">
                              <Clock className="w-3 h-3 text-[#24963F]" />
                              {restaurant.delivery_time}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span className="truncate">
                              {signatureDish ? signatureDish.name : restaurant.cuisines[0] || 'Bathinda Special'}
                            </span>
                          </>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="px-3 pb-3">
                    <div className="rounded-xl bg-[#FDF2F8] border border-[#E6007A]/20 px-3 py-1.5 flex items-center justify-center gap-1.5 text-xs font-extrabold text-[#E6007A] tabular-nums">
                      <span aria-hidden="true">👀</span>
                      <span>Our app: {percentLower}% lower</span>
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </section>
        )
      )}

      {/* Sticky Filter Chips */}
      <div className="sticky top-[118px] z-20 bg-[#F4F5F7]/95 backdrop-blur-sm py-3 mt-3 border-b border-neutral-200/50">
        <div className="flex items-center gap-2 overflow-x-auto no-scrollbar px-4">
          {(
            [
              { key: 'pure_veg', label: 'Pure Veg' },
              { key: 'open_now', label: 'Open Now' },
              { key: 'rating_4', label: '4.0★+' },
              { key: 'under_30', label: 'Under 30 Mins' },
            ] as const
          ).map((chip) => {
            const active = activeFilters[chip.key];
            return (
              <button
                key={chip.key}
                type="button"
                onClick={() => toggleFilter(chip.key)}
                className={`min-h-[38px] px-3.5 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 border transition-[transform,colors] active:scale-95 ${
                  active
                    ? 'bg-[#E23744] text-white border-[#E23744] shadow-sm'
                    : 'bg-white text-[#1C1C1C] border-neutral-200 hover:bg-neutral-50'
                }`}
              >
                {chip.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Filtered Dishes + Restaurants Feed */}
      <section ref={restaurantsSectionRef} className="px-4 pt-4 space-y-4">
        {selectedCategory ? (
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="min-w-0">
                <h2 className="font-display text-base font-extrabold text-[#1C1C1C]">
                  Matching {selectedCategory} Dishes
                </h2>
                <p className="text-[11px] text-neutral-500">
                  {loadingCategory
                    ? `Finding ${selectedCategory} dishes across Bathinda...`
                    : `${visibleCategoryDishes.length} ${
                        visibleCategoryDishes.length === 1 ? 'dish' : 'dishes'
                      } across ${filteredRestaurants.length} ${
                        filteredRestaurants.length === 1 ? 'restaurant' : 'restaurants'
                      }`}
                </p>
              </div>

              <button
                type="button"
                onClick={() => {
                  triggerHaptic(15);
                  setSelectedCategory(null);
                }}
                className="inline-flex items-center gap-1.5 rounded-xl bg-white border border-[#E23744]/30 px-3 py-1.5 text-xs font-extrabold text-[#E23744] shadow-xs active:scale-95 transition-transform shrink-0"
              >
                <X className="w-3.5 h-3.5" />
                <span>Show All Restaurants ({restaurants.length})</span>
              </button>
            </div>

            {loadingCategory && visibleCategoryDishes.length === 0 ? (
              <div className="space-y-2.5" aria-label="Loading matching dishes">
                {[0, 1, 2].map((idx) => (
                  <div
                    key={idx}
                    className="rounded-2xl bg-white p-3.5 shadow-sm flex items-center justify-between gap-3 animate-pulse"
                  >
                    <div className="flex-1 space-y-2">
                      <div className="h-3 w-28 rounded bg-neutral-200" />
                      <div className="h-4 w-44 rounded bg-neutral-200" />
                      <div className="h-3 w-16 rounded bg-neutral-100" />
                    </div>
                    <div className="w-20 h-20 rounded-xl bg-neutral-200 shrink-0" />
                  </div>
                ))}
              </div>
            ) : visibleCategoryDishes.length > 0 ? (
              <div className="space-y-2.5">
                {visibleCategoryDishes.map((dish) => {
                  const dishRestaurant = findLiveRestaurant(dish.restaurant_id, dish.restaurant_name);
                  const restaurantLabel =
                    dishRestaurant?.name || dish.restaurant_name || 'Bathinda Kitchen';
                  const sellingPrice = getItemSellingPrice(dish);
                  const { otherMin } = getMenuItemPriceMetrics(dish);
                  const dishImage = (dish.image_url || dish.image || '').trim();
                  const catDishFailKey = `cat::${dish.id}::${dishImage}`;
                  const showCatDishImg = Boolean(dishImage) && !failedImageKeys[catDishFailKey];
                  const qty = getCartQty(dish.id);
                  const dishRestAvailability = dishRestaurant
                    ? getRestaurantAvailability(dishRestaurant, new Date(clockTick))
                    : null;
                  const isRestUnavailable =
                    !dishRestAvailability || !dishRestAvailability.isOpen;
                  const isRestOnBreak = Boolean(dishRestAvailability?.isOnBreak);
                  const isUnavailable = dish.is_available === false || !dish.in_stock;

                  const targetRestaurant: Restaurant = dishRestaurant || {
                    id: dish.restaurant_id,
                    name: restaurantLabel,
                    locality: 'Bathinda',
                    cuisines: [],
                    image_url: dishImage || '',
                    is_open: false,
                    is_online: false,
                    rating: 4.3,
                    delivery_time: '25-30 mins',
                    min_order: 99,
                    is_pure_veg: dish.is_veg,
                    starting_price: sellingPrice || 99,
                    delivery_minutes_max: 30,
                  };

                  const enrichedDish: MenuItem = {
                    ...dish,
                    restaurant_name: restaurantLabel,
                  };

                  return (
                    <div
                      key={`cat-dish-${dish.id}`}
                      className="rounded-2xl bg-white p-3.5 shadow-sm border border-neutral-100 flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex items-center gap-1.5">
                          <VegBadge isVeg={dish.is_veg} size="sm" />
                          <button
                            type="button"
                            onClick={() => onSelectRestaurant(targetRestaurant)}
                            className="inline-flex items-center gap-0.5 text-[11px] font-bold text-[#E23744] hover:underline truncate max-w-full text-left"
                          >
                            <span className="truncate">{restaurantLabel}</span>
                            <ChevronRight className="w-3 h-3 shrink-0" />
                          </button>
                        </div>

                        <h3
                          onClick={() => onSelectRestaurant(targetRestaurant)}
                          className="font-display text-sm font-extrabold text-[#1C1C1C] leading-snug cursor-pointer"
                        >
                          {dish.name}
                        </h3>

                        <div className="flex items-baseline gap-1.5">
                          <span className="text-sm font-extrabold text-[#1C1C1C] tabular-nums">
                            ₹{sellingPrice}
                          </span>
                          {otherMin > sellingPrice && (
                            <span className="text-xs font-medium text-neutral-400 line-through tabular-nums">
                              ₹{otherMin}
                            </span>
                          )}
                        </div>
                        <PriceComparisonLine item={dish} />
                      </div>

                      <div className="shrink-0 flex flex-col items-center gap-1.5">
                        <div
                          onClick={() => onSelectRestaurant(targetRestaurant)}
                          className="w-20 h-20 rounded-xl overflow-hidden bg-neutral-100 border border-neutral-200/70 cursor-pointer"
                        >
                          {showCatDishImg ? (
                            <img
                              src={dishImage}
                              alt={dish.name}
                              loading="lazy"
                              decoding="async"
                              referrerPolicy="no-referrer"
                              onError={() =>
                                setFailedImageKeys((prev) => ({
                                  ...prev,
                                  [catDishFailKey]: true,
                                }))
                              }
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <div className="w-full h-full flex items-center justify-center text-neutral-400">
                              <Utensils className="w-6 h-6" />
                            </div>
                          )}
                        </div>

                        {isUnavailable || isRestUnavailable ? (
                          <span className="text-[11px] font-semibold text-neutral-400">
                            {isRestUnavailable
                              ? isRestOnBreak
                                ? 'On break'
                                : 'Closed'
                              : 'Sold Out'}
                          </span>
                        ) : (
                          <div className="flex flex-col items-center">
                            {qty === 0 ? (
                              <button
                                type="button"
                                onClick={() => onAddItem?.(enrichedDish)}
                                className="min-h-[34px] px-4 rounded-xl border border-[#1BA672] bg-white text-[#1BA672] text-xs font-extrabold uppercase active:scale-95 transition-transform shadow-xs"
                              >
                                ADD
                              </button>
                            ) : (
                              <div className="min-h-[34px] rounded-xl bg-[#1BA672] text-white flex items-center gap-2 px-2 shadow-xs">
                                <button
                                  type="button"
                                  onClick={() => onDecrementItem?.(dish.id)}
                                  className="w-6 h-7 flex items-center justify-center"
                                  aria-label="Decrease quantity"
                                >
                                  <Minus className="w-3.5 h-3.5" />
                                </button>
                                <span className="text-xs font-bold tabular-nums">{qty}</span>
                                <button
                                  type="button"
                                  onClick={() => onAddItem?.(enrichedDish)}
                                  className="w-6 h-7 flex items-center justify-center"
                                  aria-label="Increase quantity"
                                >
                                  <Plus className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            )}
                            {isCustomisablePortionItem(dish) && (
                              <span className="mt-1 text-[10px] font-medium text-neutral-500 leading-none tracking-tight">
                                Customisable
                              </span>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="rounded-2xl bg-amber-50 border border-amber-200 p-4 flex items-center justify-between gap-3">
                <p className="text-xs font-extrabold text-amber-950 leading-snug">
                  No {selectedCategory} items added yet — explore all Bathinda restaurants below
                </p>
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic(15);
                    setSelectedCategory(null);
                  }}
                  className="min-h-[34px] px-3 py-1 rounded-xl bg-white border border-amber-300 text-xs font-extrabold text-[#E23744] shrink-0 active:scale-95 transition-transform"
                >
                  Clear Filter
                </button>
              </div>
            )}
          </div>
        ) : (
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-display text-base font-extrabold text-[#1C1C1C] truncate">
              Explore all restaurants
            </h2>
            <span className="text-xs font-medium text-neutral-500 tabular-nums shrink-0">
              {filteredRestaurants.length} places
            </span>
          </div>
        )}

        {selectedCategory && visibleCategoryDishes.length > 0 && filteredRestaurants.length > 0 && (
          <div className="flex items-center justify-between pt-2">
            <h3 className="font-display text-sm font-extrabold text-[#1C1C1C]">
              Restaurants serving {selectedCategory} ({filteredRestaurants.length})
            </h3>
          </div>
        )}

        {loading && restaurants.length === 0 ? (
          <div className="space-y-4" aria-label="Loading restaurants">
            {[0, 1, 2].map((idx) => (
              <div
                key={idx}
                className="w-full rounded-2xl bg-white shadow-sm overflow-hidden animate-pulse"
              >
                <div className="aspect-video w-full bg-neutral-200" />
                <div className="p-3.5 space-y-2">
                  <div className="flex items-center justify-between gap-3">
                    <div className="h-4 w-44 rounded bg-neutral-200" />
                    <div className="h-5 w-11 rounded-lg bg-neutral-200" />
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <div className="h-3 w-48 rounded bg-neutral-100" />
                    <div className="h-3 w-20 rounded bg-neutral-100" />
                  </div>
                </div>
              </div>
            ))}
          </div>
        ) : selectedCategory && visibleCategoryDishes.length === 0 && !loadingCategory ? (
          <div className="space-y-4">
            <div className="space-y-4">
              {fallbackAllRestaurants.map((rest) => {
                const nowDate = new Date(clockTick);
                const availability = getRestaurantAvailability(rest, nowDate);
                const { isClosed, isOnBreak } = availability;
                const imgStateClass = isClosed
                  ? 'grayscale'
                  : isOnBreak
                    ? 'opacity-80 brightness-[0.9]'
                    : '';
                return (
                  <button
                    key={`fallback-${rest.id}`}
                    type="button"
                    onClick={() => onSelectRestaurant(rest)}
                    className="w-full text-left rounded-2xl bg-white shadow-sm overflow-hidden active:scale-95 transition-transform block"
                  >
                    <div className="relative aspect-video w-full bg-neutral-200 overflow-hidden">
                      {rest.image_url ? (
                        <img
                          src={rest.image_url}
                          alt={rest.name}
                          loading="lazy"
                          decoding="async"
                          referrerPolicy="no-referrer"
                          className={`w-full h-full object-cover transition-all ${imgStateClass}`}
                        />
                      ) : (
                        <div
                          className={`w-full h-full bg-gradient-to-br from-neutral-200 to-neutral-300 flex items-center justify-center text-neutral-400 transition-all ${imgStateClass}`}
                        >
                          <Utensils className="w-10 h-10" />
                        </div>
                      )}
                      <div
                        className={`absolute inset-0 ${
                          isClosed
                            ? 'bg-gradient-to-t from-black/90 via-black/40 to-transparent'
                            : isOnBreak
                              ? 'bg-gradient-to-t from-black/80 via-black/30 to-transparent'
                              : 'bg-gradient-to-t from-black/80 via-black/20 to-transparent'
                        }`}
                      />

                      <div className="absolute bottom-3 left-3.5 right-3.5 flex items-end justify-between gap-2 text-white">
                        {isClosed ? (
                          <span className="text-xs sm:text-sm font-black tracking-wider text-white uppercase drop-shadow-sm">
                            CURRENTLY CLOSED
                          </span>
                        ) : (
                          <span className="text-sm font-extrabold tracking-tight tabular-nums">
                            Items at ₹{rest.starting_price}
                          </span>
                        )}
                        {isClosed ? (
                          <span className="inline-flex items-center gap-1 rounded-lg bg-white/95 text-neutral-600 px-2.5 py-1 text-[11px] font-bold shadow-sm shrink-0">
                            <span>Closed</span>
                          </span>
                        ) : isOnBreak ? (
                          <span className="inline-flex items-center gap-1 rounded-lg bg-amber-50/95 border border-amber-300/90 text-amber-900 px-2.5 py-1 text-[11px] font-extrabold tabular-nums shadow-sm shrink-0">
                            <Clock className="w-3 h-3 text-amber-600 shrink-0" />
                            <span>{availability.badgeLabel}</span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 rounded-lg bg-white/95 text-[#1C1C1C] px-2.5 py-1 text-[11px] font-bold tabular-nums shadow-sm shrink-0">
                            <Clock className="w-3 h-3 text-[#24963F]" />
                            {rest.delivery_time}
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="p-3.5 space-y-1.5">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <h3 className="font-display text-base font-extrabold text-[#1C1C1C] truncate">
                            {rest.name}
                          </h3>
                        </div>
                        <span className="inline-flex items-center gap-1 rounded-lg bg-[#24963F] text-white px-2 py-0.5 text-xs font-bold tabular-nums shrink-0">
                          {rest.rating.toFixed(1)}
                          <Star className="w-3 h-3 fill-white" />
                        </span>
                      </div>

                      <div className="flex items-center justify-between gap-2 text-xs text-neutral-500">
                        <p className="truncate">
                          {rest.cuisines.join(' · ')}
                          {rest.is_pure_veg ? ' · Pure Veg' : ''}
                        </p>
                        <span className="shrink-0 font-medium text-neutral-600">
                          {rest.locality}
                        </span>
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        ) : filteredRestaurants.length === 0 && !selectedCategory ? (
          <div className="rounded-2xl bg-white p-8 text-center shadow-sm space-y-3">
            <Sparkles className="w-8 h-8 text-neutral-400 mx-auto" />
            <p className="font-display font-bold text-[#1C1C1C]">
              No matching kitchens right now
            </p>
            <p className="text-xs text-neutral-500">
              Try clearing a filter or exploring another Bathinda dish category.
            </p>
            <button
              type="button"
              onClick={() => {
                setSelectedCategory(null);
                setActiveFilters({
                  pure_veg: false,
                  open_now: false,
                  rating_4: false,
                  under_30: false,
                });
              }}
              className="min-h-[44px] px-5 py-2 rounded-xl bg-[#E23744] text-white text-xs font-bold"
            >
              Reset Filters
            </button>
          </div>
        ) : (
          <div className="space-y-4">
            {filteredRestaurants.map((rest) => {
              const nowDate = new Date(clockTick);
              const availability = getRestaurantAvailability(rest, nowDate);
              const { isClosed, isOnBreak } = availability;
              const imgStateClass = isClosed
                ? 'grayscale'
                : isOnBreak
                  ? 'opacity-80 brightness-[0.9]'
                  : '';
              return (
                <button
                  key={rest.id}
                  type="button"
                  onClick={() => onSelectRestaurant(rest)}
                  className="w-full text-left rounded-2xl bg-white shadow-sm overflow-hidden active:scale-95 transition-transform block"
                >
                  {/* 16:9 Cover Image */}
                  <div className="relative aspect-video w-full bg-neutral-200 overflow-hidden">
                    {rest.image_url ? (
                      <img
                        src={rest.image_url}
                        alt={rest.name}
                        loading="lazy"
                        decoding="async"
                        referrerPolicy="no-referrer"
                        className={`w-full h-full object-cover transition-all ${imgStateClass}`}
                      />
                    ) : (
                      <div
                        className={`w-full h-full bg-gradient-to-br from-neutral-200 to-neutral-300 flex items-center justify-center text-neutral-400 transition-all ${imgStateClass}`}
                      >
                        <Utensils className="w-10 h-10" />
                      </div>
                    )}
                    <div
                      className={`absolute inset-0 ${
                        isClosed
                          ? 'bg-gradient-to-t from-black/90 via-black/40 to-transparent'
                          : isOnBreak
                            ? 'bg-gradient-to-t from-black/80 via-black/30 to-transparent'
                            : 'bg-gradient-to-t from-black/80 via-black/20 to-transparent'
                      }`}
                    />

                    <div className="absolute bottom-3 left-3.5 right-3.5 flex items-end justify-between gap-2 text-white">
                      {isClosed ? (
                        <span className="text-xs sm:text-sm font-black tracking-wider text-white uppercase drop-shadow-sm">
                          CURRENTLY CLOSED
                        </span>
                      ) : (
                        <span className="text-sm font-extrabold tracking-tight tabular-nums">
                          Items at ₹{rest.starting_price}
                        </span>
                      )}
                      {isClosed ? (
                        <span className="inline-flex items-center gap-1 rounded-lg bg-white/95 text-neutral-600 px-2.5 py-1 text-[11px] font-bold shadow-sm shrink-0">
                          <span>Closed</span>
                        </span>
                      ) : isOnBreak ? (
                        <span className="inline-flex items-center gap-1 rounded-lg bg-amber-50/95 border border-amber-300/90 text-amber-900 px-2.5 py-1 text-[11px] font-extrabold tabular-nums shadow-sm shrink-0">
                          <Clock className="w-3 h-3 text-amber-600 shrink-0" />
                          <span>{availability.badgeLabel}</span>
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 rounded-lg bg-white/95 text-[#1C1C1C] px-2.5 py-1 text-[11px] font-bold tabular-nums shadow-sm shrink-0">
                          <Clock className="w-3 h-3 text-[#24963F]" />
                          {rest.delivery_time}
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Card Details */}
                  <div className="p-3.5 space-y-1.5">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <h3 className="font-display text-base font-extrabold text-[#1C1C1C] truncate">
                          {rest.name}
                        </h3>
                      </div>
                      <span className="inline-flex items-center gap-1 rounded-lg bg-[#24963F] text-white px-2 py-0.5 text-xs font-bold tabular-nums shrink-0">
                        {rest.rating.toFixed(1)}
                        <Star className="w-3 h-3 fill-white" />
                      </span>
                    </div>

                    <div className="flex items-center justify-between gap-2 text-xs text-neutral-500">
                      <p className="truncate">
                        {rest.cuisines.join(' · ')}
                        {rest.is_pure_veg ? ' · Pure Veg' : ''}
                      </p>
                      <span className="shrink-0 font-medium text-neutral-600">
                        {rest.locality}
                      </span>
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </section>

      <LegalFooter />
      <HomePWAInstallBanner isCartBarVisible={isCartBarVisible} />
    </div>
  );
};
