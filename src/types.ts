export type AppTab = 'home' | 'search' | 'orders' | 'profile';

export type OrderStatus =
  | 'Pending'
  | 'Accepted'
  | 'Preparing'
  | 'Ready_for_Pickup'
  | 'Out_for_Delivery'
  | 'Delivered'
  | 'Cancelled';

export type PaymentMethod = 'ONLINE' | 'Online' | 'COD';

export interface Restaurant {
  id: string;
  restaurant_id?: string;
  name: string;
  locality: string;
  cuisines: string[];
  image_url: string;
  is_open: boolean;
  rating: number;
  delivery_time: string;
  min_order: number;
  is_pure_veg: boolean;
  starting_price: number;
  delivery_minutes_max: number;
  latitude?: number | null;
  longitude?: number | null;
}

export interface MenuItem {
  id: string;
  restaurant_id: string;
  name: string;
  category: string;
  price: number;
  other_app_price?: number;
  rating?: number;
  is_veg: boolean;
  description: string;
  image_url: string;
  in_stock: boolean;
  is_recommended?: boolean;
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
  grand_total: number;
  total_amount?: number;
  payout?: number;
  payment_method: PaymentMethod;
  payment_status: string;
  razorpay_payment_id?: string | null;
  status: OrderStatus;
  instructions: string;
  created_at: string;
}

export interface CustomerSession {
  phone: string;
  name: string;
  saved_address: string;
  house_landmark?: string;
  locality: string;
  verified_at: string;
  is_logged_in?: boolean;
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
