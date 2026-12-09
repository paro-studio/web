import { useState } from "react";
import { useLocation } from "react-router-dom";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { appBarHidden, hideAppBar, isAndroid, isAppPage, openInAppUrl } from "@/lib/androidApp";

/**
 * A bar along the bottom of the screen for Android visitors, pointing them to
 * the Paro app. On a prompt or profile page it opens that page in the app.
 * Nobody else sees it, and closing it hides it for 30 days.
 */
export function AppBar() {
  const { pathname } = useLocation();
  const [hidden, setHidden] = useState(() => !isAndroid() || appBarHidden());

  if (hidden) return null;

  const onAppPage = isAppPage(pathname);

  return (
    <>
      {/* Takes the bar's height at the end of the page, so the footer can
          scroll clear of it instead of ending up underneath. */}
      <div aria-hidden className="h-16" />
      <aside
        aria-label="Paro Android app"
        className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-background/95 backdrop-blur-sm pb-[env(safe-area-inset-bottom)]"
      >
        <div className="flex h-16 items-center gap-3 px-4">
          <img src="/apple-touch-icon.png" alt="" className="h-10 w-10 flex-shrink-0 rounded-xl" />
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium text-foreground">Paro for Android</p>
            <p className="truncate text-xs text-muted-foreground">
              {onAppPage ? "See this in the app" : "Notifications, and faster copying"}
            </p>
          </div>
          <Button asChild size="sm" className="flex-shrink-0">
            <a href={openInAppUrl(pathname, "app_bar")}>{onAppPage ? "Open" : "Get"}</a>
          </Button>
          <button
            type="button"
            aria-label="Close"
            onClick={() => {
              hideAppBar();
              setHidden(true);
            }}
            className="-mr-2 flex-shrink-0 rounded-full p-2 text-muted-foreground transition-colors hover:text-foreground"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </aside>
    </>
  );
}
