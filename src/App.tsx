import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Search,
  FolderOpen,
  Settings,
  RefreshCw,
  LogOut,
  Wifi,
  WifiOff,
  Loader2,
  Shield,
  CheckCircle2,
  HardDrive,
  Award,
  Sparkles,
  Coffee,
  Cylinder,
  ClipboardList,
  Ship,
} from 'lucide-react';
import packageJson from '../package.json';
import type {
  PriceCategory,
  PriceDocument,
  PriceItem,
  PriceNote,
  PriceVersion,
  Profile,
} from '@/types';
import { isAuthRetryableFetchError } from '@supabase/supabase-js';
import { supabase } from '@/lib/supabase';
import type { CartonRates } from '@/lib/cartonRates';
import {
  fetchCartonRates,
  fetchCategories,
  fetchDocuments,
  fetchItemsByVersion,
  fetchMyProfile,
  fetchNotesByVersion,
  fetchVersions,
} from '@/lib/dataService';
import {
  clearOfflineSnapshot,
  getVersionSignature,
  loadOfflineSnapshot,
  saveOfflineSnapshot,
} from '@/lib/offlineCache';
import { LoginScreen } from '@/components/LoginScreen';
import { UpdateBanner, type UpdateCheckStatus } from '@/components/UpdateBanner';
import { LookupView } from '@/components/LookupView';
import { DocumentVaultView } from '@/components/DocumentVaultView';
import { AdminView } from '@/components/AdminView';
import { CylinderView } from '@/components/cylinder/CylinderView';
import { useCylinderOrders } from '@/lib/useCylinderOrders';
import { SaleOrdersView } from '@/components/orders/SaleOrdersView';
import { ApalBookingView } from '@/components/ApalBookingView';
import { useSaleOrders } from '@/lib/useSaleOrders';
import { computeOrderSchedule } from '@/lib/saleOrders';
import { PriceHistoryModal } from '@/components/PriceHistoryModal';
import {
  AboutAuthorModal,
  GoodbyeOverlay,
  WelcomeToast,
  getGoodbyeWish,
  getWelcomeWish,
} from '@/components/AuthorBrandingModals';

const APP_VERSION = `v${packageJson.version}`;

/** Check for new price versions while the app stays open */
const AUTO_SYNC_MS = 10 * 60 * 1000;
/** Offline data older than this is flagged before anyone quotes from it */
const STALE_AFTER_DAYS = 3;

type MainTab = 'lookup' | 'documents' | 'orders' | 'apal' | 'cylinder' | 'admin';

export const App: React.FC = () => {
  const [booting, setBooting] = useState(true);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<MainTab>('lookup');
  const [selectedCategoryCode, setSelectedCategoryCode] = useState<string>('manh_xk');

  const [categories, setCategories] = useState<PriceCategory[]>([]);
  const [versions, setVersions] = useState<PriceVersion[]>([]);
  const [itemsByVersion, setItemsByVersion] = useState<Record<string, PriceItem[]>>({});
  const [notesByVersion, setNotesByVersion] = useState<Record<string, PriceNote[]>>({});
  const [documents, setDocuments] = useState<PriceDocument[]>([]);
  const [cartonRates, setCartonRates] = useState<CartonRates | null>(null);

  const [syncing, setSyncing] = useState(false);
  const [isOffline, setIsOffline] = useState(false);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [syncToast, setSyncToast] = useState<{ msg: string; tone: 'ok' | 'error' } | null>(null);
  const [updateCheckSignal, setUpdateCheckSignal] = useState(0);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [historyItem, setHistoryItem] = useState<PriceItem | null>(null);
  const [welcomeWish, setWelcomeWish] = useState<string | null>(() => getWelcomeWish());
  const [goodbyeWish, setGoodbyeWish] = useState<string | null>(null);
  const [aboutModal, setAboutModal] = useState<{ open: boolean; easterEgg: boolean }>({
    open: false,
    easterEgg: false,
  });

  const closingRef = useRef(false);
  const closeTimerRef = useRef<number | null>(null);
  const versionClicksRef = useRef<{ count: number; lastTs: number }>({ count: 0, lastTs: 0 });

  // Refs avoid re-creating sync callbacks or re-running bootstrap on category switches!
  const selectedCategoryRef = useRef(selectedCategoryCode);
  selectedCategoryRef.current = selectedCategoryCode;
  const itemsByVersionRef = useRef(itemsByVersion);
  itemsByVersionRef.current = itemsByVersion;
  const notesByVersionRef = useRef(notesByVersion);
  notesByVersionRef.current = notesByVersion;
  const categoriesRef = useRef(categories);
  categoriesRef.current = categories;
  const cartonRatesRef = useRef(cartonRates);
  cartonRatesRef.current = cartonRates;
  const syncInFlightRef = useRef<Promise<void> | null>(null);
  const lastSyncAttemptRef = useRef(0);
  const profileRef = useRef(profile);
  profileRef.current = profile;

  const showToast = useCallback((msg: string, tone: 'ok' | 'error' = 'ok') => {
    const toast = { msg, tone };
    setSyncToast(toast);
    setTimeout(() => setSyncToast((prev) => (prev === toast ? null : prev)), 5000);
  }, []);

  const handleUpdateCheckStatus = useCallback(
    (status: UpdateCheckStatus) => {
      if (status.state === 'checking') {
        setCheckingUpdate(true);
        return;
      }
      setCheckingUpdate(false);
      if (status.message) {
        showToast(
          status.message,
          status.state === 'error' || status.state === 'offline' ? 'error' : 'ok'
        );
      }
    },
    [showToast]
  );

  const cylinder = useCylinderOrders(profile?.id ?? null, showToast);
  const cylinderRole = cylinder.role;
  const cylinderWaiting = cylinderRole === 'buyer' ? cylinder.orders.filter((o) => o.status === 'new').length : 0;

  const saleOrders = useSaleOrders(profile?.id ?? null);
  const saleDelayCount = saleOrders.orders.filter((o) => computeOrderSchedule(o).state === 'delay').length;

  // Losing access while the tab is open must not leave an empty page
  useEffect(() => {
    if (!cylinderRole) setActiveTab((tab) => (tab === 'cylinder' ? 'lookup' : tab));
  }, [cylinderRole]);

  const applySnapshot = useCallback((snap: {
    profile: Profile;
    categories: PriceCategory[];
    versions: PriceVersion[];
    itemsByVersion: Record<string, PriceItem[]>;
    notesByVersion: Record<string, PriceNote[]>;
    documents: PriceDocument[];
    cartonRates?: CartonRates | null;
    lastSyncedAt: string;
  }) => {
    setProfile(snap.profile);
    setCategories(snap.categories);
    setVersions(snap.versions);
    setItemsByVersion(snap.itemsByVersion);
    setNotesByVersion(snap.notesByVersion);
    setDocuments(snap.documents);
    setCartonRates(snap.cartonRates ?? null);
    setLastSyncedAt(snap.lastSyncedAt);
    if (
      snap.categories.length > 0 &&
      !snap.categories.some((c) => c.code === selectedCategoryRef.current)
    ) {
      setSelectedCategoryCode(snap.categories[0].code);
    }
  }, []);

  const runSync = useCallback(
    async (userId: string, focusCategory?: string, silent = false) => {
      lastSyncAttemptRef.current = Date.now();
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        setIsOffline(true);
        if (!silent) showToast('Máy đang mất mạng, chưa đồng bộ được. Bạn vẫn xem được giá đã lưu.', 'error');
        return;
      }

      setSyncing(true);
      try {
        // 0. An expired session makes every query return nothing, which must not be
        //    mistaken for a locked account. Keep the cache and just ask to log in again.
        const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
        if (!sessionData.session) {
          if (sessionError && isAuthRetryableFetchError(sessionError)) throw sessionError;
          setProfile(null);
          setAuthError('Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại để tiếp tục xem giá.');
          return;
        }

        // 1. Always verify account active status first (instant lockout protection)
        const prof = await fetchMyProfile(userId);
        if (!prof || !prof.is_active) {
          await clearOfflineSnapshot();
          await supabase.auth.signOut();
          setProfile(null);
          setCategories([]);
          setVersions([]);
          setItemsByVersion({});
          setNotesByVersion({});
          setDocuments([]);
          setCartonRates(null);
          setAuthError('Tài khoản của bạn đã bị khóa bởi Quản trị viên. Dữ liệu cục bộ đã được xóa.');
          return;
        }
        setProfile(prof);
        setAuthError(null);

        // 2. Fetch catalog metadata
        const prevSig = getVersionSignature(categoriesRef.current);
        const prevActiveIds = new Set(categoriesRef.current.map((c) => c.active_version_id));
        const [cats, vers, docs, rates] = await Promise.all([
          fetchCategories(),
          fetchVersions(),
          fetchDocuments(),
          // Only the carton calculator needs these, so a failure must not block the price lists
          fetchCartonRates().catch((err) => {
            console.error('Carton rates sync failed:', err);
            return cartonRatesRef.current;
          }),
        ]);
        const nextSig = getVersionSignature(cats);

        // 3. Delta sync: reuse already-cached active versions, only download changed/new versions!
        const activeVersionIds = Array.from(
          new Set(cats.map((c) => c.active_version_id).filter((id): id is string => Boolean(id)))
        );

        const nextItemsMap: Record<string, PriceItem[]> = {};
        const nextNotesMap: Record<string, PriceNote[]> = {};

        await Promise.all(
          activeVersionIds.map(async (vid) => {
            const cachedItems = itemsByVersionRef.current[vid];
            const cachedNotes = notesByVersionRef.current[vid];
            const expectedCount = vers.find((v) => v.id === vid)?.item_count;
            // Published versions never change, so a complete copy does not need re-downloading
            if (cachedItems && cachedItems.length > 0 && cachedNotes && cachedItems.length === expectedCount) {
              nextItemsMap[vid] = cachedItems;
              nextNotesMap[vid] = cachedNotes;
              return;
            }
            const [items, notes] = await Promise.all([
              fetchItemsByVersion(vid),
              fetchNotesByVersion(vid),
            ]);
            nextItemsMap[vid] = items;
            nextNotesMap[vid] = notes;
          })
        );

        const nowIso = new Date().toISOString();
        setCategories(cats);
        setVersions(vers);
        setItemsByVersion((prev) => ({ ...prev, ...nextItemsMap }));
        setNotesByVersion((prev) => ({ ...prev, ...nextNotesMap }));
        setDocuments(docs);
        setCartonRates(rates);
        setLastSyncedAt(nowIso);
        setIsOffline(false);

        if (focusCategory) {
          setSelectedCategoryCode(focusCategory);
        } else if (cats.length > 0 && !cats.some((c) => c.code === selectedCategoryRef.current)) {
          setSelectedCategoryCode(cats[0].code);
        }

        // 4. Persist FULL active snapshot into IndexedDB for instant offline viewing
        const saved = await saveOfflineSnapshot({
          userId,
          profile: prof,
          lastSyncedAt: nowIso,
          categories: cats,
          versions: vers,
          itemsByVersion: nextItemsMap,
          notesByVersion: nextNotesMap,
          documents: docs,
          cartonRates: rates,
        }).then(
          () => true,
          (err) => {
            console.error('Offline save failed:', err);
            return false;
          }
        );

        if (!saved) {
          showToast('Đã có giá mới nhất nhưng không lưu được bản offline trên máy này.', 'error');
        } else if (prevSig && prevSig !== nextSig) {
          const changed = cats
            .filter((c) => c.active_version_id && !prevActiveIds.has(c.active_version_id))
            .map((c) => c.name);
          showToast(changed.length > 0 ? `Có bảng giá mới: ${changed.join(', ')}` : 'Đã cập nhật danh mục bảng giá.');
        } else if (!silent) {
          showToast('Đã đồng bộ & lưu offline thành công.');
        }
      } catch (err) {
        // Network unreachable / timeout -> stay or fall back cleanly to offline cache
        const cached = await loadOfflineSnapshot(userId);
        if (cached && cached.profile.is_active) {
          applySnapshot(cached);
          setIsOffline(true);
          if (!silent) showToast('Không kết nối được máy chủ. Đang hiển thị giá đã lưu trên máy.', 'error');
        } else {
          console.error('Sync failed:', err);
          if (!profileRef.current) {
            setAuthError('Đăng nhập được nhưng chưa tải được bảng giá. Kiểm tra mạng rồi thử lại.');
          }
        }
      } finally {
        setSyncing(false);
      }
    },
    [applySnapshot, showToast]
  );

  // One sync at a time: background checks skip, explicit requests wait for their turn
  const syncAllOnline = useCallback(
    async (userId: string, focusCategory?: string, silent = false) => {
      while (syncInFlightRef.current) {
        if (silent) return;
        await syncInFlightRef.current;
      }
      const run = runSync(userId, focusCategory, silent).finally(() => {
        syncInFlightRef.current = null;
      });
      syncInFlightRef.current = run;
      await run;
    },
    [runSync]
  );

  // Instant-Start Stale-While-Revalidate bootstrap
  const bootstrapSession = useCallback(async () => {
    setBooting(true);
    try {
      // 1. Load offline snapshot FIRST (0ms feel — works completely offline even if JWT expired!)
      const cached = await loadOfflineSnapshot();
      const { data } = await supabase.auth.getSession().catch(() => ({ data: { session: null } }));
      const sessionUserId = data.session?.user?.id;

      if (cached && (!sessionUserId || cached.userId === sessionUserId)) {
        applySnapshot(cached);
        setBooting(false); // Unblock UI immediately!

        if (typeof navigator !== 'undefined' && !navigator.onLine) {
          setIsOffline(true);
          return;
        }
        // Silently check the session and new price versions in the background
        syncAllOnline(cached.userId, undefined, true);
        return;
      }

      if (sessionUserId) {
        await syncAllOnline(sessionUserId, undefined, false);
      } else {
        setProfile(null);
      }
    } catch {
      const cached = await loadOfflineSnapshot();
      if (cached) {
        applySnapshot(cached);
        setIsOffline(true);
      }
    } finally {
      setBooting(false);
    }
  }, [applySnapshot, syncAllOnline]);

  // Run once on startup
  useEffect(() => {
    bootstrapSession();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Auto-sync when internet reconnects & switch indicator immediately when going offline
  useEffect(() => {
    const handleOnline = async () => {
      const uid = profileRef.current?.id;
      if (!uid) return;
      await syncAllOnline(uid, undefined, true);
    };
    const handleOffline = () => {
      setIsOffline(true);
    };
    // The app is often left open all day, so also check on a timer and when returning to it
    const checkIfDue = () => {
      const uid = profileRef.current?.id;
      if (!uid || Date.now() - lastSyncAttemptRef.current < AUTO_SYNC_MS) return;
      syncAllOnline(uid, undefined, true);
    };
    const timer = window.setInterval(checkIfDue, 60 * 1000);
    window.addEventListener('focus', checkIfDue);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', checkIfDue);
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, [syncAllOnline]);

  // Ergonomic desktop shortcuts: Alt+1..6 to switch main tabs
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (!e.altKey || !profile) return;
      if (e.key === '1') setActiveTab('lookup');
      else if (e.key === '2') setActiveTab('documents');
      else if (e.key === '3') setActiveTab('orders');
      else if (e.key === '4') setActiveTab('apal');
      else if (e.key === '5' && cylinderRole) setActiveTab('cylinder');
      else if (e.key === '6' && profile.role === 'admin') setActiveTab('admin');
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [profile, cylinderRole]);

  // Show a warm goodbye wish briefly when closing the Windows desktop app
  const forceCloseWindow = useCallback(async () => {
    if (closeTimerRef.current) {
      clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
    try {
      const { getCurrentWindow } = await import('@tauri-apps/api/window');
      await getCurrentWindow().destroy();
    } catch {
      window.close();
    }
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined' || !('__TAURI_INTERNALS__' in window)) return;
    let unlisten: (() => void) | undefined;
    let active = true;

    (async () => {
      try {
        const { getCurrentWindow } = await import('@tauri-apps/api/window');
        const appWin = getCurrentWindow();
        const fn = await appWin.onCloseRequested(async (event) => {
          if (closingRef.current) return;
          event.preventDefault();
          closingRef.current = true;
          setGoodbyeWish(getGoodbyeWish());
          closeTimerRef.current = window.setTimeout(() => {
            forceCloseWindow();
          }, 1600);
        });
        if (active) unlisten = fn;
        else fn();
      } catch (err) {
        console.warn('Close wish listener skipped:', err);
      }
    })();

    return () => {
      active = false;
      if (unlisten) unlisten();
      if (closeTimerRef.current) clearTimeout(closeTimerRef.current);
    };
  }, [forceCloseWindow]);

  const handleVersionClick = () => {
    const now = Date.now();
    if (now - versionClicksRef.current.lastTs > 2200) {
      versionClicksRef.current = { count: 1, lastTs: now };
    } else {
      versionClicksRef.current = { count: versionClicksRef.current.count + 1, lastTs: now };
    }
    if (versionClicksRef.current.count >= 5) {
      versionClicksRef.current = { count: 0, lastTs: 0 };
      setAboutModal({ open: true, easterEgg: true });
    }
  };

  const handleLoadVersionData = useCallback(async (versionId: string) => {
    try {
      const [items, notes] = await Promise.all([
        fetchItemsByVersion(versionId),
        fetchNotesByVersion(versionId),
      ]);
      setItemsByVersion((prev) => ({ ...prev, [versionId]: items }));
      setNotesByVersion((prev) => ({ ...prev, [versionId]: notes }));
    } catch (err) {
      console.error('Failed to load historical version:', err);
      throw err;
    }
  }, []);

  const handleLogout = async () => {
    await clearOfflineSnapshot();
    await supabase.auth.signOut();
    setProfile(null);
    setCategories([]);
    setVersions([]);
    setItemsByVersion({});
    setNotesByVersion({});
    setDocuments([]);
    setCartonRates(null);
    setLastSyncedAt(null);
    setIsOffline(false);
    setActiveTab('lookup');
  };

  if (booting) {
    const bootWish = welcomeWish || getWelcomeWish();
    return (
      <div className="h-screen flex flex-col items-center justify-center bg-gradient-to-br from-slate-900 via-blue-950 to-slate-900 p-4">
        <div className="w-full max-w-md rounded-2xl bg-white shadow-2xl overflow-hidden border border-slate-200/80 text-center">
          <div className="bg-gradient-to-r from-[#1F3864] via-blue-800 to-indigo-700 px-6 py-5 text-white">
            <div className="w-12 h-12 mx-auto rounded-2xl bg-white/15 border border-white/25 flex items-center justify-center mb-3">
              <Loader2 className="w-6 h-6 animate-spin text-amber-300" />
            </div>
            <div className="text-base font-bold">Đang đồng bộ dữ liệu KHO GIÁ NGUYÊN LIỆU...</div>
            <div className="text-xs text-blue-100/90 mt-0.5">
              Vui lòng đợi trong giây lát để cập nhật giá mới nhất
            </div>
          </div>

          <div className="p-6 space-y-3">
            <div className="p-4 rounded-xl bg-amber-50 border border-amber-200/90 text-left flex items-start gap-2.5">
              <Sparkles className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <p className="text-[14px] font-bold text-slate-800 leading-relaxed">{bootWish}</p>
                <div className="text-[11.5px] text-amber-800 flex items-center gap-1">
                  <Coffee className="w-3 h-3" />
                  <span>Lời chúc từ tác giả <strong>Dan</strong></span>
                </div>
              </div>
            </div>
          </div>
        </div>
        {goodbyeWish && <GoodbyeOverlay message={goodbyeWish} onCloseNow={forceCloseWindow} />}
      </div>
    );
  }

  if (!profile) {
    return (
      <>
        <LoginScreen externalError={authError} onSuccess={bootstrapSession} />
        {goodbyeWish && <GoodbyeOverlay message={goodbyeWish} onCloseNow={forceCloseWindow} />}
      </>
    );
  }

  const offlineDays = lastSyncedAt ? Math.floor((Date.now() - new Date(lastSyncedAt).getTime()) / 86_400_000) : 0;

  const totalCachedRows = Object.values(itemsByVersion).reduce((sum, arr) => sum + arr.length, 0);

  return (
    <div className="h-screen flex flex-col bg-slate-50 overflow-hidden">
      <UpdateBanner
        checkSignal={updateCheckSignal}
        onCheckStatus={handleUpdateCheckStatus}
      />

      {/* Toasts stack above the footer, clear of the search and filter controls */}
      <div className="fixed bottom-10 right-5 z-50 flex flex-col items-end gap-2" aria-live="polite">
      {welcomeWish && (
        <WelcomeToast
          message={welcomeWish}
          userName={profile.full_name || profile.username || undefined}
          onClose={() => setWelcomeWish(null)}
        />
      )}

      {syncToast && (
        <div className="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-slate-900 text-white text-[13px] font-semibold shadow-xl border border-slate-700 max-w-md">
          {syncToast.tone === 'ok' ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          ) : (
            <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
          )}
          <span>{syncToast.msg}</span>
        </div>
      )}
      </div>

      {/* Closing Goodbye Wish Overlay */}
      {goodbyeWish && <GoodbyeOverlay message={goodbyeWish} onCloseNow={forceCloseWindow} />}

      {/* Top Desktop App Header */}
      <header className="h-[60px] bg-gradient-to-r from-slate-900 via-slate-900 to-blue-950 text-white px-5 flex items-center justify-between gap-4 shrink-0 shadow-md border-b border-slate-800">
        <div className="flex items-center gap-6 min-w-0">
          <div className="flex items-center gap-3 shrink-0">
            <div className="w-9 h-9 rounded-xl bg-blue-600 flex items-center justify-center font-extrabold text-base tracking-tight shadow-sm">
              KT
            </div>
            {/* Extra tabs need this space on narrower windows */}
            <div className="leading-tight hidden 2xl:block">
              <div className="text-[15px] font-bold tracking-tight">KHO GIÁ NGUYÊN LIỆU</div>
              <div className="text-[11px] text-slate-300">Khải Thừa Việt Nam</div>
            </div>
          </div>

          <nav className="flex items-center gap-1 whitespace-nowrap">
            <button
              onClick={() => setActiveTab('lookup')}
              className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-[13px] font-bold transition cursor-pointer ${
                activeTab === 'lookup'
                  ? 'bg-blue-600 text-white shadow-sm'
                  : 'text-slate-200 hover:text-white hover:bg-slate-800'
              }`}
            >
              <Search className="w-4 h-4" />
              Bảng giá
            </button>

            <button
              onClick={() => setActiveTab('documents')}
              className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-[13px] font-bold transition cursor-pointer ${
                activeTab === 'documents'
                  ? 'bg-emerald-600 text-white shadow-sm'
                  : 'text-slate-200 hover:text-white hover:bg-slate-800'
              }`}
            >
              <FolderOpen className="w-4 h-4" />
              Tài liệu gốc
              <span className="ml-0.5 px-1.5 py-0.5 rounded-full bg-white/20 text-[11px]">
                {documents.length}
              </span>
            </button>

            <button
              onClick={() => setActiveTab('orders')}
              className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-[13px] font-bold transition cursor-pointer ${
                activeTab === 'orders'
                  ? 'bg-cyan-600 text-white shadow-sm'
                  : 'text-cyan-100 hover:text-white hover:bg-slate-800'
              }`}
              title="Sổ theo dõi đơn hàng cá nhân — Chỉ mình bạn thấy"
            >
              <ClipboardList className="w-4 h-4" />
              Đơn hàng
              {saleDelayCount > 0 && (
                <span
                  title={`${saleDelayCount} đơn trễ ETD (DELAY)`}
                  className="ml-0.5 px-1.5 py-0.5 rounded-full bg-rose-600 text-white text-[11px]"
                >
                  {saleDelayCount}
                </span>
              )}
            </button>

            <button
              onClick={() => setActiveTab('apal')}
              className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-[13px] font-bold transition cursor-pointer ${
                activeTab === 'apal'
                  ? 'bg-teal-600 text-white shadow-sm'
                  : 'text-teal-200 hover:text-white hover:bg-slate-800'
              }`}
              title="Cổng Booking APAL (Google Form)"
            >
              <Ship className="w-4 h-4" />
              Booking APAL
            </button>

            {cylinderRole && (
              <button
                onClick={() => setActiveTab('cylinder')}
                className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-[13px] font-bold transition cursor-pointer ${
                  activeTab === 'cylinder'
                    ? 'bg-orange-600 text-white shadow-sm'
                    : 'text-orange-200 hover:text-white hover:bg-slate-800'
                }`}
              >
                <Cylinder className="w-4 h-4" />
                Đặt trục in
                {cylinderWaiting > 0 && (
                  <span
                    title={`${cylinderWaiting} đơn chờ nhận`}
                    className="ml-0.5 px-1.5 py-0.5 rounded-full bg-rose-600 text-white text-[11px]"
                  >
                    {cylinderWaiting}
                  </span>
                )}
              </button>
            )}

            {profile.role === 'admin' && (
              <button
                onClick={() => setActiveTab('admin')}
                className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-[13px] font-bold transition cursor-pointer ${
                  activeTab === 'admin'
                    ? 'bg-violet-600 text-white shadow-sm'
                    : 'text-violet-200 hover:text-white hover:bg-slate-800'
                }`}
              >
                <Settings className="w-4 h-4" />
                Quản trị
              </button>
            )}
          </nav>
        </div>

        {/* Right Controls: Sync status + User */}
        <div className="flex items-center gap-3 shrink-0">
          <button
            onClick={() => syncAllOnline(profile.id, undefined, false)}
            disabled={syncing}
            title={
              lastSyncedAt
                ? `Đã lưu offline lúc: ${new Date(lastSyncedAt).toLocaleString('vi-VN')} — Bấm để đồng bộ bản mới nhất`
                : 'Bấm để đồng bộ dữ liệu mới nhất'
            }
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-medium transition cursor-pointer ${
              isOffline
                ? 'bg-amber-500/20 text-amber-300 border border-amber-400/30'
                : 'bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700'
            }`}
          >
            {syncing ? (
              <RefreshCw className="w-3.5 h-3.5 animate-spin text-blue-400" />
            ) : isOffline ? (
              <WifiOff className="w-3.5 h-3.5" />
            ) : (
              <Wifi className="w-3.5 h-3.5 text-emerald-400" />
            )}
            <span>{syncing ? 'Đang đồng bộ...' : isOffline ? 'Offline (Đã lưu)' : 'Đồng bộ'}</span>
          </button>

          <div className="flex items-center gap-2 pl-2 border-l border-slate-700">
            <div className="text-right leading-tight hidden sm:block">
              <div className="text-xs font-semibold flex items-center justify-end gap-1">
                {profile.role === 'admin' && <Shield className="w-3 h-3 text-indigo-400" />}
                <span>{profile.full_name || profile.email}</span>
              </div>
              <div className="text-[10px] text-slate-400">
                {profile.role === 'admin' ? 'Quản trị viên' : profile.department || 'Nhân viên'}
              </div>
            </div>
            <button
              onClick={handleLogout}
              title="Đăng xuất (sẽ xóa cache offline trên máy này)"
              className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
      </header>

      {isOffline && offlineDays >= STALE_AFTER_DAYS && (
        <div className="bg-amber-100 border-b border-amber-300 text-amber-950 px-5 py-2 text-[13px] flex items-center gap-2 shrink-0">
          <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0" />
          <span>
            Giá trên máy này đã <strong>{offlineDays} ngày</strong> chưa cập nhật. Hãy kết nối mạng và đồng bộ trước khi
            báo giá cho khách.
          </span>
        </div>
      )}

      {/* Active Workspace View */}
      <main className="flex-1 min-h-0 overflow-hidden">
        {activeTab === 'lookup' && (
          <LookupView
            categories={categories}
            versions={versions}
            itemsByVersion={itemsByVersion}
            notesByVersion={notesByVersion}
            cartonRates={cartonRates}
            isOffline={isOffline}
            selectedCategoryCode={selectedCategoryCode}
            onSelectCategory={setSelectedCategoryCode}
            onLoadVersionData={handleLoadVersionData}
            onOpenHistory={setHistoryItem}
          />
        )}

        {activeTab === 'documents' && <DocumentVaultView documents={documents} isOffline={isOffline} />}

        {activeTab === 'orders' && (
          <SaleOrdersView
            userId={profile.id}
            ownerLabel={profile.full_name || profile.username || profile.email}
            orders={saleOrders.orders}
            shipments={saleOrders.shipments}
            payments={saleOrders.payments}
            loading={saleOrders.loading}
            error={saleOrders.error}
            onRefresh={saleOrders.refresh}
            onPutOrder={saleOrders.putOrder}
            onPutShipment={saleOrders.putShipment}
            onPutPayment={saleOrders.putPayment}
            onToast={showToast}
          />
        )}

        {activeTab === 'apal' && (
          <ApalBookingView isOffline={isOffline} onToast={showToast} />
        )}

        {activeTab === 'cylinder' && cylinderRole && (
          <CylinderView
            role={cylinderRole}
            userId={profile.id}
            orders={cylinder.orders}
            error={cylinder.error}
            loaded={cylinder.loaded}
            onChanged={cylinder.putOrder}
            onRefresh={cylinder.refresh}
            onToast={showToast}
          />
        )}

        {activeTab === 'admin' && profile.role === 'admin' && (
          <AdminView
            categories={categories}
            versions={versions}
            itemsByVersion={itemsByVersion}
            notesByVersion={notesByVersion}
            documents={documents}
            userId={profile.id}
            onRefreshAll={async (cat) => {
              await syncAllOnline(profile.id, cat, false);
            }}
          />
        )}
      </main>

      {/* Per-item Price History Chart Modal */}
      <PriceHistoryModal item={historyItem} onClose={() => setHistoryItem(null)} />

      {/* Author & Copyright Modal (incl. 5-click Easter Egg) */}
      {aboutModal.open && (
        <AboutAuthorModal
          version={APP_VERSION}
          easterEgg={aboutModal.easterEgg}
          onClose={() => setAboutModal({ open: false, easterEgg: false })}
        />
      )}

      {/* Desktop Status Footer Bar */}
      <footer className="h-7 bg-slate-900/95 text-slate-400 border-t border-slate-800 px-4 flex items-center justify-between text-[11px] shrink-0 select-none">
        <div className="flex items-center gap-3">
          <span className="inline-flex items-center gap-1.5">
            <HardDrive className="w-3 h-3 text-emerald-400" />
            {isOffline ? (
              <span className="text-amber-300 font-medium">
                Đang xem Offline — Lưu lúc{' '}
                {lastSyncedAt ? new Date(lastSyncedAt).toLocaleString('vi-VN') : '—'}
              </span>
            ) : (
              <span>
                Đã lưu offline (tối đa 30 ngày)
                {lastSyncedAt
                  ? ` · Cập nhật: ${new Date(lastSyncedAt).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })}`
                  : ''}
              </span>
            )}
          </span>
          <span className="hidden md:inline text-slate-600">|</span>
          <span className="hidden md:inline">
            {totalCachedRows.toLocaleString('vi-VN')} dòng giá sẵn sàng offline
          </span>
        </div>
        <div className="flex items-center gap-3">
          <span className="hidden lg:inline">
            <kbd className="px-1 bg-slate-800 rounded text-slate-300">Ctrl+K</kbd> Tìm ·{' '}
            <kbd className="px-1 bg-slate-800 rounded text-slate-300">Esc</kbd> Xóa/Đóng ·{' '}
            <kbd className="px-1 bg-slate-800 rounded text-slate-300">Alt+1/2</kbd> Đổi tab
          </span>
          <button
            type="button"
            onClick={() => setAboutModal({ open: true, easterEgg: false })}
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-800 hover:bg-blue-900/70 text-amber-300 hover:text-amber-200 font-semibold transition cursor-pointer"
            title="Thông tin bản quyền & tác giả phần mềm"
          >
            <Award className="w-3 h-3" />
            <span>Crafted by Dan</span>
          </button>
          <button
            type="button"
            onClick={() => setUpdateCheckSignal((n) => n + 1)}
            disabled={checkingUpdate}
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white font-medium disabled:opacity-60 transition cursor-pointer"
            title="Kiểm tra xem có bản cập nhật phần mềm mới không"
          >
            <RefreshCw className={`w-3 h-3 ${checkingUpdate ? 'animate-spin text-indigo-400' : ''}`} />
            <span>{checkingUpdate ? 'Đang kiểm tra...' : 'Kiểm tra cập nhật'}</span>
          </button>
          <button
            type="button"
            onClick={handleVersionClick}
            className="text-slate-400 hover:text-slate-200 font-bold cursor-pointer"
            title="Phiên bản hiện tại"
          >
            {APP_VERSION}
          </button>
        </div>
      </footer>
    </div>
  );
};

export default App;
