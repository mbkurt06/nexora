import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';

export const dynamic = 'force-dynamic';

export async function GET() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (!url || !key) {
    return NextResponse.json({ error: 'Haber veritabanı kullanılamıyor' }, { status: 503 });
  }

  const supabase = createClient(url, key, { auth: { persistSession: false } });
  const today = new Intl.DateTimeFormat('sv-SE', { timeZone:'Europe/Berlin', year:'numeric', month:'2-digit', day:'2-digit' }).format(new Date());
  const rows: {id: string; updated_at: string | null}[] = [];
  const pageSize = 500;
  for (let from = 0; ; from += pageSize) {
    const { data, error } = await supabase.from('articles')
      .select('id,updated_at')
      .eq('status', 'published')
      .lte('issue_date', today)
      .order('issue_date', { ascending: false })
      .order('id', { ascending: true })
      .range(from, from + pageSize - 1);
    if (error) return NextResponse.json({ error: 'Güncelleme kontrolü yapılamadı' }, { status: 503 });
    const page = data || [];
    rows.push(...page);
    if (page.length < pageSize) break;
  }

  const revision = rows
    .map(item => item.id + ':' + (item.updated_at ?? ''))
    .sort()
    .join('|');

  return NextResponse.json(
    { build: process.env.VERCEL_GIT_COMMIT_SHA ?? 'development', revision },
    { headers: { 'Cache-Control': 'private, no-store, max-age=0' } },
  );
}
