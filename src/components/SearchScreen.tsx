import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronRight, Clock, Minus, Plus, ReceiptText, Search, Star, Utensils, X } from 'lucide-react';
import { triggerHaptic } from '../lib/haptics';
import {
  getMsUntilNextBreakExpiry,
  getRestaurantAvailability,
} from '../lib/restaurantAvailability';
import { searchLiveMenuItems } from '../lib/supabase';
import { CartItem, MenuItem, Restaurant } from '../types';
import {
  getItemSellingPrice,
  getMenuItemPriceMetrics,
  isCustomisablePortionItem,
  PriceComparisonLine,
} from './PriceComparisonLine';
import { VegBadge } from './VegBadge';

interface SearchScreenProps {
  restaurants: Restaurant[];
  cart: CartItem[];
  activeOrderCount?: number;
  onSelectRestaurant: (restaurant: Restaurant) => void;
  onAddItem: (item: MenuItem) => void;
  onDecrementItem: (itemId: string) => void;
  onOpenOrders?: () => void;
}

const POPULAR_CRAVINGS = [
  'Paneer Tikka',
  'Roll',
  'Malai Chaap',
  'Momos',
  'Pizza',
  'Burger',
  'Dal Makhani',
  'Thali',
];

export const SearchScreen: React.FC<SearchScreenProps> = ({
  restaurants,
  cart,
  activeOrderCount = 0,
  onSelectRestaurant,
  onAddItem,
  onDecrementItem,
  onOpenOrders,
}) => {
  const [query, setQuery] = useState('');
  const [liveDishes, setLiveDishes] = useState<MenuItem[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [failedImageKeys, setFailedImageKeys] = useState<Record<string, boolean>>({});
  const [clockTick, setClockTick] = useState(() => Date.now());
  const requestSeqRef = useRef(0);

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

  const restaurantMap = useMemo(() => {
    const map = new Map<string, Restaurant>();
    restaurants.forEach((r) => {
      map.set(r.id, r);
      if (r.restaurant_id) map.set(r.restaurant_id, r);
    });
    return map;
  }, [restaurants]);

  useEffect(() => {
    const trimmed = query.trim();
    if (!trimmed) {
      requestSeqRef.current += 1;
      setLiveDishes([]);
      setSearching(false);
      setSearchError(null);
      return;
    }

    const currentReq = ++requestSeqRef.current;
    setSearching(true);
    setSearchError(null);

    const timer = window.setTimeout(() => {
      void searchLiveMenuItems(trimmed).then(({ items, error }) => {
        if (requestSeqRef.current !== currentReq) return;
        setLiveDishes(items);
        setSearchError(error);
        setSearching(false);
      });
    }, 300);

    return () => {
      window.clearTimeout(timer);
    };
  }, [query]);

  const getQty = (itemId: string) =>
    cart
      .filter((c) => (c.item.base_item_id || c.item.id) === itemId)
      .reduce((sum, c) => sum + c.quantity, 0);

  const matchedRestaurants = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    return restaurants.filter(
      (r) =>
        String(r.name || '').toLowerCase().includes(q) ||
        String(r.locality || '').toLowerCase().includes(q) ||
        (Array.isArray(r.cuisines) ? r.cuisines : []).some((c) =>
          String(c || '').toLowerCase().includes(q)
        )
    );
  }, [query, restaurants]);

  const findLiveRestaurant = (restId?: string | null, restName?: string | null) => {
    if (restId) {
      const byId = restaurantMap.get(restId);
      if (byId) return byId;
    }
    if (restName) {
      const normName = restName.trim().toLowerCase();
      const byName = restaurants.find((r) => r.name.trim().toLowerCase() === normName);
      if (byName) return byName;
    }
    return undefined;
  };

  const openDishRestaurant = (dish: MenuItem) => {
    const existing = findLiveRestaurant(dish.restaurant_id, dish.restaurant_name);
    if (existing) {
      onSelectRestaurant(existing);
      return;
    }
    if (!dish.restaurant_id) return;
    onSelectRestaurant({
      id: dish.restaurant_id,
      name: dish.restaurant_name || 'Bathinda Kitchen',
      locality: 'Bathinda',
      cuisines: [],
      image_url: (dish.image_url || dish.image || '').trim(),
      is_online: false,
      break_until: null,
      rating: 4.3,
      delivery_time: '25-30 mins',
      min_order: 99,
      is_pure_veg: dish.is_veg,
      starting_price: getItemSellingPrice(dish) || 99,
      delivery_minutes_max: 30,
    });
  };

  return (
    <div className="min-h-screen pb-32">
      <div className="sticky top-0 z-30 bg-white border-b border-neutral-200/70 px-4 py-3 flex items-center gap-2">
        <div className="flex-1 min-w-0 flex items-center rounded-2xl bg-[#F4F5F7] border border-neutral-200 px-3.5 min-h-[46px] focus-within:border-[#E23744] focus-within:bg-white transition-colors">
          <Search className="w-4 h-4 text-[#E23744] shrink-0" />
          <input
            type="text"
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search 'Paneer Tikka', 'Roll', 'Momos'..."
            className="w-full bg-transparent px-2.5 py-2 text-sm font-medium text-[#1C1C1C] placeholder:text-neutral-400 focus:outline-none"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              aria-label="Clear search"
              className="min-h-[36px] min-w-[36px] flex items-center justify-center text-neutral-400 hover:text-[#1C1C1C]"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
        {onOpenOrders && (
          <button
            type="button"
            onClick={() => {
              triggerHaptic(15);
              onOpenOrders();
            }}
            aria-label="My Orders"
            className="min-h-[46px] px-2.5 rounded-2xl bg-[#F4F5F7] hover:bg-neutral-200/70 border border-neutral-200/80 text-[#1C1C1C] flex items-center gap-1.5 shrink-0 active:scale-95 transition-transform"
          >
            <ReceiptText className="w-4 h-4 text-[#E23744]" />
            <span className="text-xs font-extrabold whitespace-nowrap">My Orders</span>
            {activeOrderCount > 0 && (
              <span className="min-w-[17px] h-[17px] px-1 rounded-full bg-[#E23744] text-white text-[10px] font-extrabold flex items-center justify-center tabular-nums">
                {activeOrderCount}
              </span>
            )}
          </button>
        )}
      </div>

      <div className="px-4 pt-4 space-y-6">
        {!query.trim() ? (
          <div className="space-y-3">
            <h2 className="font-display text-sm font-bold text-[#1C1C1C]">
              Popular in Bathinda
            </h2>
            <div className="flex flex-wrap gap-2">
              {POPULAR_CRAVINGS.map((term) => (
                <button
                  key={term}
                  type="button"
                  onClick={() => setQuery(term)}
                  className="min-h-[40px] px-3.5 py-2 rounded-xl bg-white border border-neutral-200 text-xs font-semibold text-[#1C1C1C] hover:border-[#E23744] active:scale-95 transition-all"
                >
                  {term}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <>
            {matchedRestaurants.length > 0 && (
              <section className="space-y-2.5">
                <h3 className="font-display text-sm font-bold text-neutral-500">
                  Restaurants ({matchedRestaurants.length})
                </h3>
                <div className="space-y-2.5">
                  {matchedRestaurants.map((rest) => {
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
                        className="w-full rounded-2xl bg-white p-3 shadow-sm flex items-center gap-3 text-left active:scale-95 transition-transform"
                      >
                        <div className="relative w-20 h-20 rounded-xl overflow-hidden shrink-0 bg-neutral-100">
                          {rest.image_url &&
                          !failedImageKeys[`rest::${rest.id}::${rest.image_url}`] ? (
                            <img
                              src={rest.image_url}
                              alt={rest.name}
                              loading="lazy"
                              decoding="async"
                              referrerPolicy="no-referrer"
                              onError={() =>
                                setFailedImageKeys((prev) => ({
                                  ...prev,
                                  [`rest::${rest.id}::${rest.image_url}`]: true,
                                }))
                              }
                              className={`w-full h-full object-cover transition-all ${imgStateClass}`}
                            />
                          ) : (
                            <div
                              className={`w-full h-full bg-gradient-to-br from-orange-50 to-amber-100/70 flex items-center justify-center transition-all ${imgStateClass}`}
                            >
                              <Utensils className="w-6 h-6 text-[#FF4500]/50" />
                            </div>
                          )}

                          {isClosed && (
                            <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/40 to-transparent flex items-end justify-center p-1.5">
                              <span className="text-[9px] font-black leading-tight tracking-wider text-white uppercase text-center drop-shadow-xs">
                                CURRENTLY CLOSED
                              </span>
                            </div>
                          )}
                          {isOnBreak && (
                            <div className="absolute inset-0 bg-gradient-to-t from-amber-950/75 via-transparent to-transparent flex items-end justify-center p-1">
                              <span className="text-[8.5px] font-extrabold leading-tight text-amber-50 uppercase tracking-wide text-center">
                                ON BREAK
                              </span>
                            </div>
                          )}
                        </div>

                        <div className="min-w-0 flex-1">
                          <div className="flex items-start justify-between gap-2">
                            <p className="font-display text-sm font-bold text-[#1C1C1C] truncate">
                              {rest.name}
                            </p>
                            <span className="inline-flex items-center gap-0.5 text-[11px] font-bold text-[#24963F] tabular-nums shrink-0">
                              {rest.rating.toFixed(1)}
                              <Star className="w-3 h-3 fill-[#24963F]" />
                            </span>
                          </div>
                          <div className="flex items-center justify-between gap-2 mt-1">
                            <span className="text-xs text-neutral-500 truncate">
                              {rest.locality}
                            </span>
                            {isClosed ? (
                              <span className="text-[11px] font-semibold text-neutral-500 text-right shrink-0">
                                Closed
                              </span>
                            ) : isOnBreak ? (
                              <span className="inline-flex items-center gap-1 rounded-md bg-amber-50 border border-amber-200 px-1.5 py-0.5 text-[10px] font-bold text-amber-800 shrink-0 tabular-nums">
                                <Clock className="w-2.5 h-2.5 text-amber-600 shrink-0" />
                                <span>{availability.badgeLabel}</span>
                              </span>
                            ) : (
                              <span className="text-xs font-medium text-neutral-500 shrink-0 tabular-nums">
                                {rest.delivery_time}
                              </span>
                            )}
                          </div>
                        </div>
                        <ChevronRight className="w-4 h-4 text-neutral-400 shrink-0" />
                      </button>
                    );
                  })}
                </div>
              </section>
            )}

            {searching && (
              <div className="space-y-2.5" aria-label="Searching dishes">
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
                    <div className="w-16 h-16 rounded-xl bg-neutral-200 shrink-0" />
                  </div>
                ))}
              </div>
            )}

            {!searching && searchError && (
              <div className="rounded-2xl bg-white p-6 text-center shadow-sm space-y-2">
                <p className="font-display font-bold text-[#1C1C1C]">
                  Could not search dishes
                </p>
                <p className="text-xs text-neutral-500">{searchError}</p>
              </div>
            )}

            {!searching && !searchError && liveDishes.length > 0 && (
              <section className="space-y-2.5">
                <h3 className="font-display text-sm font-bold text-neutral-500">
                  Dishes ({liveDishes.length})
                </h3>
                <div className="space-y-2.5">
                  {liveDishes.map((dish) => {
                    const rest = findLiveRestaurant(dish.restaurant_id, dish.restaurant_name);
                    const restaurantLabel = rest?.name || dish.restaurant_name || 'Bathinda Kitchen';
                    const qty = getQty(dish.id);
                    const restAvailability = rest
                      ? getRestaurantAvailability(rest, new Date(clockTick))
                      : null;
                    const isRestUnavailable =
                      !restAvailability || !restAvailability.isOpen;
                    const isRestOnBreak = Boolean(restAvailability?.isOnBreak);
                    const sellingPrice = getItemSellingPrice(dish);
                    const { otherMin } = getMenuItemPriceMetrics(dish);
                    const dishImage = (dish.image_url || dish.image || '').trim();
                    const dishImageFailKey = `dish::${dish.id}::${dishImage}`;
                    const showDishImage = Boolean(dishImage) && !failedImageKeys[dishImageFailKey];

                    return (
                      <div
                        key={dish.id}
                        className="rounded-2xl bg-white p-3.5 shadow-sm flex items-center justify-between gap-3"
                      >
                        <div
                          className="min-w-0 flex-1 cursor-pointer"
                          onClick={() => openDishRestaurant(dish)}
                        >
                          <div className="flex items-center gap-2">
                            <VegBadge isVeg={dish.is_veg} size="sm" />
                            <p className="text-[11px] font-medium text-neutral-500 truncate">
                              {restaurantLabel}
                            </p>
                          </div>
                          <p className="font-display text-sm font-bold text-[#1C1C1C] mt-1">
                            {dish.name}
                          </p>
                          <div className="space-y-0.5 mt-0.5">
                            <div className="flex items-baseline gap-1.5">
                              <span className="text-sm font-extrabold text-[#1C1C1C] tabular-nums">
                                ₹{sellingPrice}
                              </span>
                              {otherMin > sellingPrice && (
                                <span className="text-xs font-medium text-neutral-400 line-through tabular-nums">
                                  Other apps: ₹{otherMin}
                                </span>
                              )}
                            </div>
                            <PriceComparisonLine item={dish} />
                          </div>
                        </div>

                        <div className="shrink-0 flex flex-col items-center gap-1.5">
                          {showDishImage ? (
                            <img
                              src={dishImage}
                              alt={dish.name}
                              loading="lazy"
                              decoding="async"
                              referrerPolicy="no-referrer"
                              onError={() =>
                                setFailedImageKeys((prev) => ({
                                  ...prev,
                                  [dishImageFailKey]: true,
                                }))
                              }
                              className="w-16 h-16 rounded-xl object-cover bg-neutral-100"
                            />
                          ) : (
                            <div className="w-16 h-16 rounded-xl bg-neutral-100 border border-neutral-200/70 flex items-center justify-center text-neutral-400">
                              <Utensils className="w-5 h-5" />
                            </div>
                          )}

                          {dish.is_available === false || !dish.in_stock || isRestUnavailable ? (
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
                                  onClick={() => onAddItem(dish)}
                                  className="min-h-[34px] px-4 rounded-xl border border-[#1BA672] bg-white text-[#1BA672] text-xs font-extrabold uppercase active:scale-95 transition-transform"
                                >
                                  ADD
                                </button>
                              ) : (
                                <div className="min-h-[34px] rounded-xl bg-[#1BA672] text-white flex items-center gap-2 px-2">
                                  <button
                                    type="button"
                                    onClick={() => onDecrementItem(dish.id)}
                                    className="w-6 h-7 flex items-center justify-center"
                                    aria-label="Decrease quantity"
                                  >
                                    <Minus className="w-3.5 h-3.5" />
                                  </button>
                                  <span className="text-xs font-bold tabular-nums">{qty}</span>
                                  <button
                                    type="button"
                                    onClick={() => onAddItem(dish)}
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
              </section>
            )}

            {!searching &&
              !searchError &&
              matchedRestaurants.length === 0 &&
              liveDishes.length === 0 && (
                <div className="rounded-2xl bg-white p-8 text-center shadow-sm">
                  <p className="font-display font-bold text-[#1C1C1C]">
                    No results for &ldquo;{query}&rdquo;
                  </p>
                  <p className="text-xs text-neutral-500 mt-1">
                    Try Paneer Tikka, Roll, Malai Chaap, Momos, Pizza, or Thali.
                  </p>
                </div>
              )}
          </>
        )}
      </div>
    </div>
  );
};
