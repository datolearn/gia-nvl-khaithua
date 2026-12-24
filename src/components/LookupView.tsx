import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Search,
  TrendingUp,
  TrendingDown,
  LineChart as LineChartIcon,
  Info,
  SlidersHorizontal,
  ChevronDown,
  ChevronUp,
  Layers,
  Calendar,
  X,
} from 'lucide-react';
import type { PriceCategory, PriceItem, PriceNote, PriceVersion } from '@/types';
import { formatDateVN, formatMoney, removeVietnameseTones } from '@/lib/text';

interface LookupViewProps {
  categories: PriceCategory[];
  versions: PriceVersion[];
  itemsByVersion: Record<string, PriceItem[]>;
  notesByVersion: Record<string, PriceNote[]>;
  selectedCategoryCode: string;
  onSelectCategory: (code: string) => void;
  onLoadVersionData: (versionId: string) => Promise<void>;
  onOpenHistory: (item: PriceItem) => void;
}

const GROUP_LABELS: Record<string, string> = {
  manh: 'Manh PP',
  gia_cong: 'Gia công May / Cắt',
  nvl_phu: 'NVL Phụ trợ',
  tham_khao: 'Thùng & XNK',
};

export const LookupView: React.FC<LookupViewProps> = ({
  categories,
  versions,
  itemsByVersion,
  notesByVersion,
  selectedCategoryCode,
  onSelectCategory,
  onLoadVersionData,
  onOpenHistory,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [searchAllCategories, setSearchAllCategories] = useState(false);
  const [selectedSubGroup, setSelectedSubGroup] = useState<string>('ALL');
  const [selectedSection, setSelectedSection] = useState<string>('ALL');
  const [selectedGsm, setSelectedGsm] = useState<string>('ALL');
  const [selectedWidth, setSelectedWidth] = useState<string>('ALL');
  const [selectedVersionId, setSelectedVersionId] = useState<string>('');
  const [showNotes, setShowNotes] = useState(true);
  const [pageSize, setPageSize] = useState(150);
  const searchRef = useRef<HTMLInputElement>(null);

  const selectedCategory = useMemo(
    () => categories.find((c) => c.code === selectedCategoryCode) ?? categories[0],
    [categories, selectedCategoryCode]
  );

  const categoryVersions = useMemo(
    () => versions.filter((v) => v.category_code === selectedCategory?.code),
    [versions, selectedCategory]
  );

  // Sync active version when category changes
  useEffect(() => {
    if (!selectedCategory) return;
    const activeId = selectedCategory.active_version_id ?? categoryVersions[0]?.id ?? '';
    setSelectedVersionId(activeId);
    setSelectedSubGroup('ALL');
    setSelectedSection('ALL');
    setSelectedGsm('ALL');
    setSelectedWidth('ALL');
    setPageSize(150);
  }, [selectedCategory?.code, selectedCategory?.active_version_id]);

  // Lazy load version data if user picked an older version not yet in memory
  useEffect(() => {
    if (selectedVersionId && !itemsByVersion[selectedVersionId]) {
      onLoadVersionData(selectedVersionId);
    }
  }, [selectedVersionId, itemsByVersion, onLoadVersionData]);

  // Keyboard shortcut Ctrl+K to focus search
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        searchRef.current?.focus();
        searchRef.current?.select();
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, []);

  const currentVersion = useMemo(
    () => categoryVersions.find((v) => v.id === selectedVersionId) ?? null,
    [categoryVersions, selectedVersionId]
  );

  const isManhCategory = selectedCategory?.group_type === 'manh';
  const isGiaCongCategory = selectedCategory?.group_type === 'gia_cong';

  const sourceItems = useMemo(() => {
    if (searchAllCategories && searchQuery.trim()) {
      const merged: PriceItem[] = [];
      for (const cat of categories) {
        if (cat.active_version_id && itemsByVersion[cat.active_version_id]) {
          merged.push(...itemsByVersion[cat.active_version_id]);
        }
      }
      return merged;
    }
    return selectedVersionId ? itemsByVersion[selectedVersionId] ?? [] : [];
  }, [searchAllCategories, searchQuery, categories, itemsByVersion, selectedVersionId]);

  const currentNotes = useMemo(() => {
    if (searchAllCategories) return [];
    const allNotes = selectedVersionId ? notesByVersion[selectedVersionId] ?? [] : [];
    if (selectedSubGroup === 'ALL') return allNotes;
    return allNotes.filter((n) => !n.sub_group || n.sub_group === selectedSubGroup);
  }, [searchAllCategories, selectedVersionId, notesByVersion, selectedSubGroup]);

  // Distinct sub_groups, sections, gsm, widths for cascading smart filters
  const subGroups = useMemo(() => {
    const map = new Map<string, number>();
    for (const i of sourceItems) {
      if (i.sub_group) map.set(i.sub_group, (map.get(i.sub_group) ?? 0) + 1);
    }
    return Array.from(map.entries()).map(([name, count]) => ({ name, count }));
  }, [sourceItems]);

  const sectionOptions = useMemo(() => {
    if (isManhCategory || searchAllCategories) return [];
    const map = new Map<string, number>();
    for (const i of sourceItems) {
      if (selectedSubGroup !== 'ALL' && i.sub_group !== selectedSubGroup) continue;
      if (i.section && i.section !== i.sub_group) {
        map.set(i.section, (map.get(i.section) ?? 0) + 1);
      }
    }
    return Array.from(map.entries()).map(([name, count]) => ({ name, count }));
  }, [isManhCategory, searchAllCategories, sourceItems, selectedSubGroup]);

  const gsmOptions = useMemo(() => {
    if (!isManhCategory || searchAllCategories) return [];
    const set = new Set<number>();
    for (const i of sourceItems) {
      if (selectedSubGroup !== 'ALL' && i.sub_group !== selectedSubGroup) continue;
      if (i.gsm !== null) set.add(i.gsm);
    }
    return Array.from(set).sort((a, b) => a - b);
  }, [isManhCategory, searchAllCategories, sourceItems, selectedSubGroup]);

  const widthOptions = useMemo(() => {
    if (!isManhCategory || searchAllCategories) return [];
    const set = new Set<number>();
    for (const i of sourceItems) {
      if (selectedSubGroup !== 'ALL' && i.sub_group !== selectedSubGroup) continue;
      if (selectedGsm !== 'ALL' && String(i.gsm) !== selectedGsm) continue;
      if (i.width_cm !== null) set.add(i.width_cm);
    }
    return Array.from(set).sort((a, b) => a - b);
  }, [isManhCategory, searchAllCategories, sourceItems, selectedSubGroup, selectedGsm]);

  const filteredItems = useMemo(() => {
    const tokens = removeVietnameseTones(searchQuery)
      .split(/\s+/)
      .filter(Boolean);

    return sourceItems.filter((item) => {
      if (!searchAllCategories) {
        if (selectedSubGroup !== 'ALL' && item.sub_group !== selectedSubGroup) return false;
        if (isManhCategory) {
          if (selectedGsm !== 'ALL' && String(item.gsm) !== selectedGsm) return false;
          if (selectedWidth !== 'ALL' && String(item.width_cm) !== selectedWidth) return false;
        } else if (selectedSection !== 'ALL' && item.section !== selectedSection) {
          return false;
        }
      }
      if (tokens.length > 0) {
        const hay = item.search_text || removeVietnameseTones(`${item.sub_group} ${item.item_name} ${item.spec}`);
        for (const t of tokens) {
          if (!hay.includes(t)) return false;
        }
      }
      return true;
    });
  }, [sourceItems, searchQuery, searchAllCategories, selectedSubGroup, selectedSection, isManhCategory, selectedGsm, selectedWidth]);

  const hasWorkerCol = useMemo(() => filteredItems.some((i) => i.worker_price !== null), [filteredItems]);
  const hasLeaderCol = useMemo(() => filteredItems.some((i) => i.leader_price !== null), [filteredItems]);
  const hasSecondaryCol = useMemo(() => filteredItems.some((i) => i.secondary_price !== null), [filteredItems]);

  const exactManhHit =
    isManhCategory &&
    !searchAllCategories &&
    selectedSubGroup !== 'ALL' &&
    selectedGsm !== 'ALL' &&
    selectedWidth !== 'ALL' &&
    filteredItems.length === 1
      ? filteredItems[0]
      : null;

  const groupedCategories = useMemo(() => {
    const groups: Record<string, PriceCategory[]> = {};
    for (const c of categories) {
      if (!groups[c.group_type]) groups[c.group_type] = [];
      groups[c.group_type].push(c);
    }
    return groups;
  }, [categories]);

  const categoryNameMap = useMemo(() => {
    const m: Record<string, string> = {};
    for (const c of categories) m[c.code] = c.name;
    return m;
  }, [categories]);

  return (
    <div className="flex h-full overflow-hidden">
      {/* Left Category Rail */}
      <aside className="w-64 shrink-0 bg-white border-r border-slate-200 flex flex-col overflow-y-auto">
        <div className="px-4 py-3 border-b border-slate-100">
          <div className="text-xs font-bold text-slate-400 uppercase tracking-wider">Danh mục bảng giá</div>
        </div>
        <div className="p-2.5 space-y-4">
          {(['manh', 'gia_cong', 'nvl_phu', 'tham_khao'] as const).map((gKey) => {
            const list = groupedCategories[gKey] ?? [];
            if (!list.length) return null;
            return (
              <div key={gKey}>
                <div className="px-2.5 mb-1.5 text-[11px] font-bold text-slate-400 uppercase tracking-wider">
                  {GROUP_LABELS[gKey]}
                </div>
                <div className="space-y-0.5">
                  {list.map((cat) => {
                    const isSelected = !searchAllCategories && selectedCategory?.code === cat.code;
                    const activeVer = versions.find((v) => v.id === cat.active_version_id);
                    return (
                      <button
                        key={cat.code}
                        onClick={() => {
                          setSearchAllCategories(false);
                          onSelectCategory(cat.code);
                        }}
                        className={`w-full text-left px-2.5 py-2 rounded-lg transition cursor-pointer ${
                          isSelected
                            ? 'bg-blue-50 text-blue-800 font-semibold border border-blue-200/80 shadow-2xs'
                            : 'text-slate-700 hover:bg-slate-100 border border-transparent'
                        }`}
                      >
                        <div className="text-[13px] leading-snug">{cat.name}</div>
                        <div className="flex items-center justify-between text-[11px] mt-0.5 text-slate-400">
                          {activeVer ? (
                            <>
                              <span>{formatDateVN(activeVer.effective_date)}</span>
                              <span>{activeVer.item_count.toLocaleString('vi-VN')} dòng</span>
                            </>
                          ) : (
                            <span className="italic">Chưa có dữ liệu</span>
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0 bg-slate-50 overflow-hidden">
        {/* Top Search & Context Bar */}
        <div className="bg-white border-b border-slate-200 px-5 py-3.5 space-y-3 shrink-0">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <h2 className="text-base font-bold text-slate-900 truncate">
                {searchAllCategories ? 'Tìm kiếm toàn bộ danh mục bảng giá' : selectedCategory?.name}
              </h2>
              {!searchAllCategories && selectedCategory?.description && (
                <p className="text-xs text-slate-500 mt-0.5 truncate">{selectedCategory.description}</p>
              )}
            </div>

            {!searchAllCategories && categoryVersions.length > 0 && (
              <div className="flex items-center gap-2">
                <Calendar className="w-3.5 h-3.5 text-slate-400" />
                <select
                  value={selectedVersionId}
                  onChange={(e) => setSelectedVersionId(e.target.value)}
                  className="text-xs font-medium bg-slate-50 border border-slate-300 rounded-lg px-2.5 py-1.5 text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500/30"
                >
                  {categoryVersions.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.is_active ? '★ Hiện hành: ' : 'Bản cũ: '}
                      {v.version_label} ({formatDateVN(v.effective_date)})
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>

          {/* Instant Search Input */}
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative flex-1 min-w-[260px]">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                ref={searchRef}
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Tìm nhanh (Tiếng Việt không dấu hoặc 中文 · VD: xxa 70 50, dap quai, may mieng, ldpe)... [Ctrl+K]"
                className="w-full pl-10 pr-9 py-2 text-sm bg-slate-50 border border-slate-300 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-600 transition"
              />
              {searchQuery && (
                <button
                  onClick={() => setSearchQuery('')}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>

            <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200/70 px-3 py-2 rounded-xl cursor-pointer select-none transition">
              <input
                type="checkbox"
                checked={searchAllCategories}
                onChange={(e) => setSearchAllCategories(e.target.checked)}
                className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
              />
              <span>Tìm tất cả danh mục</span>
            </label>
          </div>

          {/* Cascading Smart Filters */}
          {!searchAllCategories && sourceItems.length > 0 && (
            <div className="space-y-2 pt-0.5">
              {/* Row 1: Bag Type / Sub-group pills for Gia công */}
              {isGiaCongCategory && subGroups.length > 1 && (
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-xs font-semibold text-slate-500 mr-1">
                    {selectedCategory?.code.startsWith('cat_') ? 'Phân nhóm:' : 'Phân loại túi:'}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedSubGroup('ALL');
                      setSelectedSection('ALL');
                    }}
                    className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition cursor-pointer ${
                      selectedSubGroup === 'ALL'
                        ? 'bg-blue-700 text-white shadow-2xs'
                        : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                    }`}
                  >
                    Tất cả ({sourceItems.length})
                  </button>
                  {subGroups.map((sg) => (
                    <button
                      key={sg.name}
                      type="button"
                      onClick={() => {
                        setSelectedSubGroup(sg.name);
                        setSelectedSection('ALL');
                      }}
                      className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition cursor-pointer ${
                        selectedSubGroup === sg.name
                          ? 'bg-blue-700 text-white shadow-2xs'
                          : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                      }`}
                    >
                      {sg.name}{' '}
                      <span
                        className={
                          selectedSubGroup === sg.name ? 'text-blue-200 font-normal' : 'text-slate-400 font-normal'
                        }
                      >
                        ({sg.count})
                      </span>
                    </button>
                  ))}
                </div>
              )}

              {/* Row 2: Mục gia công pills for Gia công */}
              {isGiaCongCategory && sectionOptions.length > 1 && (
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-xs font-semibold text-slate-500 mr-1">Mục gia công:</span>
                  <button
                    type="button"
                    onClick={() => setSelectedSection('ALL')}
                    className={`px-2.5 py-1 rounded-full text-xs font-medium border transition cursor-pointer ${
                      selectedSection === 'ALL'
                        ? 'bg-indigo-50 border-indigo-400 text-indigo-800 font-semibold'
                        : 'bg-white border-slate-200 text-slate-600 hover:border-slate-300 hover:bg-slate-50'
                    }`}
                  >
                    Tất cả mục
                  </button>
                  {sectionOptions.map((sec) => (
                    <button
                      key={sec.name}
                      type="button"
                      onClick={() => setSelectedSection(sec.name)}
                      className={`px-2.5 py-1 rounded-full text-xs font-medium border transition cursor-pointer ${
                        selectedSection === sec.name
                          ? 'bg-indigo-50 border-indigo-400 text-indigo-800 font-semibold'
                          : 'bg-white border-slate-200 text-slate-600 hover:border-slate-300 hover:bg-slate-50'
                      }`}
                    >
                      {sec.name}{' '}
                      <span className="text-[11px] opacity-65">({sec.count})</span>
                    </button>
                  ))}
                </div>
              )}

              {/* Standard dropdown bar for Manh / NVL phụ / Tham khảo + reset & count */}
              <div className="flex flex-wrap items-center gap-2">
                {!isGiaCongCategory && (
                  <>
                    <div className="flex items-center gap-1 text-xs font-medium text-slate-500 mr-1">
                      <SlidersHorizontal className="w-3.5 h-3.5" />
                      <span>Lọc nhanh:</span>
                    </div>

                    {subGroups.length > 1 && (
                      <select
                        value={selectedSubGroup}
                        onChange={(e) => {
                          setSelectedSubGroup(e.target.value);
                          setSelectedSection('ALL');
                          setSelectedGsm('ALL');
                          setSelectedWidth('ALL');
                        }}
                        className="text-xs bg-white border border-slate-300 rounded-lg px-2.5 py-1.5 text-slate-700 font-medium focus:outline-none focus:border-blue-600"
                      >
                        <option value="ALL">
                          {isManhCategory
                            ? `Tất cả loại manh (${subGroups.length})`
                            : `Tất cả nhóm (${subGroups.length})`}
                        </option>
                        {subGroups.map((sg) => (
                          <option key={sg.name} value={sg.name}>
                            {sg.name} ({sg.count})
                          </option>
                        ))}
                      </select>
                    )}

                    {!isManhCategory && sectionOptions.length > 1 && (
                      <select
                        value={selectedSection}
                        onChange={(e) => setSelectedSection(e.target.value)}
                        className="text-xs bg-white border border-slate-300 rounded-lg px-2.5 py-1.5 text-slate-700 font-medium focus:outline-none focus:border-blue-600"
                      >
                        <option value="ALL">Tất cả mục ({sectionOptions.length})</option>
                        {sectionOptions.map((sec) => (
                          <option key={sec.name} value={sec.name}>
                            {sec.name} ({sec.count})
                          </option>
                        ))}
                      </select>
                    )}

                    {isManhCategory && gsmOptions.length > 0 && (
                      <select
                        value={selectedGsm}
                        onChange={(e) => {
                          setSelectedGsm(e.target.value);
                          setSelectedWidth('ALL');
                        }}
                        className="text-xs bg-white border border-slate-300 rounded-lg px-2.5 py-1.5 text-slate-700 font-medium focus:outline-none focus:border-blue-600"
                      >
                        <option value="ALL">Tất cả định lượng (g/m²)</option>
                        {gsmOptions.map((g) => (
                          <option key={g} value={String(g)}>
                            {g} g/m²
                          </option>
                        ))}
                      </select>
                    )}

                    {isManhCategory && widthOptions.length > 0 && (
                      <select
                        value={selectedWidth}
                        onChange={(e) => setSelectedWidth(e.target.value)}
                        className="text-xs bg-white border border-slate-300 rounded-lg px-2.5 py-1.5 text-slate-700 font-medium focus:outline-none focus:border-blue-600"
                      >
                        <option value="ALL">Tất cả khổ rộng (cm)</option>
                        {widthOptions.map((w) => (
                          <option key={w} value={String(w)}>
                            Khổ {w} cm
                          </option>
                        ))}
                      </select>
                    )}
                  </>
                )}

                {(selectedSubGroup !== 'ALL' ||
                  selectedSection !== 'ALL' ||
                  selectedGsm !== 'ALL' ||
                  selectedWidth !== 'ALL') && (
                  <button
                    onClick={() => {
                      setSelectedSubGroup('ALL');
                      setSelectedSection('ALL');
                      setSelectedGsm('ALL');
                      setSelectedWidth('ALL');
                    }}
                    className="text-xs text-blue-700 hover:underline px-1.5 py-1 cursor-pointer"
                  >
                    Đặt lại bộ lọc
                  </button>
                )}

                <div className="ml-auto text-xs text-slate-500">
                  Hiển thị <strong className="text-slate-800">{filteredItems.length.toLocaleString('vi-VN')}</strong> dòng
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Exact Manh PP Result Hero Card */}
        {exactManhHit && (
          <div className="mx-5 mt-4 p-4 rounded-xl bg-gradient-to-r from-blue-700 to-indigo-700 text-white shadow-md flex flex-wrap items-center justify-between gap-4 shrink-0">
            <div>
              <div className="text-xs text-blue-100 font-medium uppercase tracking-wide">
                Kết quả tra cứu chính xác · {exactManhHit.sub_group}
              </div>
              <div className="text-lg font-bold mt-0.5">
                Định lượng {exactManhHit.gsm} g/m² × Khổ rộng {exactManhHit.width_cm} cm
              </div>
              {exactManhHit.sheet_effective_date && (
                <div className="text-xs text-blue-100/90 mt-1">
                  Ngày áp dụng sheet: {formatDateVN(exactManhHit.sheet_effective_date)}
                </div>
              )}
            </div>
            <div className="flex items-center gap-5">
              <div className="text-right">
                <div className="text-xs text-blue-100">Đơn giá bán</div>
                <div className="text-3xl font-extrabold font-mono tracking-tight">
                  {formatMoney(exactManhHit.sell_price, exactManhHit.currency)}{' '}
                  <span className="text-sm font-medium">{exactManhHit.unit}</span>
                </div>
                {exactManhHit.price_change_pct !== null && exactManhHit.price_change_pct !== 0 && (
                  <div className="text-xs font-semibold text-amber-200 mt-0.5">
                    {exactManhHit.price_change_pct > 0 ? '▲' : '▼'} {exactManhHit.price_change_pct > 0 ? '+' : ''}
                    {exactManhHit.price_change_pct}% so với kỳ trước ({formatMoney(exactManhHit.prev_sell_price)}đ)
                  </div>
                )}
              </div>
              <button
                onClick={() => onOpenHistory(exactManhHit)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-white text-blue-800 font-semibold text-xs hover:bg-blue-50 transition cursor-pointer shadow-xs"
              >
                <LineChartIcon className="w-4 h-4" />
                Biểu đồ giá
              </button>
            </div>
          </div>
        )}

        {/* Surcharge / Rule Notes Box */}
        {currentNotes.length > 0 && (
          <div className="mx-5 mt-3 bg-amber-50/90 border border-amber-200/90 rounded-xl overflow-hidden shrink-0">
            <button
              onClick={() => setShowNotes((v) => !v)}
              className="w-full px-4 py-2 flex items-center justify-between text-xs font-semibold text-amber-900 hover:bg-amber-100/60 transition cursor-pointer"
            >
              <span className="inline-flex items-center gap-1.5">
                <Info className="w-3.5 h-3.5 text-amber-600" />
                Quy định phụ phí & Ghi chú áp dụng ({currentNotes.length})
              </span>
              {showNotes ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
            </button>
            {showNotes && (
              <div className="px-4 pb-2.5 pt-0.5 max-h-32 overflow-y-auto space-y-1 text-xs text-amber-950/90 border-t border-amber-200/60">
                {currentNotes.map((n, idx) => (
                  <div key={n.id ?? idx} className="leading-relaxed">
                    {n.sub_group && selectedSubGroup === 'ALL' && (
                      <span className="font-semibold text-amber-800 mr-1.5">[{n.sub_group}]</span>
                    )}
                    <span>{n.note_text}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Main Pricing Table */}
        <div className="flex-1 overflow-auto p-5 pt-3">
          {sourceItems.length === 0 ? (
            <div className="h-64 flex flex-col items-center justify-center bg-white rounded-2xl border border-dashed border-slate-300 text-slate-500 p-6 text-center">
              <Layers className="w-10 h-10 text-slate-300 mb-2" />
              <div className="font-semibold text-slate-700">Chưa có bảng giá cho danh mục này</div>
              <p className="text-xs mt-1 max-w-sm">
                Quản trị viên có thể vào tab <strong>Quản trị (Admin)</strong> để tải lên file Excel hoặc nhập dữ liệu bảng giá đầu tiên.
              </p>
            </div>
          ) : filteredItems.length === 0 ? (
            <div className="h-48 flex flex-col items-center justify-center bg-white rounded-2xl border border-slate-200 text-slate-500">
              <Search className="w-8 h-8 text-slate-300 mb-2" />
              <div className="text-sm font-medium text-slate-700">Không tìm thấy kết quả phù hợp</div>
              <p className="text-xs mt-1">Thử gõ từ khóa ngắn hơn hoặc bỏ bớt bộ lọc.</p>
            </div>
          ) : (
            <div className="bg-white rounded-xl border border-slate-200 shadow-2xs overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-sm border-collapse">
                  <thead className="bg-slate-50 text-slate-600 text-xs uppercase sticky top-0 border-b border-slate-200">
                    <tr>
                      {searchAllCategories && (
                        <th className="px-3.5 py-2.5 text-left font-semibold">Danh mục</th>
                      )}
                      <th className="px-3.5 py-2.5 text-left font-semibold">
                        {isGiaCongCategory ? 'Phân loại túi' : 'Nhóm / Loại'}
                      </th>
                      {isGiaCongCategory && (
                        <th className="px-3.5 py-2.5 text-left font-semibold">Mục gia công</th>
                      )}
                      {isManhCategory && !searchAllCategories ? (
                        <>
                          <th className="px-3.5 py-2.5 text-right font-semibold">Định lượng (g/m²)</th>
                          <th className="px-3.5 py-2.5 text-right font-semibold">Khổ rộng (cm)</th>
                        </>
                      ) : (
                        <>
                          <th className="px-3.5 py-2.5 text-left font-semibold">Tên hạng mục / Công đoạn</th>
                          {!isGiaCongCategory && (
                            <th className="px-3.5 py-2.5 text-left font-semibold">Quy cách</th>
                          )}
                        </>
                      )}
                      {hasLeaderCol && (
                        <th className="px-3.5 py-2.5 text-right font-semibold">ĐG Tổ trưởng</th>
                      )}
                      {hasWorkerCol && (
                        <th className="px-3.5 py-2.5 text-right font-semibold">Đơn giá CN</th>
                      )}
                      <th className="px-3.5 py-2.5 text-right font-semibold">Giá bán</th>
                      {hasSecondaryCol && (
                        <th className="px-3.5 py-2.5 text-right font-semibold">Giá phụ / Tham chiếu</th>
                      )}
                      <th className="px-3.5 py-2.5 text-center font-semibold">ĐVT</th>
                      <th className="px-3.5 py-2.5 text-right font-semibold">Biến động</th>
                      <th className="px-3.5 py-2.5 text-center font-semibold w-20">Lịch sử</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredItems.slice(0, pageSize).map((item, idx) => (
                      <tr
                        key={item.id ?? `${item.item_key}_${idx}`}
                        onClick={() => onOpenHistory(item)}
                        className="hover:bg-blue-50/50 transition cursor-pointer group"
                      >
                        {searchAllCategories && (
                          <td className="px-3.5 py-2 text-xs text-slate-500 whitespace-nowrap">
                            {categoryNameMap[item.category_code] ?? item.category_code}
                          </td>
                        )}
                        <td className="px-3.5 py-2 text-xs font-medium text-slate-700 whitespace-nowrap">
                          {isGiaCongCategory ? (
                            <span className="inline-block px-2 py-0.5 rounded-md bg-blue-50 text-blue-800 border border-blue-100 font-semibold">
                              {item.sub_group}
                            </span>
                          ) : (
                            <>
                              <div>{item.sub_group}</div>
                              {item.section && item.section !== item.sub_group && !isManhCategory && (
                                <div className="text-[11px] text-slate-400 truncate max-w-[180px]">{item.section}</div>
                              )}
                            </>
                          )}
                        </td>
                        {isGiaCongCategory && (
                          <td className="px-3.5 py-2 text-xs whitespace-nowrap">
                            {item.section && item.section !== item.sub_group ? (
                              <span className="inline-block px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 font-medium">
                                {item.section}
                              </span>
                            ) : (
                              <span className="text-slate-300">—</span>
                            )}
                          </td>
                        )}
                        {isManhCategory && !searchAllCategories ? (
                          <>
                            <td className="px-3.5 py-2 text-right font-mono font-semibold text-slate-800">
                              {item.gsm}
                            </td>
                            <td className="px-3.5 py-2 text-right font-mono font-semibold text-slate-800">
                              {item.width_cm}
                            </td>
                          </>
                        ) : (
                          <>
                            <td className="px-3.5 py-2 text-slate-900">
                              <div className="font-medium leading-snug">{item.item_name}</div>
                              {isGiaCongCategory && item.spec && (
                                <div className="text-[11px] text-slate-500 mt-0.5">Quy cách: {item.spec}</div>
                              )}
                              {item.note && (
                                <div className="text-[11px] text-slate-500 mt-0.5">{item.note}</div>
                              )}
                            </td>
                            {!isGiaCongCategory && (
                              <td className="px-3.5 py-2 text-xs text-slate-600 whitespace-nowrap">
                                {item.spec || '—'}
                              </td>
                            )}
                          </>
                        )}
                        {hasLeaderCol && (
                          <td className="px-3.5 py-2 text-right font-mono text-slate-600 whitespace-nowrap">
                            {formatMoney(item.leader_price, item.currency)}
                          </td>
                        )}
                        {hasWorkerCol && (
                          <td className="px-3.5 py-2 text-right font-mono font-medium text-emerald-700 whitespace-nowrap">
                            {formatMoney(item.worker_price, item.currency)}
                          </td>
                        )}
                        <td className="px-3.5 py-2 text-right font-mono font-bold text-blue-800 whitespace-nowrap">
                          {formatMoney(item.sell_price, item.currency)}
                        </td>
                        {hasSecondaryCol && (
                          <td className="px-3.5 py-2 text-right font-mono text-xs text-slate-600 whitespace-nowrap">
                            {item.secondary_price !== null ? (
                              <div>
                                <div className="font-semibold text-slate-700">
                                  {formatMoney(item.secondary_price, item.currency)}
                                </div>
                                {item.secondary_label && (
                                  <div className="text-[10px] text-slate-400">{item.secondary_label}</div>
                                )}
                              </div>
                            ) : (
                              '—'
                            )}
                          </td>
                        )}
                        <td className="px-3.5 py-2 text-center text-xs text-slate-500 whitespace-nowrap">
                          {item.unit}
                        </td>
                        <td className="px-3.5 py-2 text-right whitespace-nowrap">
                          {item.price_change_pct !== null && item.price_change_pct > 0 ? (
                            <span
                              title={`Kỳ trước: ${formatMoney(item.prev_sell_price, item.currency)}`}
                              className="inline-flex items-center gap-0.5 text-xs font-semibold text-rose-600 bg-rose-50 px-2 py-0.5 rounded-full"
                            >
                              <TrendingUp className="w-3 h-3" />+{item.price_change_pct}%
                            </span>
                          ) : item.price_change_pct !== null && item.price_change_pct < 0 ? (
                            <span
                              title={`Kỳ trước: ${formatMoney(item.prev_sell_price, item.currency)}`}
                              className="inline-flex items-center gap-0.5 text-xs font-semibold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full"
                            >
                              <TrendingDown className="w-3 h-3" />
                              {item.price_change_pct}%
                            </span>
                          ) : (
                            <span className="text-xs text-slate-300">—</span>
                          )}
                        </td>
                        <td className="px-3.5 py-2 text-center">
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              onOpenHistory(item);
                            }}
                            className="p-1.5 rounded-lg text-slate-400 group-hover:text-blue-700 group-hover:bg-blue-100/70 transition cursor-pointer"
                            title="Xem biểu đồ lịch sử giá"
                          >
                            <LineChartIcon className="w-4 h-4" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {filteredItems.length > pageSize && (
                <div className="p-3 bg-slate-50 border-t border-slate-200 text-center">
                  <button
                    onClick={() => setPageSize((p) => p + 250)}
                    className="px-4 py-1.5 rounded-lg bg-white border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
                  >
                    Tải thêm ({(filteredItems.length - pageSize).toLocaleString('vi-VN')} dòng còn lại)
                  </button>
                </div>
              )}
            </div>
          )}

          {currentVersion && !searchAllCategories && (
            <div className="mt-3 text-[11px] text-slate-400 flex items-center justify-between px-1">
              <span>
                Nguồn: <strong>{currentVersion.source_filename || 'Nhập trực tiếp'}</strong>
              </span>
              <span>
                Phiên bản: {currentVersion.version_label} · Ngày hiệu lực: {formatDateVN(currentVersion.effective_date)}
              </span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
