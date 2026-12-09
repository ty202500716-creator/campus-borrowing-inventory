import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';

const CartContext = createContext(null);
export const useCart = () => useContext(CartContext);
const KEY = 'ces_cart';

/** Equipment the borrower has picked for the request form. Kept in sessionStorage so a refresh does not lose it. */
export function CartProvider({ children }) {
  const [items, setItems] = useState(() => {
    try { return JSON.parse(sessionStorage.getItem(KEY)) || []; } catch { return []; }
  });
  useEffect(() => { try { sessionStorage.setItem(KEY, JSON.stringify(items)); } catch { /* ignore */ } }, [items]);

  const add = useCallback((eq, qty = 1) => setItems((cur) => {
    const found = cur.find((i) => i.equipment_id === eq.equipment_id);
    const q = Math.min(Math.max(1, qty), Math.max(1, eq.total_quantity));
    if (found) return cur.map((i) => (i.equipment_id === eq.equipment_id ? { ...i, quantity: Math.min(i.quantity + q, eq.total_quantity) } : i));
    return [...cur, { equipment_id: eq.equipment_id, equipment_name: eq.equipment_name, equipment_code: eq.equipment_code, image_path: eq.image_path,
      available_quantity: eq.available_quantity, total_quantity: eq.total_quantity, quantity: q }];
  }), []);
  const setQty = useCallback((id, q) => setItems((cur) => cur.map((i) => (i.equipment_id === id ? { ...i, quantity: Math.max(1, Math.min(Number(q) || 1, i.total_quantity)) } : i))), []);
  const remove = useCallback((id) => setItems((cur) => cur.filter((i) => i.equipment_id !== id)), []);
  const clear = useCallback(() => setItems([]), []);

  const value = useMemo(() => ({ items, add, setQty, remove, clear, count: items.length }), [items, add, setQty, remove, clear]);
  return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
}
