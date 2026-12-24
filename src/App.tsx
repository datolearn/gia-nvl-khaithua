import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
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
} from 'lucide-react';
import type {
  PriceCategory,
  PriceDocument,
  PriceItem,
  PriceNote,
  PriceVersion,
  Profile,
} from '@/types';
import { supabase } from '@/lib/supabase';
import {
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
import { UpdateBanner } from '@/components/UpdateBanner';
import { LookupView } from '@/components/LookupView';
import { DocumentVaultView } from '@/components/DocumentVaultView';
import { AdminView } from '@/components/AdminView';
import { PriceHistoryModal } from '@/components/PriceHistoryModal';
import {
  AboutAuthorModal,
  GoodbyeOverlay,
  WelcomeToast,
  getGoodbyeWish,
  getWelcomeWish,
} from '@/components/AuthorBrandingModals';

const APP_VERSION = 'v1.0.19';

type MainTab = 'lookup' | 'documents' | 'admin';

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

  const [syncing, setSyncing] = useState(false);
  const [isOffline, setIsOffline] = useState(false);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [syncToast, setSyncToast] = useState<string | null>(null);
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
  const profileRef = useRef(profile);
  profileRef.current = profile;

  const showToast = useCallback((msg: string) => {
    setSyncToast(msg);
    setTimeout(() => setSyncToast((prev) => (prev === msg ? null : prev)), 4000);
  }, []);

  const applySnapshot = useCallback((snap: {
    profile: Profile;
    categories: PriceCategory[];
    versions: PriceVersion[];
    itemsByVersion: Record<string, PriceItem[]>;
    notesByVersion: Record<string, PriceNote[]>;
    documents: PriceDocument[];
    lastSyncedAt: string;
  }) => {
    setProfile(snap.profile);
    setCategories(snap.categories);
    setVersions(snap.versions);
    setItemsByVersion(snap.itemsByVersion);
    setNotesByVersion(snap.notesByVersion);
    setDocuments(snap.documents);
    setLastSyncedAt(snap.lastSyncedAt);
    if (
      snap.categories.length > 0 &&
      !snap.categories.some((c) => c.code === selectedCategoryRef.current)
    ) {
      setSelectedCategoryCode(snap.categories[0].code);
    }
  }, []);

  const syncAllOnline = useCallback(
    async (userId: string, focusCategory?: string, silent = false) => {
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        setIsOffline(true);
        return;
      }

      setSyncing(true);
      try {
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
          setAuthError('Tài khoản của bạn đã bị khóa bởi Quản trị viên. Dữ liệu cục bộ đã được xóa.');
          return;
        }
        setProfile(prof);
        setAuthError(null);

        // 2. Fetch catalog metadata
        const prevSig = getVersionSignature(categoriesRef.current);
        const [cats, vers, docs] = await Promise.all([
          fetchCategories(),
          fetchVersions(),
          fetchDocuments(),
        ]);
        const nextSig = getVersionSignature(cats);

        // 3. Delta sync: reuse already-cached active versions, only download changed/new versions!
        const activeVersionIds = Array.from(
          new Set(cats.map((c) => c.active_version_id).filter((id): id is string => Boolean(id)))
        );

        const nextItemsMap: Record<string, PriceItem[]> = {};
        const nextNotesMap: Record<string, PriceNote[]> = {};
        let downloadedCount = 0;

        await Promise.all(
          activeVersionIds.map(async (vid) => {
            const cachedItems = itemsByVersionRef.current[vid];
            const cachedNotes = notesByVersionRef.current[vid];
            if (silent && cachedItems && cachedItems.length > 0 && cachedNotes) {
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
            downloadedCount += 1;
          })
        );

        const nowIso = new Date().toISOString();
        setCategories(cats);
        setVersions(vers);
        setItemsByVersion((prev) => ({ ...prev, ...nextItemsMap }));
        setNotesByVersion((prev) => ({ ...prev, ...nextNotesMap }));
        setDocuments(docs);
        setLastSyncedAt(nowIso);
        setIsOffline(false);

        if (focusCategory) {
          setSelectedCategoryCode(focusCategory);
        } else if (cats.length > 0 && !cats.some((c) => c.code === selectedCategoryRef.current)) {
          setSelectedCategoryCode(cats[0].code);
        }

        // 4. Persist FULL active snapshot into IndexedDB for instant offline viewing
        await saveOfflineSnapshot({
          userId,
          profile: prof,
          lastSyncedAt: nowIso,
          categories: cats,
          versions: vers,
          itemsByVersion: nextItemsMap,
          notesByVersion: nextNotesMap,
          documents: docs,
        });

        if (downloadedCount > 0 && prevSig && prevSig !== nextSig) {
          showToast('Đã tự động cập nhật bảng giá mới nhất và lưu sẵn để xem offline!');
        } else if (!silent) {
          showToast('Đã đồng bộ & lưu offline thành công.');
        }
      } catch (err) {
        // Network unreachable / timeout -> stay or fall back cleanly to offline cache
        const cached = await loadOfflineSnapshot(userId);
        if (cached && cached.profile.is_active) {
          applySnapshot(cached);
          setIsOffline(true);
        } else {
          console.error('Sync failed:', err);
        }
      } finally {
        setSyncing(false);
      }
    },
    [applySnapshot, showToast]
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
        if (sessionUserId) {
          // Silently check for new price versions in the background
          syncAllOnline(sessionUserId, undefined, true);
        } else {
          setIsOffline(true);
        }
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
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, [syncAllOnline]);

  // Ergonomic desktop shortcuts: Alt+1/2/3 to switch main tabs
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (!e.altKey || !profile) return;
      if (e.key === '1') setActiveTab('lookup');
      else if (e.key === '2') setActiveTab('documents');
      else if (e.key === '3' && profile.role === 'admin') setActiveTab('admin');
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [profile]);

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

  const totalCachedRows = Object.values(itemsByVersion).reduce((sum, arr) => sum + arr.length, 0);

  return (
    <div className="h-screen flex flex-col bg-slate-50 overflow-hidden">
      <UpdateBanner />

      {/* Startup Welcome Wish Toast */}
      {welcomeWish && (
        <WelcomeToast
          message={welcomeWish}
          userName={profile.full_name || profile.username || undefined}
          onClose={() => setWelcomeWish(null)}
        />
      )}

      {/* Closing Goodbye Wish Overlay */}
      {goodbyeWish && <GoodbyeOverlay message={goodbyeWish} onCloseNow={forceCloseWindow} />}

      {/* Sync Toast Notification */}
      {syncToast && (
        <div className="fixed bottom-10 right-5 z-50 flex items-center gap-2 px-4 py-2.5 rounded-xl bg-slate-900 text-white text-xs font-semibold shadow-xl border border-slate-700">
          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          <span>{syncToast}</span>
        </div>
      )}

      {/* Top Desktop App Header */}
      <header className="h-[60px] bg-gradient-to-r from-slate-900 via-slate-900 to-blue-950 text-white px-5 flex items-center justify-between gap-4 shrink-0 shadow-md border-b border-slate-800">
        <div className="flex items-center gap-6 min-w-0">
          <div className="flex items-center gap-3 shrink-0">
            <div className="w-9 h-9 rounded-xl bg-blue-600 flex items-center justify-center font-extrabold text-base tracking-tight shadow-sm">
              KT
            </div>
            <div className="leading-tight">
              <div className="text-[15px] font-bold tracking-tight">KHO GIÁ NGUYÊN LIỆU</div>
              <div className="text-[11px] text-slate-300">Khải Thừa Việt Nam</div>
            </div>
          </div>

          <nav className="flex items-center gap-1.5">
            <button
              onClick={() => setActiveTab('lookup')}
              className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-[13.5px] font-bold transition cursor-pointer ${
                activeTab === 'lookup'
                  ? 'bg-blue-600 text-white shadow-sm'
                  : 'text-slate-200 hover:text-white hover:bg-slate-800'
              }`}
            >
              <Search className="w-4 h-4" />
              Tra cứu Bảng giá
            </button>

            <button
              onClick={() => setActiveTab('documents')}
              className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-[13.5px] font-bold transition cursor-pointer ${
                activeTab === 'documents'
                  ? 'bg-emerald-600 text-white shadow-sm'
                  : 'text-slate-200 hover:text-white hover:bg-slate-800'
              }`}
            >
              <FolderOpen className="w-4 h-4" />
              Kho Tài liệu gốc
              <span className="ml-0.5 px-2 py-0.5 rounded-full bg-white/20 text-[11px]">
                {documents.length}
              </span>
            </button>

            {profile.role === 'admin' && (
              <button
                onClick={() => setActiveTab('admin')}
                className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-[13.5px] font-bold transition cursor-pointer ${
                  activeTab === 'admin'
                    ? 'bg-violet-600 text-white shadow-sm'
                    : 'text-violet-200 hover:text-white hover:bg-slate-800'
                }`}
              >
                <Settings className="w-4 h-4" />
                Quản trị (Admin)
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

      {/* Active Workspace View */}
      <main className="flex-1 min-h-0 overflow-hidden">
        {activeTab === 'lookup' && (
          <LookupView
            categories={categories}
            versions={versions}
            itemsByVersion={itemsByVersion}
            notesByVersion={notesByVersion}
            selectedCategoryCode={selectedCategoryCode}
            onSelectCategory={setSelectedCategoryCode}
            onLoadVersionData={handleLoadVersionData}
            onOpenHistory={setHistoryItem}
          />
        )}

        {activeTab === 'documents' && <DocumentVaultView documents={documents} />}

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
