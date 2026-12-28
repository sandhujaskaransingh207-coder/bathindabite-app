import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  BadgeCheck,
  BadgePercent,
  BookOpen,
  Check,
  ChevronDown,
  Clock,
  Flame,
  Heart,
  Mic,
  Minus,
  MoreVertical,
  Plus,
  Search,
  Share2,
  Star,
  UserPlus,
  Utensils,
  X,
} from 'lucide-react';
import { triggerHaptic } from '../lib/haptics';
import {
  getMsUntilNextBreakExpiry,
  getRestaurantAvailability,
} from '../lib/restaurantAvailability';
import { CartItem, MenuItem, Restaurant } from '../types';
import {
  getCustomerAppPrice,
  getItemSellingPrice,
  getMenuItemPriceMetrics,
  isCustomisablePortionItem,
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
  const [pureVegFilter, setPureVegFilter] = useState(false);
  const [ratings4Plus, setRatings4Plus] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [showCategoryPopup, setShowCategoryPopup] = useState(false);
  const [showInfoSheet, setShowInfoSheet] = useState(false);
  const [copiedShare, setCopiedShare] = useState(false);
  const [showStickyBar, setShowStickyBar] = useState(false);
  const [expandedDescriptions, setExpandedDescriptions] = useState<Record<string, boolean>>({});
  const [openCategories, setOpenCategories] = useState<Record<string, boolean>>({});
  const [valueSectionOpen, setValueSectionOpen] = useState(true);
  const [isListeningVoice, setIsListeningVoice] = useState(false);
  const [logoError, setLogoError] = useState(false);
  const [offerIndex, setOfferIndex] = useState(0);
  const [failedDishImages, setFailedDishImages] = useState<Record<string, boolean>>({});
  const [clockTick, setClockTick] = useState(() => Date.now());
  const [closedToastVisible, setClosedToastVisible] = useState(false);

  const sectionRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const closedToastTimerRef = useRef<number | null>(null);

  const isSearching = searchQuery.trim().length > 0;

  useEffect(() => {
    const id = window.setInterval(() => setClockTick(Date.now()), 15_000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    const msUntilExpiry = getMsUntilNextBreakExpiry([restaurant], clockTick);
    if (msUntilExpiry === null) return;
    const delay = Math.min(msUntilExpiry + 250, 2_147_483_647);
    const timer = window.setTimeout(() => setClockTick(Date.now()), delay);
    return () => window.clearTimeout(timer);
  }, [restaurant, clockTick]);

  useEffect(() => {
    return () => {
      if (closedToastTimerRef.current) {
        window.clearTimeout(closedToastTimerRef.current);
      }
    };
  }, []);

  const availability = useMemo(
    () => getRestaurantAvailability(restaurant, new Date(clockTick)),
    [restaurant, clockTick]
  );
  const restaurantIsOpen = availability.isOpen;

  const triggerClosedToast = () => {
    triggerHaptic(10);
    setClosedToastVisible(true);
    if (closedToastTimerRef.current) {
      window.clearTimeout(closedToastTimerRef.current);
    }
    closedToastTimerRef.current = window.setTimeout(() => {
      setClosedToastVisible(false);
    }, 2400);
  };

  useEffect(() => {
    setDietFilter('all');
    setPureVegFilter(false);
    setRatings4Plus(false);
    setSearchQuery('');
    setShowCategoryPopup(false);
    setShowInfoSheet(false);
    setOpenCategories({});
    setValueSectionOpen(true);
    setLogoError(false);
    setOfferIndex(0);
    setFailedDishImages({});
    setClosedToastVisible(false);
  }, [restaurant.id]);

  useEffect(() => {
    const onScroll = () => {
      setShowStickyBar(window.scrollY > 195);
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  const offersList = useMemo(() => {
    const list: { title: string; subtitle: string }[] = [
      {
        title: restaurant.offer_text
          ? restaurant.offer_text.toUpperCase()
          : '10%–30% LOWER PRICES',
        subtitle: 'ON ALL MENU ITEMS |',
      },
      {
        title: 'FREE DELIVERY ABOVE ₹99',
        subtitle: `DIRECT FROM ${restaurant.locality.toUpperCase()} |`,
      },
      {
        title: 'NO PLATFORM MARKUPS',
        subtitle: 'FRESH KITCHEN DIRECT PRICING |',
      },
    ];
    return list;
  }, [restaurant.offer_text, restaurant.locality]);

  useEffect(() => {
    const id = window.setInterval(() => {
      setOfferIndex((prev) => (prev + 1) % offersList.length);
    }, 4500);
    return () => window.clearInterval(id);
  }, [offersList.length]);

  const getQty = (itemId: string) =>
    cart
      .filter((c) => (c.item.base_item_id || c.item.id) === itemId)
      .reduce((sum, c) => sum + c.quantity, 0);

  const hasAnyRecommended = useMemo(
    () => items.some((item) => Boolean(item.is_recommended) || (item.order_count ?? 0) > 0),
    [items]
  );

  const baseFilteredItems = useMemo(() => {
    return items.filter((item) => {
      if (dietFilter === 'veg' && !item.is_veg) return false;
      if (dietFilter === 'nonveg' && item.is_veg) return false;
      if (pureVegFilter && !item.is_veg) return false;
      if (ratings4Plus) {
        if (typeof item.rating === 'number') {
          if (item.rating < 4.0) return false;
        } else if (hasAnyRecommended) {
          if (!item.is_recommended && (item.order_count ?? 0) <= 0) return false;
        } else if (restaurant.rating < 4.0) {
          return false;
        }
      }
      return true;
    });
  }, [items, dietFilter, pureVegFilter, ratings4Plus, hasAnyRecommended, restaurant.rating]);

  // Top Picks horizontal 2-column photo cards (width 240px, height 220px)
  const topPicks = useMemo(() => {
    const withPhotos = baseFilteredItems.filter((item) =>
      Boolean((item.image_url || item.image || '').trim())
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

  // 99 Store / Value Deals showcase
  const valueDeals = useMemo(() => {
    const budget = baseFilteredItems.filter((item) => {
      const appPrice = getCustomerAppPrice(item);
      const selling = getItemSellingPrice(item);
      const hasDiscount =
        item.discount_price != null &&
        item.discount_price > 0 &&
        item.discount_price < appPrice;
      return hasDiscount || selling <= 199;
    });
    const source = budget.length > 0 ? budget : baseFilteredItems;
    return [...source]
      .sort((a, b) => getItemSellingPrice(a) - getItemSellingPrice(b))
      .slice(0, 6);
  }, [baseFilteredItems]);

  // Collapsible categorized menu sections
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

  // Dynamic in-restaurant search: exact/close matches first + RELATED TO YOUR SEARCH from this restaurant only
  const inRestaurantSearchResults = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) {
      return { directMatches: [] as MenuItem[], relatedMatches: [] as MenuItem[] };
    }

    const escapedQ = q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const wholeWordRegex = new RegExp(`\\b${escapedQ}\\b`, 'i');
    const tokens = q.split(/\s+/).filter((t) => t.length >= 2);

    const RELATED_TERM_GROUPS: string[][] = [
      ['paneer', 'cottage cheese', 'tikka', 'makhani', 'kadai', 'shahi', 'bhurji', 'matar', 'lababdar'],
      ['chicken', 'murgh', 'tandoori', 'butter', 'wings', 'lollipop', 'kebab'],
      ['roll', 'wrap', 'rumali', 'kathi', 'frankie', 'shawarma'],
      ['biryani', 'pulao', 'rice', 'dum', 'fried rice', 'jeera'],
      ['thali', 'combo', 'meal', 'platter', 'deluxe'],
      ['momo', 'momos', 'dumpling', 'hakka', 'noodles', 'chowmein', 'chinese', 'wok'],
      ['pizza', 'garlic bread', 'pasta', 'cheese', 'margherita', 'farmhouse'],
      ['burger', 'fries', 'patty', 'crispy', 'sandwich', 'shake'],
      ['sweet', 'gulab jamun', 'lassi', 'dessert', 'rabri', 'kheer', 'halwa'],
      ['chaap', 'soya', 'malai', 'afghani', 'tawa'],
      ['bread', 'naan', 'roti', 'paratha', 'kulcha'],
    ];

    const expandedRelatedTerms = new Set<string>();
    for (const group of RELATED_TERM_GROUPS) {
      if (group.some((term) => q.includes(term) || tokens.some((tok) => term.includes(tok)))) {
        group.forEach((term) => {
          if (!q.includes(term)) expandedRelatedTerms.add(term);
        });
      }
    }

    const directScored: { item: MenuItem; score: number }[] = [];
    const secondaryScored: { item: MenuItem; score: number }[] = [];
    const matchedIds = new Set<string>();

    for (const item of baseFilteredItems) {
      const nameLower = String(item.name || '').toLowerCase();
      const descLower = String(item.description || '').toLowerCase();
      const catLower = String(item.category || '').toLowerCase();
      const tagsLower = Array.isArray(item.tags) ? item.tags.join(' ').toLowerCase() : '';
      const popularityBoost =
        Math.min(20, (item.order_count ?? 0) * 0.5) +
        (item.is_recommended ? 6 : 0) +
        (typeof item.rating === 'number' ? item.rating : 0);

      const inName = nameLower.includes(q);
      const inTags = tagsLower.includes(q);
      const inDesc = descLower.includes(q);
      const inCat = catLower.includes(q);

      if (inName || inTags || inDesc) {
        let score = popularityBoost;
        if (nameLower === q) score += 200;
        else if (nameLower.startsWith(q)) score += 160;
        else if (wholeWordRegex.test(nameLower)) score += 135;
        else if (inName) score += 110;
        else if (inTags) score += 85;
        else if (inDesc) score += 65;
        directScored.push({ item, score });
        matchedIds.add(item.id);
        continue;
      }

      const fullHaystack = `${nameLower} ${descLower} ${catLower} ${tagsLower}`;
      const tokenHits = tokens.filter((tok) => fullHaystack.includes(tok)).length;
      const relatedTermHits = Array.from(expandedRelatedTerms).filter((term) =>
        fullHaystack.includes(term)
      ).length;

      if (inCat || tokenHits > 0 || relatedTermHits > 0) {
        const score =
          (inCat ? 45 : 0) +
          tokenHits * 25 +
          relatedTermHits * 12 +
          popularityBoost;
        secondaryScored.push({ item, score });
        matchedIds.add(item.id);
      }
    }

    directScored.sort((a, b) => b.score - a.score || a.item.name.localeCompare(b.item.name));
    secondaryScored.sort((a, b) => b.score - a.score || a.item.name.localeCompare(b.item.name));

    const directMatches = directScored.map((entry) => entry.item);

    // Also resurface other items from the same categories as directMatches (for "RELATED TO YOUR SEARCH")
    const matchedCategorySet = new Set(
      directMatches.map((m) => String(m.category || '').toLowerCase()).filter(Boolean)
    );
    const sameCategoryRelated = baseFilteredItems
      .filter(
        (item) =>
          !matchedIds.has(item.id) &&
          matchedCategorySet.has(String(item.category || '').toLowerCase())
      )
      .sort((a, b) => (b.order_count ?? 0) - (a.order_count ?? 0) || a.name.localeCompare(b.name))
      .slice(0, 6);

    const relatedMatches = [
      ...secondaryScored.map((entry) => entry.item),
      ...sameCategoryRelated,
    ];

    return { directMatches, relatedMatches };
  }, [baseFilteredItems, searchQuery]);

  // Register dynamic categories open by default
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
        const y = el.getBoundingClientRect().top + window.scrollY - 84;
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
      searchInputRef.current?.focus();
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
      searchInputRef.current?.focus();
    }
  };

  const handleShareRestaurant = async () => {
    triggerHaptic(10);
    const shareText = `Order direct from ${restaurant.name} (${restaurant.locality}) on BathindaBite — 10%–30% lower local prices!`;
    if (navigator.share) {
      try {
        await navigator.share({
          title: `${restaurant.name} · BathindaBite`,
          text: shareText,
          url: window.location.href,
        });
        return;
      } catch {
        // cancelled or unsupported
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
    setPureVegFilter(false);
    setRatings4Plus(false);
    setSearchQuery('');
  };

  const renderAddControl = (
    item: MenuItem,
    size: 'sm' | 'md' = 'md',
    customisableTextClass = 'text-neutral-500'
  ) => {
    const qty = getQty(item.id);
    const isAvailable = item.is_available !== false && item.in_stock !== false;
    const showCustomisableLabel = isAvailable && isCustomisablePortionItem(item);

    if (!isAvailable) {
      return (
        <span
          className={`${
            size === 'sm' ? 'min-h-[32px] px-2.5 text-[10px]' : 'min-h-[36px] px-3 text-[11px]'
          } rounded-xl bg-neutral-100 border border-neutral-200 text-neutral-500 font-bold inline-flex items-center justify-center shadow-sm whitespace-nowrap`}
        >
          Out of stock
        </span>
      );
    }

    if (!restaurantIsOpen) {
      return (
        <div className="flex flex-col items-center">
          <button
            type="button"
            aria-disabled="true"
            title={
              availability.isOnBreak
                ? `Restaurant is on break — back online at ${availability.formattedBreakTime}`
                : 'Restaurant is currently closed'
            }
            onClick={triggerClosedToast}
            className={`${
              size === 'sm'
                ? 'min-h-[34px] min-w-[76px] px-3.5 text-xs'
                : 'min-h-[38px] min-w-[92px] px-5 text-[13px]'
            } rounded-xl bg-neutral-100 border border-neutral-300 text-neutral-400 font-extrabold uppercase shadow-xs cursor-not-allowed flex items-center justify-center`}
          >
            ADD
          </button>
          {showCustomisableLabel && (
            <span
              className={`mt-1 text-[10px] font-medium leading-none tracking-tight ${customisableTextClass}`}
            >
              Customisable
            </span>
          )}
        </div>
      );
    }

    if (qty === 0) {
      return (
        <div className="flex flex-col items-center">
          <button
            type="button"
            onClick={() => onAddItem(item)}
            className={`${
              size === 'sm'
                ? 'min-h-[34px] min-w-[76px] px-3.5 text-xs'
                : 'min-h-[38px] min-w-[92px] px-5 text-[13px]'
            } rounded-xl bg-white border border-neutral-200/90 text-[#1BA672] font-extrabold uppercase shadow-md active:scale-95 transition-transform flex items-center justify-center`}
          >
            ADD
          </button>
          {showCustomisableLabel && (
            <span
              className={`mt-1 text-[10px] font-medium leading-none tracking-tight ${customisableTextClass}`}
            >
              Customisable
            </span>
          )}
        </div>
      );
    }

    return (
      <div className="flex flex-col items-center">
        <div
          className={`${
            size === 'sm' ? 'min-h-[34px] min-w-[82px]' : 'min-h-[38px] min-w-[92px]'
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
        {showCustomisableLabel && (
          <span
            className={`mt-1 text-[10px] font-medium leading-none tracking-tight ${customisableTextClass}`}
          >
            Customisable
          </span>
        )}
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
    const canOrder = restaurantIsOpen && isAvailable;
    const appPrice = getCustomerAppPrice(item);
    const sellingPrice = getItemSellingPrice(item);
    const { otherMin } = getMenuItemPriceMetrics(item);
    const dishImage = (item.image_url || item.image || '').trim();
    const dishImageFailKey = `${item.id}::${dishImage}`;
    const showDishImage = Boolean(dishImage) && !failedDishImages[dishImageFailKey];
    const hasRestaurantDiscount =
      item.discount_price != null &&
      item.discount_price > 0 &&
      item.discount_price < appPrice;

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
              isAvailable ? 'text-[#111111]' : 'text-neutral-400'
            }`}
          >
            {item.name}
          </h3>

          <div className="space-y-0.5">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-[15px] font-extrabold text-[#111111] tabular-nums">
                ₹{sellingPrice}
              </span>
              {hasRestaurantDiscount ? (
                <span className="text-xs font-medium text-neutral-400 line-through tabular-nums">
                  ₹{appPrice}
                </span>
              ) : otherMin > sellingPrice ? (
                <span className="text-xs font-medium text-neutral-400 line-through tabular-nums">
                  Other apps: ₹{otherMin}
                </span>
              ) : null}
            </div>
            <PriceComparisonLine item={item} />
          </div>

          {typeof item.rating === 'number' && item.rating > 0 && (
            <div className="flex items-center gap-1 text-xs font-bold text-[#1B8A3C] pt-0.5 tabular-nums">
              <Star className="w-3 h-3 fill-[#1B8A3C]" />
              <span>{item.rating.toFixed(1)}</span>
              {typeof item.reviews_count === 'number' && item.reviews_count > 0 && (
                <span className="text-neutral-500 font-medium">({item.reviews_count})</span>
              )}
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
          {showDishImage ? (
            <img
              src={dishImage}
              alt={item.name}
              loading="lazy"
              decoding="async"
              referrerPolicy="no-referrer"
              onError={() =>
                setFailedDishImages((prev) => ({ ...prev, [dishImageFailKey]: true }))
              }
              className={`w-[106px] h-[106px] rounded-2xl object-cover shadow-xs bg-neutral-100 ${
                !canOrder ? 'grayscale opacity-65' : ''
              }`}
            />
          ) : (
            <div
              className={`w-[106px] h-[106px] rounded-2xl bg-[#F2F3F5] border border-neutral-200/70 flex items-center justify-center text-neutral-400 shadow-xs ${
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

  const logoSrc = !logoError ? restaurant.logo_url || '' : '';
  const activeOffer = offersList[offerIndex % offersList.length];

  return (
    <div className="min-h-screen bg-white pb-[140px] relative">
      {/* Compact Sticky Scroll Header (appears only when scrolled past dark hero card) */}
      {showStickyBar && (
        <div className="fixed top-0 left-0 right-0 z-40 mx-auto max-w-md bg-white/95 backdrop-blur-md border-b border-neutral-200/80 px-3 py-2 flex items-center justify-between gap-2 shadow-xs">
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={onBack}
              aria-label="Back to restaurants"
              className="w-9 h-9 rounded-full bg-neutral-100 flex items-center justify-center text-[#111111] shrink-0 active:scale-95 transition-transform"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <p className="font-display text-sm font-extrabold text-[#111111] truncate">
              {restaurant.name}
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              window.scrollTo({ top: 210, behavior: 'smooth' });
              window.setTimeout(() => searchInputRef.current?.focus(), 250);
            }}
            aria-label="Focus dish search"
            className="w-9 h-9 rounded-full bg-neutral-100 flex items-center justify-center text-[#111111] shrink-0"
          >
            <Search className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Warm Amber On-Break Banner OR Peach/Orange Closed Banner at Top of Restaurant Header */}
      {availability.isOnBreak && (
        <div className="bg-amber-50 border-b border-amber-200 px-4 py-3 flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-amber-100 border border-amber-300 text-amber-700 flex items-center justify-center shrink-0">
            <Clock className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <p className="text-xs font-extrabold text-amber-900 leading-snug tabular-nums">
              {availability.badgeLabel}
            </p>
            <p className="text-[11px] font-medium text-amber-800/90 leading-snug mt-0.5">
              This outlet is taking a short break. Ordering reopens automatically when they return.
            </p>
          </div>
        </div>
      )}

      {availability.isClosed && (
        <div className="bg-[#FFF3EB] border-b border-[#FED7AA] px-4 py-3 flex items-center gap-3.5">
          <div className="shrink-0 -mt-3">
            <svg
              width="76"
              height="58"
              viewBox="0 0 76 58"
              fill="none"
              xmlns="http://www.w3.org/2000/svg"
              aria-label="Currently CLOSED signboard"
              className="drop-shadow-xs"
            >
              <circle cx="38" cy="4" r="3" fill="#EA580C" />
              <path d="M38 5L14 19" stroke="#FB923C" strokeWidth="2" strokeLinecap="round" />
              <path d="M38 5L62 19" stroke="#FB923C" strokeWidth="2" strokeLinecap="round" />
              <rect x="4" y="18" width="68" height="36" rx="8" fill="#FF6B00" />
              <rect
                x="6.5"
                y="20.5"
                width="63"
                height="31"
                rx="6"
                stroke="#FFF3EB"
                strokeOpacity="0.45"
                strokeWidth="1.2"
              />
              <text
                x="38"
                y="32"
                textAnchor="middle"
                fill="#FFF7ED"
                fontSize="8.5"
                fontWeight="700"
                fontFamily="system-ui, -apple-system, sans-serif"
              >
                Currently
              </text>
              <text
                x="38"
                y="45"
                textAnchor="middle"
                fill="#FFFFFF"
                fontSize="12"
                fontWeight="900"
                letterSpacing="0.8"
                fontFamily="system-ui, -apple-system, sans-serif"
              >
                CLOSED
              </text>
            </svg>
          </div>
          <p className="text-xs font-semibold text-[#EA580C] leading-snug">
            Uh-oh! Outlet is currently closed and not accepting orders right now.
          </p>
        </div>
      )}

      {/* Dark Top Hero Header (#111315 background, rounded bottom corners 28px) */}
      <div className="bg-[#111315] rounded-b-[28px] px-4 pt-3 pb-5 text-white">
        {/* Top Navigation Row inside Dark Container */}
        <div className="flex items-center justify-between gap-2 pb-3">
          <button
            type="button"
            onClick={onBack}
            aria-label="Back to restaurants"
            className="w-10 h-10 rounded-full flex items-center justify-center text-white hover:bg-white/10 active:scale-95 transition-transform shrink-0"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>

          {/* Centered Square White Restaurant Logo / Initials Box */}
          <div className="w-11 h-11 rounded-[10px] bg-white p-1 shadow-md flex items-center justify-center overflow-hidden shrink-0">
            {logoSrc ? (
              <img
                src={logoSrc}
                alt={restaurant.name}
                onError={() => setLogoError(true)}
                referrerPolicy="no-referrer"
                className="w-full h-full object-contain rounded-[6px]"
              />
            ) : (
              <span className="font-display text-sm font-extrabold text-[#111315] tracking-tight">
                {getInitials(restaurant.name)}
              </span>
            )}
          </div>

          {/* Right Circular Dark Action Icon + Overflow Info Button */}
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={handleShareRestaurant}
              aria-label="Share restaurant"
              className="w-9 h-9 rounded-full bg-white/12 border border-white/10 flex items-center justify-center text-white hover:bg-white/20 active:scale-95 transition-transform"
            >
              {copiedShare ? (
                <Check className="w-4 h-4 text-[#22C55E]" />
              ) : (
                <UserPlus className="w-4 h-4" />
              )}
            </button>
            <button
              type="button"
              onClick={() => {
                triggerHaptic(10);
                setShowInfoSheet(true);
              }}
              aria-label="Restaurant information"
              className="w-8 h-9 rounded-full flex items-center justify-center text-white/80 hover:text-white active:scale-95 transition-transform"
            >
              <MoreVertical className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Pure White Floating Card (#FFFFFF, border-radius: 20px, padding: 16px) */}
        <div className="bg-white rounded-[20px] p-4 text-[#111111] shadow-xl">
          {/* Top Tag Line: 🏅 Direct Price + Blue Verified Badge */}
          <div className="flex items-center gap-1.5 flex-wrap mb-1.5">
            <span className="inline-flex items-center gap-1 text-xs font-extrabold text-[#111111]">
              <span aria-hidden="true">🏅</span>
              <span>Direct Price</span>
            </span>
            <span className="inline-flex items-center gap-0.5 text-xs font-bold text-[#2563EB]">
              <BadgeCheck className="w-3.5 h-3.5 fill-[#2563EB] text-white" />
              <span>BathindaBite Verified</span>
            </span>
          </div>

          {/* Restaurant Name + Time/Locality + Solid Green Rating Pill */}
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0 flex-1">
              <h1 className="font-display text-[22px] font-extrabold text-[#111111] leading-tight tracking-tight">
                {restaurant.name}
              </h1>
              <p className="text-xs font-medium text-neutral-500 mt-1 tabular-nums truncate">
                {restaurant.delivery_time} <span className="text-neutral-300 px-1">|</span>{' '}
                {restaurant.locality}, Bathinda
              </p>
            </div>

            <div className="shrink-0 flex flex-col items-end">
              <div className="inline-flex items-center gap-1 px-2.5 py-1 rounded-[10px] bg-[#1B8A3C] text-white text-[13px] font-extrabold tabular-nums">
                <span>{restaurant.rating.toFixed(1)}</span>
                <Star className="w-3 h-3 fill-white" />
              </div>
              <span className="text-[10px] font-medium text-neutral-500 mt-1 whitespace-nowrap">
                {restaurant.rating_count ? `${restaurant.rating_count} ratings` : 'Direct Price'}
              </span>
            </div>
          </div>

          {/* Divider Line inside Card */}
          <div className="border-t border-neutral-100 my-3" />

          {/* Bottom Offer Row with Coral Deal Icon + Pagination Dots */}
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setOfferIndex((prev) => (prev + 1) % offersList.length)}
              className="flex items-center gap-2.5 min-w-0 flex-1 text-left"
            >
              <span className="w-8 h-8 rounded-xl bg-gradient-to-br from-[#FF6B5B] to-[#FF5200] text-white flex items-center justify-center shrink-0 shadow-xs">
                <BadgePercent className="w-4 h-4" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="font-display text-[13px] font-extrabold text-[#111111] tracking-tight truncate">
                  {activeOffer.title}
                </p>
                <p className="text-[11px] font-semibold text-neutral-400 truncate">
                  {activeOffer.subtitle}
                </p>
              </div>
            </button>

            <div className="flex flex-col items-end gap-1 shrink-0">
              <span className="text-[11px] font-extrabold text-[#FF5200] tabular-nums">
                {(offerIndex % offersList.length) + 1}/{offersList.length}
              </span>
              <div className="flex items-center gap-1" aria-label="Offer pagination">
                {offersList.map((_, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => setOfferIndex(idx)}
                    aria-label={`Offer ${idx + 1}`}
                    className={`h-1.5 rounded-full transition-all ${
                      idx === offerIndex % offersList.length
                        ? 'w-1.5 bg-[#FF5200]'
                        : 'w-1.5 bg-neutral-300'
                    }`}
                  />
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Full-Width Search Bar & Bordered Filter Pills on Pure White (#FFFFFF) Background */}
      <div className="bg-white px-4 pt-4 pb-3 space-y-3">
        {/* Search Bar (#F2F3F5, border-radius: 14px) */}
        <div className="flex items-center rounded-[14px] bg-[#F2F3F5] pl-4 pr-2 min-h-[46px] focus-within:ring-2 focus-within:ring-[#FF5200]/30 transition-shadow">
          <input
            ref={searchInputRef}
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={
              isListeningVoice ? 'Listening for dish name...' : 'Search for dishes'
            }
            className="w-full bg-transparent text-sm font-medium text-[#111111] placeholder:text-neutral-500 focus:outline-none"
          />
          {searchQuery ? (
            <button
              type="button"
              onClick={() => {
                setSearchQuery('');
                searchInputRef.current?.focus();
              }}
              aria-label="Clear search"
              className="w-8 h-8 rounded-full flex items-center justify-center text-neutral-500 hover:text-[#111111] shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          ) : (
            <Search className="w-4 h-4 text-neutral-500 shrink-0 mr-1.5" />
          )}
          <div className="w-px h-5 bg-neutral-300 mx-1.5 shrink-0" />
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

        {/* Horizontal Bordered White Pills (#E2E4E8, border-radius: 10px) */}
        <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-0.5">
          {/* Veg Toggle Pill */}
          <button
            type="button"
            onClick={() => {
              triggerHaptic(8);
              setDietFilter((prev) => (prev === 'veg' ? 'all' : 'veg'));
            }}
            aria-pressed={dietFilter === 'veg'}
            className={`min-h-[34px] px-2.5 py-1 rounded-[10px] border text-xs font-semibold whitespace-nowrap shrink-0 flex items-center gap-1.5 transition-colors active:scale-95 ${
              dietFilter === 'veg'
                ? 'border-[#1BA672] bg-[#ECFDF5] text-[#1BA672]'
                : 'border-[#E2E4E8] bg-white text-[#111111]'
            }`}
          >
            <VegBadge isVeg={true} size="sm" />
            <span>Veg</span>
            <span
              className={`w-5 h-2.5 rounded-full transition-colors relative ${
                dietFilter === 'veg' ? 'bg-[#1BA672]' : 'bg-neutral-200'
              }`}
            >
              <span
                className={`absolute top-0.5 w-1.5 h-1.5 rounded-full bg-white transition-all ${
                  dietFilter === 'veg' ? 'right-0.5' : 'left-0.5'
                }`}
              />
            </span>
          </button>

          {/* Non-Veg Toggle Pill */}
          <button
            type="button"
            onClick={() => {
              triggerHaptic(8);
              setDietFilter((prev) => (prev === 'nonveg' ? 'all' : 'nonveg'));
            }}
            aria-pressed={dietFilter === 'nonveg'}
            className={`min-h-[34px] px-2.5 py-1 rounded-[10px] border text-xs font-semibold whitespace-nowrap shrink-0 flex items-center gap-1.5 transition-colors active:scale-95 ${
              dietFilter === 'nonveg'
                ? 'border-[#E23744] bg-[#FEF2F2] text-[#E23744]'
                : 'border-[#E2E4E8] bg-white text-[#111111]'
            }`}
          >
            <VegBadge isVeg={false} size="sm" />
            <span>Non-Veg</span>
            <span
              className={`w-5 h-2.5 rounded-full transition-colors relative ${
                dietFilter === 'nonveg' ? 'bg-[#E23744]' : 'bg-neutral-200'
              }`}
            >
              <span
                className={`absolute top-0.5 w-1.5 h-1.5 rounded-full bg-white transition-all ${
                  dietFilter === 'nonveg' ? 'right-0.5' : 'left-0.5'
                }`}
              />
            </span>
          </button>

          {/* Pure Veg Pill */}
          <button
            type="button"
            onClick={() => {
              triggerHaptic(8);
              setPureVegFilter((prev) => !prev);
            }}
            aria-pressed={pureVegFilter}
            className={`min-h-[34px] px-3 py-1 rounded-[10px] border text-xs font-semibold whitespace-nowrap shrink-0 flex items-center gap-1.5 transition-colors active:scale-95 ${
              pureVegFilter
                ? 'border-[#1B8A3C] bg-[#ECFDF5] text-[#1B8A3C]'
                : 'border-[#E2E4E8] bg-white text-[#111111]'
            }`}
          >
            <Heart
              className={`w-3.5 h-3.5 ${
                pureVegFilter
                  ? 'fill-[#1B8A3C] text-[#1B8A3C]'
                  : 'fill-[#111111] text-[#111111]'
              }`}
            />
            <span>Pure Veg</span>
          </button>

          {/* Ratings 4.0+ Pill */}
          <button
            type="button"
            onClick={() => {
              triggerHaptic(8);
              setRatings4Plus((prev) => !prev);
            }}
            aria-pressed={ratings4Plus}
            className={`min-h-[34px] px-3 py-1 rounded-[10px] border text-xs font-semibold whitespace-nowrap shrink-0 flex items-center transition-colors active:scale-95 ${
              ratings4Plus
                ? 'border-[#111111] bg-[#111111] text-white'
                : 'border-[#E2E4E8] bg-white text-[#111111]'
            }`}
          >
            <span>Ratings 4.0+</span>
          </button>
        </div>
      </div>

      {/* Main Content Area */}
      <div className="bg-white">
        {loading && items.length === 0 ? (
          <div className="px-4 py-4 space-y-5" aria-label="Loading menu">
            <div className="h-5 w-32 rounded-lg bg-neutral-200 animate-pulse" />
            <div className="flex gap-3 overflow-hidden">
              {[0, 1].map((idx) => (
                <div
                  key={idx}
                  className="w-[240px] h-[220px] shrink-0 rounded-[18px] bg-neutral-200 animate-pulse"
                />
              ))}
            </div>
            <div className="space-y-4 pt-2">
              {[0, 1, 2].map((idx) => (
                <div
                  key={idx}
                  className="flex items-start justify-between gap-4 pb-4 border-b border-neutral-100"
                >
                  <div className="flex-1 space-y-2">
                    <div className="w-4 h-4 rounded bg-neutral-200 animate-pulse" />
                    <div className="h-4 w-40 rounded bg-neutral-200 animate-pulse" />
                    <div className="h-3.5 w-16 rounded bg-neutral-200 animate-pulse" />
                    <div className="h-3 w-52 rounded bg-neutral-100 animate-pulse" />
                  </div>
                  <div className="w-28 h-28 rounded-2xl bg-neutral-200 animate-pulse shrink-0" />
                </div>
              ))}
            </div>
          </div>
        ) : error ? (
          <div className="mx-4 mt-3 rounded-2xl bg-[#F2F3F5] p-8 text-center space-y-3">
            <p className="font-display font-bold text-[#111111]">Could not load menu</p>
            <p className="text-xs text-neutral-500">{error}</p>
            {onRetry && (
              <button
                type="button"
                onClick={onRetry}
                className="min-h-[44px] px-5 py-2 rounded-xl bg-[#111315] text-white text-xs font-bold active:scale-95 transition-transform"
              >
                Retry
              </button>
            )}
          </div>
        ) : items.length === 0 ? (
          <div className="mx-4 mt-3 rounded-2xl bg-[#F2F3F5] p-8 text-center space-y-2">
            <p className="font-display font-bold text-[#111111]">No dishes found</p>
            <p className="text-xs text-neutral-500">
              This restaurant has no dishes listed in its menu right now.
            </p>
          </div>
        ) : isSearching ? (
          inRestaurantSearchResults.directMatches.length === 0 &&
          inRestaurantSearchResults.relatedMatches.length === 0 ? (
            <div className="mx-4 mt-3 rounded-2xl bg-[#F2F3F5] p-8 text-center space-y-3">
              <p className="font-display font-bold text-[#111111]">
                No &ldquo;{searchQuery.trim()}&rdquo; dishes in {restaurant.name}
              </p>
              <p className="text-xs text-neutral-500">
                Try another dish name, ingredient, or reset active filters.
              </p>
              <button
                type="button"
                onClick={() => {
                  resetAllFilters();
                  searchInputRef.current?.focus();
                }}
                className="min-h-[44px] px-5 py-2 rounded-xl bg-[#FF5200] text-white text-xs font-bold active:scale-95 transition-transform"
              >
                Clear Search & Filters
              </button>
            </div>
          ) : (
            <div>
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
          <div className="mx-4 mt-3 rounded-2xl bg-[#F2F3F5] p-8 text-center space-y-3">
            <p className="font-display font-bold text-[#111111]">No dishes match your filter</p>
            <p className="text-xs text-neutral-500">
              Try resetting your filters or clearing your search query.
            </p>
            <button
              type="button"
              onClick={resetAllFilters}
              className="min-h-[44px] px-5 py-2 rounded-xl bg-[#111315] text-white text-xs font-bold"
            >
              Reset Filters
            </button>
          </div>
        ) : (
          <>
            {/* Horizontal "Top Picks" Photo Cards (width: 240px, height: 220px, radius: 18px) */}
            {topPicks.length > 0 && (
              <section className="pt-2 pb-5">
                <h2 className="px-4 mb-3 font-display text-[18px] font-extrabold text-[#111111]">
                  Top Picks
                </h2>

                <div className="flex gap-3 overflow-x-auto no-scrollbar px-4 snap-x snap-mandatory">
                  {topPicks.map((item) => {
                    const isAvailable = item.is_available !== false && item.in_stock !== false;
                    const canOrder = restaurantIsOpen && isAvailable;
                    const appPrice = getCustomerAppPrice(item);
                    const sellingPrice = getItemSellingPrice(item);
                    const { otherMin } = getMenuItemPriceMetrics(item);
                    const cardPhoto = (item.image_url || item.image || '').trim();
                    const cardPhotoFailKey = `${item.id}::${cardPhoto}`;
                    const showCardPhoto =
                      Boolean(cardPhoto) && !failedDishImages[cardPhotoFailKey];
                    const strikePrice =
                      item.discount_price != null &&
                      item.discount_price > 0 &&
                      item.discount_price < appPrice
                        ? appPrice
                        : otherMin > sellingPrice
                          ? otherMin
                          : 0;

                    return (
                      <div
                        key={`top-pick-card-${item.id}`}
                        className="w-[240px] h-[220px] rounded-[18px] shrink-0 snap-start relative overflow-hidden bg-neutral-900 shadow-sm"
                      >
                        {showCardPhoto ? (
                          <img
                            src={cardPhoto}
                            alt={item.name}
                            loading="lazy"
                            decoding="async"
                            referrerPolicy="no-referrer"
                            onError={() =>
                              setFailedDishImages((prev) => ({
                                ...prev,
                                [cardPhotoFailKey]: true,
                              }))
                            }
                            className={`w-full h-full object-cover ${
                              !canOrder ? 'grayscale opacity-65' : ''
                            }`}
                          />
                        ) : (
                          <div
                            className={`w-full h-full bg-neutral-800 flex items-center justify-center pb-14 text-white/35 ${
                              !canOrder ? 'grayscale opacity-65' : ''
                            }`}
                          >
                            <Utensils className="w-10 h-10" />
                          </div>
                        )}

                        {/* Dark Bottom Gradient Overlay */}
                        <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/35 to-black/10" />

                        {/* Overlay Content */}
                        <div className="absolute inset-x-0 bottom-0 p-3.5 space-y-2.5">
                          <div className="space-y-1">
                            <span className="inline-flex bg-white rounded-[4px] p-0.5 shadow-xs">
                              <VegBadge isVeg={item.is_veg} size="sm" />
                            </span>
                            <h3 className="font-display text-[15px] font-extrabold text-white leading-snug line-clamp-2 drop-shadow-xs">
                              {item.name}
                            </h3>
                          </div>

                          <div className="flex items-end justify-between gap-2">
                            <div className="space-y-0.5">
                              {strikePrice > sellingPrice && (
                                <p className="text-xs font-semibold text-white/75 line-through tabular-nums leading-none">
                                  ₹{strikePrice}
                                </p>
                              )}
                              <span className="inline-block px-2 py-0.5 rounded-[6px] bg-[#FFD600] text-[#111111] text-[13px] font-extrabold tabular-nums">
                                ₹{sellingPrice}
                              </span>
                            </div>

                            <div className="shrink-0">
                              {renderAddControl(item, 'sm', 'text-white/80')}
                            </div>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            )}

            {/* 99 Store / Value Deals Section */}
            {valueDeals.length > 0 && (
              <section className="px-4 pb-5 border-t-[6px] border-[#F2F3F5] pt-4">
                <button
                  type="button"
                  aria-expanded={valueSectionOpen}
                  onClick={() => {
                    triggerHaptic(10);
                    setValueSectionOpen((prev) => !prev);
                  }}
                  className="w-full flex items-start justify-between gap-3 text-left active:opacity-85 transition-opacity"
                >
                  <div className="space-y-1.5">
                    <div className="flex items-center gap-1.5">
                      <span className="inline-flex items-center justify-center px-1.5 py-0.5 rounded-md bg-[#111315] text-[#FFD600] font-display text-sm font-extrabold tracking-tight">
                        99
                      </span>
                      <h2 className="font-display text-[18px] font-extrabold text-[#111111] tracking-tight">
                        Store · Value Deals
                      </h2>
                    </div>
                    <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#E0F2FE] text-[#0369A1] text-[11px] font-bold">
                      <Check className="w-3 h-3 stroke-[3]" />
                      Free delivery above ₹99
                    </span>
                  </div>
                  <ChevronDown
                    className={`w-5 h-5 text-[#111111] shrink-0 mt-1 transition-transform duration-200 ${
                      valueSectionOpen ? 'rotate-180' : 'rotate-0'
                    }`}
                  />
                </button>

                <div
                  className={`grid transition-[grid-template-rows,opacity,margin] duration-200 ease-out ${
                    valueSectionOpen
                      ? 'grid-rows-[1fr] opacity-100 mt-3.5'
                      : 'grid-rows-[0fr] opacity-0 mt-0 pointer-events-none'
                  }`}
                >
                  <div className="overflow-hidden">
                    <div className="flex gap-3 overflow-x-auto no-scrollbar pb-1">
                      {valueDeals.map((item) => {
                        const isAvailable =
                          item.is_available !== false && item.in_stock !== false;
                        const canOrder = restaurantIsOpen && isAvailable;
                        const appPrice = getCustomerAppPrice(item);
                        const sellingPrice = getItemSellingPrice(item);
                        const { otherMin } = getMenuItemPriceMetrics(item);
                        const dealPhoto = (item.image_url || item.image || '').trim();
                        const dealPhotoFailKey = `${item.id}::${dealPhoto}`;
                        const showDealPhoto =
                          Boolean(dealPhoto) && !failedDishImages[dealPhotoFailKey];
                        const strikePrice =
                          item.discount_price != null &&
                          item.discount_price > 0 &&
                          item.discount_price < appPrice
                            ? appPrice
                            : otherMin > sellingPrice
                              ? otherMin
                              : 0;

                        return (
                          <div
                            key={`value-deal-${item.id}`}
                            className="w-[172px] shrink-0 rounded-2xl border border-[#E2E4E8] bg-white overflow-hidden shadow-xs flex flex-col justify-between"
                          >
                            <div>
                              <div className="relative h-[108px] w-full bg-neutral-100">
                                {showDealPhoto ? (
                                  <img
                                    src={dealPhoto}
                                    alt={item.name}
                                    loading="lazy"
                                    decoding="async"
                                    referrerPolicy="no-referrer"
                                    onError={() =>
                                      setFailedDishImages((prev) => ({
                                        ...prev,
                                        [dealPhotoFailKey]: true,
                                      }))
                                    }
                                    className={`w-full h-full object-cover ${
                                      !canOrder ? 'grayscale opacity-65' : ''
                                    }`}
                                  />
                                ) : (
                                  <div
                                    className={`w-full h-full bg-[#F2F3F5] flex items-center justify-center text-neutral-400 ${
                                      !canOrder ? 'grayscale opacity-65' : ''
                                    }`}
                                  >
                                    <Utensils className="w-7 h-7" />
                                  </div>
                                )}
                                <div className="absolute top-2 left-2 bg-white rounded-[4px] p-0.5 shadow-xs">
                                  <VegBadge isVeg={item.is_veg} size="sm" />
                                </div>
                              </div>
                              <div className="p-2.5 pb-1">
                                <h3 className="font-display text-xs font-extrabold text-[#111111] line-clamp-2 min-h-[32px] leading-snug">
                                  {item.name}
                                </h3>
                              </div>
                            </div>

                            <div className="px-2.5 pb-2.5 pt-1 flex items-center justify-between gap-2">
                              <div>
                                {strikePrice > sellingPrice && (
                                  <p className="text-[10px] font-medium text-neutral-400 line-through tabular-nums leading-none">
                                    ₹{strikePrice}
                                  </p>
                                )}
                                <p className="text-[13px] font-extrabold text-[#111111] tabular-nums">
                                  ₹{sellingPrice}
                                </p>
                              </div>
                              {renderAddControl(item, 'sm')}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>
              </section>
            )}

            {/* Collapsible Menu Category Accordions */}
            {sections.length > 1 && (
              <div className="px-4 py-2.5 border-t-[6px] border-[#F2F3F5] flex items-center justify-between bg-white">
                <span className="text-xs font-semibold text-neutral-500 tabular-nums">
                  {sections.length} categories · {baseFilteredItems.length} items
                </span>
                <button
                  type="button"
                  onClick={toggleAllCategories}
                  className="text-xs font-extrabold text-[#FF5200] hover:underline py-1 px-1.5 rounded-lg active:scale-95 transition-transform"
                >
                  {areAllCollapsed ? 'Expand All' : 'Collapse All'}
                </button>
              </div>
            )}

            <div className="divide-y-[6px] divide-[#F2F3F5]">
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
                    className="bg-white px-4 py-4"
                  >
                    <button
                      type="button"
                      aria-expanded={isCategoryOpen}
                      aria-controls={contentId}
                      onClick={() => toggleCategory(section.title)}
                      className="w-full min-h-[36px] flex items-center justify-between gap-3 text-left group focus:outline-none focus-visible:ring-2 focus-visible:ring-[#FF5200]/40 rounded-lg active:opacity-80 transition-opacity"
                    >
                      <h2 className="font-display text-[17px] font-extrabold text-[#111111] flex items-center gap-1.5 min-w-0">
                        <span className="truncate">{section.title}</span>
                        <span className="font-bold text-[#111111] tabular-nums shrink-0">
                          ({section.items.length})
                        </span>
                      </h2>
                      <ChevronDown
                        aria-hidden="true"
                        className={`w-5 h-5 text-[#111111] shrink-0 transition-transform duration-200 ease-out ${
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

      {/* Circular Black Floating MENU Button (#111315, white icon + MENU text) */}
      {!isSearching && sections.length > 0 && (
        <div
          className={`fixed left-0 right-0 mx-auto w-full max-w-md px-4 pointer-events-none z-30 transition-all duration-200 ease-out ${
            (isCartBarVisible ?? hasCartItems)
              ? 'bottom-[calc(76px+env(safe-area-inset-bottom))]'
              : 'bottom-[calc(20px+env(safe-area-inset-bottom))]'
          }`}
        >
          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => setShowCategoryPopup(true)}
              aria-label="Open menu categories"
              className="pointer-events-auto w-[62px] h-[62px] rounded-full bg-[#111315] text-white shadow-2xl border border-white/15 flex flex-col items-center justify-center gap-0.5 active:scale-95 transition-transform"
            >
              <BookOpen className="w-5 h-5 text-white stroke-[2]" />
              <span className="text-[9px] font-extrabold tracking-widest uppercase">MENU</span>
            </button>
          </div>
        </div>
      )}

      {/* Category Jump Modal */}
      {showCategoryPopup && (
        <div
          className="fixed inset-0 z-[60] flex items-end justify-center bg-black/45 backdrop-blur-[1px]"
          onClick={() => setShowCategoryPopup(false)}
        >
          <div
            className={`w-full max-w-md p-4 ${
              (isCartBarVisible ?? hasCartItems)
                ? 'pb-[calc(88px+env(safe-area-inset-bottom))]'
                : 'pb-[calc(24px+env(safe-area-inset-bottom))]'
            }`}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="ml-auto w-72 max-h-[65vh] overflow-y-auto rounded-2xl bg-[#111315] text-white p-4 shadow-2xl space-y-1 animate-sheet-up">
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

      {/* Restaurant Info & Share Sheet */}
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
                <h3 className="font-display text-lg font-extrabold text-[#111111]">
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
              <div className="rounded-xl bg-[#F2F3F5] p-3">
                <p className="text-neutral-500 font-medium">Delivery Time</p>
                <p className="font-bold text-[#111111] mt-0.5">{restaurant.delivery_time}</p>
              </div>
              <div className="rounded-xl bg-[#F2F3F5] p-3">
                <p className="text-neutral-500 font-medium">Minimum Order</p>
                <p className="font-bold text-[#111111] mt-0.5">₹{restaurant.min_order || 99}</p>
              </div>
              <div className="rounded-xl bg-[#F2F3F5] p-3">
                <p className="text-neutral-500 font-medium">Kitchen Rating</p>
                <p className="font-bold text-[#1B8A3C] mt-0.5">
                  {restaurant.rating.toFixed(1)} ★
                </p>
              </div>
              <div className="rounded-xl bg-[#F2F3F5] p-3">
                <p className="text-neutral-500 font-medium">Pricing Mode</p>
                <p className="font-bold text-[#FF5200] mt-0.5">Direct Kitchen Price</p>
              </div>
            </div>

            <button
              type="button"
              onClick={handleShareRestaurant}
              className="w-full min-h-[44px] rounded-xl bg-[#111315] text-white text-xs font-bold flex items-center justify-center gap-2 active:scale-[0.98] transition-transform"
            >
              <Share2 className="w-4 h-4" />
              <span>{copiedShare ? 'Link Copied!' : 'Share Restaurant'}</span>
            </button>
          </div>
        </div>
      )}

      {closedToastVisible && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-24 left-1/2 -translate-x-1/2 z-[80] max-w-[90vw] rounded-xl bg-[#111315] text-white px-4 py-2.5 shadow-xl border border-white/15 flex items-center gap-2 text-xs font-bold whitespace-nowrap animate-sheet-up"
        >
          <span
            className={`w-2 h-2 rounded-full shrink-0 ${
              availability.isOnBreak ? 'bg-amber-400' : 'bg-[#FF5200]'
            }`}
          />
          <span>
            {availability.isOnBreak
              ? `Restaurant is on break — back online at ${availability.formattedBreakTime}`
              : 'Restaurant is currently closed'}
          </span>
        </div>
      )}
    </div>
  );
};
