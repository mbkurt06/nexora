import { getArticles } from '@/lib/articles';
import { getNewsPreferences } from '@/lib/news-preferences-server';
import { NewsHome } from '@/components/NewsHome';

export const dynamic = 'force-dynamic';

export default async function Home() {
  const [articles, preferences] = await Promise.all([getArticles(), getNewsPreferences()]);
  return <NewsHome articles={articles} preferences={preferences} build={process.env.VERCEL_GIT_COMMIT_SHA ?? 'development'} />;
}
