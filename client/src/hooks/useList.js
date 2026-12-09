import { useCallback, useEffect, useRef, useState } from 'react';
import { get } from '../api/client.js';

export function useApiRefresh(load, enabled = true) {
  const timer = useRef(null);
  const schedule = useCallback(() => {
    if (!enabled) return;
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      timer.current = null;
      load(true);
    }, 0);
  }, [enabled, load]);
  const reload = useCallback(() => {
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = null;
    return enabled ? load(true) : undefined;
  }, [enabled, load]);

  useEffect(() => {
    if (!enabled) return undefined;
    window.addEventListener('data:refresh', schedule);
    return () => {
      window.removeEventListener('data:refresh', schedule);
      if (timer.current !== null) clearTimeout(timer.current);
      timer.current = null;
    };
  }, [enabled, schedule]);

  return reload;
}

/** Server-side list loader. Re-fetches when `params` change; ignores out-of-order responses. */
export function useList(url, params, { enabled = true } = {}) {
  const [state, setState] = useState({ rows: [], total: 0, totalPages: 1, loading: true, error: null, extra: null });
  const seq = useRef(0);
  const key = JSON.stringify(params);

  const load = useCallback(async (silent = false) => {
    if (!enabled) return;
    const id = ++seq.current;
    if (!silent) setState((s) => ({ ...s, loading: true, error: null }));
    try {
      const res = await get(url, params);
      if (id !== seq.current) return;
      setState({ rows: res.data || [], total: res.total ?? (res.data || []).length, totalPages: res.totalPages || 1, loading: false, error: null, extra: res });
    } catch (e) {
      if (id !== seq.current) return;
      setState((s) => ({ ...s, loading: false, error: e.message }));
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [url, key, enabled]);

  useEffect(() => { load(); }, [load]);
  const reload = useApiRefresh(load, enabled);
  return { ...state, reload, refresh: () => load(false) };
}

/** Loads one record. */
export function useRecord(url, { enabled = true } = {}) {
  const [state, setState] = useState({ data: null, loading: !!url && enabled, error: null });
  const seq = useRef(0);
  const load = useCallback(async (silent = false) => {
    if (!url || !enabled) return;
    const id = ++seq.current;
    if (!silent) setState((s) => ({ ...s, loading: true, error: null }));
    try {
      const res = await get(url);
      if (id === seq.current) setState({ data: res.data, loading: false, error: null });
    } catch (e) {
      if (id === seq.current) setState((s) => ({ data: silent ? s.data : null, loading: false, error: e.message }));
    }
  }, [url, enabled]);
  useEffect(() => { load(); }, [load]);
  const reload = useApiRefresh(load, enabled);
  return { ...state, reload };
}
