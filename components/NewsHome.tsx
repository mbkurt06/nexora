'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { BookOpen, ChevronDown, ExternalLink, Settings } from 'lucide-react';
import type { Article } from '@/lib/types';
import { CATEGORIES, CATEGORY_LABELS } from '@/lib/types';
import { additionalSourcesOf, cardParagraphsOf, chooseReadingAnchor, chooseResumePlace, editionsOf, issueOf, nearestVisiblePlace, prettyDate, readingScrollTarget, readingViewKey, readViewPosition, readPlace, sourceDateOf, writePlace, writeViewPosition, type ReadingCandidate, type ReadingPlace } from '@/lib/reading-feed';
import { ChatGPTAction } from '@/components/ChatGPTAction';
import { RefreshButton } from '@/components/RefreshButton';
import { NEWS_CATEGORY_OPTIONS, readDisplayCategories, saveDisplayCategories, resolvePreferences, type NewsPreferences } from '@/lib/news-preferences';
import { FeedCategoryFilter } from '@/components/FeedCategoryFilter';
import type { Category } from '@/lib/types';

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
  const [collection, setCollection] = useState(preferences.categories);
  const [chosen, setChosen] = useState(preferences.categories);
  const [preferencesReady, setPreferencesReady] = useState(false);
  const [copiedArticle, setCopiedArticle] = useState<string | null>(null);
  const editions = useMemo(() => {
    const selected = new Set(chosen);
    return editionsOf(articles.filter(article => selected.has(article.category)));
  }, [articles, chosen]);
  const allEditions = useMemo(() => editionsOf(articles), [articles]);
  const dates = useMemo(() => editions.map(issue => issue.date).filter(Boolean), [editions]);
  const allDates = useMemo(() => allEditions.map(issue => issue.date).filter(Boolean), [allEditions]);
  const defaultDate = dates.at(-1) || allDates.at(-1) || todayOnDevice();
  const dateOptions = dates.length ? dates : allDates;
  const [issueDate, setIssueDate] = useState(defaultDate);
  const [ready, setReady] = useState(false);
  const headerRef = useRef<HTMLElement>(null);
  const feedRef = useRef<HTMLElement>(null);
  const articleRefs = useRef(new Map<string, HTMLElement>());
  const issueRefs = useRef(new Map<string, HTMLElement>());
  const currentPlace = useRef<ReadingPlace | null>(null);
  const restoring = useRef(true);
  const releaseRestoreFrame = useRef(0);
  const previousEditions = useRef(editions);
  const currentView = useRef(readingViewKey(chosen));
  const pendingFilter = useRef<{ desired: ReadingPlace | null; date: string; key: string } | null>(null);
  const provisional = useRef(false);
  const programmaticY = useRef(0);
  const userMoved = useRef(false);

  const readingLine = () => Math.max(0, headerRef.current?.getBoundingClientRect().bottom || 0) + 12;

  const jumpTo = (element: HTMLElement | null | undefined, offset = 0, onlyIfDisplaced = false) => {
    if (!element) return false;
    const rect = element.getBoundingClientRect();
    const top = readingScrollTarget(window.scrollY, rect.top, rect.height, readingLine(), offset);
    if (onlyIfDisplaced && Math.abs(top - window.scrollY) <= 4) return true;
    restoring.current = true;
    window.scrollTo({ top, behavior: 'instant' });
    programmaticY.current = window.scrollY;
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

  const persistPosition = (place: ReadingPlace | null) => {
    if (!place || provisional.current) return;
    writeViewPosition(currentView.current, place);
    writePlace(READING_KEY, place);
  };
  const flushReadingPosition = () => {
    const place = captureReadingPosition() || currentPlace.current;
    persistPosition(place);
  };

  useEffect(() => {
    const resolved = resolvePreferences(preferences);
    setCollection(resolved.categories);
    const display = readDisplayCategories() ?? resolved.categories;
    currentView.current = readingViewKey(display);
    setChosen(display);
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
    // Explicit old deep links still work, but the normal PWA entry always resumes.
    const explicit = requestedDate === 'all' || (requestedDate !== null && dates.includes(requestedDate))
      || (requestedCategory !== null && requestedCategory !== 'all');
    const matching = explicit && requestedCategory && requestedCategory !== 'all' && requestedCategory !== 'saved'
      ? editions.flatMap(i => i.articles).find(a => a.category === requestedCategory &&
        (!requestedSubcategory || a.subcategory === requestedSubcategory) &&
        (!requestedDate || requestedDate === 'all' || issueOf(a) === requestedDate))
      : undefined;
    const place = matching ? { articleId: matching.id, issueDate: issueOf(matching) } : !explicit ? readViewPosition(currentView.current) || chooseResumePlace(savedPosition, savedBookmark) : null;
    const fallbackDate = requestedDate && dates.includes(requestedDate) ? requestedDate
      : place?.issueDate && dates.includes(place.issueDate) ? place.issueDate : defaultDate;
    const resolved = nearestVisiblePlace(place, allEditions, editions, fallbackDate);
    const resumePlace = resolved.place;
    const resumeDate = resumePlace?.issueDate || fallbackDate;
    setIssueDate(resumeDate);
    // A fallback for a temporarily hidden article is not a new reading place.
    provisional.current = Boolean(place && !resolved.exact);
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
      const element = resumePlace ? articleRefs.current.get(resumePlace.articleId) : undefined;
      const target = element || issueRefs.current.get(resumeDate) || feedRef.current;
      currentPlace.current = element ? resumePlace : null;
      const moved = jumpTo(target, element && resumePlace ? resumePlace.offset || 0 : 0);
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
        persistPosition(currentPlace.current);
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
      if (!suspended && !restoring.current && !scheduled) {
        if (provisional.current && Math.abs(window.scrollY - programmaticY.current) > 4) provisional.current = false;
        scheduled = requestAnimationFrame(rememberVisible);
      }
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
      const saved = currentPlace.current || readViewPosition(currentView.current) || readPlace(READING_KEY);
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
      persistPosition(currentPlace.current);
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
    if (!ready || !changed) return;
    const pending = pendingFilter.current;
    if (pending) {
      pendingFilter.current = null;
      currentView.current = pending.key;
      const restored = nearestVisiblePlace(pending.desired, allEditions, editions, pending.date);
      provisional.current = Boolean(pending.desired && !restored.exact);
      currentPlace.current = restored.place;
      if (restored.place?.issueDate) setIssueDate(restored.place.issueDate);
      if (restored.place) {
        const element = articleRefs.current.get(restored.place.articleId);
        if (element) jumpTo(element, restored.place.offset || 0);
        else restoring.current = false;
      } else {
        jumpTo(feedRef.current, 0);
      }
      // Exact restorations can update the selected view without replacing other views.
      persistPosition(currentPlace.current);
      return;
    }
    const saved = currentPlace.current;
    const target = saved && articleRefs.current.get(saved.articleId);
    if (saved && target) jumpTo(target, saved.offset || 0, true);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editions, ready]);

  const selectIssue = (date: string) => {
    const target = issueRefs.current.get(date);
    userMoved.current = true;
    setIssueDate(date);
    if (!target) return;
    provisional.current = false;
    jumpTo(target);
    const first = editions.find(issue => issue.date === date)?.articles[0];
    if (first) {
      const place = { articleId: first.id, issueDate: date, offset: 0 };
      currentPlace.current = place;
      persistPosition(place);
    }
  };

  const selectCategories = (selection: Category[]) => {
    const key = readingViewKey(selection);
    if (key === readingViewKey(chosen)) return;
    userMoved.current = true;
    flushReadingPosition();
    const desired = readViewPosition(key) || currentPlace.current || readPlace(READING_KEY);
    pendingFilter.current = { desired, date: issueDate, key };
    restoring.current = true;
    saveDisplayCategories(selection);
    // The collection preference record is never written by this display filter.
    setChosen(selection);
  };

  const rememberArticle = (_article: Article) => {
    flushReadingPosition();
  };

  const articleCopied = (articleId: string) => {
    setCopiedArticle(articleId);
    try { localStorage.setItem(COPIED_KEY, articleId); } catch {}
  };

  return <div className="app-shell vertical-reader" data-reader-ready={ready}>
    <header className="site-header vertical-reader-header" ref={headerRef}>
      <div className="masthead">
        <Link href="/" className="brand" aria-label="Nexora ana sayfa">NEXORA<span className="brand-dot">.</span></Link>
        <RefreshButton articles={articles} build={build}/>
        <a href="/settings" className="reader-settings" aria-label="Ayarlar" onClick={flushReadingPosition}><Settings size={19}/></a>
      </div>
      <div className="reader-date-wrap">
        <label className="reader-selected-date">
          <span>{dateOptions.includes(issueDate) ? prettyDate(issueDate) : prettyDate(defaultDate)}</span>
          <ChevronDown size={17} aria-hidden="true"/>
          <select aria-label="Yayın tarihi seç" value={dateOptions.includes(issueDate) ? issueDate : defaultDate}
            onChange={event => selectIssue(event.target.value)}>
            {dateOptions.map(date => <option key={date} value={date}>{prettyDate(date)}</option>)}
          </select>
        </label>
        <FeedCategoryFilter selected={chosen} collection={collection} onChange={selectCategories}/>
      </div>
    </header>

    <main className="main-content reader-main" id="haberler" ref={feedRef}>
      {editions.length ? editions.map(edition => <div key={edition.date || 'undated'} className="article-grid reader-edition"
        data-edition-date={edition.date} ref={element => { if (element) issueRefs.current.set(edition.date, element); else issueRefs.current.delete(edition.date); }}>
        {edition.articles.map((article, index) => {
          const paragraphs = cardParagraphsOf(article);
          const sourceDate = sourceDateOf(article);
          const extraSources = additionalSourcesOf(article);
          const sourceUrl = safeSource(article.sourceUrl);
          return <article key={article.id} className="news-card reader-card"
            data-article-id={article.id} data-issue-date={edition.date}
            ref={element => { if (element) articleRefs.current.set(article.id, element); else articleRefs.current.delete(article.id); }}>
            <div className="card-content">
              <div className="reader-card-heading">
                <span className="reader-card-date">{article.isDemo ? 'Örnek içerik' : edition.date ? prettyDate(edition.date) : 'Tarih belirtilmedi'}</span>
                <span>{index + 1} / {edition.articles.length}</span>
              </div>
              <div className="card-top">
                <div className="card-heading">
                  <span className={'card-art topic-' + article.category + ' tone-' + article.coverTone} aria-hidden="true">{CATEGORIES.find(c => c.id === article.category)?.icon}</span>
                  <span>{NEWS_CATEGORY_OPTIONS.find(topic => topic.id === article.category)?.name || CATEGORY_LABELS[article.category]} / {article.subcategory}</span>
                </div>
              </div>
              <Link className="card-title" href={'/story/' + article.slug} onClick={() => rememberArticle(article)}><h3>{article.title}</h3></Link>
              <div className="reader-card-text">{paragraphs.map((paragraph, pIndex) =>
                <p key={pIndex} className={paragraph.why ? 'reader-card-why' : 'reader-card-paragraph'}>
                  {paragraph.why && <strong>Neden önemli? </strong>}{paragraph.text}
                </p>)}</div>
              <div className="reader-card-footer">
                <div className="reader-source">
                  {sourceUrl ? <a href={sourceUrl} target="_blank" rel="noopener noreferrer" aria-label={'Kaynak: ' + (article.sourceName || 'Orijinal kaynak')}>
                    <span>{article.sourceName || 'Orijinal kaynak'}{sourceDate && ' · ' + sourceDate}</span><ExternalLink size={12} aria-hidden="true"/>
                  </a> : <span>{article.sourceName || 'Kaynak belirtilmedi'}{sourceDate && ' · ' + sourceDate}</span>}
                  {extraSources.map(extra => <a key={extra.url} className="reader-extra-source" href={extra.url} target="_blank" rel="noopener noreferrer" aria-label={'Ek kaynak: ' + extra.label}>
                    <span>Ek kaynak · {extra.label}</span><ExternalLink size={11} aria-hidden="true"/>
                  </a>)}
                </div>
                <ChatGPTAction article={article} placement="card" copyOnly copied={copiedArticle === article.id} onCopied={() => articleCopied(article.id)} onStart={() => rememberArticle(article)}/>
              </div>
            </div>
          </article>;
        })}
      </div>) : <div className="empty-state"><BookOpen size={30}/><h3>Gösterilecek haber yok</h3><p>Yukarıdaki bölüm filtresinden haber seçebilirsin.</p></div>}
    </main>
    <footer className="footer"><span>NEXORA<span className="brand-dot">.</span></span><small>Kaynağı kontrol et. Merakla oku. Birlikte düşün.</small><span>© Nexora Günlük</span></footer>
  </div>;
}
