import { useEffect } from "react";
import { SITE_DESCRIPTION, SITE_TITLE } from "@/lib/pageMeta";

export interface PageMeta {
  title: string;
  description: string;
  canonical?: string;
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

    return () => {
      document.title = SITE_TITLE;
      descriptionTag?.setAttribute("content", SITE_DESCRIPTION);
      link?.remove();
    };
  }, [title, description, canonical]);
}
