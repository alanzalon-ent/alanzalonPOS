import { useEffect, useRef, useState } from "react";
import { appLogoSrc, DEFAULT_APP_LOGO, usePos } from "@/lib/pos-store";
import { BOOT_SPLASH_TIMELINE as T, findCachedStoreLogo } from "@/lib/boot-splash";

/**
 * Opening animation, played once per full page load (app cold start /
 * browser refresh), never on in-app navigation:
 * Alanzalon Enterprise logo fades in, fast-swaps to the store logo when
 * one is uploaded with the app-logo toggle ON, then the splash fades
 * out and the POS is revealed. Purely visual: the POS loads underneath
 * and a hard stop removes the overlay even if the logo image stalls.
 */
let playedThisLoad = false;

type Phase = "in" | "swap" | "out" | "done";

export function BootSplash() {
  const settings = usePos((s) => s.settings);
  const store = usePos((s) => s.store);
  const liveSrc = appLogoSrc(settings, store);
  const liveRef = useRef(liveSrc);
  liveRef.current = liveSrc;

  const [phase, setPhase] = useState<Phase>(() => (playedThisLoad ? "done" : "in"));
  const [entered, setEntered] = useState(false);
  const [storeLogo, setStoreLogo] = useState<string | null>(null);
  const [storeLogoReady, setStoreLogoReady] = useState(false);

  useEffect(() => {
    if (playedThisLoad) return;
    playedThisLoad = true;
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
      setPhase("done");
      return;
    }
    let cancelled = false;
    const timers: number[] = [];
    const raf = window.requestAnimationFrame(() => {
      if (!cancelled) setEntered(true);
    });

    // Store logo candidate: cached snapshot first (instant), then the
    // live state in case the cloud copy lands before the swap moment.
    const cached = findCachedStoreLogo(window.localStorage);
    const preloadStoreLogo = () => {
      const candidate =
        liveRef.current !== DEFAULT_APP_LOGO ? liveRef.current : cached;
      if (!candidate) return;
      const img = new Image();
      img.onload = () => {
        if (!cancelled) {
          setStoreLogo(candidate);
          setStoreLogoReady(true);
        }
      };
      img.onerror = () => {
        // Broken logo URL: hold the default, never block the POS.
      };
      img.src = candidate;
      if (img.complete && img.naturalWidth > 0) {
        setStoreLogo(candidate);
        setStoreLogoReady(true);
      }
    };
    preloadStoreLogo();

    timers.push(
      window.setTimeout(() => {
        preloadStoreLogo();
        setPhase((p) => (p === "in" ? "swap" : p));
      }, T.swapAtMs),
    );
    timers.push(window.setTimeout(() => setPhase("out"), T.fadeOutAtMs));
    timers.push(window.setTimeout(() => setPhase("done"), T.hardStopMs));
    return () => {
      cancelled = true;
      window.cancelAnimationFrame(raf);
      timers.forEach((t) => window.clearTimeout(t));
    };
  }, []);

  if (phase === "done") return null;
  const showStore = phase !== "in" && storeLogoReady && storeLogo !== null;

  return (
    <div
      aria-hidden="true"
      className="fixed inset-0 z-[100] flex items-center justify-center bg-background"
      style={{
        opacity: phase === "out" ? 0 : 1,
        transition: `opacity ${T.fadeOutMs}ms ease-out`,
        pointerEvents: phase === "out" ? "none" : "auto",
      }}
    >
      <div className="relative size-36 md:size-44">
        <img
          src={DEFAULT_APP_LOGO}
          alt=""
          className="absolute inset-0 size-full rounded-3xl bg-card object-contain"
          style={{
            opacity: entered && !showStore ? 1 : 0,
            transform: entered ? "scale(1)" : "scale(0.94)",
            transition: `opacity ${showStore ? T.swapMs : T.fadeInMs}ms ease-out, transform ${T.fadeInMs}ms ease-out`,
          }}
        />
        {storeLogo !== null && (
          <img
            src={storeLogo}
            alt=""
            className="absolute inset-0 size-full rounded-3xl bg-card object-contain"
            style={{
              opacity: showStore ? 1 : 0,
              transform: showStore ? "scale(1)" : "scale(0.97)",
              transition: `opacity ${T.swapMs}ms ease-out, transform ${T.swapMs}ms ease-out`,
            }}
          />
        )}
      </div>
    </div>
  );
}
