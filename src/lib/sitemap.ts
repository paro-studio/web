/**
 * The sitemap at /sitemap.xml (api/sitemap.ts): every prompt and every creator
 * with a prompt, so search engines find pages without clicking through the
 * app. Runs outside the Vite build, so no `@/` imports here.
 */

import { escapeHtml, isUuid } from "./linkPreview.js";
import type { SupabaseEnv } from "./linkPreview.js";
import { SITE_URL, profileUrl, promptUrl } from "./pageMeta.js";
import { MIN_COLLECTION_PROMPTS, hasTagPage, tagPath, toolByName, toolPath } from "./collections.js";

export interface SitemapPrompt {
  id: string;
  user_id: string;
  created_at: string;
  tags?: string[] | null;
  ai_tool?: string | null;
}

export interface SitemapEntry {
  loc: string;
  lastmod?: string;
}

// Public pages worth a search result. Sign in only and coming soon pages are left out.
const STATIC_PATHS = ["/", "/top-creators"];

// Supabase returns at most 1000 rows a request.
const PAGE_SIZE = 1000;
// Far more than Paro has. A sitemap file may list 50,000 addresses.
const MAX_PROMPTS = 45000;

const day = (timestamp: string) => timestamp.slice(0, 10);

/** Newest first in, newest first out. */
export function sitemapEntries(prompts: SitemapPrompt[]): SitemapEntry[] {
  const valid = prompts.filter((p) => isUuid(p.id) && isUuid(p.user_id));
  const newest = valid[0] ? day(valid[0].created_at) : undefined;

  const creators = new Map<string, string>();
  // Tag and tool pages, with how many prompts each has and its newest one.
  const collections = new Map<string, { count: number; lastmod: string }>();
  const addTo = (path: string, createdAt: string) => {
    const seen = collections.get(path);
    if (seen) seen.count += 1;
    else collections.set(path, { count: 1, lastmod: day(createdAt) });
  };

  for (const p of valid) {
    if (!creators.has(p.user_id)) creators.set(p.user_id, day(p.created_at));
    const tool = p.ai_tool ? toolByName(p.ai_tool) : null;
    if (tool) addTo(toolPath(tool), p.created_at);
    for (const tag of new Set(p.tags ?? [])) {
      if (hasTagPage(tag)) addTo(tagPath(tag), p.created_at);
    }
  }

  // Thin pages are noindex, so listing them would only waste the crawl.
  const collectionEntries = [...collections]
    .filter(([, { count }]) => count >= MIN_COLLECTION_PROMPTS)
    .sort(([a, x], [b, y]) => y.count - x.count || a.localeCompare(b))
    .map(([path, { lastmod }]) => ({ loc: `${SITE_URL}${path}`, lastmod }));

  return [
    ...STATIC_PATHS.map((path) => ({ loc: `${SITE_URL}${path}`, lastmod: path === "/" ? newest : undefined })),
    ...collectionEntries,
    ...[...creators].map(([id, lastmod]) => ({ loc: profileUrl(id), lastmod })),
    ...valid.map((p) => ({ loc: promptUrl(p.id), lastmod: day(p.created_at) })),
  ];
}

export function sitemapXml(entries: SitemapEntry[]): string {
  const urls = entries
    .map((entry) => {
      const lastmod = entry.lastmod ? `<lastmod>${escapeHtml(entry.lastmod)}</lastmod>` : "";
      return `<url><loc>${escapeHtml(entry.loc)}</loc>${lastmod}</url>`;
    })
    .join("\n");

  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls}
</urlset>
`;
}

/** Throws if any page fails, so a half list is never served as the whole. */
export async function fetchSitemapPrompts(env: SupabaseEnv, signal?: AbortSignal): Promise<SitemapPrompt[]> {
  const all: SitemapPrompt[] = [];

  for (let offset = 0; offset < MAX_PROMPTS; offset += PAGE_SIZE) {
    const response = await fetch(
      `${env.url}/rest/v1/prompts?select=id,user_id,created_at,tags,ai_tool&order=created_at.desc,id.asc&limit=${PAGE_SIZE}&offset=${offset}`,
      { headers: { apikey: env.anonKey, Authorization: `Bearer ${env.anonKey}` }, signal }
    );
    if (!response.ok) throw new Error(`Sitemap lookup failed with ${response.status}`);

    const rows = (await response.json()) as SitemapPrompt[];
    all.push(...rows);
    if (rows.length < PAGE_SIZE) break;
  }

  return all;
}
