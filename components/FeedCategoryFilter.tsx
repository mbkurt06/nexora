'use client';

import { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown } from 'lucide-react';
import type { Category } from '@/lib/types';
import { DEFAULT_NEWS_CATEGORIES, NEWS_CATEGORY_OPTIONS, displayCategoryLabel } from '@/lib/news-preferences';

export function FeedCategoryFilter({ selected, collection, onChange }: {
  selected: Category[];
  collection: Category[];
  onChange: (selection: Category[]) => void;
}) {
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const checkbox = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    // Leave focus on the trigger, so Tab enters the controls in DOM order.
    const outside = (event: PointerEvent) => {
      if (event.target instanceof Node && !wrap.current?.contains(event.target)) setOpen(false);
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setOpen(false);
        trigger.current?.focus();
      }
    };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', closeOnEscape);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('keydown', closeOnEscape);
    };
  }, [open]);

  const toggle = (id: Category) => {
    const next = new Set(selected);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    onChange(DEFAULT_NEWS_CATEGORIES.filter(category => next.has(category)));
  };

  return <div className="reader-filter" ref={wrap}>
    <button className="reader-filter-trigger" type="button" ref={trigger}
      aria-label={'Bölüm filtresi: ' + displayCategoryLabel(selected)} aria-expanded={open} aria-controls="reader-topic-filter"
      onClick={() => setOpen(value => !value)}
      onKeyDown={event => {
        if (event.key === 'ArrowDown') {
          event.preventDefault();
          setOpen(true);
          requestAnimationFrame(() => checkbox.current?.focus());
        }
      }}>
      <span>{displayCategoryLabel(selected)}</span><ChevronDown size={16} aria-hidden="true"/>
    </button>
    {open && <div id="reader-topic-filter" className="reader-filter-popover" role="group" aria-label="Gösterilecek bölümler">
      <div className="reader-filter-label">Gösterilecek bölümler</div>
      <div className="reader-filter-actions">
        <button type="button" onClick={() => onChange(DEFAULT_NEWS_CATEGORIES)}>Tümünü seç</button>
        <button type="button" onClick={() => onChange([])}>Tüm seçimi kaldır</button>
      </div>
      <div className="reader-filter-options">
        {NEWS_CATEGORY_OPTIONS.map((topic, index) => <label key={topic.id} className={'reader-filter-option' + (selected.includes(topic.id) ? ' selected' : '')}>
          <input ref={index === 0 ? checkbox : undefined} type="checkbox" checked={selected.includes(topic.id)}
            onChange={() => toggle(topic.id)}/>
          <span className="reader-filter-icon" aria-hidden="true">{topic.icon}</span>
          <span className="reader-filter-option-text">{topic.name}{!collection.includes(topic.id) && <small>Arşiv</small>}</span>
          <span className="reader-filter-check" aria-hidden="true">{selected.includes(topic.id) && <Check size={15}/>}</span>
        </label>)}
      </div>
    </div>}
  </div>;
}
