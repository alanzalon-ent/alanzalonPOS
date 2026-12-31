import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { appLogoSrc, DEFAULT_APP_LOGO, usePos } from "@/lib/pos-store";
import { BOOT_SPLASH_TIMELINE as T, findCachedStoreLogo } from "@/lib/boot-splash";

/**
 * Opening animation, played once per full page load (app cold start /
 * browser refresh), never on in-app navigation:
 * Alanzalon Enterprise logo fades in, swaps ONCE to the store logo when
 * one is uploaded with the app-logo toggle ON, then the splash fades
 * out and the POS is revealed. Purely visual: the POS loads underneath
 * and a hard stop removes the overlay even if the logo image stalls.
 *
 * Anti-flicker rules (Ejay reported the two logos swapping back and
 * forth several times, fast):
 * - The store-logo candidate is locked once at mount and preloaded
 *   once; it is never re-picked or replaced mid-animation.
 * - The swap decision is latched at the swap moment: only swap if the
 *   store logo image has fully loaded by then. A late load is ignored
 *   instead of popping in during the fade-out.
 * - Loading screens under the splash use <LoadingLogo/>, which shows
 *   one fixed logo, so the fade-out never reveals the opposite logo
 *   and then flips again when cloud settings arrive.
 */
let playedThisLoad = false;

type Phase = "in" | "swap" | "out" | "done";

const useIsomorphicLayoutEffect =
  typeof window !== "undefined" ? useLayoutEffect : useEffect;

/**
 * Fixed logo for the plain loading screens shown while the session /
 * business loads. Resolved once, before first paint, from this
 * device's cached snapshot (store logo when the toggle is ON, else the
 * Alanzalon Enterprise default) and never changes afterwards — unlike
 * the live AppLogo, whose source flips from the default to the store
 * logo when cloud settings land, which read as logo flicker right
 * after the opening animation.
 */
export function LoadingLogo({
  className = "size-28 rounded-2xl bg-card object-contain md:size-36",
}: {
  className?: string;
}) {
  const [src, setSrc] = useState<string>(DEFAULT_APP_LOGO);
  useIsomorphicLayoutEffect(() => {
    const cached = findCachedStoreLogo(window.localStorage);
    if (cached) setSrc(cached);
  }, []);
  return (
    <img
      src={src}
      alt=""
      className={className}
      onError={() => {
        if (src !== DEFAULT_APP_LOGO) setSrc(DEFAULT_APP_LOGO);
      }}
    />
  );
}

export function BootSplash() {
  const settings = usePos((s) => s.settings);
  const store = usePos((s) => s.store);
  // Live logo at mount only: the candidate is locked from this (or the
  // cached snapshot) and never re-read, so later cloud updates cannot
  // restart or repeat the swap.
  const mountLiveSrc = useRef(appLogoSrc(settings, store)).current;

  const [phase, setPhase] = useState<Phase>(() => (playedThisLoad ? "done" : "in"));
  const [entered, setEntered] = useState(false);
  const [storeLogo, setStoreLogo] = useState<string | null>(null);
  const [showStore, setShowStore] = useState(false);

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

    // Lock the one store-logo candidate for this animation: cached
    // snapshot first (instant, no cloud wait), else the live logo if
    // settings were already loaded at mount. Preload it once.
    const candidate =
      findCachedStoreLogo(window.localStorage) ??
      (mountLiveSrc !== DEFAULT_APP_LOGO ? mountLiveSrc : null);
    let candidateReady = false;
    if (candidate) {
      setStoreLogo(candidate);
      const img = new Image();
      img.onload = () => {
        candidateReady = true;
      };
      img.onerror = () => {
        // Broken logo URL: hold the default, never block the POS.
        candidateReady = false;
      };
      img.src = candidate;
      if (img.complete && img.naturalWidth > 0) candidateReady = true;
    }

    timers.push(
      window.setTimeout(() => {
        // Latch the swap decision here, once. If the store logo is
        // not fully loaded yet, skip the swap entirely rather than
        // flashing it in late during the fade-out.
        if (candidateReady) setShowStore(true);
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
    // Mount-only by design: mountLiveSrc is a locked ref value.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (phase === "done") return null;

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
