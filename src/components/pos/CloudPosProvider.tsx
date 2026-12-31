import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { useRouter, useNavigate } from "@tanstack/react-router";
import type { QueryClient } from "@tanstack/react-query";
import type { User } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import { restoreLocalPos } from "@/lib/pos-store";
import { clearSavedDevices } from "@/lib/device";
import type { BusinessRole } from "@/lib/cloud-pos-data";
import { CloudPosSession, type CloudSyncNotice } from "@/lib/cloud-pos-sync";
import {
  cacheOfflineBusinesses,
  cacheOfflineIdentity,
  clearOfflineIdentity,
  readOfflineBusinesses,
  readOfflineIdentity,
  shouldUseOfflineIdentity,
} from "@/lib/offline-cache";

export type CloudBusiness = { id: string; name: string; currency: string; role: BusinessRole };
type CloudPosContextValue = {
  authReady: boolean;
  user: User | null;
  businesses: CloudBusiness[];
  business: CloudBusiness | null;
  connecting: boolean;
  notice: CloudSyncNotice;
  connect: (businessId: string, knownBusinesses?: CloudBusiness[]) => Promise<void>;
  createBusiness: (name: string, importLocal: boolean) => Promise<void>;
  importLocalData: () => Promise<void>;
  refreshBusinesses: () => Promise<void>;
  retrySync: () => Promise<void>;
  signOut: () => Promise<void>;
};

const CloudPosContext = createContext<CloudPosContextValue | null>(null);
const initialNotice: CloudSyncNotice = { status: "saved", message: "", pending: 0 };
const roleRank: Record<BusinessRole, number> = { owner: 0, admin: 1, cashier: 2, barista: 3 };
const activeBusinessKey = (userId: string) => `alanzalon-pos-active-business-${userId}`;

async function listBusinesses(): Promise<CloudBusiness[]> {
  const { data: memberships, error } = await supabase.from("business_members").select("business_id,role").order("created_at", { ascending: true }).limit(100);
  if (error) throw error;
  const ids = [...new Set((memberships ?? []).map((member) => member.business_id))];
  if (!ids.length) return [];
  const { data: businesses, error: businessError } = await supabase.from("businesses").select("id,name,currency").in("id", ids).limit(100);
  if (businessError) throw businessError;
  const byId = new Map<string, CloudBusiness>();
  for (const member of memberships ?? []) {
    const business = businesses?.find((candidate) => candidate.id === member.business_id);
    if (!business) continue;
    const existing = byId.get(business.id);
    if (!existing || roleRank[member.role] < roleRank[existing.role]) {
      byId.set(business.id, { id: business.id, name: business.name, currency: business.currency, role: member.role });
    }
  }
  return [...byId.values()];
}

export function CloudPosProvider({ children, queryClient }: { children: ReactNode; queryClient: QueryClient }) {
  const router = useRouter();
  const navigate = useNavigate();
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [businesses, setBusinesses] = useState<CloudBusiness[]>([]);
  const [business, setBusiness] = useState<CloudBusiness | null>(null);
  const [connecting, setConnecting] = useState(false);
  const [notice, setNotice] = useState<CloudSyncNotice>(initialNotice);
  const session = useRef<CloudPosSession | null>(null);
  const connectionVersion = useRef(0);
  const hadUser = useRef(false);

  useEffect(() => {
    let active = true;
    // getSession reads the saved session locally (getUser needs network).
    // Offline with an expired token it returns null + error; fall back to
    // the cached identity so the POS still opens on its saved snapshot.
    const applyUser = (nextUser: User | null, sessionError = false) => {
      if (!active) return;
      if (nextUser) {
        cacheOfflineIdentity({ userId: nextUser.id, email: nextUser.email ?? "" });
        hadUser.current = true;
        setUser(nextUser);
      } else if (shouldUseOfflineIdentity({
        hasSession: false,
        sessionError,
        online: typeof navigator === "undefined" ? true : navigator.onLine,
      })) {
        const cached = readOfflineIdentity();
        hadUser.current = Boolean(cached);
        setUser(cached ? ({ id: cached.userId, email: cached.email } as User) : null);
      } else {
        setUser(null);
      }
      setAuthReady(true);
    };
    void supabase.auth.getSession()
      .then(({ data, error }) => applyUser(data.session?.user ?? null, Boolean(error)))
      .catch(() => applyUser(null, true));
    const { data } = supabase.auth.onAuthStateChange((event, nextSession) => {
      if (event === "SIGNED_OUT") {
        clearOfflineIdentity();
        hadUser.current = false;
        setUser(null);
        setAuthReady(true);
        void router.invalidate();
        return;
      }
      if (event !== "SIGNED_IN" && event !== "USER_UPDATED" && event !== "TOKEN_REFRESHED") return;
      if (nextSession?.user) {
        applyUser(nextSession.user);
        void router.invalidate();
        void queryClient.invalidateQueries();
      }
      // Null session on a refresh event offline: keep the current
      // (possibly cached) user instead of kicking back to login.
    });
    return () => { active = false; data.subscription.unsubscribe(); };
  }, [queryClient, router]);

  const connect = useCallback(async (businessId: string, knownBusinesses?: CloudBusiness[]) => {
    if (!user) throw new Error("Sign in before connecting a Cloud business.");
    const selected = (knownBusinesses ?? businesses).find((candidate) => candidate.id === businessId);
    if (!selected) throw new Error("You do not have access to that business.");
    const version = ++connectionVersion.current;
    session.current?.dispose();
    session.current = null;
    setConnecting(true);
    setBusiness(null);
    setNotice({ status: "loading", message: "Loading Cloud business…", pending: 0 });
    try {
      const nextSession = new CloudPosSession({
        userId: user.id,
        businessId: selected.id,
        role: selected.role,
        onNotice: (nextNotice) => { if (version === connectionVersion.current) setNotice(nextNotice); },
      });
      await nextSession.initialize();
      if (version !== connectionVersion.current) { nextSession.dispose(); return; }
      session.current = nextSession;
      setBusiness(selected);
      localStorage.setItem(activeBusinessKey(user.id), selected.id);
    } catch (error) {
      setNotice({ status: "error", message: error instanceof Error ? error.message : "Could not open the Cloud business.", pending: 0 });
      throw error;
    } finally {
      if (version === connectionVersion.current) setConnecting(false);
    }
  }, [businesses, user]);

  useEffect(() => {
    if (!authReady) return;
    const version = ++connectionVersion.current;
    session.current?.dispose();
    session.current = null;
    setBusiness(null);
    setBusinesses([]);
    setNotice(initialNotice);
    if (!user) {
      setConnecting(false);
      if (hadUser.current) { restoreLocalPos(); hadUser.current = false; }
      return;
    }
    hadUser.current = true;
    let cancelled = false;
    setConnecting(true);
    // Offline: the cloud list fails, so open the last known business from
    // cache; CloudPosSession.initialize() then restores the saved POS
    // snapshot and queues changes until internet returns.
    const loadBusinesses = async (): Promise<CloudBusiness[]> => {
      try {
        const list = await listBusinesses();
        cacheOfflineBusinesses(user.id, list);
        return list;
      } catch (error) {
        const cached = readOfflineBusinesses(user.id);
        if (cached.length) return cached;
        throw error;
      }
    };
    void loadBusinesses().then(async (list) => {
      if (cancelled || version !== connectionVersion.current) return;
      setBusinesses(list);
      const savedId = localStorage.getItem(activeBusinessKey(user.id));
      const selected = list.find((candidate) => candidate.id === savedId) ?? list[0];
      if (!selected) return;
      const nextSession = new CloudPosSession({
        userId: user.id,
        businessId: selected.id,
        role: selected.role,
        onNotice: (nextNotice) => { if (!cancelled && version === connectionVersion.current) setNotice(nextNotice); },
      });
      await nextSession.initialize();
      if (cancelled || version !== connectionVersion.current) { nextSession.dispose(); return; }
      session.current = nextSession;
      setBusiness(selected);
    }).catch((error) => {
      if (!cancelled) setNotice({
        status: typeof navigator !== "undefined" && !navigator.onLine ? "offline" : "error",
        message: error instanceof Error ? error.message : "Could not load Cloud businesses.",
        pending: 0,
      });
    }).finally(() => { if (!cancelled && version === connectionVersion.current) setConnecting(false); });
    return () => { cancelled = true; };
  }, [authReady, user]);

  const refreshBusinesses = useCallback(async () => {
    const list = await listBusinesses();
    if (user) cacheOfflineBusinesses(user.id, list);
    setBusinesses(list);
  }, [user]);

  const createBusiness = useCallback(async (name: string, importLocal: boolean) => {
    const cleanName = name.trim();
    if (!cleanName) throw new Error("Enter a business name.");
    const { data, error } = await supabase.rpc("create_business", { _name: cleanName });
    if (error) throw error;
    const list = await listBusinesses();
    setBusinesses(list);
    await connect(data, list);
    if (importLocal) await session.current?.importLocalData();
    await refreshBusinesses();
  }, [connect, refreshBusinesses]);

  const importLocalData = useCallback(async () => {
    if (!session.current) throw new Error("Open an empty Cloud business first.");
    await session.current.importLocalData();
  }, []);

  const retrySync = useCallback(async () => {
    if (session.current) await session.current.flush();
    else if (user && businesses.length) {
      const savedId = localStorage.getItem(activeBusinessKey(user.id));
      await connect(savedId && businesses.some((candidate) => candidate.id === savedId) ? savedId : businesses[0]?.id ?? "");
    }
  }, [businesses, connect, user]);

  const signOut = useCallback(async () => {
    // Forget any legacy picker display choice: the next log in on this
    // device lands straight on the Cashier.
    if (user) clearSavedDevices(user.id);
    await queryClient.cancelQueries();
    queryClient.clear();
    ++connectionVersion.current;
    session.current?.dispose();
    session.current = null;
    clearOfflineIdentity();
    try {
      // Best effort: offline sign-out must still clear this device.
      await supabase.auth.signOut();
    } catch { /* local state below is cleared regardless */ }
    restoreLocalPos();
    hadUser.current = false;
    setUser(null);
    setBusiness(null);
    setBusinesses([]);
    setNotice(initialNotice);
    await navigate({ to: "/login", replace: true });
  }, [navigate, queryClient, user]);

  // Clear Offline indicator + flush queued changes when internet returns;
  // show it immediately when the connection drops mid-shift.
  useEffect(() => {
    const onOffline = () => setNotice((prev) => prev.status === "saved"
      ? { status: "offline", message: "Offline — changes are saved on this device and will sync when internet returns.", pending: prev.pending }
      : prev);
    const onOnline = () => { void session.current?.flush().catch(() => {}); };
    window.addEventListener("offline", onOffline);
    window.addEventListener("online", onOnline);
    return () => {
      window.removeEventListener("offline", onOffline);
      window.removeEventListener("online", onOnline);
    };
  }, []);

  return <CloudPosContext.Provider value={{
    authReady, user, businesses, business, connecting, notice,
    connect, createBusiness, importLocalData, refreshBusinesses, retrySync, signOut,
  }}>{children}</CloudPosContext.Provider>;
}

export function useCloudPos() {
  const context = useContext(CloudPosContext);
  if (!context) throw new Error("useCloudPos must be used inside CloudPosProvider");
  return context;
}
