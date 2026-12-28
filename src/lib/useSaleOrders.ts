import { useCallback, useEffect, useRef, useState } from 'react';
import type { SaleOrder, SalePayment, SaleShipment } from '@/types';
import {
  fetchMySaleOrders,
  fetchMySalePayments,
  fetchMySaleShipments,
} from './saleOrderService';

/**
 * Private per-Sale order tracking state (Production + Shipping + Payment).
 * Kept strictly per-user in memory; cleared immediately on logout or user switch.
 */
export function useSaleOrders(userId: string | null) {
  const [orders, setOrders] = useState<SaleOrder[]>([]);
  const [shipments, setShipments] = useState<SaleShipment[]>([]);
  const [payments, setPayments] = useState<SalePayment[]>([]);
  const [loading, setLoading] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const seqRef = useRef(0);
  const userIdRef = useRef(userId);
  userIdRef.current = userId;

  const refresh = useCallback(async () => {
    const uid = userIdRef.current;
    if (!uid) return;
    const seq = ++seqRef.current;
    setLoading(true);
    try {
      const [o, s, p] = await Promise.all([
        fetchMySaleOrders(),
        fetchMySaleShipments(),
        fetchMySalePayments(),
      ]);
      if (seqRef.current !== seq) return;
      setOrders(o);
      setShipments(s);
      setPayments(p);
      setError(null);
      setLoaded(true);
    } catch (err) {
      if (seqRef.current !== seq) return;
      console.error('Sale orders load failed:', err);
      setError('Chưa tải được sổ theo dõi đơn hàng. Phần này cần có mạng, app sẽ tự thử lại.');
    } finally {
      if (seqRef.current === seq) setLoading(false);
    }
  }, []);

  const putOrder = useCallback((saved: SaleOrder | null, removedId?: string) => {
    setOrders((prev) => {
      const rest = prev.filter((x) => x.id !== (saved?.id ?? removedId));
      return saved ? [saved, ...rest].sort((a, b) => a.sort_order - b.sort_order) : rest;
    });
  }, []);

  const putShipment = useCallback((saved: SaleShipment | null, removedId?: string) => {
    setShipments((prev) => {
      const rest = prev.filter((x) => x.id !== (saved?.id ?? removedId));
      return saved ? [saved, ...rest].sort((a, b) => a.sort_order - b.sort_order) : rest;
    });
  }, []);

  const putPayment = useCallback((saved: SalePayment | null, removedId?: string) => {
    setPayments((prev) => {
      const rest = prev.filter((x) => x.id !== (saved?.id ?? removedId));
      return saved ? [saved, ...rest].sort((a, b) => a.sort_order - b.sort_order) : rest;
    });
  }, []);

  useEffect(() => {
    seqRef.current++;
    setOrders([]);
    setShipments([]);
    setPayments([]);
    setLoaded(false);
    setError(null);
    if (!userId) return;
    refresh();
    window.addEventListener('online', refresh);
    return () => {
      window.removeEventListener('online', refresh);
    };
  }, [userId, refresh]);

  return {
    orders,
    shipments,
    payments,
    loading,
    loaded,
    error,
    refresh,
    putOrder,
    putShipment,
    putPayment,
  };
}
