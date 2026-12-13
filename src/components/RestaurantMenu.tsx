import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  BadgePercent,
  Check,
  ChevronDown,
  Clock,
  Flame,
  Info,
  MapPin,
  Mic,
  Minus,
  Plus,
  Search,
  Share2,
  Sparkles,
  Star,
  Tag,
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
const CATEGORY_ORDER = [
  'Veg Main Course',
  'Non Veg Main Course',
  'Starters',
  'Main Course',
  'Breads',
  'Rice & Biryani',
  'Beverages',
  'Desserts',
];

function getInitials(name: string): string {
  const words = String(name || 'BB')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (words.length === 0) return 'BB';
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return `${words[0][0]}${words[1][0]}`.toUpperCase();
}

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
  const [dietFilter, setDietFilter] = useState<'all' | 'veg' | 'nonveg'>('all');
  const [eatRightOnly, setEatRightOnly] = useState(false);
  const [ratings4Plus, setRatings4Plus] = useState(false);
  const [lowerPricesOnly, setLowerPricesOnly] = useState(false);
  const [showSearchHeader, setShowSearchHeader] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [showCategoryPopup, setShowCategoryPopup] = useState(false);
  const [showInfoSheet, setShowInfoSheet] = useState(false);
  const [copiedShare, setCopiedShare] = useState(false);
  const [showStickyTitle, setShowStickyTitle] = useState(false);
  const [expandedDescriptions, setExpandedDescriptions] = useState<Record<string, boolean>>({});
  const [openCategories, setOpenCategories] = useState<Record<string, boolean>>({});
  const [valueSectionOpen, setValueSectionOpen] = useState(true);
  const [isListeningVoice, setIsListeningVoice] = useState(false);
  const [logoError, setLogoError] = useState(false);
  const [offerIndex, setOfferIndex] = useState(0);

  const sectionRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const inlineSearchInputRef = useRef<HTMLInputElement | null>(null);

  const isSearching = searchQuery.trim().length > 0;

  // Reset filters & UI state whenever switching restaurants
  useEffect(() => {
    setDietFilter('all');
    setEatRightOnly(false);
    setRatings4Plus(false);
    setLowerPricesOnly(false);
    setShowSearchHeader(false);
    setSearchQuery('');
    setShowCategoryPopup(false);
    setShowInfoSheet(false);
    setOpenCategories({});
    setValueSectionOpen(true);
    setLogoError(false);
    setOfferIndex(0);
  }, [restaurant.id]);

  useEffect(() => {
    const onScroll = () => {
      setShowStickyTitle(window.scrollY > 130);
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  const offersList = useMemo(() => {
    const list: { title: string; subtitle: string }[] = [];
    if (restaurant.offer_text) {
      list.push({
        title: restaurant.offer_text,
        subtitle: 'Applied directly on restaurant menu',
      });
    }
    list.push({
      title: '10%–30% lower prices vs other apps',
      subtitle: 'Direct Bathinda kitchen pricing · No hidden markups',
    });
    list.push({
      title: `Min order ₹${restaurant.min_order || 99} · Fast delivery`,
      subtitle: `Fresh from ${restaurant.locality} in ${restaurant.delivery_time}`,
    });
    return list;
  }, [restaurant.offer_text, restaurant.min_order, restaurant.locality, restaurant.delivery_time]);

  useEffect(() => {
    if (offersList.length <= 1) return;
    const id = window.setInterval(() => {
      setOfferIndex((prev) => (prev + 1) % offersList.length);
    }, 4500);
    return () => window.clearInterval(id);
  }, [offersList.length]);

  const getQty = (itemId: string) =>
    cart.find((c) => c.item.id === itemId)?.quantity || 0;

  const hasAnyRecommended = useMemo(
    () => items.some((item) => Boolean(item.is_recommended) || (item.order_count ?? 0) > 0),
    [items]
  );

  const baseFilteredItems = useMemo(() => {
    return items.filter((item) => {
      if (dietFilter === 'veg' && !item.is_veg) return false;
      if (dietFilter === 'nonveg' && item.is_veg) return false;
      if (eatRightOnly && !item.is_veg && !item.is_recommended) return false;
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
        const hasDiscount =
          item.discount_price != null &&
          item.discount_price > 0 &&
          item.discount_price < item.price;
        if (percentLower < 10 && !hasDiscount) return false;
      }
      return true;
    });
  }, [
    items,
    dietFilter,
    eatRightOnly,
    ratings4Plus,
    lowerPricesOnly,
    hasAnyRecommended,
    restaurant.rating,
  ]);

  // Top Picks horizontal 2-card showcase
  const topPicks = useMemo(() => {
    const withPhotos = baseFilteredItems.filter((item) =>
      Boolean(item.image || item.image_url)
    );
    const pool = withPhotos.length >= 2 ? withPhotos : baseFilteredItems;
    return [...pool]
      .sort((a, b) => {
        const countDiff = (b.order_count ?? 0) - (a.order_count ?? 0);
        if (countDiff !== 0) return countDiff;
        if (Boolean(a.is_recommended) !== Boolean(b.is_recommended)) {
          return a.is_recommended ? -1 : 1;
        }
        return getItemSellingPrice(a) - getItemSellingPrice(b);
      })
      .slice(0, 6);
  }, [baseFilteredItems]);

  // Value / Budget deals showcase (budget <= ₹199 or explicitly discounted items)
  const valueDeals = useMemo(() => {
    const candidates = baseFilteredItems.filter((item) => {
      const selling = getItemSellingPrice(item);
      const hasDiscount =
        item.discount_price != null &&
        item.discount_price > 0 &&
        item.discount_price < item.price;
      return hasDiscount || selling <= 199;
    });
    return candidates
      .sort((a, b) => getItemSellingPrice(a) - getItemSellingPrice(b))
      .slice(0, 6);
  }, [baseFilteredItems]);

  // Categorized accordion sections
  const sections = useMemo(() => {
    const result: { title: string; items: MenuItem[] }[] = [];

    const topBestsellers = baseFilteredItems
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
    baseFilteredItems.forEach((item) => {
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
  }, [baseFilteredItems]);

  // Swiggy-style in-restaurant search ranking (Direct match + Related to your search)
  const inRestaurantSearchResults = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) {
      return { directMatches: [] as MenuItem[], relatedMatches: [] as MenuItem[] };
    }

    const escapedQ = q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const wholeWordRegex = new RegExp(`\\b${escapedQ}\\b`, 'i');
    const tokens = q.split(/\s+/).filter((t) => t.length >= 2);

    const directScored: { item: MenuItem; score: number }[] = [];
    const secondaryScored: { item: MenuItem; score: number }[] = [];
    const matchedIds = new Set<string>();

    for (const item of baseFilteredItems) {
      const nameLower = String(item.name || '').toLowerCase();
      const descLower = String(item.description || '').toLowerCase();
      const catLower = String(item.category || '').toLowerCase();
      const popularityBoost =
        Math.min(20, (item.order_count ?? 0) * 0.5) + (item.is_recommended ? 5 : 0);

      if (nameLower.includes(q)) {
        let score = 100 + popularityBoost;
        if (nameLower === q) score += 80;
        else if (nameLower.startsWith(q)) score += 45;
        else if (wholeWordRegex.test(nameLower)) score += 25;
        directScored.push({ item, score });
        matchedIds.add(item.id);
        continue;
      }

      const fullHaystack = `${nameLower} ${descLower} ${catLower}`;
      const hasWholePhraseInDetails = descLower.includes(q) || catLower.includes(q);
      const tokenMatches = tokens.filter((tok) => fullHaystack.includes(tok)).length;

      if (hasWholePhraseInDetails || tokenMatches > 0) {
        const score =
          (hasWholePhraseInDetails ? 40 : 0) + tokenMatches * 15 + popularityBoost;
        secondaryScored.push({ item, score });
        matchedIds.add(item.id);
      }
    }

    directScored.sort((a, b) => b.score - a.score || a.item.name.localeCompare(b.item.name));
    secondaryScored.sort((a, b) => b.score - a.score || a.item.name.localeCompare(b.item.name));

    const primaryCount = directScored.length > 1 ? 1 : directScored.length;
    const directMatches = directScored.slice(0, primaryCount).map((entry) => entry.item);
    const overflowDirect = directScored.slice(primaryCount).map((entry) => entry.item);

    const topCategorySet = new Set(
      directMatches.map((m) => String(m.category || '').toLowerCase()).filter(Boolean)
    );
    const sameCategoryRelated =
      directMatches.length > 0
        ? baseFilteredItems
            .filter(
              (item) =>
                !matchedIds.has(item.id) &&
                topCategorySet.has(String(item.category || '').toLowerCase())
            )
            .sort((a, b) => (b.order_count ?? 0) - (a.order_count ?? 0))
            .slice(0, 4)
        : [];

    const relatedMatches = [
      ...overflowDirect,
      ...secondaryScored.map((entry) => entry.item),
      ...sameCategoryRelated,
    ];

    return { directMatches, relatedMatches };
  }, [baseFilteredItems, searchQuery]);

  const quickSearchKeywords = useMemo(() => {
    const candidates = [
      'Paneer',
      'Chicken',
      'Biryani',
      'Thali',
      'Pizza',
      'Burger',
      'Momos',
      'Dal',
      'Naan',
      'Tikka',
    ];
    const matched = candidates.filter((kw) => {
      const lower = kw.toLowerCase();
      return items.some(
        (item) =>
          item.name.toLowerCase().includes(lower) ||
          item.category.toLowerCase().includes(lower)
      );
    });
    if (matched.length >= 3) return matched.slice(0, 6);
    const fallbackCats = Array.from(
      new Set(
        items
          .map((item) => item.category.trim())
          .filter((cat) => cat && cat.toLowerCase() !== 'recommended')
      )
    );
    return [...matched, ...fallbackCats].slice(0, 6);
  }, [items]);

  // Register dynamic Supabase categories as open (true) by default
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

  const handleVoiceSearch = () => {
    triggerHaptic(12);
    type SpeechRecognitionCtor = new () => {
      lang: string;
      interimResults: boolean;
      maxAlternatives: number;
      onresult: ((event: { results?: ArrayLike<ArrayLike<{ transcript?: string }>> }) => void) | null;
      onerror: (() => void) | null;
      onend: (() => void) | null;
      start: () => void;
    };
    const win = window as unknown as {
      SpeechRecognition?: SpeechRecognitionCtor;
      webkitSpeechRecognition?: SpeechRecognitionCtor;
    };
    const Recognition = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!Recognition) {
      (searchInputRef.current || inlineSearchInputRef.current)?.focus();
      return;
    }
    try {
      const recognition = new Recognition();
      recognition.lang = 'en-IN';
      recognition.interimResults = false;
      recognition.maxAlternatives = 1;
      setIsListeningVoice(true);
      recognition.onresult = (event) => {
        const transcript = event.results?.[0]?.[0]?.transcript?.trim();
        if (transcript) {
          setSearchQuery(transcript);
        }
      };
      recognition.onerror = () => setIsListeningVoice(false);
      recognition.onend = () => setIsListeningVoice(false);
      recognition.start();
    } catch {
      setIsListeningVoice(false);
      (searchInputRef.current || inlineSearchInputRef.current)?.focus();
    }
  };

  const handleShareRestaurant = async () => {
    triggerHaptic(10);
    const shareText = `Order direct from ${restaurant.name} (${restaurant.locality}) on BathindaBite — lower local prices!`;
    if (navigator.share) {
      try {
        await navigator.share({
          title: `${restaurant.name} · BathindaBite`,
          text: shareText,
          url: window.location.href,
        });
        return;
      } catch {
        // user cancelled or unsupported
      }
    }
    try {
      await navigator.clipboard.writeText(shareText);
      setCopiedShare(true);
      window.setTimeout(() => setCopiedShare(false), 2000);
    } catch {
      setShowInfoSheet(true);
    }
  };

  const resetAllFilters = () => {
    setDietFilter('all');
    setEatRightOnly(false);
    setRatings4Plus(false);
    setLowerPricesOnly(false);
    setSearchQuery('');
  };

  const renderAddControl = (item: MenuItem, compact = false) => {
    const qty = getQty(item.id);
    const isAvailable = item.is_available !== false && item.in_stock !== false;

    if (!isAvailable) {
      return (
        <span
          className={`${
            compact ? 'min-h-[30px] px-2.5 text-[10px]' : 'min-h-[34px] px-3 text-[11px]'
          } rounded-xl bg-neutral-100 border border-neutral-200 text-neutral-500 font-bold inline-flex items-center justify-center shadow-xs whitespace-nowrap`}
        >
          Out of stock
        </span>
      );
    }

    if (!restaurant.is_open) {
      return (
        <span
          className={`${
            compact ? 'min-h-[30px] px-2.5 text-[10px]' : 'min-h-[34px] px-3 text-[11px]'
          } rounded-xl bg-neutral-100 border border-neutral-200 text-neutral-400 font-bold inline-flex items-center justify-center shadow-xs`}
        >
          Closed
        </span>
      );
    }

    if (qty === 0) {
      return (
        <button
          type="button"
          onClick={() => onAddItem(item)}
          className={`${
            compact ? 'min-h-[32px] min-w-[74px] px-3 text-xs' : 'min-h-[36px] min-w-[88px] px-4 text-xs'
          } rounded-xl bg-white border border-neutral-200 text-[#1BA672] font-extrabold uppercase shadow-md active:scale-95 transition-transform flex items-center justify-center`}
        >
          ADD
        </button>
      );
    }

    return (
      <div
        className={`${
          compact ? 'min-h-[32px] min-w-[78px]' : 'min-h-[36px] min-w-[88px]'
        } rounded-xl bg-[#1BA672] text-white shadow-md flex items-center justify-between px-1.5`}
      >
        <button
          type="button"
          onClick={() => onDecrementItem(item.id)}
          aria-label="Remove one"
          className="w-7 h-7 flex items-center justify-center active:scale-90"
        >
          <Minus className="w-3.5 h-3.5 stroke-[2.5]" />
        </button>
        <span className="text-xs font-extrabold tabular-nums">{qty}</span>
        <button
          type="button"
          onClick={() => onAddItem(item)}
          aria-label="Add one more"
          className="w-7 h-7 flex items-center justify-center active:scale-90"
        >
          <Plus className="w-3.5 h-3.5 stroke-[2.5]" />
        </button>
      </div>
    );
  };

  const renderDishRowCard = (
    item: MenuItem,
    keyPrefix: string,
    options?: { showBestsellerBadge?: boolean }
  ) => {
    const isExpanded = Boolean(expandedDescriptions[item.id]);
    const isAvailable = item.is_available !== false && item.in_stock !== false;
    const canOrder = restaurant.is_open && isAvailable;
    const sellingPrice = getItemSellingPrice(item);
    const { otherMin } = getMenuItemPriceMetrics(item);
    const dishImage = item.image || item.image_url;
    const hasRestaurantDiscount =
      item.discount_price != null &&
      item.discount_price > 0 &&
      item.discount_price < item.price;

    return (
      <div
        key={`${keyPrefix}-${item.id}`}
        className="py-4 first:pt-1 last:pb-1 flex items-start justify-between gap-4"
      >
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex items-center gap-2 flex-wrap">
            <VegBadge isVeg={item.is_veg} />
            {(options?.showBestsellerBadge ||
              item.is_recommended ||
              (item.order_count ?? 0) > 0) && (
              <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-gradient-to-r from-[#FF6B35] to-[#E23744] text-white text-[10px] font-extrabold tracking-wide uppercase">
                <Flame className="w-2.5 h-2.5 fill-current" />
                Bestseller
              </span>
            )}
            {!isAvailable && (
              <span className="px-1.5 py-0.5 rounded bg-neutral-100 text-neutral-500 text-[10px] font-bold">
                Out of stock
              </span>
            )}
          </div>

          <h3
            className={`font-display text-[15px] font-bold leading-snug pt-0.5 ${
              isAvailable ? 'text-[#1C1C1C]' : 'text-neutral-400'
            }`}
          >
            {item.name}
          </h3>

          <div className="space-y-0.5">
            <div className="flex items-center gap-1.5 flex-wrap">
              {hasRestaurantDiscount ? (
                <>
                  <span className="text-xs font-medium text-neutral-400 line-through tabular-nums">
                    ₹{item.price}
                  </span>
                  <span className="px-1.5 py-0.5 rounded bg-[#FDE047] text-[#1C1C1C] text-xs font-extrabold tabular-nums">
                    ₹{sellingPrice}
                  </span>
                </>
              ) : (
                <>
                  <span className="text-sm font-extrabold text-[#1C1C1C] tabular-nums">
                    ₹{sellingPrice}
                  </span>
                  {otherMin > sellingPrice && (
                    <span className="text-xs font-medium text-neutral-400 line-through tabular-nums">
                      ₹{otherMin}
                    </span>
                  )}
                </>
              )}
            </div>
            <PriceComparisonLine item={item} />
          </div>

          {typeof item.rating === 'number' && item.rating > 0 && (
            <div className="flex items-center gap-1 text-xs font-bold text-[#1BA672] pt-0.5 tabular-nums">
              <Star className="w-3 h-3 fill-[#1BA672]" />
              <span>{item.rating.toFixed(1)}</span>
            </div>
          )}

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
                  {isExpanded ? 'Show less' : '... more'}
                </button>
              )}
            </div>
          )}
        </div>

        <div className="shrink-0 flex flex-col items-center pb-3 relative">
          {dishImage ? (
            <img
              src={dishImage}
              alt={item.name}
              loading="lazy"
              decoding="async"
              referrerPolicy="no-referrer"
              className={`w-[104px] h-[104px] rounded-2xl object-cover shadow-xs bg-neutral-100 ${
                !canOrder ? 'grayscale opacity-65' : ''
              }`}
            />
          ) : (
            <div
              className={`w-[104px] h-[104px] rounded-2xl bg-neutral-100 border border-neutral-200/70 flex items-center justify-center text-neutral-400 shadow-xs ${
                !canOrder ? 'grayscale opacity-65' : ''
              }`}
            >
              <Utensils className="w-7 h-7" />
            </div>
          )}

          <div className="-mt-4 relative z-10">{renderAddControl(item)}</div>
        </div>
      </div>
    );
  };

  const logoSrc = !logoError ? restaurant.logo_url || restaurant.image_url : '';
  const activeOffer = offersList[offerIndex % offersList.length];

  return (
    <div className="min-h-screen bg-[#F4F5F7] pb-40 relative">
      {/* Top Header Bar: Dark/tinted when over hero backdrop, clean white when searching */}
      {showSearchHeader ? (
        <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-md border-b border-neutral-200/80 px-3 py-2.5">
          <div className="space-y-2 pb-0.5">
            <p className="px-1 text-[11px] font-medium text-neutral-500 truncate">
              Searching in:{' '}
              <span className="font-bold text-[#1C1C1C]">
                {restaurant.name} (BathindaBite)
              </span>
            </p>
            <div className="flex items-center rounded-2xl bg-[#F4F5F7] border border-neutral-200/90 pl-1.5 pr-1.5 min-h-[46px] shadow-xs focus-within:border-[#FF5200]/60 focus-within:bg-white transition-colors">
              <button
                type="button"
                onClick={() => {
                  triggerHaptic(10);
                  setShowSearchHeader(false);
                  setSearchQuery('');
                }}
                aria-label="Exit menu search"
                className="w-9 h-9 rounded-full flex items-center justify-center text-[#1C1C1C] hover:bg-neutral-200/60 shrink-0 active:scale-95 transition-transform"
              >
                <ArrowLeft className="w-4 h-4" />
              </button>
              <input
                ref={searchInputRef}
                type="text"
                autoFocus
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={
                  isListeningVoice
                    ? 'Listening for dish name...'
                    : `Search dishes in ${restaurant.name}...`
                }
                className="w-full bg-transparent px-2 py-1.5 text-sm font-semibold text-[#1C1C1C] placeholder:font-normal placeholder:text-neutral-400 focus:outline-none"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    searchInputRef.current?.focus();
                  }}
                  aria-label="Clear search text"
                  className="w-8 h-8 rounded-full flex items-center justify-center text-neutral-500 hover:text-[#1C1C1C] shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
              <div className="w-px h-5 bg-neutral-300/80 mx-1 shrink-0" />
              <button
                type="button"
                onClick={handleVoiceSearch}
                aria-label="Voice search menu"
                className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 transition-transform active:scale-95 ${
                  isListeningVoice
                    ? 'bg-[#E23744] text-white animate-pulse'
                    : 'bg-[#FF5200] text-white hover:bg-[#E64A00]'
                }`}
              >
                <Mic className="w-4 h-4" />
              </button>
            </div>
          </div>
        </header>
      ) : (
        <header
          className={`sticky top-0 z-30 px-3 py-2 transition-colors duration-200 ${
            showStickyTitle
              ? 'bg-white/95 backdrop-blur-md border-b border-neutral-200/80 text-[#1C1C1C] shadow-xs'
              : 'bg-[#171A24] text-white'
          }`}
        >
          <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2">
            {/* Left: Back Button */}
            <div className="flex items-center justify-start">
              <button
                type="button"
                onClick={onBack}
                aria-label="Back to restaurants"
                className={`w-10 h-10 rounded-full flex items-center justify-center shrink-0 active:scale-95 transition-transform ${
                  showStickyTitle
                    ? 'bg-neutral-100 text-[#1C1C1C] hover:bg-neutral-200'
                    : 'bg-white/10 text-white hover:bg-white/20'
                }`}
              >
                <ArrowLeft className="w-5 h-5" />
              </button>
            </div>

            {/* Center: Small Restaurant Logo / Initials Badge */}
            <div className="flex items-center justify-center gap-2 min-w-0">
              <div
                className={`w-9 h-9 rounded-full overflow-hidden flex items-center justify-center shrink-0 border shadow-xs ${
                  showStickyTitle
                    ? 'border-neutral-200 bg-[#FF5200]/10 text-[#FF5200]'
                    : 'border-white/25 bg-white/15 text-white'
                }`}
              >
                {logoSrc ? (
                  <img
                    src={logoSrc}
                    alt={restaurant.name}
                    onError={() => setLogoError(true)}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <span className="font-display text-xs font-extrabold tracking-tight">
                    {getInitials(restaurant.name)}
                  </span>
                )}
              </div>
              {showStickyTitle && (
                <p className="font-display text-sm font-extrabold text-[#1C1C1C] truncate max-w-[155px]">
                  {restaurant.name}
                </p>
              )}
            </div>

            {/* Right: Search + Share / Info Action Icons */}
            <div className="flex items-center justify-end gap-1.5">
              <button
                type="button"
                onClick={() => {
                  triggerHaptic(10);
                  setShowSearchHeader(true);
                }}
                aria-label="Search inside menu"
                className={`w-9 h-9 rounded-full flex items-center justify-center active:scale-95 transition-transform ${
                  showStickyTitle
                    ? 'bg-neutral-100 text-[#1C1C1C] hover:bg-neutral-200'
                    : 'bg-white/10 text-white hover:bg-white/20'
                }`}
              >
                <Search className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={handleShareRestaurant}
                aria-label="Share restaurant"
                className={`w-9 h-9 rounded-full flex items-center justify-center active:scale-95 transition-transform ${
                  showStickyTitle
                    ? 'bg-neutral-100 text-[#1C1C1C] hover:bg-neutral-200'
                    : 'bg-white/10 text-white hover:bg-white/20'
                }`}
              >
                {copiedShare ? (
                  <Check className="w-4 h-4 text-[#22C55E]" />
                ) : (
                  <Share2 className="w-4 h-4" />
                )}
              </button>
              <button
                type="button"
                onClick={() => {
                  triggerHaptic(10);
                  setShowInfoSheet(true);
                }}
                aria-label="Restaurant information"
                className={`w-9 h-9 rounded-full flex items-center justify-center active:scale-95 transition-transform ${
                  showStickyTitle
                    ? 'bg-neutral-100 text-[#1C1C1C] hover:bg-neutral-200'
                    : 'bg-white/10 text-white hover:bg-white/20'
                }`}
              >
                <Info className="w-4 h-4" />
              </button>
            </div>
          </div>
        </header>
      )}

      {/* Dark/Tinted Backdrop + Floating Swiggy-Style Rounded Restaurant Info Card (radius 20px) */}
      {!showSearchHeader && (
        <div className="relative bg-gradient-to-b from-[#171A24] via-[#222636] to-[#F4F5F7] px-4 pt-2 pb-4">
          <div className="rounded-[20px] bg-white shadow-lg border border-black/5 p-4 space-y-3">
            {/* Top Tag / Specialty Badge */}
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#FFF7ED] border border-[#FF5200]/25 text-[#EA580C] text-[10px] font-extrabold uppercase tracking-wider">
                  <Sparkles className="w-2.5 h-2.5" />
                  Direct Price
                </span>
                {restaurant.is_pure_veg ? (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#ECFDF5] border border-[#1BA672]/25 text-[#1BA672] text-[10px] font-extrabold uppercase tracking-wider">
                    Pure Veg
                  </span>
                ) : restaurant.cuisines[0] ? (
                  <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-neutral-100 text-neutral-600 text-[10px] font-bold uppercase tracking-wider">
                    {restaurant.cuisines[0]}
                  </span>
                ) : null}
              </div>
              {!restaurant.is_open && (
                <span className="px-2 py-0.5 rounded-md bg-[#E23744]/10 text-[#E23744] text-[10px] font-extrabold uppercase">
                  Closed
                </span>
              )}
            </div>

            {/* Name + Delivery Time & Locality + Right-Aligned Green Rating Pill */}
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0 flex-1 space-y-1">
                <h1 className="font-display text-[22px] font-extrabold text-[#1C1C1C] leading-tight tracking-tight">
                  {restaurant.name}
                </h1>
                <div className="flex items-center gap-1.5 text-xs font-bold text-[#1C1C1C] flex-wrap">
                  <span className="inline-flex items-center gap-1 tabular-nums">
                    <Clock className="w-3.5 h-3.5 text-[#1BA672]" />
                    {restaurant.delivery_time}
                  </span>
                  <span className="text-neutral-300">•</span>
                  <span className="inline-flex items-center gap-1 text-neutral-600 font-semibold">
                    <MapPin className="w-3.5 h-3.5 text-[#E23744] shrink-0" />
                    <span className="truncate">{restaurant.locality}</span>
                  </span>
                </div>
                {restaurant.cuisines.length > 0 && (
                  <p className="text-xs text-neutral-500 truncate">
                    {restaurant.cuisines.join(', ')}
                  </p>
                )}
              </div>

              <div className="shrink-0 flex flex-col items-center">
                <div className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-[#1BA672] text-white text-sm font-extrabold tabular-nums shadow-xs">
                  <span>{restaurant.rating.toFixed(1)}</span>
                  <Star className="w-3.5 h-3.5 fill-white" />
                </div>
                <span className="text-[10px] font-semibold text-neutral-400 mt-1 whitespace-nowrap">
                  {restaurant.rating_count
                    ? `${restaurant.rating_count} ratings`
                    : 'Bathinda Verified'}
                </span>
              </div>
            </div>

            {!restaurant.is_open && (
              <div className="rounded-xl bg-[#E23744]/10 border border-[#E23744]/20 px-3 py-2 text-xs font-semibold text-[#E23744]">
                This kitchen is currently closed and not accepting orders right now.
              </div>
            )}

            {/* Bottom Offer Strip Inside Card with Indicator Dots */}
            {activeOffer && (
              <div className="pt-2.5 border-t border-dashed border-neutral-200 flex items-center justify-between gap-3">
                <button
                  type="button"
                  onClick={() => setOfferIndex((prev) => (prev + 1) % offersList.length)}
                  className="flex items-center gap-2.5 min-w-0 flex-1 text-left"
                >
                  <span className="w-8 h-8 rounded-full bg-[#FF5200]/10 text-[#FF5200] flex items-center justify-center shrink-0">
                    <BadgePercent className="w-4 h-4" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-extrabold text-[#1C1C1C] truncate">
                      {activeOffer.title}
                    </p>
                    <p className="text-[11px] font-medium text-neutral-500 truncate">
                      {activeOffer.subtitle}
                    </p>
                  </div>
                </button>
                {offersList.length > 1 && (
                  <div className="flex items-center gap-1 shrink-0" aria-label="Offer indicator">
                    {offersList.map((_, idx) => (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => setOfferIndex(idx)}
                        aria-label={`View offer ${idx + 1}`}
                        className={`h-1.5 rounded-full transition-all ${
                          idx === offerIndex % offersList.length
                            ? 'w-4 bg-[#FF5200]'
                            : 'w-1.5 bg-neutral-300'
                        }`}
                      />
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Search & Filter Row */}
      <div className="bg-[#F4F5F7] pt-2 pb-2.5 space-y-2.5 border-b border-neutral-200/70">
        {!showSearchHeader && (
          <div className="px-4">
            <div className="flex items-center rounded-2xl bg-white border border-neutral-200/90 pl-3.5 pr-1.5 min-h-[44px] shadow-xs focus-within:border-[#FF5200]/60 transition-colors">
              <Search className="w-4 h-4 text-neutral-400 shrink-0" />
              <input
                ref={inlineSearchInputRef}
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={`Search for dishes in ${restaurant.name}`}
                className="w-full bg-transparent px-2.5 py-1.5 text-sm font-medium text-[#1C1C1C] placeholder:text-neutral-400 focus:outline-none"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    inlineSearchInputRef.current?.focus();
                  }}
                  aria-label="Clear dish search"
                  className="w-8 h-8 rounded-full flex items-center justify-center text-neutral-400 hover:text-[#1C1C1C] shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
              <div className="w-px h-5 bg-neutral-200 mx-1 shrink-0" />
              <button
                type="button"
                onClick={handleVoiceSearch}
                aria-label="Voice search dishes"
                className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 transition-transform active:scale-95 ${
                  isListeningVoice
                    ? 'bg-[#E23744] text-white animate-pulse'
                    : 'text-[#FF5200] hover:bg-[#FF5200]/10'
                }`}
              >
                <Mic className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}

        {/* Quick-tap search suggestions when search header is open & empty */}
        {showSearchHeader && !isSearching && quickSearchKeywords.length > 0 && (
          <div className="px-4">
            <p className="text-[11px] font-bold uppercase tracking-wider text-neutral-400 mb-1.5">
              Popular searches in {restaurant.name}
            </p>
            <div className="flex items-center gap-2 overflow-x-auto no-scrollbar">
              {quickSearchKeywords.map((kw) => (
                <button
                  key={kw}
                  type="button"
                  onClick={() => {
                    triggerHaptic(8);
                    setSearchQuery(kw);
                  }}
                  className="min-h-[32px] px-3 py-1 rounded-full bg-white border border-neutral-200 text-xs font-semibold text-[#1C1C1C] whitespace-nowrap shrink-0 hover:bg-neutral-50 active:scale-95 transition-transform"
                >
                  {kw}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Horizontal Scrollable Pill Filters */}
        <div className="flex items-center gap-2 overflow-x-auto no-scrollbar px-4">
          <button
            type="button"
            onClick={() => {
              triggerHaptic(8);
              setDietFilter((prev) => (prev === 'veg' ? 'all' : 'veg'));
            }}
            className={`min-h-[36px] px-3 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap shrink-0 border transition-[transform,colors] active:scale-95 flex items-center gap-1.5 ${
              dietFilter === 'veg'
                ? 'bg-[#1BA672]/10 text-[#1BA672] border-[#1BA672] shadow-xs'
                : 'bg-white text-[#1C1C1C] border-neutral-200 hover:bg-neutral-50'
            }`}
          >
            <VegBadge isVeg={true} size="sm" />
            <span>Veg</span>
          </button>

          {!restaurant.is_pure_veg && (
            <button
              type="button"
              onClick={() => {
                triggerHaptic(8);
                setDietFilter((prev) => (prev === 'nonveg' ? 'all' : 'nonveg'));
              }}
              className={`min-h-[36px] px-3 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap shrink-0 border transition-[transform,colors] active:scale-95 flex items-center gap-1.5 ${
                dietFilter === 'nonveg'
                  ? 'bg-[#E23744]/10 text-[#E23744] border-[#E23744] shadow-xs'
                  : 'bg-white text-[#1C1C1C] border-neutral-200 hover:bg-neutral-50'
              }`}
            >
              <VegBadge isVeg={false} size="sm" />
              <span>Non-Veg</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              triggerHaptic(8);
              setEatRightOnly((prev) => !prev);
            }}
            className={`min-h-[36px] px-3.5 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap shrink-0 border transition-[transform,colors] active:scale-95 flex items-center gap-1 ${
              eatRightOnly
                ? 'bg-[#1BA672] text-white border-[#1BA672] shadow-xs'
                : 'bg-white text-[#1C1C1C] border-neutral-200 hover:bg-neutral-50'
            }`}
          >
            <span>{restaurant.is_pure_veg ? 'Pure Veg' : 'EatRight'}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              triggerHaptic(8);
              setRatings4Plus((prev) => !prev);
            }}
            className={`min-h-[36px] px-3.5 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap shrink-0 border transition-[transform,colors] active:scale-95 flex items-center gap-1 ${
              ratings4Plus
                ? 'bg-[#1C1C1C] text-white border-[#1C1C1C] shadow-xs'
                : 'bg-white text-[#1C1C1C] border-neutral-200 hover:bg-neutral-50'
            }`}
          >
            <span>Ratings 4.0+</span>
          </button>

          <button
            type="button"
            onClick={() => {
              triggerHaptic(8);
              setLowerPricesOnly((prev) => !prev);
            }}
            className={`min-h-[36px] px-3.5 py-1.5 rounded-full text-xs font-bold whitespace-nowrap shrink-0 border transition-[transform,colors] active:scale-95 flex items-center gap-1.5 ${
              lowerPricesOnly
                ? 'bg-[#D81B60] text-white border-[#D81B60] shadow-xs'
                : 'bg-[#FDF2F8] text-[#D81B60] border-[#D81B60]/25 hover:bg-[#FCE7F3]'
            }`}
          >
            <Tag className="w-3 h-3" />
            <span>10%–30% lower prices</span>
          </button>
        </div>
      </div>

      {/* Body Content: Loading / Error / Swiggy Search Results / Store Showcase + Categories */}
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
        ) : isSearching ? (
          inRestaurantSearchResults.directMatches.length === 0 &&
          inRestaurantSearchResults.relatedMatches.length === 0 ? (
            <div className="mx-4 mt-3 rounded-2xl bg-white p-8 text-center shadow-sm space-y-3">
              <p className="font-display font-bold text-[#1C1C1C]">
                No &ldquo;{searchQuery.trim()}&rdquo; dishes in {restaurant.name}
              </p>
              <p className="text-xs text-neutral-500">
                Try another dish name, ingredient, or reset active filters.
              </p>
              <button
                type="button"
                onClick={() => {
                  resetAllFilters();
                  (searchInputRef.current || inlineSearchInputRef.current)?.focus();
                }}
                className="min-h-[44px] px-5 py-2 rounded-xl bg-[#FF5200] text-white text-xs font-bold active:scale-95 transition-transform"
              >
                Clear Search & Filters
              </button>
            </div>
          ) : (
            <div className="bg-white shadow-xs">
              {inRestaurantSearchResults.directMatches.length > 0 && (
                <div className="px-4 divide-y divide-neutral-100">
                  {inRestaurantSearchResults.directMatches.map((item) =>
                    renderDishRowCard(item, 'search-direct')
                  )}
                </div>
              )}

              {inRestaurantSearchResults.relatedMatches.length > 0 && (
                <>
                  <div className="flex items-center gap-3 px-4 py-2.5 bg-[#F8F9FB] border-y border-neutral-200/70">
                    <div className="h-px flex-1 bg-neutral-200" />
                    <span className="text-[11px] font-bold tracking-[0.12em] uppercase text-neutral-500">
                      RELATED TO YOUR SEARCH
                    </span>
                    <div className="h-px flex-1 bg-neutral-200" />
                  </div>
                  <div className="px-4 divide-y divide-neutral-100">
                    {inRestaurantSearchResults.relatedMatches.map((item) =>
                      renderDishRowCard(item, 'search-related')
                    )}
                  </div>
                </>
              )}
            </div>
          )
        ) : sections.length === 0 ? (
          <div className="mx-4 mt-3 rounded-2xl bg-white p-8 text-center shadow-sm space-y-3">
            <p className="font-display font-bold text-[#1C1C1C]">No dishes match your filter</p>
            <p className="text-xs text-neutral-500">
              Try resetting your filters or clearing your search query.
            </p>
            <button
              type="button"
              onClick={resetAllFilters}
              className="min-h-[44px] px-5 py-2 rounded-xl bg-[#E23744] text-white text-xs font-bold"
            >
              Reset Filters
            </button>
          </div>
        ) : (
          <>
            {/* Visual Showcase 1: Horizontal Scrollable 2-Card Top Picks / Bestsellers */}
            {topPicks.length > 0 && (
              <section className="bg-white py-4 shadow-xs border-b border-neutral-100">
                <div className="px-4 mb-3 flex items-center justify-between">
                  <div>
                    <h2 className="font-display text-base font-extrabold text-[#1C1C1C]">
                      Top Picks
                    </h2>
                    <p className="text-[11px] font-medium text-neutral-500">
                      Most ordered dishes at {restaurant.name}
                    </p>
                  </div>
                  <span className="px-2 py-0.5 rounded-full bg-[#FFF7ED] text-[#EA580C] text-[10px] font-extrabold uppercase tracking-wide">
                    Popular
                  </span>
                </div>

                <div className="flex gap-3 overflow-x-auto no-scrollbar px-4 snap-x snap-mandatory">
                  {topPicks.map((item) => {
                    const isAvailable = item.is_available !== false && item.in_stock !== false;
                    const canOrder = restaurant.is_open && isAvailable;
                    const sellingPrice = getItemSellingPrice(item);
                    const { otherMin } = getMenuItemPriceMetrics(item);
                    const dishImage = item.image || item.image_url;
                    const higherComparePrice =
                      item.discount_price &&
                      item.discount_price > 0 &&
                      item.discount_price < item.price
                        ? item.price
                        : otherMin > sellingPrice
                          ? otherMin
                          : 0;

                    return (
                      <div
                        key={`top-pick-${item.id}`}
                        className="w-[184px] shrink-0 snap-start rounded-2xl border border-neutral-200/80 bg-white overflow-hidden shadow-xs flex flex-col justify-between"
                      >
                        <div>
                          <div className="relative h-[126px] w-full bg-neutral-100">
                            {dishImage ? (
                              <img
                                src={dishImage}
                                alt={item.name}
                                loading="lazy"
                                decoding="async"
                                referrerPolicy="no-referrer"
                                className={`w-full h-full object-cover rounded-t-[16px] ${
                                  !canOrder ? 'grayscale opacity-65' : ''
                                }`}
                              />
                            ) : (
                              <div className="w-full h-full flex items-center justify-center text-neutral-400">
                                <Utensils className="w-7 h-7" />
                              </div>
                            )}
                            <div className="absolute top-2 left-2 bg-white/95 rounded-md p-1 shadow-xs">
                              <VegBadge isVeg={item.is_veg} size="sm" />
                            </div>
                            {(item.is_recommended || (item.order_count ?? 0) > 0) && (
                              <span className="absolute bottom-2 left-2 px-1.5 py-0.5 rounded bg-black/75 backdrop-blur-xs text-white text-[9px] font-extrabold uppercase tracking-wide">
                                Bestseller
                              </span>
                            )}
                          </div>

                          <div className="p-2.5 pb-1">
                            <h3 className="font-display text-xs font-extrabold text-[#1C1C1C] line-clamp-2 min-h-[32px] leading-snug">
                              {item.name}
                            </h3>
                          </div>
                        </div>

                        <div className="px-2.5 pb-2.5 pt-1 flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            {higherComparePrice > sellingPrice && (
                              <p className="text-[10px] font-medium text-neutral-400 line-through tabular-nums leading-none">
                                ₹{higherComparePrice}
                              </p>
                            )}
                            <p className="text-sm font-extrabold text-[#1C1C1C] tabular-nums">
                              ₹{sellingPrice}
                            </p>
                          </div>
                          {renderAddControl(item, true)}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            )}

            {/* Visual Showcase 2: Collapsible Value / Budget Deals Section */}
            {valueDeals.length > 0 && (
              <section className="bg-white shadow-xs border-b border-neutral-100">
                <div className="px-4 py-3.5">
                  <button
                    type="button"
                    aria-expanded={valueSectionOpen}
                    onClick={() => {
                      triggerHaptic(10);
                      setValueSectionOpen((prev) => !prev);
                    }}
                    className="w-full rounded-2xl bg-gradient-to-r from-[#FFF7ED] via-[#FEF3C7] to-[#FFEDD5] border border-orange-200/80 px-3.5 py-3 flex items-center justify-between gap-3 text-left active:opacity-90 transition-opacity"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="w-8 h-8 rounded-xl bg-[#FF5200] text-white flex items-center justify-center shrink-0 shadow-xs">
                        <BadgePercent className="w-4 h-4" />
                      </span>
                      <div className="min-w-0">
                        <h2 className="font-display text-sm font-extrabold text-[#1C1C1C] truncate">
                          Value Store · Budget Deals ({valueDeals.length})
                        </h2>
                        <p className="text-[11px] font-semibold text-[#9A3412] truncate">
                          Direct local savings & pocket-friendly dishes
                        </p>
                      </div>
                    </div>
                    <ChevronDown
                      className={`w-5 h-5 text-[#9A3412] shrink-0 transition-transform duration-200 ${
                        valueSectionOpen ? 'rotate-180' : 'rotate-0'
                      }`}
                    />
                  </button>

                  <div
                    className={`grid transition-[grid-template-rows,opacity,margin] duration-200 ease-out ${
                      valueSectionOpen
                        ? 'grid-rows-[1fr] opacity-100 mt-3'
                        : 'grid-rows-[0fr] opacity-0 mt-0 pointer-events-none'
                    }`}
                  >
                    <div className="overflow-hidden">
                      <div className="flex gap-2.5 overflow-x-auto no-scrollbar pb-1">
                        {valueDeals.map((item) => {
                          const isAvailable =
                            item.is_available !== false && item.in_stock !== false;
                          const canOrder = restaurant.is_open && isAvailable;
                          const sellingPrice = getItemSellingPrice(item);
                          const { otherMin } = getMenuItemPriceMetrics(item);
                          const dishImage = item.image || item.image_url;
                          const higherComparePrice =
                            item.discount_price &&
                            item.discount_price > 0 &&
                            item.discount_price < item.price
                              ? item.price
                              : otherMin > sellingPrice
                                ? otherMin
                                : 0;

                          return (
                            <div
                              key={`value-deal-${item.id}`}
                              className="w-[160px] shrink-0 rounded-2xl border border-orange-100 bg-[#FFFDF9] p-2.5 flex flex-col justify-between gap-2 shadow-2xs"
                            >
                              <div className="space-y-1.5">
                                <div className="relative h-[92px] w-full rounded-[12px] overflow-hidden bg-neutral-100">
                                  {dishImage ? (
                                    <img
                                      src={dishImage}
                                      alt={item.name}
                                      loading="lazy"
                                      decoding="async"
                                      referrerPolicy="no-referrer"
                                      className={`w-full h-full object-cover ${
                                        !canOrder ? 'grayscale opacity-65' : ''
                                      }`}
                                    />
                                  ) : (
                                    <div className="w-full h-full flex items-center justify-center text-neutral-400">
                                      <Utensils className="w-6 h-6" />
                                    </div>
                                  )}
                                  <div className="absolute top-1.5 left-1.5 bg-white/95 rounded p-0.5 shadow-xs">
                                    <VegBadge isVeg={item.is_veg} size="sm" />
                                  </div>
                                </div>
                                <h3 className="font-display text-xs font-bold text-[#1C1C1C] line-clamp-2 leading-snug">
                                  {item.name}
                                </h3>
                              </div>

                              <div className="flex items-center justify-between gap-1.5">
                                <div>
                                  {higherComparePrice > sellingPrice && (
                                    <p className="text-[10px] text-neutral-400 line-through tabular-nums leading-none">
                                      ₹{higherComparePrice}
                                    </p>
                                  )}
                                  <p className="text-xs font-extrabold text-[#1C1C1C] tabular-nums">
                                    ₹{sellingPrice}
                                  </p>
                                </div>
                                {renderAddControl(item, true)}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                </div>
              </section>
            )}

            {/* Full Categorized Menu Accordions */}
            {sections.length > 1 && (
              <div className="bg-white px-4 py-2.5 shadow-xs flex items-center justify-between border-b border-neutral-100">
                <span className="text-xs font-semibold text-neutral-500 tabular-nums">
                  {sections.length} categories · {baseFilteredItems.length} items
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

            <div className="divide-y-[8px] divide-[#F0F1F4]">
              {sections.map((section) => {
                const isCategoryOpen = openCategories[section.title] !== false;
                const contentId = `menu-section-${section.title
                  .toLowerCase()
                  .replace(/[^a-z0-9]+/g, '-')}`;

                return (
                  <section
                    key={section.title}
                    ref={(el) => {
                      sectionRefs.current[section.title] = el as HTMLDivElement | null;
                    }}
                    className="bg-white px-4 py-3.5 shadow-xs"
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
                          {section.items.map((item) =>
                            renderDishRowCard(item, section.title, {
                              showBestsellerBadge: section.title === RECOMMENDED_SECTION_TITLE,
                            })
                          )}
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

      {/* Category Jump Floating Black Pill Button (sits right above floating dark cart pill) */}
      {!isSearching && sections.length > 0 && (
        <div
          className={`fixed left-0 right-0 mx-auto w-full max-w-[430px] px-4 pointer-events-none z-30 transition-all duration-200 ease-out ${
            (isCartBarVisible ?? hasCartItems) ? 'bottom-[136px]' : 'bottom-[80px]'
          }`}
        >
          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => setShowCategoryPopup(true)}
              className="pointer-events-auto min-h-[44px] px-4 py-2 rounded-full bg-[#1C1C1C] text-white text-xs font-bold shadow-xl flex items-center gap-2 border border-white/10 active:scale-95 transition-transform"
            >
              <Utensils className="w-3.5 h-3.5 text-[#FF5200]" />
              <span>Menu</span>
            </button>
          </div>
        </div>
      )}

      {/* Swiggy-Style Category Jump Modal */}
      {showCategoryPopup && (
        <div
          className="fixed inset-0 z-[60] flex items-end justify-center bg-black/45 backdrop-blur-[1px]"
          onClick={() => setShowCategoryPopup(false)}
        >
          <div
            className="w-full max-w-[430px] p-4 pb-24"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="ml-auto w-72 max-h-[65vh] overflow-y-auto rounded-2xl bg-[#1C1C1C] text-white p-4 shadow-2xl space-y-1 animate-sheet-up">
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
                  <span className="text-sm font-medium truncate pr-2">{sec.title}</span>
                  <span className="text-xs font-bold text-neutral-400 tabular-nums shrink-0">
                    {sec.items.length}
                  </span>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Restaurant Info Bottom Sheet */}
      {showInfoSheet && (
        <div
          className="fixed inset-0 z-[60] flex items-end justify-center bg-black/50 backdrop-blur-[1px]"
          onClick={() => setShowInfoSheet(false)}
        >
          <div
            className="w-full max-w-[430px] rounded-t-3xl bg-white p-5 pb-8 shadow-2xl space-y-4 animate-sheet-up"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="w-10 h-1.5 rounded-full bg-neutral-300 mx-auto" />
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="font-display text-lg font-extrabold text-[#1C1C1C]">
                  {restaurant.name}
                </h3>
                <p className="text-xs text-neutral-500 mt-0.5">{restaurant.locality}, Bathinda</p>
              </div>
              <button
                type="button"
                onClick={() => setShowInfoSheet(false)}
                aria-label="Close restaurant details"
                className="w-8 h-8 rounded-full bg-neutral-100 flex items-center justify-center text-neutral-600"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {restaurant.description && (
              <p className="text-xs text-neutral-600 leading-relaxed">
                {restaurant.description}
              </p>
            )}

            <div className="grid grid-cols-2 gap-2.5 text-xs">
              <div className="rounded-xl bg-[#F4F5F7] p-3">
                <p className="text-neutral-500 font-medium">Delivery Time</p>
                <p className="font-bold text-[#1C1C1C] mt-0.5">{restaurant.delivery_time}</p>
              </div>
              <div className="rounded-xl bg-[#F4F5F7] p-3">
                <p className="text-neutral-500 font-medium">Minimum Order</p>
                <p className="font-bold text-[#1C1C1C] mt-0.5">₹{restaurant.min_order || 99}</p>
              </div>
              <div className="rounded-xl bg-[#F4F5F7] p-3">
                <p className="text-neutral-500 font-medium">Kitchen Rating</p>
                <p className="font-bold text-[#1BA672] mt-0.5">
                  {restaurant.rating.toFixed(1)} ★
                </p>
              </div>
              <div className="rounded-xl bg-[#F4F5F7] p-3">
                <p className="text-neutral-500 font-medium">Pricing Mode</p>
                <p className="font-bold text-[#EA580C] mt-0.5">Direct Kitchen Price</p>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
