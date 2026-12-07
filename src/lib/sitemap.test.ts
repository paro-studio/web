import { afterEach, describe, expect, it, vi } from "vitest";
import { fetchSitemapPrompts, sitemapEntries, sitemapXml } from "./sitemap";

const A = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
const B = "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb";
const P1 = "11111111-1111-1111-1111-111111111111";
const P2 = "22222222-2222-2222-2222-222222222222";
const P3 = "33333333-3333-3333-3333-333333333333";

const prompts = [
  { id: P1, user_id: A, created_at: "2026-11-20T10:00:00+00:00" },
  { id: P2, user_id: B, created_at: "2026-11-10T10:00:00+00:00" },
  { id: P3, user_id: A, created_at: "2026-10-01T10:00:00+00:00" },
  { id: "not-a-uuid", user_id: A, created_at: "2026-09-01T10:00:00+00:00" },
];

describe("sitemapEntries", () => {
  it("lists the main pages, each creator once, and every prompt", () => {
    expect(sitemapEntries(prompts)).toEqual([
      { loc: "https://www.parostudios.in/", lastmod: "2026-11-20" },
      { loc: "https://www.parostudios.in/top-creators", lastmod: undefined },
      { loc: `https://www.parostudios.in/profile/${A}`, lastmod: "2026-11-20" },
      { loc: `https://www.parostudios.in/profile/${B}`, lastmod: "2026-11-10" },
      { loc: `https://www.parostudios.in/prompt/${P1}`, lastmod: "2026-11-20" },
      { loc: `https://www.parostudios.in/prompt/${P2}`, lastmod: "2026-11-10" },
      { loc: `https://www.parostudios.in/prompt/${P3}`, lastmod: "2026-10-01" },
    ]);
  });

  it("still lists the main pages with no prompts", () => {
    expect(sitemapEntries([])).toHaveLength(2);
  });

  it("lists tag and tool pages only once they have enough prompts", () => {
    const ids = Array.from({ length: 6 }, (_, i) => `${i}${P1.slice(1)}`);
    const rows = ids.map((id, i) => ({
      id,
      user_id: A,
      created_at: `2026-11-2${9 - i}T10:00:00+00:00`,
      ai_tool: i < 5 ? "NANO BANANA (Gemini)" : "Midjourney",
      tags: i < 5 ? ["movie poster", "sci-fi"] : ["vintage"],
    }));

    const locs = sitemapEntries(rows).map((entry) => entry.loc);

    expect(locs).toContain("https://www.parostudios.in/tools/gemini");
    expect(locs).toContain("https://www.parostudios.in/tags/movie-poster");
    expect(locs).not.toContain("https://www.parostudios.in/tools/midjourney");
    expect(locs).not.toContain("https://www.parostudios.in/tags/vintage");
    expect(locs.some((loc) => loc.includes("sci-fi"))).toBe(false);
    expect(sitemapEntries(rows).find((e) => e.loc.endsWith("/tools/gemini"))?.lastmod).toBe("2026-11-29");
  });
});

describe("sitemapXml", () => {
  it("writes a valid urlset", () => {
    const xml = sitemapXml([{ loc: "https://www.parostudios.in/?a=1&b=2", lastmod: "2026-11-20" }, { loc: "https://x/" }]);

    expect(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>')).toBe(true);
    expect(xml).toContain('<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">');
    expect(xml).toContain("<url><loc>https://www.parostudios.in/?a=1&amp;b=2</loc><lastmod>2026-11-20</lastmod></url>");
    expect(xml).toContain("<url><loc>https://x/</loc></url>");
  });
});

describe("fetchSitemapPrompts", () => {
  const env = { url: "https://x.supabase.co", anonKey: "anon" };

  afterEach(() => vi.unstubAllGlobals());

  it("pages through every prompt, asking only for public columns", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response(JSON.stringify(Array(1000).fill(prompts[0]))))
      .mockResolvedValueOnce(new Response(JSON.stringify([prompts[1]])));
    vi.stubGlobal("fetch", fetchMock);

    expect(await fetchSitemapPrompts(env)).toHaveLength(1001);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(String(fetchMock.mock.calls[0][0])).toContain("select=id,user_id,created_at,tags,ai_tool&");
    expect(String(fetchMock.mock.calls[1][0])).toContain("offset=1000");
  });

  it("fails rather than serve half a list", async () => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValueOnce(new Response(JSON.stringify(Array(1000).fill(prompts[0]))))
        .mockResolvedValueOnce(new Response("{}", { status: 500 }))
    );

    await expect(fetchSitemapPrompts(env)).rejects.toThrow("500");
  });
});
