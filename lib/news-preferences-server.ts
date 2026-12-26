import 'server-only';

import { createClient } from '@supabase/supabase-js';
import type { Category } from './types';
import { DEFAULT_NEWS_CATEGORIES, validateCategories, type NewsPreferences } from './news-preferences';

function preferencesClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const token = process.env.NEXORA_PREFS_TOKEN;
  if (!url || !key || !token) return null;
  // This token is scoped by RLS to exactly one preferences row. The article
  // table continues to use its original published-only read permissions.
  return createClient(url, key, {
    auth: { persistSession: false },
    global: { headers: { 'x-nexora-preferences-token': token } }
  });
}

export async function getNewsPreferences(): Promise<NewsPreferences> {
  const client = preferencesClient();
  if (!client) return { categories: DEFAULT_NEWS_CATEGORIES, synced: false };
  try {
    const { data, error } = await client.from('nexora_reader_preferences').select('categories').eq('id', 1).single();
    const categories = validateCategories(data?.categories);
    if (!error && categories) return { categories, synced: true };
  } catch { /* Reading remains available if settings sync is offline. */ }
  console.error('Nexora preferences unavailable');
  return { categories: DEFAULT_NEWS_CATEGORIES, synced: false };
}

export async function saveNewsPreferences(categories: Category[]): Promise<NewsPreferences | null> {
  const client = preferencesClient();
  if (!client) return null;
  try {
    const { data, error } = await client.from('nexora_reader_preferences')
      .update({ categories, updated_at: new Date().toISOString() })
      .eq('id', 1).select('categories').single();
    const saved = validateCategories(data?.categories);
    if (!error && saved) return { categories: saved, synced: true };
  } catch { /* Never log the scoped token or request headers. */ }
  console.error('Nexora preferences save unavailable');
  return null;
}
