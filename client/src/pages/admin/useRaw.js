import { useCallback, useEffect, useState } from 'react';
import { get } from '../../api/client.js';

/** Loads an endpoint whose whole JSON body (not just `.data`) is the payload. */
export function useRecordRaw(url) {
  const [state, setState] = useState({ data: null, loading: true, error: null });
  const load = useCallback(async () => {
    setState((s) => ({ ...s, loading: true, error: null }));
    try { setState({ data: await get(url), loading: false, error: null }); } catch (e) { setState({ data: null, loading: false, error: e.message }); }
  }, [url]);
  useEffect(() => { load(); }, [load]);
  return { ...state, reload: load };
}
