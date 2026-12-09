import { useSocialMutation } from "@/hooks/useSocialMutation";
import { CardImage } from "@/components/prompts/CardImage";
import { RatingInvitation } from "@/components/prompts/RatingInvitation";
import { useCopyRatingInvitation } from "@/hooks/useCopyRatingInvitation";

import { useEffect, useState } from "react";
import { useParams, Link, useLocation, useNavigate } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Eye, Copy, Heart, Bookmark, Check, ArrowLeft, Share2, Star } from "lucide-react";
import { useAuth } from "@/hooks/useAuth";
import { Navbar } from "@/components/layout/Navbar";
import { Footer } from "@/components/layout/Footer";
import { QueryError } from "@/components/QueryError";
import { Button } from "@/components/ui/button";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/hooks/use-toast";
import { SharePromptDialog } from "@/components/prompts/SharePromptDialog";
import { cn } from "@/lib/utils";
import { PromptCard } from "@/components/prompts/PromptCard";
import { AuthModal } from "@/components/auth/AuthModal";
import { VerifiedBadge } from "@/components/VerifiedBadge";
import type { PromptWithDetails } from "@/hooks/usePrompts";
import { getAllPrompts, getPrompt, incrementCopyCount } from "@/services/supabase/prompts";
import { copyPromptText } from "@/lib/copyPromptText";
import { openInAppUrl, takeCopyAppHint } from "@/lib/androidApp";
import { ToastAction } from "@/components/ui/toast";
import { getProfile, getProfilesByIds } from "@/services/supabase/profiles";
import { getLikeCount, getLikeCounts, getLikedPromptIds, isLiked as checkIsLiked } from "@/services/supabase/likes";
import { getSavedPromptIds, isSaved as checkIsSaved } from "@/services/supabase/saves";
import { getPromptRating, getPromptRatings, getUserPromptRating } from "@/services/supabase/ratings";
import { recordViewIfEligible } from "@/lib/viewTracking";
import { isMissingRowError } from "@/lib/errors";
import { rankRelatedPrompts } from "@/lib/relatedPrompts";
import { usePageMeta } from "@/hooks/usePageMeta";
import { NOT_FOUND_META, promptPageDescription, promptPageTitle, promptUrl } from "@/lib/pageMeta";
import { tagHref } from "@/lib/collections";

type PromptDetailData = PromptWithDetails & { userRating?: number | null };

const RELATED_COUNT = 6;
const RELATED_CANDIDATES = 200;

export default function PromptDetail() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { user, profile } = useAuth();
  const location = useLocation();
  const ratingInvitation = useCopyRatingInvitation(id, user?.id);
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [shareOpen, setShareOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const [hoverRating, setHoverRating] = useState<number | null>(null);
  const [isSubmittingRating, setIsSubmittingRating] = useState(false);
  const [authModalOpen, setAuthModalOpen] = useState(false);

  // Count one view per prompt per visitor within the deduplication window (30m).
  // Deduplication survives back-and-forth navigation, React StrictMode double mounts,
  // and data refetches.
  useEffect(() => {
    if (!id) return;

    if (recordViewIfEligible(id)) {
      import('@/services/supabase/prompts')
        .then(({ incrementViewCount }) => incrementViewCount(id))
        .catch((error) => console.error('Failed to record view:', error));
    }
  }, [id]);

  const { data: prompt, isLoading, isError, isFetching, refetch } = useQuery<PromptDetailData | null>({
    queryKey: ["prompt", id, user?.id],
    queryFn: async () => {
      if (!id) return null;

      // Get prompt from Supabase
      const { prompt: data, error } = await getPrompt(id);
      
      if (error) {
        if (isMissingRowError(error)) {
          return null;
        }
        console.error('Error fetching prompt:', error);
        throw error;
      }

      if (!data) {
        return null;
      }

      // These are independent, so they run together. Awaiting them one by one
      // stacked six round trips before the page could render.
      const [creator, likeCount, liked, saved, ratingInfo, userRatingValue] = await Promise.all([
        getProfile(data.user_id),
        getLikeCount(id),
        user ? checkIsLiked(user.id, id) : Promise.resolve(false),
        user ? checkIsSaved(user.id, id) : Promise.resolve(false),
        getPromptRating(id),
        user ? getUserPromptRating(user.id, id) : Promise.resolve(null),
      ]);

      // Normalize to clean camelCase UI shape - NO spread operator
      const result = {
        id: data.id,
        title: data.title,
        imageUrl: data.image_url,
        toolUsed: data.ai_tool,
        viewCount: data.view_count || 0,
        copyCount: data.copy_count || 0,
        createdAt: data.created_at || new Date().toISOString(),
        tags: data.tags || [],
        creator: creator ? {
          id: creator.id,
          username: creator.username || 'unknown',
          displayName: creator.full_name || creator.username || 'Unknown',
          avatarUrl: creator.avatar_url,
          verified: creator.verified ?? false,
        } : {
          id: data.user_id,
          username: 'unknown',
          displayName: 'Unknown User',
          avatarUrl: null,
          verified: false,
        },
        likeCount: likeCount,
        isLiked: liked,
        isSaved: saved,
        accuracyRating: ratingInfo.average,
        ratingCount: ratingInfo.count,
        userRating: userRatingValue,
      };

      return result;
    },
    // Opening a prompt from a grid already has its card data in the cache.
    // Show that straight away while the full details load behind it.
    placeholderData: () => {
      if (!id) return undefined;
      // Only borrow from lists cached for the same viewer. Their key ends with
      // the viewer id, and a list from another sign in state carries the wrong
      // like and save state.
      const viewer = user?.id ?? null;
      const lists = [
        ...queryClient.getQueriesData<PromptWithDetails[]>({ queryKey: ["prompts"] }),
        ...queryClient.getQueriesData<PromptWithDetails[]>({ queryKey: ["profile-prompts"] }),
      ].filter(([key]) => (key[key.length - 1] ?? null) === viewer);
      for (const [, list] of lists) {
        const match = Array.isArray(list) ? list.find((p) => p.id === id) : undefined;
        if (match) return match;
      }
      return undefined;
    },
    // Every fetch hands back a new object, so the local like, save and rating
    // state below re-syncs after each refetch, even if nothing changed.
    structuralSharing: false,
    enabled: !!id,
  });

  usePageMeta(
    prompt
      ? {
          title: promptPageTitle(prompt.title, prompt.toolUsed),
          description: promptPageDescription({
            title: prompt.title,
            aiTool: prompt.toolUsed,
            creatorName: prompt.creator?.displayName ?? "a Paro creator",
            tags: prompt.tags ?? [],
          }),
          canonical: promptUrl(prompt.id),
        }
      : // null means the prompt doesn't exist. A failed load stays undefined,
        // so a brief outage never tells Google to drop a real page.
        prompt === null
        ? NOT_FOUND_META
        : null
  );

  const likeMutation = useSocialMutation("like", user?.id, id);
  const saveMutation = useSocialMutation("save", user?.id, id);
  const isLiked = likeMutation.pending?.active ?? prompt?.isLiked ?? false;
  const isSaved = saveMutation.pending?.active ?? prompt?.isSaved ?? false;
  const likeCount = likeMutation.pending?.count ?? prompt?.likeCount ?? 0;
  const accuracyRating = prompt?.accuracyRating ?? null;
  const ratingCount = prompt?.ratingCount ?? 0;
  const userRating = prompt?.userRating ?? null;

  // Fetch recommended prompts based on matching tags
  const { data: recommendations } = useQuery({
    queryKey: ["recommendations", id, prompt?.tags, user?.id],
    queryFn: async () => {
      if (!prompt?.tags || prompt.tags.length === 0 || !id) return [];

      const { prompts: relatedPrompts, error: relatedError } = await getAllPrompts(RELATED_CANDIDATES);

      if (relatedError) {
        console.error('Error fetching related prompts:', relatedError);
      }

      const filteredRelated = rankRelatedPrompts({ id, tags: prompt.tags }, relatedPrompts, RELATED_COUNT);

      // Five queries for all of them, rather than requests from every card.
      const relatedIds = filteredRelated.map((p) => p.id);
      const [creators, likedIds, savedIds, likeCounts, ratings] = await Promise.all([
        getProfilesByIds(filteredRelated.map((p) => p.userId)),
        user ? getLikedPromptIds(user.id, relatedIds) : Promise.resolve(new Set<string>()),
        user ? getSavedPromptIds(user.id, relatedIds) : Promise.resolve(new Set<string>()),
        getLikeCounts(relatedIds),
        getPromptRatings(relatedIds),
      ]);

      const enrichedRelated = filteredRelated.map((p) => {
          const creator = creators.get(p.userId) ?? null;
          const liked = likedIds.has(p.id);
          const saved = savedIds.has(p.id);
          const rating = ratings.get(p.id);

          // Normalize to clean camelCase UI shape
          return {
            id: p.id,
            title: p.title,
            imageUrl: p.imageUrl,
            toolUsed: p.toolUsed,
            viewCount: p.viewCount || 0,
            copyCount: p.copyCount || 0,
            createdAt: p.createdAt || new Date().toISOString(),
            tags: p.tags || [],
            creator: creator ? {
              id: creator.id,
              username: creator.username ||'unknown',
              displayName: creator.full_name || creator.username || 'Unknown',
              avatarUrl: creator.avatar_url,
              verified: creator.verified ?? false,
            } : {
              id: p.userId,
              username: 'unknown',
              displayName: 'Unknown User',
              avatarUrl: null,
              verified: false,
            },
            likeCount: likeCounts.get(p.id) ?? 0,
            isLiked: liked,
            isSaved: saved,
            accuracyRating: rating?.average ?? null,
            ratingCount: rating?.count ?? 0
          };
      });

      return enrichedRelated;
    },
    enabled: !!prompt?.tags && prompt.tags.length > 0,
  });

  const focusRating = () => {
    const section = document.getElementById("accuracy-rating");
    section?.scrollIntoView({ block: "center" });
    section?.focus({ preventScroll: true });
    ratingInvitation.dismiss();
  };
  const loadedPromptId = prompt?.id;
  useEffect(() => {
    if (loadedPromptId && location.hash === "#accuracy-rating") {
      const section = document.getElementById("accuracy-rating");
      section?.scrollIntoView({ block: "center" });
      section?.focus({ preventScroll: true });
    }
  }, [loadedPromptId, location.hash]);

  const handleCopy = async () => {
    if (!prompt) return;

    if (!user) {
      setAuthModalOpen(true);
      return;
    }

    // Static import on purpose. Anything awaited before copyPromptText starts
    // the clipboard write can make Safari treat it as outside the tap.
    if (!(await copyPromptText(prompt.id))) {
      toast({
        title: "Couldn't copy the prompt",
        description: "Please try again.",
        variant: "destructive",
      });
      return;
    }
    setCopied(true);
    void ratingInvitation.afterCopy();

    await incrementCopyCount(prompt.id);
    // Pull the new count back so the displayed number actually moves
    queryClient.invalidateQueries({ queryKey: ["prompt", prompt.id] });

    setTimeout(() => setCopied(false), 2000);
    // On Android, now and then: the app offers to open the prompt's AI tool
    // after a copy, which the website can't.
    toast(
      takeCopyAppHint()
        ? {
            title: "Prompt copied to clipboard",
            description: "The Paro app offers to open the prompt's AI tool, like Gemini, right after you copy.",
            action: (
              <ToastAction altText="Get the Paro app" asChild>
                <a href={openInAppUrl(location.pathname, "copy")}>Get app</a>
              </ToastAction>
            ),
          }
        : { title: "Prompt copied to clipboard" },
    );
  };

  const handleLike = async () => {
    if (!user) {
      setAuthModalOpen(true);
      return;
    }

    if (!prompt) return;

    likeMutation.toggle(isLiked, likeCount);
  };

  const handleSave = async () => {
    if (!user) {
      setAuthModalOpen(true);
      return;
    }

    if (!prompt) return;

    saveMutation.toggle(isSaved);
  };

  const handleRate = async (rating: number) => {
    if (!user) {
      setAuthModalOpen(true);
      return;
    }

    if (!prompt || isSubmittingRating) return;

    setIsSubmittingRating(true);
    // Same race as handleLike.
    await queryClient.cancelQueries({ queryKey: ['prompt', id] });
    try {
      const { ratePrompt } = await import('@/services/supabase/ratings');
      const { ratingInfo, error } = await ratePrompt(user.id, prompt.id, rating);
      if (error) {
        console.error("Failed to submit rating:", error);
        toast({
          title: "Rating failed",
          description: "Could not save your rating. Please try again.",
          variant: "destructive",
        });
        return;
      }

      queryClient.setQueryData(["prompt", id, user.id], (current: typeof prompt) => current ? {
        ...current, userRating: rating, accuracyRating: ratingInfo.average, ratingCount: ratingInfo.count,
      } : current);
      ratingInvitation.dismiss();
      toast({
        title: "Rating recorded",
        description: `Thank you! You rated this prompt's accuracy ${rating} / 5 stars.`,
      });
      queryClient.invalidateQueries({ queryKey: ["prompt", id] });
      queryClient.invalidateQueries({ queryKey: ["prompts"] });
    } catch (err) {
      console.error("Failed to submit rating:", err);
      toast({
        title: "Rating failed",
        description: "Could not save your rating. Please try again.",
        variant: "destructive",
      });
    } finally {
      setIsSubmittingRating(false);
    }
  };

  if (isLoading) {
    return (
      <div className="min-h-screen min-h-[100dvh] bg-background">
        <Navbar />
        <main className="pt-14 sm:pt-16 lg:pt-20 px-4 sm:px-6 lg:px-8">
          <div className="max-w-[1400px] mx-auto flex flex-col lg:flex-row gap-4 sm:gap-6 items-start py-4">
            <Skeleton className="w-full lg:w-2/5 aspect-square rounded-xl" />
            <div className="w-full lg:w-3/5 space-y-3 sm:space-y-4">
              <Skeleton className="h-6 sm:h-8 w-3/4" />
              <Skeleton className="h-4 w-1/2" />
              <Skeleton className="h-16 sm:h-20 w-full" />
            </div>
          </div>
        </main>
      </div>
    );
  }

  if (isError && !prompt) {
    return (
      <div className="min-h-screen min-h-[100dvh] bg-background flex flex-col">
        <Navbar />
        <main className="flex-1 pt-14 sm:pt-16 lg:pt-20 px-4 sm:px-6 lg:px-8 py-12 sm:py-16">
          <QueryError
            resource="prompt"
            onRetry={() => {
              void refetch();
            }}
            retrying={isFetching}
          />
        </main>
        <Footer />
      </div>
    );
  }

  if (!prompt) {
    return (
      <div className="min-h-screen min-h-[100dvh] bg-background">
        <Navbar />
        <main className="pt-14 sm:pt-16 lg:pt-20 px-4 sm:px-6 lg:px-8 text-center py-12 sm:py-16">
          <h1 className="font-serif text-xl sm:text-2xl">Prompt not found</h1>
          <Link to="/" className="text-muted-foreground hover:text-foreground mt-4 inline-block text-sm">
            Return home
          </Link>
        </main>
      </div>
    );
  }

  return (
    <div className="min-h-screen min-h-[100dvh] bg-background flex flex-col">
      <Navbar />

      <main className="flex-1 pt-14 sm:pt-16 lg:pt-20">
        {/* Main content section - compact to show recommendations without scroll */}
        <section className="px-4 sm:px-6 lg:px-8 py-3 sm:py-4 lg:py-6">
          <div className="max-w-[1400px] mx-auto">
            {isError && (
              <QueryError
                resource="prompt"
                onRetry={() => {
                  void refetch();
                }}
                retrying={isFetching}
              />
            )}
            {/* Back button. A real history back when the visitor came from
                inside the app, so the feed returns to where they were
                scrolled. Linking to "/" opened the feed fresh, at the top.
                Opened straight from a shared link there is nothing to go back
                to, so it still goes home. */}
            <Link
              to="/"
              onClick={(e) => {
                const isPlainClick = e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey;
                const hasAppHistory = (window.history.state?.idx ?? 0) > 0;
                if (isPlainClick && hasAppHistory) {
                  e.preventDefault();
                  navigate(-1);
                }
              }}
              className="inline-flex items-center gap-1.5 sm:gap-2 text-muted-foreground hover:text-foreground transition-colors mb-3 sm:mb-4 text-sm"
            >
              <ArrowLeft className="h-3.5 sm:h-4 w-3.5 sm:w-4" />
              <span>Back</span>
            </Link>

            {/* Main content - side by side on desktop, stacked on mobile */}
            <div className="flex flex-col lg:flex-row gap-4 sm:gap-6 lg:gap-8 items-start">
              {/* Image - constrained height with responsive sizing */}
              <div className="w-full lg:w-2/5 flex items-start justify-center">
                <CardImage
                  full
                  imageUrl={prompt.imageUrl}
                  alt={prompt.title}
                  className="max-h-[40vh] sm:max-h-[35vh] lg:max-h-[50vh] w-auto max-w-full object-contain rounded-xl shadow-card"
                  loading="lazy"
                />
              </div>

              {/* Content - compact layout */}
              <div className="w-full lg:w-3/5 flex flex-col gap-2.5 sm:gap-3">
                {/* Title */}
                <h1 className="font-serif text-lg sm:text-xl lg:text-2xl leading-tight">
                  {prompt.title}
                </h1>

                {/* Creator */}
                <div className="flex items-center gap-2 sm:gap-3">
                  <Link to={`/profile/${prompt.creator.id}`}>
                    <Avatar className="h-6 w-6 sm:h-7 sm:w-7">
                      <AvatarImage src={prompt.creator.avatarUrl || ""} />
                      <AvatarFallback className="bg-secondary font-serif text-xs">
                        {prompt.creator.displayName.charAt(0).toUpperCase()}
                      </AvatarFallback>
                    </Avatar>
                  </Link>
                  <div>
                    <Link
                      to={`/profile/${prompt.creator.id}`}
                      className="flex items-center gap-1 text-sm font-medium hover:text-gold transition-colors"
                    >
                      {prompt.creator.displayName}
                      {prompt.creator.verified && <VerifiedBadge className="h-3.5 w-3.5" />}
                    </Link>
                    <p className="text-xs text-muted-foreground">@{prompt.creator.username}</p>
                  </div>
                </div>

                {/* Stats */}
                <div className="flex items-center gap-3 sm:gap-4 text-xs sm:text-sm text-muted-foreground flex-wrap">
                  <span className="flex items-center gap-1" title="Views">
                    <Eye className="h-3 sm:h-3.5 w-3 sm:w-3.5" />
                    <span className="tabular-nums">{(prompt.viewCount || 0).toLocaleString()}</span>
                  </span>
                  <span className="flex items-center gap-1" title="Copies">
                    <Copy className="h-3 sm:h-3.5 w-3 sm:w-3.5" />
                    <span className="tabular-nums">{prompt.copyCount.toLocaleString()}</span>
                  </span>
                  <span className="flex items-center gap-1" title="Likes">
                    <Heart className="h-3 sm:h-3.5 w-3 sm:w-3.5" />
                    <span className="tabular-nums">{likeCount.toLocaleString()}</span>
                  </span>
                  {ratingCount > 0 && accuracyRating !== null ? (
                    <span
                      className="flex items-center gap-1 text-gold font-medium"
                      title={`Prompt Accuracy: ${accuracyRating.toFixed(1)} / 5.0 (${ratingCount} rating${ratingCount === 1 ? '' : 's'})`}
                    >
                      <Star className="h-3 sm:h-3.5 w-3 sm:w-3.5 fill-gold text-gold" />
                      <span className="tabular-nums">{accuracyRating.toFixed(1)}</span>
                      <span className="text-muted-foreground text-xs">({ratingCount})</span>
                    </span>
                  ) : (
                    <span
                      className="flex items-center gap-1 text-muted-foreground"
                      title="Not yet rated"
                    >
                      <Star className="h-3 sm:h-3.5 w-3 sm:w-3.5 text-muted-foreground/50" />
                      <span className="text-xs">Not rated</span>
                    </span>
                  )}
                  <span className="text-xs px-2 py-0.5 bg-secondary rounded-sm">
                    {prompt.toolUsed}
                  </span>
                </div>

                {/* Actions - Responsive button sizes */}
                <div className="flex items-center gap-2 sm:gap-3 flex-wrap">
                  <Button
                    onClick={handleCopy}
                    size="default"
                    className={cn(
                      "gap-1.5 sm:gap-2 text-sm transition-colors",
                      copied && "bg-success hover:bg-success text-success-foreground hover:text-success-foreground"
                    )}
                  >
                    {copied ? (
                      <>
                        <Check className="h-3.5 sm:h-4 w-3.5 sm:w-4" />
                        <span className="hidden xs:inline">Copied</span>
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 sm:h-4 w-3.5 sm:w-4" />
                        <span className="hidden xs:inline">Copy Prompt</span>
                        <span className="xs:hidden">Copy</span>
                      </>
                    )}
                  </Button>

                  <Button
                    variant="outline"
                    size="default"
                    onClick={handleLike}
                    className={cn("p-2 sm:px-3", isLiked && "border-destructive/50")}
                    aria-label={isLiked ? "Unlike" : "Like"}
                  >
                    <Heart
                      className={cn(
                        "h-4 w-4",
                        isLiked && "fill-destructive text-destructive"
                      )}
                    />
                  </Button>

                  <Button
                    variant="outline"
                    size="default"
                    onClick={handleSave}
                    className={cn("p-2 sm:px-3", isSaved && "border-gold/50")}
                    aria-label={isSaved ? "Unsave" : "Save"}
                  >
                    <Bookmark
                      className={cn("h-4 w-4", isSaved && "fill-gold text-gold")}
                    />
                  </Button>

                  <Button
                    variant="outline"
                    size="default"
                    onClick={() => setShareOpen(true)}
                    className="p-2 sm:px-3"
                    aria-label="Share prompt"
                  >
                    <Share2 className="h-4 w-4" />
                  </Button>
                </div>

                {ratingInvitation.visible && <RatingInvitation onRate={focusRating} onDismiss={ratingInvitation.dismiss} />}

                {/* Accuracy Rating Interactive Widget */}
                <div id="accuracy-rating" tabIndex={-1} className="rounded-xl border border-border/80 bg-secondary/30 p-3 sm:p-3.5 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <div className="p-1.5 rounded-full bg-gold/10 text-gold border border-gold/20 flex-shrink-0">
                        <Star className="h-3.5 w-3.5 sm:h-4 sm:w-4 fill-gold text-gold" />
                      </div>
                      <div>
                        <h4 className="text-xs sm:text-sm font-semibold leading-none text-foreground">Prompt Accuracy Rating</h4>
                        <p className="text-xs text-muted-foreground mt-0.5">
                          How consistently this prompt delivers the expected result
                        </p>
                      </div>
                    </div>
                    <div className="text-right flex-shrink-0">
                      {ratingCount > 0 && accuracyRating !== null ? (
                        <>
                          <div className="text-sm sm:text-base font-bold tabular-nums text-gold flex items-center gap-1 justify-end">
                            <Star className="h-3.5 w-3.5 fill-gold text-gold" />
                            <span>{accuracyRating.toFixed(1)}</span>
                            <span className="text-xs text-muted-foreground font-normal">/ 5.0</span>
                          </div>
                          <div className="text-xs text-muted-foreground">
                            {ratingCount} {ratingCount === 1 ? 'rating' : 'ratings'}
                          </div>
                        </>
                      ) : (
                        <>
                          <div className="text-xs sm:text-sm font-medium text-muted-foreground flex items-center gap-1 justify-end">
                            <span>Not yet rated</span>
                          </div>
                          <div className="text-xs text-muted-foreground">
                            Be the first to rate
                          </div>
                        </>
                      )}
                    </div>
                  </div>

                  {/* Interactive Star Selection. Not on your own prompt: the
                      database refuses a rating from its creator. */}
                  {user?.id !== prompt.creator.id && (
                  <div className="pt-2 flex items-center justify-between border-t border-border/40 flex-wrap gap-2">
                    <div className="text-xs text-muted-foreground">
                      {userRating ? (
                        <span>Your rating: <strong className="text-foreground font-medium">{userRating} / 5</strong></span>
                      ) : (
                        <span>Rate consistency:</span>
                      )}
                    </div>
                    <div className="flex items-center gap-1" onMouseLeave={() => setHoverRating(null)}>
                      {[1, 2, 3, 4, 5].map((star) => {
                        const isFilled = (hoverRating !== null ? hoverRating >= star : (userRating ?? 0) >= star);
                        return (
                          <button
                            key={star}
                            type="button"
                            onClick={() => handleRate(star)}
                            onMouseEnter={() => setHoverRating(star)}
                            disabled={isSubmittingRating}
                            aria-label={`Rate ${star} star${star === 1 ? '' : 's'}`}
                            title={`Rate ${star} out of 5`}
                            className="p-1 hover:scale-110 active:scale-95 transition-transform cursor-pointer disabled:opacity-50"
                          >
                            <Star
                              className={cn(
                                "h-4 w-4 transition-colors",
                                isFilled ? "fill-gold text-gold" : "text-muted-foreground/40 hover:text-gold"
                              )}
                            />
                          </button>
                        );
                      })}
                    </div>
                  </div>
                  )}
                </div>

                {/* Tags */}
                {prompt.tags.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 sm:gap-2">
                    {prompt.tags.map((tag: string) => (
                      <Link
                        key={tag}
                        to={tagHref(tag)}
                        className="px-2 py-0.5 text-xs bg-secondary text-secondary-foreground rounded-sm hover:bg-secondary/80 transition-colors"
                      >
                        {tag}
                      </Link>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        </section>

        {/* Recommended Prompts - Immediately visible */}
        {recommendations && recommendations.length > 0 && (
          <section className="border-t border-border py-4 sm:py-6 lg:py-8 mt-2 sm:mt-4">
            <div className="px-4 sm:px-5 lg:px-6 xl:px-8">
              <div className="max-w-[1400px] mx-auto">
                <h2 className="font-serif text-lg sm:text-xl mb-3 sm:mb-4">More like this</h2>

                {/* A grid, not .masonry-grid: CSS columns bunch a short list to the
                    left. Sized like feed cards. Four columns would leave an
                    uneven second row, so they only show the first four. */}
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-6 gap-3 lg:gap-6 items-start md:[&>*:nth-child(n+5)]:hidden xl:[&>*:nth-child(n+5)]:block">
                  {recommendations.map((rec) => (
                    <PromptCard
                      key={rec.id}
                      id={rec.id}
                      title={rec.title}
                      imageUrl={rec.imageUrl}
                      toolUsed={rec.toolUsed}
                      viewCount={rec.viewCount}
                      copyCount={rec.copyCount}
                      likeCount={rec.likeCount}
                      accuracyRating={rec.accuracyRating}
                      ratingCount={rec.ratingCount}
                      creator={rec.creator}
                      tags={rec.tags}
                      isLiked={rec.isLiked}
                      isSaved={rec.isSaved}
                      onLoginRequired={() => setAuthModalOpen(true)}
                    />
                  ))}
                </div>
              </div>
            </div>
          </section>
        )}
      </main>

      <Footer />

      <AuthModal
        open={authModalOpen}
        onOpenChange={setAuthModalOpen}
        defaultMode="action"
      />

      {prompt && (
        <SharePromptDialog
          open={shareOpen}
          onOpenChange={setShareOpen}
          promptId={prompt.id}
          title={prompt.title}
          imageUrl={prompt.imageUrl}
        />
      )}
    </div>
  );
}
