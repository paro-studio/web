import { next } from "@vercel/functions";
import { collectionFor } from "./src/lib/collections.js";
import {
  collectionBody,
  collectionTags,
  fetchCollectionPrompts,
  fetchProfilePreview,
  fetchProfilePrompts,
  fetchPromptPreview,
  fetchRelatedPrompts,
  isCrawler,
  isUuid,
  notFoundHtml,
  previewHtml,
  profileBody,
  profileTags,
  promptBody,
  promptTags,
  supabaseEnv,
} from "./src/lib/linkPreview.js";

export const config = { matcher: ["/prompt/:id", "/profile/:id", "/tags/:slug", "/tools/:slug"] };

// A page that arrives late is useless, and the app's generic tags are fine.
const LOOKUP_TIMEOUT_MS = 1500;

// Bots get different HTML from people at the same address.
const headers = { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "public, max-age=0, must-revalidate", Vary: "User-Agent" };

// A 404 tells search engines to drop the address. Without it a deleted prompt
// stayed a "page found" that showed the app's generic home page.
const notFound = () => new Response(notFoundHtml(), { status: 404, headers });

/**
 * Gives link preview bots and search engines a page with the right title,
 * image and text. Everyone else, and every failure, carries on to the normal
 * app untouched.
 */
export default async function middleware(request: Request): Promise<Response> {
  if (!isCrawler(request.headers.get("user-agent"))) return next();

  const [, section, id] = new URL(request.url).pathname.split("/");
  const env = supabaseEnv(process.env);
  if (!env) return next();

  if (section === "tags" || section === "tools") {
    const collection = collectionFor(section === "tags" ? "tag" : "tool", id);
    if (!collection) return notFound();
    try {
      const prompts = await fetchCollectionPrompts(env, collection, AbortSignal.timeout(LOOKUP_TIMEOUT_MS));
      if (prompts.length === 0) return notFound();
      return new Response(previewHtml(collectionTags(collection, prompts.length), collectionBody(collection, prompts)), {
        headers,
      });
    } catch {
      return next();
    }
  }

  if (!isUuid(id)) return notFound();

  try {
    const signal = AbortSignal.timeout(LOOKUP_TIMEOUT_MS);
    let html: string;
    if (section === "prompt") {
      const prompt = await fetchPromptPreview(env, id, signal);
      if (!prompt) return notFound();
      const related = await fetchRelatedPrompts(env, prompt, signal);
      html = previewHtml(promptTags(prompt), promptBody(prompt, related));
    } else {
      const [profile, prompts] = await Promise.all([
        fetchProfilePreview(env, id, signal),
        fetchProfilePrompts(env, id, signal),
      ]);
      if (!profile) return notFound();
      html = previewHtml(profileTags(profile), profileBody(profile, prompts));
    }

    return new Response(html, { headers });
  } catch {
    // The lookup failed, so whether the page exists is unknown. Never a 404 here.
    return next();
  }
}
