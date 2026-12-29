import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const INTERNAL_DOMAIN = "khaithua.vn";
const ALLOWED_ROLES = new Set(["admin", "staff", "procurement", "warehouse"]);

function normalizeRole(rawRole: unknown): string {
  const role = String(rawRole ?? "staff").trim().toLowerCase();
  return ALLOWED_ROLES.has(role) ? role : "staff";
}

function normalizeIdentifier(rawInput: string): { email: string; username: string } {
  const trimmed = rawInput.trim();
  if (trimmed.includes("@")) {
    const email = trimmed.toLowerCase();
    const username = email.split("@")[0].toUpperCase();
    return { email, username };
  }
  const cleanId = trimmed.replace(/\s+/g, "_");
  return {
    email: `${cleanId.toLowerCase()}@${INTERNAL_DOMAIN}`,
    username: cleanId.toUpperCase(),
  };
}

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY");

    if (!supabaseUrl || !serviceRoleKey || !anonKey) {
      return jsonResponse({ error: "Server configuration missing" }, 500);
    }

    const authHeader = req.headers.get("Authorization");
    if (!authHeader) {
      return jsonResponse({ error: "Thiếu thông tin xác thực" }, 401);
    }

    const userClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authHeader } },
      auth: { persistSession: false },
    });

    const { data: userData, error: userErr } = await userClient.auth.getUser();
    if (userErr || !userData.user) {
      return jsonResponse({ error: "Phiên đăng nhập không hợp lệ" }, 401);
    }

    const adminClient = createClient(supabaseUrl, serviceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });

    const { data: callerProfile, error: profileErr } = await adminClient
      .from("profiles")
      .select("id, role, is_active")
      .eq("id", userData.user.id)
      .single();

    if (profileErr || !callerProfile || !callerProfile.is_active || callerProfile.role !== "admin") {
      return jsonResponse({ error: "Chỉ quản trị viên (Admin) mới có quyền thực hiện thao tác này" }, 403);
    }

    const payload = await req.json();
    const action = payload?.action as string;

    // Whoever sets a password can sign in as that person, so the accounts that can see
    // cylinder orders are only managed by the owner of those orders (or by themselves).
    if (["set_active", "update", "reset_password"].includes(action)) {
      const targetId = String(payload.user_id ?? "").toLowerCase();
      if (targetId !== callerProfile.id) {
        const { data: access, error: accessErr } = await adminClient
          .from("cylinder_access")
          .select("role, user_id");
        if (accessErr) return jsonResponse({ error: accessErr.message }, 500);

        const isMember = access.some((a) => a.user_id === targetId);
        const callerIsOwner = access.some((a) => a.role === "owner" && a.user_id === callerProfile.id);
        if (isMember && !callerIsOwner) {
          return jsonResponse({
            error: "Tài khoản này dùng cho đơn đặt trục in, chỉ người gửi đơn mới thay đổi được",
          }, 403);
        }
      }
    }

    if (action === "list") {
      const { data: profiles, error } = await adminClient
        .from("profiles")
        .select("id, email, username, full_name, department, role, is_active, created_at, updated_at")
        .order("created_at", { ascending: false });

      if (error) return jsonResponse({ error: error.message }, 400);
      return jsonResponse({ users: profiles ?? [] });
    }

    if (action === "create") {
      const rawId = String(payload.username ?? payload.email ?? "").trim();
      const password = String(payload.password ?? "");
      const full_name = String(payload.full_name ?? "").trim();
      const department = String(payload.department ?? "").trim();
      const role = normalizeRole(payload.role);

      if (!rawId || rawId.length < 2) {
        return jsonResponse({ error: "ID đăng nhập phải từ 2 ký tự trở lên" }, 400);
      }
      if (password.length < 6) {
        return jsonResponse({ error: "Mật khẩu phải từ 6 ký tự trở lên" }, 400);
      }

      const { email, username } = normalizeIdentifier(rawId);

      const { data: created, error: createErr } = await adminClient.auth.admin.createUser({
        email,
        password,
        email_confirm: true,
        app_metadata: { role, username, full_name: full_name || username, department },
      });

      if (createErr || !created.user) {
        return jsonResponse({ error: createErr?.message ?? "Không tạo được tài khoản" }, 400);
      }

      const { error: upsertErr } = await adminClient.from("profiles").upsert({
        id: created.user.id,
        email,
        username,
        full_name: full_name || username,
        department,
        role,
        is_active: true,
        updated_at: new Date().toISOString(),
      });

      if (upsertErr) {
        return jsonResponse({ error: upsertErr.message }, 400);
      }

      return jsonResponse({
        user: { id: created.user.id, email, username, full_name: full_name || username, department, role, is_active: true },
      });
    }

    if (action === "set_active") {
      const targetId = String(payload.user_id ?? "");
      const isActive = Boolean(payload.is_active);

      if (!targetId) return jsonResponse({ error: "Thiếu user_id" }, 400);
      if (targetId === callerProfile.id && !isActive) {
        return jsonResponse({ error: "Không thể tự khóa tài khoản Admin đang sử dụng" }, 400);
      }

      const { error: updErr } = await adminClient
        .from("profiles")
        .update({ is_active: isActive, updated_at: new Date().toISOString() })
        .eq("id", targetId);

      if (updErr) return jsonResponse({ error: updErr.message }, 400);

      const { error: banErr } = await adminClient.auth.admin.updateUserById(targetId, {
        ban_duration: isActive ? "none" : "876000h",
      });

      if (banErr) return jsonResponse({ error: banErr.message }, 400);

      return jsonResponse({ success: true, is_active: isActive });
    }

    if (action === "update") {
      const targetId = String(payload.user_id ?? "");
      const full_name = String(payload.full_name ?? "").trim();
      const department = String(payload.department ?? "").trim();
      const role = normalizeRole(payload.role);

      if (!targetId) return jsonResponse({ error: "Thiếu user_id" }, 400);
      if (targetId === callerProfile.id && role !== "admin") {
        return jsonResponse({ error: "Không thể tự hạ quyền Admin của chính mình" }, 400);
      }

      const { error: updErr } = await adminClient
        .from("profiles")
        .update({ full_name, department, role, updated_at: new Date().toISOString() })
        .eq("id", targetId);

      if (updErr) return jsonResponse({ error: updErr.message }, 400);

      await adminClient.auth.admin.updateUserById(targetId, {
        app_metadata: { role, full_name, department },
      });

      return jsonResponse({ success: true });
    }

    if (action === "reset_password") {
      const targetId = String(payload.user_id ?? "");
      const password = String(payload.password ?? "");

      if (!targetId) return jsonResponse({ error: "Thiếu user_id" }, 400);
      if (password.length < 6) {
        return jsonResponse({ error: "Mật khẩu mới phải từ 6 ký tự trở lên" }, 400);
      }

      const { error: pwErr } = await adminClient.auth.admin.updateUserById(targetId, {
        password,
      });

      if (pwErr) return jsonResponse({ error: pwErr.message }, 400);
      return jsonResponse({ success: true });
    }

    return jsonResponse({ error: `Hành động không hợp lệ: ${action}` }, 400);
  } catch (err) {
    return jsonResponse({ error: err instanceof Error ? err.message : "Internal error" }, 500);
  }
});
