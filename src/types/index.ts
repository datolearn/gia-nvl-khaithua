export type UserRole = 'admin' | 'staff' | 'procurement' | 'warehouse';

export interface Profile {
  id: string;
  email: string;
  username?: string | null;
  full_name: string;
  department: string;
  role: UserRole;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export type CategoryGroupType = 'manh' | 'gia_cong' | 'nvl_phu' | 'tham_khao';

export interface PriceCategory {
  code: string;
  name: string;
  group_type: CategoryGroupType;
  description: string;
  sort_order: number;
  active_version_id: string | null;
  updated_at: string;
}

export interface DiffSummary {
  added: number;
  updated: number;
  increased: number;
  decreased: number;
  removed: number;
  unchanged: number;
}

export interface PriceVersion {
  id: string;
  category_code: string;
  version_label: string;
  effective_date: string;
  source_filename: string;
  source_storage_path: string | null;
  notes: string;
  item_count: number;
  diff_summary: DiffSummary;
  is_active: boolean;
  created_by: string | null;
  created_at: string;
}

export interface PriceItem {
  id?: number;
  version_id?: string;
  category_code: string;
  item_key: string;
  sub_group: string;
  section: string;
  item_code: string;
  item_name: string;
  spec: string;
  gsm: number | null;
  width_cm: number | null;
  unit: string;
  currency: string;
  worker_price: number | null;
  leader_price: number | null;
  sell_price: number | null;
  secondary_price: number | null;
  secondary_label: string;
  prev_sell_price: number | null;
  price_change_pct: number | null;
  sheet_effective_date: string;
  note: string;
  search_text: string;
  sort_order: number;
}

export interface PriceNote {
  id?: number;
  version_id?: string;
  sub_group: string;
  note_text: string;
  sort_order: number;
}

export type DocGroup = 'manh_nvl' | 'gia_cong' | 'quy_dinh' | 'tham_khao';
export type DocFileType = 'pdf' | 'image' | 'docx' | 'xlsx';

export interface PriceDocument {
  id: string;
  title: string;
  doc_group: DocGroup;
  category_code: string | null;
  file_name: string;
  file_type: DocFileType;
  mime_type: string;
  file_size: number;
  storage_path: string;
  effective_date: string;
  version_number: number;
  is_latest: boolean;
  description: string;
  search_text: string;
  uploaded_by: string | null;
  created_at: string;
}

export interface ParseWarning {
  sheet: string;
  row?: number;
  level: 'warning' | 'error';
  message: string;
}

export interface ParsedWorkbookResult {
  categoryCode: string;
  items: PriceItem[];
  notes: PriceNote[];
  warnings: ParseWarning[];
  skippedHiddenSheets: string[];
  parsedSheets: string[];
  detectedEffectiveDate: string | null;
}

export interface DiffItemPreview {
  /** 'other' = giá bán giữ nguyên nhưng giá CN / tổ trưởng / giá phụ / ĐVT thay đổi */
  status: 'added' | 'increased' | 'decreased' | 'other' | 'unchanged' | 'removed';
  item_key: string;
  sub_group: string;
  item_name: string;
  spec: string;
  old_price: number | null;
  new_price: number | null;
  change_pct: number | null;
  /** Biến động lớn nhất trong mọi cột giá (giữ dấu), kể cả giá CN và giá phụ */
  max_change_pct: number | null;
  unit: string;
  currency?: string;
  /** True khi đổi đơn vị tính hoặc tiền tệ giữa 2 phiên bản */
  unit_changed?: boolean;
  /** Thay đổi của các cột ngoài giá bán, VD: "Giá CN: 100 → 120" */
  detail?: string;
}

export interface PriceHistoryPoint {
  version_id: string;
  version_label: string;
  effective_date: string;
  sell_price: number | null;
  worker_price: number | null;
  secondary_price: number | null;
}

/**
 * 'owner' manages print cylinder orders and 'buyer' buys the cylinders: both see every order.
 * 'sender' sends orders and sees only their own. Nobody else can see any.
 */
export type CylinderRole = 'owner' | 'buyer' | 'sender';
export type CylinderStatus = 'new' | 'received' | 'ordered' | 'arrived' | 'cancelled';

/** The part of an order the sender fills in. */
export interface CylinderOrderFields {
  name: string;
  width_cm: number;
  height_cm: number;
  gusset_cm: number | null;
  structure: string;
  mouth_fold_cm: number | null;
  handle_gap_cm: number | null;
  film: string;
  has_sample: boolean;
  colors: string[];
  invoice_company: string;
  needed_by: string | null;
  note: string;
}

export interface CylinderOrder extends CylinderOrderFields {
  id: string;
  order_no: number;
  file_path: string;
  file_name: string;
  file_size: number;
  status: CylinderStatus;
  status_at: string;
  /** Goes up every time the content changes after sending */
  revision: number;
  revised_at: string | null;
  created_by: string;
  sender_name: string;
  sender_department: string;
  created_at: string;
}

// ============================================================================
// Private per-Sale Order Tracker (Production + Shipping + Payment)
// ============================================================================

export type SaleCurrency = 'USD' | 'VND' | 'EUR' | 'CNY';
export type SalePaymentStatus = 'unpaid' | 'deposit_paid' | 'paid';

export interface SaleOrderInput {
  customer_name: string;
  po_number: string;
  product: string;
  qty: number | null;
  artwork_cylinder?: string;
  weaving_start: string;
  printing_start: string;
  heat_seal_start: string;
  sewing_start: string;
  subcontract_return: string;
  label_order: string;
  other_item_order: string;
  carton_order: string;
  packing_status: string;
  ship_booking: string;
  crd_date: string | null;
  request_fty_etd: string | null;
  inspection_date: string;
  factory_etd: string | null;
  production_status: string;
  note: string;
  sort_order?: number;
}

export interface SaleOrder extends SaleOrderInput {
  id: string;
  owner_id: string;
  artwork_cylinder: string;
  sort_order: number;
  created_at: string;
  updated_at: string;
}

export interface SaleShipmentInput {
  customer_name: string;
  po_so: string;
  booking_no: string;
  forwarder: string;
  pod: string;
  ctn_type: string;
  etd: string | null;
  eta: string | null;
  cy_cutoff: string;
  si_cutoff: string;
  vgm_cutoff: string;
  crd_date: string;
  loading_date: string;
  status: string;
  note: string;
  sort_order?: number;
}

export interface SaleShipment extends SaleShipmentInput {
  id: string;
  owner_id: string;
  sort_order: number;
  created_at: string;
  updated_at: string;
}

export interface SalePaymentInput {
  customer_name: string;
  po_invoice: string;
  currency: SaleCurrency;
  total_amount: number;
  deposit_amount: number;
  deposit_date: string | null;
  payment_term: string;
  due_date: string | null;
  paid_date: string | null;
  status: SalePaymentStatus;
  note: string;
  sort_order?: number;
}

export interface SalePayment extends SalePaymentInput {
  id: string;
  owner_id: string;
  sort_order: number;
  created_at: string;
  updated_at: string;
}

// ============================================================================
// Procurement & Warehouse (Thu mua & Kho)
// ============================================================================

export type PurchaseStatus =
  | 'processing'
  | 'ordered'
  | 'partial'
  | 'completed'
  | 'closed_short'
  | 'cancelled';

export type PurchaseCurrency = 'VND' | 'USD' | 'CNY' | 'EUR';

export interface PurchaseSaleOption {
  id: string;
  full_name: string;
  username: string | null;
  department: string;
}

export interface PurchaseOrder {
  id: string;
  order_no: number;
  title: string;
  sale_user_id: string | null;
  sale_name: string;
  sale_department: string;
  customer_name: string;
  po_number: string;
  needed_by: string | null;
  expected_delivery_date: string | null;
  status: PurchaseStatus;
  status_at: string;
  note: string;
  created_by: string;
  created_at: string;
  updated_at: string;
}

export interface PurchaseOrderItem {
  id: string;
  order_id: string;
  sort_order: number;
  item_name: string;
  spec: string;
  unit: string;
  qty_ordered: number;
  note: string;
  created_at: string;
  updated_at: string;
}

export interface PurchaseOrderAttachment {
  id: string;
  order_id: string;
  file_path: string;
  file_name: string;
  mime_type: string;
  file_size: number;
  uploaded_by: string;
  created_at: string;
}

export interface PurchaseOrderCost {
  order_id: string;
  supplier_name: string;
  supplier_po: string;
  currency: PurchaseCurrency;
  internal_note: string;
  quote_file_path: string | null;
  quote_file_name: string;
  updated_by: string | null;
  updated_at: string;
}

export interface PurchaseItemCost {
  item_id: string;
  order_id: string;
  unit_price: number | null;
  currency: PurchaseCurrency;
  supplier_name: string;
  price_note: string;
  updated_at: string;
}

export interface PurchaseReceipt {
  id: string;
  order_id: string;
  item_id: string;
  received_date: string;
  qty_good: number;
  qty_defect: number;
  note: string;
  photo_path: string | null;
  photo_name: string;
  received_by: string;
  received_by_name: string;
  created_at: string;
}

export interface PurchaseOrderBundle {
  order: PurchaseOrder;
  items: PurchaseOrderItem[];
  attachments: PurchaseOrderAttachment[];
  receipts: PurchaseReceipt[];
  /** Present only for Procurement and Admin (locked by Supabase RLS) */
  orderCost: PurchaseOrderCost | null;
  itemCostsByItemId: Record<string, PurchaseItemCost>;
}
