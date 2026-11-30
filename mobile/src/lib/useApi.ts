// Loads data from the server when a screen is shown, with in-memory caching
// (stale-while-revalidate) and deduplication so navigating back/between tabs is instant.

import { useCallback, useEffect, useRef, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import { ApiError } from './api';

const DEFAULT_STALE_MS = 20_000;

interface CacheEntry { data: unknown; fetchedAt: number }

const queryCache = new Map<string, CacheEntry>();
const inFlight = new Map<string, Promise<unknown>>();
let cacheEpoch = 0;

/** Clears cached API entries (all on logout, or matching a prefix after a mutation). */
export function invalidateApiCache(prefix?: string) {
  if (!prefix) {
    cacheEpoch += 1;
    queryCache.clear();
    inFlight.clear();
    return;
  }
  for (const k of queryCache.keys()) {
    if (k.startsWith(prefix)) queryCache.delete(k);
  }
  for (const k of inFlight.keys()) {
    if (k.startsWith(prefix)) inFlight.delete(k);
  }
}

/** Shared in-memory cached & deduplicated fetcher usable inside useApi or direct callers. */
export async function cachedFetch<T>(key: string, fetcher: () => Promise<T>, staleMs = DEFAULT_STALE_MS): Promise<T> {
  const cached = queryCache.get(key);
  if (cached && Date.now() - cached.fetchedAt < staleMs) {
    return cached.data as T;
  }
  const existing = inFlight.get(key) as Promise<T> | undefined;
  if (existing) return existing;

  const epoch = cacheEpoch;
  const pending = fetcher()
    .then((res) => {
      if (cacheEpoch === epoch) queryCache.set(key, { data: res, fetchedAt: Date.now() });
      return res;
    })
    .finally(() => {
      if (inFlight.get(key) === pending) inFlight.delete(key);
    });
  inFlight.set(key, pending);
  return pending;
}

export type UseApiOptions = string | { cacheKey?: string; staleMs?: number };

export function useApi<T>(load: () => Promise<T>, options?: UseApiOptions) {
  const cacheKey = typeof options === 'string' ? options : options?.cacheKey;
  const staleMs = typeof options === 'string' ? DEFAULT_STALE_MS : (options?.staleMs ?? DEFAULT_STALE_MS);

  const initial = cacheKey ? ((queryCache.get(cacheKey)?.data as T | undefined) ?? null) : null;
  const [data, setDataState] = useState<T | null>(initial);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(initial === null);
  const [prevCacheKey, setPrevCacheKey] = useState(cacheKey);

  if (cacheKey !== prevCacheKey) {
    setPrevCacheKey(cacheKey);
    const cached = cacheKey ? queryCache.get(cacheKey) : undefined;
    setDataState(cached ? (cached.data as T) : null);
    setLoading(!cached);
  }

  const loadRef = useRef(load);
  const dataRef = useRef<T | null>(data);
  useEffect(() => {
    loadRef.current = load;
    dataRef.current = data;
  });

  const setData = useCallback((updater: T | null | ((prev: T | null) => T | null)) => {
    setDataState((prev) => {
      const next = typeof updater === 'function' ? (updater as (p: T | null) => T | null)(prev) : updater;
      dataRef.current = next;
      if (cacheKey && next !== null) {
        queryCache.set(cacheKey, { data: next, fetchedAt: Date.now() });
      }
      return next;
    });
  }, [cacheKey]);

  const fetchLatest = useCallback(async (background: boolean) => {
    if (!background || dataRef.current === null) setLoading(true);
    const epoch = cacheEpoch;
    try {
      const res = await loadRef.current();
      if (cacheEpoch !== epoch) return;
      dataRef.current = res;
      setDataState(res);
      if (cacheKey) queryCache.set(cacheKey, { data: res, fetchedAt: Date.now() });
      setError(null);
    } catch (e) {
      if (!background || dataRef.current === null) {
        setError(e instanceof ApiError ? e.message : 'Something went wrong.');
      }
    } finally {
      setLoading(false);
    }
  }, [cacheKey]);

  const reload = useCallback(() => {
    if (cacheKey) invalidateApiCache(cacheKey);
    return fetchLatest(false);
  }, [cacheKey, fetchLatest]);

  // Reload when focused: instant if fresh in cache, silent background refresh if stale.
  useFocusEffect(useCallback(() => {
    if (cacheKey) {
      const cached = queryCache.get(cacheKey);
      if (cached) {
        dataRef.current = cached.data as T;
        setDataState(cached.data as T);
        setLoading(false);
        if (Date.now() - cached.fetchedAt < staleMs) return;
        void fetchLatest(true);
        return;
      }
    }
    void fetchLatest(dataRef.current !== null);
  }, [cacheKey, staleMs, fetchLatest]));

  return { data, error, loading, reload, setData };
}
