import React, { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Grid3x3,
  History,
  List,
  Loader2,
  Search,
  LineChart as LineChartIcon,
  Info,
  SlidersHorizontal,
  ChevronDown,
  ChevronUp,
  Layers,
  Calendar,
  X,
  Copy,
  Check,
  PanelLeftClose,
  PanelLeftOpen,
  AlignJustify,
  Sparkles,
  Scissors,
  Package,
  Calculator,
  FileText,
} from 'lucide-react';
import type { PriceCategory, PriceDocument, PriceItem, PriceNote, PriceVersion } from '@/types';
import { ManhMatrix } from '@/components/ManhMatrix';
import { commonUnit, groupPath } from '@/lib/priceGroups';
import { searchItems } from '@/lib/search';
import {
  addRecentItem,
  clearRecentCategory,
  loadManhView,
  loadRecentItems,
  saveManhView,
  type ManhView,
} from '@/lib/viewPrefs';
import { formatCopyText, formatWorkerCopyText, type CopyContext } from '@/lib/priceText';
import { formatDateVN, formatMoney, formatPct } from '@/lib/text';
import { CartonCalculatorPanel } from '@/components/CartonCalculatorPanel';
import { ShipmentCalculatorPanel } from '@/components/ShipmentCalculatorPanel';
import type { CartonRates } from '@/lib/cartonRates';
import { PriceList, type SortDir, type SortField } from '@/components/PriceList';
import { NvlPhuBoardView } from '@/components/NvlPhuBoardView';

interface LookupViewProps {
  categories: PriceCategory[];
  versions: PriceVersion[];
  itemsByVersion: Record<string, PriceItem[]>;
  notesByVersion: Record<string, PriceNote[]>;
  cartonRates: CartonRates | null;
  documents?: PriceDocument[];
  isOffline?: boolean;
  selectedCategoryCode: string;
  onSelectCategory: (code: string) => void;
  onLoadVersionData: (versionId: string) => Promise<void>;
  onOpenHistory: (item: PriceItem) => void;
  onOpenDocument?: (doc: PriceDocument) => void;
}

const GROUP_THEME: Record<
  string,
  {
    label: string;
    icon: React.ReactNode;
    headerBg: string;
    headerText: string;
    accentBorder: string;
    activeCard: string;
    activeMeta: string;
    hoverCard: string;
  }
> = {
  manh: {
    label: 'Manh PP',
    icon: <Layers className="w-3.5 h-3.5" />,
    headerBg: 'bg-blue-100/90 border-blue-200',
    headerText: 'text-blue-900',
    accentBorder: 'border-l-blue-600',
    activeCard: 'bg-blue-600 text-white border-blue-700 shadow-sm',
    activeMeta: 'text-blue-100',
    hoverCard: 'hover:bg-blue-50/90 hover:border-blue-200',
  },
  gia_cong: {
    label: 'Gia công May / Cắt',
    icon: <Scissors className="w-3.5 h-3.5" />,
    headerBg: 'bg-emerald-100/90 border-emerald-200',
    headerText: 'text-emerald-900',
    accentBorder: 'border-l-emerald-600',
    activeCard: 'bg-emerald-600 text-white border-emerald-700 shadow-sm',
    activeMeta: 'text-emerald-100',
    hoverCard: 'hover:bg-emerald-50/90 hover:border-emerald-200',
  },
  nvl_phu: {
    label: 'NVL Phụ trợ',
    icon: <Package className="w-3.5 h-3.5" />,
    headerBg: 'bg-amber-100/90 border-amber-200',
    headerText: 'text-amber-900',
    accentBorder: 'border-l-amber-500',
    activeCard: 'bg-amber-700 text-white border-amber-800 shadow-sm',
    activeMeta: 'text-amber-100',
    hoverCard: 'hover:bg-amber-50/90 hover:border-amber-200',
  },
  tham_khao: {
    label: 'Thùng & XNK',
    icon: <Calculator className="w-3.5 h-3.5" />,
    headerBg: 'bg-violet-100/90 border-violet-200',
    headerText: 'text-violet-900',
    accentBorder: 'border-l-violet-600',
    activeCard: 'bg-violet-600 text-white border-violet-700 shadow-sm',
    activeMeta: 'text-violet-100',
    hoverCard: 'hover:bg-violet-50/90 hover:border-violet-200',
  },
};

const QUICK_HINTS: Record<string, string[]> = {
  manh_xk: ['XXA 70 50', 'Trắng trong 65', 'NB+ 80', 'XA 75 40', 'DA 70'],
  may_tui_nm: ['Dập quai', 'May miệng', 'Viền', 'Gấp túi', 'Tem'],
  may_tui_ngoai: ['Túi lạnh', 'Khóa nắp', 'May quai', 'Viền', 'Gấp túi'],
  cat_manh: ['Thân túi', 'Đáy, sườn', 'Manh khóa', 'Dập nhiệt', 'Sang dấu'],
  cat_quai: ['Dài <= 65', 'Lọc manh', 'Lồng khóa', 'Cắt nhám', 'Dây khóa'],
  nvl_quai: ['Đỏ', 'Xanh', 'Trắng', 'Đen'],
  nvl_vkd_pe: ['LDPE', '50%', '100%'],
  nvl_opp: ['1 đến 2 màu', '3 đến 4 màu', 'màng mờ'],
  bao_th: ['May miệng', 'May đáy', 'In bao', 'Ghép màng', 'Trục in', 'Lồng bóng'],
  thung_carton: ['12pc', '50pc', '100 pc', '200pcs'],
  chi_phi_xnk: ['AWB', 'THC', 'CFS', 'Handling'],
};

/** "Trắng XA (白 XA)" -> "XA", but keep "NB (50<60g)" since three types share the name NB. */
function shortManhLabel(name: string): string {
  return name
    .replace(/\s*\([^)]*[\u3400-\u9fff][^)]*\)\s*/g, '')
    .replace(/^(?:Manh )?Trắng\s+(?!trong)/i, '')
    .trim();
}

export const LookupView: React.FC<LookupViewProps> = ({
  categories,
  versions,
  itemsByVersion,
  notesByVersion,
  cartonRates,
  documents,
  isOffline = false,
  selectedCategoryCode,
  onSelectCategory,
  onLoadVersionData,
  onOpenHistory,
  onOpenDocument,
}) => {
  const [sidebarOpen, setSidebarOpen] = useState(true);
  // A laptop screen starts in the denser layout, otherwise only a handful of prices fit
  const [compact, setCompact] = useState(() => window.innerHeight < 760);
  const [searchQuery, setSearchQuery] = useState('');
  const deferredQuery = useDeferredValue(searchQuery);
  const [searchAllCategories, setSearchAllCategories] = useState(false);
  const [selectedSubGroup, setSelectedSubGroup] = useState<string>('ALL');
  const [selectedSection, setSelectedSection] = useState<string>('ALL');
  const [selectedGsm, setSelectedGsm] = useState<string>('ALL');
  const [selectedWidths, setSelectedWidths] = useState<string[]>([]);
  const [widthMenuOpen, setWidthMenuOpen] = useState(false);
  const [widthFilterText, setWidthFilterText] = useState('');
  const [pickedVersionId, setSelectedVersionId] = useState<string>('');
  const [versionLoadFailed, setVersionLoadFailed] = useState(false);
  const [sortField, setSortField] = useState<SortField>('default');
  const [sortDir, setSortDir] = useState<SortDir>('asc');
  const [showNotes, setShowNotes] = useState(false);
  const [pageSize, setPageSize] = useState(150);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [manhView, setManhView] = useState<ManhView>(loadManhView);
  const [pickedGroup, setPickedGroup] = useState<string | null>(null);
  const [pickedKey, setPickedKey] = useState<string | null>(null);
  const [recentItems, setRecentItems] = useState(loadRecentItems);
  const searchRef = useRef<HTMLInputElement>(null);
  const widthMenuRef = useRef<HTMLDivElement>(null);

  const selectedCategory = useMemo(
    () => categories.find((c) => c.code === selectedCategoryCode) ?? categories[0],
    [categories, selectedCategoryCode]
  );

  const categoryVersions = useMemo(
    () => versions.filter((v) => v.category_code === selectedCategory?.code),
    [versions, selectedCategory]
  );

  // Derived during render: right after switching category the picked id still belongs to
  // the previous one, and must never be used to show that category's rows here
  const selectedVersionId = categoryVersions.some((v) => v.id === pickedVersionId)
    ? pickedVersionId
    : selectedCategory?.active_version_id ?? categoryVersions[0]?.id ?? '';

  // Sync active version & reset filters when category changes
  useEffect(() => {
    if (!selectedCategory) return;
    const activeId = selectedCategory.active_version_id ?? categoryVersions[0]?.id ?? '';
    setSelectedVersionId(activeId);
    setSelectedSubGroup('ALL');
    setSelectedSection('ALL');
    setSelectedGsm('ALL');
    setSelectedWidths([]);
    setWidthMenuOpen(false);
    setWidthFilterText('');
    setSortField('default');
    setSortDir('asc');
    setShowNotes(false);
    setPageSize(150);
    setPickedGroup(null);
    setPickedKey(null);
  }, [selectedCategory?.code, selectedCategory?.active_version_id]);

  // Lazy load version data if user picked an older version not yet in memory
  useEffect(() => {
    setVersionLoadFailed(false);
    if (selectedVersionId && !itemsByVersion[selectedVersionId]) {
      if (isOffline && typeof navigator !== 'undefined' && !navigator.onLine) {
        setVersionLoadFailed(true);
        return;
      }
      let cancelled = false;
      onLoadVersionData(selectedVersionId).catch(() => {
        if (!cancelled) setVersionLoadFailed(true);
      });
      return () => {
        cancelled = true;
      };
    }
  }, [selectedVersionId, itemsByVersion, onLoadVersionData, isOffline]);

  // Keyboard ergonomics: Ctrl+K or '/' to focus search, Esc to clear
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isTyping = target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT');

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        searchRef.current?.focus();
        searchRef.current?.select();
      } else if (e.key === '/' && !isTyping) {
        e.preventDefault();
        searchRef.current?.focus();
      } else if (e.key === 'Escape' && document.activeElement === searchRef.current && searchQuery) {
        e.preventDefault();
        setSearchQuery('');
        setPickedKey(null);
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [searchQuery]);

  // Close width multi-select popover on outside click or Escape
  useEffect(() => {
    if (!widthMenuOpen) return;
    const onMouseDown = (e: MouseEvent) => {
      if (widthMenuRef.current && !widthMenuRef.current.contains(e.target as Node)) {
        setWidthMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setWidthMenuOpen(false);
    };
    document.addEventListener('mousedown', onMouseDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onMouseDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [widthMenuOpen]);

  const changeQuery = (q: string) => {
    setSearchQuery(q);
    setPickedKey(null);
  };

  const toggleWidthOption = (w: string) => {
    setSelectedWidths((prev) =>
      prev.includes(w) ? prev.filter((item) => item !== w) : [...prev, w].sort((a, b) => Number(a) - Number(b))
    );
  };

  const currentVersion = useMemo(
    () => categoryVersions.find((v) => v.id === selectedVersionId) ?? null,
    [categoryVersions, selectedVersionId]
  );

  const isManhCategory = selectedCategory?.group_type === 'manh';
  const isGiaCongCategory = selectedCategory?.group_type === 'gia_cong';
  const isNvlPhuCategory = selectedCategory?.group_type === 'nvl_phu';
  const isNvlPhuBoard =
    isNvlPhuCategory &&
    !searchAllCategories &&
    (selectedCategory?.code === 'nvl_quai' ||
      selectedCategory?.code === 'nvl_vkd_pe' ||
      selectedCategory?.code === 'nvl_opp');
  const isCartonCategory = selectedCategory?.code === 'thung_carton' && !searchAllCategories;
  const isShipmentCategory = selectedCategory?.code === 'chi_phi_xnk' && !searchAllCategories;
  const showManhLayout = isManhCategory && !searchAllCategories;
  const isMatrix = showManhLayout && manhView === 'matrix';
  const showGiaCongLayout = isGiaCongCategory && !searchAllCategories;

  const sourceItems = useMemo(() => {
    if (searchAllCategories) {
      const merged: PriceItem[] = [];
      for (const cat of categories) {
        if (cat.active_version_id && itemsByVersion[cat.active_version_id]) {
          merged.push(...itemsByVersion[cat.active_version_id]);
        }
      }
      return merged;
    }
    return selectedVersionId ? itemsByVersion[selectedVersionId] ?? [] : [];
  }, [searchAllCategories, categories, itemsByVersion, selectedVersionId]);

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

  const searchResult = useMemo(() => {
    const scoped = searchAllCategories
      ? sourceItems
      : sourceItems.filter((item) => {
          if (selectedSubGroup !== 'ALL' && item.sub_group !== selectedSubGroup) return false;
          if (isManhCategory) {
            if (selectedGsm !== 'ALL' && String(item.gsm) !== selectedGsm) return false;
            return selectedWidths.length === 0 || selectedWidths.includes(String(item.width_cm));
          }
          return selectedSection === 'ALL' || item.section === selectedSection;
        });
    return searchItems(scoped, deferredQuery);
  }, [sourceItems, deferredQuery, searchAllCategories, selectedSubGroup, selectedSection, isManhCategory, selectedGsm, selectedWidths]);

  // Matrix view shows one type at a time while the search still covers every type
  const hasQuery = deferredQuery.trim() !== '';
  const matchCountByGroup = useMemo(() => {
    const counts = new Map<string, number>();
    if (!isMatrix) return counts;
    for (const i of searchResult.items) counts.set(i.sub_group, (counts.get(i.sub_group) ?? 0) + 1);
    return counts;
  }, [isMatrix, searchResult]);
  const matrixGroup = !isMatrix
    ? null
    : searchResult.exact && !pickedKey
      ? searchResult.exact.sub_group
    : pickedGroup && (matchCountByGroup.has(pickedGroup) || matchCountByGroup.size === 0)
      ? pickedGroup
      : matchCountByGroup.keys().next().value ?? subGroups[0]?.name ?? null;
  const filterGroup = matrixGroup ?? selectedSubGroup;

  const currentNotes = useMemo(() => {
    if (searchAllCategories) return [];
    const allNotes = selectedVersionId ? notesByVersion[selectedVersionId] ?? [] : [];
    if (filterGroup === 'ALL') return allNotes;
    return allNotes.filter((n) => !n.sub_group || n.sub_group === filterGroup);
  }, [searchAllCategories, selectedVersionId, notesByVersion, filterGroup]);

  const matrixItems = useMemo(
    () =>
      matrixGroup === null
        ? []
        : sourceItems.filter(
            (i) =>
              i.sub_group === matrixGroup &&
              (selectedGsm === 'ALL' || String(i.gsm) === selectedGsm) &&
              (selectedWidths.length === 0 || selectedWidths.includes(String(i.width_cm)))
          ),
    [matrixGroup, sourceItems, selectedGsm, selectedWidths]
  );
  const matchedKeys = useMemo(
    () => (isMatrix && hasQuery ? new Set(searchResult.items.map((i) => i.item_key)) : null),
    [isMatrix, hasQuery, searchResult]
  );

  const gsmOptions = useMemo(() => {
    if (!showManhLayout) return [];
    const set = new Set<number>();
    for (const i of sourceItems) {
      if (filterGroup !== 'ALL' && i.sub_group !== filterGroup) continue;
      if (i.gsm !== null) set.add(i.gsm);
    }
    return Array.from(set).sort((a, b) => a - b);
  }, [showManhLayout, sourceItems, filterGroup]);

  const widthOptions = useMemo(() => {
    if (!showManhLayout) return [];
    const set = new Set<number>();
    for (const i of sourceItems) {
      if (filterGroup !== 'ALL' && i.sub_group !== filterGroup) continue;
      if (selectedGsm !== 'ALL' && String(i.gsm) !== selectedGsm) continue;
      if (i.width_cm !== null) set.add(i.width_cm);
    }
    return Array.from(set).sort((a, b) => a - b);
  }, [showManhLayout, sourceItems, filterGroup, selectedGsm]);

  const filteredItems = useMemo(() => {
    const list = searchResult.items;
    if (sortField === 'default') return list;

    return [...list].sort((a, b) => {
      const av = a[sortField];
      const bv = b[sortField];
      if (av === null && bv === null) return 0;
      if (av === null) return 1;
      if (bv === null) return -1;
      return sortDir === 'asc' ? Number(av) - Number(bv) : Number(bv) - Number(av);
    });
  }, [searchResult, sortField, sortDir]);

  const priceStats = useMemo(() => {
    if (filteredItems.length < 2 || filteredItems.length > 1000) return null;
    const nums = filteredItems.map((i) => i.sell_price).filter((v): v is number => v !== null && v > 0);
    if (nums.length < 2) return null;
    let min = nums[0];
    let max = nums[0];
    for (const n of nums) {
      if (n < min) min = n;
      if (n > max) max = n;
    }
    const unit = filteredItems[0]?.unit ?? '';
    const sameUnit = filteredItems.every((i) => i.unit === unit);
    if (!sameUnit) return null;
    return { min, max, unit, currency: filteredItems[0]?.currency ?? 'VND' };
  }, [filteredItems]);

  const exactManhHit = !showManhLayout
    ? null
    : searchResult.exact ??
      (selectedSubGroup !== 'ALL' && selectedGsm !== 'ALL' && selectedWidths.length === 1 && filteredItems.length === 1
        ? filteredItems[0]
        : null);
  const pickedItem = useMemo(
    () => (isMatrix && pickedKey ? sourceItems.find((i) => i.item_key === pickedKey) ?? null : null),
    [isMatrix, pickedKey, sourceItems]
  );
  const heroItem = pickedItem ?? exactManhHit;

  const recentRows = useMemo(() => {
    const keys = recentItems[selectedCategory?.code ?? ''] ?? [];
    if (searchAllCategories || keys.length === 0) return [];
    const byKey = new Map(sourceItems.map((i) => [i.item_key, i]));
    return keys.map((k) => byKey.get(k)).filter((i): i is PriceItem => i !== undefined);
  }, [recentItems, selectedCategory, searchAllCategories, sourceItems]);

  // Nothing here? Say whether the same words match elsewhere instead of a dead end
  const otherCategoryHits = useMemo(() => {
    if (searchAllCategories || !deferredQuery.trim() || filteredItems.length > 0) return 0;
    return categories.reduce((sum, c) => {
      if (c.code === selectedCategory?.code || !c.active_version_id) return sum;
      return sum + searchItems(itemsByVersion[c.active_version_id] ?? [], deferredQuery).items.length;
    }, 0);
  }, [searchAllCategories, deferredQuery, filteredItems, categories, selectedCategory, itemsByVersion]);

  const isOldVersion =
    !searchAllCategories &&
    currentVersion !== null &&
    Boolean(selectedCategory?.active_version_id) &&
    currentVersion.id !== selectedCategory?.active_version_id;
  const versionLoading =
    !searchAllCategories && Boolean(selectedVersionId) && !itemsByVersion[selectedVersionId];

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

  const categoryDocs = useMemo(() => {
    if (!documents || !selectedCategory || searchAllCategories) return [];
    return documents
      .filter((d) => d.category_code === selectedCategory.code)
      .sort((a, b) => {
        const dCmp = (b.effective_date || '').localeCompare(a.effective_date || '');
        return dCmp !== 0 ? dCmp : (b.created_at || '').localeCompare(a.created_at || '');
      });
  }, [documents, selectedCategory, searchAllCategories]);
  const latestCategoryDoc = categoryDocs[0] ?? null;

  const pathOf = useCallback(
    (item: PriceItem) =>
      groupPath(item, searchAllCategories ? categoryNameMap[item.category_code]?.split(' (')[0] ?? item.category_code : null, item.gsm === null),
    [searchAllCategories, categoryNameMap]
  );
  const listUnit = useMemo(() => commonUnit(sourceItems), [sourceItems]);

  const hasActiveFilters =
    selectedSubGroup !== 'ALL' ||
    selectedSection !== 'ALL' ||
    selectedGsm !== 'ALL' ||
    selectedWidths.length > 0 ||
    searchQuery.trim() !== '' ||
    pickedGroup !== null ||
    pickedKey !== null;

  const resetAllFilters = () => {
    setSelectedSubGroup('ALL');
    setSelectedSection('ALL');
    setSelectedGsm('ALL');
    setSelectedWidths([]);
    setWidthMenuOpen(false);
    setWidthFilterText('');
    setPickedGroup(null);
    setPickedKey(null);
    changeQuery('');
    setSortField('default');
  };

  const toggleSort = (field: SortField) => {
    if (sortField !== field) {
      setSortField(field);
      setSortDir('asc');
    } else if (sortDir === 'asc') {
      setSortDir('desc');
    } else {
      setSortField('default');
      setSortDir('asc');
    }
  };

  const rememberItem = (item: PriceItem) =>
    setRecentItems((prev) => addRecentItem(prev, item.category_code, item.item_key));

  const clearCurrentRecent = () => {
    if (!selectedCategory) return;
    setRecentItems((prev) => clearRecentCategory(prev, selectedCategory.code));
  };

  const openHistory = (item: PriceItem) => {
    rememberItem(item);
    onOpenHistory(item);
  };

  const pickCell = (item: PriceItem) => {
    setPickedKey(item.item_key);
    setPickedGroup(item.sub_group);
    rememberItem(item);
  };

  const reopenRecent = (item: PriceItem) => {
    if (!isMatrix) {
      changeQuery(showManhLayout ? `${shortManhLabel(item.sub_group)} ${item.gsm}x${item.width_cm}` : item.item_name);
      return;
    }
    setSearchQuery('');
    setSelectedGsm('ALL');
    setSelectedWidths([]);
    pickCell(item);
  };

  const switchManhView = (view: ManhView) => {
    setManhView(view);
    saveManhView(view);
    setPickedKey(null);
    // The matrix has no "all types" row filter, so carry the type across in each direction
    if (view === 'matrix') {
      if (selectedSubGroup !== 'ALL') setPickedGroup(selectedSubGroup);
      setSelectedSubGroup('ALL');
    } else if (!hasQuery && matrixGroup) {
      setSelectedSubGroup(matrixGroup);
    }
  };

  const copyContextOf = (item: PriceItem): CopyContext => {
    if (!searchAllCategories) return { effectiveDate: currentVersion?.effective_date, isOld: isOldVersion };
    const activeId = categories.find((c) => c.code === item.category_code)?.active_version_id;
    return { effectiveDate: versions.find((v) => v.id === activeId)?.effective_date };
  };

  const handleCopyItem = async (item: PriceItem, e?: React.MouseEvent, price: 'sell' | 'worker' = 'sell') => {
    e?.stopPropagation();
    rememberItem(item);
    const txt = price === 'worker' ? formatWorkerCopyText(item, copyContextOf(item)) : formatCopyText(item, copyContextOf(item));
    try {
      await navigator.clipboard.writeText(txt);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = txt;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
    }
    const key = `${item.category_code}|${item.item_key}${price === 'worker' ? '|cn' : ''}`;
    setCopiedKey(key);
    setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 1500);
  };

  const cartonDefaultPricePerM2 = useMemo(() => {
    const fallback = cartonRates?.layer5 ?? 0;
    if (!isCartonCategory) return fallback;
    for (const it of sourceItems) {
      const m = it.note.match(/([\d.,]+)\s*đ\/m²/i);
      if (m) {
        const val = Number(m[1].replace(/[.,]/g, ''));
        if (Number.isFinite(val) && val > 0) return val;
      }
    }
    return fallback;
  }, [isCartonCategory, sourceItems, cartonRates]);

  const hints = QUICK_HINTS[selectedCategory?.code ?? ''] ?? [];
  return (
    <div className="flex h-full overflow-hidden">
      {/* Colorful Collapsible Left Category Rail */}
      {sidebarOpen && (
        <aside className="w-[252px] shrink-0 bg-slate-100/90 border-r border-slate-300/80 flex flex-col overflow-y-auto">
          <div className="px-4 py-3 bg-white border-b border-slate-200 flex items-center justify-between sticky top-0 z-10">
            <div className="text-xs font-bold text-slate-700 uppercase tracking-wide">
              Danh mục bảng giá
            </div>
            <button
              onClick={() => setSidebarOpen(false)}
              title="Thu gọn thanh danh mục"
              className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 transition cursor-pointer"
            >
              <PanelLeftClose className="w-4 h-4" />
            </button>
          </div>
          <div className="p-2.5 space-y-3">
            {(['manh', 'gia_cong', 'nvl_phu', 'tham_khao'] as const).map((gKey) => {
              const list = groupedCategories[gKey] ?? [];
              if (!list.length) return null;
              const theme = GROUP_THEME[gKey];
              return (
                <div key={gKey} className="space-y-1.5">
                  <div
                    className={`px-3 py-1.5 rounded-lg border flex items-center gap-2 text-xs font-bold uppercase tracking-wide ${theme.headerBg} ${theme.headerText}`}
                  >
                    {theme.icon}
                    <span>{theme.label}</span>
                  </div>
                  <div className="space-y-1">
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
                          title={[
                            cat.description,
                            activeVer
                              ? `Hiệu lực ${formatDateVN(activeVer.effective_date)} · ${activeVer.item_count.toLocaleString('vi-VN')} dòng`
                              : 'Chưa cập nhật',
                          ]
                            .filter(Boolean)
                            .join('\n')}
                          className={`w-full text-left px-3 py-2 rounded-lg border border-l-4 transition cursor-pointer flex items-center justify-between gap-2 ${
                            isSelected
                              ? theme.activeCard
                              : `bg-white text-slate-800 border-slate-200/90 ${theme.accentBorder} ${theme.hoverCard}`
                          }`}
                        >
                          <span className="text-[13.5px] font-bold leading-snug min-w-0">{cat.name}</span>
                          <span
                            className={`text-[12.5px] shrink-0 tabular-nums ${
                              isSelected ? theme.activeMeta : 'text-slate-500'
                            }`}
                          >
                            {activeVer ? formatDateVN(activeVer.effective_date).slice(0, 5) : 'Chưa có'}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </aside>
      )}

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0 bg-slate-50 overflow-hidden">
        {/* Top Search & Ergonomic Filter Bar */}
        <div className="bg-white border-b border-slate-200 px-4 py-2 space-y-2 shrink-0">
          {/* Row 0: Title + Inline Meta + Quick Category Switcher (when sidebar collapsed) + Version + Density */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              {!sidebarOpen && (
                <>
                  <button
                    onClick={() => setSidebarOpen(true)}
                    title="Mở thanh danh mục"
                    className="p-1.5 rounded-lg border border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100 transition cursor-pointer shrink-0"
                  >
                    <PanelLeftOpen className="w-4 h-4" />
                  </button>
                  <select
                    aria-label="Chuyển nhanh danh mục bảng giá"
                    value={selectedCategory?.code ?? ''}
                    onChange={(e) => {
                      setSearchAllCategories(false);
                      onSelectCategory(e.target.value);
                    }}
                    className="text-xs font-bold bg-blue-50 border border-blue-300 text-blue-900 rounded-lg px-2 py-1.5 max-w-[220px] focus:outline-none focus:border-blue-600 cursor-pointer shrink-0"
                  >
                    {(['manh', 'gia_cong', 'nvl_phu', 'tham_khao'] as const).map((gKey) => {
                      const list = groupedCategories[gKey] ?? [];
                      if (!list.length) return null;
                      return (
                        <optgroup key={gKey} label={GROUP_THEME[gKey].label}>
                          {list.map((cat) => (
                            <option key={cat.code} value={cat.code}>
                              {cat.name}
                            </option>
                          ))}
                        </optgroup>
                      );
                    })}
                  </select>
                </>
              )}
              <div className="min-w-0 flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
                <h2 className="text-[16.5px] font-bold text-slate-900 truncate leading-tight">
                  {searchAllCategories ? 'Tìm kiếm toàn bộ bảng giá công ty' : selectedCategory?.name}
                </h2>
                {!searchAllCategories && currentVersion && (
                  <p className="text-[12.5px] text-slate-600 whitespace-nowrap">
                    {isOldVersion ? 'Giá cũ, từ ' : 'Áp dụng từ '}
                    <strong className={isOldVersion ? 'text-rose-700' : 'text-slate-800'}>
                      {formatDateVN(currentVersion.effective_date)}
                    </strong>
                    {listUnit && !isCartonCategory && (
                      <>
                        {' · '}
                        <strong className="text-slate-800">{listUnit}</strong>
                      </>
                    )}
                  </p>
                )}
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {!searchAllCategories && latestCategoryDoc && onOpenDocument && (
                <button
                  type="button"
                  onClick={() => onOpenDocument(latestCategoryDoc)}
                  title={`Xem bản gốc: ${latestCategoryDoc.title} (Hiệu lực ${formatDateVN(latestCategoryDoc.effective_date)})${
                    categoryDocs.length > 1 ? ` · Có ${categoryDocs.length} tài liệu gắn mục này` : ''
                  }`}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold px-2.5 py-1.5 rounded-lg border border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100 transition cursor-pointer"
                >
                  <FileText className="w-3.5 h-3.5 text-emerald-700" />
                  <span>Bản gốc{categoryDocs.length > 1 ? ` (${categoryDocs.length})` : ''}</span>
                </button>
              )}

              <button
                onClick={() => setCompact((v) => !v)}
                title={compact ? 'Chuyển sang chế độ hiển thị thoáng' : 'Chuyển sang chế độ gọn (xem nhiều dòng hơn)'}
                className={`inline-flex items-center gap-1 text-xs font-medium px-2.5 py-1.5 rounded-lg border transition cursor-pointer ${
                  compact
                    ? 'bg-slate-800 text-white border-slate-800'
                    : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                }`}
              >
                <AlignJustify className="w-3.5 h-3.5" />
                {compact ? 'Gọn' : 'Thoáng'}
              </button>

              {!searchAllCategories && categoryVersions.length > 0 && (
                <div className="flex items-center gap-1.5 bg-slate-50 border border-slate-200 rounded-lg px-2 py-1">
                  <Calendar className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  <select
                    value={selectedVersionId}
                    onChange={(e) => setSelectedVersionId(e.target.value)}
                    className="text-xs font-medium bg-transparent text-slate-700 focus:outline-none cursor-pointer"
                  >
                    {categoryVersions.map((v) => {
                      const isCached = Boolean(itemsByVersion[v.id]);
                      const offlineTag = isOffline ? (isCached ? ' · Đã lưu' : ' · Cần mạng') : '';
                      return (
                        <option key={v.id} value={v.id}>
                          {v.is_active ? '★ ' : 'Cũ: '}
                          {v.version_label} ({formatDateVN(v.effective_date)}){offlineTag}
                        </option>
                      );
                    })}
                  </select>
                </div>
              )}
            </div>
          </div>

          {/* Instant Search Input (hidden on Carton view since it uses the dedicated calculator + reference cards) */}
          {!isCartonCategory && (
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative flex-1 min-w-[260px]">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  ref={searchRef}
                  type="text"
                  value={searchQuery}
                  onChange={(e) => changeQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && heroItem && searchQuery === deferredQuery) handleCopyItem(heroItem);
                  }}
                  placeholder="Gõ không dấu hoặc tiếng Trung để lọc tức thì (VD: xxa 70 50 = manh XXA, 70 g/m², khổ 50 cm)"
                  className="w-full pl-9 pr-20 py-2 text-sm bg-slate-50 border border-slate-300 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/25 focus:border-blue-600 transition"
                />
                <div className="absolute right-2.5 top-1/2 -translate-y-1/2 flex items-center gap-1">
                  {searchQuery ? (
                    <button
                      onClick={() => changeQuery('')}
                      className="p-0.5 rounded text-slate-400 hover:text-slate-700 hover:bg-slate-200/70 cursor-pointer"
                      title="Xóa tìm kiếm (Esc)"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  ) : (
                    <kbd className="hidden sm:inline-block px-1.5 py-0.5 text-[11px] font-semibold text-slate-400 bg-white border border-slate-200 rounded">
                      Ctrl+K
                    </kbd>
                  )}
                </div>
              </div>

              <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200/70 px-3 py-2 rounded-xl cursor-pointer select-none transition">
                <input
                  type="checkbox"
                  checked={searchAllCategories}
                  onChange={(e) => setSearchAllCategories(e.target.checked)}
                  className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                />
                <span>Tìm tất cả</span>
              </label>
            </div>
          )}

          {/* Quick Search Chips when query is empty */}
          {!isCartonCategory && !searchAllCategories && (hints.length > 0 || recentRows.length > 0) && sourceItems.length > 0 && (
            <div
              className={`flex flex-wrap items-center gap-1.5 h-[26px] overflow-hidden ${
                recentRows.length > 0 ? '' : '[@media(max-height:760px)]:hidden'
              }`}
            >
              {recentRows.length > 0 && (
                <>
                  <span className="inline-flex items-center gap-1 text-[12px] text-slate-600 font-semibold mr-0.5">
                    <History className="w-3.5 h-3.5" /> Vừa tra:
                  </span>
                  {recentRows.map((item) => (
                    <button
                      key={item.item_key}
                      type="button"
                      onClick={() => reopenRecent(item)}
                      title={item.item_name}
                      className="inline-flex items-center gap-1.5 max-w-[240px] h-[24px] px-2 rounded-md bg-blue-50 border border-blue-200 hover:bg-blue-100 text-[12.5px] text-blue-950 transition cursor-pointer"
                    >
                      <span className="truncate">
                        {showManhLayout
                          ? `${shortManhLabel(item.sub_group)} ${item.gsm}×${item.width_cm}`
                          : item.item_name}
                      </span>
                      <strong className="tabular-nums">{formatMoney(item.sell_price, item.currency)}</strong>
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={clearCurrentRecent}
                    title="Xóa lịch sử vừa tra của danh mục này"
                    className="px-1.5 py-0.5 rounded text-[11.5px] font-medium text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition cursor-pointer shrink-0"
                  >
                    Xóa
                  </button>
                  <span className="w-px h-4 bg-slate-300 mx-1" />
                </>
              )}
              <span className="inline-flex items-center gap-1 text-[12px] text-slate-600 font-medium mr-0.5">
                <Sparkles className="w-3 h-3" /> Gợi ý:
              </span>
              {hints.map((h) => (
                <button
                  key={h}
                  type="button"
                  onClick={() => changeQuery(h)}
                  className="px-2 py-0.5 rounded-md bg-slate-100 hover:bg-blue-50 hover:text-blue-700 text-[12px] text-slate-600 transition cursor-pointer"
                >
                  {h}
                </button>
              ))}
            </div>
          )}

          {/* Cascading Smart Filters */}
          {!isCartonCategory && !isNvlPhuBoard && !searchAllCategories && sourceItems.length > 0 && (
            <div className="space-y-1.5 pt-1 border-t border-slate-100">
              {/* Manh PP Quick Type Pills + gsm/width selects */}
              {showManhLayout && (
                <div className="space-y-1.5">
                  {subGroups.length > 1 && (
                    <div className="flex flex-wrap items-center gap-1">
                      <span className="text-[12px] font-semibold text-slate-600 mr-1">Loại manh:</span>
                      {!isMatrix && (
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedSubGroup('ALL');
                          setSelectedGsm('ALL');
                          setSelectedWidths([]);
                        }}
                        className={`px-2.5 py-1 rounded-lg text-[13px] font-semibold transition cursor-pointer ${
                          selectedSubGroup === 'ALL'
                            ? 'bg-blue-700 text-white'
                            : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                        }`}
                      >
                        Tất cả
                      </button>
                      )}
                      {subGroups.map((sg) => (
                        <button
                          key={sg.name}
                          type="button"
                          onClick={() => {
                            if (isMatrix) {
                              setPickedGroup(sg.name);
                              setPickedKey(null);
                              if (searchResult.exact || (hasQuery && !matchCountByGroup.has(sg.name))) setSearchQuery('');
                            } else {
                              setSelectedSubGroup(sg.name);
                            }
                            setSelectedGsm('ALL');
                            setSelectedWidths([]);
                          }}
                          title={sg.name}
                          className={`px-2.5 py-1 rounded-lg text-[13px] font-semibold transition cursor-pointer ${
                            filterGroup === sg.name
                              ? 'bg-blue-700 text-white'
                              : isMatrix && hasQuery && !matchCountByGroup.has(sg.name)
                                ? 'bg-slate-50 text-slate-400 hover:bg-slate-200'
                                : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                          }`}
                        >
                          {shortManhLabel(sg.name)}
                        </button>
                      ))}
                    </div>
                  )}

                  <div className="flex flex-wrap items-center gap-2">
                    <div className="flex items-center gap-1 text-[12px] font-semibold text-slate-500">
                      <SlidersHorizontal className="w-3 h-3" /> Quy cách:
                    </div>
                    <select
                      value={selectedGsm}
                      onChange={(e) => {
                        setSelectedGsm(e.target.value);
                        setSelectedWidths([]);
                      }}
                      className="text-xs bg-white border border-slate-300 rounded-lg px-2.5 py-1 text-slate-700 font-semibold focus:outline-none focus:border-blue-600 cursor-pointer"
                    >
                      <option value="ALL">Định lượng: Tất cả (g/m²)</option>
                      {gsmOptions.map((g) => (
                        <option key={g} value={String(g)}>
                          {g} g/m²
                        </option>
                      ))}
                    </select>

                    {/* Multi-Select Khổ rộng (cm) Popover */}
                    <div ref={widthMenuRef} className="relative">
                      <button
                        type="button"
                        onClick={() => setWidthMenuOpen((v) => !v)}
                        className={`inline-flex items-center gap-1.5 text-xs rounded-lg px-2.5 py-1 border font-semibold transition cursor-pointer ${
                          selectedWidths.length > 0
                            ? 'bg-blue-50 border-blue-500 text-blue-800'
                            : 'bg-white border-slate-300 text-slate-700 hover:border-slate-400'
                        }`}
                      >
                        <span>
                          {selectedWidths.length === 0
                            ? 'Khổ rộng: Tất cả (cm)'
                            : selectedWidths.length <= 3
                            ? `Khổ: ${selectedWidths.join(', ')} cm`
                            : `Khổ rộng: Đã chọn ${selectedWidths.length} khổ`}
                        </span>
                        <ChevronDown className={`w-3.5 h-3.5 transition ${widthMenuOpen ? 'rotate-180' : ''}`} />
                      </button>

                      {widthMenuOpen && (
                        <div className="absolute left-0 top-full mt-1.5 z-40 w-[300px] bg-white rounded-xl border border-slate-300 shadow-xl p-2.5 space-y-2">
                          <div className="flex items-center gap-1.5">
                            <input
                              type="text"
                              autoFocus
                              value={widthFilterText}
                              onChange={(e) => setWidthFilterText(e.target.value)}
                              placeholder="Tìm nhanh khổ (VD: 50, 60)..."
                              className="flex-1 text-xs px-2.5 py-1.5 rounded-lg border border-slate-300 focus:outline-none focus:border-blue-600"
                            />
                            {widthFilterText && (
                              <button
                                type="button"
                                onClick={() => setWidthFilterText('')}
                                className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>

                          <div className="flex items-center justify-between text-[12px] px-0.5">
                            <span className="text-slate-500">
                              Chọn nhiều khổ ({selectedWidths.length}/{widthOptions.length})
                            </span>
                            <div className="flex items-center gap-2">
                              {selectedWidths.length > 0 && (
                                <button
                                  type="button"
                                  onClick={() => setSelectedWidths([])}
                                  className="text-rose-600 font-semibold hover:underline cursor-pointer"
                                >
                                  Bỏ chọn hết
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => setWidthMenuOpen(false)}
                                className="px-2 py-0.5 rounded bg-blue-700 text-white font-semibold hover:bg-blue-800 cursor-pointer"
                              >
                                Xong
                              </button>
                            </div>
                          </div>

                          <div className="max-h-52 overflow-y-auto grid grid-cols-4 gap-1.5 pt-1 border-t border-slate-100">
                            {widthOptions
                              .filter((w) => !widthFilterText.trim() || String(w).includes(widthFilterText.trim()))
                              .map((w) => {
                                const key = String(w);
                                const active = selectedWidths.includes(key);
                                return (
                                  <button
                                    key={w}
                                    type="button"
                                    onClick={() => toggleWidthOption(key)}
                                    className={`px-1.5 py-1.5 rounded-lg text-xs font-mono font-bold border transition cursor-pointer flex items-center justify-center gap-1 ${
                                      active
                                        ? 'bg-blue-700 text-white border-blue-700 shadow-2xs'
                                        : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-blue-50 hover:border-blue-300'
                                    }`}
                                  >
                                    {active && <Check className="w-3 h-3 shrink-0" />}
                                    <span>{w}</span>
                                  </button>
                                );
                              })}
                          </div>
                        </div>
                      )}
                    </div>

                    {/* Removable Selected-Width Chips */}
                    {selectedWidths.length > 0 && (
                      <div className="flex flex-wrap items-center gap-1">
                        {selectedWidths.slice(0, 6).map((w) => (
                          <button
                            key={w}
                            type="button"
                            onClick={() => toggleWidthOption(w)}
                            title="Bấm để bỏ khổ này"
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-blue-100 text-blue-800 hover:bg-rose-100 hover:text-rose-700 text-[12px] font-bold transition cursor-pointer"
                          >
                            <span>{w} cm</span>
                            <X className="w-3 h-3" />
                          </button>
                        ))}
                        {selectedWidths.length > 6 && (
                          <span className="text-[12px] font-semibold text-blue-700">
                            +{selectedWidths.length - 6} khổ
                          </span>
                        )}
                      </div>
                    )}

                    {hasActiveFilters && (
                      <button
                        onClick={resetAllFilters}
                        className="text-xs font-semibold text-blue-700 hover:underline px-1 cursor-pointer"
                      >
                        Đặt lại
                      </button>
                    )}

                    <div className="ml-auto flex items-center gap-3 text-xs text-slate-500">
                      {!isMatrix && priceStats && (
                        <span className="hidden md:inline text-[12px] bg-slate-100 px-2 py-0.5 rounded-md">
                          Khoảng giá:{' '}
                          <strong className="text-slate-700 font-mono">
                            {formatMoney(priceStats.min, priceStats.currency)} –{' '}
                            {formatMoney(priceStats.max, priceStats.currency)}
                          </strong>{' '}
                          {priceStats.unit}
                        </span>
                      )}
                      {(!isMatrix || hasQuery) && (
                        <span>
                          <strong className="text-slate-800">{filteredItems.length.toLocaleString('vi-VN')}</strong>{' '}
                          {isMatrix ? 'giá khớp' : 'dòng'}
                        </span>
                      )}
                      <div className="inline-flex rounded-lg border border-slate-300 bg-white p-0.5" role="group" aria-label="Kiểu hiển thị">
                        {(
                          [
                            ['matrix', 'Bảng lưới', Grid3x3],
                            ['list', 'Danh sách', List],
                          ] as const
                        ).map(([view, label, Icon]) => (
                          <button
                            key={view}
                            type="button"
                            aria-pressed={manhView === view}
                            onClick={() => switchManhView(view)}
                            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[12.5px] font-semibold transition cursor-pointer ${
                              manhView === view ? 'bg-blue-700 text-white' : 'text-slate-700 hover:bg-slate-100'
                            }`}
                          >
                            <Icon className="w-3.5 h-3.5" />
                            {label}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* Gia công 2-Level Pills */}
              {showGiaCongLayout && (
                <div className="space-y-1.5">
                  {subGroups.length > 1 && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[12px] font-semibold text-slate-600 mr-0.5">
                        {isNvlPhuCategory
                          ? 'Phân nhóm:'
                          : selectedCategory?.code.startsWith('cat_') || selectedCategory?.code.startsWith('bao_tan_')
                          ? 'Phân nhóm:'
                          : 'Phân loại túi / bao:'}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedSubGroup('ALL');
                          setSelectedSection('ALL');
                        }}
                        className={`px-2.5 py-1 rounded-lg text-[13px] font-semibold transition cursor-pointer ${
                          selectedSubGroup === 'ALL'
                            ? 'bg-blue-700 text-white'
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
                          className={`px-2.5 py-1 rounded-lg text-[13px] font-semibold transition cursor-pointer ${
                            selectedSubGroup === sg.name
                              ? 'bg-blue-700 text-white'
                              : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                          }`}
                        >
                          {sg.name}{' '}
                          <span className={selectedSubGroup === sg.name ? 'text-blue-200 font-normal' : 'text-slate-400 font-normal'}>
                            ({sg.count})
                          </span>
                        </button>
                      ))}
                    </div>
                  )}

                  <div className="flex flex-wrap items-center gap-1.5">
                    {sectionOptions.length > 1 && (
                      <>
                        <span className="text-[12px] font-semibold text-slate-600 mr-0.5 shrink-0">Mục gia công:</span>
                        {sectionOptions.length > 4 || selectedSubGroup === 'ALL' ? (
                          <>
                            <select
                              aria-label="Lọc theo mục gia công"
                              title={
                                selectedSection === 'ALL'
                                  ? `Tất cả mục (${sectionOptions.length} mục)`
                                  : selectedSection
                              }
                              value={selectedSection}
                              onChange={(e) => setSelectedSection(e.target.value)}
                              className={`text-[12.5px] rounded-lg px-2.5 py-1 border max-w-[440px] focus:outline-none focus:border-indigo-500 cursor-pointer truncate ${
                                selectedSection !== 'ALL'
                                  ? 'bg-indigo-50 border-indigo-400 text-indigo-900 font-semibold'
                                  : 'bg-white border-slate-300 text-slate-700 font-medium'
                              }`}
                            >
                              <option value="ALL">Tất cả mục ({sectionOptions.length} mục)</option>
                              {sectionOptions.map((sec) => (
                                <option key={sec.name} value={sec.name}>
                                  {sec.name} ({sec.count})
                                </option>
                              ))}
                            </select>
                            {selectedSection !== 'ALL' && (
                              <button
                                type="button"
                                onClick={() => setSelectedSection('ALL')}
                                title="Bỏ lọc Mục gia công (giữ nguyên Phân loại đang chọn)"
                                aria-label="Bỏ lọc mục gia công"
                                className="inline-flex items-center justify-center w-6 h-6 rounded-md bg-indigo-100 text-indigo-800 hover:bg-rose-100 hover:text-rose-700 transition cursor-pointer shrink-0"
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </>
                        ) : (
                          <>
                            <button
                              type="button"
                              onClick={() => setSelectedSection('ALL')}
                              className={`px-2 py-0.5 rounded-full text-[12.5px] font-medium border transition cursor-pointer shrink-0 ${
                                selectedSection === 'ALL'
                                  ? 'bg-indigo-50 border-indigo-400 text-indigo-800 font-semibold'
                                  : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                              }`}
                            >
                              Tất cả mục
                            </button>
                            {sectionOptions.map((sec) => (
                              <button
                                key={sec.name}
                                type="button"
                                title={`${sec.name} (${sec.count})`}
                                onClick={() => setSelectedSection(sec.name)}
                                className={`px-2 py-0.5 rounded-full text-[12.5px] font-medium border transition cursor-pointer max-w-[260px] truncate ${
                                  selectedSection === sec.name
                                    ? 'bg-indigo-50 border-indigo-400 text-indigo-800 font-semibold'
                                    : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                                }`}
                              >
                                {sec.name} <span className="opacity-60">({sec.count})</span>
                              </button>
                            ))}
                          </>
                        )}
                      </>
                    )}
                    {hasActiveFilters && (
                      <button
                        onClick={resetAllFilters}
                        className="text-xs font-semibold text-blue-700 hover:underline px-1 cursor-pointer shrink-0"
                      >
                        Đặt lại
                      </button>
                    )}
                    <div className="ml-auto text-xs text-slate-500 shrink-0">
                      <strong className="text-slate-800">{filteredItems.length.toLocaleString('vi-VN')}</strong> dòng
                    </div>
                  </div>
                </div>
              )}

              {/* Other categories (NVL phụ / Tham khảo) */}
              {!showManhLayout && !showGiaCongLayout && (
                <div className="flex flex-wrap items-center gap-2">
                  <div className="flex items-center gap-1 text-xs font-medium text-slate-500">
                    <SlidersHorizontal className="w-3.5 h-3.5" /> Lọc nhanh:
                  </div>
                  {subGroups.length > 1 && (
                    <select
                      value={selectedSubGroup}
                      onChange={(e) => {
                        setSelectedSubGroup(e.target.value);
                        setSelectedSection('ALL');
                      }}
                      className="text-xs bg-white border border-slate-300 rounded-lg px-2.5 py-1 text-slate-700 font-medium focus:outline-none focus:border-blue-600"
                    >
                      <option value="ALL">Tất cả nhóm ({subGroups.length})</option>
                      {subGroups.map((sg) => (
                        <option key={sg.name} value={sg.name}>
                          {sg.name} ({sg.count})
                        </option>
                      ))}
                    </select>
                  )}
                  {sectionOptions.length > 1 && (
                    <select
                      value={selectedSection}
                      onChange={(e) => setSelectedSection(e.target.value)}
                      className="text-xs bg-white border border-slate-300 rounded-lg px-2.5 py-1 text-slate-700 font-medium focus:outline-none focus:border-blue-600"
                    >
                      <option value="ALL">Tất cả mục ({sectionOptions.length})</option>
                      {sectionOptions.map((sec) => (
                        <option key={sec.name} value={sec.name}>
                          {sec.name} ({sec.count})
                        </option>
                      ))}
                    </select>
                  )}
                  {hasActiveFilters && (
                    <button
                      onClick={resetAllFilters}
                      className="text-xs text-blue-700 hover:underline px-1 cursor-pointer"
                    >
                      Đặt lại
                    </button>
                  )}
                  <div className="ml-auto text-xs text-slate-500">
                    <strong className="text-slate-800">{filteredItems.length.toLocaleString('vi-VN')}</strong> dòng
                  </div>
                </div>
              )}
            </div>
          )}

          {searchAllCategories && (
            <div className="flex items-center justify-between text-xs text-slate-500 pt-0.5">
              <span>
                Đang tìm trên <strong>toàn bộ danh mục hiện hành</strong> ({sourceItems.length.toLocaleString('vi-VN')} dòng)
              </span>
              <span>
                Tìm thấy <strong className="text-blue-700">{filteredItems.length.toLocaleString('vi-VN')}</strong> kết quả
              </span>
            </div>
          )}
        </div>

        {/* Scrollable Content Region (unified scroll when calculators or NVL boards are shown) */}
        <div
          className={`flex-1 min-h-0 flex flex-col ${
            isCartonCategory || isShipmentCategory || isNvlPhuBoard ? 'overflow-y-auto' : 'overflow-hidden'
          }`}
        >

        {isOldVersion && currentVersion && (
          <div className="mx-4 mt-3 px-3.5 py-2 rounded-xl bg-rose-50 border border-rose-300 text-rose-950 text-[13px] flex flex-wrap items-center justify-between gap-2 shrink-0">
            <span className="inline-flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
              <span>
                Bạn đang xem <strong>giá cũ</strong> ({currentVersion.version_label}, hiệu lực{' '}
                {formatDateVN(currentVersion.effective_date)}). Không dùng để báo giá.
              </span>
            </span>
            <button
              onClick={() => setSelectedVersionId(selectedCategory?.active_version_id ?? '')}
              className="px-3 py-1 rounded-lg bg-rose-700 hover:bg-rose-800 text-white text-xs font-bold cursor-pointer"
            >
              Về giá hiện hành
            </button>
          </div>
        )}

        {/* Dedicated Matrix / Excel-style Boards for Quai, VKD/PE, and In Màng BOPP */}
        {isNvlPhuBoard && sourceItems.length > 0 && (
          <NvlPhuBoardView
            categoryCode={selectedCategory.code as 'nvl_quai' | 'nvl_vkd_pe' | 'nvl_opp'}
            items={filteredItems}
            allItems={sourceItems}
            notes={currentNotes}
            version={currentVersion}
            isOldVersion={isOldVersion}
            compact={compact}
            onRememberItem={rememberItem}
            onOpenHistory={openHistory}
          />
        )}

        {/* Interactive Carton 5-layer Calculator */}
        {isCartonCategory && (
          <CartonCalculatorPanel
            rates={cartonRates}
            defaultPricePerM2={cartonDefaultPricePerM2}
            copyContext={{ effectiveDate: currentVersion?.effective_date, isOld: isOldVersion }}
          />
        )}

        {/* Interactive LCL & Air Shipment Calculator */}
        {isShipmentCategory && (
          <ShipmentCalculatorPanel
            items={sourceItems}
            copyContext={{ effectiveDate: currentVersion?.effective_date, isOld: isOldVersion }}
          />
        )}

        {/* Exact Manh PP Result Hero Card */}
        {heroItem && (
          <div className="mx-4 mt-2.5 px-4 py-2 min-h-[62px] rounded-xl bg-blue-800 text-white flex flex-wrap items-center justify-between gap-x-4 gap-y-2 shrink-0">
            <div>
              <div className="text-[13px] text-blue-100">
                {pickedItem ? 'Đang chọn' : 'Kết quả đúng quy cách'}
                {heroItem.sheet_effective_date && ` · Áp dụng ${formatDateVN(heroItem.sheet_effective_date)}`}
              </div>
              <div className="text-[17px] font-bold leading-snug">
                {shortManhLabel(heroItem.sub_group)} · {heroItem.gsm} g/m² · khổ {heroItem.width_cm} cm
              </div>
            </div>
            <div className="flex items-center gap-5">
              {heroItem.price_change_pct !== null && heroItem.price_change_pct !== 0 && (
                <div className="text-right text-[13px] leading-snug text-blue-100 tabular-nums">
                  <div className="font-bold text-amber-200">
                    {heroItem.price_change_pct > 0 ? '▲' : '▼'} {formatPct(heroItem.price_change_pct)}
                  </div>
                  <div>trước {formatMoney(heroItem.prev_sell_price)}</div>
                </div>
              )}
              <div className="text-[30px] leading-none font-bold tabular-nums whitespace-nowrap">
                {formatMoney(heroItem.sell_price, heroItem.currency)}{' '}
                <span className="text-[15px] font-semibold text-blue-100">{heroItem.unit}</span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={(e) => handleCopyItem(heroItem, e)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-white text-blue-900 hover:bg-blue-50 font-bold text-[14px] transition cursor-pointer"
                >
                  {copiedKey === `${heroItem.category_code}|${heroItem.item_key}` ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-emerald-700" /> Đã copy
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" /> Copy giá
                    </>
                  )}
                </button>
                <button
                  onClick={() => openHistory(heroItem)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-white/10 border border-white/40 text-white font-semibold text-[14px] hover:bg-white/20 transition cursor-pointer"
                >
                  <LineChartIcon className="w-3.5 h-3.5" />
                  Biểu đồ
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Slim hint strip when no cell is selected yet so more matrix rows fit above the fold */}
        {isMatrix && !heroItem && !versionLoading && filteredItems.length > 0 && (
          <div className="mx-4 mt-2 px-3.5 py-1.5 rounded-lg bg-white border border-slate-200 text-[13px] text-slate-700 flex flex-wrap items-center justify-between gap-2 shrink-0">
            <span>
              {hasQuery ? (
                <>
                  Giá khớp được <mark className="bg-amber-200 px-1 rounded">tô vàng</mark>. Bấm chọn hoặc <strong>bấm đúp</strong> ô giá để copy ngay.
                </>
              ) : (
                <>
                  <strong className="text-slate-900">Bấm chọn</strong> để xem chi tiết, hoặc <strong className="text-blue-800">bấm đúp / Enter</strong> vào ô giá để copy nhanh.
                </>
              )}
            </span>
            <span className="text-[12.5px] text-slate-500 whitespace-nowrap">
              Đơn vị: đ/kg · <span className="text-rose-600">▲</span> tăng <span className="text-emerald-700">▼</span> giảm so với kỳ trước
            </span>
          </div>
        )}

        {/* Collapsible Surcharge / Rule Notes Box (collapsed by default so pricing table stays above the fold!) */}
        {!isCartonCategory && !isNvlPhuBoard && currentNotes.length > 0 && (
          <div className="mx-4 mt-2.5 bg-amber-50/90 border border-amber-200/90 rounded-xl overflow-hidden shrink-0">
            <button
              onClick={() => setShowNotes((v) => !v)}
              className="w-full px-3.5 py-1.5 flex items-center justify-between text-xs font-semibold text-amber-900 hover:bg-amber-100/60 transition cursor-pointer"
            >
              <span className="inline-flex items-center gap-1.5 min-w-0">
                <Info className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                <span className="shrink-0">Quy định phụ phí & Ghi chú ({currentNotes.length})</span>
                {!showNotes && (
                  <span className="font-normal text-amber-800/75 truncate ml-1 hidden sm:inline">
                    — {currentNotes[0].note_text}
                  </span>
                )}
              </span>
              {showNotes ? <ChevronUp className="w-3.5 h-3.5 shrink-0" /> : <ChevronDown className="w-3.5 h-3.5 shrink-0" />}
            </button>
            {showNotes && (
              <div className="px-3.5 pb-2.5 pt-1 max-h-36 overflow-y-auto space-y-1 text-xs text-amber-950/90 border-t border-amber-200/60">
                {currentNotes.map((n, idx) => (
                  <div key={n.id ?? idx} className="leading-relaxed">
                    {n.sub_group && filterGroup === 'ALL' && (
                      <span className="font-semibold text-amber-800 mr-1.5">[{n.sub_group}]</span>
                    )}
                    <span>{n.note_text}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Main Pricing Table (hidden on Carton & NVL Phụ board views) */}
        {!isCartonCategory && !(isNvlPhuBoard && sourceItems.length > 0) && (
        <div
          className={`px-4 pb-4 mt-2.5 ${
            isShipmentCategory ? 'shrink-0' : 'flex-1 min-h-0 overflow-auto'
          }`}
        >
          {versionLoading ? (
            <div className="h-48 flex flex-col items-center justify-center gap-2 bg-white rounded-2xl border border-slate-200 text-sm text-slate-600">
              {versionLoadFailed ? (
                <>
                  <AlertTriangle className="w-7 h-7 text-amber-500" />
                  <span>
                    {isOffline
                      ? 'Phiên bản cũ này chưa được lưu sẵn trên máy. Hãy kết nối mạng rồi bấm Thử lại.'
                      : 'Không tải được bảng giá này. Kiểm tra kết nối mạng rồi thử lại.'}
                  </span>
                  <button
                    onClick={() => {
                      setVersionLoadFailed(false);
                      onLoadVersionData(selectedVersionId).catch(() => setVersionLoadFailed(true));
                    }}
                    className="px-3 py-1.5 rounded-lg bg-blue-50 text-blue-700 text-xs font-semibold hover:bg-blue-100 cursor-pointer"
                  >
                    Thử lại
                  </button>
                </>
              ) : (
                <>
                  <Loader2 className="w-6 h-6 animate-spin text-blue-600" />
                  <span>Đang tải bảng giá...</span>
                </>
              )}
            </div>
          ) : sourceItems.length === 0 ? (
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
              {otherCategoryHits > 0 && (
                <button
                  onClick={() => setSearchAllCategories(true)}
                  className="mt-2 px-3 py-1.5 rounded-lg bg-blue-700 text-white text-xs font-semibold hover:bg-blue-800 cursor-pointer"
                >
                  Xem {otherCategoryHits.toLocaleString('vi-VN')} kết quả ở danh mục khác
                </button>
              )}
              <button
                onClick={resetAllFilters}
                className="mt-2 px-3 py-1.5 rounded-lg bg-blue-50 text-blue-700 text-xs font-semibold hover:bg-blue-100 cursor-pointer"
              >
                Xóa bộ lọc & từ khóa
              </button>
            </div>
          ) : isMatrix ? (
            <ManhMatrix
              items={matrixItems}
              matchedKeys={matchedKeys}
              selectedKey={heroItem?.item_key ?? null}
              copiedKey={copiedKey}
              compact={compact}
              onSelect={pickCell}
              onQuickCopy={(item) => handleCopyItem(item)}
            />
          ) : (
            <div
              className={`bg-white rounded-xl border border-slate-300 w-fit max-w-full ${
                showManhLayout ? '' : 'min-w-[680px]'
              }`}
            >
              {/* No overflow wrapper here: it would stop the header from sticking while scrolling */}
              <PriceList
                items={filteredItems}
                limit={pageSize}
                isManh={showManhLayout}
                pathOf={pathOf}
                sortField={sortField}
                sortDir={sortDir}
                onSort={toggleSort}
                compact={compact}
                copiedKey={copiedKey}
                categoryLabelOf={
                  searchAllCategories
                    ? (it) => categoryNameMap[it.category_code]?.split(' (')[0] ?? it.category_code
                    : undefined
                }
                onCopy={(item, price) => handleCopyItem(item, undefined, price)}
                onOpen={openHistory}
              />

              {filteredItems.length > pageSize && (
                <div className="p-2.5 bg-slate-50 border-t border-slate-200 text-center">
                  <button
                    onClick={() => setPageSize((p) => p + 300)}
                    className="px-4 py-1.5 rounded-lg bg-white border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
                  >
                    Tải thêm ({(filteredItems.length - pageSize).toLocaleString('vi-VN')} dòng còn lại)
                  </button>
                </div>
              )}
            </div>
          )}

          {currentVersion && !searchAllCategories && (
            <div className="mt-2.5 text-[12px] text-slate-400 flex flex-wrap items-center justify-between gap-2 px-1">
              <span>
                Nguồn file: <strong className="text-slate-500">{currentVersion.source_filename || 'Nhập trực tiếp'}</strong>
              </span>
              <span>
                Phiên bản: {currentVersion.version_label} · Hiệu lực: {formatDateVN(currentVersion.effective_date)}
              </span>
            </div>
          )}
        </div>
        )}
        </div>
      </div>
    </div>
  );
};
