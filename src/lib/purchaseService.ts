import { supabase } from './supabase';
import {
  PURCHASE_ATTACHMENTS_BUCKET,
  PURCHASE_QUOTES_BUCKET,
  detectPurchaseFileType,
} from './purchase';
import type {
  PurchaseCurrency,
  PurchaseItemCost,
  PurchaseOrder,
  PurchaseOrderAttachment,
  PurchaseOrderBundle,
  PurchaseOrderCost,
  PurchaseOrderItem,
  PurchaseReceipt,
  PurchaseSaleOption,
  PurchaseStatus,
} from '@/types';

function sanitizeFileNamePart(name: string): string {
  const base = name.replace(/\.[^/.]+$/, '');
  const clean = base
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 40);
  return clean || 'file';
}

export async function fetchPurchaseSales(): Promise<PurchaseSaleOption[]> {
  const { data, error } = await supabase.rpc('list_purchase_sales');
  if (error) throw error;
  return (data ?? []) as PurchaseSaleOption[];
}

export async function fetchPurchaseOrderBundles(includeCosts: boolean): Promise<PurchaseOrderBundle[]> {
  const [ordersRes, itemsRes, attRes, recRes, orderCostRes, itemCostRes] = await Promise.all([
    supabase.from('purchase_orders').select('*').order('order_no', { ascending: false }),
    supabase.from('purchase_order_items').select('*').order('sort_order', { ascending: true }),
    supabase.from('purchase_order_attachments').select('*').order('created_at', { ascending: true }),
    supabase.from('purchase_receipts').select('*').order('received_date', { ascending: false }).order('created_at', { ascending: false }),
    includeCosts ? supabase.from('purchase_order_costs').select('*') : Promise.resolve({ data: [], error: null }),
    includeCosts ? supabase.from('purchase_item_costs').select('*') : Promise.resolve({ data: [], error: null }),
  ]);

  if (ordersRes.error) throw ordersRes.error;
  if (itemsRes.error) throw itemsRes.error;
  if (attRes.error) throw attRes.error;
  if (recRes.error) throw recRes.error;
  if (orderCostRes.error) throw orderCostRes.error;
  if (itemCostRes.error) throw itemCostRes.error;

  const orders = (ordersRes.data ?? []) as PurchaseOrder[];
  const itemsByOrder = new Map<string, PurchaseOrderItem[]>();
  for (const raw of (itemsRes.data ?? []) as PurchaseOrderItem[]) {
    const it = { ...raw, qty_ordered: Number(raw.qty_ordered) };
    const arr = itemsByOrder.get(it.order_id) ?? [];
    arr.push(it);
    itemsByOrder.set(it.order_id, arr);
  }

  const attsByOrder = new Map<string, PurchaseOrderAttachment[]>();
  for (const att of (attRes.data ?? []) as PurchaseOrderAttachment[]) {
    const arr = attsByOrder.get(att.order_id) ?? [];
    arr.push(att);
    attsByOrder.set(att.order_id, arr);
  }

  const receiptsByOrder = new Map<string, PurchaseReceipt[]>();
  for (const raw of (recRes.data ?? []) as PurchaseReceipt[]) {
    const r = { ...raw, qty_good: Number(raw.qty_good), qty_defect: Number(raw.qty_defect) };
    const arr = receiptsByOrder.get(r.order_id) ?? [];
    arr.push(r);
    receiptsByOrder.set(r.order_id, arr);
  }

  const orderCostMap = new Map<string, PurchaseOrderCost>();
  for (const oc of (orderCostRes.data ?? []) as PurchaseOrderCost[]) {
    orderCostMap.set(oc.order_id, oc);
  }

  const itemCostsByOrder = new Map<string, Record<string, PurchaseItemCost>>();
  for (const raw of (itemCostRes.data ?? []) as PurchaseItemCost[]) {
    const ic: PurchaseItemCost = {
      ...raw,
      unit_price: raw.unit_price === null || raw.unit_price === undefined ? null : Number(raw.unit_price),
    };
    const map = itemCostsByOrder.get(ic.order_id) ?? {};
    map[ic.item_id] = ic;
    itemCostsByOrder.set(ic.order_id, map);
  }

  return orders.map((order) => ({
    order,
    items: itemsByOrder.get(order.id) ?? [],
    attachments: attsByOrder.get(order.id) ?? [],
    receipts: receiptsByOrder.get(order.id) ?? [],
    orderCost: orderCostMap.get(order.id) ?? null,
    itemCostsByItemId: itemCostsByOrder.get(order.id) ?? {},
  }));
}

export interface PurchaseItemDraft {
  /** Existing DB id, or undefined for a newly added row */
  id?: string;
  item_name: string;
  spec: string;
  unit: string;
  qty_ordered: number;
  note: string;
  unit_price: number | null;
  currency: PurchaseCurrency;
  supplier_name: string;
  price_note: string;
}

export interface SavePurchaseOrderInput {
  existing?: PurchaseOrderBundle;
  userId: string;
  title: string;
  sale_user_id: string | null;
  customer_name: string;
  po_number: string;
  needed_by: string | null;
  expected_delivery_date: string | null;
  status: PurchaseStatus;
  note: string;
  items: PurchaseItemDraft[];
  /** Confidential order-level fields */
  supplier_name: string;
  supplier_po: string;
  currency: PurchaseCurrency;
  internal_note: string;
  /** Files to upload / remove */
  newAttachments: File[];
  removedAttachmentIds: string[];
  newQuoteFile: File | null;
  removeQuoteFile: boolean;
}

async function uploadToBucket(bucket: string, orderId: string, file: File, subfolder?: string) {
  const detected = await detectPurchaseFileType(file);
  if (!detected) {
    throw new Error(`Tệp "${file.name}" không đúng định dạng hỗ trợ (PDF, JPG, PNG, WEBP, Excel .xlsx/.xls).`);
  }
  const safeBase = sanitizeFileNamePart(file.name);
  const stamp = `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const path = subfolder
    ? `${orderId}/${subfolder}/${stamp}_${safeBase}.${detected.ext}`
    : `${orderId}/${stamp}_${safeBase}.${detected.ext}`;

  const { error } = await supabase.storage
    .from(bucket)
    .upload(path, file.slice(0, file.size, detected.mime), { upsert: false });
  if (error) throw error;

  return {
    file_path: path,
    file_name: file.name,
    mime_type: detected.mime,
    file_size: file.size,
  };
}

async function removeStorageFilesBestEffort(bucket: string, paths: string[]) {
  const clean = paths.filter(Boolean);
  if (clean.length === 0) return;
  const { error } = await supabase.storage.from(bucket).remove(clean);
  if (error) console.warn(`Cleanup failed in ${bucket}:`, error);
}

export async function savePurchaseOrder(input: SavePurchaseOrderInput): Promise<PurchaseOrder> {
  const isEdit = Boolean(input.existing);
  const orderId = input.existing?.order.id ?? crypto.randomUUID();
  const uploadedAttPaths: string[] = [];
  let uploadedQuotePath: string | null = null;

  try {
    // 1. Insert or update order header
    const headerPayload = {
      title: input.title.trim(),
      sale_user_id: input.sale_user_id,
      ...(input.sale_user_id ? {} : { sale_name: '', sale_department: '' }),
      customer_name: input.customer_name.trim(),
      po_number: input.po_number.trim(),
      needed_by: input.needed_by,
      expected_delivery_date: input.expected_delivery_date,
      status: input.status,
      note: input.note.trim(),
    };

    let savedOrder: PurchaseOrder;
    if (isEdit) {
      const { data, error } = await supabase
        .from('purchase_orders')
        .update(headerPayload)
        .eq('id', orderId)
        .select('*')
        .single();
      if (error) throw error;
      savedOrder = data as PurchaseOrder;
    } else {
      const { data, error } = await supabase
        .from('purchase_orders')
        .insert({ id: orderId, ...headerPayload, created_by: input.userId })
        .select('*')
        .single();
      if (error) throw error;
      savedOrder = data as PurchaseOrder;
    }

    // 2. Sync items WITHOUT deleting items that already have receipts
    const existingItems = input.existing?.items ?? [];
    const existingItemIds = new Set(existingItems.map((i) => i.id));
    const keptIds = new Set(input.items.map((i) => i.id).filter((id): id is string => Boolean(id)));
    const itemsToDelete = existingItems.filter((i) => !keptIds.has(i.id));

    if (itemsToDelete.length > 0) {
      const receiptItemIds = new Set((input.existing?.receipts ?? []).map((r) => r.item_id));
      const blocked = itemsToDelete.find((i) => receiptItemIds.has(i.id));
      if (blocked) {
        throw new Error(`Không thể xóa "${blocked.item_name}" vì Kho đã ghi nhận hàng về cho món này.`);
      }
      const { error } = await supabase
        .from('purchase_order_items')
        .delete()
        .in('id', itemsToDelete.map((i) => i.id));
      if (error) throw error;
    }

    const itemIdsInOrder: string[] = [];
    for (let idx = 0; idx < input.items.length; idx++) {
      const draft = input.items[idx];
      if (draft.id && existingItemIds.has(draft.id)) {
        const { error } = await supabase
          .from('purchase_order_items')
          .update({
            sort_order: idx,
            item_name: draft.item_name.trim(),
            spec: draft.spec.trim(),
            unit: draft.unit.trim(),
            qty_ordered: draft.qty_ordered,
            note: draft.note.trim(),
          })
          .eq('id', draft.id);
        if (error) throw error;
        itemIdsInOrder.push(draft.id);
      } else {
        const { data, error } = await supabase
          .from('purchase_order_items')
          .insert({
            order_id: orderId,
            sort_order: idx,
            item_name: draft.item_name.trim(),
            spec: draft.spec.trim(),
            unit: draft.unit.trim(),
            qty_ordered: draft.qty_ordered,
            note: draft.note.trim(),
          })
          .select('id')
          .single();
        if (error) throw error;
        itemIdsInOrder.push((data as { id: string }).id);
      }
    }

    // 3. Confidential quote file upload & order cost upsert
    const oldQuotePath = input.existing?.orderCost?.quote_file_path ?? null;
    let nextQuotePath = input.removeQuoteFile ? null : oldQuotePath;
    let nextQuoteName = input.removeQuoteFile ? '' : (input.existing?.orderCost?.quote_file_name ?? '');

    if (input.newQuoteFile) {
      const uploaded = await uploadToBucket(PURCHASE_QUOTES_BUCKET, orderId, input.newQuoteFile);
      uploadedQuotePath = uploaded.file_path;
      nextQuotePath = uploaded.file_path;
      nextQuoteName = uploaded.file_name;
    }

    const { error: orderCostErr } = await supabase.from('purchase_order_costs').upsert({
      order_id: orderId,
      supplier_name: input.supplier_name.trim(),
      supplier_po: input.supplier_po.trim(),
      currency: input.currency,
      internal_note: input.internal_note.trim(),
      quote_file_path: nextQuotePath,
      quote_file_name: nextQuoteName,
      updated_by: input.userId,
    });
    if (orderCostErr) throw orderCostErr;

    // 4. Confidential item costs upsert
    if (itemIdsInOrder.length > 0) {
      const costRows = input.items.map((draft, idx) => ({
        item_id: itemIdsInOrder[idx],
        order_id: orderId,
        unit_price: draft.unit_price,
        currency: draft.currency || input.currency,
        supplier_name: draft.supplier_name.trim(),
        price_note: draft.price_note.trim(),
      }));
      const { error: itemCostErr } = await supabase
        .from('purchase_item_costs')
        .upsert(costRows, { onConflict: 'item_id' });
      if (itemCostErr) throw itemCostErr;
    }

    // 5. Upload new Maket/PO attachments
    for (const file of input.newAttachments) {
      const uploaded = await uploadToBucket(PURCHASE_ATTACHMENTS_BUCKET, orderId, file);
      uploadedAttPaths.push(uploaded.file_path);
      const { error: attErr } = await supabase.from('purchase_order_attachments').insert({
        order_id: orderId,
        file_path: uploaded.file_path,
        file_name: uploaded.file_name,
        mime_type: uploaded.mime_type,
        file_size: uploaded.file_size,
        uploaded_by: input.userId,
      });
      if (attErr) throw attErr;
    }

    // 6. Remove deleted attachments (DB + Storage best effort)
    if (input.removedAttachmentIds.length > 0 && input.existing) {
      const toRemove = input.existing.attachments.filter((a) => input.removedAttachmentIds.includes(a.id));
      if (toRemove.length > 0) {
        const { error: delAttErr } = await supabase
          .from('purchase_order_attachments')
          .delete()
          .in('id', toRemove.map((a) => a.id));
        if (delAttErr) throw delAttErr;
        await removeStorageFilesBestEffort(
          PURCHASE_ATTACHMENTS_BUCKET,
          toRemove.map((a) => a.file_path)
        );
      }
    }

    // Cleanup replaced/removed quote file after DB succeeded
    if (oldQuotePath && oldQuotePath !== nextQuotePath) {
      await removeStorageFilesBestEffort(PURCHASE_QUOTES_BUCKET, [oldQuotePath]);
    }

    return savedOrder;
  } catch (err) {
    // Roll back freshly uploaded storage files if DB write failed
    if (uploadedAttPaths.length > 0) {
      await removeStorageFilesBestEffort(PURCHASE_ATTACHMENTS_BUCKET, uploadedAttPaths);
    }
    if (uploadedQuotePath) {
      await removeStorageFilesBestEffort(PURCHASE_QUOTES_BUCKET, [uploadedQuotePath]);
    }
    throw err;
  }
}

export async function updatePurchaseOrderStatus(orderId: string, status: PurchaseStatus): Promise<void> {
  const { error } = await supabase
    .from('purchase_orders')
    .update({ status })
    .eq('id', orderId);
  if (error) throw error;
}

export async function deletePurchaseOrder(bundle: PurchaseOrderBundle): Promise<void> {
  const { error } = await supabase.from('purchase_orders').delete().eq('id', bundle.order.id);
  if (error) throw error;

  const attPaths = [
    ...bundle.attachments.map((a) => a.file_path),
    ...bundle.receipts.map((r) => r.photo_path).filter((p): p is string => Boolean(p)),
  ];
  await removeStorageFilesBestEffort(PURCHASE_ATTACHMENTS_BUCKET, attPaths);
  if (bundle.orderCost?.quote_file_path) {
    await removeStorageFilesBestEffort(PURCHASE_QUOTES_BUCKET, [bundle.orderCost.quote_file_path]);
  }
}

export async function downloadPurchaseBlob(bucket: string, path: string): Promise<Blob> {
  const { data, error } = await supabase.storage.from(bucket).download(path);
  if (error) throw error;
  return data;
}

export async function createPurchaseSignedUrl(bucket: string, path: string, expiresSec = 300): Promise<string> {
  const { data, error } = await supabase.storage.from(bucket).createSignedUrl(path, expiresSec);
  if (error) throw error;
  return data.signedUrl;
}

export interface RecordPurchaseReceiptInput {
  orderId: string;
  itemId: string;
  userId: string;
  received_date: string;
  qty_good: number;
  qty_defect: number;
  note: string;
  photoFile: File | null;
}

export async function recordPurchaseReceipt(input: RecordPurchaseReceiptInput): Promise<PurchaseReceipt> {
  let uploadedPhotoPath: string | null = null;
  let uploadedPhotoName = '';

  try {
    if (input.photoFile) {
      const uploaded = await uploadToBucket(
        PURCHASE_ATTACHMENTS_BUCKET,
        input.orderId,
        input.photoFile,
        'receipts'
      );
      uploadedPhotoPath = uploaded.file_path;
      uploadedPhotoName = uploaded.file_name;
    }

    const { data, error } = await supabase
      .from('purchase_receipts')
      .insert({
        order_id: input.orderId,
        item_id: input.itemId,
        received_date: input.received_date,
        qty_good: input.qty_good,
        qty_defect: input.qty_defect,
        note: input.note.trim(),
        photo_path: uploadedPhotoPath,
        photo_name: uploadedPhotoName,
        received_by: input.userId,
      })
      .select('*')
      .single();

    if (error) throw error;
    const raw = data as PurchaseReceipt;
    return {
      ...raw,
      qty_good: Number(raw.qty_good),
      qty_defect: Number(raw.qty_defect),
    };
  } catch (err) {
    if (uploadedPhotoPath) {
      await removeStorageFilesBestEffort(PURCHASE_ATTACHMENTS_BUCKET, [uploadedPhotoPath]);
    }
    throw err;
  }
}

export async function deletePurchaseReceipt(receipt: PurchaseReceipt): Promise<void> {
  const { error } = await supabase.from('purchase_receipts').delete().eq('id', receipt.id);
  if (error) throw error;
  if (receipt.photo_path) {
    await removeStorageFilesBestEffort(PURCHASE_ATTACHMENTS_BUCKET, [receipt.photo_path]);
  }
}
