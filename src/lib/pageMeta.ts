/**
 * Page titles and descriptions for search results.
 *
 * The site sets them as people browse, and middleware.ts puts the same ones in
 * the pages it gives crawlers, so Google sees what a visitor sees. Runs outside
 * the Vite build too, so no `@/` imports and no import.meta.env here.
 */

export const SITE_URL = "https://www.parostudios.in";

// Keep these the same as the <title> and description in index.html.
export const SITE_TITLE = "Paro Studio: AI image prompts for Gemini, ChatGPT and more";
export const SITE_DESCRIPTION =
  "Discover AI images and copy the exact prompts behind them, for Gemini Nano Banana, ChatGPT, Midjourney and more.";

// The names people type into Google. Anything else is a custom tool, kept as typed.
const SEARCH_TOOL_NAMES: Record<string, string> = {
  "NANO BANANA (Gemini)": "Gemini Nano Banana",
  "DALL-E 3 (ChatGPT)": "ChatGPT",
  Other: "AI",
};

export function searchToolName(aiTool: string): string {
  return SEARCH_TOOL_NAMES[aiTool] ?? (aiTool.trim() || "AI");
}

/** For pages that don't exist, so they never become a search result. */
export const NOT_FOUND_META = {
  title: "Page not found | Paro",
  description: "This page doesn't exist on Paro. It may have been deleted.",
  noindex: true,
} as const;

export const TOP_CREATORS_META = {
  title: "Top AI prompt creators | Paro",
  description:
    "The creators behind the most popular AI image prompts on Paro, for Gemini, ChatGPT, Midjourney and more.",
  canonical: `${SITE_URL}/top-creators`,
} as const;

export const promptUrl = (id: string) => `${SITE_URL}/prompt/${id}`;
export const profileUrl = (id: string) => `${SITE_URL}/profile/${id}`;

export function promptPageTitle(title: string, aiTool: string): string {
  return `${title.trim()}: ${searchToolName(aiTool)} prompt | Paro`;
}

export interface PromptPageDetails {
  title: string;
  aiTool: string;
  creatorName: string;
  tags: string[];
}

/** Never includes the prompt text, which only signed in people get by copying. */
export function promptPageDescription({ title, aiTool, creatorName, tags }: PromptPageDetails): string {
  const styles = tags.slice(0, 4).join(", ");
  return [
    `Recreate "${title.trim()}" with ${searchToolName(aiTool)}.`,
    `Get the exact AI image prompt from ${creatorName}.`,
    styles && `Styles: ${styles}.`,
  ]
    .filter(Boolean)
    .join(" ");
}

export function profilePageTitle(name: string, username: string | null): string {
  return username ? `${name} (@${username}): AI image prompts | Paro` : `${name}: AI image prompts | Paro`;
}

export function profilePageDescription(name: string, bio: string | null): string {
  const about = bio?.trim();
  return about ? about.slice(0, 200) : `AI image prompts for Gemini, ChatGPT and more, shared by ${name} on Paro.`;
}
