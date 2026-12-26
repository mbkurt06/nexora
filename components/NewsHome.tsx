'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { Bookmark, BookOpen, CalendarDays, ExternalLink, Settings } from 'lucide-react';
import type { Article } from '@/lib/types';
import { CATEGORIES, CATEGORY_LABELS } from '@/lib/types';
import { additionalTextOf, editionsOf, issueOf, prettyDate, readPlace, sourceDateOf, writePlace, type ReadingPlace } from '@/lib/reading-feed';
import { ChatGPTAction } from '@/components/ChatGPTAction';
import { RefreshButton } from '@/components/RefreshButton';

const BOOKMARK_KEY = 'nexora:reading-bookmark:v2';
const READING_KEY = 'nexora:reading-place:v2';
const todayOnDevice = () => {
  const now = new Date();
  return [now.getFullYear(), String(now.getMonth() + 1).padStart(2, '0'), String(now.getDate()).padStart(2, '0')].join('-');
};

function datePart(value: string, what: 'day' | 'month') {
  const date = new Date(value + 'T12:00:00Z');
  return what === 'day' ? String(date.getUTCDate()) : new Intl.DateTimeFormat('tr-TR', { month: 'short', timeZone: 'UTC' }).format(date);
}

function safeSource(url: string | null) {
  try {
    const parsed = new URL(url || '');
    return ['https:', 'http:'].includes(parsed.protocol) ? parsed.href : null;
  } catch { return null; }
}

export function NewsHome({ articles, build }: { articles: Article[]; build: string }) {
  const editions = useMemo(() => editionsOf(articles), [articles]);
  const dates = useMemo(() => editions.map(issue => issue.date).filter(Boolean), [editions]);
  const defaultDate = dates.at(-1) || todayOnDevice();
  const [issueDate, setIssueDate] = useState(defaultDate);
  const [bookmark, setBookmark] = useState<ReadingPlace | null>(null);
  const [ready, setReady] = useState(false);
  const headerRef = useRef<HTMLElement>(null);
  const issueStripRef = useRef<HTMLDivElement>(null);
  const feedRef = useRef<HTMLElement>(null);
  const articleRefs = useRef(new Map<string, HTMLElement>());
  const issueRefs = useRef(new Map<string, HTMLElement>());
  const currentPlace = useRef<ReadingPlace | null>(null);
  const restoring = useRef(true);
  const userMoved = useRef(false);

  const jumpTo = (element: HTMLElement | null | undefined) => {
    if (!element) return false;
    const top = window.scrollY + element.getBoundingClientRect().top - (headerRef.current?.getBoundingClientRect().height || 0) - 12;
    window.scrollTo({ top: Math.max(0, top), behavior: 'instant' });
    return true;
  };

  useEffect(() => {
    const params = new URL(window.location.href);
    const requestedDate = params.searchParams.get('date');
    const requestedCategory = params.searchParams.get('category');
    const requestedSubcategory = params.searchParams.get('subcategory');
    const savedBookmark = readPlace(BOOKMARK_KEY);
    const savedPosition = readPlace(READING_KEY);
    setBookmark(savedBookmark);
    // Explicit old deep links still work, but the normal PWA entry always resumes.
    const explicit = requestedDate === 'all' || (requestedDate !== null && dates.includes(requestedDate))
      || (requestedCategory !== null && requestedCategory !== 'all');
    const matching = explicit && requestedCategory && requestedCategory !== 'all' && requestedCategory !== 'saved'
      ? editions.flatMap(i => i.articles).find(a => a.category === requestedCategory &&
        (!requestedSubcategory || a.subcategory === requestedSubcategory) &&
        (!requestedDate || requestedDate === 'all' || issueOf(a) === requestedDate))
      : undefined;
    const place = matching ? { articleId: matching.id, issueDate: issueOf(matching) } : !explicit ? savedBookmark || savedPosition : null;
    const fallbackDate = requestedDate && dates.includes(requestedDate) ? requestedDate
      : place?.issueDate && dates.includes(place.issueDate) ? place.issueDate : defaultDate;
    setIssueDate(fallbackDate);
    if (explicit) {
      // A stale date query must not override a newer saved reading place on the next launch.
      params.searchParams.delete('date');
      params.searchParams.delete('category');
      params.searchParams.delete('subcategory');
      if (params.hash === '#haberler') params.hash = '';
      window.history.replaceState(window.history.state, '', params.pathname + params.search + params.hash);
    }
    const previousRestoration = window.history.scrollRestoration;
    window.history.scrollRestoration = 'manual';
    let frame = 0;
    let active = true;
    const restore = () => {
      if (!active || userMoved.current) return;
      const element = place ? articleRefs.current.get(place.articleId) : undefined;
      const target = element || issueRefs.current.get(fallbackDate) || feedRef.current;
      jumpTo(target);
      if (element && place) currentPlace.current = place;
    };
    frame = requestAnimationFrame(() => {
      restore();
      setReady(true);
      restoring.current = false;
      // Font metrics can shift cards on first launch. Re-align once if the reader has not moved.
      if (document.fonts) void document.fonts.ready.then(restore);
    });
    const onUserMove = () => { userMoved.current = true; };
    window.addEventListener('touchstart', onUserMove, { passive: true });
    window.addEventListener('wheel', onUserMove, { passive: true });
    window.addEventListener('pointerdown', onUserMove, { passive: true });
    window.addEventListener('keydown', onUserMove);
    return () => {
      active = false;
      cancelAnimationFrame(frame);
      window.history.scrollRestoration = previousRestoration;
      window.removeEventListener('touchstart', onUserMove);
      window.removeEventListener('wheel', onUserMove);
      window.removeEventListener('pointerdown', onUserMove);
      window.removeEventListener('keydown', onUserMove);
    };
  // The initial position belongs to this page mount; date selection is handled separately.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!ready) return;
    const strip = issueStripRef.current;
    const selected = strip?.querySelector<HTMLButtonElement>('[aria-pressed="true"]');
    if (strip && selected) strip.scrollLeft = selected.offsetLeft - strip.offsetLeft + selected.offsetWidth / 2 - strip.clientWidth / 2;
  }, [ready, issueDate]);

  useEffect(() => {
    if (!ready) return;
    let scheduled = 0;
    const rememberVisible = () => {
      scheduled = 0;
      if (restoring.current) return;
      const readingLine = (headerRef.current?.getBoundingClientRect().bottom || 0) + 15;
      let visible: HTMLElement | null = null;
      let best = Infinity;
      for (const element of articleRefs.current.values()) {
        const rect = element.getBoundingClientRect();
        if (rect.bottom <= readingLine || rect.top >= window.innerHeight) continue;
        const distance = Math.abs(rect.top - readingLine);
        if (distance < best) { best = distance; visible = element; }
      }
      if (!visible?.dataset.articleId) return;
      const place = { articleId: visible.dataset.articleId, issueDate: visible.dataset.issueDate || null };
      if (currentPlace.current?.articleId !== place.articleId) {
        currentPlace.current = place;
        writePlace(READING_KEY, place);
      }
      if (place.issueDate) setIssueDate(place.issueDate);
    };
    const onScroll = () => {
      if (!scheduled) scheduled = requestAnimationFrame(rememberVisible);
    };
    const onExit = () => {
      if (scheduled) cancelAnimationFrame(scheduled);
      rememberVisible();
      if (currentPlace.current) writePlace(READING_KEY, currentPlace.current);
    };
    let resumeFrame = 0;
    const resumeMarked = () => {
      const saved = readPlace(BOOKMARK_KEY);
      const markedArticle = saved && articleRefs.current.get(saved.articleId);
      if (saved && markedArticle) {
        restoring.current = true;
        jumpTo(markedArticle);
        currentPlace.current = saved;
        if (saved.issueDate) setIssueDate(saved.issueDate);
        restoring.current = false;
      }
    };
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') onExit();
      else {
        cancelAnimationFrame(resumeFrame);
        resumeFrame = requestAnimationFrame(resumeMarked);
      }
    };
    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted) {
        cancelAnimationFrame(resumeFrame);
        resumeFrame = requestAnimationFrame(resumeMarked);
      }
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('pagehide', onExit);
    window.addEventListener('pageshow', onPageShow);
    document.addEventListener('visibilitychange', onVisibility);
    // Keep an explicit saved article intact: only automatic position changes on scroll.
    if (!currentPlace.current) onScroll();
    return () => {
      if (scheduled) cancelAnimationFrame(scheduled);
      cancelAnimationFrame(resumeFrame);
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('pagehide', onExit);
      window.removeEventListener('pageshow', onPageShow);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [ready]);

  const selectIssue = (date: string) => {
    const target = issueRefs.current.get(date);
    if (!target) return;
    userMoved.current = true;
    setIssueDate(date);
    jumpTo(target);
    const first = editions.find(issue => issue.date === date)?.articles[0];
    if (first) {
      const place = { articleId: first.id, issueDate: date };
      currentPlace.current = place;
      writePlace(READING_KEY, place);
    }
  };

  const mark = (article: Article) => {
    const place = bookmark?.articleId === article.id ? null : { articleId: article.id, issueDate: issueOf(article) };
    setBookmark(place);
    writePlace(BOOKMARK_KEY, place);
    const current = { articleId: article.id, issueDate: issueOf(article) };
    currentPlace.current = current;
    writePlace(READING_KEY, current);
  };

  const rememberArticle = (article: Article) => {
    const place = { articleId: article.id, issueDate: issueOf(article) };
    currentPlace.current = place;
    writePlace(READING_KEY, place);
  };

  return <div className="app-shell vertical-reader">
    <header className="site-header vertical-reader-header" ref={headerRef}>
      <div className="masthead">
        <Link href="/" className="brand" aria-label="Nexora ana sayfa">NEXORA<span className="brand-dot">.</span></Link>
        <RefreshButton articles={articles} build={build}/>
        <Link href="/settings" className="reader-settings" aria-label="Ayarlar"><Settings size={19}/></Link>
      </div>
      {dates.length > 0 && <div className="reader-date-wrap">
        <div className="edition-compact-toolbar">
          <span className="edition-compact-current">{dates.includes(issueDate) ? prettyDate(issueDate) : 'Yayın tarihleri'}</span>
          <label className="edition-calendar"><CalendarDays size={16}/><span className="sr-only">Yayın tarihi seç</span>
            <select aria-label="Arşivden tarih seç" value={dates.includes(issueDate) ? issueDate : defaultDate}
              onChange={event => selectIssue(event.target.value)}>
              {dates.map(date => <option key={date} value={date}>{prettyDate(date)}</option>)}
            </select>
          </label>
        </div>
        <div className="issue-strip" ref={issueStripRef} role="group" aria-label="Haber bulunan günler, eski tarihten yeni tarihe">
          {dates.map(date => <button key={date} data-issue-date={date} className={'issue-tab ' + (date === issueDate ? 'selected' : '')}
            aria-pressed={date === issueDate} aria-label={prettyDate(date)} onClick={() => selectIssue(date)}>
            <strong>{datePart(date, 'day')}</strong><span>{datePart(date, 'month')}</span>
          </button>)}
        </div>
      </div>}
    </header>

    <main className="main-content reader-main" id="haberler" ref={feedRef}>
      {editions.length ? editions.map(edition => <div key={edition.date || 'undated'} className="article-grid reader-edition"
        data-edition-date={edition.date} ref={element => { if (element) issueRefs.current.set(edition.date, element); else issueRefs.current.delete(edition.date); }}>
        {edition.articles.map((article, index) => {
          const extra = additionalTextOf(article);
          const sourceDate = sourceDateOf(article);
          const sourceUrl = safeSource(article.sourceUrl);
          const marked = bookmark?.articleId === article.id;
          return <article key={article.id} className={'news-card reader-card' + (marked ? ' reader-card-marked' : '')}
            data-article-id={article.id} data-issue-date={edition.date}
            ref={element => { if (element) articleRefs.current.set(article.id, element); else articleRefs.current.delete(article.id); }}>
            <div className="card-content">
              <div className="reader-card-heading">
                <span className="reader-card-date">{article.isDemo ? 'Örnek içerik' : edition.date ? prettyDate(edition.date) : 'Tarih belirtilmedi'}</span>
                <span>{index + 1} / {edition.articles.length}</span>
              </div>
              <div className="card-top">
                <div className="card-heading">
                  <span className={'card-art tone-' + article.coverTone} aria-hidden="true">{CATEGORIES.find(c => c.id === article.category)?.icon}</span>
                  <span>{CATEGORY_LABELS[article.category]} / {article.subcategory}</span>
                </div>
              </div>
              <Link className="card-title" href={'/story/' + article.slug} onClick={() => rememberArticle(article)}><h3>{article.title}</h3></Link>
              <p className="card-summary">{article.summary}</p>
              {extra && extra.text && <p className="reader-card-extra">{extra.label && <strong>{extra.label} </strong>}{extra.text}</p>}
              <div className="reader-card-footer">
                <div className="reader-source">
                  {sourceUrl ? <a href={sourceUrl} target="_blank" rel="noopener noreferrer" aria-label={'Kaynak: ' + (article.sourceName || 'Orijinal kaynak')}>
                    <span>{article.sourceName || 'Orijinal kaynak'}{sourceDate && ' · ' + sourceDate}</span><ExternalLink size={12} aria-hidden="true"/>
                  </a> : <span>{article.sourceName || 'Kaynak belirtilmedi'}{sourceDate && ' · ' + sourceDate}</span>}
                </div>
                <button className="reader-bookmark" type="button" aria-pressed={marked}
                  aria-label={marked ? 'Okuma işaretini kaldır' : 'Burada kaldım'} title={marked ? 'Okuma işaretini kaldır' : 'Burada kaldım'}
                  onClick={() => mark(article)}><Bookmark size={18} fill={marked ? 'currentColor' : 'none'}/></button>
                <ChatGPTAction article={article} placement="card" copyOnly onStart={() => rememberArticle(article)}/>
              </div>
              {marked && <span className="reader-marked-label">Burada kaldım</span>}
            </div>
          </article>;
        })}
      </div>) : <div className="empty-state"><BookOpen size={30}/><h3>Henüz yayımlanmış haber yok</h3><p>Yeni haberler yayımlandığında burada görünecek.</p></div>}
    </main>
    <footer className="footer"><span>NEXORA<span className="brand-dot">.</span></span><small>Kaynağı kontrol et. Merakla oku. Birlikte düşün.</small><span>© Nexora Günlük</span></footer>
  </div>;
}
