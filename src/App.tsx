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
  PackageCheck,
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
import { PurchaseWorkspace } from '@/components/purchase/PurchaseWorkspace';
import { canUsePrices, defaultTab, roleLabel, visibleTabs, type MainTab } from '@/lib/roles';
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
  const [requestedDoc, setRequestedDoc] = useState<PriceDocument | null>(null);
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

  const hasPrices = profile ? canUsePrices(profile.role) : false;
  // Thu mua & Kho never load Sale data
  const saleOrders = useSaleOrders(profile && hasPrices ? profile.id : null);
  const saleDelayCount = saleOrders.orders.filter((o) => computeOrderSchedule(o).state === 'delay').length;

  // Each role only sees its own tabs; a tab it may no longer use falls back to its home tab
  const allowedTabs: MainTab[] = profile ? visibleTabs(profile.role, Boolean(cylinderRole)) : [];
  const tab: MainTab = profile
    ? allowedTabs.includes(activeTab)
      ? activeTab
      : defaultTab(profile.role, Boolean(cylinderRole))
    : activeTab;
  useEffect(() => {
    if (tab !== activeTab) setActiveTab(tab);
  }, [tab, activeTab]);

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

        // Thu mua & Kho must not download or keep any Sale price data on this machine
        if (!canUsePrices(prof.role)) {
          await clearOfflineSnapshot();
          setCategories([]);
          setVersions([]);
          setItemsByVersion({});
          setNotesByVersion({});
          setDocuments([]);
          setCartonRates(null);
          setLastSyncedAt(null);
          setIsOffline(false);
          return;
        }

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

  // Ergonomic desktop shortcuts: Alt+number to switch main tabs
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (!e.altKey || !profile) return;
      const order = visibleTabs(profile.role, Boolean(cylinderRole));
      const index = Number(e.key) - 1;
      if (Number.isInteger(index) && index >= 0 && index < order.length) setActiveTab(order[index]);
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

  const handleJumpToDocument = useCallback((doc: PriceDocument) => {
    setRequestedDoc(doc);
    setActiveTab('documents');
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
    setRequestedDoc(null);
    setCartonRates(null);
    setLastSyncedAt(null);
    setIsOffline(false);
    setActiveTab('lookup');
  };

  if (booting) {
    const bootWish = welcomeWish || getWelcomeWish();
    return (
      <div className="h-screen flex flex-col items-center justify-center bg-gradient-to-br from-[#0B192C] via-[#13294B] to-[#0B192C] p-6">
        <div className="w-full max-w-[440px] rounded-2xl bg-white shadow-2xl shadow-slate-950/50 overflow-hidden border border-white/15 text-center">
          <div className="bg-gradient-to-r from-[#0F213B] via-[#173359] to-[#1D4ED8] px-6 py-5 text-white">
            <div className="flex justify-end mb-1">
              <span className="px-2 py-0.5 rounded-md bg-white/15 border border-white/20 text-[11px] font-semibold text-blue-50 font-mono">
                {APP_VERSION}
              </span>
            </div>
            <div className="w-12 h-12 mx-auto rounded-2xl bg-white/15 border border-white/25 flex items-center justify-center mb-3">
              <Loader2 className="w-6 h-6 animate-spin text-amber-300" />
            </div>
            <div className="text-[15.5px] font-bold">Đang đồng bộ dữ liệu KHO GIÁ NGUYÊN LIỆU...</div>
            <div className="text-xs text-blue-100/90 mt-1">
              Vui lòng đợi trong giây lát để cập nhật bảng giá mới nhất
            </div>
          </div>

          <div className="p-6 space-y-3">
            <div className="p-4 rounded-xl bg-amber-50/90 border border-amber-200/80 text-left flex items-start gap-2.5">
              <Sparkles className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <p className="text-[13.5px] font-semibold text-slate-800 leading-relaxed">{bootWish}</p>
                <div className="text-xs text-amber-800/90 flex items-center gap-1">
                  <Coffee className="w-3.5 h-3.5" />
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
        <LoginScreen version={APP_VERSION} externalError={authError} onSuccess={bootstrapSession} />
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
        <div className="flex items-center gap-2.5 px-4 py-2.5 rounded-xl bg-[#0F213B]/95 text-white text-[13px] font-semibold shadow-xl border border-white/15 backdrop-blur-xs max-w-md">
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
      <header className="h-[58px] bg-gradient-to-r from-[#0F213B] via-[#142B4D] to-[#18355E] text-white px-4 flex items-center justify-between gap-3 shrink-0 shadow-sm border-b border-white/10">
        <div className="flex items-center gap-3.5 min-w-0 flex-1">
          <div className="flex items-center gap-2.5 shrink-0">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-blue-500 to-blue-700 ring-1 ring-white/20 flex items-center justify-center font-extrabold text-[15px] tracking-tight shadow-xs">
              KT
            </div>
            <div className="leading-tight hidden xl:block">
              <div className="text-[13.5px] font-bold tracking-tight text-white">KHO GIÁ NVL</div>
              <div className="text-[11px] text-blue-200/80">Khải Thừa Việt Nam</div>
            </div>
          </div>

          <div className="hidden xl:block w-px h-6 bg-white/15 shrink-0" />

          <nav
            aria-label="Điều hướng chính"
            className="flex items-center gap-0.5 p-1 rounded-xl bg-white/[0.06] border border-white/10 whitespace-nowrap overflow-x-auto no-scrollbar min-w-0"
          >
            {hasPrices && (
            <>
            <button
              type="button"
              onClick={() => setActiveTab('lookup')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[13px] font-semibold transition cursor-pointer shrink-0 ${
                tab === 'lookup'
                  ? 'bg-blue-600 text-white shadow-xs ring-1 ring-white/20'
                  : 'text-slate-200/90 hover:text-white hover:bg-white/10'
              }`}
            >
              <Search className="w-4 h-4 shrink-0" />
              Bảng giá
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('documents')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[13px] font-semibold transition cursor-pointer shrink-0 ${
                tab === 'documents'
                  ? 'bg-blue-600 text-white shadow-xs ring-1 ring-white/20'
                  : 'text-slate-200/90 hover:text-white hover:bg-white/10'
              }`}
            >
              <FolderOpen className="w-4 h-4 shrink-0" />
              Tài liệu gốc
              <span
                className={`ml-0.5 px-1.5 py-0.5 rounded-full text-[11px] font-bold leading-none font-mono ${
                  tab === 'documents'
                    ? 'bg-white/25 text-white'
                    : 'bg-white/12 text-blue-100'
                }`}
              >
                {documents.length}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('orders')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[13px] font-semibold transition cursor-pointer shrink-0 ${
                tab === 'orders'
                  ? 'bg-blue-600 text-white shadow-xs ring-1 ring-white/20'
                  : 'text-slate-200/90 hover:text-white hover:bg-white/10'
              }`}
              title="Sổ theo dõi đơn hàng cá nhân — Chỉ mình bạn thấy"
            >
              <ClipboardList className="w-4 h-4 shrink-0" />
              Đơn hàng
              {saleDelayCount > 0 && (
                <span
                  title={`${saleDelayCount} đơn trễ ETD (DELAY)`}
                  className="ml-0.5 px-1.5 py-0.5 rounded-full bg-rose-500 text-white text-[11px] font-bold leading-none font-mono"
                >
                  {saleDelayCount}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('apal')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[13px] font-semibold transition cursor-pointer shrink-0 ${
                tab === 'apal'
                  ? 'bg-blue-600 text-white shadow-xs ring-1 ring-white/20'
                  : 'text-slate-200/90 hover:text-white hover:bg-white/10'
              }`}
              title="Cổng Booking APAL (Google Form)"
            >
              <Ship className="w-4 h-4 shrink-0" />
              Booking APAL
            </button>
            </>
            )}

            {cylinderRole && (
              <button
                type="button"
                onClick={() => setActiveTab('cylinder')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[13px] font-semibold transition cursor-pointer shrink-0 ${
                  tab === 'cylinder'
                    ? 'bg-blue-600 text-white shadow-xs ring-1 ring-white/20'
                    : 'text-slate-200/90 hover:text-white hover:bg-white/10'
                }`}
              >
                <Cylinder className="w-4 h-4 shrink-0" />
                Đặt trục in
                {cylinderWaiting > 0 && (
                  <span
                    title={`${cylinderWaiting} đơn chờ nhận`}
                    className="ml-0.5 px-1.5 py-0.5 rounded-full bg-rose-500 text-white text-[11px] font-bold leading-none font-mono"
                  >
                    {cylinderWaiting}
                  </span>
                )}
              </button>
            )}

            {allowedTabs.includes('purchase') && (
              <button
                type="button"
                onClick={() => setActiveTab('purchase')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[13px] font-semibold transition cursor-pointer shrink-0 ${
                  tab === 'purchase'
                    ? 'bg-blue-600 text-white shadow-xs ring-1 ring-white/20'
                    : 'text-slate-200/90 hover:text-white hover:bg-white/10'
                }`}
                title={
                  profile.role === 'staff'
                    ? 'Theo dõi tiến độ các đơn thu mua gắn tên bạn'
                    : 'Thu mua & Kho — đơn mua và hàng về'
                }
              >
                <PackageCheck className="w-4 h-4 shrink-0" />
                {profile.role === 'staff'
                  ? 'Theo dõi thu mua'
                  : profile.role === 'procurement'
                    ? 'Thu mua'
                    : profile.role === 'warehouse'
                      ? 'Kho'
                      : 'Thu mua & Kho'}
              </button>
            )}

            {profile.role === 'admin' && (
              <button
                type="button"
                onClick={() => setActiveTab('admin')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[13px] font-semibold transition cursor-pointer shrink-0 ${
                  tab === 'admin'
                    ? 'bg-blue-600 text-white shadow-xs ring-1 ring-white/20'
                    : 'text-slate-200/90 hover:text-white hover:bg-white/10'
                }`}
              >
                <Settings className="w-4 h-4 shrink-0" />
                Quản trị
              </button>
            )}
          </nav>
        </div>

        {/* Right Controls: Sync status + User */}
        <div className="flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => syncAllOnline(profile.id, undefined, false)}
            disabled={syncing}
            title={
              lastSyncedAt
                ? `Đã lưu offline lúc: ${new Date(lastSyncedAt).toLocaleString('vi-VN')} — Bấm để đồng bộ bản mới nhất`
                : 'Bấm để đồng bộ dữ liệu mới nhất'
            }
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer ${
              isOffline
                ? 'bg-amber-500/20 text-amber-200 border border-amber-400/35 hover:bg-amber-500/30'
                : 'bg-white/[0.08] hover:bg-white/15 text-slate-100 border border-white/12'
            }`}
          >
            {syncing ? (
              <RefreshCw className="w-3.5 h-3.5 animate-spin text-sky-300" />
            ) : isOffline ? (
              <WifiOff className="w-3.5 h-3.5 text-amber-300" />
            ) : (
              <Wifi className="w-3.5 h-3.5 text-emerald-400" />
            )}
            <span>{syncing ? 'Đang đồng bộ...' : isOffline ? 'Offline' : 'Đồng bộ'}</span>
          </button>

          <div className="flex items-center gap-2 pl-2.5 border-l border-white/15">
            <div className="text-right leading-tight hidden sm:block">
              <div className="text-xs font-semibold text-white flex items-center justify-end gap-1">
                {profile.role === 'admin' && <Shield className="w-3.5 h-3.5 text-sky-300 shrink-0" />}
                <span className="max-w-[140px] truncate">{profile.full_name || profile.email}</span>
              </div>
              <div className="text-[11px] text-blue-200/80">
                {profile.role === 'admin' ? 'Quản trị viên' : profile.department || roleLabel(profile.role)}
              </div>
            </div>
            <button
              type="button"
              onClick={handleLogout}
              aria-label="Đăng xuất"
              title="Đăng xuất (sẽ xóa cache offline trên máy này)"
              className="p-2 rounded-lg text-slate-300 hover:text-rose-200 hover:bg-rose-500/20 transition cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
      </header>

      {isOffline && offlineDays >= STALE_AFTER_DAYS && (
        <div className="bg-amber-50 border-b border-amber-200 text-amber-950 px-5 py-2 text-[13px] flex items-center gap-2 shrink-0">
          <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
          <span>
            Giá trên máy này đã <strong>{offlineDays} ngày</strong> chưa cập nhật. Hãy kết nối mạng và đồng bộ trước khi
            báo giá cho khách.
          </span>
        </div>
      )}

      {/* Active Workspace View */}
      <main className="flex-1 min-h-0 overflow-hidden">
        {tab === 'lookup' && (
          <LookupView
            categories={categories}
            versions={versions}
            itemsByVersion={itemsByVersion}
            notesByVersion={notesByVersion}
            cartonRates={cartonRates}
            documents={documents}
            isOffline={isOffline}
            selectedCategoryCode={selectedCategoryCode}
            onSelectCategory={setSelectedCategoryCode}
            onLoadVersionData={handleLoadVersionData}
            onOpenHistory={setHistoryItem}
            onOpenDocument={handleJumpToDocument}
          />
        )}

        {tab === 'documents' && (
          <DocumentVaultView
            documents={documents}
            isOffline={isOffline}
            initialDoc={requestedDoc}
            onConsumedInitialDoc={() => setRequestedDoc(null)}
          />
        )}

        {tab === 'orders' && (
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

        {tab === 'apal' && (
          <ApalBookingView isOffline={isOffline} onToast={showToast} />
        )}

        {tab === 'cylinder' && cylinderRole && (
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

        {tab === 'purchase' && <PurchaseWorkspace profile={profile} onToast={showToast} />}

        {tab === 'admin' && profile.role === 'admin' && (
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
      <footer className="h-8 bg-[#0F213B] text-slate-300 border-t border-white/10 px-4 flex items-center justify-between gap-3 text-xs shrink-0 select-none">
        <div className="flex items-center gap-3 min-w-0">
          <span className="inline-flex items-center gap-1.5 min-w-0">
            <span
              className={`w-2 h-2 rounded-full shrink-0 ${
                isOffline ? 'bg-amber-400' : 'bg-emerald-400'
              }`}
            />
            <HardDrive className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            {isOffline ? (
              <span className="text-amber-300 font-medium truncate">
                Đang xem Offline — Lưu lúc{' '}
                {lastSyncedAt ? new Date(lastSyncedAt).toLocaleString('vi-VN') : '—'}
              </span>
            ) : (
              <span className="truncate">
                {hasPrices ? 'Đã lưu offline (30 ngày)' : 'Làm việc trực tuyến'}
                {lastSyncedAt
                  ? ` · Đồng bộ lúc ${new Date(lastSyncedAt).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })}`
                  : ''}
              </span>
            )}
          </span>
          {hasPrices && (
            <>
              <span className="hidden md:inline text-white/20">|</span>
              <span className="hidden md:inline text-slate-400 font-mono">
                {totalCachedRows.toLocaleString('vi-VN')} dòng giá sẵn sàng
              </span>
            </>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <span className="hidden xl:inline-flex items-center gap-2 text-[11.5px] text-slate-400 mr-1">
            <span>
              <kbd className="px-1.5 py-0.5 bg-white/10 border border-white/10 rounded text-slate-200 font-mono">Ctrl+K</kbd> Tìm
            </span>
            <span>
              <kbd className="px-1.5 py-0.5 bg-white/10 border border-white/10 rounded text-slate-200 font-mono">Esc</kbd> Đóng
            </span>
            <span>
              <kbd className="px-1.5 py-0.5 bg-white/10 border border-white/10 rounded text-slate-200 font-mono">Alt+số</kbd> Đổi tab
            </span>
          </span>
          <button
            type="button"
            onClick={() => setAboutModal({ open: true, easterEgg: false })}
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-white/[0.07] hover:bg-white/15 border border-white/10 text-amber-300 hover:text-amber-200 font-semibold transition cursor-pointer"
            title="Thông tin bản quyền & tác giả phần mềm"
          >
            <Award className="w-3.5 h-3.5" />
            <span>Crafted by Dan</span>
          </button>
          <button
            type="button"
            onClick={() => setUpdateCheckSignal((n) => n + 1)}
            disabled={checkingUpdate}
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-white/[0.07] hover:bg-white/15 border border-white/10 text-slate-200 hover:text-white font-medium disabled:opacity-60 transition cursor-pointer"
            title="Kiểm tra xem có bản cập nhật phần mềm mới không"
          >
            <RefreshCw className={`w-3 h-3 ${checkingUpdate ? 'animate-spin text-sky-300' : ''}`} />
            <span>{checkingUpdate ? 'Đang kiểm tra...' : 'Kiểm tra cập nhật'}</span>
          </button>
          <button
            type="button"
            onClick={handleVersionClick}
            className="px-1.5 py-0.5 rounded-md text-slate-300 hover:text-white hover:bg-white/10 font-bold font-mono transition cursor-pointer"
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
