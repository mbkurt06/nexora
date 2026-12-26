'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { Bookmark, BookOpen, ChevronDown, ExternalLink, Settings } from 'lucide-react';
import type { Article } from '@/lib/types';
import { CATEGORIES, CATEGORY_LABELS } from '@/lib/types';
import { additionalTextOf, chooseReadingAnchor, chooseResumePlace, editionsOf, issueOf, prettyDate, readingScrollTarget, readPlace, sourceDateOf, writePlace, type ReadingCandidate, type ReadingPlace } from '@/lib/reading-feed';
import { ChatGPTAction } from '@/components/ChatGPTAction';
import { RefreshButton } from '@/components/RefreshButton';
import { resolvePreferences, type NewsPreferences } from '@/lib/news-preferences';

const BOOKMARK_KEY = 'nexora:reading-bookmark:v2';
const READING_KEY = 'nexora:reading-place:v2';
const COPIED_KEY = 'nexora:last-copied-article:v1';
const todayOnDevice = () => {
  const now = new Date();
  return [now.getFullYear(), String(now.getMonth() + 1).padStart(2, '0'), String(now.getDate()).padStart(2, '0')].join('-');
};

function safeSource(url: string | null) {
  try {
    const parsed = new URL(url || '');
    return ['https:', 'http:'].includes(parsed.protocol) ? parsed.href : null;
  } catch { return null; }
}

export function NewsHome({ articles, build, preferences }: { articles: Article[]; build: string; preferences: NewsPreferences }) {
  const [chosen, setChosen] = useState(preferences.categories);
  const [preferencesReady, setPreferencesReady] = useState(false);
  const [copiedArticle, setCopiedArticle] = useState<string | null>(null);
  const editions = useMemo(() => {
    const selected = new Set(chosen);
    return editionsOf(articles.filter(article => selected.has(article.category)));
  }, [articles, chosen]);
  const dates = useMemo(() => editions.map(issue => issue.date).filter(Boolean), [editions]);
  const defaultDate = dates.at(-1) || todayOnDevice();
  const [issueDate, setIssueDate] = useState(defaultDate);
  const [bookmark, setBookmark] = useState<ReadingPlace | null>(null);
  const [ready, setReady] = useState(false);
  const headerRef = useRef<HTMLElement>(null);
  const feedRef = useRef<HTMLElement>(null);
  const articleRefs = useRef(new Map<string, HTMLElement>());
  const issueRefs = useRef(new Map<string, HTMLElement>());
  const currentPlace = useRef<ReadingPlace | null>(null);
  const restoring = useRef(true);
  const releaseRestoreFrame = useRef(0);
  const previousEditions = useRef(editions);
  const userMoved = useRef(false);

  const readingLine = () => Math.max(0, headerRef.current?.getBoundingClientRect().bottom || 0) + 12;

  const jumpTo = (element: HTMLElement | null | undefined, offset = 0, onlyIfDisplaced = false) => {
    if (!element) return false;
    const rect = element.getBoundingClientRect();
    const top = readingScrollTarget(window.scrollY, rect.top, rect.height, readingLine(), offset);
    if (onlyIfDisplaced && Math.abs(top - window.scrollY) <= 4) return true;
    restoring.current = true;
    window.scrollTo({ top, behavior: 'instant' });
    // Do not mistake the programmatic scroll for a new user reading position.
    cancelAnimationFrame(releaseRestoreFrame.current);
    releaseRestoreFrame.current = requestAnimationFrame(() => { restoring.current = false; });
    return true;
  };

  const captureReadingPosition = () => {
    if (restoring.current) return null;
    const line = readingLine();
    const height = window.innerHeight;
    if (height <= line) return null;
    const candidates: ReadingCandidate[] = [];
    // Ref insertion order can change as editions render, so inspect all cards.
    for (const element of articleRefs.current.values()) {
      const rect = element.getBoundingClientRect();
      if (rect.top >= height || rect.bottom <= line || !element.dataset.articleId) continue;
      candidates.push({
        articleId: element.dataset.articleId,
        issueDate: element.dataset.issueDate || null,
        top: rect.top,
        bottom: rect.bottom,
      });
    }
    const position = chooseReadingAnchor(candidates, line, height, currentPlace.current?.articleId);
    if (position) {
      currentPlace.current = position;
      if (position.issueDate) setIssueDate(position.issueDate);
    }
    return position;
  };

  const flushReadingPosition = () => {
    const place = captureReadingPosition() || currentPlace.current;
    if (place) writePlace(READING_KEY, place);
  };

  useEffect(() => {
    const resolved = resolvePreferences(preferences);
    setChosen(resolved.categories);
    try { setCopiedArticle(localStorage.getItem(COPIED_KEY)); } catch {}
    setPreferencesReady(true);
  }, [preferences]);

  useEffect(() => {
    if (!preferencesReady) return;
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
    const place = matching ? { articleId: matching.id, issueDate: issueOf(matching) } : !explicit ? chooseResumePlace(savedPosition, savedBookmark) : null;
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
      if (element && place) currentPlace.current = place;
      const moved = jumpTo(target, element && place ? place.offset || 0 : 0);
      if (!moved) restoring.current = false;
    };
    frame = requestAnimationFrame(() => {
      restore();
      setReady(true);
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
      cancelAnimationFrame(releaseRestoreFrame.current);
      window.history.scrollRestoration = previousRestoration;
      window.removeEventListener('touchstart', onUserMove);
      window.removeEventListener('wheel', onUserMove);
      window.removeEventListener('pointerdown', onUserMove);
      window.removeEventListener('keydown', onUserMove);
    };
  // The initial position belongs to this page mount; date selection is handled separately.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [preferencesReady]);

  useEffect(() => {
    if (!ready) return;
    let scheduled = 0;
    let delayedWrite: number | undefined;
    let resumeFrame = 0;
    let lastSavedAt = 0;
    let suspended = false;

    const persistCurrent = () => {
      if (delayedWrite !== undefined) window.clearTimeout(delayedWrite);
      delayedWrite = undefined;
      if (currentPlace.current) {
        writePlace(READING_KEY, currentPlace.current);
        lastSavedAt = Date.now();
      }
    };
    const rememberVisible = () => {
      scheduled = 0;
      if (suspended || !captureReadingPosition()) return;
      // Use a short trailing debounce, with a periodic checkpoint during
      // continuous scrolling in case the OS terminates the PWA abruptly.
      if (Date.now() - lastSavedAt >= 750) persistCurrent();
      else {
        if (delayedWrite !== undefined) window.clearTimeout(delayedWrite);
        delayedWrite = window.setTimeout(persistCurrent, 140);
      }
    };
    const onScroll = () => {
      if (!suspended && !restoring.current && !scheduled) scheduled = requestAnimationFrame(rememberVisible);
    };
    const onExit = () => {
      if (scheduled) cancelAnimationFrame(scheduled);
      scheduled = 0;
      cancelAnimationFrame(resumeFrame);
      // The hidden/pagehide event must save synchronously. Do not recapture
      // after a second lifecycle event if the browser has already hidden UI.
      if (!suspended) captureReadingPosition();
      suspended = true;
      persistCurrent();
    };
    const resumeCurrent = () => {
      resumeFrame = 0;
      suspended = false;
      const saved = currentPlace.current || readPlace(READING_KEY);
      const element = saved && articleRefs.current.get(saved.articleId);
      if (saved && element) {
        currentPlace.current = saved;
        // A live backgrounded PWA usually still has the exact viewport.
        // Only correct a genuine displacement (e.g. layout/viewport changes).
        jumpTo(element, saved.offset || 0, true);
        if (saved.issueDate) setIssueDate(saved.issueDate);
      } else onScroll();
    };
    const scheduleResume = () => {
      cancelAnimationFrame(resumeFrame);
      resumeFrame = requestAnimationFrame(resumeCurrent);
    };
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') onExit();
      else if (suspended) scheduleResume();
    };
    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted) scheduleResume();
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('pagehide', onExit);
    window.addEventListener('pageshow', onPageShow);
    document.addEventListener('visibilitychange', onVisibility);
    // Initial scroll restoration is guarded until its frame has settled.
    scheduled = requestAnimationFrame(rememberVisible);
    return () => {
      if (scheduled) cancelAnimationFrame(scheduled);
      cancelAnimationFrame(resumeFrame);
      if (delayedWrite !== undefined) window.clearTimeout(delayedWrite);
      if (currentPlace.current) writePlace(READING_KEY, currentPlace.current);
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('pagehide', onExit);
      window.removeEventListener('pageshow', onPageShow);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  // Event handlers operate on mutable refs; no re-registration on scrolling.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready]);

  useEffect(() => {
    const changed = previousEditions.current !== editions;
    previousEditions.current = editions;
    if (!ready || !changed || !currentPlace.current) return;
    const saved = currentPlace.current;
    const target = articleRefs.current.get(saved.articleId);
    // Appending or updating an issue should not change the reading anchor.
    if (target) jumpTo(target, saved.offset || 0, true);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editions, ready]);

  const selectIssue = (date: string) => {
    const target = issueRefs.current.get(date);
    if (!target) return;
    userMoved.current = true;
    setIssueDate(date);
    jumpTo(target);
    const first = editions.find(issue => issue.date === date)?.articles[0];
    if (first) {
      const place = { articleId: first.id, issueDate: date, offset: 0 };
      currentPlace.current = place;
      writePlace(READING_KEY, place);
    }
  };

  const mark = (article: Article) => {
    // A manual mark is independent of the automatically followed reading line.
    const place = bookmark?.articleId === article.id ? null : { articleId: article.id, issueDate: issueOf(article), offset: 0 };
    setBookmark(place);
    writePlace(BOOKMARK_KEY, place);
    flushReadingPosition();
  };

  const goToBookmark = () => {
    if (!bookmark) return;
    const target = articleRefs.current.get(bookmark.articleId);
    if (!target) return;
    userMoved.current = true;
    jumpTo(target, 0);
    const position = { ...bookmark, offset: 0 };
    currentPlace.current = position;
    writePlace(READING_KEY, position);
    if (bookmark.issueDate) setIssueDate(bookmark.issueDate);
  };

  const rememberArticle = (_article: Article) => {
    flushReadingPosition();
  };

  const articleCopied = (articleId: string) => {
    setCopiedArticle(articleId);
    try { localStorage.setItem(COPIED_KEY, articleId); } catch {}
  };

  const hasVisibleBookmark = bookmark && editions.some(edition => edition.articles.some(article => article.id === bookmark.articleId));

  return <div className="app-shell vertical-reader" data-reader-ready={ready}>
    <header className="site-header vertical-reader-header" ref={headerRef}>
      <div className="masthead">
        <Link href="/" className="brand" aria-label="Nexora ana sayfa">NEXORA<span className="brand-dot">.</span></Link>
        <RefreshButton articles={articles} build={build}/>
        <a href="/settings" className="reader-settings" aria-label="Ayarlar" onClick={flushReadingPosition}><Settings size={19}/></a>
      </div>
      {dates.length > 0 && <div className="reader-date-wrap">
        <label className="reader-selected-date">
          <span>{dates.includes(issueDate) ? prettyDate(issueDate) : prettyDate(defaultDate)}</span>
          <ChevronDown size={17} aria-hidden="true"/>
          <select aria-label="Yayın tarihi seç" value={dates.includes(issueDate) ? issueDate : defaultDate}
            onChange={event => selectIssue(event.target.value)}>
            {dates.map(date => <option key={date} value={date}>{prettyDate(date)}</option>)}
          </select>
        </label>
        {hasVisibleBookmark && <button className="reader-manual-marker" type="button" aria-label="İşaretli habere dön" title="İşaretli habere dön" onClick={goToBookmark}><Bookmark size={18} fill="currentColor"/></button>}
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
                <ChatGPTAction article={article} placement="card" copyOnly copied={copiedArticle === article.id} onCopied={() => articleCopied(article.id)} onStart={() => rememberArticle(article)}/>
              </div>
              {marked && <span className="reader-marked-label">Burada kaldım</span>}
            </div>
          </article>;
        })}
      </div>) : <div className="empty-state"><BookOpen size={30}/><h3>Gösterilecek haber yok</h3><p>Haber temalarını Ayarlar’dan değiştirebilirsin.</p></div>}
    </main>
    <footer className="footer"><span>NEXORA<span className="brand-dot">.</span></span><small>Kaynağı kontrol et. Merakla oku. Birlikte düşün.</small><span>© Nexora Günlük</span></footer>
  </div>;
}
