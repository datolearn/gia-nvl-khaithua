import type { UserRole } from '@/types';

export type MainTab = 'lookup' | 'documents' | 'orders' | 'apal' | 'cylinder' | 'purchase' | 'admin';

/** Short names shown in lists and badges */
export const ROLE_LABELS: Record<UserRole, string> = {
  admin: 'Admin',
  staff: 'Sale',
  procurement: 'Thu mua',
  warehouse: 'Kho',
};

/** Choices when creating an account or changing a role */
export const ROLE_OPTIONS: { value: UserRole; label: string }[] = [
  { value: 'staff', label: 'Sale (Nhân viên — tra giá)' },
  { value: 'procurement', label: 'Thu mua' },
  { value: 'warehouse', label: 'Kho' },
  { value: 'admin', label: 'Admin (Toàn quyền)' },
];

export function roleLabel(role: UserRole | string): string {
  return ROLE_LABELS[role as UserRole] ?? 'Nhân viên';
}

/**
 * Only Admin and Sale may load the price lists. Thu mua and Kho must never download them
 * or keep a copy on the machine (the database refuses them too).
 */
export function canUsePrices(role: UserRole | string): boolean {
  return role === 'admin' || role === 'staff';
}

/** All four roles have their own scoped Purchase view (locked by Supabase RLS). */
export function canUsePurchase(role: UserRole | string): boolean {
  return role === 'admin' || role === 'staff' || role === 'procurement' || role === 'warehouse';
}

/**
 * Tabs a role may open, in the order shown in the top bar (this is also the Alt+number order).
 * `hasCylinder` is true for whoever has access to print cylinder orders, whatever their role.
 */
export function visibleTabs(role: UserRole | string, hasCylinder: boolean): MainTab[] {
  const tabs: MainTab[] = [];
  if (canUsePrices(role)) tabs.push('lookup', 'documents', 'orders', 'apal');
  else if (!canUsePurchase(role)) return [];
  if (hasCylinder) tabs.push('cylinder');
  if (canUsePurchase(role)) tabs.push('purchase');
  if (role === 'admin') tabs.push('admin');
  // Thu mua & Kho open on their own work first, even when they also buy cylinders
  if (!canUsePrices(role) && tabs[0] !== 'purchase') {
    return ['purchase', ...tabs.filter((t) => t !== 'purchase')];
  }
  return tabs;
}

export function defaultTab(role: UserRole | string, hasCylinder: boolean): MainTab {
  return visibleTabs(role, hasCylinder)[0] ?? 'lookup';
}
