/**
 * What WhatsApp, X, Discord and the like see when a Paro link is shared, and
 * what search engines read on a prompt or profile page.
 *
 * Preview bots read the first HTML from the server and never run our
 * JavaScript, so the tags in index.html are all they would ever get. Search
 * engines may run it, but slowly and not always. middleware.ts answers both
 * with these pages instead. Runs outside the Vite build, so no `@/` imports and
 * no import.meta.env here.
 */

import {
  NOT_FOUND_META,
  SITE_URL,
  profilePageDescription,
  profilePageTitle,
  profileUrl,
  promptPageDescription,
  promptPageTitle,
  promptUrl,
  searchToolName,
} from "./pageMeta.js";
import {
  MIN_COLLECTION_PROMPTS,
  collectionText,
  collectionUrl,
  hasTagPage,
  tagPath,
  toolByName,
  toolPath,
} from "./collections.js";
import type { Collection } from "./collections.js";
import { rankRelatedPrompts } from "./relatedPrompts.js";

export { SITE_URL };
export const GENERIC_IMAGE = `${SITE_URL}/og-image.png`;

const PREVIEW_BOTS =
  /whatsapp|facebookexternalhit|facebot|twitterbot|linkedinbot|slackbot|telegrambot|discordbot|pinterest|redditbot|applebot/i;

// Google-InspectionTool is Search Console's live test, so it sees what Google does.
const SEARCH_BOTS = /googlebot|google-inspectiontool|bingbot|duckduckbot|yandexbot|baiduspider/i;

/** Bots that get a page from the server instead of the app. */
export function isCrawler(userAgent: string | null | undefined): boolean {
  const agent = userAgent ?? "";
  return PREVIEW_BOTS.test(agent) || SEARCH_BOTS.test(agent);
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(value: string | undefined): value is string {
  return UUID.test(value ?? "");
}

export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

// Same short names the cards use. Anything else is a custom tool, shown as typed.
const TOOL_LABELS: Record<string, string> = {
  "NANO BANANA (Gemini)": "Nano Banana",
  "DALL-E 3 (ChatGPT)": "ChatGPT",
};

export function toolLabel(tool: string): string {
  return TOOL_LABELS[tool] ?? tool;
}

export interface PromptPreview {
  id: string;
  title: string;
  imageUrl: string;
  /** The short name the cards show. */
  tool: string;
  /** As stored, for the search title. */
  aiTool: string;
  tags: string[];
  creatorId: string | null;
  creatorName: string;
  verified: boolean;
}

export interface ProfilePreview {
  id: string;
  name: string;
  username: string | null;
  bio: string | null;
}

export interface SupabaseEnv {
  url: string;
  anonKey: string;
}

export function supabaseEnv(env: Record<string, string | undefined>): SupabaseEnv | null {
  const url = env.VITE_SUPABASE_URL;
  const anonKey = env.VITE_SUPABASE_ANON_KEY;
  return url && anonKey ? { url, anonKey } : null;
}

/**
 * The first row, or null when there is none. Throws when the lookup fails, so
 * callers can tell a page that doesn't exist from one that couldn't be checked.
 */
async function firstRow<T>(env: SupabaseEnv, query: string, signal?: AbortSignal): Promise<T | null> {
  const response = await fetch(`${env.url}/rest/v1/${query}`, {
    headers: { apikey: env.anonKey, Authorization: `Bearer ${env.anonKey}` },
    signal,
  });
  if (!response.ok) throw new Error(`Lookup failed with ${response.status}`);
  const rows = (await response.json()) as T[];
  return rows[0] ?? null;
}

interface PromptRow {
  id: string;
  user_id: string | null;
  title: string;
  image_url: string;
  ai_tool: string;
  tags: string[] | null;
  creator: { username: string | null; full_name: string | null; verified: boolean | null } | null;
}

/**
 * Named columns only. Signed out, a select that includes `prompt` fails, and
 * the prompt text must never reach a preview anyway.
 */
export async function fetchPromptPreview(
  env: SupabaseEnv,
  id: string,
  signal?: AbortSignal
): Promise<PromptPreview | null> {
  const select = "id,user_id,title,image_url,ai_tool,tags,creator:profiles!prompts_user_id_fkey(username,full_name,verified)";
  const row = await firstRow<PromptRow>(env, `prompts?id=eq.${id}&select=${select}&limit=1`, signal);
  if (!row) return null;

  return {
    id: row.id,
    title: row.title,
    imageUrl: row.image_url,
    tool: toolLabel(row.ai_tool),
    aiTool: row.ai_tool,
    tags: row.tags ?? [],
    creatorId: row.user_id,
    creatorName: row.creator?.full_name || row.creator?.username || "a Paro creator",
    verified: row.creator?.verified ?? false,
  };
}

interface ProfileRow {
  id: string;
  username: string | null;
  full_name: string | null;
  bio: string | null;
}

export async function fetchProfilePreview(
  env: SupabaseEnv,
  id: string,
  signal?: AbortSignal
): Promise<ProfilePreview | null> {
  const row = await firstRow<ProfileRow>(env, `profiles?id=eq.${id}&select=id,username,full_name,bio&limit=1`, signal);
  if (!row) return null;

  return { id: row.id, name: row.full_name || row.username || "A Paro creator", username: row.username, bio: row.bio };
}

export interface ProfilePromptLink {
  id: string;
  title: string;
}

const PROFILE_PROMPT_LIMIT = 100;

/** A creator's newest prompts, linked from their page. Best effort: [] on any failure. */
export async function fetchProfilePrompts(
  env: SupabaseEnv,
  userId: string,
  signal?: AbortSignal
): Promise<ProfilePromptLink[]> {
  try {
    const response = await fetch(
      `${env.url}/rest/v1/prompts?user_id=eq.${userId}&select=id,title&order=created_at.desc&limit=${PROFILE_PROMPT_LIMIT}`,
      { headers: { apikey: env.anonKey, Authorization: `Bearer ${env.anonKey}` }, signal }
    );
    if (!response.ok) return [];
    const rows: unknown = await response.json();
    if (!Array.isArray(rows)) return [];
    return rows.filter(
      (row): row is ProfilePromptLink => isUuid(row?.id) && typeof row?.title === "string"
    );
  } catch {
    return [];
  }
}

const RELATED_LIMIT = 6;
// The same pool the prompt page ranks from (PromptDetail.tsx).
const RELATED_POOL = 200;

/**
 * The prompts closest to this one, for "More like this". Best effort: [] on
 * any failure, since the page is fine without them.
 */
export async function fetchRelatedPrompts(
  env: SupabaseEnv,
  prompt: { id: string; tags: string[] },
  signal?: AbortSignal
): Promise<ProfilePromptLink[]> {
  try {
    const response = await fetch(
      `${env.url}/rest/v1/prompts?select=id,title,tags,created_at&order=created_at.desc&limit=${RELATED_POOL}`,
      { headers: { apikey: env.anonKey, Authorization: `Bearer ${env.anonKey}` }, signal }
    );
    if (!response.ok) return [];
    const rows: unknown = await response.json();
    if (!Array.isArray(rows)) return [];
    const candidates = rows
      .filter((row) => isUuid(row?.id) && typeof row?.title === "string")
      .map((row) => ({
        id: row.id as string,
        title: row.title as string,
        tags: Array.isArray(row.tags) ? (row.tags as string[]) : [],
        createdAt: typeof row.created_at === "string" ? row.created_at : undefined,
      }));
    return rankRelatedPrompts(prompt, candidates, RELATED_LIMIT).map(({ id, title }) => ({ id, title }));
  } catch {
    return [];
  }
}

export interface CollectionPrompt {
  id: string;
  title: string;
  imageUrl: string;
}

// Enough to list a whole tag at Paro's size, and a fair sample past it.
const COLLECTION_LIMIT = 100;

/** The newest prompts with this tag or tool. Throws when the lookup fails. */
export async function fetchCollectionPrompts(
  env: SupabaseEnv,
  collection: Collection,
  signal?: AbortSignal
): Promise<CollectionPrompt[]> {
  // Page tags are letters, digits and spaces only (hasTagPage), so quoting
  // them is all the array syntax needs.
  const filter =
    collection.kind === "tag"
      ? `tags=cs.${encodeURIComponent(`{"${collection.tag}"}`)}`
      : `ai_tool=eq.${encodeURIComponent(collection.aiTool)}`;
  const response = await fetch(
    `${env.url}/rest/v1/prompts?select=id,title,image_url&${filter}&order=created_at.desc&limit=${COLLECTION_LIMIT}`,
    { headers: { apikey: env.anonKey, Authorization: `Bearer ${env.anonKey}` }, signal }
  );
  if (!response.ok) throw new Error(`Lookup failed with ${response.status}`);
  const rows: unknown = await response.json();
  if (!Array.isArray(rows)) throw new Error("Unexpected response");
  return rows
    .filter((row) => isUuid(row?.id) && typeof row?.title === "string" && typeof row?.image_url === "string")
    .map((row) => ({ id: row.id, title: row.title, imageUrl: row.image_url }));
}

export function collectionTags(collection: Collection, promptCount: number): PreviewTags {
  const text = collectionText(collection);
  return {
    title: text.heading,
    description: text.description,
    pageTitle: text.title,
    url: collectionUrl(collection),
    image: GENERIC_IMAGE,
    imageAlt: "Paro Studio — create and share AI prompts",
    imageWidth: 1200,
    imageHeight: 630,
    noindex: promptCount < MIN_COLLECTION_PROMPTS,
  };
}

/** A tag or tool page: what it is, then every prompt in it, linked. */
export function collectionBody(collection: Collection, prompts: CollectionPrompt[]): string {
  const text = collectionText(collection);
  const items = prompts
    .map(
      (p) =>
        `<li><a href="${e(promptUrl(p.id))}"><img src="${e(p.imageUrl)}" alt="${e(p.title)}" loading="lazy" />${e(p.title)}</a></li>`
    )
    .join("\n");

  return `${siteHeader}
<main>
<h1>${e(text.heading)}</h1>
<p>${e(text.intro)}</p>
<ul>
${items}
</ul>
</main>`;
}

/** Older rows can point at images elsewhere. Only ours get fetched. */
export function isOwnImage(env: SupabaseEnv, imageUrl: string): boolean {
  return imageUrl.startsWith(`${env.url}/storage/v1/object/public/prompt-images/`);
}

export interface PreviewTags {
  /** For link cards. */
  title: string;
  description: string;
  /** For search results, when they differ from the card's. */
  pageTitle?: string;
  pageDescription?: string;
  url: string;
  image: string;
  imageAlt: string;
  imageWidth?: number;
  imageHeight?: number;
  /** Keeps a page that exists, but is too thin, out of search results. */
  noindex?: boolean;
}

export function promptTags(prompt: PromptPreview): PreviewTags {
  const title = `${prompt.title} by ${prompt.creatorName}`;
  const details = [`${prompt.tool} prompt`, prompt.tags.slice(0, 3).join(", "), "on Paro"].filter(Boolean);

  return {
    title,
    description: details.join(" · "),
    pageTitle: promptPageTitle(prompt.title, prompt.aiTool),
    pageDescription: promptPageDescription(prompt),
    url: promptUrl(prompt.id),
    image: `${SITE_URL}/api/og/prompt/${prompt.id}`,
    imageAlt: title,
    imageWidth: 1200,
    imageHeight: 630,
  };
}

export function profileTags(profile: ProfilePreview): PreviewTags {
  const title = profile.username ? `${profile.name} (@${profile.username}) on Paro` : `${profile.name} on Paro`;
  const bio = profile.bio?.trim();

  return {
    title,
    description: bio ? bio.slice(0, 200) : `See the AI prompts ${profile.name} shares on Paro.`,
    pageTitle: profilePageTitle(profile.name, profile.username),
    pageDescription: profilePageDescription(profile.name, profile.bio),
    url: profileUrl(profile.id),
    image: GENERIC_IMAGE,
    imageAlt: "Paro Studio — create and share AI prompts",
    imageWidth: 1200,
    imageHeight: 630,
  };
}

const e = escapeHtml;

const siteHeader = `<header><a href="${SITE_URL}/">Paro Studio</a></header>`;

/**
 * What a prompt's page shows: the image, title, tool, creator and tags. Never
 * the prompt text, which is not on the page for visitors either.
 */
export function promptBody(prompt: PromptPreview, related: ProfilePromptLink[] = []): string {
  const tool = searchToolName(prompt.aiTool);
  const toolPage = toolByName(prompt.aiTool);
  const toolLink = toolPage ? `<a href="${e(SITE_URL + toolPath(toolPage))}">${e(tool)}</a>` : e(tool);
  const creator = prompt.creatorId
    ? `<a href="${e(profileUrl(prompt.creatorId))}">${e(prompt.creatorName)}</a>`
    : e(prompt.creatorName);
  const tagLinks = prompt.tags.map((tag) =>
    hasTagPage(tag) ? `<a href="${e(SITE_URL + tagPath(tag))}">${e(tag)}</a>` : e(tag)
  );
  const tags = tagLinks.length ? `<p>Tags: ${tagLinks.join(", ")}</p>` : "";
  const more = related.length
    ? `<h2>More like this</h2>
<ul>
${related.map((p) => `<li><a href="${e(promptUrl(p.id))}">${e(p.title)}</a></li>`).join("\n")}
</ul>`
    : "";

  return `${siteHeader}
<main>
<h1>${e(prompt.title)}</h1>
<img src="${e(prompt.imageUrl)}" alt="${e(`${prompt.title}, an AI image made with ${tool}`)}" />
<p>${e(promptPageDescription(prompt))}</p>
<p>AI tool: ${toolLink}</p>
<p>Shared by ${creator}</p>
${tags}
<p><a href="${e(promptUrl(prompt.id))}">Copy this prompt on Paro</a></p>
${more}
</main>`;
}

/** A creator's page: who they are and links to their prompts. */
export function profileBody(profile: ProfilePreview, prompts: ProfilePromptLink[]): string {
  const handle = profile.username ? `<p>@${e(profile.username)}</p>` : "";
  const bio = profile.bio?.trim() ? `<p>${e(profile.bio.trim())}</p>` : "";
  const list = prompts.length
    ? `<h2>Prompts by ${e(profile.name)}</h2>
<ul>
${prompts.map((p) => `<li><a href="${e(promptUrl(p.id))}">${e(p.title)}</a></li>`).join("\n")}
</ul>`
    : "";

  return `${siteHeader}
<main>
<h1>${e(profile.name)}</h1>
${handle}
${bio}
${list}
</main>`;
}

/**
 * The whole page a crawler gets. Everything user written is escaped here or in
 * the body builders above.
 */
export function previewHtml(tags: PreviewTags, body?: string): string {
  const size =
    tags.imageWidth && tags.imageHeight
      ? `<meta property="og:image:width" content="${tags.imageWidth}" /><meta property="og:image:height" content="${tags.imageHeight}" />`
      : "";

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
${tags.noindex ? '<meta name="robots" content="noindex" />\n' : ""}<title>${e(tags.pageTitle ?? tags.title)}</title>
<meta name="description" content="${e(tags.pageDescription ?? tags.description)}" />
<link rel="canonical" href="${e(tags.url)}" />
<meta property="og:type" content="website" />
<meta property="og:site_name" content="Paro Studio" />
<meta property="og:title" content="${e(tags.title)}" />
<meta property="og:description" content="${e(tags.description)}" />
<meta property="og:url" content="${e(tags.url)}" />
<meta property="og:image" content="${e(tags.image)}" />
<meta property="og:image:alt" content="${e(tags.imageAlt)}" />
${size}
<meta name="twitter:card" content="summary_large_image" />
<meta name="twitter:title" content="${e(tags.title)}" />
<meta name="twitter:description" content="${e(tags.description)}" />
<meta name="twitter:image" content="${e(tags.image)}" />
<meta name="twitter:image:alt" content="${e(tags.imageAlt)}" />
</head>
<body>
${body ?? `<h1>${e(tags.title)}</h1><p>${e(tags.description)}</p><a href="${e(tags.url)}">Open on Paro</a>`}
</body>
</html>`;
}

/** For a prompt or profile that doesn't exist, sent with a 404. */
export function notFoundHtml(): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<meta name="robots" content="noindex" />
<title>${e(NOT_FOUND_META.title)}</title>
<meta name="description" content="${e(NOT_FOUND_META.description)}" />
</head>
<body>
${siteHeader}
<main>
<h1>Page not found</h1>
<p>${e(NOT_FOUND_META.description)}</p>
<p><a href="${SITE_URL}/">Browse prompts on Paro</a></p>
</main>
</body>
</html>`;
}
