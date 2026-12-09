import { AppErrorBoundary } from "@/components/AppErrorBoundary";
import { Suspense, lazy } from "react";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Routes, Route, useParams } from "react-router-dom";
import { ThemeProvider } from "next-themes";
import { Loader2 } from "lucide-react";
import { AuthProvider } from "@/hooks/useAuth";
import { ProtectedRoute } from "@/components/routing/ProtectedRoute";
import { ScrollManager } from "@/components/routing/ScrollManager";
import { AppBar } from "@/components/layout/AppBar";

// The feed is what most visits land on, so it ships in the main bundle. Paying
// an extra round trip to fetch it as a chunk would slow down the common case.
import Index from "./pages/Index";
import { collectionFor } from "@/lib/collections";

// Everything else is split out. Importing all of these eagerly put the whole
// app in one 907kB bundle, so opening the feed also downloaded Upload,
// Settings, Profile and every other page before it could render.
const CompleteProfile = lazy(() => import("./pages/CompleteProfile"));
const CommunityGuidelines = lazy(() => import("./pages/CommunityGuidelines"));
const Privacy = lazy(() => import("./pages/Privacy"));
const Terms = lazy(() => import("./pages/Terms"));
const DeleteAccountInfo = lazy(() => import("./pages/DeleteAccountInfo"));
const ParoOriginals = lazy(() => import("./pages/ParoOriginals"));
const PromptDetail = lazy(() => import("./pages/PromptDetail"));
const Profile = lazy(() => import("./pages/Profile"));
const Upload = lazy(() => import("./pages/Upload"));
const Saved = lazy(() => import("./pages/Saved"));
const Liked = lazy(() => import("./pages/Liked"));
const TopCreators = lazy(() => import("./pages/TopCreators"));
const Settings = lazy(() => import("./pages/Settings"));
const EarnWithParo = lazy(() => import("./pages/EarnWithParo"));
const Feedback = lazy(() => import("./pages/Feedback"));
const NotFound = lazy(() => import("./pages/NotFound"));

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      // React Query defaults staleTime to 0, which marks every result stale the
      // moment it arrives. The cache filled up but was never allowed to serve
      // anything, so going back to the feed refetched it in full every time.
      staleTime: 60_000,
      // Keep unused data around long enough that normal back and forth between
      // pages hits the cache instead of the network.
      gcTime: 5 * 60_000,
      // Also on by default. Switching to another tab and back triggered a full
      // refetch, which is not worth it for a prompt gallery.
      refetchOnWindowFocus: false,
    },
  },
});

// Shown only while a route chunk downloads, which is brief. Each page renders
// its own skeleton once it is loaded, so this stays deliberately plain.
// /tags/:slug and /tools/:slug are the feed held to one tag or tool. An
// address no tag or tool page could have is a 404, not an empty feed.
const CollectionRoute = ({ kind }: { kind: "tag" | "tool" }) => {
  const { slug } = useParams();
  const collection = collectionFor(kind, slug);
  if (!collection) return <NotFound />;
  return <Index key={`${kind}/${collection.slug}`} collection={collection} />;
};

const RouteFallback = () => (
  <div className="flex min-h-screen items-center justify-center">
    <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
  </div>
);

const App = () => (
  <AppErrorBoundary>
    <QueryClientProvider client={queryClient}>
    <ThemeProvider attribute="class" defaultTheme="dark" enableSystem={false}>
      <AuthProvider>
        <TooltipProvider>
          <Toaster />
          <BrowserRouter>
            <ScrollManager />
            <Suspense fallback={<RouteFallback />}>
              <Routes>
                {/* Complete Profile - accessible to authenticated users with incomplete profiles */}
                <Route path="/complete-profile" element={<CompleteProfile />} />

                {/* Public Route - home page accessible to everyone */}
                <Route path="/" element={<Index />} />
                <Route path="/guidelines" element={<CommunityGuidelines />} />
                <Route path="/community-guidelines" element={<CommunityGuidelines />} />
                {/* Public on purpose: Google Play links both from the store listing. */}
                <Route path="/privacy" element={<Privacy />} />
                <Route path="/terms" element={<Terms />} />
                <Route path="/delete-account" element={<DeleteAccountInfo />} />

                {/* Open to everyone so shared links work. The prompt text itself is
                    still sign in only: it is never loaded for signed out visitors,
                    and the database refuses the column to them. Copy, like, save,
                    follow and rate ask for sign in on the page. */}
                <Route path="/prompt/:id" element={<PromptDetail />} />
                <Route path="/profile/:id" element={<Profile />} />

                {/* Nothing here needs an account, so a footer link shouldn't ask for one. */}
                <Route path="/top-creators" element={<TopCreators />} />
                <Route path="/tags/:slug" element={<CollectionRoute kind="tag" />} />
                <Route path="/tools/:slug" element={<CollectionRoute kind="tool" />} />
                <Route path="/originals" element={<ParoOriginals />} />
                <Route path="/earn" element={<EarnWithParo />} />

                {/* Protected Routes - require authentication and username */}
                <Route path="/upload" element={<ProtectedRoute><Upload /></ProtectedRoute>} />
                <Route path="/saved" element={<ProtectedRoute><Saved /></ProtectedRoute>} />
                <Route path="/liked" element={<ProtectedRoute><Liked /></ProtectedRoute>} />
                <Route path="/settings" element={<ProtectedRoute><Settings /></ProtectedRoute>} />
                <Route path="/feedback" element={<ProtectedRoute><Feedback /></ProtectedRoute>} />
                {/* ADD ALL CUSTOM ROUTES ABOVE THE CATCH-ALL "*" ROUTE */}
                {/* Not protected: a wrong URL should show 404, not bounce the
                    visitor to "/" or into the profile-completion flow. */}
                <Route path="*" element={<NotFound />} />
              </Routes>
            </Suspense>
            <AppBar />
          </BrowserRouter>
        </TooltipProvider>
      </AuthProvider>
    </ThemeProvider>
    </QueryClientProvider>
  </AppErrorBoundary>
);

export default App;
