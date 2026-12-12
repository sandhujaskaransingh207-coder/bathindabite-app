import { MenuItem, Restaurant } from '../types';

const CATEGORY_KEYWORD_MAP: Record<string, string[]> = {
  pizza: ['pizza', 'pizzeria', 'margherita', 'farmhouse', 'pepperoni'],
  burgers: ['burger', 'burgers', 'patty', 'zinger', 'aloo tikki burger'],
  momos: ['momo', 'momos', 'dumpling', 'dimsum'],
  chaap: ['chaap', 'soya'],
  'north indian': [
    'north indian',
    'tandoor',
    'tandoori',
    'paneer',
    'dal',
    'naan',
    'roti',
    'kulcha',
    'paratha',
    'punjabi',
    'kadhai',
    'butter chicken',
    'tikka',
    'curry',
  ],
  chinese: [
    'chinese',
    'noodle',
    'chowmein',
    'manchurian',
    'fried rice',
    'hakka',
    'chilli',
    'spring roll',
    'momo',
    'wok',
    'schezwan',
  ],
  thali: ['thali', 'combo', 'platter', 'meal'],
  sweets: [
    'sweet',
    'sweets',
    'mithai',
    'gulab jamun',
    'rasmalai',
    'jalebi',
    'barfi',
    'ladoo',
    'halwa',
    'kheer',
    'dessert',
    'cake',
    'pastry',
  ],
};

export function getCategoryKeywords(categoryId: string): string[] {
  const normalized = String(categoryId || '').trim().toLowerCase();
  if (!normalized) return [];

  const mapped = CATEGORY_KEYWORD_MAP[normalized] || [];
  const singular =
    normalized.endsWith('s') && normalized.length > 3
      ? normalized.slice(0, -1)
      : normalized;

  return Array.from(new Set([normalized, singular, ...mapped].filter(Boolean)));
}

export function getCategoryQueryTerms(categoryId: string): string[] {
  const normalized = String(categoryId || '').trim().toLowerCase();
  if (!normalized) return [];

  switch (normalized) {
    case 'pizza':
      return ['pizza'];
    case 'burgers':
      return ['burger'];
    case 'momos':
      return ['momo'];
    case 'chaap':
      return ['chaap', 'soya'];
    case 'north indian':
      return ['north indian', 'tandoor', 'paneer', 'dal', 'naan', 'tikka'];
    case 'chinese':
      return ['chinese', 'noodle', 'chowmein', 'manchurian', 'hakka', 'momo'];
    case 'thali':
      return ['thali', 'combo', 'platter'];
    case 'sweets':
      return ['sweet', 'mithai', 'gulab jamun', 'rasmalai', 'jalebi', 'dessert'];
    default: {
      const singular =
        normalized.endsWith('s') && normalized.length > 3
          ? normalized.slice(0, -1)
          : normalized;
      return singular === normalized ? [normalized] : [singular, normalized];
    }
  }
}

export function textMatchesKeywords(text: string | undefined | null, keywords: string[]): boolean {
  if (!text) return false;
  const lower = String(text).toLowerCase();
  return keywords.some((kw) => lower.includes(kw));
}

export function restaurantMatchesCategory(rest: Restaurant, categoryId: string): boolean {
  const keywords = getCategoryKeywords(categoryId);
  if (keywords.length === 0) return true;

  if (textMatchesKeywords(rest.name, keywords)) return true;
  if (textMatchesKeywords(rest.category, keywords)) return true;
  if (textMatchesKeywords(rest.description, keywords)) return true;

  const cuisines = Array.isArray(rest.cuisines) ? rest.cuisines : [];
  if (cuisines.some((c) => textMatchesKeywords(c, keywords))) return true;

  const tags = Array.isArray(rest.tags) ? rest.tags : [];
  if (tags.some((t) => textMatchesKeywords(t, keywords))) return true;

  return false;
}

export function menuItemMatchesCategory(item: MenuItem, categoryId: string): boolean {
  const keywords = getCategoryKeywords(categoryId);
  if (keywords.length === 0) return true;

  return (
    textMatchesKeywords(item.name, keywords) ||
    textMatchesKeywords(item.category, keywords) ||
    textMatchesKeywords(item.description, keywords)
  );
}
