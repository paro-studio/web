import { describe, expect, it } from "vitest";
import {
  escapeHtml,
  isCrawler,
  isOwnImage,
  isUuid,
  previewHtml,
  profileBody,
  profileTags,
  promptBody,
  promptTags,
  toolLabel,
} from "./linkPreview";

const prompt = {
  id: "3ebe292d-8eaf-4293-95fc-a807f79f6b0b",
  title: "Stitched",
  imageUrl: "https://x.supabase.co/storage/v1/object/public/prompt-images/u/a.jpg",
  tool: "Nano Banana",
  aiTool: "NANO BANANA (Gemini)",
  tags: ["photoshoot", "fantasy", "cinematic", "design"],
  creatorId: "11111111-1111-1111-1111-111111111111",
  creatorName: "Paro",
  verified: true,
};

describe("isCrawler", () => {
  it.each([
    "WhatsApp/2.23.20.0 A",
    "facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)",
    "Twitterbot/1.0",
    "LinkedInBot/1.0 (compatible; Mozilla/5.0)",
    "Mozilla/5.0 (compatible; Discordbot/2.0; +https://discordapp.com)",
    "TelegramBot (like TwitterBot)",
    "Slackbot-LinkExpanding 1.0",
    "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)",
    "Mozilla/5.0 (Linux; Android 6.0.1; Nexus 5X Build/MMB29P) AppleWebKit/537.36 Chrome/130.0 Mobile Safari/537.36 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)",
    "Mozilla/5.0 (compatible; Google-InspectionTool/1.0;)",
    "Mozilla/5.0 (compatible; bingbot/2.0; +http://www.bing.com/bingbot.htm)",
  ])("recognises %s", (userAgent) => {
    expect(isCrawler(userAgent)).toBe(true);
  });

  it.each([
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/130.0 Safari/537.36",
    "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) Version/17.0 Mobile/15E148 Safari/604.1",
    "",
    null,
  ])("leaves %s to the normal app", (userAgent) => {
    expect(isCrawler(userAgent)).toBe(false);
  });
});

describe("isUuid", () => {
  it("accepts only real ids", () => {
    expect(isUuid(prompt.id)).toBe(true);
    expect(isUuid("not-a-uuid")).toBe(false);
    expect(isUuid(`${prompt.id}&select=prompt`)).toBe(false);
    expect(isUuid(undefined)).toBe(false);
  });
});

describe("toolLabel", () => {
  it("shortens known tools and keeps custom ones as typed", () => {
    expect(toolLabel("NANO BANANA (Gemini)")).toBe("Nano Banana");
    expect(toolLabel("My own tool")).toBe("My own tool");
  });
});

describe("isOwnImage", () => {
  const env = { url: "https://x.supabase.co", anonKey: "k" };

  it("only trusts our prompt image bucket", () => {
    expect(isOwnImage(env, prompt.imageUrl)).toBe(true);
    expect(isOwnImage(env, "https://evil.example/a.jpg")).toBe(false);
    expect(isOwnImage(env, "https://x.supabase.co/storage/v1/object/public/avatars/a.jpg")).toBe(false);
  });
});

describe("preview tags", () => {
  it("names the prompt, its creator and tool, and points at its card", () => {
    expect(promptTags(prompt)).toMatchObject({
      title: "Stitched by Paro",
      description: "Nano Banana prompt · photoshoot, fantasy, cinematic · on Paro",
      url: `https://www.parostudios.in/prompt/${prompt.id}`,
      image: `https://www.parostudios.in/api/og/prompt/${prompt.id}`,
    });
  });

  it("describes a profile, with a fallback for an empty bio", () => {
    const profile = { id: "p", name: "Aashu", username: "softaspause", bio: "" };

    expect(profileTags(profile).title).toBe("Aashu (@softaspause) on Paro");
    expect(profileTags(profile).description).toBe("See the AI prompts Aashu shares on Paro.");
    expect(profileTags({ ...profile, bio: "I make things" }).description).toBe("I make things");
  });

  it("escapes anything a user wrote, so a title can't inject HTML", () => {
    const evil = { ...prompt, title: `"><script>alert(1)</script>`, creatorName: "<b>x</b>", tags: ["<i>"] };
    const html = previewHtml(promptTags(evil), promptBody(evil));

    expect(html).not.toContain("<script>");
    expect(html).not.toContain("<b>");
    expect(html).not.toContain("<i>");
    expect(html).toContain("&quot;&gt;&lt;script&gt;");
    expect(escapeHtml(`a&b'c`)).toBe("a&amp;b&#39;c");

    const profile = { id: "p", name: "<b>x</b>", username: "u", bio: "<script>" };
    const profileHtml = previewHtml(profileTags(profile), profileBody(profile, [{ id: prompt.id, title: "</a><script>" }]));
    expect(profileHtml).not.toContain("<script>");
    expect(profileHtml).not.toContain("<b>");
  });
});

describe("search pages", () => {
  it("gives a prompt a search title, while link cards keep theirs", () => {
    const html = previewHtml(promptTags(prompt), promptBody(prompt));

    expect(html).toContain("<title>Stitched: Gemini Nano Banana prompt | Paro</title>");
    expect(html).toContain('<meta name="description" content="Recreate &quot;Stitched&quot; with Gemini Nano Banana.');
    expect(html).toContain('<meta property="og:title" content="Stitched by Paro" />');
    expect(html).toContain(`<link rel="canonical" href="https://www.parostudios.in/prompt/${prompt.id}" />`);
  });

  it("shows the image, creator, tool and tags, linked to the creator", () => {
    const html = promptBody(prompt);

    expect(html).toContain("<h1>Stitched</h1>");
    expect(html).toContain(`<img src="${prompt.imageUrl}" alt="Stitched, an AI image made with Gemini Nano Banana" />`);
    expect(html).toContain(`<a href="https://www.parostudios.in/profile/${prompt.creatorId}">Paro</a>`);
    expect(html).toContain('<a href="https://www.parostudios.in/tags/photoshoot">photoshoot</a>');
    expect(html).toContain('AI tool: <a href="https://www.parostudios.in/tools/gemini">Gemini Nano Banana</a>');
  });

  it("leaves a tag that can't have a page as plain text", () => {
    const html = promptBody({ ...prompt, tags: ["sci-fi", "movie poster"] });

    expect(html).toContain('Tags: sci-fi, <a href="https://www.parostudios.in/tags/movie-poster">movie poster</a>');
  });

  it("links related prompts", () => {
    const html = promptBody(prompt, [{ id: "3ebe292d-8eaf-4293-95fc-a807f79f6b0c", title: "Ribbon" }]);

    expect(html).toContain("<h2>More like this</h2>");
    expect(html).toContain('<a href="https://www.parostudios.in/prompt/3ebe292d-8eaf-4293-95fc-a807f79f6b0c">Ribbon</a>');
  });

  it("lists a creator's prompts on their page", () => {
    const profile = { id: "p", name: "Aashu", username: "softaspause", bio: " I make things " };
    const html = previewHtml(profileTags(profile), profileBody(profile, [{ id: prompt.id, title: "Stitched" }]));

    expect(html).toContain("<title>Aashu (@softaspause): AI image prompts | Paro</title>");
    expect(html).toContain("<p>I make things</p>");
    expect(html).toContain(`<li><a href="https://www.parostudios.in/prompt/${prompt.id}">Stitched</a></li>`);
    expect(profileBody(profile, [])).not.toContain("<h2>");
  });

  it("keeps the old page for a link card without a body", () => {
    expect(previewHtml(promptTags(prompt))).toContain("Open on Paro</a>");
  });
});
