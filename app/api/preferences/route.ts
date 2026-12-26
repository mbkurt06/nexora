import { NextResponse } from 'next/server';
import { saveNewsPreferences } from '@/lib/news-preferences-server';
import { validateCategories } from '@/lib/news-preferences';

export const dynamic = 'force-dynamic';
const headers = { 'Cache-Control': 'private, no-store, max-age=0' };

// Production Vercel Deployment Protection guards this entire app, including
// this endpoint. Additionally require same-origin JSON to prevent CSRF.
export async function POST(request: Request) {
  const origin = request.headers.get('origin');
  const actual = new URL(request.url);
  const host = request.headers.get('host') || actual.host;
  const protocol = process.env.VERCEL_ENV === 'production' ? 'https:' : actual.protocol;
  const expectedOrigin = protocol + '//' + host;
  if (!origin || origin !== expectedOrigin) {
    return NextResponse.json({ error: 'İstek reddedildi' }, { status: 403, headers });
  }
  if (!request.headers.get('content-type')?.toLowerCase().startsWith('application/json')) {
    return NextResponse.json({ error: 'Geçersiz veri' }, { status: 415, headers });
  }
  let categories;
  try {
    const body = await request.text();
    if (body.length > 4096) return NextResponse.json({ error: 'Geçersiz veri' }, { status: 400, headers });
    categories = validateCategories(JSON.parse(body)?.categories);
  } catch { categories = null; }
  if (!categories) return NextResponse.json({ error: 'Geçersiz kategori' }, { status: 400, headers });
  const result = await saveNewsPreferences(categories);
  if (!result) return NextResponse.json({ error: 'Tercihler eşitlenemedi' }, { status: 503, headers });
  return NextResponse.json(result, { headers });
}
