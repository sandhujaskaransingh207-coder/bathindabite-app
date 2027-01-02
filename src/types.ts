export type AppTab = 'home' | 'search' | 'orders' | 'profile';

export type PortalMode = 'customer' | 'restaurant' | 'rider';

export type OrderStatus =
  | 'Pending'
  | 'Placed'
  | 'Accepted'
  | 'Preparing'
  | 'Ready_for_Pickup'
  | 'Handed_Over'
  | 'Picked_Up'
  | 'Out_for_Delivery'
  | 'Arriving_Nearby'
  | 'Delivered'
  | 'Cancelled'
  | 'PENDING'
  | 'PLACED'
  | 'ACCEPTED'
  | 'PREPARING'
  | 'READY_FOR_PICKUP'
  | 'HANDED_OVER'
  | 'PICKED_UP'
  | 'OUT_FOR_DELIVERY'
  | 'ARRIVING_NEARBY'
  | 'DELIVERED'
  | 'CANCELLED'
  | 'pending'
  | 'placed'
  | 'accepted'
  | 'preparing'
  | 'ready'
  | 'ready_for_pickup'
  | 'handed_over'
  | 'picked_up'
  | 'out_for_delivery'
  | 'arriving_nearby'
  | 'delivered'
  | 'completed'
  | 'cancelled';

export type PaymentMethod = 'ONLINE' | 'Online' | 'COD' | 'cod';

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
  is_online?: boolean | null;
  break_until?: string | null;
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
  linked_grocery_store_id?: string | null;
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
  is_available?: boolean;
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
  /** Internal restaurant base cost only — do not display to customers when app_price is present */
  price: number;
  /** Customer-facing menu item price */
  app_price?: number;
  discount_price?: number | null;
  other_app_price?: number;
  rating?: number;
  reviews_count?: number;
  tags?: string[];
  is_veg: boolean;
  description: string;
  image?: string | null;
  image_url: string;
  is_available?: boolean;
  in_stock: boolean;
  is_recommended?: boolean;
  order_count?: number;
  half_price?: number | null;
  full_price?: number | null;
  is_customisable?: boolean;
  base_item_id?: string;
  selected_portion?: 'Half' | 'Full';
}

export interface CartItem {
  item: MenuItem;
  quantity: number;
}

export interface OrderItemSnapshot {
  id: string;
  name: string;
  price: number;
  app_price?: number | null;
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
  delivery_lat?: number | null;
  delivery_lng?: number | null;
  maps_link: string | null;
  items_json: OrderItemSnapshot[];
  items?: OrderItemSnapshot[];
  item_total: number;
  food_subtotal?: number;
  delivery_fee: number;
  distance_km?: number | null;
  rider_payout?: number;
  platform_fee: number;
  food_gst?: number;
  delivery_gst?: number;
  platform_gst?: number;
  total_gst?: number;
  food_gst_amount?: number;
  delivery_gst_amount?: number;
  total_gst_amount?: number;
  delivery_tip?: number;
  has_grocery?: boolean;
  grocery_store_id?: string | null;
  grocery_items?: OrderGroceryItem[];
  grocery_total?: number;
  grocery_addon_fee?: number;
  grocery_picked_up?: boolean;
  food_status?: string | null;
  grocery_status?: string | null;
  grand_total: number;
  total_amount?: number;
  payout?: number;
  payment_method: PaymentMethod;
  doorstep_payment_method?: string | null;
  is_doorstep_paid?: boolean;
  payment_status: string;
  razorpay_payment_id?: string | null;
  status: OrderStatus;
  instructions: string;
  delivery_instructions?: string | null;
  pickup_pin?: string | null;
  rider_id?: string | null;
  created_at: string;
  accepted_at?: string | null;
  ready_at?: string | null;
  rider_alerted_at?: string | null;
  rider_assigned_at?: string | null;
  handed_over_at?: string | null;
  delivered_at?: string | null;
  rider_lat?: number | null;
  rider_lng?: number | null;
  rider_name?: string | null;
  rider_phone?: string | null;
  restaurant_address?: string | null;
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

export interface AppSettings {
  id: number;
  order_threshold?: number | null;
  platform_fee_small?: number | null;
  platform_fee_large?: number | null;
  base_delivery_fee?: number | null;
  base_delivery_km?: number | null;
  extra_per_km_fee?: number | null;
  rain_surge_fee?: number | null;
}
