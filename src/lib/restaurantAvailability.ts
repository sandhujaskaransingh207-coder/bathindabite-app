import { Restaurant } from '../types';

export type RestaurantStatusKind = 'open' | 'on_break' | 'closed';

export interface RestaurantAvailability {
  status: RestaurantStatusKind;
  isOpen: boolean;
  isOnBreak: boolean;
  isClosed: boolean;
  breakUntilDate: Date | null;
  formattedBreakTime: string | null;
  badgeLabel: string | null;
}

export type RestaurantAvailabilityInput = Pick<
  Restaurant,
  'is_online' | 'break_until'
>;

export function parseBreakUntilDate(rawBreakUntil?: string | null): Date | null {
  if (!rawBreakUntil) return null;
  const cleaned = String(rawBreakUntil).trim();
  if (!cleaned) return null;

  // Handle numeric epoch timestamps if ever provided
  if (/^\d{10,13}$/.test(cleaned)) {
    const numeric = Number(cleaned);
    const ms = cleaned.length === 10 ? numeric * 1000 : numeric;
    const d = new Date(ms);
    return Number.isFinite(d.getTime()) ? d : null;
  }

  // Normalize Postgres space-separated timestamp strings ("YYYY-MM-DD HH:mm:ss+00")
  const normalized = cleaned.includes('T') ? cleaned : cleaned.replace(' ', 'T');
  const parsed = new Date(normalized);
  return Number.isFinite(parsed.getTime()) ? parsed : null;
}

export function formatBreakUntilTime(date: Date): string {
  try {
    const formatted = new Intl.DateTimeFormat('en-US', {
      timeZone: 'Asia/Kolkata',
      hour: 'numeric',
      minute: '2-digit',
      hour12: true,
    }).format(date);
    return formatted.replace(/\b(am|pm)\b/i, (m) => m.toUpperCase());
  } catch {
    const istDate = new Date(date.getTime() + 330 * 60_000);
    const h24 = istDate.getUTCHours();
    const mins = istDate.getUTCMinutes();
    const period = h24 >= 12 ? 'PM' : 'AM';
    const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
    return `${h12}:${String(mins).padStart(2, '0')} ${period}`;
  }
}

export function getRestaurantAvailability(
  restaurant: RestaurantAvailabilityInput,
  now: Date = new Date()
): RestaurantAvailability {
  const hasNoBreak =
    restaurant.break_until === null || restaurant.break_until === undefined;
  const breakUntilDate = hasNoBreak
    ? null
    : parseBreakUntilDate(restaurant.break_until);
  const isOpen =
    restaurant.is_online === true &&
    (hasNoBreak ||
      (breakUntilDate !== null && breakUntilDate.getTime() <= now.getTime()));

  if (isOpen) {
    return {
      status: 'open',
      isOpen: true,
      isOnBreak: false,
      isClosed: false,
      breakUntilDate: null,
      formattedBreakTime: null,
      badgeLabel: null,
    };
  }

  const futureBreakDate =
    breakUntilDate && breakUntilDate.getTime() > now.getTime()
      ? breakUntilDate
      : null;

  return {
    status: 'closed',
    isOpen: false,
    isOnBreak: false,
    isClosed: true,
    breakUntilDate: futureBreakDate,
    formattedBreakTime: futureBreakDate
      ? formatBreakUntilTime(futureBreakDate)
      : null,
    badgeLabel: 'CURRENTLY CLOSED',
  };
}

export function isRestaurantOpen(
  restaurant: RestaurantAvailabilityInput,
  now: Date = new Date()
): boolean {
  return getRestaurantAvailability(restaurant, now).isOpen;
}

export function isRestaurantCurrentlyOpen(
  restaurant: RestaurantAvailabilityInput,
  now: Date = new Date()
): boolean {
  return isRestaurantOpen(restaurant, now);
}

/**
 * Returns milliseconds until the earliest upcoming break_until expires across the given restaurants.
 * Returns null if no restaurant is currently on break.
 */
export function getMsUntilNextBreakExpiry(
  restaurants: RestaurantAvailabilityInput[],
  nowMs: number = Date.now()
): number | null {
  let nearestMs: number | null = null;
  for (const rest of restaurants) {
    if (rest.is_online !== true) continue;
    const d = parseBreakUntilDate(rest.break_until);
    if (!d) continue;
    const diff = d.getTime() - nowMs;
    if (diff > 0 && (nearestMs === null || diff < nearestMs)) {
      nearestMs = diff;
    }
  }
  return nearestMs;
}
