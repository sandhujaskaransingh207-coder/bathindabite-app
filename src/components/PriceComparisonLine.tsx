import React, { useEffect, useState } from 'react';
import { MenuItem } from '../types';

export interface PriceComparisonMetrics {
  percentLower: number;
  otherMin: number;
  otherMax: number;
  hasExplicitOtherPrice: boolean;
}

export function isCustomisablePortionItem(
  item: Pick<MenuItem, 'is_customisable' | 'half_price' | 'full_price'>
): boolean {
  return (
    item.is_customisable === true &&
    item.half_price != null &&
    Number.isFinite(Number(item.half_price)) &&
    Number(item.half_price) > 0 &&
    item.full_price != null &&
    Number.isFinite(Number(item.full_price)) &&
    Number(item.full_price) > 0
  );
}

export function buildPortionMenuItem(
  item: MenuItem,
  portion: 'Half' | 'Full'
): MenuItem {
  const chosenPrice =
    portion === 'Half'
      ? Number(item.half_price ?? getItemSellingPrice(item))
      : Number(item.full_price ?? getItemSellingPrice(item));
  const cleanBaseName = item.name.replace(/\s*\((Half|Full)\)\s*$/i, '').trim();
  const baseId = item.base_item_id || item.id;

  return {
    ...item,
    id: `${baseId}::${portion.toLowerCase()}`,
    base_item_id: baseId,
    selected_portion: portion,
    name: `${cleanBaseName} (${portion})`,
    price: chosenPrice,
    app_price: chosenPrice,
    discount_price: null,
    is_customisable: false,
  };
}

export function getCustomerAppPrice(
  item: Pick<MenuItem, 'price' | 'app_price' | 'half_price'>
): number {
  if (
    item.app_price != null &&
    Number.isFinite(Number(item.app_price)) &&
    Number(item.app_price) > 0
  ) {
    return Number(item.app_price);
  }
  const base = Number(item.price) || 0;
  if (base > 0) return base;
  if (
    item.half_price != null &&
    Number.isFinite(Number(item.half_price)) &&
    Number(item.half_price) > 0
  ) {
    return Number(item.half_price);
  }
  return 0;
}

export function getItemSellingPrice(
  item: Pick<MenuItem, 'price' | 'app_price' | 'discount_price' | 'half_price'>
): number {
  const appPrice = getCustomerAppPrice(item);
  const discountPrice =
    item.discount_price != null && Number(item.discount_price) > 0
      ? Number(item.discount_price)
      : null;

  if (discountPrice !== null && discountPrice < appPrice) {
    return discountPrice;
  }
  return appPrice;
}

export function getMenuItemPriceMetrics(
  item: Pick<MenuItem, 'price' | 'app_price' | 'discount_price' | 'other_app_price'>
): PriceComparisonMetrics {
  const appPrice = getCustomerAppPrice(item);
  const sellingPrice = getItemSellingPrice(item);
  const discountPrice =
    item.discount_price != null && Number(item.discount_price) > 0
      ? Number(item.discount_price)
      : null;

  if (
    typeof item.other_app_price === 'number' &&
    Number.isFinite(item.other_app_price) &&
    item.other_app_price > appPrice
  ) {
    const otherAppPrice = Math.round(item.other_app_price);
    const percentLower = Math.max(
      1,
      Math.round(((otherAppPrice - appPrice) / otherAppPrice) * 100)
    );
    return {
      percentLower,
      otherMin: otherAppPrice,
      otherMax: otherAppPrice,
      hasExplicitOtherPrice: true,
    };
  }

  const explicitOther =
    typeof item.other_app_price === 'number' &&
    Number.isFinite(item.other_app_price) &&
    item.other_app_price > sellingPrice
      ? Math.round(item.other_app_price)
      : discountPrice !== null && discountPrice > sellingPrice
        ? Math.round(discountPrice)
        : appPrice > sellingPrice
          ? Math.round(appPrice)
          : null;

  if (explicitOther !== null) {
    const percentLower = Math.max(
      1,
      Math.round(((explicitOther - sellingPrice) / explicitOther) * 100)
    );
    return {
      percentLower,
      otherMin: explicitOther,
      otherMax: explicitOther,
      hasExplicitOtherPrice: true,
    };
  }

  const basePrice = sellingPrice > 0 ? sellingPrice : appPrice;
  const otherMin = Math.round(basePrice * 1.2);
  const otherMax = Math.round(basePrice * 1.25);
  const percentLower =
    otherMax > basePrice
      ? Math.max(1, Math.round(((otherMax - basePrice) / otherMax) * 100))
      : 20;

  return {
    percentLower,
    otherMin,
    otherMax,
    hasExplicitOtherPrice: false,
  };
}

// Shared synchronized 2.5s toggle so all menu item comparison lines crossfade cleanly together
let currentShowOtherApps = false;
let sharedTimerId: number | null = null;
const listeners = new Set<(val: boolean) => void>();

function subscribeComparisonToggle(cb: (val: boolean) => void): () => void {
  listeners.add(cb);

  if (sharedTimerId === null && typeof window !== 'undefined') {
    sharedTimerId = window.setInterval(() => {
      currentShowOtherApps = !currentShowOtherApps;
      listeners.forEach((listener) => listener(currentShowOtherApps));
    }, 2500);
  }

  return () => {
    listeners.delete(cb);
    if (listeners.size === 0 && sharedTimerId !== null && typeof window !== 'undefined') {
      window.clearInterval(sharedTimerId);
      sharedTimerId = null;
    }
  };
}

function usePriceComparisonToggle(): boolean {
  const [showOtherApps, setShowOtherApps] = useState<boolean>(currentShowOtherApps);

  useEffect(() => {
    setShowOtherApps(currentShowOtherApps);
    return subscribeComparisonToggle(setShowOtherApps);
  }, []);

  return showOtherApps;
}

export const PriceComparisonLine: React.FC<{
  item: Pick<MenuItem, 'price' | 'app_price' | 'discount_price' | 'other_app_price'>;
}> = ({ item }) => {
  const showOtherApps = usePriceComparisonToggle();
  const { percentLower, otherMin, otherMax, hasExplicitOtherPrice } =
    getMenuItemPriceMetrics(item);

  return (
    <div className="grid items-center overflow-hidden min-h-[18px]" aria-live="off">
      <span
        className={`col-start-1 row-start-1 inline-flex items-center gap-1 text-[11.5px] font-bold text-[#D81B60] tabular-nums transition-all duration-300 ease-in-out whitespace-nowrap ${
          showOtherApps
            ? 'opacity-0 -translate-y-1 pointer-events-none'
            : 'opacity-100 translate-y-0'
        }`}
      >
        <span aria-hidden="true">👀</span>
        <span>Our app: {percentLower}% lower</span>
      </span>

      <span
        className={`col-start-1 row-start-1 inline-flex items-center gap-1 text-[11.5px] font-medium text-[#6B7280] tabular-nums transition-all duration-300 ease-in-out whitespace-nowrap ${
          showOtherApps
            ? 'opacity-100 translate-y-0'
            : 'opacity-0 translate-y-1 pointer-events-none'
        }`}
      >
        <span aria-hidden="true">👀</span>
        <span>
          {hasExplicitOtherPrice
            ? `Other apps: ₹${otherMin}`
            : `Other apps: ₹${otherMin}~${otherMax}`}
        </span>
      </span>
    </div>
  );
};
