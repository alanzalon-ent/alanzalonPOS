import { useEffect, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import {
  cacheOfflineIdentity,
  clearOfflineIdentity,
  readOfflineIdentity,
  shouldUseOfflineIdentity,
  type CachedIdentity,
} from "./offline-cache";

/**
 * Minimal session stub for offline opens: the access token expired and
 * cannot refresh without internet, but the device already knows who was
 * signed in. Only `session.user` is consumed by the UI; cloud calls keep
 * using the real Supabase session (and queue/fail gracefully offline).
 */
function offlineSessionStub(identity: CachedIdentity): Session {
  return {
    access_token: "",
    refresh_token: "",
    token_type: "bearer",
    expires_in: 0,
    user: { id: identity.userId, email: identity.email },
  } as unknown as Session;
}

export function useSession() {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let mounted = true;
    const applySession = (next: Session | null, sessionError = false) => {
      if (!mounted) return;
      if (next?.user) {
        cacheOfflineIdentity({ userId: next.user.id, email: next.user.email ?? "" });
        setSession(next);
      } else if (
        shouldUseOfflineIdentity({
          hasSession: false,
          sessionError,
          online: typeof navigator === "undefined" ? true : navigator.onLine,
        })
      ) {
        const cached = readOfflineIdentity();
        setSession(cached ? offlineSessionStub(cached) : null);
      } else {
        setSession(null);
      }
      setLoading(false);
    };

    supabase.auth.getSession()
      .then(({ data, error }) => applySession(data.session, Boolean(error)))
      .catch(() => applySession(null, true));
    const { data: sub } = supabase.auth.onAuthStateChange((event, next) => {
      if (event === "SIGNED_OUT") {
        clearOfflineIdentity();
        if (mounted) {
          setSession(null);
          setLoading(false);
        }
        return;
      }
      // A null session here offline (expired token, refresh failed) must
      // not kick the device back to login; applySession falls back to
      // the cached identity in that case.
      applySession(next, event === "TOKEN_REFRESHED" && !next);
    });
    return () => {
      mounted = false;
      sub.subscription.unsubscribe();
    };
  }, []);

  return { session, user: session?.user ?? null, loading };
}

export async function signIn(email: string, password: string) {
  const { data, error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) throw error;
  return data;
}

export async function signUp(email: string, password: string) {
  const { data, error } = await supabase.auth.signUp({ email, password });
  if (error) throw error;
  return data;
}

export async function signOut() {
  clearOfflineIdentity();
  const { error } = await supabase.auth.signOut();
  if (error) throw error;
}
