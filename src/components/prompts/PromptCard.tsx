import { useSocialMutation } from "@/hooks/useSocialMutation";
import { CardImage } from "./CardImage";
import { copyPromptText } from "@/lib/copyPromptText";
import { RatingInvitation } from "@/components/prompts/RatingInvitation";
import { useCopyRatingInvitation } from "@/hooks/useCopyRatingInvitation";
import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Eye, Copy, Heart, Bookmark, Check, Pencil, Trash2, Share2, MoreHorizontal, Link as LinkIcon, UserCircle, Flag, MoreVertical, Star, Sparkles } from "lucide-react";
import { cn } from "@/lib/utils";
import { useAuth } from "@/hooks/useAuth";
import { useToast } from "@/hooks/use-toast";
import { usePromptShare } from "@/hooks/usePromptShare";
import { SharePromptDialog } from "@/components/prompts/SharePromptDialog";
import { ReportPromptDialog } from "@/components/prompts/ReportPromptDialog";
import { AiToolBadge } from "@/components/prompts/AiToolBadge";
import { useQueryClient } from "@tanstack/react-query";
import { VerifiedBadge } from "@/components/VerifiedBadge";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Drawer,
  DrawerClose,
  DrawerContent,
  DrawerDescription,
  DrawerTitle,
  DrawerTrigger,
} from "@/components/ui/drawer";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

interface PromptCardProps {
  id: string;
  title: string;
  imageUrl: string;
  toolUsed: string;
  viewCount?: number | null;
  copyCount?: number | null;
  likeCount?: number | null;
  accuracyRating?: number | null;
  ratingCount?: number | null;
  creator: {
    id: string;
    username: string;
    displayName: string;
    avatarUrl: string | null;
    verified?: boolean;
  };
  tags: string[];
  isLiked?: boolean;
  isSaved?: boolean;
  onLikeChange?: () => void;
  onSaveChange?: () => void;
  showEditButton?: boolean;
  onEditClick?: () => void;
  onLoginRequired?: () => void;
  onDelete?: () => void;
  /**
   * Set on the handful of cards that are visible without scrolling.
   *
   * Every feed image was lazy loaded, including whichever one happens to be
   * the largest contentful paint. A lazy image is not fetched until layout has
   * run and decided it is near the viewport, which pushed LCP to 7.3s on
   * mobile while the server was answering in 30ms. Above the fold, lazy
   * loading is pure delay.
   */
  priority?: boolean;
}

export function PromptCard({
  id,
  title,
  imageUrl,
  toolUsed,
  viewCount,
  copyCount,
  likeCount,
  accuracyRating,
  ratingCount,
  creator,
  tags,
  isLiked = false,
  isSaved = false,
  onLikeChange,
  onSaveChange,
  showEditButton = false,
  onEditClick,
  onLoginRequired,
  onDelete,
  priority = false,
}: PromptCardProps) {
  const hasRatings = typeof ratingCount === "number" && ratingCount > 0 && typeof accuracyRating === "number";
  const [copied, setCopied] = useState(false);
  const [showDeleteDialog, setShowDeleteDialog] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const { user, profile } = useAuth();
  const navigate = useNavigate();
  const ratingInvitation = useCopyRatingInvitation(id, user?.id);
  const likeMutation = useSocialMutation("like", user?.id, id, onLikeChange);
  const saveMutation = useSocialMutation("save", user?.id, id, onSaveChange);
  const localLiked = likeMutation.pending?.active ?? isLiked;
  const localSaved = saveMutation.pending?.active ?? isSaved;
  const localLikeCount = likeMutation.pending?.count ?? likeCount ?? 0;
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const { copyPromptLink } = usePromptShare();

  // Only the creator can delete; everyone else gets Report in that slot.
  const isOwner = !!user && !!profile && profile.id === creator.id;

  // Every action that needs an account opens the sign in dialog when the page
  // provides one. The toast is only a fallback for a card rendered without it.
  const askToSignIn = (action: string) => {
    if (onLoginRequired) {
      onLoginRequired();
      return;
    }
    toast({ title: "Sign in required", description: `Please sign in to ${action}` });
  };

  const openRating = () => {
    if (!user) {
      if (onLoginRequired) onLoginRequired();
      else toast({ title: "Sign in required", description: "Please sign in to rate prompts" });
      return;
    }
    navigate(`/prompt/${id}#accuracy-rating`);
  };

  const handleCopy = async (e?: React.MouseEvent) => {
    e?.preventDefault();
    e?.stopPropagation();

    if (!user) {
      askToSignIn("copy prompts");
      return;
    }

    // Static import on purpose. Anything awaited before copyPromptText starts
    // the clipboard write can make Safari treat it as outside the tap.
    if (!(await copyPromptText(id))) {
      toast({
        title: "Couldn't copy the prompt",
        description: "Please try again.",
        variant: "destructive",
      });
      return;
    }
    setCopied(true);
    void ratingInvitation.afterCopy();

    // Increment copy count in Supabase
    const { incrementCopyCount } = await import('@/services/supabase/prompts');
    await incrementCopyCount(id);

    setTimeout(() => setCopied(false), 2000);
  };

  const handleLike = async (e?: React.MouseEvent) => {
    e?.preventDefault();
    e?.stopPropagation();

    if (!user) {
      askToSignIn("like prompts");
      return;
    }

    likeMutation.toggle(localLiked, localLikeCount);
  };

  const handleSave = async (e?: React.MouseEvent) => {
    e?.preventDefault();
    e?.stopPropagation();

    if (!user) {
      askToSignIn("save prompts");
      return;
    }

    saveMutation.toggle(localSaved);
  };

  const handleCopyLink = async (e?: React.MouseEvent) => {
    e?.preventDefault();
    e?.stopPropagation();
    await copyPromptLink(id);
  };

  const handleShare = (e?: React.MouseEvent) => {
    e?.preventDefault();
    e?.stopPropagation();
    setShareOpen(true);
  };

  const handleDelete = async () => {
    if (!user) return;
    if (!profile || profile.id !== creator.id) return;

    setIsDeleting(true);

    try {
      // Deletes the row and its stored image together.
      const { deletePrompt } = await import('@/services/supabase/prompts');
      const { error } = await deletePrompt(id, user.id);

      if (error) {
        throw new Error(error.message);
      }

      // Invalidate queries to refresh data
      queryClient.invalidateQueries({ queryKey: ['prompts'] });
      queryClient.invalidateQueries({ queryKey: ['profile-prompts', profile.id] });

      toast({ title: "Prompt deleted" });

      // Call parent callback
      onDelete?.();
    } catch (error) {
      console.error("Delete error:", error);
      toast({
        title: "Delete failed",
        description: error instanceof Error ? error.message : "Unknown error",
        variant: "destructive",
      });
    } finally {
      setIsDeleting(false);
      setShowDeleteDialog(false);
    }
  };

  return (
    <article className="group masonry-item">
      <div className="relative overflow-hidden rounded-xl bg-card hover-lift">
        {/* Image */}
        <Link to={`/prompt/${id}`} className="block">
          <div className="relative aspect-auto">
            <CardImage
              imageUrl={imageUrl}
              alt={title}
              className="w-full h-auto object-cover transition-transform duration-medium group-hover:scale-[1.02]"
              loading={priority ? "eager" : "lazy"}
            />

            {/* Overlay on hover */}
            <div className="absolute inset-0 bg-foreground/0 group-hover:bg-foreground/10 transition-colors duration-medium pointer-events-none" />
          </div>
        </Link>

        {/* Mobile three-dot menu trigger - top RIGHT, inside image */}
        <div
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
          }}
          className="absolute top-2 sm:top-3 right-2 sm:right-3 md:hidden z-30 pointer-events-auto"
        >
          <Drawer open={mobileMenuOpen} onOpenChange={setMobileMenuOpen} dismissible={true}>
            <DrawerTrigger asChild>
              <button
                className="p-1.5 rounded-full bg-background/80 hover:bg-background/90 text-foreground backdrop-blur-sm border border-border/50 shadow-sm transition-colors touch-target flex items-center justify-center"
                aria-label="More options"
              >
                <MoreVertical className="h-4 w-4" />
              </button>
            </DrawerTrigger>
          
          <DrawerContent className="px-4 pb-8">
            {/* Accessibility - Hidden title and description for screen readers */}
            <DrawerTitle className="sr-only">Post options</DrawerTitle>
            <DrawerDescription className="sr-only">Actions for this prompt</DrawerDescription>
            
            {/* Primary Actions - Circular Buttons */}
            <div className="grid grid-cols-5 gap-2 sm:gap-4 py-6 text-center">
              {/* Copy Prompt Button */}
              <button
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  handleCopy();
                  setTimeout(() => setMobileMenuOpen(false), 250);
                }}
                className="flex flex-col items-center gap-1.5 min-w-0"
              >
                <div
                  className={cn(
                    "w-12 h-12 rounded-full flex items-center justify-center border-2 transition-colors",
                    copied ? "bg-gold/20 border-gold" : "bg-secondary border-border"
                  )}
                >
                  {copied ? (
                    <Check className="h-5 w-5 text-gold" />
                  ) : (
                    <Copy className="h-5 w-5 text-foreground" />
                  )}
                </div>
                <span className="text-xs font-medium text-foreground truncate w-full">
                  {copied ? "Copied" : "Copy"}
                </span>
              </button>

              {/* Like Button */}
              <button
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  handleLike();
                }}
                className="flex flex-col items-center gap-1.5 min-w-0"
              >
                <div
                  className={cn(
                    "w-12 h-12 rounded-full flex items-center justify-center border-2 transition-colors",
                    localLiked ? "bg-destructive/10 border-destructive/50" : "bg-secondary border-border"
                  )}
                >
                  <Heart
                    className={cn(
                      "h-5 w-5 text-foreground",
                      localLiked && "fill-destructive text-destructive"
                    )}
                  />
                </div>
                <span className="text-xs font-medium text-foreground truncate w-full">
                  {localLiked ? "Unlike" : "Like"}
                </span>
              </button>

              {/* Save Button */}
              <button
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  handleSave(e);
                }}
                className="flex flex-col items-center gap-1.5 min-w-0"
              >
                <div
                  className={cn(
                    "w-12 h-12 rounded-full flex items-center justify-center border-2 transition-colors",
                    localSaved 
                      ? "bg-gold/20 border-gold" 
                      : "bg-secondary border-border"
                  )}
                >
                  <Bookmark
                    className={cn(
                      "h-5 w-5 text-foreground",
                      localSaved && "fill-gold text-gold"
                    )}
                  />
                </div>
                <span className="text-xs font-medium text-foreground truncate w-full">
                  {localSaved ? "Unsave" : "Save"}
                </span>
              </button>

              {/* Share Button - one drawer closes before the other opens */}
              <button
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  setMobileMenuOpen(false);
                  setTimeout(() => setShareOpen(true), 250);
                }}
                className="flex flex-col items-center gap-1.5 min-w-0"
              >
                <div className="w-12 h-12 rounded-full bg-secondary border-2 border-border flex items-center justify-center transition-colors">
                  <Share2 className="h-5 w-5 text-foreground" />
                </div>
                <span className="text-xs font-medium text-foreground truncate w-full">Share</span>
              </button>

              {/* Copy Link Button */}
              <button
                onClick={(e) => {
                  handleCopyLink(e);
                  setMobileMenuOpen(false);
                }}
                className="flex flex-col items-center gap-1.5 min-w-0"
              >
                <div className="w-12 h-12 rounded-full bg-secondary border-2 border-border flex items-center justify-center transition-colors">
                  <LinkIcon className="h-5 w-5 text-foreground" />
                </div>
                <span className="text-xs font-medium text-foreground truncate w-full">Link</span>
              </button>
            </div>

            {/* Separator */}
            <div className="border-t border-border my-2" />

            {/* Secondary Actions - List Items */}
            <div className="flex flex-col gap-1">
              {/* Edit for owner on profile */}
              {showEditButton && onEditClick && (
                <button
                  onClick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setMobileMenuOpen(false);
                    onEditClick();
                  }}
                  className="flex items-center gap-3 px-4 py-3 hover:bg-secondary rounded-sm transition-colors text-left"
                >
                  <Pencil className="h-5 w-5 text-foreground" />
                  <span className="text-sm font-medium text-foreground">Edit Prompt</span>
                </button>
              )}

              {/* View Profile */}
              <DrawerClose asChild>
                <Link
                  to={`/profile/${creator.id}`}
                  className="flex items-center gap-3 px-4 py-3 hover:bg-secondary rounded-sm transition-colors"
                >
                  <UserCircle className="h-5 w-5 text-foreground" />
                  <span className="text-sm font-medium text-foreground">View Profile</span>
                </Link>
              </DrawerClose>

              {/* Delete for the owner, Report for everyone else */}
              {isOwner ? (
                <button
                  onClick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setMobileMenuOpen(false);
                    setTimeout(() => setShowDeleteDialog(true), 250);
                  }}
                  className="flex items-center gap-3 px-4 py-3 hover:bg-secondary rounded-sm transition-colors text-left"
                >
                  <Trash2 className="h-5 w-5 text-destructive" />
                  <span className="text-sm font-medium text-destructive">Delete</span>
                </button>
              ) : (
                <button
                  onClick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setMobileMenuOpen(false);
                    if (!user) {
                      onLoginRequired?.();
                      return;
                    }
                    setTimeout(() => setReportOpen(true), 250);
                  }}
                  className="flex items-center gap-3 px-4 py-3 hover:bg-secondary rounded-sm transition-colors text-left"
                >
                  <Flag className="h-5 w-5 text-destructive" />
                  <span className="text-sm font-medium text-destructive">Report</span>
                </button>
              )}

              {/* AI Tool Info */}
              <div className="flex items-center gap-3 px-4 py-2.5 text-xs text-muted-foreground border-t border-border/50 mt-1">
                <Sparkles className="h-4 w-4 text-gold flex-shrink-0" />
                <span>AI Tool: <strong className="text-foreground font-medium">{toolUsed}</strong></span>
              </div>
            </div>
          </DrawerContent>
        </Drawer>
        </div>

        {/* Copy button - top LEFT on all devices, visible on hover for desktop, always visible on touch */}
        <button
          onClick={handleCopy}
          className={cn(
            "absolute top-2 sm:top-3 left-2 sm:left-3 p-1.5 sm:p-2 rounded-full bg-background shadow-soft transition-all duration-200 touch-target flex items-center justify-center",
            "opacity-100 md:opacity-0 md:group-hover:opacity-100 md:focus-visible:opacity-100 [@media(hover:none)]:!opacity-100",
            copied && "bg-success text-success-foreground"
          )}
          title="Copy prompt"
          aria-label={copied ? "Copied" : "Copy prompt"}
        >
          {copied ? (
            <Check className="h-3.5 sm:h-4 w-3.5 sm:w-4" />
          ) : (
            <Copy className="h-3.5 sm:h-4 w-3.5 sm:w-4" />
          )}
        </button>

        {/* Like & Save - top RIGHT on tablet/desktop, visible on hover, always visible on touch */}
        <div className="absolute top-2 sm:top-3 right-2 sm:right-3 hidden md:flex gap-1.5 sm:gap-2 opacity-0 group-hover:opacity-100 focus-within:opacity-100 [@media(hover:none)]:!opacity-100 transition-opacity duration-medium">
          <button
            onClick={handleLike}
            className="p-1.5 sm:p-2 rounded-full bg-background shadow-soft transition-all duration-200 touch-target flex items-center justify-center"
            title={localLiked ? "Unlike" : "Like"}
            aria-label={localLiked ? "Unlike" : "Like"}
          >
            <Heart
              className={cn(
                "h-3.5 sm:h-4 w-3.5 sm:w-4 transition-colors",
                localLiked && "fill-destructive text-destructive"
              )}
            />
          </button>

          <button
            onClick={handleSave}
            className="p-1.5 sm:p-2 rounded-full bg-background shadow-soft transition-all duration-200 touch-target flex items-center justify-center"
            title={localSaved ? "Unsave" : "Save"}
            aria-label={localSaved ? "Unsave" : "Save"}
          >
            <Bookmark
              className={cn(
                "h-3.5 sm:h-4 w-3.5 sm:w-4 transition-colors",
                localSaved && "fill-gold text-gold"
              )}
            />
          </button>
        </div>

        {/* Share button - bottom RIGHT on tablet/desktop, visible on hover, always visible on touch, stacked over watermark */}
        <button
          onClick={handleShare}
          className="absolute bottom-2 sm:bottom-3 right-2 sm:right-3 hidden md:flex p-1.5 sm:p-2 rounded-full bg-background shadow-soft transition-all duration-200 opacity-0 group-hover:opacity-100 focus-visible:opacity-100 [@media(hover:none)]:!opacity-100 z-10 items-center justify-center"
          title="Share"
          aria-label="Share prompt"
        >
          <Share2 className="h-3.5 sm:h-4 w-3.5 sm:w-4" />
        </button>

        {/* Edit button - bottom right of image, for creator's own profile */}
        {showEditButton && onEditClick && (
          <button
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              onEditClick();
            }}
            className="absolute bottom-2 sm:bottom-3 right-2 sm:right-3 md:right-16 p-1.5 sm:p-2 rounded-full bg-gold text-foreground opacity-100 md:opacity-0 md:group-hover:opacity-100 md:focus-visible:opacity-100 [@media(hover:none)]:!opacity-100 transition-opacity z-10 flex items-center justify-center"
            title="Edit prompt"
            aria-label="Edit prompt"
          >
            <Pencil className="h-3.5 sm:h-4 w-3.5 sm:w-4" />
          </button>
        )}

        {/* Deleting lives in the menus below — on the image it sat on top of
            the share button, and a one-tap destructive action next to a
            hover-revealed one is asking for an accident. */}
      </div>

      {/* Content */}
      <div className="pt-2 sm:pt-3 pb-1">
        <div className="flex items-start justify-between gap-2">
          <Link to={`/prompt/${id}`} className="flex-1 min-w-0">
            <h3 className="font-serif text-base sm:text-lg leading-tight group-hover:text-gold transition-colors duration-medium text-truncate-2">
              {title}
            </h3>
          </Link>

          {/* Three-dot menu - Desktop / Tablet */}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                }}
                className="hidden md:flex items-center justify-center p-1 hover:bg-secondary rounded-sm transition-colors cursor-pointer touch-target"
                aria-label="More options"
              >
                <MoreHorizontal className="h-5 w-5 text-foreground" />
              </button>
            </DropdownMenuTrigger>
            
            <DropdownMenuContent align="end" className="w-48">
              {/* No preventDefault on items that open a dialog: Radix keeps the
                  menu open when the click is default prevented, which leaves
                  it behind the dialog and loses focus when the dialog closes.
                  The handlers are called without the event for that reason. */}
              <DropdownMenuItem onClick={() => void handleCopy()}>
                {copied ? <Check className="h-4 w-4 mr-2 text-gold" /> : <Copy className="h-4 w-4 mr-2" />}
                {copied ? "Copied Prompt" : "Copy Prompt"}
              </DropdownMenuItem>

              <DropdownMenuItem onClick={() => void handleLike()}>
                <Heart className={cn("h-4 w-4 mr-2", localLiked && "fill-destructive text-destructive")} />
                {localLiked ? "Unlike" : "Like"}
              </DropdownMenuItem>

              <DropdownMenuItem
                onClick={(e) => {
                  e.stopPropagation();
                  void handleSave();
                }}
              >
                <Bookmark className={cn("h-4 w-4 mr-2", localSaved && "fill-gold text-gold")} />
                {localSaved ? "Unsave" : "Save"}
              </DropdownMenuItem>

              <DropdownMenuItem onClick={() => handleShare()}>
                <Share2 className="h-4 w-4 mr-2" />
                Share
              </DropdownMenuItem>

              <DropdownMenuItem onClick={() => void handleCopyLink()}>
                <LinkIcon className="h-4 w-4 mr-2" />
                Copy Link
              </DropdownMenuItem>
              
              {showEditButton && onEditClick && (
                <DropdownMenuItem
                  onClick={(e) => {
                    e.stopPropagation();
                    onEditClick();
                  }}
                >
                  <Pencil className="h-4 w-4 mr-2" />
                  Edit Prompt
                </DropdownMenuItem>
              )}

              <DropdownMenuItem asChild>
                <Link to={`/profile/${creator.id}`} className="flex items-center cursor-pointer">
                  <UserCircle className="h-4 w-4 mr-2" />
                  View Profile
                </Link>
              </DropdownMenuItem>
              
              <DropdownMenuSeparator />

              {isOwner ? (
                <DropdownMenuItem
                  onClick={(e) => {
                    e.stopPropagation();
                    setShowDeleteDialog(true);
                  }}
                  className="text-destructive focus:text-destructive"
                >
                  <Trash2 className="h-4 w-4 mr-2" />
                  Delete
                </DropdownMenuItem>
              ) : (
                <DropdownMenuItem
                  onClick={(e) => {
                    e.stopPropagation();
                    if (!user) {
                      askToSignIn("report prompts");
                      return;
                    }
                    setReportOpen(true);
                  }}
                  className="text-destructive focus:text-destructive"
                >
                  <Flag className="h-4 w-4 mr-2" />
                  Report
                </DropdownMenuItem>
              )}

              <DropdownMenuSeparator />
              <div className="px-2 py-1.5 text-xs text-muted-foreground flex items-center gap-1.5">
                <Sparkles className="h-3.5 w-3.5 text-gold flex-shrink-0" />
                <span>Tool: <strong className="text-foreground font-medium">{toolUsed}</strong></span>
              </div>
            </DropdownMenuContent>
          </DropdownMenu>

          {/* Like & Share buttons - visible on mobile only, next to title */}
          <div className="flex md:hidden gap-1 sm:gap-1.5 flex-shrink-0">
            <button
              onClick={handleLike}
              className={cn(
                "p-1 sm:p-1.5 rounded-full bg-secondary transition-all duration-200 touch-target flex items-center justify-center",
                localLiked && "bg-destructive/10"
              )}
              title={localLiked ? "Unlike" : "Like"}
              aria-label={localLiked ? "Unlike" : "Like"}
            >
              <Heart
                className={cn(
                  "h-3.5 sm:h-4 w-3.5 sm:w-4 transition-colors",
                  localLiked && "fill-destructive text-destructive"
                )}
              />
            </button>

            <button
              onClick={handleShare}
              className="p-1 sm:p-1.5 rounded-full bg-secondary transition-all duration-200 touch-target flex items-center justify-center"
              title="Share"
              aria-label="Share prompt"
            >
              <Share2 className="h-3.5 sm:h-4 w-3.5 sm:w-4" />
            </button>
          </div>
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2 text-xs sm:text-sm text-muted-foreground mt-1">
          {/* The creator name takes the room the tool name no longer needs; the
              badge is short and fixed, so it never squeezes the name to an
              initial the way the full tool string did. */}
          <Link
            to={`/profile/${creator.id}`}
            className="flex items-center gap-1 hover:text-foreground transition-colors min-w-0 flex-1"
          >
            <span className="truncate">{creator.displayName}</span>
            {creator.verified && <VerifiedBadge className="h-3.5 w-3.5 flex-shrink-0" />}
          </Link>
          <span className="text-border flex-shrink-0">•</span>
          <AiToolBadge tool={toolUsed} className="flex-shrink-0 max-w-[60%]" />
        </div>

        {/* Stats */}
        <div className="flex items-center gap-3 sm:gap-4 mt-1.5 sm:mt-2 text-xs text-muted-foreground">
          <span className="flex items-center gap-0.5 sm:gap-1" title="Views">
            <Eye className="h-3 w-3" />
            <span className="tabular-nums">{(viewCount ?? 0).toLocaleString()}</span>
          </span>
          <span className="flex items-center gap-0.5 sm:gap-1" title="Copies">
            <Copy className="h-3 w-3" />
            <span className="tabular-nums">{(copyCount ?? 0).toLocaleString()}</span>
          </span>
          <span className="flex items-center gap-0.5 sm:gap-1" title="Likes">
            <Heart className="h-3 w-3" />
            <span className="tabular-nums">{(localLikeCount ?? 0).toLocaleString()}</span>
          </span>
          {hasRatings ? (
            <button type="button" onClick={openRating}
              className="flex items-center gap-0.5 sm:gap-1 text-gold font-medium"
              title={`Prompt Accuracy: ${accuracyRating.toFixed(1)} / 5.0 (${ratingCount} rating${ratingCount === 1 ? '' : 's'})`}
              aria-label={`Prompt Accuracy: ${accuracyRating.toFixed(1)} out of 5 stars`}
            >
              <Star className="h-3 w-3 fill-gold text-gold" />
              <span className="tabular-nums">{accuracyRating.toFixed(1)}</span>
            </button>
          ) : (
            <button type="button" onClick={openRating}
              className="flex items-center gap-0.5 sm:gap-1 text-muted-foreground"
              title="Not yet rated"
              aria-label="Not yet rated"
            >
              <Star className="h-3 w-3 text-muted-foreground/50" />
              <span className="text-xs">Not rated</span>
            </button>
          )}
        </div>
        {ratingInvitation.visible && <RatingInvitation onRate={() => {
          ratingInvitation.dismiss();
          openRating();
        }} onDismiss={ratingInvitation.dismiss} />}
      </div>

      <SharePromptDialog
        open={shareOpen}
        onOpenChange={setShareOpen}
        promptId={id}
        title={title}
        imageUrl={imageUrl}
      />

      <ReportPromptDialog
        open={reportOpen}
        onOpenChange={setReportOpen}
        promptId={id}
        promptTitle={title}
      />

      {/* Delete Confirmation Dialog */}
      <Dialog
        open={showDeleteDialog}
        onOpenChange={(open) => !isDeleting && setShowDeleteDialog(open)}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Delete Prompt?</DialogTitle>
            <DialogDescription>
              This will permanently delete this prompt and its image. This cannot be undone.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2 sm:gap-0">
            <Button
              variant="outline"
              onClick={() => setShowDeleteDialog(false)}
              disabled={isDeleting}
            >
              Cancel
            </Button>
            <Button
              variant="destructive"
              onClick={handleDelete}
              disabled={isDeleting}
            >
              {isDeleting ? "Deleting..." : "Delete"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </article>
  );
}
