import { useEffect, useState } from "react";
import { appLogoSrc, DEFAULT_APP_LOGO, usePos } from "@/lib/pos-store";

/**
 * In-app branding logo. Shows the uploaded store logo when the
 * "Use uploaded logo as app logo" setting is ON, otherwise the bundled
 * Alanzalon Enterprise default. Falls back to the default (then the
 * store initial) if an uploaded logo URL fails to load.
 */
export function AppLogo({ className = "size-10 shrink-0 rounded-lg bg-card object-contain md:size-12" }: { className?: string }) {
  const settings = usePos((s) => s.settings);
  const store = usePos((s) => s.store);
  const src = appLogoSrc(settings, store);
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  useEffect(() => { setFailedSrc(null); }, [src]);
  if (failedSrc === DEFAULT_APP_LOGO) {
    return (
      <div className={`grid place-items-center bg-primary font-display font-bold text-primary-foreground ${className}`}>
        {(store.name || "A").charAt(0).toUpperCase()}
      </div>
    );
  }
  const shown = failedSrc === src && src !== DEFAULT_APP_LOGO ? DEFAULT_APP_LOGO : src;
  return (
    <img
      src={shown}
      alt={shown === DEFAULT_APP_LOGO ? "Alanzalon Enterprise logo" : `${store.name} logo`}
      className={className}
      onError={() => setFailedSrc(shown)}
    />
  );
}
