import React, { useMemo, useState } from 'react';
import { ChevronRight, Minus, Plus, Search, Star, X } from 'lucide-react';
import { CartItem, MenuItem, Restaurant } from '../types';
import { getMenuItemPriceMetrics, PriceComparisonLine } from './PriceComparisonLine';
import { VegBadge } from './VegBadge';

interface SearchScreenProps {
  restaurants: Restaurant[];
  menuItems: MenuItem[];
  loading?: boolean;
  cart: CartItem[];
  onSelectRestaurant: (restaurant: Restaurant) => void;
  onAddItem: (item: MenuItem) => void;
  onDecrementItem: (itemId: string) => void;
}

const POPULAR_CRAVINGS = [
  'Paneer Tikka',
  'Malai Chaap',
  'Momos',
  'Pizza',
  'Burger',
  'Dal Makhani',
  'Thali',
];

export const SearchScreen: React.FC<SearchScreenProps> = ({
  restaurants,
  menuItems,
  loading = false,
  cart,
  onSelectRestaurant,
  onAddItem,
  onDecrementItem,
}) => {
  const [query, setQuery] = useState('');

  const restaurantMap = useMemo(() => {
    const map = new Map<string, Restaurant>();
    restaurants.forEach((r) => {
      map.set(r.id, r);
      if (r.restaurant_id) map.set(r.restaurant_id, r);
    });
    return map;
  }, [restaurants]);

  const getQty = (itemId: string) =>
    cart.find((c) => c.item.id === itemId)?.quantity || 0;

  const { matchedRestaurants, matchedDishes } = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) {
      return { matchedRestaurants: [], matchedDishes: [] };
    }
    return {
      matchedRestaurants: restaurants.filter(
        (r) =>
          String(r.name || '').toLowerCase().includes(q) ||
          String(r.locality || '').toLowerCase().includes(q) ||
          (Array.isArray(r.cuisines) ? r.cuisines : []).some((c) =>
            String(c || '').toLowerCase().includes(q)
          )
      ),
      matchedDishes: menuItems.filter(
        (m) =>
          String(m.name || '').toLowerCase().includes(q) ||
          String(m.category || '').toLowerCase().includes(q) ||
          String(m.description || '').toLowerCase().includes(q)
      ),
    };
  }, [query, restaurants, menuItems]);

  return (
    <div className="min-h-screen pb-32">
      <div className="sticky top-0 z-30 bg-white border-b border-neutral-200/70 px-4 py-3">
        <div className="flex items-center rounded-2xl bg-[#F4F5F7] border border-neutral-200 px-3.5 min-h-[48px] focus-within:border-[#E23744] focus-within:bg-white transition-colors">
          <Search className="w-4 h-4 text-[#E23744] shrink-0" />
          <input
            type="text"
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search 'Paneer Tikka', 'Momos', 'Burger'..."
            className="w-full bg-transparent px-3 py-2 text-sm font-medium text-[#1C1C1C] placeholder:text-neutral-400 focus:outline-none"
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
                  {matchedRestaurants.map((rest) => (
                    <button
                      key={rest.id}
                      type="button"
                      onClick={() => onSelectRestaurant(rest)}
                      className="w-full rounded-2xl bg-white p-3 shadow-sm flex items-center gap-3 text-left active:scale-95 transition-transform"
                    >
                      <img
                        src={rest.image_url}
                        alt={rest.name}
                        loading="lazy"
                        decoding="async"
                        referrerPolicy="no-referrer"
                        className="w-16 h-16 rounded-xl object-cover shrink-0"
                      />
                      <div className="min-w-0 flex-1">
                        <p className="font-display text-sm font-bold text-[#1C1C1C] truncate">
                          {rest.name}
                        </p>
                        <p className="text-xs text-neutral-500 truncate mt-0.5">
                          {rest.locality} · {rest.delivery_time}
                        </p>
                        <div className="flex items-center gap-1.5 mt-1">
                          <span className="inline-flex items-center gap-0.5 text-[11px] font-bold text-[#24963F] tabular-nums">
                            {rest.rating.toFixed(1)}
                            <Star className="w-3 h-3 fill-[#24963F]" />
                          </span>
                          {!rest.is_open && (
                            <span className="text-[11px] font-bold text-[#E23744]">· Closed</span>
                          )}
                        </div>
                      </div>
                      <ChevronRight className="w-4 h-4 text-neutral-400 shrink-0" />
                    </button>
                  ))}
                </div>
              </section>
            )}

            {matchedDishes.length > 0 && (
              <section className="space-y-2.5">
                <h3 className="font-display text-sm font-bold text-neutral-500">
                  Dishes ({matchedDishes.length})
                </h3>
                <div className="space-y-2.5">
                  {matchedDishes.map((dish) => {
                    const rest = restaurantMap.get(dish.restaurant_id);
                    const qty = getQty(dish.id);
                    const isClosed = rest ? !rest.is_open : false;
                    const { otherMin } = getMenuItemPriceMetrics(dish);
                    return (
                      <div
                        key={dish.id}
                        className="rounded-2xl bg-white p-3.5 shadow-sm flex items-center justify-between gap-3"
                      >
                        <div
                          className="min-w-0 flex-1 cursor-pointer"
                          onClick={() => rest && onSelectRestaurant(rest)}
                        >
                          <div className="flex items-center gap-2">
                            <VegBadge isVeg={dish.is_veg} size="sm" />
                            <p className="text-[11px] font-medium text-neutral-500 truncate">
                              {rest?.name}
                            </p>
                          </div>
                          <p className="font-display text-sm font-bold text-[#1C1C1C] mt-1">
                            {dish.name}
                          </p>
                          <div className="space-y-0.5 mt-0.5">
                            <div className="flex items-baseline gap-1.5">
                              <span className="text-sm font-extrabold text-[#1C1C1C] tabular-nums">
                                ₹{dish.price}
                              </span>
                              <span className="text-xs font-medium text-neutral-400 line-through tabular-nums">
                                ₹{otherMin}
                              </span>
                            </div>
                            <PriceComparisonLine item={dish} />
                          </div>
                        </div>

                        <div className="shrink-0 flex flex-col items-center gap-1.5">
                          <img
                            src={dish.image_url}
                            alt={dish.name}
                            loading="lazy"
                            decoding="async"
                            referrerPolicy="no-referrer"
                            className="w-16 h-16 rounded-xl object-cover"
                          />
                          {!dish.in_stock || isClosed ? (
                            <span className="text-[11px] font-semibold text-neutral-400">
                              {isClosed ? 'Closed' : 'Sold Out'}
                            </span>
                          ) : qty === 0 ? (
                            <button
                              type="button"
                              onClick={() => onAddItem(dish)}
                              className="min-h-[34px] px-4 rounded-xl border border-[#E23744] bg-white text-[#E23744] text-xs font-extrabold uppercase active:scale-95 transition-transform"
                            >
                              Add +
                            </button>
                          ) : (
                            <div className="min-h-[34px] rounded-xl bg-[#E23744] text-white flex items-center gap-2 px-2">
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
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            )}

            {loading && matchedDishes.length === 0 && (
              <div className="space-y-2.5" aria-label="Searching dishes">
                {[0, 1].map((idx) => (
                  <div
                    key={idx}
                    className="rounded-2xl bg-white p-3.5 shadow-sm flex items-center justify-between gap-3 animate-pulse"
                  >
                    <div className="flex-1 space-y-2">
                      <div className="h-3 w-24 rounded bg-neutral-200" />
                      <div className="h-4 w-40 rounded bg-neutral-200" />
                      <div className="h-3 w-16 rounded bg-neutral-100" />
                    </div>
                    <div className="w-16 h-16 rounded-xl bg-neutral-200 shrink-0" />
                  </div>
                ))}
              </div>
            )}

            {!loading && matchedRestaurants.length === 0 && matchedDishes.length === 0 && (
              <div className="rounded-2xl bg-white p-8 text-center shadow-sm">
                <p className="font-display font-bold text-[#1C1C1C]">
                  No results for &ldquo;{query}&rdquo;
                </p>
                <p className="text-xs text-neutral-500 mt-1">
                  Try Paneer Tikka, Malai Chaap, Momos, Pizza, or Thali.
                </p>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
};
