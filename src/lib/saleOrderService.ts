import type {
  SaleOrder,
  SaleOrderInput,
  SalePayment,
  SalePaymentInput,
  SaleShipment,
  SaleShipmentInput,
} from '@/types';
import { supabase } from './supabase';

export async function fetchMySaleOrders(): Promise<SaleOrder[]> {
  const { data, error } = await supabase
    .from('sale_orders')
    .select('*')
    .order('sort_order', { ascending: true })
    .order('created_at', { ascending: false });
  if (error) throw error;
  return (data ?? []) as SaleOrder[];
}

export async function fetchMySaleShipments(): Promise<SaleShipment[]> {
  const { data, error } = await supabase
    .from('sale_shipments')
    .select('*')
    .order('sort_order', { ascending: true })
    .order('created_at', { ascending: false });
  if (error) throw error;
  return (data ?? []) as SaleShipment[];
}

export async function fetchMySalePayments(): Promise<SalePayment[]> {
  const { data, error } = await supabase
    .from('sale_payments')
    .select('*')
    .order('sort_order', { ascending: true })
    .order('created_at', { ascending: false });
  if (error) throw error;
  return (data ?? []) as SalePayment[];
}

export async function saveSaleOrder(
  input: SaleOrderInput,
  existingId?: string
): Promise<SaleOrder> {
  const payload = {
    customer_name: input.customer_name.trim(),
    po_number: input.po_number.trim(),
    product: input.product.trim(),
    qty: input.qty,
    artwork_cylinder: (input.artwork_cylinder ?? '').trim(),
    weaving_start: input.weaving_start.trim(),
    printing_start: input.printing_start.trim(),
    heat_seal_start: input.heat_seal_start.trim(),
    sewing_start: input.sewing_start.trim(),
    subcontract_return: input.subcontract_return.trim(),
    label_order: input.label_order.trim(),
    other_item_order: input.other_item_order.trim(),
    carton_order: input.carton_order.trim(),
    packing_status: input.packing_status.trim(),
    ship_booking: input.ship_booking.trim(),
    crd_date: input.crd_date || null,
    request_fty_etd: input.request_fty_etd || null,
    inspection_date: input.inspection_date.trim(),
    factory_etd: input.factory_etd || null,
    production_status: input.production_status.trim(),
    note: input.note.trim(),
    ...(input.sort_order !== undefined ? { sort_order: input.sort_order } : {}),
  };

  const query = existingId
    ? supabase.from('sale_orders').update(payload).eq('id', existingId).select('*').single()
    : supabase.from('sale_orders').insert(payload).select('*').single();

  const { data, error } = await query;
  if (error) throw error;
  return data as SaleOrder;
}

export async function deleteSaleOrder(id: string): Promise<void> {
  const { error } = await supabase.from('sale_orders').delete().eq('id', id);
  if (error) throw error;
}

export async function saveSaleShipment(
  input: SaleShipmentInput,
  existingId?: string
): Promise<SaleShipment> {
  const payload = {
    customer_name: input.customer_name.trim(),
    po_so: input.po_so.trim(),
    booking_no: input.booking_no.trim(),
    forwarder: input.forwarder.trim(),
    pod: input.pod.trim(),
    ctn_type: input.ctn_type.trim() || 'FCL',
    etd: input.etd || null,
    eta: input.eta || null,
    cy_cutoff: input.cy_cutoff.trim(),
    si_cutoff: input.si_cutoff.trim(),
    vgm_cutoff: input.vgm_cutoff.trim(),
    crd_date: input.crd_date.trim(),
    loading_date: input.loading_date.trim(),
    status: input.status.trim(),
    note: input.note.trim(),
    ...(input.sort_order !== undefined ? { sort_order: input.sort_order } : {}),
  };

  const query = existingId
    ? supabase.from('sale_shipments').update(payload).eq('id', existingId).select('*').single()
    : supabase.from('sale_shipments').insert(payload).select('*').single();

  const { data, error } = await query;
  if (error) throw error;
  return data as SaleShipment;
}

export async function deleteSaleShipment(id: string): Promise<void> {
  const { error } = await supabase.from('sale_shipments').delete().eq('id', id);
  if (error) throw error;
}

export async function saveSalePayment(
  input: SalePaymentInput,
  existingId?: string
): Promise<SalePayment> {
  const payload = {
    customer_name: input.customer_name.trim(),
    po_invoice: input.po_invoice.trim(),
    currency: input.currency,
    total_amount: Math.max(0, Number(input.total_amount) || 0),
    deposit_amount: Math.max(0, Number(input.deposit_amount) || 0),
    deposit_date: input.deposit_date || null,
    payment_term: input.payment_term.trim(),
    due_date: input.due_date || null,
    paid_date: input.paid_date || null,
    status: input.status,
    note: input.note.trim(),
    ...(input.sort_order !== undefined ? { sort_order: input.sort_order } : {}),
  };

  const query = existingId
    ? supabase.from('sale_payments').update(payload).eq('id', existingId).select('*').single()
    : supabase.from('sale_payments').insert(payload).select('*').single();

  const { data, error } = await query;
  if (error) throw error;
  return data as SalePayment;
}

export async function deleteSalePayment(id: string): Promise<void> {
  const { error } = await supabase.from('sale_payments').delete().eq('id', id);
  if (error) throw error;
}

/**
 * Batch imports parsed Excel sheets for the signed-in Sale.
 * RLS ensures only this Sale's own rows can ever be inserted or cleared.
 */
export async function importSaleWorkbookBatch(params: {
  orders: SaleOrderInput[];
  shipments: SaleShipmentInput[];
  payments: SalePaymentInput[];
  replaceExisting: boolean;
  userId: string;
}): Promise<void> {
  const { orders, shipments, payments, replaceExisting, userId } = params;

  if (replaceExisting) {
    if (orders.length > 0) {
      const { error } = await supabase.from('sale_orders').delete().eq('owner_id', userId);
      if (error) throw error;
    }
    if (shipments.length > 0) {
      const { error } = await supabase.from('sale_shipments').delete().eq('owner_id', userId);
      if (error) throw error;
    }
    if (payments.length > 0) {
      const { error } = await supabase.from('sale_payments').delete().eq('owner_id', userId);
      if (error) throw error;
    }
  }

  const chunkInsert = async <T extends object>(table: string, rows: T[]) => {
    const CHUNK = 150;
    for (let i = 0; i < rows.length; i += CHUNK) {
      const slice = rows.slice(i, i + CHUNK);
      const { error } = await supabase.from(table).insert(slice);
      if (error) throw error;
    }
  };

  if (orders.length > 0) await chunkInsert('sale_orders', orders);
  if (shipments.length > 0) await chunkInsert('sale_shipments', shipments);
  if (payments.length > 0) await chunkInsert('sale_payments', payments);
}
