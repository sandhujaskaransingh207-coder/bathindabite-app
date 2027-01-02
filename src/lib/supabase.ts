import { createClient, SupabaseClient } from '@supabase/supabase-js';
import {
  DELIVERY_GST_RATE,
  FOOD_GST_RATE,
  SAMPLE_GROCERY_ITEMS,
  SAMPLE_MENU_ITEMS,
  SAMPLE_RESTAURANTS,
} from '../data/bathindaData';
import {
  AppSettings,
  CustomerSession,
  GroceryItem,
  MenuItem,
  Order,
  OrderStatus,
  Restaurant,
} from '../types';
import {
  getCategoryQueryTerms,
  menuItemMatchesCategory,
} from './categoryMatch';
import { isRestaurantOpen } from './restaurantAvailability';

function cleanEnvValue(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.trim().replace(/^['"]+|['"]+$/g, '').trim();
}

function isValidHttpUrl(value: string): boolean {
  if (!value) return false;
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

const supabaseUrl = cleanEnvValue(import.meta.env.VITE_SUPABASE_URL);
const supabaseAnonKey = cleanEnvValue(import.meta.env.VITE_SUPABASE_ANON_KEY);

export const isSupabaseConfigured = Boolean(
  isValidHttpUrl(supabaseUrl) && supabaseAnonKey.length > 0
);

export const supabase: SupabaseClient | null = isSupabaseConfigured
  ? createClient(supabaseUrl, supabaseAnonKey)
  : null;

function isNetworkFetchFailure(err: unknown): boolean {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return true;
  if (!err || typeof err !== 'object') {
    const msg = String(err || '').toLowerCase();
    return (
      msg.includes('failed to fetch') ||
      msg.includes('networkerror') ||
      msg.includes('network request failed') ||
      msg.includes('load failed')
    );
  }
  const obj = err as { message?: unknown; details?: unknown; name?: unknown };
  const combined = `${String(obj.name || '')} ${String(obj.message || '')} ${String(obj.details || '')}`.toLowerCase();
  return (
    combined.includes('failed to fetch') ||
    combined.includes('networkerror') ||
    combined.includes('network request failed') ||
    combined.includes('load failed') ||
    combined.includes('err_internet_disconnected') ||
    combined.includes('err_name_not_resolved')
  );
}

function logSupabaseIssue(context: string, err: unknown, extra?: Record<string, unknown>) {
  if (isNetworkFetchFailure(err)) {
    if (extra) {
      console.warn(`${context} (network unavailable):`, err, extra);
    } else {
      console.warn(`${context} (network unavailable):`, err);
    }
    return;
  }
  if (extra) {
    console.error(`${context}:`, err, extra);
  } else {
    console.error(`${context}:`, err);
  }
}

function sleepMs(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

const LOCAL_ORDERS_KEY = 'bathindabite_local_orders_v1';
const LOCAL_CUSTOMER_KEY = 'bathindabite_customer_session_v1';
const LOCAL_RESTAURANTS_CACHE_KEY = 'bathindabite_restaurants_cache_v2';
const LOCAL_ITEM_ORDER_COUNTS_KEY = 'bathindabite_local_item_order_counts_v1';
const LOCAL_MENU_CACHE_KEY = 'bathindabite_menu_cache_v2';
const LOCAL_APP_SETTINGS_KEY = 'bathindabite_app_settings_v1';
const MAX_CACHED_MENUS = 12;
const MOCK_RESTAURANT_IDS = new Set(SAMPLE_RESTAURANTS.map((r) => r.id));

let inMemoryAppSettings: AppSettings | null = null;
let inMemoryMenuCache: Record<string, MenuItem[]> | null = null;

interface StoredMenuEntry {
  items: MenuItem[];
  updatedAt: number;
}

export function getCachedMenuCache(): Record<string, MenuItem[]> {
  if (inMemoryMenuCache) return inMemoryMenuCache;
  try {
    const raw = localStorage.getItem(LOCAL_MENU_CACHE_KEY);
    if (!raw) {
      inMemoryMenuCache = {};
      return inMemoryMenuCache;
    }
    const parsed = JSON.parse(raw) as Record<string, StoredMenuEntry | MenuItem[]>;
    const hydrated: Record<string, MenuItem[]> = {};
    if (parsed && typeof parsed === 'object') {
      for (const [restId, entry] of Object.entries(parsed)) {
        if (Array.isArray(entry)) {
          hydrated[restId] = entry;
        } else if (entry && Array.isArray(entry.items)) {
          hydrated[restId] = entry.items;
        }
      }
    }
    inMemoryMenuCache = hydrated;
    return hydrated;
  } catch {
    inMemoryMenuCache = {};
    return inMemoryMenuCache;
  }
}

export function saveRestaurantMenuCache(restaurantId: string, items: MenuItem[]): void {
  if (!restaurantId) return;
  const current = { ...getCachedMenuCache(), [restaurantId]: items };
  inMemoryMenuCache = current;
  try {
    const raw = localStorage.getItem(LOCAL_MENU_CACHE_KEY);
    const parsed: Record<string, StoredMenuEntry> = raw ? JSON.parse(raw) : {};
    const nextStore: Record<string, StoredMenuEntry> = {
      ...(parsed && typeof parsed === 'object' ? parsed : {}),
      [restaurantId]: { items, updatedAt: Date.now() },
    };
    const entries = Object.entries(nextStore).sort(
      (a, b) => (b[1]?.updatedAt || 0) - (a[1]?.updatedAt || 0)
    );
    const trimmed = Object.fromEntries(entries.slice(0, MAX_CACHED_MENUS));
    localStorage.setItem(LOCAL_MENU_CACHE_KEY, JSON.stringify(trimmed));
  } catch {
    // ignore storage quota errors
  }
}

export function getCachedAppSettings(): AppSettings | null {
  if (inMemoryAppSettings) return inMemoryAppSettings;
  try {
    const raw = localStorage.getItem(LOCAL_APP_SETTINGS_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as AppSettings;
    if (!parsed || typeof parsed !== 'object') return null;
    inMemoryAppSettings = parsed;
    return parsed;
  } catch {
    return null;
  }
}

function saveAppSettingsCache(settings: AppSettings): void {
  inMemoryAppSettings = settings;
  try {
    localStorage.setItem(LOCAL_APP_SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // ignore storage errors
  }
}

function readLocalItemOrderCounts(): Record<string, number> {
  try {
    const raw = localStorage.getItem(LOCAL_ITEM_ORDER_COUNTS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, number>) : {};
  } catch {
    return {};
  }
}

function writeLocalItemOrderCounts(counts: Record<string, number>): void {
  try {
    localStorage.setItem(LOCAL_ITEM_ORDER_COUNTS_KEY, JSON.stringify(counts));
  } catch {
    // ignore storage errors
  }
}

export function getCachedRestaurants(): Restaurant[] {
  try {
    const raw = localStorage.getItem(LOCAL_RESTAURANTS_CACHE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed) || parsed.length === 0) return [];
    const list = parsed as Restaurant[];
    if (isSupabaseConfigured) {
      return list.filter((r) => Boolean(r?.id) && !MOCK_RESTAURANT_IDS.has(String(r.id)));
    }
    return list;
  } catch {
    return [];
  }
}

export function saveRestaurantsCache(restaurants: Restaurant[]): void {
  try {
    if (!Array.isArray(restaurants) || restaurants.length === 0) return;
    const toStore = isSupabaseConfigured
      ? restaurants.filter((r) => Boolean(r?.id) && !MOCK_RESTAURANT_IDS.has(String(r.id)))
      : restaurants;
    if (toStore.length > 0) {
      localStorage.setItem(LOCAL_RESTAURANTS_CACHE_KEY, JSON.stringify(toStore));
    }
  } catch {
    // ignore storage quota errors
  }
}

function readLocalOrders(): Order[] {
  try {
    const raw = localStorage.getItem(LOCAL_ORDERS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeLocalOrders(orders: Order[]) {
  try {
    localStorage.setItem(LOCAL_ORDERS_KEY, JSON.stringify(orders));
    window.dispatchEvent(new CustomEvent('bathindabite-orders-updated'));
  } catch {
    // ignore storage quota issues
  }
}

export function formatIndianPhone(rawPhone: string): {
  formattedPhone: string;
  phone10: string;
} {
  const digits = String(rawPhone || '').replace(/\D/g, '');
  const phone10 = digits.length >= 10 ? digits.slice(-10) : digits;
  const formattedPhone = phone10.length === 10 ? `91${phone10}` : digits;
  return { formattedPhone, phone10 };
}

export function getSavedSession(): CustomerSession | null {
  try {
    const raw = localStorage.getItem(LOCAL_CUSTOMER_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<CustomerSession>;
    const { formattedPhone, phone10 } = formatIndianPhone(String(parsed?.phone || ''));
    if (phone10.length !== 10 || parsed?.is_logged_in === false) return null;
    return {
      id: parsed.id ? String(parsed.id) : undefined,
      phone: formattedPhone,
      name: parsed.name?.trim() || 'Bathinda Foodie',
      saved_address: parsed.saved_address || '',
      house_landmark: parsed.house_landmark || '',
      locality: parsed.locality || 'Model Town Phase 1',
      customer_lat:
        parsed.customer_lat != null && Number.isFinite(Number(parsed.customer_lat))
          ? Number(parsed.customer_lat)
          : null,
      customer_lng:
        parsed.customer_lng != null && Number.isFinite(Number(parsed.customer_lng))
          ? Number(parsed.customer_lng)
          : null,
      verified_at: parsed.verified_at || new Date().toISOString(),
      is_logged_in: true,
      msg91_token: typeof parsed.msg91_token === 'string' ? parsed.msg91_token : undefined,
    };
  } catch {
    return null;
  }
}

export function saveSessionLocally(session: CustomerSession | null) {
  try {
    if (!session) {
      localStorage.removeItem(LOCAL_CUSTOMER_KEY);
    } else {
      localStorage.setItem(
        LOCAL_CUSTOMER_KEY,
        JSON.stringify({
          ...session,
          is_logged_in: true,
        })
      );
    }
  } catch {
    // ignore
  }
}

export async function upsertCustomerProfile(customer: {
  id?: string;
  phone: string;
  name: string;
  saved_address: string;
  house_landmark?: string;
  locality: string;
  customer_lat?: number | null;
  customer_lng?: number | null;
}): Promise<void> {
  const { formattedPhone, phone10 } = formatIndianPhone(customer.phone);
  const existing = getSavedSession();
  const isSameUser =
    existing != null && formatIndianPhone(existing.phone).phone10 === phone10;

  const resolvedName =
    customer.name && customer.name !== 'Bathinda Foodie'
      ? customer.name
      : isSameUser && existing?.name
        ? existing.name
        : customer.name || 'Bathinda Foodie';

  const resolvedAddress =
    customer.saved_address?.trim()
      ? customer.saved_address
      : isSameUser && existing?.saved_address
        ? existing.saved_address
        : '';

  const resolvedLandmark =
    customer.house_landmark !== undefined
      ? customer.house_landmark
      : isSameUser
        ? existing?.house_landmark || ''
        : '';

  const resolvedLocality =
    customer.locality || (isSameUser ? existing?.locality : '') || 'Model Town Phase 1';

  const resolvedLat =
    customer.customer_lat !== undefined
      ? customer.customer_lat
      : isSameUser
        ? existing?.customer_lat ?? null
        : null;

  const resolvedLng =
    customer.customer_lng !== undefined
      ? customer.customer_lng
      : isSameUser
        ? existing?.customer_lng ?? null
        : null;

  saveSessionLocally({
    id: customer.id || (isSameUser ? existing?.id : undefined),
    phone: formattedPhone,
    name: resolvedName,
    saved_address: resolvedAddress,
    house_landmark: resolvedLandmark,
    locality: resolvedLocality,
    customer_lat: resolvedLat,
    customer_lng: resolvedLng,
    verified_at:
      (isSameUser ? existing?.verified_at : undefined) || new Date().toISOString(),
    is_logged_in: true,
    msg91_token: isSameUser ? existing?.msg91_token : undefined,
  });

  if (!supabase) return;
  try {
    const { error } = await supabase
      .from('customers')
      .upsert(
        {
          phone: formattedPhone,
          name: resolvedName,
          saved_address: resolvedAddress,
          locality: resolvedLocality,
          customer_lat: resolvedLat,
          customer_lng: resolvedLng,
        },
        { onConflict: 'phone' }
      )
      .select()
      .single();

    if (error) {
      logSupabaseIssue('Supabase customers profile upsert error', error);
      if (!isNetworkFetchFailure(error)) {
        // Fallback if customer_lat/customer_lng columns haven't been added yet
        const retry = await supabase
          .from('customers')
          .upsert(
            {
              phone: formattedPhone,
              name: resolvedName,
              saved_address: resolvedAddress,
              locality: resolvedLocality,
            },
            { onConflict: 'phone' }
          )
          .select()
          .single();
        if (retry.error) {
          logSupabaseIssue('Supabase customers profile fallback upsert error', retry.error);
        }
      }
    }
  } catch (err) {
    logSupabaseIssue('Supabase customers profile unexpected error', err);
  }
}

export async function ensureCustomerRecord(
  rawPhone: string,
  msg91Token?: string
): Promise<CustomerSession> {
  const { formattedPhone, phone10 } = formatIndianPhone(rawPhone);
  const existingLocal = getSavedSession();
  const matchingLocal =
    existingLocal && formatIndianPhone(existingLocal.phone).phone10 === phone10
      ? existingLocal
      : null;
  const nowIso = new Date().toISOString();

  if (supabase && phone10.length === 10) {
    try {
      let customerRow: Record<string, unknown> | null = null;

      const { data, error } = await supabase
        .from('customers')
        .upsert({ phone: formattedPhone }, { onConflict: 'phone' })
        .select()
        .single();

      if (error) {
        logSupabaseIssue('Supabase customers upsert error', error);

        // Fallback lookup/insert if customers.phone has no UNIQUE constraint (42P10)
        if (error.code === '42P10') {
          const { data: existingRow, error: selectErr } = await supabase
            .from('customers')
            .select()
            .eq('phone', formattedPhone)
            .maybeSingle();

          if (selectErr) {
            logSupabaseIssue('Supabase customers fallback select error', selectErr);
          } else if (existingRow) {
            customerRow = existingRow as Record<string, unknown>;
          } else {
            const { data: insertedRow, error: insertErr } = await supabase
              .from('customers')
              .insert({ phone: formattedPhone })
              .select()
              .single();

            if (insertErr) {
              logSupabaseIssue('Supabase customers fallback insert error', insertErr);
            } else if (insertedRow) {
              customerRow = insertedRow as Record<string, unknown>;
            }
          }
        }
      } else if (data) {
        customerRow = data as Record<string, unknown>;
      }

      if (customerRow) {
        const dbLat =
          customerRow.customer_lat != null && Number.isFinite(Number(customerRow.customer_lat))
            ? Number(customerRow.customer_lat)
            : null;
        const dbLng =
          customerRow.customer_lng != null && Number.isFinite(Number(customerRow.customer_lng))
            ? Number(customerRow.customer_lng)
            : null;

        const rowName = customerRow.name ? String(customerRow.name) : '';
        const session: CustomerSession = {
          id: customerRow.id ? String(customerRow.id) : undefined,
          phone: customerRow.phone ? String(customerRow.phone) : formattedPhone,
          name:
            rowName && rowName !== 'Bathinda Foodie'
              ? rowName
              : matchingLocal?.name || rowName || 'Bathinda Foodie',
          saved_address:
            matchingLocal?.saved_address ||
            (customerRow.saved_address ? String(customerRow.saved_address) : ''),
          house_landmark: matchingLocal?.house_landmark || '',
          locality:
            matchingLocal?.locality ||
            (customerRow.locality ? String(customerRow.locality) : 'Model Town Phase 1'),
          customer_lat: matchingLocal?.customer_lat ?? dbLat,
          customer_lng: matchingLocal?.customer_lng ?? dbLng,
          verified_at: nowIso,
          is_logged_in: true,
          msg91_token: msg91Token || matchingLocal?.msg91_token,
        };
        saveSessionLocally(session);
        return session;
      }
    } catch (err) {
      logSupabaseIssue('Supabase ensureCustomerRecord unexpected error', err);
    }
  }

  const fallbackSession: CustomerSession = {
    id: matchingLocal?.id,
    phone: formattedPhone,
    name: matchingLocal?.name || 'Bathinda Foodie',
    saved_address: matchingLocal?.saved_address || '',
    house_landmark: matchingLocal?.house_landmark || '',
    locality: matchingLocal?.locality || 'Model Town Phase 1',
    customer_lat: matchingLocal?.customer_lat ?? null,
    customer_lng: matchingLocal?.customer_lng ?? null,
    verified_at: nowIso,
    is_logged_in: true,
    msg91_token: msg91Token,
  };
  saveSessionLocally(fallbackSession);
  return fallbackSession;
}

export async function fetchCustomerProfile(phone: string): Promise<CustomerSession | null> {
  const { formattedPhone, phone10 } = formatIndianPhone(phone);
  const local = getSavedSession();
  const matchingLocal =
    local && formatIndianPhone(local.phone).phone10 === phone10 ? local : null;
  if (!supabase) return matchingLocal;

  try {
    const { data, error } = await supabase
      .from('customers')
      .select('*')
      .in('phone', [formattedPhone, phone10, `+${formattedPhone}`])
      .limit(1)
      .maybeSingle();

    if (error || !data) return matchingLocal;

    const mergedName =
      data.name && data.name !== 'Bathinda Foodie'
        ? data.name
        : matchingLocal?.name || data.name || 'Bathinda Foodie';

    const dbLat =
      data.customer_lat != null && Number.isFinite(Number(data.customer_lat))
        ? Number(data.customer_lat)
        : null;
    const dbLng =
      data.customer_lng != null && Number.isFinite(Number(data.customer_lng))
        ? Number(data.customer_lng)
        : null;

    const merged: CustomerSession = {
      id: data.id ? String(data.id) : matchingLocal?.id,
      phone: formattedPhone,
      name: mergedName,
      saved_address: matchingLocal?.saved_address || data.saved_address || '',
      house_landmark: matchingLocal?.house_landmark || '',
      locality: matchingLocal?.locality || data.locality || 'Model Town Phase 1',
      customer_lat: matchingLocal?.customer_lat ?? dbLat,
      customer_lng: matchingLocal?.customer_lng ?? dbLng,
      verified_at:
        matchingLocal?.verified_at || data.created_at || new Date().toISOString(),
      is_logged_in: true,
      msg91_token: matchingLocal?.msg91_token,
    };
    saveSessionLocally(merged);
    return merged;
  } catch {
    return matchingLocal;
  }
}

function parseOptionalBoolean(val: unknown): boolean | null {
  if (val === null || val === undefined || val === '') return null;
  if (typeof val === 'boolean') return val;
  if (typeof val === 'number') return val !== 0;
  if (typeof val === 'string') {
    const norm = val.trim().toLowerCase();
    if (norm === 'false' || norm === '0' || norm === 'no' || norm === 'f') return false;
    if (norm === 'true' || norm === '1' || norm === 'yes' || norm === 't') return true;
  }
  return Boolean(val);
}

export function mapRestaurantRow(row: Record<string, unknown>): Restaurant {
  const timeStr = String(row.delivery_time || '25-30 mins');
  const maxMinMatch = timeStr.match(/(\d+)\s*mins?/i);
  const maxMin = maxMinMatch ? parseInt(maxMinMatch[1], 10) : 30;
  const parsedIsOnline: boolean | null =
    row.is_online === true ? true : row.is_online === false ? false : null;
  const breakUntilStr =
    row.break_until !== undefined && row.break_until !== null && String(row.break_until).trim()
      ? String(row.break_until).trim()
      : null;
  const isPureVeg =
    row.is_pure_veg !== undefined && row.is_pure_veg !== null
      ? parseOptionalBoolean(row.is_pure_veg) === true
      : row.is_veg !== undefined && row.is_veg !== null
        ? parseOptionalBoolean(row.is_veg) === true
        : false;
  const rawImage =
    typeof row.image_url === 'string' && row.image_url.trim()
      ? row.image_url.trim()
      : typeof row.image === 'string' && row.image.trim()
        ? row.image.trim()
        : '';

  const parseStringList = (val: unknown): string[] => {
    if (Array.isArray(val)) return val.filter(Boolean).map((s) => String(s).trim()).filter(Boolean);
    if (typeof val === 'string' && val.trim()) {
      return val
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
    }
    return [];
  };

  const cuisinesList = parseStringList(row.cuisines ?? row.cuisine);
  const tagsList = parseStringList(row.tags ?? row.categories);
  const categoryStr =
    typeof row.category === 'string' && row.category.trim()
      ? row.category.trim()
      : '';
  const descriptionStr =
    typeof row.description === 'string' && row.description.trim()
      ? row.description.trim()
      : '';

  const rawLogo =
    typeof row.logo_url === 'string' && row.logo_url.trim()
      ? row.logo_url.trim()
      : typeof row.logo === 'string' && row.logo.trim()
        ? row.logo.trim()
        : '';
  const offerTextStr =
    typeof row.offer_text === 'string' && row.offer_text.trim()
      ? row.offer_text.trim()
      : typeof row.offer === 'string' && row.offer.trim()
        ? row.offer.trim()
        : '';
  const ratingCountVal =
    row.rating_count !== undefined && row.rating_count !== null && String(row.rating_count).trim() !== ''
      ? (row.rating_count as string | number)
      : row.reviews_count !== undefined && row.reviews_count !== null && String(row.reviews_count).trim() !== ''
        ? (row.reviews_count as string | number)
        : null;

  return {
    id: String(row.id),
    restaurant_id: row.restaurant_id ? String(row.restaurant_id) : undefined,
    name: String(row.name || 'Bathinda Kitchen'),
    locality: String(row.locality || row.area || row.address || 'Bathinda'),
    cuisines: cuisinesList,
    category: categoryStr || undefined,
    tags: tagsList.length > 0 ? tagsList : undefined,
    description: descriptionStr || undefined,
    image_url: rawImage,
    logo_url: rawLogo || null,
    offer_text: offerTextStr || null,
    is_online: parsedIsOnline,
    break_until: breakUntilStr,
    rating: Number(row.rating) || 4.2,
    rating_count: ratingCountVal,
    delivery_time: timeStr,
    min_order: Number(row.min_order) || 99,
    is_pure_veg: isPureVeg,
    starting_price: Number(row.starting_price) || 99,
    delivery_minutes_max: maxMin,
    latitude:
      row.latitude != null && Number.isFinite(Number(row.latitude))
        ? Number(row.latitude)
        : null,
    longitude:
      row.longitude != null && Number.isFinite(Number(row.longitude))
        ? Number(row.longitude)
        : null,
    paired_grocery_store_id: row.paired_grocery_store_id
      ? String(row.paired_grocery_store_id)
      : null,
    linked_grocery_store_id:
      row.linked_grocery_store_id != null &&
      String(row.linked_grocery_store_id).trim()
        ? String(row.linked_grocery_store_id).trim()
        : null,
  };
}

export function sortRestaurants(list: Restaurant[]): Restaurant[] {
  return [...list].sort((a, b) => {
    const aOpen = isRestaurantOpen(a);
    const bOpen = isRestaurantOpen(b);
    if (aOpen !== bOpen) return aOpen ? -1 : 1;
    if (b.rating !== a.rating) return b.rating - a.rating;
    return a.name.localeCompare(b.name);
  });
}

export async function fetchRestaurants(): Promise<Restaurant[]> {
  if (!supabase) {
    saveRestaurantsCache(SAMPLE_RESTAURANTS);
    return SAMPLE_RESTAURANTS;
  }

  const getFallbackRestaurants = (): Restaurant[] => {
    const cached = getCachedRestaurants();
    if (cached.length > 0) return cached;
    return SAMPLE_RESTAURANTS;
  };

  let lastError: unknown = null;
  const maxAttempts = 3;

  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    try {
      const { data, error } = await supabase.from('restaurants').select('*');

      if (!error) {
        if (!data || data.length === 0) {
          return [];
        }

        const mapped = sortRestaurants(
          data.map((row) => mapRestaurantRow(row as Record<string, unknown>))
        );

        saveRestaurantsCache(mapped);
        return mapped;
      }

      lastError = error;
      if (!isNetworkFetchFailure(error) || attempt === maxAttempts - 1) {
        logSupabaseIssue('Supabase restaurants query error', error);
        return getFallbackRestaurants();
      }
    } catch (err) {
      lastError = err;
      if (!isNetworkFetchFailure(err) || attempt === maxAttempts - 1) {
        logSupabaseIssue('Supabase restaurants unexpected error', err);
        return getFallbackRestaurants();
      }
    }

    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      break;
    }
    await sleepMs(attempt === 0 ? 450 : 1000);
  }

  if (lastError) {
    logSupabaseIssue('Supabase restaurants query error', lastError);
  }
  return getFallbackRestaurants();
}

function mapGroceryItemRow(row: Record<string, unknown>): GroceryItem {
  const storeRef = row.grocery_store_id ?? row.store_id ?? null;
  const rawInStock = row.in_stock;
  const rawIsAvailable = row.is_available;
  const isOutOfStock =
    rawInStock === false ||
    String(rawInStock).toLowerCase() === 'false' ||
    rawIsAvailable === false ||
    String(rawIsAvailable).toLowerCase() === 'false';
  const available = !isOutOfStock;
  return {
    id: String(row.id),
    grocery_store_id: storeRef ? String(storeRef) : null,
    name: String(row.name || 'Daily Essential'),
    category: row.category != null ? String(row.category).trim() : '',
    unit: row.unit ? String(row.unit) : '',
    price: Number(row.price) || 0,
    image_url: row.image_url ? String(row.image_url) : undefined,
    in_stock: available,
    is_available: available,
  };
}

const zoneGroceryStoreCache = new Map<
  string,
  { id: string | null; fetchedAt: number }
>();

export async function fetchActiveGroceryStoreByZone(
  zone: string
): Promise<string | null> {
  const cleanZone = zone.trim().toLowerCase();
  if (!cleanZone || !supabase) return null;

  const cached = zoneGroceryStoreCache.get(cleanZone);
  if (cached) {
    const ttlMs = cached.id ? 60_000 : 15_000;
    if (Date.now() - cached.fetchedAt < ttlMs) {
      return cached.id;
    }
  }

  try {
    let rows: Record<string, unknown>[] | null = null;
    const primaryRes = await supabase
      .from('grocery_stores')
      .select('id, zone, is_active')
      .eq('zone', cleanZone);

    if (!primaryRes.error) {
      rows = (primaryRes.data as Record<string, unknown>[] | null) ?? null;
    } else {
      const errMsg = `${primaryRes.error.message || ''} ${primaryRes.error.details || ''}`.toLowerCase();
      if (errMsg.includes('is_active')) {
        const fallbackRes = await supabase
          .from('grocery_stores')
          .select('id, zone')
          .eq('zone', cleanZone);
        if (!fallbackRes.error) {
          rows = (fallbackRes.data as Record<string, unknown>[] | null) ?? null;
        }
      } else {
        logSupabaseIssue('Supabase grocery_stores zone lookup error', primaryRes.error);
        zoneGroceryStoreCache.set(cleanZone, { id: null, fetchedAt: Date.now() });
        return null;
      }
    }

    const activeStore = (rows || []).find((row) => {
      const id = row.id != null ? String(row.id).trim() : '';
      if (!id) return false;
      if (row.is_active === false || String(row.is_active).toLowerCase() === 'false') {
        return false;
      }
      return true;
    });

    const storeId = activeStore?.id ? String(activeStore.id).trim() : null;
    zoneGroceryStoreCache.set(cleanZone, { id: storeId, fetchedAt: Date.now() });
    return storeId;
  } catch (err) {
    logSupabaseIssue('Supabase grocery_stores zone lookup unexpected error', err);
    zoneGroceryStoreCache.set(cleanZone, { id: null, fetchedAt: Date.now() });
    return null;
  }
}

export async function fetchGroceryItems(
  pairedGroceryStoreId?: string | null
): Promise<GroceryItem[]> {
  if (!pairedGroceryStoreId) return [];
  if (!supabase) return SAMPLE_GROCERY_ITEMS;

  try {
    let columns = [
      'id',
      'name',
      'price',
      'category',
      'unit',
      'image_url',
      'is_available',
      'grocery_store_id',
    ];
    let data: Record<string, unknown>[] | null = null;
    let triedInStockFallback = false;

    for (let attempt = 0; attempt < 4; attempt += 1) {
      const res = await supabase
        .from('grocery_items')
        .select(columns.join(', '))
        .order('name', { ascending: true });

      if (!res.error) {
        data = (res.data as unknown as Record<string, unknown>[] | null) ?? null;
        break;
      }

      const missingCol = extractMissingColumnName(res.error);
      if (missingCol === 'is_available' && !triedInStockFallback) {
        triedInStockFallback = true;
        columns = columns.map((c) => (c === 'is_available' ? 'in_stock' : c));
        continue;
      }
      if (
        missingCol &&
        (missingCol === 'is_available' ||
          missingCol === 'in_stock' ||
          missingCol === 'grocery_store_id' ||
          missingCol === 'unit' ||
          missingCol === 'image_url') &&
        columns.includes(missingCol)
      ) {
        columns = columns.filter((c) => c !== missingCol);
        continue;
      }

      logSupabaseIssue('Supabase grocery_items query error', res.error);
      return [];
    }

    if (!data) return [];

    const seenIds = new Set<string>();
    const mapped: GroceryItem[] = [];
    for (const row of data) {
      const item = mapGroceryItemRow(row);
      if (!item.id || seenIds.has(item.id)) continue;
      seenIds.add(item.id);
      mapped.push(item);
    }

    const hasStoreScoping = mapped.some((item) => Boolean(item.grocery_store_id));
    if (!hasStoreScoping) {
      return mapped;
    }

    return mapped.filter(
      (item) =>
        item.grocery_store_id === pairedGroceryStoreId || !item.grocery_store_id
    );
  } catch (err) {
    logSupabaseIssue('Supabase grocery_items unexpected error', err);
    return [];
  }
}

function mapMenuItemRow(row: Record<string, unknown>): MenuItem {
  const rawImageUrl =
    typeof row.image_url === 'string' && row.image_url.trim()
      ? row.image_url.trim()
      : '';
  const rawLegacyImage =
    typeof row.image === 'string' && row.image.trim()
      ? row.image.trim()
      : '';
  const rawImage = rawImageUrl || rawLegacyImage;
  const isAvailable =
    row.is_available !== undefined && row.is_available !== null
      ? Boolean(row.is_available)
      : row.in_stock !== undefined && row.in_stock !== null
        ? Boolean(row.in_stock)
        : true;
  const appPrice =
    row.app_price != null &&
    Number.isFinite(Number(row.app_price)) &&
    Number(row.app_price) > 0
      ? Number(row.app_price)
      : undefined;
  const discountPrice =
    row.discount_price != null &&
    Number.isFinite(Number(row.discount_price)) &&
    Number(row.discount_price) > 0
      ? Number(row.discount_price)
      : null;

  const joinedRestaurants = Array.isArray(row.restaurants)
    ? (row.restaurants[0] as Record<string, unknown> | undefined)
    : (row.restaurants as Record<string, unknown> | null | undefined);
  const joinedRestId = joinedRestaurants?.id ? String(joinedRestaurants.id) : '';
  const joinedRestName = joinedRestaurants?.name
    ? String(joinedRestaurants.name)
    : undefined;

  return {
    id: String(row.id),
    restaurant_id: String(row.restaurant_id ?? joinedRestId ?? ''),
    restaurant_name: joinedRestName,
    name: String(row.name ?? 'Special Dish'),
    description: String(row.description ?? ''),
    price: Number(row.price) || 0,
    app_price: appPrice,
    discount_price: discountPrice,
    other_app_price:
      row.other_app_price != null && Number(row.other_app_price) > 0
        ? Number(row.other_app_price)
        : undefined,
    rating:
      row.rating != null && Number(row.rating) > 0
        ? Number(row.rating)
        : undefined,
    reviews_count:
      row.reviews_count != null && Number(row.reviews_count) > 0
        ? Number(row.reviews_count)
        : row.rating_count != null && Number(row.rating_count) > 0
          ? Number(row.rating_count)
          : undefined,
    tags: Array.isArray(row.tags)
      ? row.tags.map((t) => String(t).trim()).filter(Boolean)
      : typeof row.tags === 'string' && row.tags.trim()
        ? row.tags.split(',').map((t) => t.trim()).filter(Boolean)
        : undefined,
    is_veg: Boolean(row.is_veg),
    category: String(row.category || 'Recommended'),
    image: rawImage || null,
    image_url: rawImage,
    is_available: isAvailable,
    in_stock: isAvailable,
    is_recommended: Boolean(row.is_recommended),
    order_count:
      row.order_count != null && Number.isFinite(Number(row.order_count))
        ? Math.max(0, Math.floor(Number(row.order_count)))
        : 0,
    half_price:
      row.half_price != null &&
      Number.isFinite(Number(row.half_price)) &&
      Number(row.half_price) > 0
        ? Number(row.half_price)
        : null,
    full_price:
      row.full_price != null &&
      Number.isFinite(Number(row.full_price)) &&
      Number(row.full_price) > 0
        ? Number(row.full_price)
        : null,
    is_customisable:
      typeof row.is_customisable === 'string'
        ? row.is_customisable.trim().toLowerCase() === 'true'
        : Boolean(row.is_customisable),
  };
}

const MENU_ITEM_FULL_COLUMNS = [
  'id',
  'restaurant_id',
  'name',
  'description',
  'price',
  'app_price',
  'discount_price',
  'other_app_price',
  'image_url',
  'image',
  'is_available',
  'in_stock',
  'is_veg',
  'category',
  'is_recommended',
  'order_count',
  'half_price',
  'full_price',
  'is_customisable',
];

const OPTIONAL_MENU_ITEM_COLUMNS = [
  'half_price',
  'full_price',
  'is_customisable',
  'image',
  'is_available',
  'in_stock',
  'is_recommended',
  'order_count',
  'other_app_price',
  'discount_price',
  'app_price',
  'image_url',
];

type PostgrestErrorShape = {
  message?: string;
  details?: string | null;
  hint?: string | null;
  code?: string | null;
};

async function executeMenuItemsQuery(
  buildQuery: (selectClause: string) => PromiseLike<{
    data: unknown;
    error: PostgrestErrorShape | null;
  }>,
  includeRestaurantJoin = false
): Promise<{
  rows: Record<string, unknown>[] | null;
  error: PostgrestErrorShape | null;
}> {
  let columns = [...MENU_ITEM_FULL_COLUMNS];
  let joinRestaurants = includeRestaurantJoin;
  let lastRows: Record<string, unknown>[] | null = null;
  let lastError: PostgrestErrorShape | null = null;

  for (let attempt = 0; attempt < 12; attempt += 1) {
    const selectClause = joinRestaurants
      ? `${columns.join(', ')}, restaurants(id, name)`
      : columns.join(', ');
    const res = await buildQuery(selectClause);
    lastRows = (res.data as Record<string, unknown>[] | null) ?? null;
    lastError = res.error;
    if (!lastError) break;

    const msg = String(lastError.message || '').toLowerCase();
    const isRelError =
      joinRestaurants &&
      (lastError.code === 'PGRST200' || msg.includes('relationship'));
    if (isRelError) {
      joinRestaurants = false;
      continue;
    }

    const isMissingCol =
      lastError.code === 'PGRST204' ||
      lastError.code === '42703' ||
      msg.includes('column');
    if (!isMissingCol) break;

    const missingCol = extractMissingColumnName(lastError);
    if (missingCol && columns.includes(missingCol)) {
      columns = columns.filter((c) => c !== missingCol);
      continue;
    }

    const optToDrop = OPTIONAL_MENU_ITEM_COLUMNS.find((c) => columns.includes(c));
    if (optToDrop) {
      columns = columns.filter((c) => c !== optToDrop);
      continue;
    }
    break;
  }

  return { rows: lastRows, error: lastError };
}

export async function fetchMenuItemsByRestaurant(
  restaurantId: string
): Promise<{ items: MenuItem[]; error: string | null }> {
  if (!restaurantId) return { items: [], error: null };
  if (!supabase) {
    const localCounts = readLocalItemOrderCounts();
    return {
      items: SAMPLE_MENU_ITEMS.filter((m) => m.restaurant_id === restaurantId).map((m) => ({
        ...m,
        order_count: (m.order_count ?? 0) + (localCounts[m.id] ?? 0),
      })),
      error: null,
    };
  }

  const client = supabase;
  const cachedItems = getCachedMenuCache()[restaurantId] || [];
  const sampleFallbackItems = SAMPLE_MENU_ITEMS.filter((m) => m.restaurant_id === restaurantId);

  try {
    let result = await executeMenuItemsQuery(
      (selectCols) =>
        client
          .from('menu_items')
          .select(selectCols)
          .eq('restaurant_id', restaurantId),
      false
    );

    if (result.error && isNetworkFetchFailure(result.error)) {
      await sleepMs(450);
      result = await executeMenuItemsQuery(
        (selectCols) =>
          client
            .from('menu_items')
            .select(selectCols)
            .eq('restaurant_id', restaurantId),
        false
      );
    }

    const { rows, error } = result;

    if (error) {
      logSupabaseIssue('Supabase menu_items query error', error, { restaurantId });
      if (cachedItems.length > 0) {
        return { items: cachedItems, error: null };
      }
      if (sampleFallbackItems.length > 0 && isNetworkFetchFailure(error)) {
        return { items: sampleFallbackItems, error: null };
      }
      return {
        items: [],
        error: isNetworkFetchFailure(error)
          ? 'Unable to reach server right now. Check your internet connection and retry.'
          : error.message || 'Unable to load menu items from Supabase.',
      };
    }

    if (!rows || rows.length === 0) {
      return { items: [], error: null };
    }

    const mappedItems = rows.map((row) => mapMenuItemRow(row));
    saveRestaurantMenuCache(restaurantId, mappedItems);

    return {
      items: mappedItems,
      error: null,
    };
  } catch (err) {
    logSupabaseIssue('Supabase menu_items unexpected error', err, { restaurantId });
    if (cachedItems.length > 0) {
      return { items: cachedItems, error: null };
    }
    if (sampleFallbackItems.length > 0 && isNetworkFetchFailure(err)) {
      return { items: sampleFallbackItems, error: null };
    }
    return {
      items: [],
      error:
        err instanceof Error
          ? err.message
          : 'Unexpected error while loading menu items.',
    };
  }
}

export async function fetchMenuItemsByIds(
  itemIds: string[]
): Promise<Record<string, MenuItem>> {
  const uniqueIds = Array.from(
    new Set(itemIds.map((id) => String(id || '').trim()).filter(Boolean))
  );
  if (uniqueIds.length === 0) return {};

  const idSet = new Set(uniqueIds);
  const map: Record<string, MenuItem> = {};

  if (!supabase) {
    const localCounts = readLocalItemOrderCounts();
    const restNameById = new Map(SAMPLE_RESTAURANTS.map((r) => [r.id, r.name]));
    for (const item of SAMPLE_MENU_ITEMS) {
      if (idSet.has(item.id)) {
        map[item.id] = {
          ...item,
          restaurant_name: item.restaurant_name || restNameById.get(item.restaurant_id),
          order_count: (item.order_count ?? 0) + (localCounts[item.id] ?? 0),
        };
      }
    }
    return map;
  }

  const client = supabase;
  try {
    const { rows, error } = await executeMenuItemsQuery(
      (selectCols) =>
        client
          .from('menu_items')
          .select(selectCols)
          .in('id', uniqueIds),
      true
    );

    if (error || !rows) {
      if (error) {
        logSupabaseIssue('Supabase fetchMenuItemsByIds error', error);
      }
      return map;
    }

    for (const row of rows) {
      const mapped = mapMenuItemRow(row);
      map[mapped.id] = mapped;
    }
    return map;
  } catch (err) {
    logSupabaseIssue('Supabase fetchMenuItemsByIds unexpected error', err);
    return map;
  }
}

export async function searchLiveMenuItems(
  query: string
): Promise<{ items: MenuItem[]; error: string | null }> {
  const trimmed = query.trim();
  if (!trimmed) return { items: [], error: null };

  if (!supabase) {
    const q = trimmed.toLowerCase();
    return {
      items: SAMPLE_MENU_ITEMS.filter(
        (m) =>
          m.name.toLowerCase().includes(q) ||
          m.category.toLowerCase().includes(q) ||
          m.description.toLowerCase().includes(q)
      ).slice(0, 25),
      error: null,
    };
  }

  const client = supabase;
  try {
    const { rows, error } = await executeMenuItemsQuery(
      (selectCols) =>
        client
          .from('menu_items')
          .select(selectCols)
          .ilike('name', `%${trimmed}%`)
          .limit(25),
      true
    );

    if (error) {
      logSupabaseIssue('Supabase live search query error', error, { query: trimmed });
      return {
        items: [],
        error: isNetworkFetchFailure(error)
          ? 'Unable to search dishes right now. Check your connection.'
          : error.message || 'Failed to search menu items.',
      };
    }

    if (!rows || rows.length === 0) {
      return { items: [], error: null };
    }

    return {
      items: rows.map((row) => mapMenuItemRow(row)),
      error: null,
    };
  } catch (err) {
    logSupabaseIssue('Supabase live search unexpected error', err, { query: trimmed });
    return {
      items: [],
      error:
        err instanceof Error ? err.message : 'Unexpected error while searching menu items.',
    };
  }
}

export async function fetchMenuItemsByCategory(
  categoryId: string,
  matchingRestaurantIds: string[] = []
): Promise<{ items: MenuItem[]; restaurantIds: string[]; error: string | null }> {
  const trimmed = String(categoryId || '').trim();
  if (!trimmed) return { items: [], restaurantIds: [], error: null };

  const restIdSet = new Set(matchingRestaurantIds.filter(Boolean));

  if (!supabase) {
    const directMatches = SAMPLE_MENU_ITEMS.filter((m) =>
      menuItemMatchesCategory(m, trimmed)
    );
    const restMatches = SAMPLE_MENU_ITEMS.filter(
      (m) => !menuItemMatchesCategory(m, trimmed) && restIdSet.has(m.restaurant_id)
    );
    const combined = [...directMatches, ...restMatches].slice(0, 80);
    const restIds = Array.from(new Set(combined.map((m) => m.restaurant_id).filter(Boolean)));
    return { items: combined, restaurantIds: restIds, error: null };
  }

  const terms = getCategoryQueryTerms(trimmed);
  const orFilters = terms
    .flatMap((term) => {
      const safe = term.replace(/[,%()]/g, '').trim();
      if (!safe) return [];
      return [`name.ilike.%${safe}%`, `category.ilike.%${safe}%`];
    })
    .join(',');

  const client = supabase;

  const runCategoryQuery = async (
    mode: 'or' | 'in',
    restIdsArray: string[]
  ): Promise<{ rows: Record<string, unknown>[]; error: string | null }> => {
    const { rows, error } = await executeMenuItemsQuery(
      (selectCols) => {
        const base = client.from('menu_items').select(selectCols);
        if (mode === 'or') {
          return base.or(orFilters).limit(80);
        }
        return base.in('restaurant_id', restIdsArray).limit(60);
      },
      true
    );

    if (error) {
      logSupabaseIssue('Supabase category menu_items query error', error, {
        categoryId: trimmed,
        mode,
      });
      return {
        rows: [],
        error: error.message || 'Failed to filter dishes by category.',
      };
    }

    return { rows: rows || [], error: null };
  };

  try {
    const tasks: Promise<{ rows: Record<string, unknown>[]; error: string | null }>[] = [];

    if (orFilters) {
      tasks.push(runCategoryQuery('or', []));
    }

    const restIdsArray = Array.from(restIdSet).slice(0, 25);
    if (restIdsArray.length > 0) {
      tasks.push(runCategoryQuery('in', restIdsArray));
    }

    if (tasks.length === 0) {
      return { items: [], restaurantIds: [], error: null };
    }

    const results = await Promise.all(tasks);
    const seenIds = new Set<string>();
    const combinedItems: MenuItem[] = [];
    let firstError: string | null = null;

    for (const res of results) {
      if (res.error && !firstError) {
        firstError = res.error;
      }
      for (const row of res.rows) {
        const mappedItem = mapMenuItemRow(row);
        if (!seenIds.has(mappedItem.id)) {
          seenIds.add(mappedItem.id);
          combinedItems.push(mappedItem);
        }
      }
    }

    // Prioritize items whose name/category directly match the category
    combinedItems.sort((a, b) => {
      const aDirect = menuItemMatchesCategory(a, trimmed) ? 0 : 1;
      const bDirect = menuItemMatchesCategory(b, trimmed) ? 0 : 1;
      if (aDirect !== bDirect) return aDirect - bDirect;
      return a.name.localeCompare(b.name);
    });

    const restIds = Array.from(
      new Set(combinedItems.map((m) => m.restaurant_id).filter(Boolean))
    );

    return {
      items: combinedItems,
      restaurantIds: restIds,
      error: combinedItems.length === 0 ? firstError : null,
    };
  } catch (err) {
    logSupabaseIssue('Supabase category menu_items unexpected error', err, { categoryId: trimmed });
    return {
      items: [],
      restaurantIds: [],
      error: err instanceof Error ? err.message : 'Unexpected error filtering dishes.',
    };
  }
}

export class SupabaseOrderError extends Error {
  details?: string | null;
  hint?: string | null;
  code?: string | null;

  constructor(
    message: string,
    details?: string | null,
    hint?: string | null,
    code?: string | null
  ) {
    super(message);
    this.name = 'SupabaseOrderError';
    this.details = details;
    this.hint = hint;
    this.code = code;
  }
}

export function generatePickupPin(): string {
  return String(Math.floor(1000 + Math.random() * 9000));
}

const ORDER_META_KEY = 'bathindabite_order_lifecycle_meta_v1';

type OrderLifecycleMeta = Partial<
  Pick<
    Order,
    | 'pickup_pin'
    | 'rider_id'
    | 'rider_name'
    | 'rider_phone'
    | 'rider_lat'
    | 'rider_lng'
    | 'restaurant_address'
    | 'restaurant_lat'
    | 'restaurant_lng'
    | 'delivery_lat'
    | 'delivery_lng'
    | 'accepted_at'
    | 'ready_at'
    | 'rider_alerted_at'
    | 'rider_assigned_at'
    | 'handed_over_at'
    | 'delivered_at'
    | 'delivery_fee'
    | 'distance_km'
    | 'rider_payout'
    | 'food_subtotal'
    | 'food_gst'
    | 'delivery_gst'
    | 'platform_gst'
    | 'total_gst'
    | 'food_gst_amount'
    | 'delivery_gst_amount'
    | 'total_gst_amount'
    | 'has_grocery'
    | 'grocery_store_id'
    | 'food_status'
    | 'grocery_status'
    | 'doorstep_payment_method'
    | 'is_doorstep_paid'
    | 'delivery_instructions'
    | 'grand_total'
  >
>;

function readOrderMetaMap(): Record<string, OrderLifecycleMeta> {
  try {
    const raw = localStorage.getItem(ORDER_META_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, OrderLifecycleMeta>) : {};
  } catch {
    return {};
  }
}

function saveOrderMeta(keys: string[], patch: OrderLifecycleMeta) {
  try {
    const map = readOrderMetaMap();
    const cleanedPatch: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(patch)) {
      if (v !== undefined) cleanedPatch[k] = v;
    }
    for (const key of keys) {
      if (!key) continue;
      map[key] = { ...(map[key] || {}), ...(cleanedPatch as OrderLifecycleMeta) };
    }
    localStorage.setItem(ORDER_META_KEY, JSON.stringify(map));
  } catch {
    // ignore storage quota errors
  }
}

function extractMissingColumnName(error: { message?: string; details?: string | null; hint?: string | null } | null): string | null {
  if (!error) return null;
  const text = `${error.message || ''} ${error.details || ''} ${error.hint || ''}`;
  const pgrstMatch =
    text.match(/['"]([a-zA-Z0-9_]+)['"]\s+column/i) ||
    text.match(/column\s+[a-zA-Z0-9_]+\.['"]?([a-zA-Z0-9_]+)['"]?/i) ||
    text.match(/column\s+['"]?([a-zA-Z0-9_]+)['"]?/i);
  if (pgrstMatch?.[1]) return pgrstMatch[1];
  return null;
}

const OPTIONAL_ORDER_COLUMNS = [
  'rider_payout',
  'food_subtotal',
  'food_gst',
  'delivery_gst',
  'platform_gst',
  'total_gst',
  'food_gst_amount',
  'delivery_gst_amount',
  'total_gst_amount',
  'customer_lat',
  'customer_lng',
  'delivery_lat',
  'delivery_lng',
  'pickup_pin',
  'rider_id',
  'rider_name',
  'rider_phone',
  'rider_lat',
  'rider_lng',
  'restaurant_address',
  'restaurant_lat',
  'restaurant_lng',
  'accepted_at',
  'ready_at',
  'rider_alerted_at',
  'rider_assigned_at',
  'handed_over_at',
  'delivered_at',
  'food_status',
  'has_grocery',
  'grocery_status',
  'doorstep_payment_method',
  'is_doorstep_paid',
  'delivery_instructions',
];

export async function createOrder(
  payload: Omit<Order, 'id' | 'created_at' | 'status'> & { status?: OrderStatus }
): Promise<Order> {
  const generatedOrderId = payload.order_id || `BB-${Date.now().toString().slice(-6)}`;
  const pickupPin = payload.pickup_pin || generatePickupPin();
  const { formattedPhone } = formatIndianPhone(payload.customer_phone);
  const normalizedCustomerPhone = formattedPhone || payload.customer_phone;
  const normalizedItems = payload.items_json.map((item) => ({
    ...item,
    qty: item.qty ?? item.quantity,
  }));

  const localId =
    typeof crypto !== 'undefined' && crypto.randomUUID
      ? crypto.randomUUID()
      : `bb-${Date.now()}-${Math.floor(Math.random() * 1000)}`;

  const round2 = (value: number): number =>
    Math.round((Number.isFinite(value) ? value : 0) * 100) / 100;
  const foodItemTotal = Math.max(0, Number(payload.food_subtotal ?? payload.item_total ?? 0) || 0);
  const deliveryAndStopFees =
    Math.max(0, Number(payload.delivery_fee ?? 0) || 0) +
    Math.max(0, Number(payload.grocery_addon_fee ?? 0) || 0);
  const foodGstAmount = round2(foodItemTotal * FOOD_GST_RATE);
  const deliveryGstAmount = round2(deliveryAndStopFees * DELIVERY_GST_RATE);
  const totalGstAmount = round2(foodGstAmount + deliveryGstAmount);

  const hasFoodItems = normalizedItems.length > 0;
  const groceryItemsList = Array.isArray(payload.grocery_items)
    ? payload.grocery_items
    : [];
  const hasGroceryItems = groceryItemsList.length > 0;
  const hasGrocery = payload.has_grocery ?? hasGroceryItems;
  const resolvedGroceryStoreId =
    hasGrocery &&
    typeof payload.grocery_store_id === 'string' &&
    payload.grocery_store_id.trim()
      ? payload.grocery_store_id.trim()
      : null;
  const foodStatus = payload.food_status ?? (hasFoodItems ? 'pending' : null);
  const groceryStatus =
    payload.grocery_status ?? (hasGrocery ? 'waiting_for_food' : null);
  const orderStatus: OrderStatus = payload.status ?? 'pending';
  const doorstepPaymentMethod =
    payload.doorstep_payment_method ??
    (String(payload.payment_method || '').toLowerCase() === 'cod' ? 'cod' : null);
  const isDoorstepPaid = payload.is_doorstep_paid ?? false;

  const fallbackOrder: Order = {
    ...payload,
    id: localId,
    order_id: generatedOrderId,
    customer_phone: normalizedCustomerPhone,
    items_json: normalizedItems,
    items: normalizedItems,
    distance_km: payload.distance_km ?? null,
    rider_payout: payload.rider_payout ?? payload.delivery_fee,
    food_gst_amount: foodGstAmount,
    delivery_gst_amount: deliveryGstAmount,
    total_gst_amount: totalGstAmount,
    delivery_tip: payload.delivery_tip ?? 0,
    has_grocery: hasGrocery,
    grocery_store_id: resolvedGroceryStoreId,
    grocery_items: groceryItemsList,
    grocery_total: payload.grocery_total ?? 0,
    grocery_addon_fee: payload.grocery_addon_fee ?? 0,
    grocery_picked_up: payload.grocery_picked_up ?? false,
    food_status: foodStatus,
    grocery_status: groceryStatus,
    doorstep_payment_method: doorstepPaymentMethod,
    is_doorstep_paid: isDoorstepPaid,
    total_amount: payload.grand_total,
    payout: payload.item_total,
    razorpay_payment_id: payload.razorpay_payment_id ?? null,
    pickup_pin: pickupPin,
    rider_id: null,
    restaurant_address: payload.restaurant_address ?? null,
    restaurant_lat: payload.restaurant_lat ?? null,
    restaurant_lng: payload.restaurant_lng ?? null,
    status: orderStatus,
    delivery_instructions: payload.delivery_instructions ?? '',
    created_at: new Date().toISOString(),
  };

  if (supabase) {
    const insertPayload: Record<string, unknown> = {
      order_id: generatedOrderId,
      restaurant_id: payload.restaurant_id,
      restaurant_name: payload.restaurant_name,
      restaurant_address: payload.restaurant_address ?? null,
      restaurant_lat: payload.restaurant_lat ?? null,
      restaurant_lng: payload.restaurant_lng ?? null,
      customer_name: payload.customer_name,
      customer_phone: normalizedCustomerPhone,
      delivery_address: payload.delivery_address,
      locality: payload.locality,
      latitude: payload.latitude,
      longitude: payload.longitude,
      delivery_lat: payload.delivery_lat ?? payload.latitude,
      delivery_lng: payload.delivery_lng ?? payload.longitude,
      customer_lat: payload.delivery_lat ?? payload.latitude,
      customer_lng: payload.delivery_lng ?? payload.longitude,
      maps_link: payload.maps_link,
      items_json: normalizedItems,
      items: normalizedItems,
      item_total: payload.item_total,
      food_subtotal: payload.food_subtotal ?? payload.item_total,
      delivery_fee: payload.delivery_fee,
      distance_km: payload.distance_km ?? null,
      rider_payout: payload.rider_payout ?? payload.delivery_fee,
      platform_fee: payload.platform_fee,
      food_gst: payload.food_gst ?? 0,
      delivery_gst: payload.delivery_gst ?? 0,
      platform_gst: payload.platform_gst ?? 0,
      total_gst: payload.total_gst ?? 0,
      food_gst_amount: foodGstAmount,
      delivery_gst_amount: deliveryGstAmount,
      total_gst_amount: totalGstAmount,
      delivery_tip: payload.delivery_tip ?? 0,
      has_grocery: hasGrocery,
      grocery_store_id: resolvedGroceryStoreId,
      grocery_items: groceryItemsList,
      grocery_total: payload.grocery_total ?? 0,
      grocery_addon_fee: payload.grocery_addon_fee ?? 0,
      grocery_picked_up: payload.grocery_picked_up ?? false,
      food_status: foodStatus,
      grocery_status: groceryStatus,
      grand_total: payload.grand_total,
      total_amount: payload.grand_total,
      payout: payload.food_subtotal ?? payload.item_total,
      payment_method: payload.payment_method,
      doorstep_payment_method: doorstepPaymentMethod,
      is_doorstep_paid: isDoorstepPaid,
      payment_status: payload.payment_status,
      razorpay_payment_id: payload.razorpay_payment_id ?? null,
      pickup_pin: pickupPin,
      status: orderStatus,
      instructions: payload.instructions,
      delivery_instructions: payload.delivery_instructions ?? '',
    };

    let data: Record<string, unknown> | null = null;
    let error: { message?: string; details?: string | null; hint?: string | null; code?: string | null } | null = null;
    let roundedNumericForIntSchema = false;

    for (let attempt = 0; attempt < 12; attempt += 1) {
      const res = await supabase
        .from('orders')
        .insert(insertPayload)
        .select('*')
        .single();
      data = (res.data as Record<string, unknown> | null) ?? null;
      error = res.error;
      if (!error) break;

      const msgLower = String(error.message || '').toLowerCase();

      if (
        !roundedNumericForIntSchema &&
        (error.code === '22P02' || msgLower.includes('invalid input syntax for type integer'))
      ) {
        roundedNumericForIntSchema = true;
        for (const numCol of [
          'item_total',
          'food_subtotal',
          'delivery_fee',
          'rider_payout',
          'platform_fee',
          'food_gst',
          'delivery_gst',
          'platform_gst',
          'total_gst',
          'food_gst_amount',
          'delivery_gst_amount',
          'total_gst_amount',
          'grocery_total',
          'grocery_addon_fee',
          'grand_total',
          'total_amount',
          'payout',
        ]) {
          if (typeof insertPayload[numCol] === 'number') {
            insertPayload[numCol] = Math.round(insertPayload[numCol] as number);
          }
        }
        continue;
      }

      const isMissingCol =
        error.code === 'PGRST204' ||
        error.code === '42703' ||
        msgLower.includes('column');
      if (!isMissingCol) break;

      const missingCol = extractMissingColumnName(error);
      if (missingCol && missingCol in insertPayload) {
        delete insertPayload[missingCol];
      } else {
        let strippedAny = false;
        for (const optCol of OPTIONAL_ORDER_COLUMNS) {
          if (optCol in insertPayload) {
            delete insertPayload[optCol];
            strippedAny = true;
          }
        }
        if (!strippedAny) break;
      }
    }

    if (error) {
      throw new SupabaseOrderError(
        error.message || 'Supabase returned an error while placing order.',
        error.details || null,
        error.hint || null,
        error.code || null
      );
    }

    if (!data) {
      throw new SupabaseOrderError('Supabase order insert returned no data.');
    }

    const savedId = String(data.id || '');
    saveOrderMeta([savedId, generatedOrderId], {
      pickup_pin: pickupPin,
      restaurant_address: payload.restaurant_address ?? null,
      restaurant_lat: payload.restaurant_lat ?? null,
      restaurant_lng: payload.restaurant_lng ?? null,
      delivery_lat: payload.delivery_lat ?? payload.latitude,
      delivery_lng: payload.delivery_lng ?? payload.longitude,
      delivery_fee: payload.delivery_fee,
      distance_km: payload.distance_km ?? null,
      rider_payout: payload.rider_payout ?? payload.delivery_fee,
      food_subtotal: payload.food_subtotal ?? payload.item_total,
      food_gst: payload.food_gst,
      delivery_gst: payload.delivery_gst,
      platform_gst: payload.platform_gst,
      total_gst: payload.total_gst,
      food_gst_amount: foodGstAmount,
      delivery_gst_amount: deliveryGstAmount,
      total_gst_amount: totalGstAmount,
      has_grocery: hasGrocery,
      grocery_store_id: resolvedGroceryStoreId,
      food_status: foodStatus,
      grocery_status: groceryStatus,
      doorstep_payment_method: doorstepPaymentMethod,
      is_doorstep_paid: isDoorstepPaid,
      delivery_instructions: payload.delivery_instructions ?? '',
      grand_total: payload.grand_total,
    });

    window.dispatchEvent(new CustomEvent('bathindabite-orders-updated'));
    await incrementMenuItemOrderCounts(normalizedItems);
    return mapOrderRow(data);
  }

  const current = readLocalOrders();
  writeLocalOrders([fallbackOrder, ...current]);
  saveOrderMeta([fallbackOrder.id, generatedOrderId], {
    pickup_pin: pickupPin,
    delivery_lat: payload.delivery_lat ?? payload.latitude,
    delivery_lng: payload.delivery_lng ?? payload.longitude,
    delivery_fee: payload.delivery_fee,
    distance_km: payload.distance_km ?? null,
    rider_payout: payload.rider_payout ?? payload.delivery_fee,
    food_subtotal: payload.food_subtotal ?? payload.item_total,
    food_gst: payload.food_gst,
    delivery_gst: payload.delivery_gst,
    platform_gst: payload.platform_gst,
    total_gst: payload.total_gst,
    food_gst_amount: foodGstAmount,
    delivery_gst_amount: deliveryGstAmount,
    total_gst_amount: totalGstAmount,
    has_grocery: hasGrocery,
    grocery_store_id: resolvedGroceryStoreId,
    food_status: foodStatus,
    grocery_status: groceryStatus,
    doorstep_payment_method: doorstepPaymentMethod,
    is_doorstep_paid: isDoorstepPaid,
    delivery_instructions: payload.delivery_instructions ?? '',
    grand_total: payload.grand_total,
  });
  await incrementMenuItemOrderCounts(normalizedItems);
  return fallbackOrder;
}

async function incrementMenuItemOrderCounts(
  items: Order['items_json']
): Promise<void> {
  const qtyByItemId: Record<string, number> = {};
  for (const item of items) {
    const id = String(item?.id || '').trim();
    if (!id) continue;
    const qty = Math.max(1, Math.floor(Number(item.quantity ?? item.qty ?? 1) || 1));
    qtyByItemId[id] = (qtyByItemId[id] || 0) + qty;
  }

  const itemIds = Object.keys(qtyByItemId);
  if (itemIds.length === 0) return;

  window.dispatchEvent(
    new CustomEvent('bathindabite-menu-counts-updated', {
      detail: { deltas: qtyByItemId },
    })
  );

  if (!supabase) {
    const localCounts = readLocalItemOrderCounts();
    for (const id of itemIds) {
      localCounts[id] = (localCounts[id] || 0) + qtyByItemId[id];
    }
    writeLocalItemOrderCounts(localCounts);
    return;
  }

  const client = supabase;
  try {
    const { data, error: selectError } = await client
      .from('menu_items')
      .select('id, order_count')
      .in('id', itemIds);

    if (selectError) {
      logSupabaseIssue('Failed to fetch menu_items order_count for increment', selectError);
      return;
    }

    const currentCountById = new Map<string, number>();
    for (const row of data || []) {
      const r = row as { id?: unknown; order_count?: unknown };
      if (r.id != null) {
        const current = Number.isFinite(Number(r.order_count))
          ? Math.max(0, Math.floor(Number(r.order_count)))
          : 0;
        currentCountById.set(String(r.id), current);
      }
    }

    await Promise.all(
      itemIds.map(async (itemId) => {
        if (!currentCountById.has(itemId)) return;
        const nextCount = (currentCountById.get(itemId) || 0) + qtyByItemId[itemId];
        const { error: updateError } = await client
          .from('menu_items')
          .update({ order_count: nextCount })
          .eq('id', itemId);
        if (updateError) {
          logSupabaseIssue('Failed to increment menu_items order_count', updateError, {
            itemId,
            nextCount,
          });
        }
      })
    );
  } catch (err) {
    logSupabaseIssue('Unexpected error incrementing menu_items order_count', err);
  }
}

export async function cancelOrder(orderId: string): Promise<{ ok: boolean; error?: string }> {
  if (supabase) {
    try {
      const { data, error } = await supabase
        .from('orders')
        .update({ status: 'Cancelled' })
        .eq('id', orderId)
        .eq('status', 'Pending')
        .select('id, status')
        .maybeSingle();

      if (!error && data) {
        window.dispatchEvent(new CustomEvent('bathindabite-orders-updated'));
        return { ok: true };
      }
      if (error) {
        return { ok: false, error: 'Order is already being prepared and cannot be cancelled.' };
      }
    } catch {
      // check local fallback
    }
  }

  const current = readLocalOrders();
  const target = current.find((o) => o.id === orderId);
  if (!target) return { ok: false, error: 'Order not found.' };
  if (target.status !== 'Pending') {
    return { ok: false, error: 'Kitchen has already accepted this order.' };
  }
  const updated = current.map((o) => (o.id === orderId ? { ...o, status: 'Cancelled' as OrderStatus } : o));
  writeLocalOrders(updated);
  return { ok: true };
}

function parseOptionalCoord(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const num = Number(value);
  return Number.isFinite(num) ? num : null;
}

export function mapOrderRow(row: Record<string, unknown>): Order {
  const rawItemsJson = Array.isArray(row.items_json) && row.items_json.length > 0
    ? row.items_json
    : Array.isArray(row.items)
      ? row.items
      : [];

  const rowId = String(row.id || '');
  const rowOrderId = row.order_id ? String(row.order_id) : '';
  const metaMap = readOrderMetaMap();
  const meta: OrderLifecycleMeta = metaMap[rowId] || (rowOrderId ? metaMap[rowOrderId] : {}) || {};

  return {
    ...(row as unknown as Order),
    id: rowId,
    order_id: rowOrderId || undefined,
    restaurant_id: String(row.restaurant_id || ''),
    restaurant_name: String(row.restaurant_name || 'Bathinda Kitchen'),
    restaurant_address: row.restaurant_address
      ? String(row.restaurant_address)
      : meta.restaurant_address ?? null,
    customer_name: String(row.customer_name || 'Bathinda Foodie'),
    customer_phone: String(row.customer_phone || ''),
    delivery_address: String(row.delivery_address || ''),
    locality: String(row.locality || 'Bathinda'),
    latitude: parseOptionalCoord(
      row.delivery_lat ?? row.latitude ?? row.customer_lat ?? meta.delivery_lat
    ),
    longitude: parseOptionalCoord(
      row.delivery_lng ?? row.longitude ?? row.customer_lng ?? meta.delivery_lng
    ),
    delivery_lat: parseOptionalCoord(
      row.delivery_lat ?? row.latitude ?? row.customer_lat ?? meta.delivery_lat
    ),
    delivery_lng: parseOptionalCoord(
      row.delivery_lng ?? row.longitude ?? row.customer_lng ?? meta.delivery_lng
    ),
    maps_link: row.maps_link ? String(row.maps_link) : null,
    items_json: rawItemsJson as Order['items_json'],
    has_grocery:
      row.has_grocery != null
        ? Boolean(row.has_grocery)
        : meta.has_grocery ??
          (Array.isArray(row.grocery_items) && row.grocery_items.length > 0),
    grocery_store_id: row.grocery_store_id
      ? String(row.grocery_store_id)
      : meta.grocery_store_id ?? null,
    grocery_items: Array.isArray(row.grocery_items)
      ? (row.grocery_items as Order['grocery_items'])
      : [],
    grocery_total: Number(row.grocery_total ?? 0),
    grocery_addon_fee: Number(row.grocery_addon_fee ?? 0),
    grocery_picked_up: Boolean(row.grocery_picked_up),
    food_status:
      row.food_status != null
        ? String(row.food_status)
        : meta.food_status ?? null,
    grocery_status:
      row.grocery_status != null
        ? String(row.grocery_status)
        : meta.grocery_status ?? null,
    doorstep_payment_method:
      row.doorstep_payment_method != null
        ? String(row.doorstep_payment_method)
        : meta.doorstep_payment_method ?? null,
    is_doorstep_paid:
      row.is_doorstep_paid != null
        ? Boolean(row.is_doorstep_paid)
        : meta.is_doorstep_paid ?? false,
    delivery_instructions:
      row.delivery_instructions != null
        ? String(row.delivery_instructions)
        : meta.delivery_instructions ?? '',
    delivery_fee:
      row.delivery_fee != null && Number.isFinite(Number(row.delivery_fee))
        ? Number(row.delivery_fee)
        : meta.delivery_fee ?? 0,
    distance_km:
      row.distance_km != null && Number.isFinite(Number(row.distance_km))
        ? Number(row.distance_km)
        : meta.distance_km ?? null,
    rider_payout:
      row.rider_payout != null && Number.isFinite(Number(row.rider_payout))
        ? Number(row.rider_payout)
        : meta.rider_payout ??
          (row.delivery_fee != null && Number.isFinite(Number(row.delivery_fee))
            ? Number(row.delivery_fee)
            : meta.delivery_fee ?? 0),
    food_subtotal:
      row.food_subtotal != null && Number.isFinite(Number(row.food_subtotal))
        ? Number(row.food_subtotal)
        : meta.food_subtotal ?? Number(row.item_total ?? 0),
    food_gst:
      row.food_gst != null && Number.isFinite(Number(row.food_gst))
        ? Number(row.food_gst)
        : meta.food_gst,
    delivery_gst:
      row.delivery_gst != null && Number.isFinite(Number(row.delivery_gst))
        ? Number(row.delivery_gst)
        : meta.delivery_gst,
    platform_gst:
      row.platform_gst != null && Number.isFinite(Number(row.platform_gst))
        ? Number(row.platform_gst)
        : meta.platform_gst,
    total_gst:
      row.total_gst != null && Number.isFinite(Number(row.total_gst))
        ? Number(row.total_gst)
        : meta.total_gst,
    food_gst_amount:
      row.food_gst_amount != null && Number.isFinite(Number(row.food_gst_amount))
        ? Number(row.food_gst_amount)
        : meta.food_gst_amount,
    delivery_gst_amount:
      row.delivery_gst_amount != null && Number.isFinite(Number(row.delivery_gst_amount))
        ? Number(row.delivery_gst_amount)
        : meta.delivery_gst_amount,
    total_gst_amount:
      row.total_gst_amount != null && Number.isFinite(Number(row.total_gst_amount))
        ? Number(row.total_gst_amount)
        : meta.total_gst_amount,
    grand_total: Number(meta.grand_total ?? row.grand_total ?? row.total_amount ?? 0),
    pickup_pin: row.pickup_pin ? String(row.pickup_pin) : meta.pickup_pin ?? null,
    rider_id: row.rider_id ? String(row.rider_id) : meta.rider_id ?? null,
    rider_lat: parseOptionalCoord(row.rider_lat ?? meta.rider_lat),
    rider_lng: parseOptionalCoord(row.rider_lng ?? meta.rider_lng),
    rider_name: row.rider_name ? String(row.rider_name) : meta.rider_name ?? null,
    rider_phone: row.rider_phone ? String(row.rider_phone) : meta.rider_phone ?? null,
    restaurant_lat: parseOptionalCoord(row.restaurant_lat ?? meta.restaurant_lat),
    restaurant_lng: parseOptionalCoord(row.restaurant_lng ?? meta.restaurant_lng),
    accepted_at: row.accepted_at ? String(row.accepted_at) : meta.accepted_at ?? null,
    ready_at: row.ready_at ? String(row.ready_at) : meta.ready_at ?? null,
    rider_alerted_at: row.rider_alerted_at
      ? String(row.rider_alerted_at)
      : meta.rider_alerted_at ?? null,
    rider_assigned_at: row.rider_assigned_at
      ? String(row.rider_assigned_at)
      : meta.rider_assigned_at ?? null,
    handed_over_at: row.handed_over_at
      ? String(row.handed_over_at)
      : meta.handed_over_at ?? null,
    delivered_at: row.delivered_at ? String(row.delivered_at) : meta.delivered_at ?? null,
    eta_minutes:
      row.eta_minutes != null && Number.isFinite(Number(row.eta_minutes))
        ? Number(row.eta_minutes)
        : null,
    estimated_arrival: row.estimated_arrival ? String(row.estimated_arrival) : null,
  };
}

export async function updateLocalDemoOrderStatus(orderId: string, status: OrderStatus) {
  const current = readLocalOrders();
  const updated = current.map((o) => {
    if (o.id !== orderId) return o;
    const norm = String(o.status || '').trim().toLowerCase();
    if (norm === 'cancelled' || norm === 'delivered' || norm === 'completed') return o;
    return { ...o, status };
  });
  writeLocalOrders(updated);
}

export function updateLocalDemoOrderPatch(orderId: string, patch: Partial<Order>) {
  const current = readLocalOrders();
  const updated = current.map((o) => (o.id === orderId ? { ...o, ...patch } : o));
  writeLocalOrders(updated);
}

export async function fetchRestaurantCoordsById(
  restaurantId: string
): Promise<{ latitude: number; longitude: number } | null> {
  if (!supabase || !restaurantId) return null;
  try {
    const { data, error } = await supabase
      .from('restaurants')
      .select('latitude, longitude')
      .eq('id', restaurantId)
      .maybeSingle();

    if (error || !data) return null;
    const lat = parseOptionalCoord(data.latitude);
    const lng = parseOptionalCoord(data.longitude);
    if (lat === null || lng === null) return null;
    return { latitude: lat, longitude: lng };
  } catch {
    return null;
  }
}

export async function fetchOrdersByPhone(phone: string): Promise<Order[]> {
  const { formattedPhone, phone10 } = formatIndianPhone(phone);
  if (phone10.length !== 10) return [];

  const phoneVariants = Array.from(
    new Set([formattedPhone, phone10, `+${formattedPhone}`].filter(Boolean))
  );

  if (supabase) {
    try {
      const { data, error } = await supabase
        .from('orders')
        .select('*')
        .in('customer_phone', phoneVariants)
        .order('created_at', { ascending: false });

      if (error) {
        logSupabaseIssue('Supabase fetchOrdersByPhone error', error);
      } else if (data) {
        return data.map((row) => mapOrderRow(row as Record<string, unknown>));
      }
    } catch (err) {
      logSupabaseIssue('Supabase fetchOrdersByPhone unexpected error', err);
    }
  }
  return readLocalOrders()
    .filter((o) => formatIndianPhone(o.customer_phone).phone10 === phone10)
    .map((o) => mapOrderRow(o as unknown as Record<string, unknown>))
    .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
}

let realtimeChannelCounter = 0;

export function subscribeToCustomerOrders(
  phone: string,
  onOrdersChanged: () => void
): () => void {
  const { formattedPhone, phone10 } = formatIndianPhone(phone);
  const handleLocalEvent = () => onOrdersChanged();
  window.addEventListener('bathindabite-orders-updated', handleLocalEvent);

  if (!supabase || phone10.length !== 10) {
    return () => {
      window.removeEventListener('bathindabite-orders-updated', handleLocalEvent);
    };
  }

  realtimeChannelCounter += 1;
  const channelName = `orders-phone-${formattedPhone}-${realtimeChannelCounter}`;
  const channel = supabase
    .channel(channelName)
    .on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: 'orders',
        filter: `customer_phone=in.(${formattedPhone},${phone10})`,
      },
      () => {
        onOrdersChanged();
      }
    )
    .subscribe();

  return () => {
    window.removeEventListener('bathindabite-orders-updated', handleLocalEvent);
    void supabase?.removeChannel(channel);
  };
}

export interface RestaurantRealtimePayload {
  eventType: 'INSERT' | 'UPDATE' | 'DELETE';
  restaurant?: Restaurant;
  oldId?: string;
}

export function subscribeToRestaurants(
  onRestaurantsChanged: (change: RestaurantRealtimePayload) => void,
  onResync?: () => void
): () => void {
  if (!supabase) {
    return () => {};
  }

  let hasSubscribedOnce = false;
  let needsResync = false;
  realtimeChannelCounter += 1;
  const channelName = `restaurants-live-${realtimeChannelCounter}`;
  const channel = supabase
    .channel(channelName)
    .on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: 'restaurants',
      },
      (payload) => {
        const eventType = payload.eventType as 'INSERT' | 'UPDATE' | 'DELETE';
        if (eventType === 'DELETE') {
          const oldId =
            payload.old && typeof payload.old === 'object' && 'id' in payload.old
              ? String((payload.old as Record<string, unknown>).id || '')
              : '';
          onRestaurantsChanged({ eventType: 'DELETE', oldId });
          return;
        }
        if (payload.new && typeof payload.new === 'object') {
          const mapped = mapRestaurantRow(payload.new as Record<string, unknown>);
          onRestaurantsChanged({ eventType, restaurant: mapped });
        }
      }
    )
    .subscribe((status) => {
      if (status === 'SUBSCRIBED') {
        if (hasSubscribedOnce && needsResync) {
          needsResync = false;
          onResync?.();
        }
        hasSubscribedOnce = true;
      } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
        if (hasSubscribedOnce) {
          needsResync = true;
        }
      }
    });

  return () => {
    void supabase?.removeChannel(channel);
  };
}

export interface GroceryItemRealtimePayload {
  eventType: 'INSERT' | 'UPDATE' | 'DELETE';
  item?: GroceryItem;
  oldId?: string;
}

export function subscribeToGroceryItems(
  onGroceryItemsChanged: (change: GroceryItemRealtimePayload) => void
): () => void {
  if (!supabase) {
    return () => {};
  }

  realtimeChannelCounter += 1;
  const channelName = `grocery-items-live-${realtimeChannelCounter}`;
  const channel = supabase
    .channel(channelName)
    .on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: 'grocery_items',
      },
      (payload) => {
        const eventType = payload.eventType as 'INSERT' | 'UPDATE' | 'DELETE';
        if (eventType === 'DELETE') {
          const oldId =
            payload.old && typeof payload.old === 'object' && 'id' in payload.old
              ? String((payload.old as Record<string, unknown>).id || '')
              : '';
          onGroceryItemsChanged({ eventType: 'DELETE', oldId });
          return;
        }
        if (payload.new && typeof payload.new === 'object') {
          const mapped = mapGroceryItemRow(payload.new as Record<string, unknown>);
          onGroceryItemsChanged({ eventType, item: mapped });
        }
      }
    )
    .subscribe();

  return () => {
    void supabase?.removeChannel(channel);
  };
}

export function subscribeToOrderById(
  orderId: string,
  onOrderUpdated: (updatedOrder: Order) => void
): () => void {
  const handleLocalEvent = () => {
    const match = readLocalOrders().find((o) => o.id === orderId);
    if (match) {
      onOrderUpdated(mapOrderRow(match as unknown as Record<string, unknown>));
    }
  };
  window.addEventListener('bathindabite-orders-updated', handleLocalEvent);

  if (!supabase || !orderId) {
    return () => {
      window.removeEventListener('bathindabite-orders-updated', handleLocalEvent);
    };
  }

  realtimeChannelCounter += 1;
  const channelName = `order-live-${orderId}-${realtimeChannelCounter}`;
  const channel = supabase
    .channel(channelName)
    .on(
      'postgres_changes',
      {
        event: 'UPDATE',
        schema: 'public',
        table: 'orders',
        filter: `id=eq.${orderId}`,
      },
      (payload) => {
        if (payload?.new && typeof payload.new === 'object') {
          onOrderUpdated(mapOrderRow(payload.new as Record<string, unknown>));
        }
      }
    )
    .subscribe();

  return () => {
    window.removeEventListener('bathindabite-orders-updated', handleLocalEvent);
    void supabase?.removeChannel(channel);
  };
}

function normalizeLifecycleStatus(status?: string | null): string {
  return String(status || '')
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, '_');
}

const RIDER_VISIBLE_STATUSES = new Set([
  'ready',
  'ready_for_pickup',
  'handed_over',
  'picked_up',
  'out_for_delivery',
  'arriving_nearby',
  'delivered',
  'completed',
]);

export async function fetchOrdersForRestaurant(
  restaurantId?: string
): Promise<Order[]> {
  if (supabase) {
    try {
      let query = supabase
        .from('orders')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(80);

      if (restaurantId && restaurantId !== 'all') {
        query = query.eq('restaurant_id', restaurantId);
      }

      const { data, error } = await query;
      if (error) {
        logSupabaseIssue('Supabase fetchOrdersForRestaurant error', error);
      } else if (data) {
        return data.map((row) => mapOrderRow(row as Record<string, unknown>));
      }
    } catch (err) {
      logSupabaseIssue('Supabase fetchOrdersForRestaurant unexpected error', err);
    }
  }

  return readLocalOrders()
    .filter((o) => !restaurantId || restaurantId === 'all' || o.restaurant_id === restaurantId)
    .map((o) => mapOrderRow(o as unknown as Record<string, unknown>))
    .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
}

/**
 * Strictly returns ONLY orders that have reached READY_FOR_PICKUP or later.
 * Orders in Pending / Placed / Accepted / Preparing are NEVER sent to riders.
 */
export async function fetchRiderOrders(riderId: string): Promise<Order[]> {
  let allOrders: Order[] = [];

  if (supabase) {
    try {
      const { data, error } = await supabase
        .from('orders')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(80);

      if (error) {
        logSupabaseIssue('Supabase fetchRiderOrders error', error);
      } else if (data) {
        allOrders = data.map((row) => mapOrderRow(row as Record<string, unknown>));
      }
    } catch (err) {
      logSupabaseIssue('Supabase fetchRiderOrders unexpected error', err);
    }
  } else {
    allOrders = readLocalOrders()
      .map((o) => mapOrderRow(o as unknown as Record<string, unknown>))
      .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
  }

  return allOrders.filter((order) => {
    const norm = normalizeLifecycleStatus(order.status);
    if (!RIDER_VISIBLE_STATUSES.has(norm)) return false;

    if (norm === 'ready' || norm === 'ready_for_pickup') {
      return !order.rider_id || order.rider_id === riderId;
    }

    return !order.rider_id || order.rider_id === riderId;
  });
}

export function subscribeToAllOrders(onOrdersChanged: () => void): () => void {
  const handleLocalEvent = () => onOrdersChanged();
  window.addEventListener('bathindabite-orders-updated', handleLocalEvent);

  if (!supabase) {
    return () => {
      window.removeEventListener('bathindabite-orders-updated', handleLocalEvent);
    };
  }

  realtimeChannelCounter += 1;
  const channelName = `orders-all-${realtimeChannelCounter}`;
  const channel = supabase
    .channel(channelName)
    .on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: 'orders',
      },
      () => {
        onOrdersChanged();
      }
    )
    .subscribe();

  return () => {
    window.removeEventListener('bathindabite-orders-updated', handleLocalEvent);
    void supabase?.removeChannel(channel);
  };
}

async function resilientUpdateOrder(
  orderId: string,
  patch: Record<string, unknown>,
  metaKeys: string[] = []
): Promise<{ ok: boolean; order?: Order; error?: string }> {
  const metaPatch: OrderLifecycleMeta = {};
  for (const col of OPTIONAL_ORDER_COLUMNS) {
    if (col in patch) {
      (metaPatch as Record<string, unknown>)[col] = patch[col];
    }
  }
  if (Object.keys(metaPatch).length > 0) {
    saveOrderMeta([orderId, ...metaKeys], metaPatch);
  }

  if (supabase) {
    const updatePayload: Record<string, unknown> = { ...patch };

    for (let attempt = 0; attempt < 6; attempt += 1) {
      const { data, error } = await supabase
        .from('orders')
        .update(updatePayload)
        .eq('id', orderId)
        .select('*')
        .maybeSingle();

      if (!error) {
        if (!data) {
          return { ok: false, error: 'Order not found.' };
        }
        window.dispatchEvent(new CustomEvent('bathindabite-orders-updated'));
        return { ok: true, order: mapOrderRow(data as Record<string, unknown>) };
      }

      const isMissingCol =
        error.code === 'PGRST204' ||
        error.code === '42703' ||
        String(error.message || '').toLowerCase().includes('column');
      if (!isMissingCol) {
        return { ok: false, error: error.message || 'Unable to update order.' };
      }

      const missingCol = extractMissingColumnName(error);
      if (missingCol && missingCol in updatePayload) {
        delete updatePayload[missingCol];
      } else {
        let strippedAny = false;
        for (const optCol of OPTIONAL_ORDER_COLUMNS) {
          if (optCol in updatePayload) {
            delete updatePayload[optCol];
            strippedAny = true;
          }
        }
        if (!strippedAny) {
          return { ok: false, error: error.message || 'Unable to update order.' };
        }
      }
    }
    return { ok: false, error: 'Unable to update order columns.' };
  }

  const current = readLocalOrders();
  let updatedOrder: Order | undefined;
  const nextList = current.map((o) => {
    if (o.id !== orderId) return o;
    updatedOrder = { ...o, ...(patch as Partial<Order>) };
    return updatedOrder;
  });
  if (!updatedOrder) {
    return { ok: false, error: 'Order not found.' };
  }
  writeLocalOrders(nextList);
  return {
    ok: true,
    order: mapOrderRow(updatedOrder as unknown as Record<string, unknown>),
  };
}

export async function restaurantAcceptOrder(
  orderId: string,
  orderCode?: string
): Promise<{ ok: boolean; order?: Order; error?: string }> {
  const nowIso = new Date().toISOString();
  return resilientUpdateOrder(
    orderId,
    {
      status: 'Preparing',
      accepted_at: nowIso,
    },
    orderCode ? [orderCode] : []
  );
}

export async function restaurantMarkOrderReady(
  orderId: string,
  orderCode?: string
): Promise<{ ok: boolean; order?: Order; error?: string }> {
  const nowIso = new Date().toISOString();
  return resilientUpdateOrder(
    orderId,
    {
      status: 'Ready_for_Pickup',
      ready_at: nowIso,
      rider_alerted_at: nowIso,
    },
    orderCode ? [orderCode] : []
  );
}

export async function restaurantHandOverOrder(
  order: Order,
  enteredPin: string
): Promise<{ ok: boolean; order?: Order; error?: string }> {
  const expectedPin = String(order.pickup_pin || '').trim();
  const cleanEntered = enteredPin.trim();
  if (expectedPin && cleanEntered !== expectedPin) {
    return {
      ok: false,
      error: `Invalid Pickup PIN. Expected ${expectedPin} from rider.`,
    };
  }

  const nowIso = new Date().toISOString();
  return resilientUpdateOrder(
    order.id,
    {
      status: 'Out_for_Delivery',
      handed_over_at: nowIso,
      ...(order.rider_assigned_at ? {} : { rider_assigned_at: nowIso }),
    },
    order.order_id ? [order.order_id] : []
  );
}

export async function riderAcceptReadyOrder(
  order: Order,
  rider: {
    id: string;
    name: string;
    phone: string;
    lat?: number;
    lng?: number;
  }
): Promise<{ ok: boolean; order?: Order; error?: string }> {
  const norm = normalizeLifecycleStatus(order.status);
  if (norm !== 'ready' && norm !== 'ready_for_pickup') {
    return {
      ok: false,
      error: 'This order is not ready for rider pickup yet.',
    };
  }
  if (order.rider_id && order.rider_id !== rider.id) {
    return {
      ok: false,
      error: 'Another rider has already accepted this pickup.',
    };
  }

  const nowIso = new Date().toISOString();
  return resilientUpdateOrder(
    order.id,
    {
      rider_id: rider.id,
      rider_name: rider.name,
      rider_phone: rider.phone,
      rider_assigned_at: nowIso,
      ...(rider.lat != null ? { rider_lat: rider.lat } : {}),
      ...(rider.lng != null ? { rider_lng: rider.lng } : {}),
    },
    order.order_id ? [order.order_id] : []
  );
}

export async function riderUpdateDeliveryStatus(
  order: Order,
  nextStatus: 'Arriving_Nearby' | 'Delivered',
  coords?: { lat?: number; lng?: number }
): Promise<{ ok: boolean; order?: Order; error?: string }> {
  const nowIso = new Date().toISOString();
  return resilientUpdateOrder(
    order.id,
    {
      status: nextStatus,
      ...(nextStatus === 'Delivered' ? { delivered_at: nowIso } : {}),
      ...(coords?.lat != null ? { rider_lat: coords.lat } : {}),
      ...(coords?.lng != null ? { rider_lng: coords.lng } : {}),
    },
    order.order_id ? [order.order_id] : []
  );
}

export async function fetchAppSettings(): Promise<AppSettings | null> {
  if (!supabase) return null;
  try {
    const { data, error } = await supabase
      .from('app_settings')
      .select(
        'id, order_threshold, platform_fee_small, platform_fee_large, base_delivery_fee, base_delivery_km, extra_per_km_fee, rain_surge_fee'
      )
      .eq('id', 1)
      .maybeSingle();

    if (error || !data) {
      return null;
    }

    const parseNullableNumber = (val: unknown): number | null => {
      if (val === null || val === undefined || val === '') return null;
      const num = Number(val);
      return Number.isFinite(num) ? num : null;
    };

    const mappedSettings: AppSettings = {
      id: parseNullableNumber(data.id) ?? 1,
      order_threshold: parseNullableNumber(data.order_threshold),
      platform_fee_small: parseNullableNumber(data.platform_fee_small),
      platform_fee_large: parseNullableNumber(data.platform_fee_large),
      base_delivery_fee: parseNullableNumber(data.base_delivery_fee),
      base_delivery_km: parseNullableNumber(data.base_delivery_km),
      extra_per_km_fee: parseNullableNumber(data.extra_per_km_fee),
      rain_surge_fee: parseNullableNumber(data.rain_surge_fee),
    };
    saveAppSettingsCache(mappedSettings);
    return mappedSettings;
  } catch {
    return null;
  }
}
