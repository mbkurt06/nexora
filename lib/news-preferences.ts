import { CATEGORIES, type Category } from './types';

export const NEWS_CATEGORY_OPTIONS = CATEGORIES.map(category => ({
  ...category,
  name: category.id === 'series' ? 'Diziler ve Sinema' : category.name,
}));
export const DEFAULT_NEWS_CATEGORIES: Category[] = NEWS_CATEGORY_OPTIONS.map(option => option.id);
export const NEWS_PREFERENCES_KEY = 'nexora:news-preferences:v1';
export type NewsPreferences = { categories: Category[]; synced: boolean };

export function validateCategories(value: unknown): Category[] | null {
  if (!Array.isArray(value) || value.length > DEFAULT_NEWS_CATEGORIES.length ||
      value.some(item => typeof item !== 'string' || !DEFAULT_NEWS_CATEGORIES.includes(item as Category))) return null;
  const selected = new Set(value);
  return DEFAULT_NEWS_CATEGORIES.filter(category => selected.has(category));
}

export function readLocalPreferences(): NewsPreferences | null {
  try {
    const value = JSON.parse(localStorage.getItem(NEWS_PREFERENCES_KEY) || 'null');
    const categories = validateCategories(value?.categories);
    return categories ? { categories, synced: value.synced === true } : null;
  } catch { return null; }
}

export function cacheLocalPreferences(preferences: NewsPreferences) {
  try { localStorage.setItem(NEWS_PREFERENCES_KEY, JSON.stringify(preferences)); }
  catch { /* Local fallback is optional. */ }
}

export function resolvePreferences(server: NewsPreferences): NewsPreferences {
  const local = readLocalPreferences();
  if (local && (!server.synced || !local.synced)) return local;
  if (server.synced) cacheLocalPreferences(server);
  return server;
}
