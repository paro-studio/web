import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import middleware from "./middleware";

const ID = "3ebe292d-8eaf-4293-95fc-a807f79f6b0b";
const BOT = "WhatsApp/2.23.20.0 A";
const GOOGLE = "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)";
const BROWSER = "Mozilla/5.0 (Macintosh) AppleWebKit/537.36 Chrome/130.0 Safari/537.36";

const row = {
  id: ID,
  user_id: "11111111-1111-1111-1111-111111111111",
  title: "Stitched",
  image_url: "https://x.supabase.co/storage/v1/object/public/prompt-images/u/a.jpg",
  ai_tool: "NANO BANANA (Gemini)",
  tags: ["photoshoot"],
  creator: { username: "parostudio", full_name: "Paro", verified: true },
};

const visit = (path: string, userAgent: string) =>
  middleware(new Request(`https://www.parostudios.in${path}`, { headers: { "user-agent": userAgent } }));

// next() from @vercel/functions marks "carry on to the app" with this header.
const carriedOn = (response: Response) => response.headers.get("x-middleware-next") === "1";

describe("link preview middleware", () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal("fetch", fetchMock);
    vi.stubEnv("VITE_SUPABASE_URL", "https://x.supabase.co");
    vi.stubEnv("VITE_SUPABASE_ANON_KEY", "anon");
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it("leaves real visitors alone without touching the database", async () => {
    expect(carriedOn(await visit(`/prompt/${ID}`, BROWSER))).toBe(true);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("answers a bot with that prompt's tags, and never asks for the prompt text", async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify([row])));

    const response = await visit(`/prompt/${ID}`, BOT);
    const html = await response.text();

    expect(carriedOn(response)).toBe(false);
    expect(html).toContain('content="Stitched by Paro"');
    expect(html).toContain(`/api/og/prompt/${ID}`);
    expect(String(fetchMock.mock.calls[0][0])).not.toMatch(/[,=]prompt[,&]/);
  });

  it("answers a search engine with the image and details, and never the prompt text", async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify([{ ...row, prompt: "SECRET PROMPT TEXT" }])));

    const html = await (await visit(`/prompt/${ID}`, GOOGLE)).text();

    expect(html).toContain("<title>Stitched: Gemini Nano Banana prompt | Paro</title>");
    expect(html).toContain(`<img src="${row.image_url}"`);
    expect(html).toContain(`/profile/${row.user_id}`);
    expect(html).not.toContain("SECRET PROMPT TEXT");
  });

  it("answers a bot on a profile link, with links to their prompts", async () => {
    fetchMock.mockImplementation((url: string) =>
      Promise.resolve(
        new Response(
          JSON.stringify(
            String(url).includes("/profiles?")
              ? [{ id: ID, username: "softaspause", full_name: "Aashu", bio: "Hi" }]
              : [{ id: ID, title: "Stitched" }]
          )
        )
      )
    );

    const html = await (await visit(`/profile/${ID}`, GOOGLE)).text();
    expect(html).toContain("Aashu (@softaspause) on Paro");
    expect(html).toContain(`<a href="https://www.parostudios.in/prompt/${ID}">Stitched</a>`);
  });

  it("still answers on a profile when its prompts can't be loaded", async () => {
    fetchMock.mockImplementation((url: string) =>
      String(url).includes("/profiles?")
        ? Promise.resolve(new Response(JSON.stringify([{ id: ID, username: "softaspause", full_name: "Aashu", bio: "" }])))
        : Promise.resolve(new Response("{}", { status: 500 }))
    );

    const response = await visit(`/profile/${ID}`, BOT);
    expect(carriedOn(response)).toBe(false);
    expect(await response.text()).toContain("<h1>Aashu</h1>");
  });

  it("tells search engines the page varies by who asks", async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify([row])));

    expect((await visit(`/prompt/${ID}`, GOOGLE)).headers.get("vary")).toBe("User-Agent");
  });

  it("answers a malformed id with a 404, without querying", async () => {
    const response = await visit("/prompt/not-a-uuid", GOOGLE);

    expect(response.status).toBe(404);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("answers a deleted prompt with a 404 that keeps it out of search", async () => {
    fetchMock.mockResolvedValue(new Response("[]"));

    const response = await visit(`/prompt/${ID}`, GOOGLE);
    const html = await response.text();

    expect(response.status).toBe(404);
    expect(html).toContain('<meta name="robots" content="noindex" />');
    expect(html).toContain("<title>Page not found | Paro</title>");
  });

  it("answers a profile that doesn't exist with a 404", async () => {
    fetchMock.mockResolvedValue(new Response("[]"));

    expect((await visit(`/profile/${ID}`, BOT)).status).toBe(404);
  });

  // A failed lookup says nothing about whether the page exists, so it must
  // never become a 404 that drops a real page from search.
  it.each([
    ["a database error", () => Promise.resolve(new Response("{}", { status: 500 }))],
    ["a timeout or network failure", () => Promise.reject(new Error("aborted"))],
  ])("falls back to the normal app on %s", async (_name, result) => {
    fetchMock.mockImplementation(result);

    expect(carriedOn(await visit(`/prompt/${ID}`, BOT))).toBe(true);
  });

  it("answers a bot on a tag page with every prompt in it", async () => {
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify(Array.from({ length: 5 }, () => ({ id: ID, title: "Stitched", image_url: row.image_url }))))
    );

    const response = await visit("/tags/movie-poster", GOOGLE);
    const html = await response.text();

    expect(response.status).toBe(200);
    expect(html).toContain("<h1>Movie poster AI image prompts</h1>");
    expect(html).toContain(`<a href="https://www.parostudios.in/prompt/${ID}">`);
    expect(html).not.toContain("noindex");
    expect(decodeURIComponent(String(fetchMock.mock.calls[0][0]))).toContain('tags=cs.{"movie poster"}');
  });

  it("keeps a tag page with only a few prompts out of search", async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify([{ id: ID, title: "Stitched", image_url: row.image_url }])));

    const html = await (await visit("/tools/gemini", GOOGLE)).text();

    expect(html).toContain('<meta name="robots" content="noindex" />');
    expect(decodeURIComponent(String(fetchMock.mock.calls[0][0]))).toContain("ai_tool=eq.NANO BANANA (Gemini)");
  });

  it("answers an empty tag, or a tool Paro doesn't have, with a 404", async () => {
    fetchMock.mockImplementation(() => Promise.resolve(new Response("[]")));

    expect((await visit("/tags/nothing-here", GOOGLE)).status).toBe(404);
    expect((await visit("/tools/dall-e", GOOGLE)).status).toBe(404);
    expect((await visit("/tags/sci%2Dfi", GOOGLE)).status).toBe(404);
  });

  it("falls back to the app when a tag page can't be looked up", async () => {
    fetchMock.mockResolvedValue(new Response("{}", { status: 500 }));

    expect(carriedOn(await visit("/tags/vintage", GOOGLE))).toBe(true);
  });

  it("falls back when Supabase isn't configured", async () => {
    vi.stubEnv("VITE_SUPABASE_URL", "");

    expect(carriedOn(await visit(`/prompt/${ID}`, BOT))).toBe(true);
  });
});
