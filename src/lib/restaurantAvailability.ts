import { Restaurant } from '../types';

export interface RestaurantAvailability {
  isOpen: boolean;
  reopenDay: 'today' | 'tomorrow';
  formattedOpenTime: string;
  opensAtLabel: string;
}

export function getIstMinutesOfDay(date: Date = new Date()): number {
  try {
    const formatter = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Kolkata',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    });
    const parts = formatter.formatToParts(date);
    const hourPart = parts.find((p) => p.type === 'hour')?.value;
    const minPart = parts.find((p) => p.type === 'minute')?.value;
    const hours = hourPart ? parseInt(hourPart, 10) : NaN;
    const mins = minPart ? parseInt(minPart, 10) : NaN;
    if (Number.isFinite(hours) && Number.isFinite(mins)) {
      return (hours % 24) * 60 + mins;
    }
  } catch {
    // Fallback to exact UTC + 5:30 offset if Intl timeZone is unavailable
  }
  const istDate = new Date(date.getTime() + 330 * 60_000);
  return istDate.getUTCHours() * 60 + istDate.getUTCMinutes();
}

export function parseTimeToMinutes(rawTime?: string | null): number | null {
  if (!rawTime) return null;
  const cleaned = String(rawTime).trim();
  if (!cleaned) return null;

  const amPmMatch = cleaned.match(/^(\d{1,2}):(\d{2})(?::\d{2}(?:\.\d+)?)?\s*(AM|PM)$/i);
  if (amPmMatch) {
    let hours = parseInt(amPmMatch[1], 10);
    const mins = parseInt(amPmMatch[2], 10);
    const period = amPmMatch[3].toUpperCase();
    if (!Number.isFinite(hours) || !Number.isFinite(mins) || hours < 1 || hours > 12 || mins < 0 || mins > 59) {
      return null;
    }
    if (period === 'AM') {
      hours = hours === 12 ? 0 : hours;
    } else {
      hours = hours === 12 ? 12 : hours + 12;
    }
    return hours * 60 + mins;
  }

  const h24Match = cleaned.match(
    /^(\d{1,2}):(\d{2})(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}(?::?\d{2})?)?$/i
  );
  if (h24Match) {
    const hours = parseInt(h24Match[1], 10);
    const mins = parseInt(h24Match[2], 10);
    if (hours === 24 && mins === 0) {
      return 1440;
    }
    if (!Number.isFinite(hours) || !Number.isFinite(mins) || hours < 0 || hours > 23 || mins < 0 || mins > 59) {
      return null;
    }
    return hours * 60 + mins;
  }

  return null;
}

export function formatMinutesAs12Hour(minutes: number | null, fallback = '9:00 AM'): string {
  if (minutes === null || !Number.isFinite(minutes)) return fallback;
  const wrapped = ((Math.round(minutes) % 1440) + 1440) % 1440;
  const h24 = Math.floor(wrapped / 60);
  const mins = wrapped % 60;
  const period = h24 >= 12 ? 'PM' : 'AM';
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${h12}:${String(mins).padStart(2, '0')} ${period}`;
}

export function getRestaurantAvailability(
  restaurant: Pick<Restaurant, 'is_open' | 'is_online' | 'open_time' | 'close_time'>,
  now: Date = new Date()
): RestaurantAvailability {
  const openMin = parseTimeToMinutes(restaurant.open_time);
  const closeMin = parseTimeToMinutes(restaurant.close_time);
  const formattedOpenTime = formatMinutesAs12Hour(openMin, '9:00 AM');
  const hasExplicitIsOnline =
    restaurant.is_online !== undefined && restaurant.is_online !== null;
  const isManuallyOffline = hasExplicitIsOnline
    ? restaurant.is_online === false
    : restaurant.is_open === false;

  if (isManuallyOffline) {
    return {
      isOpen: false,
      reopenDay: 'tomorrow',
      formattedOpenTime,
      opensAtLabel: `Opens tomorrow at ${formattedOpenTime}`,
    };
  }

  const nowMin = getIstMinutesOfDay(now);

  if (openMin !== null && closeMin !== null) {
    if (openMin === closeMin) {
      return {
        isOpen: true,
        reopenDay: 'today',
        formattedOpenTime,
        opensAtLabel: `Opens today at ${formattedOpenTime}`,
      };
    }

    if (openMin < closeMin) {
      const isOpen = nowMin >= openMin && nowMin < closeMin;
      if (isOpen) {
        return {
          isOpen: true,
          reopenDay: 'today',
          formattedOpenTime,
          opensAtLabel: `Opens today at ${formattedOpenTime}`,
        };
      }
      const reopenDay = nowMin < openMin ? 'today' : 'tomorrow';
      return {
        isOpen: false,
        reopenDay,
        formattedOpenTime,
        opensAtLabel: `Opens ${reopenDay} at ${formattedOpenTime}`,
      };
    }

    // Overnight schedule (e.g. 11:00 AM to 02:00 AM)
    const isOpen = nowMin >= openMin || nowMin < closeMin;
    if (isOpen) {
      return {
        isOpen: true,
        reopenDay: 'today',
        formattedOpenTime,
        opensAtLabel: `Opens today at ${formattedOpenTime}`,
      };
    }
    return {
      isOpen: false,
      reopenDay: 'today',
      formattedOpenTime,
      opensAtLabel: `Opens today at ${formattedOpenTime}`,
    };
  }

  if (openMin !== null && nowMin < openMin) {
    return {
      isOpen: false,
      reopenDay: 'today',
      formattedOpenTime,
      opensAtLabel: `Opens today at ${formattedOpenTime}`,
    };
  }

  if (closeMin !== null && nowMin >= closeMin) {
    return {
      isOpen: false,
      reopenDay: 'tomorrow',
      formattedOpenTime,
      opensAtLabel: `Opens tomorrow at ${formattedOpenTime}`,
    };
  }

  return {
    isOpen: true,
    reopenDay: 'today',
    formattedOpenTime,
    opensAtLabel: `Opens today at ${formattedOpenTime}`,
  };
}

export function isRestaurantOpen(
  restaurant: Pick<Restaurant, 'is_open' | 'is_online' | 'open_time' | 'close_time'>,
  now: Date = new Date()
): boolean {
  return getRestaurantAvailability(restaurant, now).isOpen;
}

export function isRestaurantCurrentlyOpen(
  restaurant: Pick<Restaurant, 'is_open' | 'is_online' | 'open_time' | 'close_time'>,
  now: Date = new Date()
): boolean {
  return isRestaurantOpen(restaurant, now);
}
