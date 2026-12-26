import { createClient } from '@supabase/supabase-js';
import { demoArticles } from './demo-articles';
import type { Article, Category, Importance } from './types';

// Publish prewritten daily classics only when their issue date arrives in Germany.
function todayInBerlin() {
  return new Intl.DateTimeFormat('sv-SE', { timeZone:'Europe/Berlin', year:'numeric', month:'2-digit', day:'2-digit' }).format(new Date());
}

interface ArticleRow {
  id: string;
  slug: string;
  title: string;
  summary: string;
  body: string[];
  category: string;
  subcategory: string;
  published_at: string | null;
  issue_date: string | null;
  updated_at: string | null;
  created_at: string | null;
  source_name: string | null;
  source_url: string | null;
  importance: string;
  read_time: number;
  cover_tone: string;
}

function database() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  return url && key ? createClient(url, key, { auth: { persistSession: false } }) : null;
}

function toArticle(row: ArticleRow): Article {
  return {
    id: row.id,
    slug: row.slug,
    title: row.title,
    summary: row.summary,
    body: row.body,
    category: row.category as Category,
    subcategory: row.subcategory,
    publishedAt: row.published_at,
    issueDate: row.issue_date,
    updatedAt: row.updated_at,
    createdAt: row.created_at,
    sourceName: row.source_name,
    sourceUrl: row.source_url,
    importance: row.importance as Importance,
    readTime: row.read_time,
    coverTone: row.cover_tone,
    isDemo: false,
  };
}

export async function getArticles(): Promise<Article[]> {
  const supabase = database();
  if (!supabase) return demoArticles;
  // Read every published issue in stable pages so an older reading place
  // is not silently dropped when more news arrives.
  const rows: ArticleRow[] = [];
  const pageSize = 500;
  const today = todayInBerlin();
  for (let from = 0; ; from += pageSize) {
    const { data, error } = await supabase.from('articles')
      .select('id,slug,title,summary,body,category,subcategory,published_at,issue_date,updated_at,created_at,source_name,source_url,importance,read_time,cover_tone')
      .eq('status', 'published')
      .lte('issue_date', today)
      .order('issue_date', { ascending: false })
      .order('id', { ascending: true })
      .range(from, from + pageSize - 1);
    if (error) { console.error('Could not load published news:', error.message); return []; }
    const page = (data || []) as ArticleRow[];
    rows.push(...page);
    if (page.length < pageSize) break;
  }
  return rows.map(toArticle);
}

export async function getArticle(slug: string): Promise<Article | null> {
  const supabase = database();
  if (!supabase) return demoArticles.find(article => article.slug === slug) ?? null;
  const { data, error } = await supabase.from('articles')
    .select('id,slug,title,summary,body,category,subcategory,published_at,issue_date,updated_at,created_at,source_name,source_url,importance,read_time,cover_tone')
    .eq('status', 'published').lte('issue_date', todayInBerlin()).eq('slug', slug).maybeSingle();
  if (error) { console.error('Could not load article:', error.message); return null; }
  return data ? toArticle(data as ArticleRow) : null;
}
