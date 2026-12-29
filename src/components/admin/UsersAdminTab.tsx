import React, { useEffect, useState } from 'react';
import {
  UserPlus,
  Users,
  Shield,
  Lock,
  Unlock,
  KeyRound,
  AlertCircle,
  CheckCircle2,
  Loader2,
} from 'lucide-react';
import type { Profile, UserRole } from '@/types';
import { invokeAdminUsers } from '@/lib/dataService';
import { displayLoginId } from '@/lib/text';
import { ROLE_OPTIONS, roleLabel } from '@/lib/roles';

const ROLE_BADGE: Record<UserRole, string> = {
  admin: 'bg-indigo-100 text-indigo-800',
  staff: 'bg-slate-100 text-slate-700',
  procurement: 'bg-amber-100 text-amber-800',
  warehouse: 'bg-emerald-100 text-emerald-800',
};

interface UsersAdminTabProps {
  currentUserId: string;
}

export const UsersAdminTab: React.FC<UsersAdminTabProps> = ({ currentUserId }) => {
  const [users, setUsers] = useState<Profile[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  // Create form
  const [loginId, setLoginId] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [department, setDepartment] = useState('');
  const [role, setRole] = useState<UserRole>('staff');
  const [creating, setCreating] = useState(false);

  const loadUsers = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await invokeAdminUsers<{ users: Profile[] }>({ action: 'list' });
      setUsers(res.users ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không tải được danh sách người dùng');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadUsers();
  }, []);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreating(true);
    setError(null);
    setSuccess(null);
    try {
      await invokeAdminUsers({
        action: 'create',
        username: loginId.trim(),
        password,
        full_name: fullName,
        department,
        role,
      });
      setSuccess(`Đã tạo tài khoản ${loginId.trim().toUpperCase()} thành công!`);
      setLoginId('');
      setPassword('');
      setFullName('');
      setDepartment('');
      setRole('staff');
      await loadUsers();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Tạo tài khoản thất bại');
    } finally {
      setCreating(false);
    }
  };

  const handleToggleActive = async (u: Profile) => {
    const label = displayLoginId(u.email, u.username);
    const next = !u.is_active;
    const msg = next
      ? `Mở khóa tài khoản ${label}?`
      : `Khóa ngay tài khoản ${label}? Nhân viên này sẽ bị đăng xuất và xóa cache offline ở lần mở app tiếp theo.`;
    if (!confirm(msg)) return;
    setError(null);
    try {
      await invokeAdminUsers({ action: 'set_active', user_id: u.id, is_active: next });
      await loadUsers();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Thao tác thất bại');
    }
  };

  const handleResetPassword = async (u: Profile) => {
    const label = displayLoginId(u.email, u.username);
    const newPw = prompt(`Nhập mật khẩu mới (ít nhất 6 ký tự) cho ${label}:`);
    if (!newPw) return;
    if (newPw.length < 6) {
      setError('Mật khẩu phải từ 6 ký tự trở lên.');
      return;
    }
    setError(null);
    try {
      await invokeAdminUsers({ action: 'reset_password', user_id: u.id, password: newPw });
      setSuccess(`Đã đặt lại mật khẩu cho ${label}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Đổi mật khẩu thất bại');
    }
  };

  const handleChangeRole = async (u: Profile, next: UserRole) => {
    if (next === u.role) return;
    const label = displayLoginId(u.email, u.username);
    if (!confirm(`Đổi vai trò của ${label} từ ${roleLabel(u.role)} sang ${roleLabel(next)}?\nQuyền xem dữ liệu của tài khoản này sẽ đổi theo ở lần đồng bộ kế tiếp.`)) {
      return;
    }
    setError(null);
    setSuccess(null);
    try {
      await invokeAdminUsers({
        action: 'update',
        user_id: u.id,
        full_name: u.full_name,
        department: u.department,
        role: next,
      });
      setSuccess(`Đã đổi ${label} sang vai trò ${roleLabel(next)}.`);
      await loadUsers();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Đổi vai trò thất bại');
    }
  };

  return (
    <div className="space-y-5 max-w-6xl">
      {/* Create User Card */}
      <form onSubmit={handleCreate} className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
        <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
          <UserPlus className="w-5 h-5 text-blue-700" />
          Cấp tài khoản mới (Sale / Thu mua / Kho / Admin)
        </h3>

        {error && (
          <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}
        {success && (
          <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{success}</span>
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-5 gap-3">
          <input
            type="text"
            required
            value={loginId}
            onChange={(e) => setLoginId(e.target.value)}
            placeholder="ID đăng nhập (VD: SALE_01)"
            className="px-3 py-2 text-sm border border-slate-300 rounded-xl"
          />
          <input
            type="text"
            required
            minLength={6}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Mật khẩu (>= 6 ký tự)"
            className="px-3 py-2 text-sm border border-slate-300 rounded-xl"
          />
          <input
            type="text"
            required
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            placeholder="Họ và tên"
            className="px-3 py-2 text-sm border border-slate-300 rounded-xl"
          />
          <input
            type="text"
            value={department}
            onChange={(e) => setDepartment(e.target.value)}
            placeholder="Phòng ban (KD, XNK, KT...)"
            className="px-3 py-2 text-sm border border-slate-300 rounded-xl"
          />
          <select
            value={role}
            onChange={(e) => setRole(e.target.value as UserRole)}
            className="px-3 py-2 text-sm border border-slate-300 rounded-xl bg-white font-medium"
          >
            {ROLE_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </div>

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={creating}
            className="inline-flex items-center gap-2 px-5 py-2 rounded-xl bg-blue-700 hover:bg-blue-800 disabled:bg-blue-400 text-white text-sm font-semibold cursor-pointer"
          >
            {creating && <Loader2 className="w-4 h-4 animate-spin" />}
            Tạo tài khoản
          </button>
        </div>
      </form>

      {/* Users Table */}
      <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
        <h4 className="text-sm font-bold text-slate-800 flex items-center gap-2">
          <Users className="w-4 h-4 text-slate-500" />
          Danh sách tài khoản hệ thống ({users.length})
        </h4>

        {loading ? (
          <div className="py-10 flex justify-center text-slate-400">
            <Loader2 className="w-5 h-5 animate-spin" />
          </div>
        ) : (
          <div className="border border-slate-200 rounded-xl overflow-hidden">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-xs uppercase text-slate-600 border-b border-slate-200">
                <tr>
                  <th className="px-4 py-2.5 text-left">Họ tên & ID đăng nhập</th>
                  <th className="px-4 py-2.5 text-left">Phòng ban</th>
                  <th className="px-4 py-2.5 text-center">Vai trò</th>
                  <th className="px-4 py-2.5 text-center">Trạng thái</th>
                  <th className="px-4 py-2.5 text-right">Thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {users.map((u) => {
                  const isSelf = u.id === currentUserId;
                  return (
                    <tr key={u.id} className="hover:bg-slate-50">
                      <td className="px-4 py-2.5">
                        <div className="font-semibold text-slate-900">
                          {u.full_name || displayLoginId(u.email, u.username)}{' '}
                          {isSelf && <span className="text-xs text-blue-600">(Bạn)</span>}
                        </div>
                        <div className="text-xs font-mono text-slate-500">
                          ID: {displayLoginId(u.email, u.username)}
                        </div>
                      </td>
                      <td className="px-4 py-2.5 text-xs text-slate-600">{u.department || '—'}</td>
                      <td className="px-4 py-2.5 text-center">
                        <span
                          className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold ${
                            ROLE_BADGE[u.role] ?? ROLE_BADGE.staff
                          }`}
                        >
                          {u.role === 'admin' && <Shield className="w-3 h-3" />}
                          {roleLabel(u.role)}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 text-center">
                        {u.is_active ? (
                          <span className="px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-xs font-semibold">
                            Đang hoạt động
                          </span>
                        ) : (
                          <span className="px-2.5 py-0.5 rounded-full bg-red-100 text-red-700 text-xs font-semibold">
                            Đã khóa
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-2.5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          {!isSelf && (
                            <select
                              value={u.role}
                              onChange={(e) => handleChangeRole(u, e.target.value as UserRole)}
                              aria-label="Đổi vai trò"
                              title="Đổi vai trò"
                              className="px-2 py-1 text-xs border border-slate-300 rounded-lg bg-white font-medium cursor-pointer"
                            >
                              {ROLE_OPTIONS.map((o) => (
                                <option key={o.value} value={o.value}>
                                  {roleLabel(o.value)}
                                </option>
                              ))}
                            </select>
                          )}
                          <button
                            onClick={() => handleResetPassword(u)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold cursor-pointer"
                            title="Đặt lại mật khẩu"
                          >
                            <KeyRound className="w-3.5 h-3.5" /> Đổi MK
                          </button>
                          {!isSelf && (
                            <button
                              onClick={() => handleToggleActive(u)}
                              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold cursor-pointer ${
                                u.is_active
                                  ? 'bg-red-50 hover:bg-red-100 text-red-700'
                                  : 'bg-emerald-50 hover:bg-emerald-100 text-emerald-700'
                              }`}
                            >
                              {u.is_active ? (
                                <>
                                  <Lock className="w-3.5 h-3.5" /> Khóa
                                </>
                              ) : (
                                <>
                                  <Unlock className="w-3.5 h-3.5" /> Mở khóa
                                </>
                              )}
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
