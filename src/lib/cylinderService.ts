import { supabase } from './supabase';
import type { CylinderOrder, CylinderOrderFields, CylinderRole, CylinderStatus, Profile } from '@/types';

const BUCKET = 'cylinder-files';

export async function fetchCylinderRole(userId: string): Promise<CylinderRole | null> {
  const { data, error } = await supabase
    .from('cylinder_access')
    .select('role')
    .eq('user_id', userId)
    .maybeSingle();
  if (error) throw error;
  return (data?.role ?? null) as CylinderRole | null;
}

export async function fetchCylinderOrders(): Promise<CylinderOrder[]> {
  const { data, error } = await supabase
    .from('cylinder_orders')
    .select('*')
    .order('order_no', { ascending: false });
  if (error) throw error;
  return (data ?? []) as CylinderOrder[];
}

/** Owner only: every account, and who is buying the cylinders now. */
export async function fetchCylinderPeople(): Promise<{ profiles: Profile[]; buyerId: string | null }> {
  const [people, buyer] = await Promise.all([
    supabase.from('profiles').select('*').order('full_name'),
    supabase.from('cylinder_access').select('user_id').eq('role', 'buyer').maybeSingle(),
  ]);
  if (people.error) throw people.error;
  if (buyer.error) throw buyer.error;
  return { profiles: (people.data ?? []) as Profile[], buyerId: buyer.data?.user_id ?? null };
}

export async function setCylinderBuyer(userId: string | null): Promise<void> {
  const { error } = userId
    ? await supabase
        .from('cylinder_access')
        .upsert({ role: 'buyer', user_id: userId, updated_at: new Date().toISOString() })
    : await supabase.from('cylinder_access').delete().eq('role', 'buyer');
  if (error) throw error;
}

async function uploadDesign(orderId: string, file: File) {
  const path = `${orderId}/${Date.now()}.pdf`;
  const { error } = await supabase.storage
    .from(BUCKET)
    .upload(path, file, { contentType: 'application/pdf' });
  if (error) throw error;
  return { file_path: path, file_name: file.name, file_size: file.size };
}

/** Best effort: a leftover file is only visible to the same two people. */
async function removeDesign(path: string) {
  const { error } = await supabase.storage.from(BUCKET).remove([path]);
  if (error) console.error('Cylinder file cleanup failed:', error);
}

export async function createCylinderOrder(fields: CylinderOrderFields, file: File): Promise<CylinderOrder> {
  const id = crypto.randomUUID();
  const design = await uploadDesign(id, file);
  const { data, error } = await supabase
    .from('cylinder_orders')
    .insert({ id, ...fields, ...design })
    .select('*')
    .single();
  if (error) {
    await removeDesign(design.file_path);
    throw error;
  }
  return data as CylinderOrder;
}

export async function updateCylinderOrder(
  order: CylinderOrder,
  fields: CylinderOrderFields,
  file: File | null
): Promise<CylinderOrder> {
  const design = file ? await uploadDesign(order.id, file) : null;
  const { data, error } = await supabase
    .from('cylinder_orders')
    .update({ ...fields, ...design })
    .eq('id', order.id)
    .select('*')
    .single();
  if (error) {
    if (design) await removeDesign(design.file_path);
    throw error;
  }
  if (design) await removeDesign(order.file_path);
  return data as CylinderOrder;
}

/** Null when the order was changed since this person last saw it, so nothing was saved. */
export async function setCylinderStatus(
  order: CylinderOrder,
  status: CylinderStatus
): Promise<CylinderOrder | null> {
  const { data, error } = await supabase
    .from('cylinder_orders')
    .update({ status })
    .eq('id', order.id)
    .eq('revision', order.revision)
    .eq('status', order.status)
    .select('*');
  if (error) throw error;
  return (data?.[0] ?? null) as CylinderOrder | null;
}

export async function deleteCylinderOrder(order: CylinderOrder): Promise<void> {
  const { data, error } = await supabase.from('cylinder_orders').delete().eq('id', order.id).select('id');
  if (error) throw error;
  if (!data?.length) throw new Error('Order not deleted: it is no longer cancelled');
  await removeDesign(order.file_path);
}

export async function downloadCylinderFile(order: CylinderOrder): Promise<Blob> {
  const { data, error } = await supabase.storage.from(BUCKET).download(order.file_path);
  if (error || !data) throw error ?? new Error('Không tải được file thiết kế');
  return data;
}
