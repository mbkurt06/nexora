import type { Article, Category } from './types';

const CATEGORY_ORDER: Category[] = ['science', 'technology', 'world', 'economy', 'environment', 'health', 'education', 'culture', 'books', 'classics', 'social', 'social_media', 'series', 'galatasaray', 'sports'];

export const issueOf = (article: Article) => article.issueDate || article.publishedAt?.slice(0, 10) || null;

export function prettyDate(value: string) {
  return new Intl.DateTimeFormat('tr-TR', {
    day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC'
  }).format(new Date(value + 'T12:00:00Z'));
}

/** Source metadata is distinct from the daily edition date. Never substitute the latter. */
export function sourceDateOf(article: Article): string | null {
  const stated = article.body?.find(paragraph => /^Kaynak tarihi\s*:/i.test(paragraph.trim()));
  if (stated) return stated.replace(/^\s*Kaynak tarihi\s*:\s*/i, '').trim() || null;
  if (article.publishedAt) {
    const date = article.publishedAt.slice(0, 10);
    if (/^\d{4}-\d{2}-\d{2}$/.test(date)) return prettyDate(date);
  }
  return null;
}

export function additionalTextOf(article: Article) {
  const paragraphs = (article.body || []).filter(p => !/^Kaynak tarihi\s*:/i.test(p.trim()));
  const why = paragraphs.find(p => /^Neden önemli\?/i.test(p.trim()));
  if (why) return { label: 'Neden önemli?', text: why.replace(/^\s*Neden önemli\?\s*/i, '').trim() };
  const summary = article.summary.trim().toLocaleLowerCase('tr-TR');
  const extra = paragraphs.find(p => p.trim() && !p.trim().toLocaleLowerCase('tr-TR').includes(summary.slice(0, 45)));
  return extra ? { label: '', text: extra } : null;
}

export interface Edition { date: string; articles: Article[] }

export function editionsOf(articles: Article[]): Edition[] {
  const groups = new Map<string, Article[]>();
  for (const article of articles) {
    const date = issueOf(article) || '';
    const group = groups.get(date);
    if (group) group.push(article);
    else groups.set(date, [article]);
  }
  const rank = (category: Category) => {
    const i = CATEGORY_ORDER.indexOf(category);
    return i < 0 ? CATEGORY_ORDER.length : i;
  };
  return Array.from(groups, ([date, list]) => ({
    date,
    articles: list.sort((a, b) => rank(a.category) - rank(b.category)
      || (b.publishedAt || '').localeCompare(a.publishedAt || '')
      || a.slug.localeCompare(b.slug))
  })).sort((a, b) => a.date.localeCompare(b.date));
}

export interface ReadingPlace { articleId: string; issueDate: string | null }

export function readPlace(key: string): ReadingPlace | null {
  try {
    const value = JSON.parse(localStorage.getItem(key) || 'null');
    if (value && typeof value.articleId === 'string') return { articleId: value.articleId, issueDate: typeof value.issueDate === 'string' ? value.issueDate : null };
  } catch { /* Storage may be restricted. */ }
  return null;
}
export function writePlace(key: string, place: ReadingPlace | null) {
  try {
    if (place) localStorage.setItem(key, JSON.stringify(place));
    else localStorage.removeItem(key);
  } catch { /* Storage may be restricted. */ }
}
