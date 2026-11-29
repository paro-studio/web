import { supabaseEnv } from "../src/lib/linkPreview.js";
import { fetchSitemapPrompts, sitemapEntries, sitemapXml } from "../src/lib/sitemap.js";

// Served from the CDN for an hour, so a new prompt is listed within about that.
const CACHE = "public, max-age=0, s-maxage=3600, stale-while-revalidate=86400";

export async function GET(): Promise<Response> {
  const env = supabaseEnv(process.env);
  // Search engines retry a 503 later, and keep the sitemap they last read.
  const unavailable = () => new Response("Sitemap unavailable", { status: 503, headers: { "Retry-After": "3600" } });
  if (!env) return unavailable();

  try {
    const prompts = await fetchSitemapPrompts(env, AbortSignal.timeout(8000));
    return new Response(sitemapXml(sitemapEntries(prompts)), {
      headers: { "Content-Type": "application/xml; charset=utf-8", "Cache-Control": CACHE },
    });
  } catch (error) {
    console.error("Could not build the sitemap:", error);
    return unavailable();
  }
}
