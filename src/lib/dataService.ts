import { supabase } from './supabase';
import type {
  DiffSummary,
  DocFileType,
  DocGroup,
  PriceCategory,
  PriceDocument,
  PriceHistoryPoint,
  PriceItem,
  PriceNote,
  PriceVersion,
  Profile,
} from '@/types';
import type { CartonRates } from './cartonRates';
import { buildSearchText } from './text';

const PAGE_SIZE = 1000;

export async function fetchMyProfile(userId: string): Promise<Profile | null> {
  const { data, error } = await supabase
    .from('profiles')
    .select('*')
    .eq('id', userId)
    .maybeSingle();

  if (error) throw error;
  return data as Profile | null;
}

export async function fetchCategories(): Promise<PriceCategory[]> {
  const { data, error } = await supabase
    .from('price_categories')
    .select('*')
    .order('sort_order', { ascending: true });

  if (error) throw error;
  return (data ?? []) as PriceCategory[];
}

export async function fetchVersions(categoryCode?: string): Promise<PriceVersion[]> {
  let q = supabase
    .from('price_versions')
    .select('*')
    .order('effective_date', { ascending: false })
    .order('created_at', { ascending: false });

  if (categoryCode) {
    q = q.eq('category_code', categoryCode);
  }

  const { data, error } = await q;
  if (error) throw error;
  return (data ?? []) as PriceVersion[];
}

/**
 * Paginate through all items for a version_id (handles > 1,000 rows like GIÁ MANH XK's ~7,500 rows!)
 */
export async function fetchItemsByVersion(versionId: string): Promise<PriceItem[]> {
  const all: PriceItem[] = [];
  let from = 0;

  while (true) {
    const { data, error } = await supabase
      .from('price_items')
      .select('*')
      .eq('version_id', versionId)
      .order('sort_order', { ascending: true })
      .range(from, from + PAGE_SIZE - 1);

    if (error) throw error;
    const chunk = (data ?? []) as PriceItem[];
    all.push(...chunk);
    if (chunk.length < PAGE_SIZE) break;
    from += PAGE_SIZE;
  }

  return all;
}

export async function fetchNotesByVersion(versionId: string): Promise<PriceNote[]> {
  const { data, error } = await supabase
    .from('price_notes')
    .select('*')
    .eq('version_id', versionId)
    .order('sort_order', { ascending: true });

  if (error) throw error;
  return (data ?? []) as PriceNote[];
}

export async function fetchItemPriceHistory(
  categoryCode: string,
  itemKey: string
): Promise<PriceHistoryPoint[]> {
  const { data, error } = await supabase
    .from('price_items')
    .select(`
      version_id,
      sell_price,
      worker_price,
      secondary_price,
      price_versions!inner (
        id,
        version_label,
        effective_date,
        created_at
      )
    `)
    .eq('category_code', categoryCode)
    .eq('item_key', itemKey);

  if (error) throw error;

  type RawRow = {
    version_id: string;
    sell_price: number | null;
    worker_price: number | null;
    secondary_price: number | null;
    price_versions: {
      id: string;
      version_label: string;
      effective_date: string;
      created_at: string;
    };
  };

  const rows = ((data ?? []) as unknown as RawRow[]).sort((a, b) => {
    const dCmp = a.price_versions.effective_date.localeCompare(b.price_versions.effective_date);
    if (dCmp !== 0) return dCmp;
    return a.price_versions.created_at.localeCompare(b.price_versions.created_at);
  });

  return rows.map((r) => ({
    version_id: r.version_id,
    version_label: r.price_versions.version_label,
    effective_date: r.price_versions.effective_date,
    sell_price: r.sell_price,
    worker_price: r.worker_price,
    secondary_price: r.secondary_price,
  }));
}

export async function fetchDocuments(): Promise<PriceDocument[]> {
  const { data, error } = await supabase
    .from('documents')
    .select('*')
    .order('effective_date', { ascending: false })
    .order('created_at', { ascending: false });

  if (error) throw error;
  return (data ?? []) as PriceDocument[];
}

export async function fetchCartonRates(): Promise<CartonRates | null> {
  const { data, error } = await supabase
    .from('app_settings')
    .select('value')
    .eq('key', 'carton_rates')
    .maybeSingle();

  if (error) throw error;
  return (data?.value ?? null) as CartonRates | null;
}

export async function getDocumentSignedUrl(storagePath: string, bucket = 'price-documents'): Promise<string> {
  const { data, error } = await supabase.storage
    .from(bucket)
    .createSignedUrl(storagePath, 3600);

  if (error || !data?.signedUrl) {
    throw error ?? new Error('Không tạo được link xem tài liệu');
  }
  return data.signedUrl;
}

async function removeSourceFileQuietly(storagePath: string | null | undefined): Promise<void> {
  if (!storagePath) return;
  try {
    await supabase.storage.from('price-source-files').remove([storagePath]);
  } catch {
    // Ignore storage cleanup failures so DB results / original errors are never masked
  }
}

/**
 * Publish a new price version (or save as an inactive draft when `activateImmediately` is false):
 * 1. Optional upload of original source file to `price-source-files`
 * 2. Insert `price_versions` row
 * 3. Batch-insert `price_items` (500 rows/chunk) & `price_notes`
 * 4. Optionally call RPC `activate_price_version` to switch active version atomically
 */
export async function publishNewPriceVersion(params: {
  categoryCode: string;
  versionLabel: string;
  effectiveDate: string;
  sourceFile?: File | null;
  sourceFilename?: string;
  notesText?: string;
  items: PriceItem[];
  notes: PriceNote[];
  diffSummary: DiffSummary;
  userId: string;
  activateImmediately?: boolean;
  onProgress?: (msg: string) => void;
}): Promise<PriceVersion> {
  const {
    categoryCode,
    versionLabel,
    effectiveDate,
    sourceFile,
    sourceFilename,
    notesText,
    items,
    notes,
    diffSummary,
    userId,
    activateImmediately = true,
    onProgress,
  } = params;

  let storagePath: string | null = null;
  if (sourceFile) {
    onProgress?.('Đang lưu file gốc lên đám mây...');
    const safeFileName = sourceFile.name.replace(/[^\w.\-]/g, '_');
    storagePath = `${categoryCode}/${Date.now()}_${safeFileName}`;
    const { error: upErr } = await supabase.storage
      .from('price-source-files')
      .upload(storagePath, sourceFile, { upsert: true });
    if (upErr) throw upErr;
  }

  onProgress?.('Đang tạo bản ghi phiên bản mới...');
  const { data: versionRow, error: verErr } = await supabase
    .from('price_versions')
    .insert({
      category_code: categoryCode,
      version_label: versionLabel,
      effective_date: effectiveDate,
      source_filename: sourceFile?.name ?? sourceFilename ?? '',
      source_storage_path: storagePath,
      notes: notesText ?? '',
      item_count: items.length,
      diff_summary: diffSummary,
      is_active: false,
      created_by: userId,
    })
    .select('*')
    .single();

  if (verErr || !versionRow) {
    await removeSourceFileQuietly(storagePath);
    throw verErr ?? new Error('Không tạo được phiên bản mới');
  }

  const versionId = (versionRow as PriceVersion).id;

  // Insert items in chunks of 500
  const chunkSize = 500;
  for (let i = 0; i < items.length; i += chunkSize) {
    const pct = Math.min(100, Math.round(((i + chunkSize) / Math.max(1, items.length)) * 100));
    onProgress?.(`Đang tải dữ liệu bảng giá (${Math.min(i + chunkSize, items.length)}/${items.length} dòng — ${pct}%)...`);
    const chunk = items.slice(i, i + chunkSize).map((item) => ({
      version_id: versionId,
      category_code: categoryCode,
      item_key: item.item_key,
      sub_group: item.sub_group,
      section: item.section,
      item_code: item.item_code,
      item_name: item.item_name,
      spec: item.spec,
      gsm: item.gsm,
      width_cm: item.width_cm,
      unit: item.unit,
      currency: item.currency,
      worker_price: item.worker_price,
      leader_price: item.leader_price,
      sell_price: item.sell_price,
      secondary_price: item.secondary_price,
      secondary_label: item.secondary_label,
      prev_sell_price: item.prev_sell_price,
      price_change_pct: item.price_change_pct,
      sheet_effective_date: item.sheet_effective_date,
      note: item.note,
      search_text: item.search_text,
      sort_order: item.sort_order,
    }));

    const { error: itemErr } = await supabase.from('price_items').insert(chunk);
    if (itemErr) {
      // Cleanup orphan draft version and uploaded source file on failure
      await supabase.from('price_versions').delete().eq('id', versionId);
      await removeSourceFileQuietly(storagePath);
      throw itemErr;
    }
  }

  if (notes.length > 0) {
    onProgress?.('Đang lưu ghi chú & quy định phụ phí...');
    const { error: noteErr } = await supabase.from('price_notes').insert(
      notes.map((n, idx) => ({
        version_id: versionId,
        sub_group: n.sub_group,
        note_text: n.note_text,
        sort_order: n.sort_order || idx + 1,
      }))
    );
    if (noteErr) {
      await supabase.from('price_versions').delete().eq('id', versionId);
      await removeSourceFileQuietly(storagePath);
      throw noteErr;
    }
  }

  if (!activateImmediately) {
    return { ...(versionRow as PriceVersion), is_active: false };
  }

  onProgress?.('Đang kích hoạt phiên bản mới cho toàn công ty...');
  const { error: actErr } = await supabase.rpc('activate_price_version', {
    p_version_id: versionId,
  });
  if (actErr) {
    // Outcome is unknown on a dropped connection, so keep the version instead of deleting it
    throw new Error(
      `Dữ liệu đã tải lên nhưng chưa xác nhận được việc kích hoạt (${actErr.message}). Hãy vào "Phiên bản & Khôi phục" để kiểm tra và kích hoạt "${versionLabel}", không cần tải lại file.`
    );
  }

  return { ...(versionRow as PriceVersion), is_active: true };
}

export async function rollbackToVersion(versionId: string): Promise<void> {
  const { error } = await supabase.rpc('activate_price_version', {
    p_version_id: versionId,
  });
  if (error) throw error;
}

export async function deleteVersion(
  versionId: string,
  sourceStoragePath?: string | null
): Promise<void> {
  const { error } = await supabase.from('price_versions').delete().eq('id', versionId);
  if (error) throw error;
  await removeSourceFileQuietly(sourceStoragePath);
}

export async function uploadVaultDocument(params: {
  file: File;
  title: string;
  docGroup: DocGroup;
  categoryCode: string | null;
  effectiveDate: string;
  description: string;
  userId: string;
}): Promise<PriceDocument> {
  const { file, title, docGroup, categoryCode, effectiveDate, description, userId } = params;
  const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
  let fileType: DocFileType = 'pdf';
  if (['jpg', 'jpeg', 'png', 'webp'].includes(ext)) fileType = 'image';
  else if (['doc', 'docx'].includes(ext)) fileType = 'docx';
  else if (['xls', 'xlsx'].includes(ext)) fileType = 'xlsx';

  const safeName = file.name.replace(/[^\w.\-]/g, '_');
  const storagePath = `${docGroup}/${Date.now()}_${safeName}`;

  const { error: upErr } = await supabase.storage
    .from('price-documents')
    .upload(storagePath, file, { upsert: true });
  if (upErr) throw upErr;

  const { data, error } = await supabase
    .from('documents')
    .insert({
      title,
      doc_group: docGroup,
      category_code: categoryCode || null,
      file_name: file.name,
      file_type: fileType,
      mime_type: file.type || 'application/octet-stream',
      file_size: file.size,
      storage_path: storagePath,
      effective_date: effectiveDate,
      version_number: 1,
      is_latest: true,
      description,
      search_text: buildSearchText(title, file.name, description, docGroup),
      uploaded_by: userId,
    })
    .select('*')
    .single();

  if (error || !data) throw error ?? new Error('Không lưu được thông tin tài liệu');
  return data as PriceDocument;
}

export async function deleteVaultDocument(doc: PriceDocument): Promise<void> {
  await supabase.storage.from('price-documents').remove([doc.storage_path]);
  const { error } = await supabase.from('documents').delete().eq('id', doc.id);
  if (error) throw error;
}

/**
 * Call Admin User Management Edge Function (`admin-users`)
 */
export async function invokeAdminUsers<T = unknown>(body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke('admin-users', {
    body,
  });
  if (error) {
    throw new Error(error.message || 'Lỗi gọi hàm quản trị người dùng');
  }
  if (data && typeof data === 'object' && 'error' in data && data.error) {
    throw new Error(String((data as { error: unknown }).error));
  }
  return data as T;
}
