import { describe, expect, it } from "vitest";
import { collectionFor, collectionText, collectionUrl, hasTagPage, tagFromSlug, tagHref, tagPath } from "./collections";

describe("tag pages", () => {
  it("gives simple tags a page, and leaves anything that can't round trip to the filter", () => {
    expect(hasTagPage("vintage")).toBe(true);
    expect(hasTagPage("movie poster")).toBe(true);
    expect(hasTagPage("80s")).toBe(true);
    expect(hasTagPage("sci-fi")).toBe(false);
    expect(hasTagPage("Vintage")).toBe(false);
    expect(hasTagPage("a  b")).toBe(false);
    expect(hasTagPage("rock & roll")).toBe(false);
  });

  it("turns a tag into an address and back", () => {
    expect(tagPath("movie poster")).toBe("/tags/movie-poster");
    expect(tagFromSlug("movie-poster")).toBe("movie poster");
    expect(tagFromSlug("Movie-Poster")).toBeNull();
    expect(tagFromSlug("%E0%A4%")).toBeNull();
    expect(tagFromSlug(undefined)).toBeNull();
  });

  it("links a tag chip to its page, or to the feed filter, encoded", () => {
    expect(tagHref("vintage")).toBe("/tags/vintage");
    expect(tagHref("rock & roll")).toBe("/?tag=rock%20%26%20roll");
  });
});

describe("collectionFor", () => {
  it("knows the tool pages by their short names", () => {
    expect(collectionFor("tool", "gemini")).toEqual({ kind: "tool", aiTool: "NANO BANANA (Gemini)", slug: "gemini" });
    expect(collectionFor("tool", "dall-e")).toBeNull();
  });

  it("names a page for what people search", () => {
    const tag = collectionFor("tag", "movie-poster")!;
    expect(collectionUrl(tag)).toBe("https://www.parostudios.in/tags/movie-poster");
    expect(collectionText(tag).heading).toBe("Movie poster AI image prompts");

    const tool = collectionFor("tool", "chatgpt")!;
    expect(collectionUrl(tool)).toBe("https://www.parostudios.in/tools/chatgpt");
    expect(collectionText(tool).title).toBe("ChatGPT image prompts: copy the exact prompt | Paro");
  });
});
