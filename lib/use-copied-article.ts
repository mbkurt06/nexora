'use client';

import { useSyncExternalStore } from 'react';

const COPIED_KEY = 'nexora:last-copied-article:v1';
const CHANGE = 'nexora:copied-change';
let inMemory: string | null = null;
function readCopiedArticle() {
  try { return localStorage.getItem(COPIED_KEY); } catch { return inMemory; }
}
function subscribe(callback: () => void) {
  window.addEventListener(CHANGE, callback);
  window.addEventListener('storage', callback);
  window.addEventListener('pageshow', callback);
  document.addEventListener('visibilitychange', callback);
  return () => {
    window.removeEventListener(CHANGE, callback);
    window.removeEventListener('storage', callback);
    window.removeEventListener('pageshow', callback);
    document.removeEventListener('visibilitychange', callback);
  };
}
function markCopied(articleId: string) {
  inMemory = articleId;
  try { localStorage.setItem(COPIED_KEY, articleId); } catch {}
  window.dispatchEvent(new Event(CHANGE));
}
export function useCopiedArticle() {
  return [useSyncExternalStore(subscribe, readCopiedArticle, () => null), markCopied] as const;
}
