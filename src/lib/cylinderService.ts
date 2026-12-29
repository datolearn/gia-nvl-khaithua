import { supabase } from './supabase';
import { designFileType } from './cylinder';
import type { CylinderOrder, CylinderOrderFields, CylinderRole, CylinderStatus, Profile } from '@/types';

const BUCKET = 'cylinder-files';

export async function fetchCylinderRole(userId: string): Promise<CylinderRole | null> {
  const [access, sender] = await Promise.all([
    supabase.from('cylinder_access').select('role').eq('user_id', userId).maybeSingle(),
    supabase.from('cylinder_senders').select('user_id').eq('user_id', userId).maybeSingle(),
  ]);
  if (access.error) throw access.error;
  if (sender.error) throw sender.error;
  if (access.data) return access.data.role as CylinderRole;
  return sender.data ? 'sender' : null;
}

export async function fetchCylinderOrders(): Promise<CylinderOrder[]> {
  const { data, error } = await supabase
    .from('cylinder_orders')
    .select('*')
    .order('order_no', { ascending: false });
  if (error) throw error;
  return (data ?? []) as CylinderOrder[];
}

export interface CylinderPeople {
  profiles: Profile[];
  buyerId: string | null;
  senderIds: string[];
}

/** Owner only: every account, who buys the cylinders now and who may send orders. */
export async function fetchCylinderPeople(): Promise<CylinderPeople> {
  const [people, buyer, senders] = await Promise.all([
    supabase.from('profiles').select('*').order('full_name'),
    supabase.from('cylinder_access').select('user_id').eq('role', 'buyer').maybeSingle(),
    supabase.from('cylinder_senders').select('user_id'),
  ]);
  if (people.error) throw people.error;
  if (buyer.error) throw buyer.error;
  if (senders.error) throw senders.error;
  return {
    profiles: (people.data ?? []) as Profile[],
    buyerId: buyer.data?.user_id ?? null,
    senderIds: (senders.data ?? []).map((s) => s.user_id as string),
  };
}

export async function setCylinderBuyer(userId: string | null): Promise<void> {
  const { error } = userId
    ? await supabase
        .from('cylinder_access')
        .upsert({ role: 'buyer', user_id: userId, updated_at: new Date().toISOString() })
    : await supabase.from('cylinder_access').delete().eq('role', 'buyer');
  if (error) throw error;
}

export async function changeCylinderSenders(add: string[], remove: string[]): Promise<void> {
  if (remove.length > 0) {
    const { error } = await supabase.from('cylinder_senders').delete().in('user_id', remove);
    if (error) throw error;
  }
  if (add.length > 0) {
    const { error } = await supabase.from('cylinder_senders').insert(add.map((user_id) => ({ user_id })));
    if (error) throw error;
  }
}

async function uploadDesign(orderId: string, file: File) {
  const type = await designFileType(file);
  if (!type) throw new Error('Design file is not a PDF, JPG or PNG');
  const path = `${orderId}/${Date.now()}.${type.ext}`;
  // The upload takes its type from the blob itself, not from the contentType option
  const { error } = await supabase.storage.from(BUCKET).upload(path, file.slice(0, file.size, type.mime));
  if (error) throw error;
  return { file_path: path, file_name: file.name, file_size: file.size };
}

/** Best effort: a leftover file is only visible to the people who could see the order. */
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

/** Null when the order was changed since this person last saw it, so nothing was saved. */
export async function updateCylinderOrder(
  order: CylinderOrder,
  fields: CylinderOrderFields,
  file: File | null
): Promise<CylinderOrder | null> {
  const design = file ? await uploadDesign(order.id, file) : null;
  const { data, error } = await supabase
    .from('cylinder_orders')
    .update({ ...fields, ...design })
    .eq('id', order.id)
    .eq('revision', order.revision)
    .eq('status', order.status)
    .select('*');
  if (error) {
    if (design) await removeDesign(design.file_path);
    throw error;
  }
  const saved = (data?.[0] ?? null) as CylinderOrder | null;
  if (!saved) {
    if (design) await removeDesign(design.file_path);
    return null;
  }
  if (design) await removeDesign(order.file_path);
  return saved;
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
