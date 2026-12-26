'use client';

import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, Check, LockKeyhole, Moon, Monitor, Sun } from 'lucide-react';
import { getThemePreference, saveThemePreference, type ThemePreference } from '@/lib/theme';
import { cacheLocalPreferences, DEFAULT_NEWS_CATEGORIES, NEWS_CATEGORY_OPTIONS, resolvePreferences, validateCategories, type NewsPreferences } from '@/lib/news-preferences';
import type { Category } from '@/lib/types';

const options: { value: ThemePreference; label: string; Icon: typeof Sun }[] = [
  { value: 'light', label: 'Açık', Icon: Sun },
  { value: 'dark', label: 'Gece', Icon: Moon },
  { value: 'system', label: 'Otomatik', Icon: Monitor },
];

export function SettingsView({ preferences }: { preferences: NewsPreferences }) {
  const [selected, setSelected] = useState<ThemePreference>('system');
  const [categories, setCategories] = useState(preferences.categories);
  const [syncStatus, setSyncStatus] = useState<'saved' | 'saving' | 'local'>(preferences.synced ? 'saved' : 'local');
  const [ready, setReady] = useState(false);
  const pending = useRef(Promise.resolve());
  const current = useRef(categories);
  const revisions = useRef(0);

  const saveCategories = (next: Category[]) => {
    current.current = next;
    setCategories(next);
    cacheLocalPreferences({ categories: next, synced: false });
    setSyncStatus('saving');
    const revision = ++revisions.current;
    // Serialize writes so fast checkbox changes cannot arrive out of order.
    pending.current = pending.current.catch(() => {}).then(async () => {
      if (revision !== revisions.current) return;
      try {
        const response = await fetch('/api/preferences', {
          method: 'POST', credentials: 'same-origin', keepalive: true,
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ categories: next })
        });
        if (!response.ok) throw new Error('sync');
        const result = await response.json() as NewsPreferences;
        const saved = validateCategories(result.categories);
        if (!result.synced || !saved) throw new Error('sync');
        if (revision !== revisions.current) return;
        cacheLocalPreferences({ categories: saved, synced: true });
        current.current = saved;
        setCategories(saved);
        setSyncStatus('saved');
      } catch {
        if (revision === revisions.current) setSyncStatus('local');
      }
    });
  };

  useEffect(() => {
    setSelected(getThemePreference());
    const resolved = resolvePreferences(preferences);
    current.current = resolved.categories;
    setCategories(resolved.categories);
    setSyncStatus(resolved.synced ? 'saved' : 'local');
    // Recover a user's earlier local selection if synchronization was interrupted.
    if (!resolved.synced && resolved.categories !== preferences.categories) saveCategories(resolved.categories);
    setReady(true);
  // Settings are loaded once for this route.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const toggleCategory = (category: Category) => {
    const next = new Set(current.current);
    if (next.has(category)) next.delete(category);
    else next.add(category);
    saveCategories(DEFAULT_NEWS_CATEGORIES.filter(item => next.has(item)));
  };

  const change = (value: ThemePreference) => {
    saveThemePreference(value);
    setSelected(value);
  };

  return <div className="app-shell compact-settings" data-settings-ready={ready}>
    <header className="article-header">
      <a className="back-link settings-home-link" href="/" aria-label="Gazeteye dön" title="Gazeteye dön"><ArrowLeft size={20}/></a>
      <a href="/" className="brand small-brand">NEXORA<span className="brand-dot">.</span></a>
      <span className="header-placeholder" aria-hidden="true"/>
    </header>
    <main className="settings-layout">
      <h1>Ayarlar</h1>
      <section className="settings-section" aria-labelledby="appearance-heading">
        <h2 id="appearance-heading"><Moon size={18} aria-hidden="true"/> Görünüm</h2>
        <div className="appearance-options" role="radiogroup" aria-label="Renk teması">
          {options.map(({ value, label, Icon }) => <button key={value} type="button" role="radio" aria-checked={selected === value}
            onClick={() => change(value)} className={'appearance-option ' + (selected === value ? 'selected' : '')} title={label}>
            <Icon size={20}/><span>{label}</span>{selected === value && <Check size={15} aria-hidden="true"/>}
          </button>)}
        </div>
      </section>
      <section className="settings-section" aria-labelledby="news-heading">
        <div className="compact-setting-heading"><h2 id="news-heading">Haber temaları</h2>
          <span className="settings-sync" role="status" aria-live="polite">
            {syncStatus === 'saving' ? 'Kaydediliyor…' : syncStatus === 'saved' ? <><Check size={13}/> Kaydedildi</> : <button type="button" onClick={() => saveCategories(current.current)} title="Sunucuya eşitle">Tekrar eşitle</button>}
          </span>
        </div>
        <div className="news-theme-grid">
          {NEWS_CATEGORY_OPTIONS.map(option => <label key={option.id} className={'news-theme-option' + (categories.includes(option.id) ? ' selected' : '')}>
            <input type="checkbox" checked={categories.includes(option.id)} onChange={() => toggleCategory(option.id)}/>
            <span className="news-theme-icon" aria-hidden="true">{option.icon}</span><span>{option.name}</span>
            <span className="news-theme-check" aria-hidden="true">{categories.includes(option.id) && <Check size={15}/>}</span>
          </label>)}
        </div>
        <div className="news-theme-actions">
          <button type="button" onClick={() => saveCategories(DEFAULT_NEWS_CATEGORIES)}>Tümünü seç</button>
          <button type="button" onClick={() => saveCategories([])}>Seçimi temizle</button>
        </div>
        {syncStatus === 'local' && <p className="settings-error" role="status">Bu cihazda kayıtlı; günlük görev için eşitlenmesi gerekiyor.</p>}
      </section>
      <div className="compact-private-note"><LockKeyhole size={15}/> Özel erişim</div>
    </main>
    <footer className="footer"><span>NEXORA<span className="brand-dot">.</span></span></footer>
  </div>;
}
