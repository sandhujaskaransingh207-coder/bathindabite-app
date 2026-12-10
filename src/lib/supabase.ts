import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { SAMPLE_MENU_ITEMS, SAMPLE_RESTAURANTS } from '../data/bathindaData';
import { CustomerSession, MenuItem, Order, OrderStatus, Restaurant } from '../types';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

export const isSupabaseConfigured = Boolean(
  supabaseUrl && supabaseAnonKey && supabaseUrl.startsWith('http')
);

export const supabase: SupabaseClient | null = isSupabaseConfigured
  ? createClient(supabaseUrl!, supabaseAnonKey!)
  : null;

const LOCAL_ORDERS_KEY = 'bathindabite_local_orders_v1';
const LOCAL_CUSTOMER_KEY = 'bathindabite_customer_session_v1';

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

export function getSavedSession(): CustomerSession | null {
  try {
    const raw = localStorage.getItem(LOCAL_CUSTOMER_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<CustomerSession>;
    const cleanPhone = String(parsed?.phone || '').replace(/\D/g, '');
    if (cleanPhone.length !== 10 || parsed?.is_logged_in === false) return null;
    return {
      phone: cleanPhone,
      name: parsed.name?.trim() || 'Bathinda Foodie',
      saved_address: parsed.saved_address || '',
      house_landmark: parsed.house_landmark || '',
      locality: parsed.locality || 'Model Town Phase 1',
      verified_at: parsed.verified_at || new Date().toISOString(),
      is_logged_in: true,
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
  phone: string;
  name: string;
  saved_address: string;
  house_landmark?: string;
  locality: string;
}): Promise<void> {
  const existing = getSavedSession();
  const isSameUser = existing?.phone === customer.phone;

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

  saveSessionLocally({
    phone: customer.phone,
    name: resolvedName,
    saved_address: resolvedAddress,
    house_landmark: resolvedLandmark,
    locality: resolvedLocality,
    verified_at:
      (isSameUser ? existing?.verified_at : undefined) || new Date().toISOString(),
    is_logged_in: true,
  });

  if (!supabase) return;
  try {
    await supabase.from('customers').upsert(
      {
        phone: customer.phone,
        name: resolvedName,
        saved_address: resolvedAddress,
        locality: resolvedLocality,
      },
      { onConflict: 'phone' }
    );
  } catch {
    // fallback already saved locally
  }
}

export async function fetchCustomerProfile(phone: string): Promise<CustomerSession | null> {
  const local = getSavedSession();
  const matchingLocal = local?.phone === phone ? local : null;
  if (!supabase) return matchingLocal;

  try {
    const { data, error } = await supabase
      .from('customers')
      .select('phone, name, saved_address, locality, created_at')
      .eq('phone', phone)
      .maybeSingle();

    if (error || !data) return matchingLocal;

    const mergedName =
      data.name && data.name !== 'Bathinda Foodie'
        ? data.name
        : matchingLocal?.name || data.name || 'Bathinda Foodie';

    const merged: CustomerSession = {
      phone: data.phone,
      name: mergedName,
      saved_address: matchingLocal?.saved_address || data.saved_address || '',
      house_landmark: matchingLocal?.house_landmark || '',
      locality: matchingLocal?.locality || data.locality || 'Model Town Phase 1',
      verified_at:
        matchingLocal?.verified_at || data.created_at || new Date().toISOString(),
      is_logged_in: true,
    };
    saveSessionLocally(merged);
    return merged;
  } catch {
    return matchingLocal;
  }
}

export async function fetchRestaurants(): Promise<Restaurant[]> {
  if (!supabase) return SAMPLE_RESTAURANTS;
  try {
    const { data, error } = await supabase
      .from('restaurants')
      .select('*')
      .order('is_open', { ascending: false })
      .order('rating', { ascending: false });

    if (error || !data || data.length === 0) return SAMPLE_RESTAURANTS;

    return data.map((row) => {
      const sampleMatch = SAMPLE_RESTAURANTS.find(
        (s) => s.id === row.id || s.id === row.restaurant_id
      );
      const timeStr = String(row.delivery_time || '25-30 mins');
      const maxMinMatch = timeStr.match(/(\d+)\s*mins?/i);
      const maxMin = maxMinMatch ? parseInt(maxMinMatch[1], 10) : sampleMatch?.delivery_minutes_max || 30;
      return {
        id: row.id,
        restaurant_id: row.restaurant_id ? String(row.restaurant_id) : undefined,
        name: row.name,
        locality: row.locality,
        cuisines: Array.isArray(row.cuisines) ? row.cuisines : [],
        image_url: row.image_url || sampleMatch?.image_url || SAMPLE_RESTAURANTS[0].image_url,
        is_open: Boolean(row.is_open),
        rating: Number(row.rating) || 4.2,
        delivery_time: timeStr,
        min_order: Number(row.min_order) || 99,
        is_pure_veg: Boolean(row.is_pure_veg),
        starting_price: Number(row.starting_price) || sampleMatch?.starting_price || 99,
        delivery_minutes_max: maxMin,
        latitude:
          row.latitude != null && Number.isFinite(Number(row.latitude))
            ? Number(row.latitude)
            : null,
        longitude:
          row.longitude != null && Number.isFinite(Number(row.longitude))
            ? Number(row.longitude)
            : null,
      };
    });
  } catch {
    return SAMPLE_RESTAURANTS;
  }
}

export async function fetchAllMenuItems(): Promise<MenuItem[]> {
  if (!supabase) return SAMPLE_MENU_ITEMS;
  try {
    const { data, error } = await supabase.from('menu_items').select('*');
    if (error || !data || data.length === 0) return SAMPLE_MENU_ITEMS;
    return data.map((row) => ({
      id: row.id,
      restaurant_id: row.restaurant_id,
      name: row.name,
      category: row.category,
      price: Number(row.price),
      other_app_price:
        row.other_app_price != null && Number(row.other_app_price) > 0
          ? Number(row.other_app_price)
          : undefined,
      rating:
        row.rating != null && Number(row.rating) > 0
          ? Number(row.rating)
          : undefined,
      is_veg: Boolean(row.is_veg),
      description: row.description || '',
      image_url: row.image_url || SAMPLE_RESTAURANTS[0].image_url,
      in_stock: row.in_stock !== false,
      is_recommended: Boolean(row.is_recommended),
    }));
  } catch {
    return SAMPLE_MENU_ITEMS;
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

export async function createOrder(
  payload: Omit<Order, 'id' | 'created_at' | 'status'>
): Promise<Order> {
  const generatedOrderId = payload.order_id || `BB-${Date.now().toString().slice(-6)}`;
  const normalizedItems = payload.items_json.map((item) => ({
    ...item,
    qty: item.qty ?? item.quantity,
  }));

  const localId =
    typeof crypto !== 'undefined' && crypto.randomUUID
      ? crypto.randomUUID()
      : `bb-${Date.now()}-${Math.floor(Math.random() * 1000)}`;

  const fallbackOrder: Order = {
    ...payload,
    id: localId,
    order_id: generatedOrderId,
    items_json: normalizedItems,
    items: normalizedItems,
    distance_km: payload.distance_km ?? null,
    delivery_tip: payload.delivery_tip ?? 0,
    total_amount: payload.grand_total,
    payout: payload.item_total,
    razorpay_payment_id: payload.razorpay_payment_id ?? null,
    status: 'Pending',
    created_at: new Date().toISOString(),
  };

  if (supabase) {
    const { data, error } = await supabase
      .from('orders')
      .insert({
        order_id: generatedOrderId,
        restaurant_id: payload.restaurant_id,
        restaurant_name: payload.restaurant_name,
        customer_name: payload.customer_name,
        customer_phone: payload.customer_phone,
        delivery_address: payload.delivery_address,
        locality: payload.locality,
        latitude: payload.latitude,
        longitude: payload.longitude,
        maps_link: payload.maps_link,
        items_json: normalizedItems,
        items: normalizedItems,
        item_total: payload.item_total,
        delivery_fee: payload.delivery_fee,
        distance_km: payload.distance_km ?? null,
        platform_fee: payload.platform_fee,
        delivery_tip: payload.delivery_tip ?? 0,
        grand_total: payload.grand_total,
        total_amount: payload.grand_total,
        payout: payload.item_total,
        payment_method: payload.payment_method,
        payment_status: payload.payment_status,
        razorpay_payment_id: payload.razorpay_payment_id ?? null,
        status: 'Pending',
        instructions: payload.instructions,
      })
      .select('*')
      .single();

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

    window.dispatchEvent(new CustomEvent('bathindabite-orders-updated'));
    return data as Order;
  }

  const current = readLocalOrders();
  writeLocalOrders([fallbackOrder, ...current]);
  return fallbackOrder;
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

export async function updateLocalDemoOrderStatus(orderId: string, status: OrderStatus) {
  const current = readLocalOrders();
  const updated = current.map((o) => {
    if (o.id !== orderId) return o;
    if (o.status === 'Cancelled' || o.status === 'Delivered') return o;
    return { ...o, status };
  });
  writeLocalOrders(updated);
}

export async function fetchOrdersByPhone(phone: string): Promise<Order[]> {
  if (supabase) {
    try {
      const { data, error } = await supabase
        .from('orders')
        .select('*')
        .eq('customer_phone', phone)
        .order('created_at', { ascending: false });

      if (!error && data) {
        return data.map((row) => ({
          ...row,
          items_json:
            Array.isArray(row.items_json) && row.items_json.length > 0
              ? row.items_json
              : Array.isArray(row.items)
                ? row.items
                : [],
          grand_total: Number(row.grand_total ?? row.total_amount ?? 0),
        })) as Order[];
      }
    } catch {
      // fallback to local
    }
  }
  return readLocalOrders()
    .filter((o) => o.customer_phone === phone)
    .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
}

let realtimeChannelCounter = 0;

export function subscribeToCustomerOrders(
  phone: string,
  onOrdersChanged: () => void
): () => void {
  const handleLocalEvent = () => onOrdersChanged();
  window.addEventListener('bathindabite-orders-updated', handleLocalEvent);

  if (!supabase) {
    return () => {
      window.removeEventListener('bathindabite-orders-updated', handleLocalEvent);
    };
  }

  realtimeChannelCounter += 1;
  const channelName = `orders-phone-${phone}-${realtimeChannelCounter}`;
  const channel = supabase
    .channel(channelName)
    .on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: 'orders',
        filter: `customer_phone=eq.${phone}`,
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
