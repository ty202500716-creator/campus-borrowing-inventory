import { useCallback, useMemo } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';

/**
 * Filter / sort / page state kept in the URL so it survives refresh, the back button and sharing.
 * `scope` lists the keys this view owns; `tabKeys` (e.g. "tab", "request") are preserved untouched.
 */
export function useFilters(keys, defaults = {}, ignore = []) {
  const [sp, setSp] = useSearchParams();

  const values = useMemo(() => {
    const out = {};
    for (const k of keys) out[k] = sp.get(k) ?? defaults[k] ?? '';
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sp, keys.join('|')]);

  const page = Math.max(1, parseInt(sp.get('page'), 10) || 1);

  const set = useCallback((patch, { resetPage = true, replace = true, state } = {}) => {
    setSp((prev) => {
      const next = new URLSearchParams(prev);
      for (const [k, v] of Object.entries(patch)) {
        if (v === '' || v === null || v === undefined || v === defaults[k]) next.delete(k); else next.set(k, String(v));
      }
      if (resetPage) next.delete('page');
      return next;
    }, { replace, state });
  }, [setSp, defaults]);

  const setPage = useCallback((p) => set({ page: p > 1 ? p : '' }, { resetPage: false }), [set]);

  const clearAll = useCallback(() => {
    setSp((prev) => {
      const next = new URLSearchParams(prev);
      for (const k of keys) if (!ignore.includes(k)) next.delete(k);
      next.delete('page');
      return next;
    }, { replace: true });
  }, [setSp, keys, ignore]);

  const active = keys.filter((k) => !ignore.includes(k) && values[k] !== '' && values[k] !== (defaults[k] ?? '') && k !== 'sort');
  return { values, page, set, setPage, clearAll, active, sp };
}

export function useDetailNavigation(filters) {
  const location = useLocation();
  const navigate = useNavigate();
  const open = useCallback((patch) => filters.set(patch, {
    resetPage: false, replace: false, state: { detailBack: true },
  }), [filters.set]);
  const close = useCallback((key) => {
    if (location.state?.detailBack) navigate(-1);
    else filters.set({ [key]: '' }, { resetPage: false });
  }, [filters.set, location.state, navigate]);
  return { open, close };
}
