import { render, screen, fireEvent } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, useLocation } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import Index from "./Index";
import { collectionFor, type Collection } from "@/lib/collections";

let mockPrompts: unknown[] = [];
let mockLoading = false;
let mockHasNextPage = false;
let mockTotalRows = 1;
let requestedPage: number | undefined;
let requested: { selectedTags?: string[]; aiTool?: string; sortBy?: string } = {};

vi.mock("@/hooks/usePrompts", () => ({
  FEED_PAGE_SIZE: 50,
  usePrompts: (options: { page?: number; selectedTags?: string[]; aiTool?: string; sortBy?: string }) => {
    requestedPage = options.page;
    requested = options;
    return {
      data: mockPrompts,
      isLoading: mockLoading,
      hasNextPage: mockHasNextPage,
      totalRows: mockTotalRows,
    };
  },
}));

vi.mock("@/components/feed", () => ({
  FeedCard: () => <article>card</article>,
}));

vi.mock("@/hooks/useAuth", () => ({
  useAuth: () => ({ user: null, profile: null, loading: false }),
}));

vi.mock("@/services/supabase/client", () => ({
  supabase: {
    from: vi.fn(),
    rpc: vi.fn(),
  },
}));

function LocationProbe() {
  const location = useLocation();
  return <output data-testid="url">{location.pathname + location.search}</output>;
}

function renderIndex(initialEntries = ["/"], collection?: Collection) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });

  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={initialEntries}>
        <Index collection={collection} />
        <LocationProbe />
      </MemoryRouter>
    </QueryClientProvider>
  );
}

describe("Index Page empty states", () => {
  beforeEach(() => {
    mockPrompts = [];
    mockLoading = false;
  });

  it("renders upload invitation when no prompts exist in the feed", () => {
    renderIndex();

    expect(screen.getByText("No prompts yet")).toBeInTheDocument();
    expect(
      screen.getByText(/Be the first to share your creative prompt and inspire the community/i)
    ).toBeInTheDocument();

    const postButton = screen.getByRole("link", { name: /post a prompt/i });
    expect(postButton).toBeInTheDocument();
    expect(postButton).toHaveAttribute("href", "/upload");
  });

  it("renders 'No prompts found' and clear filters button when filters match nothing", () => {
    renderIndex(["/?tag=cyberpunk"]);

    expect(screen.getByText("No prompts found")).toBeInTheDocument();
    expect(screen.getByText("Try adjusting your search or filters")).toBeInTheDocument();

    const clearButton = screen.getByRole("button", { name: /clear filters/i });
    expect(clearButton).toBeInTheDocument();

    // Clicking clear filters clears the tags
    fireEvent.click(clearButton);
    expect(screen.getByText("No prompts yet")).toBeInTheDocument();
  });
});

describe("Index Page pagination", () => {
  const prompt = {
    id: "p1",
    title: "A prompt",
    imageUrl: "",
    toolUsed: "",
    viewCount: 0,
    copyCount: 0,
    createdAt: "2026-01-01T00:00:00Z",
    tags: [],
    creator: { id: "c", username: "c", displayName: "C", avatarUrl: null, verified: false },
    likeCount: 0,
    isLiked: false,
    isSaved: false,
  };

  beforeEach(() => {
    mockPrompts = [prompt];
    mockLoading = false;
    mockHasNextPage = false;
    mockTotalRows = 1;
    window.scrollTo = vi.fn();
  });

  it("hides the pager when everything fits on one page", () => {
    renderIndex();

    expect(screen.queryByRole("navigation", { name: "Feed pages" })).not.toBeInTheDocument();
  });

  it("moves to the next page through the URL and back to the top of the page", () => {
    mockHasNextPage = true;
    mockTotalRows = 92;
    renderIndex();

    expect(screen.getByRole("button", { name: "Page 1" })).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("button", { name: "Previous page" })).toHaveClass("invisible");
    fireEvent.click(screen.getByRole("button", { name: "Next page" }));

    expect(screen.getByTestId("url")).toHaveTextContent("/?page=2");
    expect(requestedPage).toBe(2);
    expect(screen.getByRole("button", { name: "Page 2" })).toHaveAttribute("aria-current", "page");
    expect(window.scrollTo).toHaveBeenCalledWith({ top: 0, left: 0, behavior: "instant" });
  });

  it("jumps straight to a numbered page", () => {
    mockHasNextPage = true;
    mockTotalRows = 92;
    renderIndex();

    fireEvent.click(screen.getByRole("button", { name: "Page 2" }));
    expect(screen.getByTestId("url")).toHaveTextContent("/?page=2");
    expect(screen.getByRole("button", { name: "Page 2" })).toHaveAttribute("aria-current", "page");
  });

  it("hides Next on the last page and drops the param going back to page one", () => {
    mockTotalRows = 92;
    renderIndex(["/?page=2"]);

    expect(screen.getByRole("button", { name: "Next page" })).toHaveClass("invisible");
    fireEvent.click(screen.getByRole("button", { name: "Previous page" }));

    expect(screen.getByTestId("url")).toHaveTextContent(/^\/$/);
    expect(requestedPage).toBe(1);
  });

  it.each(["0", "-1", "abc", "1.5"])("treats ?page=%s as the first page", (value) => {
    renderIndex([`/?page=${value}`]);

    expect(requestedPage).toBe(1);
  });

  it("offers a way back from a page past the end", () => {
    mockPrompts = [];
    renderIndex(["/?page=9"]);

    expect(screen.getByText("There's nothing on this page")).toBeInTheDocument();
    expect(screen.queryByText("No prompts yet")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Back to the first page" }));
    expect(requestedPage).toBe(1);
  });
});

describe("tag and tool pages", () => {
  beforeEach(() => {
    mockPrompts = [
      {
        id: "p1",
        title: "A prompt",
        imageUrl: "",
        toolUsed: "",
        viewCount: 0,
        copyCount: 0,
        createdAt: "2026-01-01T00:00:00Z",
        tags: [],
        creator: { id: "c", username: "c", displayName: "C", avatarUrl: null, verified: false },
        likeCount: 0,
        isLiked: false,
        isSaved: false,
      },
    ];
    mockLoading = false;
    mockTotalRows = 10;
  });

  it("shows a tag page's own heading and holds the feed to that tag", () => {
    renderIndex(["/tags/vintage"], collectionFor("tag", "vintage")!);

    expect(screen.getByRole("heading", { level: 1, name: "Vintage AI image prompts" })).toBeInTheDocument();
    expect(screen.getByText(/AI images in the vintage style/)).toBeInTheDocument();
    expect(requested.selectedTags).toEqual(["vintage"]);
  });

  it("holds a tool page to that tool", () => {
    renderIndex(["/tools/gemini"], collectionFor("tool", "gemini")!);

    expect(screen.getByRole("heading", { level: 1, name: "Gemini Nano Banana image prompts" })).toBeInTheDocument();
    expect(requested.aiTool).toBe("NANO BANANA (Gemini)");
    expect(requested.selectedTags).toEqual([]);
  });

  it("moves to another tag's page, keeping the sort, and back to the feed", () => {
    renderIndex(["/tags/vintage?sort=newest"], collectionFor("tag", "vintage")!);

    fireEvent.click(screen.getByRole("button", { name: "fantasy" }));
    expect(screen.getByTestId("url")).toHaveTextContent("/tags/fantasy?sort=newest");
  });

  it("keeps a thin tag page out of search", () => {
    mockTotalRows = 2;
    renderIndex(["/tags/vintage"], collectionFor("tag", "vintage")!);

    expect(document.querySelector('meta[name="robots"]')?.getAttribute("content")).toBe("noindex");
  });
});

describe("searching", () => {
  beforeEach(() => {
    mockPrompts = [];
    mockLoading = false;
  });

  it("says what was searched for, with a way to clear it", () => {
    renderIndex(["/?q=vintage"]);

    expect(screen.getByRole("heading", { level: 1, name: "Results for “vintage”" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Clear" }));
    expect(screen.getByTestId("url")).toHaveTextContent(/^\/$/);
  });
});

describe("sorting", () => {
  beforeEach(() => {
    mockPrompts = [];
    mockLoading = false;
  });

  it("opens on the newest prompts, with a clean address", () => {
    renderIndex(["/"]);

    expect(requested.sortBy).toBe("newest");
    expect(screen.getByRole("heading", { level: 1, name: "Latest Prompts" })).toBeInTheDocument();
  });

  it("puts Trending in the address, and Newest takes it out again", () => {
    renderIndex(["/"]);

    fireEvent.click(screen.getByRole("button", { name: "Trending" }));
    expect(screen.getByTestId("url")).toHaveTextContent("/?sort=trending");
    expect(requested.sortBy).toBe("trending");

    fireEvent.click(screen.getByRole("button", { name: "Newest" }));
    expect(screen.getByTestId("url")).toHaveTextContent(/^\/$/);
  });
});
