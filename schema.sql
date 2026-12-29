-- BathindaBite Supabase Schema & Realtime Setup
-- Run this SQL in your Supabase SQL Editor

create extension if not exists "pgcrypto";

-- 1. Customers table
create table if not exists public.customers (
  phone text primary key,
  name text not null default 'Bathinda Foodie',
  saved_address text default '',
  locality text default 'Model Town Phase 1',
  customer_lat double precision,
  customer_lng double precision,
  created_at timestamptz not null default now()
);

-- 2. Restaurants table
create table if not exists public.restaurants (
  id text primary key,
  restaurant_id text,
  name text not null,
  locality text not null,
  cuisines text[] not null default '{}',
  image_url text not null,
  is_open boolean not null default true,
  is_online boolean not null default true,
  break_until timestamptz,
  open_time text,
  close_time text,
  rating numeric(2,1) not null default 4.2,
  delivery_time text not null default '25-30 mins',
  min_order integer not null default 99,
  is_pure_veg boolean not null default false,
  starting_price integer not null default 99,
  latitude double precision,
  longitude double precision,
  paired_grocery_store_id text,
  linked_grocery_store_id text,
  created_at timestamptz not null default now()
);

-- 3. Menu items table
create table if not exists public.menu_items (
  id text primary key,
  restaurant_id text not null references public.restaurants(id) on delete cascade,
  name text not null,
  category text not null,
  price integer not null,
  app_price integer,
  discount_price integer,
  other_app_price integer,
  is_veg boolean not null default true,
  description text not null default '',
  image_url text not null,
  in_stock boolean not null default true,
  is_recommended boolean not null default false,
  half_price numeric(10,2),
  full_price numeric(10,2),
  is_customisable boolean not null default false,
  created_at timestamptz not null default now()
);

-- 4. Orders table
create table if not exists public.orders (
  id uuid primary key default gen_random_uuid(),
  order_id text,
  restaurant_id text not null,
  restaurant_name text not null,
  restaurant_address text,
  restaurant_lat double precision,
  restaurant_lng double precision,
  customer_name text not null,
  customer_phone text not null,
  delivery_address text not null,
  locality text not null,
  latitude double precision,
  longitude double precision,
  delivery_lat double precision,
  delivery_lng double precision,
  maps_link text,
  items_json jsonb not null default '[]'::jsonb,
  items jsonb not null default '[]'::jsonb,
  item_total numeric(10,2) not null,
  food_subtotal numeric(10,2),
  delivery_fee numeric(10,2) not null default 30,
  distance_km double precision,
  rider_payout numeric(10,2),
  platform_fee numeric(10,2) not null default 15,
  food_gst numeric(10,2) not null default 0,
  delivery_gst numeric(10,2) not null default 0,
  platform_gst numeric(10,2) not null default 0,
  total_gst numeric(10,2) not null default 0,
  food_gst_amount numeric(10,2) not null default 0,
  delivery_gst_amount numeric(10,2) not null default 0,
  total_gst_amount numeric(10,2) not null default 0,
  delivery_tip integer not null default 0,
  has_grocery boolean not null default false,
  grocery_store_id text,
  grocery_items jsonb not null default '[]'::jsonb,
  grocery_total numeric(10,2) not null default 0,
  grocery_addon_fee numeric(10,2) not null default 0,
  grocery_picked_up boolean not null default false,
  food_status text,
  grocery_status text,
  grand_total numeric(10,2) not null,
  total_amount numeric(10,2),
  payout numeric(10,2),
  payment_method text not null check (payment_method in ('ONLINE', 'Online', 'COD', 'cod')),
  doorstep_payment_method text default 'cod',
  is_doorstep_paid boolean not null default false,
  payment_status text not null default 'Pending',
  razorpay_payment_id text,
  pickup_pin text,
  rider_id text,
  rider_name text,
  rider_phone text,
  rider_lat double precision,
  rider_lng double precision,
  status text not null default 'pending' check (
    status in (
      'pending', 'Pending', 'Placed', 'Accepted', 'Preparing',
      'Ready_for_Pickup', 'Handed_Over', 'Picked_Up',
      'Out_for_Delivery', 'Arriving_Nearby', 'Delivered', 'Cancelled',
      'PENDING', 'PLACED', 'ACCEPTED', 'PREPARING',
      'READY_FOR_PICKUP', 'HANDED_OVER', 'PICKED_UP',
      'OUT_FOR_DELIVERY', 'ARRIVING_NEARBY', 'DELIVERED', 'CANCELLED'
    )
  ),
  instructions text default '',
  delivery_instructions text default '',
  accepted_at timestamptz,
  ready_at timestamptz,
  rider_alerted_at timestamptz,
  rider_assigned_at timestamptz,
  handed_over_at timestamptz,
  delivered_at timestamptz,
  created_at timestamptz not null default now()
);

-- Safe idempotent migration for existing deployments
alter table public.orders add column if not exists pickup_pin text;
alter table public.orders add column if not exists rider_id text;
alter table public.orders add column if not exists rider_name text;
alter table public.orders add column if not exists rider_phone text;
alter table public.orders add column if not exists rider_lat double precision;
alter table public.orders add column if not exists rider_lng double precision;
alter table public.orders add column if not exists restaurant_address text;
alter table public.orders add column if not exists restaurant_lat double precision;
alter table public.orders add column if not exists restaurant_lng double precision;
alter table public.orders add column if not exists accepted_at timestamptz;
alter table public.orders add column if not exists ready_at timestamptz;
alter table public.orders add column if not exists rider_alerted_at timestamptz;
alter table public.orders add column if not exists rider_assigned_at timestamptz;
alter table public.orders add column if not exists handed_over_at timestamptz;
alter table public.orders add column if not exists delivered_at timestamptz;
alter table public.menu_items add column if not exists app_price integer;
alter table public.menu_items add column if not exists discount_price integer;
alter table public.menu_items add column if not exists other_app_price integer;
alter table public.menu_items add column if not exists half_price numeric(10,2);
alter table public.menu_items add column if not exists full_price numeric(10,2);
alter table public.menu_items add column if not exists is_customisable boolean not null default false;
alter table public.orders add column if not exists food_subtotal numeric(10,2);
alter table public.orders add column if not exists food_gst numeric(10,2);
alter table public.orders add column if not exists delivery_gst numeric(10,2);
alter table public.orders add column if not exists platform_gst numeric(10,2);
alter table public.orders add column if not exists total_gst numeric(10,2);
alter table public.orders add column if not exists food_gst_amount numeric(10,2) default 0;
alter table public.orders add column if not exists delivery_gst_amount numeric(10,2) default 0;
alter table public.orders add column if not exists total_gst_amount numeric(10,2) default 0;
alter table public.orders add column if not exists food_status text;
alter table public.orders add column if not exists grocery_status text;
alter table public.orders add column if not exists doorstep_payment_method text default 'cod';
alter table public.orders add column if not exists is_doorstep_paid boolean not null default false;
alter table public.orders add column if not exists delivery_instructions text default '';
alter table public.orders add column if not exists rider_payout numeric(10,2);
alter table public.restaurants add column if not exists is_online boolean not null default true;
alter table public.restaurants add column if not exists break_until timestamptz;
alter table public.restaurants add column if not exists open_time text;
alter table public.restaurants add column if not exists close_time text;
alter table public.restaurants add column if not exists linked_grocery_store_id text;
alter table public.orders add column if not exists has_grocery boolean not null default false;
alter table public.orders add column if not exists delivery_lat double precision;
alter table public.orders add column if not exists delivery_lng double precision;
alter table public.orders alter column item_total type numeric(10,2);
alter table public.orders alter column delivery_fee type numeric(10,2);
alter table public.orders alter column platform_fee type numeric(10,2);
alter table public.orders alter column grand_total type numeric(10,2);
alter table public.orders alter column total_amount type numeric(10,2);
alter table public.orders alter column payout type numeric(10,2);

-- 5. Daily Essentials Grocery Items table
create table if not exists public.grocery_items (
  id text primary key,
  grocery_store_id text,
  name text not null,
  category text default 'Daily Essentials',
  unit text default '',
  price integer not null,
  image_url text,
  in_stock boolean not null default true,
  created_at timestamptz not null default now()
);

create index if not exists idx_orders_customer_phone on public.orders (customer_phone, created_at desc);
create index if not exists idx_orders_restaurant_status on public.orders (restaurant_id, status, created_at desc);
create index if not exists idx_orders_status_created on public.orders (status, created_at desc);
create index if not exists idx_menu_items_restaurant on public.menu_items (restaurant_id);

-- Enable Row Level Security with permissive client access for customer app
alter table public.customers enable row level security;
alter table public.restaurants enable row level security;
alter table public.menu_items enable row level security;
alter table public.grocery_items enable row level security;
alter table public.orders enable row level security;

drop policy if exists "Public read restaurants" on public.restaurants;
create policy "Public read restaurants" on public.restaurants for select using (true);

drop policy if exists "Public read menu_items" on public.menu_items;
create policy "Public read menu_items" on public.menu_items for select using (true);

drop policy if exists "Public read grocery_items" on public.grocery_items;
create policy "Public read grocery_items" on public.grocery_items for select using (true);

drop policy if exists "Customer upsert own profile" on public.customers;
create policy "Customer upsert own profile" on public.customers for all using (true) with check (true);

drop policy if exists "Customer orders access" on public.orders;
create policy "Customer orders access" on public.orders for all using (true) with check (true);

-- 6. App Settings table
create table if not exists public.app_settings (
  id integer primary key default 1,
  order_threshold numeric(10,2) not null default 130,
  platform_fee_small numeric(10,2) not null default 12,
  platform_fee_large numeric(10,2) not null default 12,
  base_delivery_fee numeric(10,2) not null default 30,
  base_delivery_km numeric(10,2) not null default 3,
  extra_per_km_fee numeric(10,2) not null default 8,
  rain_surge_fee numeric(10,2) not null default 0,
  updated_at timestamptz not null default now()
);

alter table public.app_settings enable row level security;
drop policy if exists "Public read app_settings" on public.app_settings;
create policy "Public read app_settings" on public.app_settings for select using (true);

-- Enable Supabase Realtime for live restaurant status & order tracking
alter publication supabase_realtime add table public.restaurants;
alter publication supabase_realtime add table public.orders;

-- Sample Bathinda Restaurants Seed Data
insert into public.restaurants (id, name, locality, cuisines, image_url, is_open, rating, delivery_time, min_order, is_pure_veg, starting_price)
values
  ('rest-haveli', 'Bathinda Tandoor Haveli', 'Model Town Phase 1', array['North Indian', 'Tandoor', 'Thali'], '/src/assets/images/bathinda_tandoori_platter_1796725776300.jpg', true, 4.5, '25-30 mins', 120, false, 110),
  ('rest-chaap', 'Veer Ji Malai Chaap Wale', 'Ajit Road', array['Chaap', 'North Indian', 'Rolls'], '/src/assets/images/bathinda_soya_chaap_1796725778528.jpg', true, 4.4, '20-25 mins', 99, true, 99),
  ('rest-pizza', 'Oven Craft Woodfire Pizzeria', 'Bibiwala Road', array['Pizza', 'Burgers', 'Italian'], '/src/assets/images/bathinda_pizza_woodfired_1796725776733.jpg', true, 4.3, '25-30 mins', 149, true, 129),
  ('rest-momos', 'Pahadi Momo & Wok Express', 'Goniana Road', array['Momos', 'Chinese', 'Rolls'], '/src/assets/images/bathinda_momos_street_1796725776798.jpg', true, 4.2, '18-24 mins', 80, false, 79),
  ('rest-burger', 'Urban Grill Burger Co.', 'Power House Road', array['Burgers', 'Fries', 'Shakes'], '/src/assets/images/bathinda_burger_fries_1796725776959.jpg', true, 4.1, '22-28 mins', 99, false, 89),
  ('rest-rasoi', 'Bansal Shuddh Vaishno Dhaba', 'Bhagu Road', array['Thali', 'North Indian', 'Sweets'], '/src/assets/images/bathinda_sweets_thali_1796725779918.jpg', false, 4.6, '30-35 mins', 100, true, 90)
on conflict (id) do nothing;
