import type { Metadata } from 'next';
import { SettingsView } from '@/components/SettingsView';
import { getNewsPreferences } from '@/lib/news-preferences-server';

export const metadata: Metadata = {
  title: 'Ayarlar',
  description: 'Nexora haber ve görünüm ayarları',
};
export const dynamic = 'force-dynamic';

export default async function SettingsPage() {
  return <SettingsView preferences={await getNewsPreferences()} />;
}
