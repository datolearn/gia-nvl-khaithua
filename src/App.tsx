import React, { useCallback, useEffect, useState } from 'react';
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
  loadOfflineSnapshot,
  saveOfflineSnapshot,
} from '@/lib/offlineCache';
import { LoginScreen } from '@/components/LoginScreen';
import { UpdateBanner } from '@/components/UpdateBanner';
import { LookupView } from '@/components/LookupView';
import { DocumentVaultView } from '@/components/DocumentVaultView';
import { AdminView } from '@/components/AdminView';
import { PriceHistoryModal } from '@/components/PriceHistoryModal';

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
  const [historyItem, setHistoryItem] = useState<PriceItem | null>(null);

  const syncAllOnline = useCallback(async (userId: string, focusCategory?: string) => {
    setSyncing(true);
    try {
      // 1. Always verify account active status first (instant lockout protection)
      const prof = await fetchMyProfile(userId);
      if (!prof || !prof.is_active) {
        await clearOfflineSnapshot();
        await supabase.auth.signOut();
        setProfile(null);
        setAuthError('Tài khoản của bạn đã bị khóa bởi Quản trị viên. Dữ liệu cục bộ đã được xóa.');
        return;
      }
      setProfile(prof);
      setAuthError(null);
      setIsOffline(false);

      // 2. Fetch catalog metadata
      const [cats, vers, docs] = await Promise.all([
        fetchCategories(),
        fetchVersions(),
        fetchDocuments(),
      ]);

      // 3. Fetch active version items & notes for all categories that have published data
      const activeVersionIds = Array.from(
        new Set(cats.map((c) => c.active_version_id).filter((id): id is string => Boolean(id)))
      );

      const itemsMap: Record<string, PriceItem[]> = {};
      const notesMap: Record<string, PriceNote[]> = {};

      await Promise.all(
        activeVersionIds.map(async (vid) => {
          const [items, notes] = await Promise.all([
            fetchItemsByVersion(vid),
            fetchNotesByVersion(vid),
          ]);
          itemsMap[vid] = items;
          notesMap[vid] = notes;
        })
      );

      const nowIso = new Date().toISOString();
      setCategories(cats);
      setVersions(vers);
      setItemsByVersion((prev) => ({ ...prev, ...itemsMap }));
      setNotesByVersion((prev) => ({ ...prev, ...notesMap }));
      setDocuments(docs);
      setLastSyncedAt(nowIso);

      if (focusCategory) {
        setSelectedCategoryCode(focusCategory);
      } else if (cats.length > 0 && !cats.some((c) => c.code === selectedCategoryCode)) {
        setSelectedCategoryCode(cats[0].code);
      }

      // 4. Persist encrypted-by-OS-user IndexedDB offline snapshot
      await saveOfflineSnapshot({
        userId,
        profile: prof,
        lastSyncedAt: nowIso,
        categories: cats,
        versions: vers,
        itemsByVersion: itemsMap,
        notesByVersion: notesMap,
        documents: docs,
      });
    } catch (err) {
      // Offline fallback if network is unreachable
      const cached = await loadOfflineSnapshot(userId);
      if (cached && cached.profile.is_active) {
        setProfile(cached.profile);
        setCategories(cached.categories);
        setVersions(cached.versions);
        setItemsByVersion(cached.itemsByVersion);
        setNotesByVersion(cached.notesByVersion);
        setDocuments(cached.documents);
        setLastSyncedAt(cached.lastSyncedAt);
        setIsOffline(true);
      } else {
        console.error('Sync failed:', err);
      }
    } finally {
      setSyncing(false);
    }
  }, [selectedCategoryCode]);

  const bootstrapSession = useCallback(async () => {
    setBooting(true);
    try {
      const { data } = await supabase.auth.getSession();
      const userId = data.session?.user?.id;
      if (userId) {
        await syncAllOnline(userId);
      } else {
        setProfile(null);
      }
    } catch {
      const cached = await loadOfflineSnapshot();
      if (cached) {
        setProfile(cached.profile);
        setCategories(cached.categories);
        setVersions(cached.versions);
        setItemsByVersion(cached.itemsByVersion);
        setNotesByVersion(cached.notesByVersion);
        setDocuments(cached.documents);
        setLastSyncedAt(cached.lastSyncedAt);
        setIsOffline(true);
      }
    } finally {
      setBooting(false);
    }
  }, [syncAllOnline]);

  useEffect(() => {
    bootstrapSession();
  }, [bootstrapSession]);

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
    setActiveTab('lookup');
  };

  if (booting) {
    return (
      <div className="h-screen flex flex-col items-center justify-center bg-slate-50 text-slate-600 gap-3">
        <Loader2 className="w-8 h-8 animate-spin text-blue-700" />
        <div className="text-sm font-semibold">Đang đồng bộ dữ liệu bảng giá Khải Thừa...</div>
      </div>
    );
  }

  if (!profile) {
    return <LoginScreen externalError={authError} onSuccess={bootstrapSession} />;
  }

  return (
    <div className="h-screen flex flex-col bg-slate-50 overflow-hidden">
      <UpdateBanner />

      {/* Top Desktop App Header */}
      <header className="h-14 bg-slate-900 text-white px-4 flex items-center justify-between gap-4 shrink-0 shadow-sm">
        <div className="flex items-center gap-6 min-w-0">
          <div className="flex items-center gap-2.5 shrink-0">
            <div className="w-8 h-8 rounded-lg bg-blue-600 flex items-center justify-center font-extrabold text-sm tracking-tight">
              KT
            </div>
            <div className="leading-tight">
              <div className="text-sm font-bold tracking-tight">Bảng Giá NVL</div>
              <div className="text-[10px] text-slate-400">Khải Thừa Việt Nam</div>
            </div>
          </div>

          <nav className="flex items-center gap-1">
            <button
              onClick={() => setActiveTab('lookup')}
              className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer ${
                activeTab === 'lookup'
                  ? 'bg-blue-600 text-white'
                  : 'text-slate-300 hover:text-white hover:bg-slate-800'
              }`}
            >
              <Search className="w-3.5 h-3.5" />
              Tra cứu Bảng giá
            </button>

            <button
              onClick={() => setActiveTab('documents')}
              className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer ${
                activeTab === 'documents'
                  ? 'bg-blue-600 text-white'
                  : 'text-slate-300 hover:text-white hover:bg-slate-800'
              }`}
            >
              <FolderOpen className="w-3.5 h-3.5" />
              Kho Tài liệu gốc
              <span className="ml-0.5 px-1.5 py-0.2 rounded-full bg-white/15 text-[10px]">
                {documents.length}
              </span>
            </button>

            {profile.role === 'admin' && (
              <button
                onClick={() => setActiveTab('admin')}
                className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer ${
                  activeTab === 'admin'
                    ? 'bg-indigo-600 text-white'
                    : 'text-indigo-200 hover:text-white hover:bg-slate-800'
                }`}
              >
                <Settings className="w-3.5 h-3.5" />
                Quản trị (Admin)
              </button>
            )}
          </nav>
        </div>

        {/* Right Controls: Sync status + User */}
        <div className="flex items-center gap-3 shrink-0">
          <button
            onClick={() => syncAllOnline(profile.id)}
            disabled={syncing}
            title={
              lastSyncedAt
                ? `Đồng bộ gần nhất: ${new Date(lastSyncedAt).toLocaleString('vi-VN')}`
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
            <span>{syncing ? 'Đang đồng bộ...' : isOffline ? 'Offline (Cache)' : 'Đồng bộ'}</span>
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
              title="Đăng xuất"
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
            documents={documents}
            userId={profile.id}
            onRefreshAll={async (cat) => {
              await syncAllOnline(profile.id, cat);
            }}
          />
        )}
      </main>

      {/* Per-item Price History Chart Modal */}
      <PriceHistoryModal item={historyItem} onClose={() => setHistoryItem(null)} />

      {/* Desktop Status Footer Bar */}
      <footer className="h-7 bg-slate-900/95 text-slate-400 border-t border-slate-800 px-4 flex items-center justify-between text-[11px] shrink-0 select-none">
        <div className="flex items-center gap-3">
          <span>
            {isOffline ? 'Chế độ Offline (Cache)' : 'Đã kết nối Cloud'}
            {lastSyncedAt ? ` · Đồng bộ: ${new Date(lastSyncedAt).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })}` : ''}
          </span>
          <span className="hidden md:inline text-slate-600">|</span>
          <span className="hidden md:inline">
            {Object.values(itemsByVersion).reduce((sum, arr) => sum + arr.length, 0).toLocaleString('vi-VN')} dòng giá trong bộ nhớ
          </span>
        </div>
        <div className="flex items-center gap-3">
          <span className="hidden lg:inline">
            <kbd className="px-1 bg-slate-800 rounded text-slate-300">Ctrl+K</kbd> Tìm ·{' '}
            <kbd className="px-1 bg-slate-800 rounded text-slate-300">Esc</kbd> Xóa/Đóng ·{' '}
            <kbd className="px-1 bg-slate-800 rounded text-slate-300">Alt+1/2</kbd> Đổi tab
          </span>
          <span className="text-slate-500 font-mono">v1.0.4</span>
        </div>
      </footer>
    </div>
  );
};

export default App;
