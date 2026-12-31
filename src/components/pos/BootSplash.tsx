import { useEffect, useRef, useState } from "react";
import { Handshake } from "lucide-react";
import { DEFAULT_APP_LOGO, usePos } from "@/lib/pos-store";
import {
  BOOT_SPLASH_TIMELINE as T,
  PARTNERSHIP_TIMELINE as P,
  findCachedStoreBrand,
  type StoreBrand,
} from "@/lib/boot-splash";
import { useT } from "@/lib/i18n";

/**
 * Two separate opening animations (Ejay, 2026-12-31):
 *
 * 1. <BootSplash/> — before the app opens / before sign-in: the
 *    Alanzalon Enterprise logo alone flashes for about half a
 *    second (fade in/out), then the Log In page is revealed. No
 *    store logo: the store is not known until someone signs in.
 *    Played once per full page load, never on in-app navigation.
 *
 * 2. <PartnershipSplash/> — right after a successful sign-in (or a
 *    station connect): the client store logo and the Alanzalon
 *    Enterprise logo slide in side by side with a handshake
 *    between them, "[Store] / Powered by Alanzalon Enterprise"
 *    underneath, then fade out into the POS — one second in total.
 *    Triggered only by playPartnershipSplash() at the login
 *    moment, so a plain refresh while already signed in never
 *    replays it.
 *
 * Anti-flicker rules (Ejay reported the two logos swapping back and
 * forth several times, fast): each animation latches its logo(s)
 * once and never re-picks or swaps them mid-animation, and the
 * loading screens under the flash use <LoadingLogo/> — the fixed
 * AE logo — so a fade-out never reveals a different logo that then
 * flips again when cloud settings arrive.
 */
let playedThisLoad = false;

/**
 * Fixed Alanzalon Enterprise logo for the plain loading screens
 * shown while the session / business loads. Never the store logo
 * (that only appears after sign-in, in the partnership animation),
 * and never changes, so it cannot flicker against the flash.
 */
export function LoadingLogo({
  className = "size-28 rounded-2xl bg-card object-contain md:size-36",
}: {
  className?: string;
}) {
  return <img src={DEFAULT_APP_LOGO} alt="" className={className} />;
}

export function BootSplash() {
  const [phase, setPhase] = useState<"in" | "out" | "done">(() =>
    playedThisLoad ? "done" : "in",
  );
  const [entered, setEntered] = useState(false);

  useEffect(() => {
    if (playedThisLoad) return;
    playedThisLoad = true;
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
      setPhase("done");
      return;
    }
    let cancelled = false;
    const raf = window.requestAnimationFrame(() => {
      if (!cancelled) setEntered(true);
    });
    const timers = [
      window.setTimeout(() => setPhase("out"), T.fadeOutAtMs),
      window.setTimeout(() => setPhase("done"), T.hardStopMs),
    ];
    return () => {
      cancelled = true;
      window.cancelAnimationFrame(raf);
      timers.forEach((t) => window.clearTimeout(t));
    };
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
      <img
        src={DEFAULT_APP_LOGO}
        alt=""
        className="size-36 rounded-3xl bg-card object-contain md:size-44"
        style={{
          opacity: entered ? 1 : 0,
          transform: entered ? "scale(1)" : "scale(0.94)",
          transition: `opacity ${T.fadeInMs}ms ease-out, transform ${T.fadeInMs}ms ease-out`,
        }}
      />
    </div>
  );
}

const PARTNERSHIP_EVENT = "alanzalon-partnership-splash";

/**
 * Play the post-login partnership animation. Call at the sign-in /
 * station-connect moment, before navigating into the POS. Pass the
 * store brand when it is already known (station connect reads it
 * from the Cashier snapshot); otherwise it is resolved from this
 * device's cached snapshot, then from live settings once the cloud
 * business lands.
 */
export function playPartnershipSplash(partner?: StoreBrand | null) {
  if (typeof window === "undefined") return;
  window.dispatchEvent(
    new CustomEvent<StoreBrand | null>(PARTNERSHIP_EVENT, { detail: partner ?? null }),
  );
}

interface PartnershipShow {
  partner: StoreBrand | null;
  entered: boolean;
  out: boolean;
  /** True while holding the AE logo, waiting for the store brand. */
  waiting: boolean;
}

function meaningfulBrand(name: string, logo: string): StoreBrand | null {
  const cleanName = name.trim();
  const cleanLogo = logo.trim() || null;
  if (!cleanLogo && (!cleanName || cleanName === "Your Store")) return null;
  return { name: cleanName, logo: cleanLogo };
}

export function PartnershipSplash() {
  const { t } = useT();
  const store = usePos((s) => s.store);
  const [show, setShow] = useState<PartnershipShow | null>(null);
  const [logoFailed, setLogoFailed] = useState(false);
  const timers = useRef<number[]>([]);
  const waitingRef = useRef(false);
  const liveBrandRef = useRef<StoreBrand | null>(null);
  liveBrandRef.current = meaningfulBrand(store.name ?? "", store.logo ?? "");

  const clearTimers = () => {
    timers.current.forEach((timer) => window.clearTimeout(timer));
    timers.current = [];
  };

  useEffect(() => {
    const begin = (partner: StoreBrand | null) => {
      waitingRef.current = false;
      clearTimers();
      setLogoFailed(false);
      setShow({ partner, entered: false, out: false, waiting: false });
      // Preload the store logo once; the <img> below shows the same
      // URL, so it paints from cache instead of popping in late.
      if (partner?.logo) {
        const img = new Image();
        img.src = partner.logo;
      }
      window.requestAnimationFrame(() =>
        window.requestAnimationFrame(() =>
          setShow((s) => (s ? { ...s, entered: true } : s)),
        ),
      );
      timers.current.push(
        window.setTimeout(
          () => setShow((s) => (s ? { ...s, out: true } : s)),
          P.fadeOutAtMs,
        ),
        window.setTimeout(() => setShow(null), P.hardStopMs),
      );
    };

    const onPlay = (event: Event) => {
      if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
      const given = (event as CustomEvent<StoreBrand | null>).detail;
      const partner =
        (given && meaningfulBrand(given.name ?? "", given.logo ?? "")) ??
        findCachedStoreBrand(window.localStorage) ??
        liveBrandRef.current;
      if (partner) {
        begin(partner);
        return;
      }
      // First sign-in on this device: the store brand arrives with
      // the cloud settings. Hold the AE logo briefly; the effect
      // below starts the animation as soon as the brand lands, and
      // the cap timer plays it AE-only rather than waiting forever.
      waitingRef.current = true;
      clearTimers();
      setLogoFailed(false);
      setShow({ partner: null, entered: true, out: false, waiting: true });
      timers.current.push(window.setTimeout(() => begin(null), P.waitForBrandMs));
    };

    window.addEventListener(PARTNERSHIP_EVENT, onPlay);
    return () => {
      window.removeEventListener(PARTNERSHIP_EVENT, onPlay);
      clearTimers();
    };
    // Mount-only listener; live brand is read through liveBrandRef.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Store brand landed while waiting: latch it and play.
  useEffect(() => {
    if (!waitingRef.current) return;
    const brand = liveBrandRef.current;
    if (!brand) return;
    waitingRef.current = false;
    clearTimers();
    setShow({ partner: brand, entered: false, out: false, waiting: false });
    window.requestAnimationFrame(() =>
      window.requestAnimationFrame(() =>
        setShow((s) => (s ? { ...s, entered: true } : s)),
      ),
    );
    timers.current.push(
      window.setTimeout(
        () => setShow((s) => (s ? { ...s, out: true } : s)),
        P.fadeOutAtMs,
      ),
      window.setTimeout(() => setShow(null), P.hardStopMs),
    );
  }, [store]);

  if (!show) return null;
  const { partner, entered, out, waiting } = show;
  const tile =
    "size-28 rounded-3xl bg-card object-contain shadow-sm md:size-36";
  const slide = (fromX: number): React.CSSProperties => ({
    opacity: entered ? 1 : 0,
    transform: entered ? "translateX(0) scale(1)" : `translateX(${fromX}px) scale(0.96)`,
    transition: `opacity ${P.enterMs}ms ease-out, transform ${P.enterMs}ms cubic-bezier(0.22, 1, 0.36, 1)`,
  });

  return (
    <div
      aria-hidden="true"
      className="fixed inset-0 z-[110] flex items-center justify-center bg-background px-6"
      style={{
        opacity: out ? 0 : 1,
        transition: `opacity ${P.fadeOutMs}ms ease-out`,
        pointerEvents: out ? "none" : "auto",
      }}
    >
      <div className="flex flex-col items-center text-center">
        <div dir="ltr" className="flex items-center gap-3 md:gap-4">
          {partner &&
            (partner.logo && !logoFailed ? (
              <img
                src={partner.logo}
                alt=""
                className={tile}
                style={slide(-28)}
                onError={() => setLogoFailed(true)}
              />
            ) : (
              <div
                className={`${tile} grid place-items-center font-display text-5xl font-bold text-primary`}
                style={slide(-28)}
              >
                {(partner.name || "S").charAt(0).toUpperCase()}
              </div>
            ))}
          {partner && (
            <span
              className="grid size-14 shrink-0 place-items-center rounded-full bg-card text-primary shadow-sm md:size-16"
              style={{
                opacity: entered ? 1 : 0,
                transform: entered ? "scale(1)" : "scale(0.6)",
                transition: `opacity ${P.enterMs}ms ease-out 160ms, transform ${P.enterMs}ms cubic-bezier(0.22, 1, 0.36, 1) 160ms`,
              }}
            >
              <Handshake className="size-8 md:size-9" strokeWidth={1.8} />
            </span>
          )}
          <img
            src={DEFAULT_APP_LOGO}
            alt=""
            className={tile}
            style={waiting ? undefined : slide(partner ? 28 : 0)}
          />
        </div>
        {!waiting && (
          <>
            <p
              dir="ltr"
              className="mt-6 font-display text-lg font-bold text-foreground md:text-xl"
              style={{
                opacity: entered ? 1 : 0,
                transform: entered ? "translateY(0)" : "translateY(8px)",
                transition: `opacity ${P.enterMs}ms ease-out 200ms, transform ${P.enterMs}ms ease-out 200ms`,
              }}
            >
              {partner?.name || "Alanzalon Enterprise"}
            </p>
            {partner?.name && (
              <p
                className="mt-1 text-sm text-muted-foreground"
                style={{
                  opacity: entered ? 1 : 0,
                  transition: `opacity ${P.enterMs}ms ease-out 360ms`,
                }}
              >
                {t("poweredByAlanzalon")}
              </p>
            )}
          </>
        )}
      </div>
    </div>
  );
}
