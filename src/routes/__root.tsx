import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  Outlet,
  Link,
  createRootRouteWithContext,
  useRouter,
  HeadContent,
  Scripts,
  type ErrorComponentProps,
} from "@tanstack/react-router";
import { useEffect, type ReactNode } from "react";

import appCss from "../styles.css?url";
import { useSession } from "../lib/auth";
import { useStationSession } from "../lib/station-session";
import { CloudPosProvider } from "../components/pos/CloudPosProvider";
import { DeviceGate } from "../components/pos/DeviceGate";
import { BootSplash, LoadingLogo, PartnershipSplash } from "../components/pos/BootSplash";
import { Toaster } from "../components/ui/sonner";

function NotFoundComponent() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-7xl font-bold text-foreground">404</h1>
        <h2 className="mt-4 text-xl font-semibold text-foreground">Page not found</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          The page you're looking for doesn't exist or has been moved.
        </p>
        <div className="mt-6">
          <Link
            to="/"
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Go home
          </Link>
        </div>
      </div>
    </div>
  );
}

function ErrorComponent({ error, reset }: ErrorComponentProps) {
  console.error(error);
  const router = useRouter();
  useEffect(() => {
  }, [error]);

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-xl font-semibold tracking-tight text-foreground">
          This page didn't load
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Something went wrong on our end. You can try refreshing or head back home.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <button
            onClick={() => {
              router.invalidate();
              reset();
            }}
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Try again
          </button>
          <a
            href="/"
            className="inline-flex items-center justify-center rounded-md border border-input bg-background px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-accent"
          >
            Go home
          </a>
        </div>
      </div>
    </div>
  );
}

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  head: () => ({
    // Replace these placeholders with the app's name and description when first building the app.
    // Each content route, / included, must still set its own head(). Never add og:image or
    // twitter:image here: every page without its own would inherit the root's preview image.
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      { title: "Alanzalon Enterprise POS" },
      { name: "description", content: "Point of Sale for cafes, restaurants and retail shops." },
      { name: "author", content: "Alanzalon Enterprise" },
      { property: "og:title", content: "Alanzalon Enterprise POS" },
      { property: "og:description", content: "Point of Sale for cafes, restaurants and retail shops." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
      
    ],
    links: [
      {
        rel: "stylesheet",
        href: appCss,
      },
      { rel: "preconnect", href: "https://fonts.googleapis.com" },
      { rel: "stylesheet", href: "https://fonts.googleapis.com/css2?family=Manrope:wght@400;500;600;700;800&family=Sora:wght@600;700&family=Noto+Sans+Arabic:wght@400;500;600;700;800&display=swap" },
      { rel: "icon", href: "/favicon.ico", type: "image/x-icon" },
      { rel: "icon", href: "/alanzalon-enterprise-logo.png", type: "image/png" },
      { rel: "apple-touch-icon", href: "/apple-touch-icon.png" },
    ],
  }),
  shellComponent: RootShell,
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
  errorComponent: ErrorComponent,
});

function RootShell({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <head>
        <HeadContent />
      </head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  );
}

function RootComponent() {
  const { queryClient } = Route.useRouteContext();
  const router = useRouter();
  const { session, loading } = useSession();
  // A device added as a station (no account login) talks only to the
  // Cashier local server; its saved station session is enough to enter.
  const stationSession = useStationSession();
  const pathname = router.state.location.pathname;

  useEffect(() => {
    if (loading) return;
    if (!session && !stationSession && pathname !== "/login") {
      router.navigate({ to: "/login" });
    }
  }, [loading, session, stationSession, pathname, router]);

  // BootSplash stays mounted across the loading -> POS switch so the
  // opening animation plays once per page load without restarting.
  return (
    <>
      {loading || (!session && !stationSession && pathname !== "/login") ? (
        <div className="flex min-h-screen flex-col items-center justify-center gap-4 bg-background px-4">
          <LoadingLogo />
          <p className="text-sm text-muted-foreground">Loading…</p>
        </div>
      ) : (
        <QueryClientProvider client={queryClient}>
          <CloudPosProvider queryClient={queryClient}>
            <DeviceGate pathname={pathname}>
              {/* Required: nested routes render here. Removing <Outlet /> breaks all child routes. */}
              <Outlet />
            </DeviceGate>
            <Toaster />
          </CloudPosProvider>
        </QueryClientProvider>
      )}
      <BootSplash />
      <PartnershipSplash />
    </>
  );
}
