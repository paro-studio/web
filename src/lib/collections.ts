/**
 * Tag and tool pages: /tags/vintage, /tools/gemini. One page per thing people
 * search for, like "vintage AI image prompts" or "Gemini prompts", instead of
 * the feed's ?tag= filter, which search engines treat as the home page.
 *
 * Used by the app, middleware.ts and the sitemap, so no `@/` imports and no
 * import.meta.env here.
 */

import { SITE_URL, searchToolName } from "./pageMeta.js";

/** Fewer prompts than this and a page is too thin to be a search result. */
export const MIN_COLLECTION_PROMPTS = 5;

export const TOOL_COLLECTIONS = [
  { slug: "gemini", aiTool: "NANO BANANA (Gemini)" },
  { slug: "chatgpt", aiTool: "DALL-E 3 (ChatGPT)" },
  { slug: "meta-ai", aiTool: "Meta AI" },
  { slug: "midjourney", aiTool: "Midjourney" },
  { slug: "stable-diffusion", aiTool: "Stable Diffusion" },
  { slug: "leonardo-ai", aiTool: "Leonardo AI" },
  { slug: "firefly", aiTool: "Firefly" },
] as const;

export type ToolCollection = (typeof TOOL_COLLECTIONS)[number];

export type Collection =
  | { kind: "tag"; tag: string; slug: string }
  | { kind: "tool"; aiTool: string; slug: string };

export function toolBySlug(slug: string | undefined): ToolCollection | null {
  return TOOL_COLLECTIONS.find((tool) => tool.slug === slug) ?? null;
}

export function toolByName(aiTool: string): ToolCollection | null {
  return TOOL_COLLECTIONS.find((tool) => tool.aiTool === aiTool) ?? null;
}

// Letters and digits, with single spaces between words. Only these turn into
// an address and back without guessing: "movie poster" is movie-poster, and a
// tag that already had a hyphen would read back as a space.
const PAGE_TAG = /^[\p{Ll}\p{Lo}\p{M}\p{N}]+(?: [\p{Ll}\p{Lo}\p{M}\p{N}]+)*$/u;

/** Whether a tag can have its own page. Others stay a feed filter. */
export function hasTagPage(tag: string): boolean {
  return tag.length <= 40 && PAGE_TAG.test(tag);
}

export const tagSlug = (tag: string) => tag.replace(/ /g, "-");

/** The tag a /tags/ address is for, or null when no tag page could have it. */
export function tagFromSlug(slug: string | undefined): string | null {
  if (!slug) return null;
  let tag: string;
  try {
    tag = decodeURIComponent(slug).replace(/-/g, " ");
  } catch {
    return null;
  }
  return hasTagPage(tag) ? tag : null;
}

export const tagPath = (tag: string) => `/tags/${encodeURIComponent(tagSlug(tag))}`;
export const toolPath = (tool: ToolCollection) => `/tools/${tool.slug}`;

/** Where a tag chip should go: its page when it can have one, else the feed filter. */
export const tagHref = (tag: string) => (hasTagPage(tag) ? tagPath(tag) : `/?tag=${encodeURIComponent(tag)}`);

export function collectionFor(kind: "tag" | "tool", slug: string | undefined): Collection | null {
  if (kind === "tool") {
    const tool = toolBySlug(slug);
    return tool ? { kind, aiTool: tool.aiTool, slug: tool.slug } : null;
  }
  const tag = tagFromSlug(slug);
  return tag ? { kind, tag, slug: tagSlug(tag) } : null;
}

export function collectionUrl(collection: Collection): string {
  return collection.kind === "tag"
    ? `${SITE_URL}${tagPath(collection.tag)}`
    : `${SITE_URL}/tools/${collection.slug}`;
}

const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

export interface CollectionText {
  heading: string;
  intro: string;
  title: string;
  description: string;
}

/** Everything a tag or tool page says about itself, for people and search engines alike. */
export function collectionText(collection: Collection): CollectionText {
  if (collection.kind === "tag") {
    const tag = collection.tag;
    return {
      heading: `${capitalize(tag)} AI image prompts`,
      intro: `AI images in the ${tag} style, each with the exact prompt that made it and the tool it was written for. Copy a prompt and make your own.`,
      title: `${capitalize(tag)} AI image prompts for Gemini and ChatGPT | Paro`,
      description: `Browse ${tag} AI images and copy the exact prompts behind them, for Gemini Nano Banana, ChatGPT and more.`,
    };
  }

  const name = searchToolName(collection.aiTool);
  return {
    heading: `${name} image prompts`,
    intro: `AI images made with ${name}, each with the exact prompt behind it. Copy a prompt, paste it into ${name} and make your own.`,
    title: `${name} image prompts: copy the exact prompt | Paro`,
    description: `Browse AI images made with ${name} and copy the exact prompts behind them, shared by Paro creators.`,
  };
}
