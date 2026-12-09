/**
 * images.parostudios.in: prompt images, served from Cloudflare's cache.
 *
 * Supabase counts every image it serves against the plan's egress, cached by
 * its own CDN or not, and full-size feed images took the free plan past 5GB a
 * month. Here Cloudflare keeps each image and serves it again without asking
 * Supabase, so Supabase sees one download per image per week instead of one
 * per view.
 *
 * Only the prompt-images bucket, and only names the app makes:
 * <user id>/<uuid>.<jpg|png|webp> and their small copies <uuid>.thumb.jpg. A
 * query string is dropped, so nobody can skip the cache by adding one.
 *
 * Deploy with `npx wrangler deploy` from this folder (see wrangler.toml).
 * Export nothing but the handler: the Workers runtime refuses to start a
 * script with any other export.
 */

const ORIGIN = "https://ctcqtgepqokecmnwijiq.supabase.co/storage/v1/object/public/prompt-images/";

const PATH = /^\/([0-9a-f-]{36}\/[0-9a-f-]{36}(?:\.thumb\.jpg|\.(?:jpg|png|webp)))$/;

// How long Cloudflare keeps an image before checking Supabase again. Names are
// never reused, so a kept image is never out of date. It is a week rather than
// a year so an image moderation removed stops being served within a week, even
// to someone who saved its address.
const EDGE_SECONDS = 7 * 24 * 60 * 60;

// Browsers keep it for a year: a changed picture always gets a new name.
const BROWSER_CACHE = "public, max-age=31536000, immutable";

const KEPT_HEADERS = ["content-type", "content-length", "etag", "last-modified"];

export default {
  async fetch(request: Request): Promise<Response> {
    if (request.method !== "GET" && request.method !== "HEAD") {
      return new Response("Method not allowed", { status: 405, headers: { Allow: "GET, HEAD" } });
    }

    const match = new URL(request.url).pathname.match(PATH);
    if (!match) return new Response("Not found", { status: 404 });

    const upstream = await fetch(`${ORIGIN}${match[1]}`, {
      // A missing small copy is cached briefly, in case it is being uploaded.
      // Errors aren't cached at all.
      cf: { cacheEverything: true, cacheTtlByStatus: { "200-299": EDGE_SECONDS, "404": 60, "500-599": 0 } },
    } as RequestInit);

    const headers = new Headers();
    for (const name of KEPT_HEADERS) {
      const value = upstream.headers.get(name);
      if (value) headers.set(name, value);
    }
    headers.set("Cache-Control", upstream.ok ? BROWSER_CACHE : "no-store");
    headers.set("Access-Control-Allow-Origin", "*");
    headers.set("X-Content-Type-Options", "nosniff");

    return new Response(request.method === "HEAD" ? null : upstream.body, { status: upstream.status, headers });
  },
};
