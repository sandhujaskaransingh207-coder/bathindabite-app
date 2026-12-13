import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ChevronDown,
  Clock,
  Flame,
  MapPin,
  Minus,
  Plus,
  Search,
  Star,
  Utensils,
  X,
} from 'lucide-react';
import { triggerHaptic } from '../lib/haptics';
import { CartItem, MenuItem, Restaurant } from '../types';
import {
  getItemSellingPrice,
  getMenuItemPriceMetrics,
  PriceComparisonLine,
} from './PriceComparisonLine';
import { VegBadge } from './VegBadge';

interface RestaurantMenuProps {
  restaurant: Restaurant;
  items: MenuItem[];
  loading?: boolean;
  error?: string | null;
  onRetry?: () => void;
  cart: CartItem[];
  hasCartItems: boolean;
  isCartBarVisible?: boolean;
  onBack: () => void;
  onAddItem: (item: MenuItem) => void;
  onDecrementItem: (itemId: string) => void;
}

const RECOMMENDED_SECTION_TITLE = '⭐ Recommended & Bestsellers';
const CATEGORY_ORDER = ['Recommended', 'Starters', 'Main Course', 'Breads', 'Beverages'];

export const RestaurantMenu: React.FC<RestaurantMenuProps> = ({
  restaurant,
  items,
  loading = false,
  error = null,
  onRetry,
  cart,
  hasCartItems,
  isCartBarVisible,
  onBack,
  onAddItem,
  onDecrementItem,
}) => {
  const [vegOnly, setVegOnly] = useState(false);
  const [ratings4Plus, setRatings4Plus] = useState(false);
  const [lowerPricesOnly, setLowerPricesOnly] = useState(false);
  const [showSearch, setShowSearch] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [showCategoryPopup, setShowCategoryPopup] = useState(false);
  const [showStickyTitle, setShowStickyTitle] = useState(false);
  const [expandedDescriptions, setExpandedDescriptions] = useState<Record<string, boolean>>({});
  const [openCategories, setOpenCategories] = useState<Record<string, boolean>>({});

  const sectionRefs = useRef<Record<string, HTMLDivElement | null>>({});

  // Ensure no default filter or search state hides items when opening a restaurant
  useEffect(() => {
    setVegOnly(false);
    setRatings4Plus(false);
    setLowerPricesOnly(false);
    setShowSearch(false);
    setSearchQuery('');
    setShowCategoryPopup(false);
    setOpenCategories({});
  }, [restaurant.id]);

  useEffect(() => {
    const onScroll = () => {
      setShowStickyTitle(window.scrollY > 110);
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  const getQty = (itemId: string) =>
    cart.find((c) => c.item.id === itemId)?.quantity || 0;

  const hasAnyRecommended = useMemo(
    () => items.some((item) => Boolean(item.is_recommended) || (item.order_count ?? 0) > 0),
    [items]
  );

  const filteredItems = useMemo(() => {
    return items.filter((item) => {
      if (vegOnly && !item.is_veg) return false;
      if (ratings4Plus) {
        if (typeof item.rating === 'number') {
          if (item.rating < 4.0) return false;
        } else if (hasAnyRecommended) {
          if (!item.is_recommended && (item.order_count ?? 0) <= 0) return false;
        } else if (restaurant.rating < 4.0) {
          return false;
        }
      }
      if (lowerPricesOnly) {
        const { percentLower } = getMenuItemPriceMetrics(item);
        if (percentLower < 10) return false;
      }
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        if (
          !String(item.name || '').toLowerCase().includes(q) &&
          !String(item.description || '').toLowerCase().includes(q)
        ) {
          return false;
        }
      }
      return true;
    });
  }, [
    items,
    vegOnly,
    ratings4Plus,
    lowerPricesOnly,
    hasAnyRecommended,
    restaurant.rating,
    searchQuery,
  ]);

  const sections = useMemo(() => {
    const result: { title: string; items: MenuItem[] }[] = [];

    const topBestsellers = filteredItems
      .filter((item) => Boolean(item.is_recommended) || (item.order_count ?? 0) > 0)
      .sort((a, b) => {
        const countDiff = (b.order_count ?? 0) - (a.order_count ?? 0);
        if (countDiff !== 0) return countDiff;
        if (Boolean(a.is_recommended) !== Boolean(b.is_recommended)) {
          return a.is_recommended ? -1 : 1;
        }
        return a.name.localeCompare(b.name);
      })
      .slice(0, 10);

    if (topBestsellers.length > 0) {
      result.push({
        title: RECOMMENDED_SECTION_TITLE,
        items: topBestsellers,
      });
    }

    const map = new Map<string, MenuItem[]>();
    filteredItems.forEach((item) => {
      const cat = item.category || 'Main Course';
      const existing = map.get(cat) || [];
      existing.push(item);
      map.set(cat, existing);
    });

    const orderedKeys = Array.from(map.keys()).sort((a, b) => {
      const ia = CATEGORY_ORDER.indexOf(a);
      const ib = CATEGORY_ORDER.indexOf(b);
      if (ia === -1 && ib === -1) return a.localeCompare(b);
      if (ia === -1) return 1;
      if (ib === -1) return -1;
      return ia - ib;
    });

    orderedKeys.forEach((title) => {
      result.push({
        title,
        items: map.get(title) || [],
      });
    });

    return result;
  }, [filteredItems]);

  // Automatically register any dynamic categories loaded from Supabase as open (true) by default
  useEffect(() => {
    if (sections.length === 0) return;
    setOpenCategories((prev) => {
      let changed = false;
      const next = { ...prev };
      for (const sec of sections) {
        if (next[sec.title] === undefined) {
          next[sec.title] = true;
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [sections]);

  const toggleCategory = (title: string) => {
    triggerHaptic(10);
    setOpenCategories((prev) => ({
      ...prev,
      [title]: !(prev[title] !== false),
    }));
  };

  const areAllCollapsed =
    sections.length > 0 && sections.every((sec) => openCategories[sec.title] === false);

  const toggleAllCategories = () => {
    triggerHaptic(12);
    const nextOpen = areAllCollapsed;
    const next: Record<string, boolean> = {};
    sections.forEach((sec) => {
      next[sec.title] = nextOpen;
    });
    setOpenCategories(next);
  };

  const scrollToCategory = (title: string) => {
    setShowCategoryPopup(false);
    setOpenCategories((prev) => ({
      ...prev,
      [title]: true,
    }));
    window.setTimeout(() => {
      const el = sectionRefs.current[title];
      if (el) {
        const y = el.getBoundingClientRect().top + window.scrollY - 120;
        window.scrollTo({ top: y, behavior: 'smooth' });
      }
    }, 30);
  };

  return (
    <div className="min-h-screen bg-[#F4F5F7] pb-36 relative">
      {/* Compact Sticky Top Bar */}
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-md border-b border-neutral-200/70 px-3 py-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1 min-w-0 flex-1">
            <button
              type="button"
              onClick={onBack}
              aria-label="Back to restaurants"
              className="min-h-[44px] min-w-[44px] rounded-full flex items-center justify-center text-[#1C1C1C] hover:bg-neutral-100 shrink-0 active:scale-95 transition-transform"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            {showStickyTitle && (
              <p className="font-display text-sm font-extrabold text-[#1C1C1C] truncate">
                {restaurant.name}
              </p>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                setShowSearch((prev) => !prev);
                if (showSearch) setSearchQuery('');
              }}
              aria-label="Search inside menu"
              className="min-h-[44px] min-w-[44px] rounded-full flex items-center justify-center text-[#1C1C1C] hover:bg-neutral-100 active:scale-95 transition-transform"
            >
              {showSearch ? <X className="w-5 h-5" /> : <Search className="w-5 h-5" />}
            </button>

            <button
              type="button"
              role="switch"
              aria-checked={vegOnly}
              onClick={() => setVegOnly((v) => !v)}
              className="min-h-[44px] px-2.5 rounded-xl border border-neutral-200 bg-white flex items-center gap-2 shrink-0 active:scale-95 transition-transform"
            >
              <span className="text-xs font-bold text-[#1C1C1C] whitespace-nowrap">
                Veg Only
              </span>
              <span
                className={`w-9 h-5 rounded-full p-0.5 transition-colors flex items-center ${
                  vegOnly ? 'bg-[#24963F]' : 'bg-neutral-300'
                }`}
              >
                <span
                  className={`w-4 h-4 rounded-full bg-white shadow transition-transform ${
                    vegOnly ? 'translate-x-4' : 'translate-x-0'
                  }`}
                />
              </span>
            </button>
          </div>
        </div>

        {showSearch && (
          <div className="mt-2 px-1">
            <div className="flex items-center rounded-xl bg-[#F4F5F7] border border-neutral-200 px-3 min-h-[42px]">
              <Search className="w-4 h-4 text-neutral-400 shrink-0" />
              <input
                type="text"
                autoFocus
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={`Search dishes in ${restaurant.name}...`}
                className="w-full bg-transparent px-2.5 py-1.5 text-sm text-[#1C1C1C] placeholder:text-neutral-400 focus:outline-none"
              />
            </div>
          </div>
        )}
      </header>

      {/* Restaurant Info Card */}
      <div className="bg-white px-4 pt-4 pb-5 border-b border-neutral-200/70">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h1 className="font-display text-xl font-extrabold text-[#1C1C1C] leading-snug">
              {restaurant.name}
            </h1>
            <p className="text-xs text-neutral-500 mt-1">
              {restaurant.cuisines.join(' · ')}
            </p>
            <div className="flex items-center gap-3 text-xs text-neutral-600 mt-2">
              <span className="inline-flex items-center gap-1">
                <MapPin className="w-3.5 h-3.5 text-[#E23744]" />
                {restaurant.locality}
              </span>
              <span className="inline-flex items-center gap-1 tabular-nums">
                <Clock className="w-3.5 h-3.5 text-[#24963F]" />
                {restaurant.delivery_time}
              </span>
            </div>
          </div>

          <div className="rounded-xl border border-neutral-200 bg-white px-2.5 py-1.5 text-center shrink-0 shadow-xs">
            <div className="inline-flex items-center gap-1 text-sm font-extrabold text-[#24963F] tabular-nums">
              {restaurant.rating.toFixed(1)}
              <Star className="w-3.5 h-3.5 fill-[#24963F]" />
            </div>
            <p className="text-[10px] font-medium text-neutral-400">Direct Price</p>
          </div>
        </div>

        {!restaurant.is_open && (
          <div className="mt-3 rounded-xl bg-[#E23744]/10 border border-[#E23744]/20 px-3.5 py-2.5 text-xs font-semibold text-[#E23744]">
            This kitchen is currently closed and not accepting orders right now.
          </div>
        )}
      </div>

      {/* Top Filter Chips Bar above Menu Categories */}
      <div className="bg-[#F4F5F7] border-b border-neutral-200/60 py-2.5">
        <div className="flex items-center gap-2 overflow-x-auto no-scrollbar px-4">
          <button
            type="button"
            onClick={() => setVegOnly((prev) => !prev)}
            className={`min-h-[38px] px-3.5 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap shrink-0 border transition-[transform,colors] active:scale-95 flex items-center gap-1.5 ${
              vegOnly
                ? 'bg-[#24963F] text-white border-[#24963F] shadow-sm'
                : 'bg-white text-[#1C1C1C] border-neutral-200 hover:bg-neutral-50'
            }`}
          >
            <span
              className={`w-2 h-2 rounded-full ${
                vegOnly ? 'bg-white' : 'bg-[#24963F]'
              }`}
            />
            <span>Pure Veg</span>
          </button>

          <button
            type="button"
            onClick={() => setRatings4Plus((prev) => !prev)}
            className={`min-h-[38px] px-3.5 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap shrink-0 border transition-[transform,colors] active:scale-95 flex items-center gap-1 ${
              ratings4Plus
                ? 'bg-[#1C1C1C] text-white border-[#1C1C1C] shadow-sm'
                : 'bg-white text-[#1C1C1C] border-neutral-200 hover:bg-neutral-50'
            }`}
          >
            <span>Ratings 4.0+</span>
          </button>

          <button
            type="button"
            onClick={() => setLowerPricesOnly((prev) => !prev)}
            className={`min-h-[38px] px-3.5 py-1.5 rounded-full text-xs font-bold whitespace-nowrap shrink-0 border transition-[transform,colors] active:scale-95 flex items-center gap-1.5 ${
              lowerPricesOnly
                ? 'bg-[#D81B60] text-white border-[#D81B60] shadow-sm'
                : 'bg-[#FDF2F8] text-[#D81B60] border-[#D81B60]/25 hover:bg-[#FCE7F3]'
            }`}
          >
            <span aria-hidden="true">👀</span>
            <span>10%-30% lower prices</span>
          </button>
        </div>
      </div>

      {/* Menu Sections */}
      <div className="space-y-3 mt-1">
        {loading && items.length === 0 ? (
          <div className="bg-white px-4 py-4 shadow-xs space-y-4" aria-label="Loading menu">
            <div className="h-5 w-36 rounded bg-neutral-200 animate-pulse" />
            <div className="divide-y divide-neutral-100">
              {[0, 1, 2, 3].map((idx) => (
                <div
                  key={idx}
                  className="py-4 first:pt-1 last:pb-1 flex items-start justify-between gap-4 animate-pulse"
                >
                  <div className="flex-1 space-y-2.5">
                    <div className="w-4 h-4 rounded bg-neutral-200" />
                    <div className="h-4 w-44 rounded bg-neutral-200" />
                    <div className="h-4 w-20 rounded bg-neutral-200" />
                    <div className="h-3 w-full rounded bg-neutral-100" />
                  </div>
                  <div className="shrink-0 flex flex-col items-center">
                    <div className="w-[100px] h-[100px] rounded-2xl bg-neutral-200" />
                    <div className="-mt-4 w-[84px] h-9 rounded-xl bg-neutral-100 border border-neutral-200" />
                  </div>
                </div>
              ))}
            </div>
          </div>
        ) : error ? (
          <div className="mx-4 mt-3 rounded-2xl bg-white p-8 text-center shadow-sm space-y-3">
            <p className="font-display font-bold text-[#1C1C1C]">Could not load menu</p>
            <p className="text-xs text-neutral-500">{error}</p>
            {onRetry && (
              <button
                type="button"
                onClick={onRetry}
                className="min-h-[44px] px-5 py-2 rounded-xl bg-[#E23744] text-white text-xs font-bold active:scale-95 transition-transform"
              >
                Retry
              </button>
            )}
          </div>
        ) : items.length === 0 ? (
          <div className="mx-4 mt-3 rounded-2xl bg-white p-8 text-center shadow-sm space-y-2">
            <p className="font-display font-bold text-[#1C1C1C]">No dishes found</p>
            <p className="text-xs text-neutral-500">
              This restaurant has no dishes listed in its menu right now.
            </p>
          </div>
        ) : sections.length === 0 ? (
          <div className="mx-4 mt-3 rounded-2xl bg-white p-8 text-center shadow-sm space-y-3">
            <p className="font-display font-bold text-[#1C1C1C]">No dishes match your filter</p>
            <p className="text-xs text-neutral-500">
              Try resetting your filters or clearing your search query.
            </p>
            <button
              type="button"
              onClick={() => {
                setVegOnly(false);
                setRatings4Plus(false);
                setLowerPricesOnly(false);
                setSearchQuery('');
              }}
              className="min-h-[44px] px-5 py-2 rounded-xl bg-[#E23744] text-white text-xs font-bold"
            >
              Reset Filters
            </button>
          </div>
        ) : (
          <>
            {sections.length > 1 && (
              <div className="bg-white px-4 py-2.5 shadow-xs flex items-center justify-between border-b border-neutral-100">
                <span className="text-xs font-semibold text-neutral-500 tabular-nums">
                  {sections.length} categories · {filteredItems.length} items
                </span>
                <button
                  type="button"
                  onClick={toggleAllCategories}
                  className="text-xs font-extrabold text-[#E23744] hover:underline py-1 px-1.5 rounded-lg active:scale-95 transition-transform"
                >
                  {areAllCollapsed ? 'Expand All' : 'Collapse All'}
                </button>
              </div>
            )}

            <div className="bg-white divide-y-[8px] divide-[#F0F1F4]">
              {sections.map((section) => {
                const isCategoryOpen = openCategories[section.title] !== false;
                const contentId = `menu-category-${section.title
                  .toLowerCase()
                  .replace(/[^a-z0-9]+/g, '-')}`;

                return (
                  <section
                    key={section.title}
                    ref={(el) => {
                      sectionRefs.current[section.title] = el as HTMLDivElement | null;
                    }}
                    className="bg-white px-4 py-4"
                  >
                    <button
                      type="button"
                      aria-expanded={isCategoryOpen}
                      aria-controls={contentId}
                      onClick={() => toggleCategory(section.title)}
                      className="w-full min-h-[36px] flex items-center justify-between gap-3 text-left group focus:outline-none focus-visible:ring-2 focus-visible:ring-[#E23744]/40 rounded-lg active:opacity-80 transition-opacity"
                    >
                      <h2 className="font-display text-base font-extrabold text-[#1C1C1C] flex items-center gap-1.5 min-w-0">
                        <span className="truncate">{section.title}</span>
                        <span className="font-bold text-[#1C1C1C] tabular-nums shrink-0">
                          ({section.items.length})
                        </span>
                      </h2>
                      <ChevronDown
                        aria-hidden="true"
                        className={`w-5 h-5 text-[#1C1C1C] shrink-0 transition-transform duration-200 ease-out ${
                          isCategoryOpen ? 'rotate-180' : 'rotate-0'
                        }`}
                      />
                    </button>

                    <div
                      id={contentId}
                      className={`grid transition-[grid-template-rows,opacity,margin] duration-200 ease-out ${
                        isCategoryOpen
                          ? 'grid-rows-[1fr] opacity-100 mt-3'
                          : 'grid-rows-[0fr] opacity-0 mt-0 pointer-events-none'
                      }`}
                    >
                      <div className="overflow-hidden">
                        <div className="divide-y divide-neutral-100 border-t border-neutral-100 pt-2">
                          {section.items.map((item) => {
                            const qty = getQty(item.id);
                            const isExpanded = Boolean(expandedDescriptions[item.id]);
                            const isAvailable = item.is_available !== false && item.in_stock !== false;
                          const canOrder = restaurant.is_open && isAvailable;
                          const sellingPrice = getItemSellingPrice(item);
                          const { otherMin } = getMenuItemPriceMetrics(item);
                          const dishImage = item.image || item.image_url;

                          return (
                            <div
                              key={`${section.title}-${item.id}`}
                              className="py-4 first:pt-1 last:pb-1 flex items-start justify-between gap-4"
                            >
                      {/* Left Dish Details */}
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex items-center gap-2">
                          <VegBadge isVeg={item.is_veg} />
                          {section.title === RECOMMENDED_SECTION_TITLE && (
                            <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-gradient-to-r from-[#FF6B35] to-[#E23744] text-white text-[10px] font-extrabold tracking-wide uppercase">
                              <Flame className="w-2.5 h-2.5 fill-current" />
                              Bestseller
                            </span>
                          )}
                        </div>
                        <h3 className="font-display text-sm font-bold text-[#1C1C1C] leading-snug pt-0.5">
                          {item.name}
                        </h3>
                        <div className="space-y-0.5">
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
                          <PriceComparisonLine item={item} />
                        </div>
                        {item.description && (
                          <div className="pt-0.5">
                            <p
                              className={`text-xs text-neutral-500 leading-relaxed ${
                                isExpanded ? '' : 'line-clamp-2'
                              }`}
                            >
                              {item.description}
                            </p>
                            {item.description.length > 72 && (
                              <button
                                type="button"
                                onClick={() =>
                                  setExpandedDescriptions((prev) => ({
                                    ...prev,
                                    [item.id]: !prev[item.id],
                                  }))
                                }
                                className="text-[11px] font-bold text-neutral-600 mt-0.5"
                              >
                                {isExpanded ? 'Show less' : 'Read more'}
                              </button>
                            )}
                          </div>
                        )}
                      </div>

                      {/* Right 100x100 Photo + Overlapping Zomato ADD Button */}
                      <div className="shrink-0 flex flex-col items-center pb-3 relative">
                        {dishImage ? (
                          <img
                            src={dishImage}
                            alt={item.name}
                            loading="lazy"
                            decoding="async"
                            referrerPolicy="no-referrer"
                            className={`w-[100px] h-[100px] rounded-2xl object-cover shadow-xs bg-neutral-100 ${
                              !canOrder ? 'grayscale opacity-70' : ''
                            }`}
                          />
                        ) : (
                          <div
                            className={`w-[100px] h-[100px] rounded-2xl bg-neutral-100 border border-neutral-200/70 flex items-center justify-center text-neutral-400 shadow-xs ${
                              !canOrder ? 'grayscale opacity-70' : ''
                            }`}
                          >
                            <Utensils className="w-7 h-7" />
                          </div>
                        )}

                        <div className="-mt-4 relative z-10">
                          {!isAvailable ? (
                            <span className="min-h-[34px] px-3 py-1 rounded-xl bg-neutral-100 border border-neutral-200 text-neutral-500 text-[11px] font-bold inline-flex items-center justify-center shadow-sm">
                              Sold Out
                            </span>
                          ) : !restaurant.is_open ? (
                            <span className="min-h-[34px] px-3 py-1 rounded-xl bg-neutral-100 border border-neutral-200 text-neutral-400 text-[11px] font-bold inline-flex items-center justify-center shadow-sm">
                              Closed
                            </span>
                          ) : qty === 0 ? (
                            <button
                              type="button"
                              onClick={() => onAddItem(item)}
                              className="min-h-[36px] min-w-[84px] px-3 rounded-xl bg-white border border-[#E23744]/40 text-[#E23744] text-xs font-extrabold uppercase shadow-md active:scale-95 transition-transform flex items-center justify-center"
                            >
                              ADD +
                            </button>
                          ) : (
                            <div className="min-h-[36px] min-w-[84px] rounded-xl bg-[#E23744] text-white shadow-md flex items-center justify-between px-1.5">
                              <button
                                type="button"
                                onClick={() => onDecrementItem(item.id)}
                                aria-label="Remove one"
                                className="w-7 h-8 flex items-center justify-center active:scale-90"
                              >
                                <Minus className="w-3.5 h-3.5 stroke-[2.5]" />
                              </button>
                              <span className="text-xs font-extrabold tabular-nums">
                                {qty}
                              </span>
                              <button
                                type="button"
                                onClick={() => onAddItem(item)}
                                aria-label="Add one more"
                                className="w-7 h-8 flex items-center justify-center active:scale-90"
                              >
                                <Plus className="w-3.5 h-3.5 stroke-[2.5]" />
                              </button>
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
                        </div>
                      </div>
                    </div>
                  </section>
                );
              })}
            </div>
          </>
        )}
      </div>

      {/* Category Jump Floating Black Pill Button */}
      {sections.length > 0 && (
        <div
          className={`fixed left-0 right-0 mx-auto w-full max-w-[430px] px-4 pointer-events-none z-30 transition-all duration-200 ease-out ${
            (isCartBarVisible ?? hasCartItems) ? 'bottom-[136px]' : 'bottom-[80px]'
          }`}
        >
          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => setShowCategoryPopup(true)}
              className="pointer-events-auto min-h-[44px] px-4 py-2 rounded-full bg-[#1C1C1C] text-white text-xs font-bold shadow-xl flex items-center gap-2 active:scale-95 transition-transform"
            >
              <Utensils className="w-3.5 h-3.5 text-[#FF5200]" />
              <span>Menu</span>
            </button>
          </div>
        </div>
      )}

      {/* Zomato-Style Category Jump Popup */}
      {showCategoryPopup && (
        <div
          className="fixed inset-0 z-[60] flex items-end justify-center bg-black/45 backdrop-blur-[1px]"
          onClick={() => setShowCategoryPopup(false)}
        >
          <div
            className="w-full max-w-[430px] p-4 pb-24"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="ml-auto w-72 rounded-2xl bg-[#1C1C1C] text-white p-4 shadow-2xl space-y-1 animate-sheet-up">
              <div className="flex items-center justify-between pb-2 border-b border-white/10">
                <span className="font-display text-sm font-bold">Jump to Menu</span>
                <button
                  type="button"
                  onClick={() => setShowCategoryPopup(false)}
                  aria-label="Close menu popup"
                  className="w-8 h-8 rounded-full flex items-center justify-center text-neutral-400 hover:text-white"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              {sections.map((sec) => (
                <button
                  key={sec.title}
                  type="button"
                  onClick={() => scrollToCategory(sec.title)}
                  className="w-full min-h-[42px] px-2 rounded-xl flex items-center justify-between text-left hover:bg-white/10 transition-colors"
                >
                  <span className="text-sm font-medium">{sec.title}</span>
                  <span className="text-xs font-bold text-neutral-400 tabular-nums">
                    {sec.items.length}
                  </span>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
