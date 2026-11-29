import { describe, expect, it } from "vitest";
import {
  SITE_DESCRIPTION,
  SITE_TITLE,
  profilePageDescription,
  profilePageTitle,
  promptPageDescription,
  promptPageTitle,
  searchToolName,
} from "./pageMeta";
import indexHtml from "../../index.html?raw";

describe("searchToolName", () => {
  it("uses the names people search for", () => {
    expect(searchToolName("NANO BANANA (Gemini)")).toBe("Gemini Nano Banana");
    expect(searchToolName("DALL-E 3 (ChatGPT)")).toBe("ChatGPT");
    expect(searchToolName("Midjourney")).toBe("Midjourney");
    expect(searchToolName("Other")).toBe("AI");
    expect(searchToolName("  ")).toBe("AI");
  });
});

describe("prompt pages", () => {
  it("names the prompt and its tool", () => {
    expect(promptPageTitle(" Saree portrait ", "NANO BANANA (Gemini)")).toBe(
      "Saree portrait: Gemini Nano Banana prompt | Paro"
    );
  });

  it("describes the prompt with its creator and first styles", () => {
    expect(
      promptPageDescription({
        title: "Saree portrait",
        aiTool: "DALL-E 3 (ChatGPT)",
        creatorName: "Paro",
        tags: ["portrait", "fashion", "vintage", "aesthetic", "solo"],
      })
    ).toBe(
      'Recreate "Saree portrait" with ChatGPT. Get the exact AI image prompt from Paro. Styles: portrait, fashion, vintage, aesthetic.'
    );
    expect(promptPageDescription({ title: "A", aiTool: "Midjourney", creatorName: "Riya", tags: [] })).not.toContain(
      "Styles"
    );
  });
});

describe("profile pages", () => {
  it("names the creator, and uses their bio when they have one", () => {
    expect(profilePageTitle("Riya", "riya")).toBe("Riya (@riya): AI image prompts | Paro");
    expect(profilePageTitle("Riya", null)).toBe("Riya: AI image prompts | Paro");
    expect(profilePageDescription("Riya", " Portraits ")).toBe("Portraits");
    expect(profilePageDescription("Riya", "")).toBe(
      "AI image prompts for Gemini, ChatGPT and more, shared by Riya on Paro."
    );
  });
});

describe("site defaults", () => {
  it("match index.html, so the title is the same before and after the app loads", () => {
    expect(indexHtml).toContain(`<title>${SITE_TITLE}</title>`);
    expect(indexHtml).toContain(`<meta name="description" content="${SITE_DESCRIPTION}" />`);
  });
});
