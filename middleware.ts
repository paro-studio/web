import { next } from "@vercel/functions";
import {
  fetchProfilePreview,
  fetchProfilePrompts,
  fetchPromptPreview,
  isCrawler,
  isUuid,
  previewHtml,
  profileBody,
  profileTags,
  promptBody,
  promptTags,
  supabaseEnv,
} from "./src/lib/linkPreview.js";

export const config = { matcher: ["/prompt/:id", "/profile/:id"] };

// A page that arrives late is useless, and the app's generic tags are fine.
const LOOKUP_TIMEOUT_MS = 1500;

/**
 * Gives link preview bots and search engines a page with the right title,
 * image and text. Everyone else, and every failure, carries on to the normal
 * app untouched.
 */
export default async function middleware(request: Request): Promise<Response> {
  if (!isCrawler(request.headers.get("user-agent"))) return next();

  const [, section, id] = new URL(request.url).pathname.split("/");
  const env = supabaseEnv(process.env);
  if (!env || !isUuid(id)) return next();

  try {
    const signal = AbortSignal.timeout(LOOKUP_TIMEOUT_MS);
    let html: string | null = null;
    if (section === "prompt") {
      const prompt = await fetchPromptPreview(env, id, signal);
      if (prompt) html = previewHtml(promptTags(prompt), promptBody(prompt));
    } else {
      const [profile, prompts] = await Promise.all([
        fetchProfilePreview(env, id, signal),
        fetchProfilePrompts(env, id, signal),
      ]);
      if (profile) html = previewHtml(profileTags(profile), profileBody(profile, prompts));
    }
    if (!html) return next();

    return new Response(html, {
      headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "public, max-age=0, must-revalidate" },
    });
  } catch {
    return next();
  }
}
