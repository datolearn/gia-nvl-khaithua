import { useCallback, useEffect, useRef, useState } from 'react';
import type { CylinderOrder, CylinderRole } from '@/types';
import { cylinderAlerts } from './cylinder';
import { fetchCylinderOrders, fetchCylinderRole } from './cylinderService';
import { isTauriRuntime } from './supabase';

const POLL_MS = 60 * 1000;

/** Flash the taskbar button, for when the app is open behind other windows. */
async function flashTaskbar() {
  if (!isTauriRuntime()) return;
  try {
    const { getCurrentWindow, UserAttentionType } = await import('@tauri-apps/api/window');
    await getCurrentWindow().requestUserAttention(UserAttentionType.Informational);
  } catch (err) {
    console.warn('Taskbar flash skipped:', err);
  }
}

/**
 * Print cylinder orders for the two people allowed to see them; `role` stays null for the rest.
 * Kept in memory only, never in the offline cache.
 */
export function useCylinderOrders(userId: string | null, onAlert: (msg: string) => void) {
  const [role, setRole] = useState<CylinderRole | null>(null);
  const [orders, setOrders] = useState<CylinderOrder[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const seenRef = useRef<CylinderOrder[] | null>(null);
  /** Only the latest request may write, and never over a change saved while it was running */
  const seqRef = useRef(0);
  const userIdRef = useRef(userId);
  userIdRef.current = userId;
  const onAlertRef = useRef(onAlert);
  onAlertRef.current = onAlert;

  const refresh = useCallback(async () => {
    const uid = userIdRef.current;
    if (!uid) return;
    const seq = ++seqRef.current;
    try {
      const nextRole = await fetchCylinderRole(uid);
      const next = nextRole ? await fetchCylinderOrders() : [];
      if (seqRef.current !== seq) return;
      const alerts = nextRole ? cylinderAlerts(seenRef.current, next, nextRole) : [];
      seenRef.current = nextRole ? next : null;
      setRole(nextRole);
      setOrders(next);
      setError(null);
      setLoaded(true);
      if (alerts.length > 0) {
        onAlertRef.current(alerts.length > 2 ? `${alerts[0]} (và ${alerts.length - 1} tin khác)` : alerts.join('. '));
        flashTaskbar();
      }
    } catch (err) {
      if (seqRef.current !== seq) return;
      console.error('Cylinder orders check failed:', err);
      setError('Chưa tải được đơn trục in. Phần này cần có mạng, app sẽ tự thử lại.');
    }
  }, []);

  /** Show a change this person just made, without alerting them about it. */
  const putOrder = useCallback((order: CylinderOrder | null, removedId?: string) => {
    const apply = (list: CylinderOrder[]) => {
      const rest = list.filter((o) => o.id !== (order?.id ?? removedId));
      return order ? [...rest, order].sort((a, b) => b.order_no - a.order_no) : rest;
    };
    seqRef.current++;
    seenRef.current = apply(seenRef.current ?? []);
    setOrders(apply);
  }, []);

  useEffect(() => {
    seqRef.current++;
    setRole(null);
    setOrders([]);
    setError(null);
    setLoaded(false);
    seenRef.current = null;
    if (!userId) return;
    refresh();
    const timer = window.setInterval(refresh, POLL_MS);
    window.addEventListener('focus', refresh);
    window.addEventListener('online', refresh);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', refresh);
      window.removeEventListener('online', refresh);
    };
  }, [userId, refresh]);

  return { role, orders, error, loaded, refresh, putOrder };
}
