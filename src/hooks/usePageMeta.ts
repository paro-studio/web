import { useEffect } from "react";
import { SITE_DESCRIPTION, SITE_TITLE } from "@/lib/pageMeta";

export interface PageMeta {
  title: string;
  description: string;
  canonical?: string;
  /** Keeps the page out of search results, for missing and placeholder pages. */
  noindex?: boolean;
}

/**
 * Sets the tab title, description and canonical address while a page is open,
 * and puts the site's defaults back when it closes. Pass null until the page's
 * data has loaded.
 */
export function usePageMeta(meta: PageMeta | null) {
  const title = meta?.title;
  const description = meta?.description;
  const canonical = meta?.canonical;
  const noindex = meta?.noindex ?? false;

  useEffect(() => {
    if (!title) return;

    document.title = title;
    const descriptionTag = document.querySelector('meta[name="description"]');
    descriptionTag?.setAttribute("content", description ?? SITE_DESCRIPTION);

    let link: HTMLLinkElement | null = null;
    if (canonical) {
      link = document.createElement("link");
      link.rel = "canonical";
      link.href = canonical;
      document.head.appendChild(link);
    }

    let robots: HTMLMetaElement | null = null;
    if (noindex) {
      robots = document.createElement("meta");
      robots.name = "robots";
      robots.content = "noindex";
      document.head.appendChild(robots);
    }

    return () => {
      document.title = SITE_TITLE;
      descriptionTag?.setAttribute("content", SITE_DESCRIPTION);
      link?.remove();
      robots?.remove();
    };
  }, [title, description, canonical, noindex]);
}
