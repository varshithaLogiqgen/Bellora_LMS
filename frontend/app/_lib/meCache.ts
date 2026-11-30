import { API_BASE } from "./api";

const CACHE_KEY = "bellora_me_v1";
const TTL_MS = 20_000; // 20 seconds — matches server Cache-Control max-age

type MeResponse = {
  success: boolean;
  user: { id: string; full_name: string; email: string; avatar_url?: string | null; last_signed_in_at?: string | null };
  memberships: {
    organization_id: string;
    organization_name: string;
    organization_type: string;
    role: string;
  }[];
};

type CacheEntry = { data: MeResponse; at: number };

let memoryCache: CacheEntry | null = null;

export function clearMeCache() {
  memoryCache = null;
  try { sessionStorage.removeItem(CACHE_KEY); } catch {}
}

export async function fetchMe(signal?: AbortSignal): Promise<MeResponse> {
  const now = Date.now();

  if (memoryCache && now - memoryCache.at < TTL_MS) {
    return memoryCache.data;
  }

  try {
    const raw = sessionStorage.getItem(CACHE_KEY);
    if (raw) {
      const entry: CacheEntry = JSON.parse(raw);
      if (now - entry.at < TTL_MS) {
        memoryCache = entry;
        return entry.data;
      }
    }
  } catch {}

  const response = await fetch(`${API_BASE}/auth/me`, {
    credentials: "include",
    cache: "no-store",
    signal,
  });

  const data: MeResponse = await response.json();

  if (!response.ok) {
    throw Object.assign(new Error((data as { message?: string }).message ?? "Auth error"), { status: response.status });
  }

  const entry: CacheEntry = { data, at: Date.now() };
  memoryCache = entry;
  try { sessionStorage.setItem(CACHE_KEY, JSON.stringify(entry)); } catch {}

  return data;
}
