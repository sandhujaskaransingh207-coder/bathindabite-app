export type AppTab = 'home' | 'search' | 'orders' | 'profile';

export type OrderStatus =
  | 'Pending'
  | 'Accepted'
  | 'Preparing'
  | 'Ready_for_Pickup'
  | 'Picked_Up'
  | 'Out_for_Delivery'
  | 'Delivered'
  | 'Cancelled'
  | 'pending'
  | 'accepted'
  | 'preparing'
  | 'ready'
  | 'ready_for_pickup'
  | 'picked_up'
  | 'out_for_delivery'
  | 'delivered'
  | 'completed'
  | 'cancelled';

export type PaymentMethod = 'ONLINE' | 'Online' | 'COD';

export interface Restaurant {
  id: string;
  restaurant_id?: string;
  name: string;
  locality: string;
  cuisines: string[];
  category?: string;
  tags?: string[];
  description?: string;
  image_url: string;
  is_open: boolean;
  rating: number;
  rating_count?: string | number | null;
  delivery_time: string;
  min_order: number;
  is_pure_veg: boolean;
  starting_price: number;
  delivery_minutes_max: number;
  logo_url?: string | null;
  offer_text?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  paired_grocery_store_id?: string | null;
}

export interface GroceryItem {
  id: string;
  grocery_store_id?: string | null;
  name: string;
  category?: string;
  unit?: string;
  price: number;
  image_url?: string;
  in_stock: boolean;
}

export interface OrderGroceryItem {
  name: string;
  qty: number;
  price: number;
}

export interface MenuItem {
  id: string;
  restaurant_id: string;
  restaurant_name?: string;
  name: string;
  category: string;
  price: number;
  discount_price?: number | null;
  other_app_price?: number;
  rating?: number;
  is_veg: boolean;
  description: string;
  image?: string | null;
  image_url: string;
  is_available?: boolean;
  in_stock: boolean;
  is_recommended?: boolean;
  order_count?: number;
}

export interface CartItem {
  item: MenuItem;
  quantity: number;
}

export interface OrderItemSnapshot {
  id: string;
  name: string;
  price: number;
  quantity: number;
  qty?: number;
  is_veg: boolean;
}

export interface Order {
  id: string;
  order_id?: string;
  restaurant_id: string;
  restaurant_name: string;
  customer_name: string;
  customer_phone: string;
  delivery_address: string;
  locality: string;
  latitude: number | null;
  longitude: number | null;
  maps_link: string | null;
  items_json: OrderItemSnapshot[];
  items?: OrderItemSnapshot[];
  item_total: number;
  delivery_fee: number;
  distance_km?: number | null;
  platform_fee: number;
  delivery_tip?: number;
  grocery_store_id?: string | null;
  grocery_items?: OrderGroceryItem[];
  grocery_total?: number;
  grocery_addon_fee?: number;
  grocery_picked_up?: boolean;
  grand_total: number;
  total_amount?: number;
  payout?: number;
  payment_method: PaymentMethod;
  payment_status: string;
  razorpay_payment_id?: string | null;
  status: OrderStatus;
  instructions: string;
  created_at: string;
  rider_lat?: number | null;
  rider_lng?: number | null;
  rider_name?: string | null;
  rider_phone?: string | null;
  restaurant_lat?: number | null;
  restaurant_lng?: number | null;
  eta_minutes?: number | null;
  estimated_arrival?: string | null;
}

export interface CustomerSession {
  id?: string;
  phone: string;
  name: string;
  saved_address: string;
  house_landmark?: string;
  locality: string;
  customer_lat?: number | null;
  customer_lng?: number | null;
  verified_at: string;
  is_logged_in?: boolean;
  msg91_token?: string;
}

export interface LocationData {
  label: string;
  full_address: string;
  locality: string;
  latitude: number | null;
  longitude: number | null;
  maps_link: string | null;
  source: 'gps' | 'manual';
  updated_at: string;
}

export interface PendingBufferOrder {
  order_id: string;
  payload: Omit<Order, 'id' | 'created_at' | 'status'>;
  expires_at: number;
  created_at: string;
}
