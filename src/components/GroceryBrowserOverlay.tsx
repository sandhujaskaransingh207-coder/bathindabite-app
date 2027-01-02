import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Minus,
  Plus,
  Search,
  ShoppingBag,
  X,
} from 'lucide-react';
import { GROCERY_ADDON_FEE } from '../data/bathindaData';
import { triggerHaptic } from '../lib/haptics';
import { GroceryItem } from '../types';

interface GroceryBrowserOverlayProps {
  isOpen: boolean;
  onClose: () => void;
  groceryItems: GroceryItem[];
  loading: boolean;
  groceryQuantities: Record<string, number>;
  onIncrementItem: (itemId: string) => void;
  onDecrementItem: (itemId: string) => void;
  formatCurrency: (amount: number) => string;
}

interface GroceryCategoryDef {
  id: string;
  label: string;
  imageUrl: string;
  bgClassName: string;
}

const GROCERY_CATEGORIES: GroceryCategoryDef[] = [
  {
    id: 'Atta, Rice & Dal',
    label: 'Atta, Rice & Dal',
    imageUrl: '/src/assets/images/grocery_atta_rice_dal_1798904323485.jpg',
    bgClassName: 'bg-[#FEF3C7]',
  },
  {
    id: 'Milk, Bread & Eggs',
    label: 'Milk, Bread & Eggs',
    imageUrl: '/src/assets/images/grocery_milk_bread_eggs_1798904324059.jpg',
    bgClassName: 'bg-[#E0F2FE]',
  },
  {
    id: 'Kitchen Essentials',
    label: 'Kitchen Essentials',
    imageUrl: '/src/assets/images/grocery_kitchen_essentials_1798904324346.jpg',
    bgClassName: 'bg-[#FFEDD5]',
  },
  {
    id: 'Cold Drinks & Juices',
    label: 'Cold Drinks & Juices',
    imageUrl: '/src/assets/images/grocery_cold_drinks_1798904324252.jpg',
    bgClassName: 'bg-[#CFFAFE]',
  },
  {
    id: 'Munchies & Chips',
    label: 'Munchies & Chips',
    imageUrl: '/src/assets/images/grocery_munchies_chips_1798904325373.jpg',
    bgClassName: 'bg-[#FEF9C3]',
  },
  {
    id: 'Biscuits & Chocolates',
    label: 'Biscuits & Chocolates',
    imageUrl: '/src/assets/images/grocery_biscuits_chocolates_1798904324809.jpg',
    bgClassName: 'bg-[#FCE7F3]',
  },
  {
    id: 'Beauty & Personal Care',
    label: 'Beauty & Personal Care',
    imageUrl: '/src/assets/images/grocery_beauty_care_1798904796676.jpg',
    bgClassName: 'bg-[#F3E8FF]',
  },
  {
    id: 'Household & Cleaning',
    label: 'Household & Cleaning',
    imageUrl: '/src/assets/images/grocery_household_cleaning_1798904796701.jpg',
    bgClassName: 'bg-[#DCFCE7]',
  },
];

export const GroceryBrowserOverlay: React.FC<GroceryBrowserOverlayProps> = ({
  isOpen,
  onClose,
  groceryItems,
  loading,
  groceryQuantities,
  onIncrementItem,
  onDecrementItem,
  formatCurrency,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategoryId, setSelectedCategoryId] = useState<string | null>(null);
  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});

  useEffect(() => {
    if (isOpen) {
      setSearchQuery('');
      setSelectedCategoryId(null);
    }
  }, [isOpen]);

  const availableItems = useMemo(
    () =>
      groceryItems.filter(
        (item) => item.in_stock !== false && item.is_available !== false
      ),
    [groceryItems]
  );

  const selectedCategory = useMemo(
    () => GROCERY_CATEGORIES.find((c) => c.id === selectedCategoryId) || null,
    [selectedCategoryId]
  );

  const trimmedQuery = searchQuery.trim().toLowerCase();

  const filteredItems = useMemo(() => {
    if (trimmedQuery) {
      return availableItems.filter((item) => {
        const haystack = `${item.name || ''} ${item.category || ''} ${item.unit || ''}`.toLowerCase();
        return haystack.includes(trimmedQuery);
      });
    }
    if (selectedCategory) {
      const targetCategory = selectedCategory.id.trim().toLowerCase();
      return availableItems.filter(
        (item) => (item.category || '').trim().toLowerCase() === targetCategory
      );
    }
    return availableItems;
  }, [availableItems, trimmedQuery, selectedCategory]);

  const totalGroceryQty = useMemo(
    () =>
      availableItems.reduce(
        (sum, item) => sum + Math.max(0, Math.floor(groceryQuantities[item.id] || 0)),
        0
      ),
    [availableItems, groceryQuantities]
  );

  const totalGroceryAmount = useMemo(
    () =>
      availableItems.reduce((sum, item) => {
        const qty = Math.max(0, Math.floor(groceryQuantities[item.id] || 0));
        return sum + qty * (Number(item.price) || 0);
      }, 0),
    [availableItems, groceryQuantities]
  );

  if (!isOpen) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Daily Essentials Grocery Browser"
      className="fixed inset-0 z-[70] bg-[#F4F5F7] flex flex-col max-w-md mx-auto w-full shadow-2xl"
    >
      {/* Top Sticky Header + Live Search Bar */}
      <div className="sticky top-0 z-20 bg-white border-b border-neutral-200/80 shadow-xs">
        <div className="flex items-center gap-3 px-4 py-3">
          <button
            type="button"
            onClick={() => {
              triggerHaptic(10);
              onClose();
            }}
            aria-label="Back to Checkout"
            className="w-10 h-10 rounded-full bg-[#F4F5F7] flex items-center justify-center text-[#1C1C1C] active:scale-95 transition-transform shrink-0"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <div className="min-w-0 flex-1">
            <h2 className="font-display text-base font-extrabold text-[#1C1C1C] leading-tight truncate">
              Daily Essentials
            </h2>
            <p className="text-[11px] font-semibold text-[#16A34A] leading-tight mt-0.5 truncate">
              Delivered with your food • ₹{GROCERY_ADDON_FEE} Multi-Stop Fee
            </p>
          </div>
          {totalGroceryQty > 0 && (
            <span className="inline-flex items-center rounded-full bg-[#16A34A]/10 border border-[#16A34A]/30 px-2.5 py-1 text-[11px] font-extrabold text-[#16A34A] tabular-nums shrink-0">
              {totalGroceryQty} in cart
            </span>
          )}
        </div>

        <div className="px-4 pb-3">
          <div className="relative flex items-center">
            <Search className="w-4 h-4 text-neutral-400 absolute left-3.5 pointer-events-none" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search 'Atta', 'Dal', 'Chips', 'Beauty', 'Milk'..."
              aria-label="Search grocery items"
              className="w-full min-h-[44px] rounded-2xl bg-[#F4F5F7] border border-neutral-200/80 pl-10 pr-10 text-xs sm:text-sm font-medium text-[#1C1C1C] placeholder:text-neutral-400 focus:outline-none focus:border-[#16A34A] focus:bg-white transition-colors"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="Clear search"
                className="w-7 h-7 rounded-full bg-neutral-200/80 text-neutral-600 flex items-center justify-center absolute right-2.5 active:scale-90 transition-transform"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Scrollable Body */}
      <div
        className={`flex-1 overflow-y-auto px-4 pt-4 space-y-5 ${
          totalGroceryQty > 0 ? 'pb-28' : 'pb-8'
        }`}
      >
        {/* Unified 4x2 Category Grid Under Single GROCERY Heading (Hidden while searching) */}
        {!trimmedQuery && (
          <section className="space-y-2.5">
            <h3 className="font-display text-xs font-extrabold uppercase tracking-wider text-neutral-500 px-0.5">
              GROCERY
            </h3>
            <div className="grid grid-cols-4 gap-2">
              {GROCERY_CATEGORIES.map((cat) => {
                const isSelected = selectedCategoryId === cat.id;

                return (
                  <button
                    key={cat.id}
                    type="button"
                    aria-pressed={isSelected}
                    onClick={() => {
                      triggerHaptic(10);
                      setSearchQuery('');
                      setSelectedCategoryId((prev) =>
                        prev === cat.id ? null : cat.id
                      );
                    }}
                    className="flex flex-col items-center gap-1.5 text-center group active:scale-95 transition-transform"
                  >
                    <div
                      className={`relative w-full aspect-square rounded-2xl overflow-hidden transition-all ${
                        cat.bgClassName
                      } ${
                        isSelected
                          ? 'border-2 border-[#16A34A] ring-2 ring-[#16A34A]/20 shadow-sm'
                          : 'border border-neutral-200/70 group-hover:border-[#16A34A]/50'
                      }`}
                    >
                      <img
                        src={cat.imageUrl}
                        alt={cat.label}
                        loading="lazy"
                        decoding="async"
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover"
                      />
                    </div>
                    <span
                      className={`text-[10.5px] leading-tight line-clamp-2 ${
                        isSelected
                          ? 'font-extrabold text-[#16A34A]'
                          : 'font-semibold text-[#1C1C1C]'
                      }`}
                    >
                      {cat.label}
                    </span>
                  </button>
                );
              })}
            </div>
          </section>
        )}

        {/* Active Filter / Section Header */}
        <section className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <h3 className="font-display text-sm font-extrabold text-[#1C1C1C] truncate">
                {trimmedQuery
                  ? `Results for "${searchQuery.trim()}"`
                  : selectedCategory
                    ? selectedCategory.label
                    : 'All Items'}
              </h3>
              {!loading && (
                <p className="text-[11px] font-medium text-neutral-500 tabular-nums">
                  {filteredItems.length} {filteredItems.length === 1 ? 'item' : 'items'} available
                </p>
              )}
            </div>

            {!trimmedQuery && selectedCategoryId && (
              <button
                type="button"
                onClick={() => {
                  triggerHaptic(10);
                  setSelectedCategoryId(null);
                }}
                className="inline-flex items-center gap-1 rounded-full bg-white border border-[#16A34A] px-3 py-1.5 text-xs font-extrabold text-[#16A34A] shadow-2xs active:scale-95 transition-transform shrink-0 whitespace-nowrap"
              >
                All Items
              </button>
            )}
          </div>

          {/* 2-Column Product Grid */}
          {loading ? (
            <div className="grid grid-cols-2 gap-3">
              {[0, 1, 2, 3, 4, 5].map((i) => (
                <div
                  key={i}
                  className="rounded-2xl bg-white border border-neutral-200/70 p-2.5 space-y-2.5 animate-pulse"
                >
                  <div className="aspect-square w-full rounded-xl bg-neutral-200/70" />
                  <div className="h-3 w-12 rounded bg-neutral-200/80" />
                  <div className="h-4 w-full rounded bg-neutral-200/80" />
                  <div className="flex items-center justify-between pt-1">
                    <div className="h-4 w-10 rounded bg-neutral-200/80" />
                    <div className="h-8 w-16 rounded-lg bg-neutral-200/80" />
                  </div>
                </div>
              ))}
            </div>
          ) : filteredItems.length === 0 ? (
            <div className="rounded-2xl bg-white border border-neutral-200/70 p-8 text-center space-y-2.5">
              <div className="w-12 h-12 rounded-2xl bg-[#16A34A]/10 text-[#16A34A] flex items-center justify-center mx-auto">
                <ShoppingBag className="w-6 h-6" />
              </div>
              <p className="font-display text-sm font-bold text-[#1C1C1C]">
                {trimmedQuery
                  ? 'No matching items found'
                  : selectedCategory
                    ? 'No items in this category yet'
                    : 'No items available right now'}
              </p>
              <p className="text-xs text-neutral-500">
                {trimmedQuery
                  ? `We couldn't find any available item matching "${searchQuery.trim()}".`
                  : selectedCategory
                    ? `Try checking another category or view all available essentials.`
                    : 'No daily essentials are currently available at this store.'}
              </p>
              {(trimmedQuery || selectedCategoryId) && (
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic(10);
                    setSearchQuery('');
                    setSelectedCategoryId(null);
                  }}
                  className="mt-1 inline-flex items-center justify-center rounded-xl bg-[#16A34A] text-white px-4 py-2 text-xs font-extrabold active:scale-95 transition-transform"
                >
                  Show All Items
                </button>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-3">
              {filteredItems.map((gItem) => {
                const qty = Math.max(0, Math.floor(groceryQuantities[gItem.id] || 0));
                const showImg =
                  Boolean(gItem.image_url?.trim()) && !failedImages[gItem.id];

                return (
                  <article
                    key={gItem.id}
                    className="rounded-2xl bg-white border border-neutral-200/75 shadow-2xs p-2.5 flex flex-col justify-between gap-2.5"
                  >
                    <div className="space-y-2">
                      <div className="relative aspect-square w-full rounded-xl bg-[#F4F5F7] overflow-hidden flex items-center justify-center">
                        {showImg ? (
                          <img
                            src={gItem.image_url}
                            alt={gItem.name}
                            loading="lazy"
                            decoding="async"
                            referrerPolicy="no-referrer"
                            onError={() =>
                              setFailedImages((prev) => ({
                                ...prev,
                                [gItem.id]: true,
                              }))
                            }
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <ShoppingBag className="w-8 h-8 text-neutral-300" />
                        )}
                      </div>

                      <div className="space-y-0.5 px-0.5">
                        {gItem.unit && (
                          <p className="text-[11px] font-medium text-neutral-500 truncate">
                            {gItem.unit}
                          </p>
                        )}
                        <h4 className="text-xs font-bold text-[#1C1C1C] leading-snug line-clamp-2 min-h-[2rem]">
                          {gItem.name}
                        </h4>
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-2 px-0.5 pt-0.5">
                      <span className="text-sm font-extrabold text-[#1C1C1C] tabular-nums">
                        ₹{formatCurrency(gItem.price)}
                      </span>

                      {qty === 0 ? (
                        <button
                          type="button"
                          onClick={() => onIncrementItem(gItem.id)}
                          aria-label={`Add ${gItem.name}`}
                          className="min-h-[34px] min-w-[66px] px-3 rounded-lg border border-[#16A34A] bg-white text-[#16A34A] text-xs font-extrabold tracking-wide active:scale-95 transition-transform shadow-2xs"
                        >
                          ADD
                        </button>
                      ) : (
                        <div className="min-h-[34px] rounded-lg bg-[#16A34A] text-white flex items-center justify-between px-1 gap-1 shadow-xs">
                          <button
                            type="button"
                            onClick={() => onDecrementItem(gItem.id)}
                            aria-label={
                              qty === 1
                                ? `Remove ${gItem.name}`
                                : `Decrease ${gItem.name}`
                            }
                            className="w-6 h-7 flex items-center justify-center active:scale-90 transition-transform"
                          >
                            <Minus className="w-3.5 h-3.5 stroke-[2.5]" />
                          </button>
                          <span className="text-xs font-extrabold tabular-nums min-w-[16px] text-center">
                            {qty}
                          </span>
                          <button
                            type="button"
                            onClick={() => onIncrementItem(gItem.id)}
                            aria-label={`Add one more ${gItem.name}`}
                            className="w-6 h-7 flex items-center justify-center active:scale-90 transition-transform"
                          >
                            <Plus className="w-3.5 h-3.5 stroke-[2.5]" />
                          </button>
                        </div>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      </div>

      {/* Floating Bottom Summary Bar */}
      {totalGroceryQty > 0 && (
        <div className="fixed bottom-0 left-0 right-0 z-30 max-w-md mx-auto w-full px-4 pb-4 pt-2 pointer-events-none">
          <div className="pointer-events-auto rounded-2xl bg-[#16A34A] text-white shadow-xl shadow-[#16A34A]/30 px-4 py-3 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-xs font-extrabold tabular-nums leading-tight truncate">
                {totalGroceryQty} Grocery {totalGroceryQty === 1 ? 'Item' : 'Items'} • ₹
                {formatCurrency(totalGroceryAmount)}
              </p>
              <p className="text-[10.5px] font-medium text-green-100 leading-tight mt-0.5">
                + ₹{GROCERY_ADDON_FEE} Multi-Stop Fee at checkout
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                triggerHaptic(15);
                onClose();
              }}
              className="inline-flex items-center gap-1 rounded-xl bg-white text-[#16A34A] px-3.5 py-2 text-xs font-extrabold shadow-xs active:scale-95 transition-transform shrink-0 whitespace-nowrap"
            >
              <span>Back to Cart</span>
              <ArrowRight className="w-3.5 h-3.5 stroke-[2.5]" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
