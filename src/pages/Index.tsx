import { QueryError } from "@/components/QueryError";
import { MasonryGrid } from "@/components/feed/MasonryGrid";
import { useState, useMemo, useEffect } from "react";
import { useNavigate, useSearchParams, Link } from "react-router-dom";
import { Sparkles, Plus } from "lucide-react";
import { useAuth } from "@/hooks/useAuth";
import { peekPendingRoute, clearPendingRoute } from "@/lib/pendingRoute";
import { STANDARD_TAGS } from "@/lib/standardTags";
import { Navbar } from "@/components/layout/Navbar";
import { Footer } from "@/components/layout/Footer";
import { FeedCard } from "@/components/feed";
import { FeedPagination } from "@/components/feed/FeedPagination";
import { TagFilter } from "@/components/prompts/TagFilter";
import { FEED_PAGE_SIZE, usePrompts } from "@/hooks/usePrompts";
import { Skeleton } from "@/components/ui/skeleton";
import { Button } from "@/components/ui/button";
import { FeedItem, toImageFeedItem, injectAdvertisements } from "@/lib/feedTypes";
import { AuthModal } from "@/components/auth/AuthModal";
import { usePageMeta } from "@/hooks/usePageMeta";
import { SITE_DESCRIPTION, SITE_TITLE, SITE_URL } from "@/lib/pageMeta";
import {
  MIN_COLLECTION_PROMPTS,
  collectionText,
  collectionUrl,
  tagPath,
  type Collection,
} from "@/lib/collections";

// Sorts, searches, tags and pages are all views of the one feed, so they point
// search engines at the home page instead of competing with it.
const HOME_META = { title: SITE_TITLE, description: SITE_DESCRIPTION, canonical: `${SITE_URL}/` };

type SortOption = "trending" | "newest" | "most_copied";
// Newest first, and the default: the feed opens on what was just posted, the
// same as the app. Trending ranked the same prompts on top for weeks.
const SORT_OPTIONS: SortOption[] = ["newest", "trending", "most_copied"];
const DEFAULT_SORT: SortOption = "newest";

/**
 * The feed. With a collection it is a tag or tool page (/tags/vintage,
 * /tools/gemini): the same feed, held to that tag or tool, with its own
 * heading and an address search engines can list.
 */
export default function Index({ collection }: { collection?: Collection } = {}) {
  const [searchParams, setSearchParams] = useSearchParams();

  // Search and sort live in the URL alongside tags. As component state they
  // reset whenever the feed remounted, so opening a prompt and going back
  // put a Newest or searched feed back to Trending, and the restored scroll
  // position pointed at different prompts.
  const searchQuery = searchParams.get("q") ?? "";
  const sortParam = searchParams.get("sort");
  const sortBy: SortOption = SORT_OPTIONS.includes(sortParam as SortOption)
    ? (sortParam as SortOption)
    : DEFAULT_SORT;
  const collectionTag = collection?.kind === "tag" ? collection.tag : null;
  const selectedTags = useMemo(
    () => (collectionTag ? [collectionTag] : [...new Set(searchParams.getAll("tag"))]),
    [collectionTag, searchParams]
  );
  const aiTool = collection?.kind === "tool" ? collection.aiTool : undefined;
  const text = collection ? collectionText(collection) : null;
  // In the URL for the same reason, and so browser back steps through pages.
  const pageParam = Number(searchParams.get("page"));
  const page = Number.isInteger(pageParam) && pageParam > 1 ? pageParam : 1;
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const { user, loading: authLoading } = useAuth();
  const navigate = useNavigate();

  // Someone opened a shared link while signed out and got bounced here. Ask
  // them to sign in, then send them on to the page they actually wanted.
  useEffect(() => {
    if (authLoading) return;

    const pending = peekPendingRoute();
    if (!pending) return;

    if (!user) {
      setAuthModalOpen(true);
      return;
    }

    // Clear before navigating so a route that bounces again can't loop.
    clearPendingRoute();
    navigate(pending, { replace: true });
  }, [authLoading, user, navigate]);

  const { data: prompts, isLoading: promptsLoading, isError, isFetching, refetch, hasNextPage, totalRows } = usePrompts({
    selectedTags,
    searchQuery,
    aiTool,
    sortBy,
    page,
  });

  const thin = !promptsLoading && !isError && (totalRows ?? 0) < MIN_COLLECTION_PROMPTS;
  usePageMeta(
    collection && text
      ? {
          title: text.title,
          description: text.description,
          canonical: collectionUrl(collection),
          // Too few prompts to be worth a search result, though still a page.
          noindex: thin,
        }
      : HOME_META
  );

  // Moves between tag pages and back to the feed, keeping the sort.
  const goToCollectionOrFeed = (path: string) => {
    const sort = searchParams.get("sort");
    navigate(sort ? `${path}?sort=${sort}` : path);
  };

  // Always use fixed predefined tags - never changes based on user uploads
  const displayTags = [...STANDARD_TAGS];

  const displayPrompts = useMemo(() => prompts ?? [], [prompts]);

  const handleTagToggle = (tag: string) => {
    // On a tag or tool page, each tag is a page of its own.
    if (collection) {
      goToCollectionOrFeed(tag === collectionTag ? "/" : tagPath(tag));
      return;
    }

    const nextTags = selectedTags.includes(tag)
      ? selectedTags.filter((t) => t !== tag)
      : [...selectedTags, tag];

    const nextParams = new URLSearchParams(searchParams);
    nextParams.delete("tag");
    nextParams.delete("page");

    nextTags.forEach((selectedTag) => {
      nextParams.append("tag", selectedTag);
    });

    setSearchParams(nextParams, { replace: true });
  };

  const handleClearTags = () => {
    if (collection) {
      goToCollectionOrFeed("/");
      return;
    }

    const nextParams = new URLSearchParams(searchParams);
    nextParams.delete("tag");
    nextParams.delete("page");
    setSearchParams(nextParams, { replace: true });
  };

  const setSearchQuery = (query: string) => {
    const nextParams = new URLSearchParams(searchParams);
    if (query) nextParams.set("q", query);
    else nextParams.delete("q");
    nextParams.delete("page");
    setSearchParams(nextParams, { replace: true });
  };

  const setSortBy = (sort: SortOption) => {
    const nextParams = new URLSearchParams(searchParams);
    // The default keeps the URL clean.
    if (sort === DEFAULT_SORT) nextParams.delete("sort");
    else nextParams.set("sort", sort);
    nextParams.delete("page");
    setSearchParams(nextParams, { replace: true });
  };

  const goToPage = (nextPage: number) => {
    const nextParams = new URLSearchParams(searchParams);
    if (nextPage > 1) nextParams.set("page", String(nextPage));
    else nextParams.delete("page");
    // ScrollManager keeps its place on same-path changes, which suits tags and
    // search. A new page of prompts should start from the top.
    window.scrollTo({ top: 0, left: 0, behavior: "instant" });
    setSearchParams(nextParams);
  };

  // Convert prompts to FeedItem format and prepare for future ad injection
  const feedItems: FeedItem[] = useMemo(() => {
    const imageItems = displayPrompts.map(toImageFeedItem);

    // Ad injection ready - currently disabled (no ad provider)
    // When ads are ready, pass an ad generator function:
    // return injectAdvertisements(imageItems, 8, (index) => ({ type: "advertisement", data: { id: `ad-${index}` } }));

    return injectAdvertisements(imageItems, 8);
  }, [displayPrompts]);

  // Render feed items using FeedCard
  const renderFeed = () => {
    return feedItems.map((item, index) => (
      <FeedCard
        key={item.type === "image" ? item.data.id : item.data.id}
        item={item}
        onLoginRequired={() => setAuthModalOpen(true)}
        // The grid fills row by row, so these are the top row: up to six
        // across on desktop, and the first screen on mobile. One of these is
        // the largest contentful paint, and lazy loading it was costing
        // seconds. Everything below still lazy loads.
        priority={index < 6}
      />
    ));
  };

  return (
    <div className="min-h-screen min-h-[100dvh] bg-background flex flex-col">
      <Navbar
        onSearch={setSearchQuery}
        searchQuery={searchQuery}
        sortBy={sortBy}
        onSortChange={setSortBy}
        showFilters={true}
      />

      <main className="flex-1 pt-14 sm:pt-16 lg:pt-20">

        {/* Tablet & Desktop: Tag Filter Section */}
        <section className="hidden md:block px-4 lg:px-6 xl:px-8 py-4 lg:py-6 xl:py-8">
          <div className="max-w-[1920px] mx-auto">
            <div className="flex items-center justify-between mb-4 lg:mb-6">
              <h2 className="font-serif text-lg lg:text-xl text-muted-foreground">Browse by tags</h2>
              {/* Sort buttons - hidden on mobile, shown in hamburger menu */}
              <div className="hidden lg:flex gap-1 xl:gap-2">
                {SORT_OPTIONS.map((option) => (
                  <button
                    key={option}
                    onClick={() => setSortBy(option)}
                    className={`px-2 xl:px-3 py-1 text-sm transition-colors rounded-sm ${sortBy === option
                      ? "text-foreground bg-secondary"
                      : "text-muted-foreground hover:text-foreground"
                      }`}
                  >
                    {option === "most_copied" ? "Most copied" : option.charAt(0).toUpperCase() + option.slice(1)}
                  </button>
                ))}
              </div>
            </div>

            <TagFilter
              tags={displayTags}
              selectedTags={selectedTags}
              onTagToggle={handleTagToggle}
              onClearAll={handleClearTags}
            />
          </div>
        </section>

        {/* Main Prompt Feed */}
        <section className="px-4 sm:px-5 lg:px-6 xl:px-8 py-4 sm:py-6 lg:py-8 md:border-t border-border">
          <div className="max-w-[1920px] mx-auto">
            {text ? (
              <div className="mb-4 sm:mb-6">
                <h1 className="font-serif text-xl sm:text-2xl">{text.heading}</h1>
                <p className="text-sm text-muted-foreground mt-1 sm:mt-2 max-w-2xl">{text.intro}</p>
              </div>
            ) : searchQuery.trim() ? (
              // Searching: say so, or the page looks like it ignored the search.
              <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 mb-4 sm:mb-6">
                <h1 className="font-serif text-xl sm:text-2xl break-words">
                  Results for “{searchQuery.trim()}”
                </h1>
                <button
                  type="button"
                  onClick={() => setSearchQuery("")}
                  className="text-sm text-muted-foreground hover:text-foreground transition-colors"
                >
                  Clear
                </button>
              </div>
            ) : (
              <h1 className="font-serif text-xl sm:text-2xl mb-4 sm:mb-6">
                {sortBy === "trending" && "Trending Prompts"}
                {sortBy === "newest" && "Latest Prompts"}
                {sortBy === "most_copied" && "Most Copied Prompts"}
              </h1>
            )}

            {isError && <QueryError resource="prompts" onRetry={() => { void refetch(); }} retrying={isFetching} />}
            {promptsLoading ? (
              <MasonryGrid>
                {[...Array(8)].map((_, i) => (
                  <div key={i} className="masonry-item">
                    <Skeleton className="aspect-[3/4] rounded-xl" />
                    <Skeleton className="h-5 sm:h-6 mt-2 sm:mt-3 w-3/4" />
                    <Skeleton className="h-3 sm:h-4 mt-1.5 sm:mt-2 w-1/2" />
                  </div>
                ))}
              </MasonryGrid>
            ) : isError && !prompts ? null : displayPrompts.length === 0 && page > 1 ? (
              <div className="text-center py-12 sm:py-16 max-w-md mx-auto">
                <p className="font-serif text-lg sm:text-xl text-muted-foreground">
                  There's nothing on this page
                </p>
                <Button variant="outline" size="sm" onClick={() => goToPage(1)} className="mt-4">
                  Back to the first page
                </Button>
              </div>
            ) : displayPrompts.length === 0 ? (
              searchQuery.trim() || selectedTags.length > 0 || collection ? (
                <div className="text-center py-12 sm:py-16 max-w-md mx-auto">
                  <p className="font-serif text-lg sm:text-xl text-muted-foreground">
                    No prompts found
                  </p>
                  <p className="text-xs sm:text-sm text-muted-foreground mt-2">
                    Try adjusting your search or filters
                  </p>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      if (collection) {
                        navigate("/");
                        return;
                      }
                      // One update: two back to back would each start from
                      // the same old params, and the second would undo the first.
                      const nextParams = new URLSearchParams(searchParams);
                      nextParams.delete("q");
                      nextParams.delete("tag");
                      nextParams.delete("page");
                      setSearchParams(nextParams, { replace: true });
                    }}
                    className="mt-4"
                  >
                    Clear filters
                  </Button>
                </div>
              ) : (
                <div className="text-center py-12 sm:py-16 max-w-md mx-auto">
                  <div className="mx-auto w-12 h-12 rounded-full bg-secondary flex items-center justify-center mb-4 text-muted-foreground">
                    <Sparkles className="h-6 w-6 text-gold" />
                  </div>
                  <h3 className="font-serif text-xl sm:text-2xl mb-2">
                    No prompts yet
                  </h3>
                  <p className="text-sm text-muted-foreground mb-6">
                    Be the first to share your creative prompt and inspire the community.
                  </p>
                  <Button asChild size="default" className="gap-2">
                    <Link to="/upload">
                      <Plus className="h-4 w-4" />
                      Post a prompt
                    </Link>
                  </Button>
                </div>
              )
            ) : (
              <>
                <MasonryGrid>
                  {renderFeed()}
                </MasonryGrid>
                {(page > 1 || hasNextPage) && (
                  <FeedPagination
                    page={page}
                    pageSize={FEED_PAGE_SIZE}
                    totalRows={totalRows}
                    onPageChange={goToPage}
                  />
                )}
              </>
            )}
          </div>
        </section>
      </main>

      <Footer />

      <AuthModal
        open={authModalOpen}
        onOpenChange={setAuthModalOpen}
        defaultMode="action"
      />
    </div>
  );
}