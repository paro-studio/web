import { renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import { SITE_DESCRIPTION, SITE_TITLE } from "@/lib/pageMeta";
import { usePageMeta, type PageMeta } from "./usePageMeta";

const description = () => document.querySelector('meta[name="description"]')?.getAttribute("content");
const canonicals = () => document.querySelectorAll('link[rel="canonical"]');

describe("usePageMeta", () => {
  beforeEach(() => {
    document.head.innerHTML = `<meta name="description" content="${SITE_DESCRIPTION}" />`;
    document.title = SITE_TITLE;
  });

  it("leaves the defaults alone until the page has loaded", () => {
    renderHook(() => usePageMeta(null));

    expect(document.title).toBe(SITE_TITLE);
    expect(canonicals()).toHaveLength(0);
  });

  it("sets the page's title, description and canonical, and restores the defaults on leaving", () => {
    const meta = { title: "A | Paro", description: "About A", canonical: "https://www.parostudios.in/prompt/a" };
    const { unmount } = renderHook(() => usePageMeta(meta));

    expect(document.title).toBe("A | Paro");
    expect(description()).toBe("About A");
    expect(canonicals()).toHaveLength(1);
    expect(canonicals()[0].getAttribute("href")).toBe(meta.canonical);

    unmount();

    expect(document.title).toBe(SITE_TITLE);
    expect(description()).toBe(SITE_DESCRIPTION);
    expect(canonicals()).toHaveLength(0);
  });

  it("keeps one canonical when moving between pages", () => {
    const { rerender } = renderHook((meta) => usePageMeta(meta), {
      initialProps: { title: "A", description: "a", canonical: "https://www.parostudios.in/prompt/a" },
    });
    rerender({ title: "B", description: "b", canonical: "https://www.parostudios.in/prompt/b" });

    expect(document.title).toBe("B");
    expect(canonicals()).toHaveLength(1);
    expect(canonicals()[0].getAttribute("href")).toBe("https://www.parostudios.in/prompt/b");
  });

  it("keeps a missing page out of search, and lets the next page be indexed", () => {
    const robots = () => document.querySelectorAll('meta[name="robots"]');
    const { rerender } = renderHook((meta) => usePageMeta(meta), {
      initialProps: { title: "Page not found | Paro", description: "Gone", noindex: true } as PageMeta,
    });

    expect(robots()).toHaveLength(1);
    expect(robots()[0].getAttribute("content")).toBe("noindex");

    rerender({ title: "B", description: "b" });

    expect(robots()).toHaveLength(0);
  });
});
