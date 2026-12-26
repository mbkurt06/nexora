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

export interface ReadingPlace {
  articleId: string;
  issueDate: string | null;
  /** CSS-pixel distance from this card's top to the unobstructed reading line. */
  offset?: number;
}

export interface ReadingCandidate {
  articleId: string;
  issueDate: string | null;
  top: number;
  bottom: number;
}

/** Prefer the actual card crossing the reading line over a nearby next card.
 * In a two-column row, retain the previous anchor when both cards cross it.
 */
export function chooseReadingAnchor(
  candidates: ReadingCandidate[], line: number, viewportHeight: number, previousId?: string
): ReadingPlace | null {
  if (!Number.isFinite(line) || line < 0 || viewportHeight <= line) return null;
  const visible = candidates.filter(item => item.bottom > line && item.top < viewportHeight && item.bottom > item.top);
  const crossing = visible.filter(item => item.top <= line);
  const pool = crossing.length ? crossing : visible;
  if (!pool.length) return null;
  const anchor = (crossing.length ? crossing.find(item => item.articleId === previousId) : undefined)
    || pool.reduce((best, item) => Math.abs(item.top - line) < Math.abs(best.top - line) ? item : best);
  return { articleId: anchor.articleId, issueDate: anchor.issueDate, offset: Math.round(line - anchor.top) };
}

/** Keep a saved content-relative offset even if older cards or the sticky
 * header have moved. Clamp an offset if the saved card became shorter. */
export function readingScrollTarget(
  scrollY: number, cardTop: number, cardHeight: number, line: number, offset = 0
): number {
  const valid = Number.isFinite(offset) ? offset : 0;
  const bounded = Math.max(-10000, Math.min(valid, Math.max(0, cardHeight - 1)));
  return Math.max(0, scrollY + cardTop - line + bounded);
}

/** An automatic reading position is newer than a separately stored bookmark.
 * The bookmark only migrates users who have no historical automatic position.
 */
export function chooseResumePlace(position: ReadingPlace | null, bookmark: ReadingPlace | null) {
  return position || bookmark;
}

export function readPlace(key: string): ReadingPlace | null {
  try {
    const value = JSON.parse(localStorage.getItem(key) || 'null');
    if (value && typeof value.articleId === 'string') {
      return {
        articleId: value.articleId,
        issueDate: typeof value.issueDate === 'string' ? value.issueDate : null,
        ...(typeof value.offset === 'number' && Number.isFinite(value.offset) ? { offset: value.offset } : {}),
      };
    }
  } catch { /* Storage may be restricted. */ }
  return null;
}

export function writePlace(key: string, place: ReadingPlace | null) {
  try {
    if (place) localStorage.setItem(key, JSON.stringify(place));
    else localStorage.removeItem(key);
  } catch { /* Storage may be restricted. */ }
}
