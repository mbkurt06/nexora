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

// Preserve the already-read archive as it was before append-only ordering was
// introduced. Later additions belong at the bottom of their dated edition.
const APPEND_ORDER_START = Date.parse('2026-12-26T19:00:00Z');
function createdTime(article: Article) {
  const ms = Date.parse(article.createdAt || '');
  // Preserve Postgres microsecond precision even when Date.parse truncates it.
  const fraction = article.createdAt?.match(/\.(\d+)/u)?.[1] || '';
  const remainder = Number(fraction.padEnd(6, '0').slice(3, 6));
  return {ms, remainder};
}

export function compareEditionArticles(a: Article, b: Article): number {
  const av = createdTime(a), bv = createdTime(b);
  const aAppend = av.ms >= APPEND_ORDER_START, bAppend = bv.ms >= APPEND_ORDER_START;
  if (aAppend !== bAppend) return aAppend ? 1 : -1;
  if (aAppend && bAppend) {
    // Same insert timestamp is a single batch; slug/id ties stay deterministic.
    // Source dates, importance, categories and edits can never move additions.
    return av.ms - bv.ms || av.remainder - bv.remainder || a.slug.localeCompare(b.slug) || a.id.localeCompare(b.id);
  }
  const rank = (category: Category) => {
    const i = CATEGORY_ORDER.indexOf(category);
    return i < 0 ? CATEGORY_ORDER.length : i;
  };
  return rank(a.category) - rank(b.category)
    || (b.publishedAt || '').localeCompare(a.publishedAt || '')
    || a.slug.localeCompare(b.slug);
}


export function editionsOf(articles: Article[]): Edition[] {
  const groups = new Map<string, Article[]>();
  for (const article of articles) {
    const date = issueOf(article) || '';
    const group = groups.get(date);
    if (group) group.push(article);
    else groups.set(date, [article]);
  }
  return Array.from(groups, ([date, list]) => ({
    date,
    articles: list.sort(compareEditionArticles)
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

/** Article rendering keeps a summary's paragraph breaks, and never repeats
 * editorial source metadata, the title or identical reporting paragraphs. */
export interface CardParagraph { text: string; why: boolean }
function paragraphKey(text: string) {
  return text.trim().replace(/\s+/gu, ' ').toLocaleLowerCase('tr-TR');
}
function splitParagraphs(text: string) {
  return text.split(/\r?\n\s*\r?\n/u).map(p => p.trim()).filter(Boolean);
}
function richParagraphsOf(article: Article): CardParagraph[] {
  const title = paragraphKey(article.title);
  const seen = new Set<string>();
  const summary = splitParagraphs(article.summary || '');
  const summaryKey = paragraphKey(article.summary || '');
  const result: CardParagraph[] = [];
  function add(raw: string) {
    let text = raw.trim();
    if (!text || /^(?:Kaynak tarihi|Ek kaynak)\s*:/iu.test(text)) return;
    if (paragraphKey(text.replace(/^Haber başlığı\s*:\s*/iu, '').replace(/^Başlık\s*:\s*/iu, '')) === title) return;
    const why = /^Neden önemli\s*[?:]?\s*/iu.test(text);
    if (why) text = text.replace(/^Neden önemli\s*[?:]?\s*/iu, '').trim();
    if (!text) return;
    const key = paragraphKey(text);
    if (seen.has(key)) return;
    seen.add(key);
    result.push({ text, why });
  }
  summary.forEach(add);
  for (const raw of article.body || []) {
    if (typeof raw !== 'string') continue;
    if (paragraphKey(raw) === summaryKey) continue;
    for (let paragraph of splitParagraphs(raw)) {
      // If a generated body repeats the complete summary as its literal opening,
      // keep only the additional reporting rather than dropping the added facts.
      for (const part of summary) {
        if (part && paragraph.startsWith(part) && paragraph.length > part.length && /\s/u.test(paragraph.charAt(part.length))) {
          paragraph = paragraph.slice(part.length).trim();
        }
      }
      add(paragraph);
    }
  }
  return result;
}

/** The feed is deliberately a short summary; full reporting lives in the story. */
export function cardParagraphsOf(article: Article): CardParagraph[] {
  return richParagraphsOf({...article, body: (article.body || []).filter(p => /^Neden önemli\s*[?:]?/iu.test(p.trim()))});
}

/** Prefer actual detail paragraphs, falling back to the summary for old issues. */
export function detailParagraphsOf(article: Article): CardParagraph[] {
  const full = richParagraphsOf({...article, summary: ''});
  if (full.some(p => !p.why)) return full;
  return richParagraphsOf(article);
}

const VIEW_POSITIONS_KEY = 'nexora:reading-views:v1';
type ReadingViewEntry = { key: string; place: ReadingPlace };
function readViews(): ReadingViewEntry[] {
  try {
    const value = JSON.parse(localStorage.getItem(VIEW_POSITIONS_KEY) || '[]');
    return Array.isArray(value) ? value.filter(entry =>
      typeof entry?.key === 'string' && typeof entry?.place?.articleId === 'string'
      && (entry.place.issueDate === null || typeof entry.place.issueDate === 'string')
      && (entry.place.offset === undefined || (typeof entry.place.offset === 'number' && Number.isFinite(entry.place.offset)))) : [];
  } catch { return []; }
}
export function readingViewKey(categories: string[]) {
  return [...new Set(categories)].sort().join('|');
}
export function readViewPosition(key: string): ReadingPlace | null {
  return readViews().find(entry => entry.key === key)?.place || null;
}
export function writeViewPosition(key: string, place: ReadingPlace) {
  try {
    const next = [{ key, place }, ...readViews().filter(entry => entry.key !== key)].slice(0, 24);
    localStorage.setItem(VIEW_POSITIONS_KEY, JSON.stringify(next));
  } catch { /* A local storage restriction must not interrupt reading. */ }
}

/** Prefer an exact visible anchor; otherwise find the nearest still-visible
 * article in that issue without mutating the original stored view position. */
export function nearestVisiblePlace(
  desired: ReadingPlace | null, full: Edition[], visible: Edition[], preferredDate?: string
): {place: ReadingPlace | null; exact: boolean} {
  if (!visible.length) return {place: null, exact: false};
  if (desired && visible.some(issue => issue.articles.some(article => article.id === desired.articleId))) {
    return {place: desired, exact: true};
  }
  const date = desired?.issueDate || preferredDate || visible.at(-1)?.date;
  let issue = visible.find(item => item.date === date);
  if (!issue && date) {
    const target = Date.parse(date + 'T12:00:00Z');
    const dated = visible.filter(item => item.date && Number.isFinite(Date.parse(item.date + 'T12:00:00Z')));
    if (dated.length && Number.isFinite(target)) issue = dated.reduce((best, item) =>
      Math.abs(Date.parse(item.date + 'T12:00:00Z') - target) < Math.abs(Date.parse(best.date + 'T12:00:00Z') - target) ? item : best);
  }
  issue ||= visible.at(-1);
  if (!issue?.articles.length) return {place:null, exact:false};
  const source = full.find(item => item.date === issue!.date);
  const originalIndex = source?.articles.findIndex(article => article.id === desired?.articleId) ?? -1;
  let candidate = issue.articles[0];
  if (source && originalIndex >= 0) candidate = issue.articles.reduce((best, article) =>
    Math.abs(source.articles.findIndex(a => a.id === article.id) - originalIndex) <
    Math.abs(source.articles.findIndex(a => a.id === best.id) - originalIndex) ? article : best);
  return {place:{articleId:candidate.id, issueDate:issue.date || null, offset:0}, exact:false};
}

/** Additional editorial verification URLs are kept out of the prose and rendered
 * as distinct direct publisher links. Never render non-HTTP schemes. */
export function additionalSourcesOf(article: Article): {url:string; label:string}[] {
  const sources: {url:string; label:string}[] = [];
  const seen = new Set<string>();
  const normalized = (raw: string) => {
    try {
      const url = new URL(raw);
      if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
      url.hash = '';
      return url;
    } catch { return null; }
  };
  if (article.sourceUrl) {
    const main = normalized(article.sourceUrl);
    if (main) seen.add(main.href);
  }
  for (const raw of article.body || []) {
    if (typeof raw !== 'string') continue;
    for (const line of raw.split(/\r?\n/u)) {
      const match = line.trim().match(/^Ek kaynak\s*:\s*(https?:\/\/[^\s]+)\s*$/iu);
      if (!match) continue;
      const url = normalized(match[1]);
      if (!url || seen.has(url.href)) continue;
      seen.add(url.href);
      sources.push({url: url.href, label: url.hostname.replace(/^www\./i,'')});
    }
  }
  return sources;
}
