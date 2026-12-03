import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { bulkDeleteSchema, changeTimeSchema, createLicenseSchema, deviceLimitSchema, durationToSeconds, licenseActionSchema, licenseIdSchema, updateCustomerSchema } from "./license-schemas";

async function requireAdmin(context: { supabase: any; userId: string }) {
  const { data, error } = await context.supabase.rpc("has_role", { _user_id: context.userId, _role: "admin" });
  if (error || !data) throw new Error("Administrator access required");
}

export const getAdminWorkspace = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await requireAdmin(context);
    const [{ data: licenses, error }, { data: audits }, { data: profiles }, { data: profile }, { data: usage, error: usageError }] = await Promise.all([
      context.supabase.from("licenses").select("*, customers(*), license_activations(*)").is("archived_at", null).order("created_at", { ascending: false }),
      context.supabase.from("audit_logs").select("*").order("created_at", { ascending: false }).limit(100),
      context.supabase.from("admin_profiles").select("id, display_name"),
      context.supabase.from("admin_profiles").select("display_name").eq("id", context.userId).maybeSingle(),
      context.supabase.rpc("admin_switch_usage"),
    ]);
    if (error) throw new Error("Unable to load licenses");
    if (usageError) throw new Error("Unable to load switch usage");
    const usageByLicense = new Map((usage ?? []).map((row: { license_id: string; switches_used_in_window: number }) => [row.license_id, Number(row.switches_used_in_window)]));
    const rows = (licenses ?? []).map((license: any) => {
      const activeDevices = (license.license_activations ?? []).filter((item: any) => !item.deactivated_at);
      return {
        ...license,
        key_ciphertext: undefined,
        key_hash: undefined,
        active_devices: activeDevices,
        active_device_count: activeDevices.length,
        active_device: activeDevices[0] ?? null,
        switches_used_in_window: usageByLicense.get(license.id) ?? 0,
      };
    });
    const names = new Map((profiles ?? []).map((item: any) => [item.id, item.display_name]));
    const auditRows = (audits ?? []).map((item: any) => ({ ...item, administrator_name: item.administrator_id ? names.get(item.administrator_id) ?? "Administrator" : "Validation API" }));
    return { licenses: rows, audits: auditRows, profile: profile ?? null, now: new Date().toISOString() };
  });

export const createLicense = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => createLicenseSchema.parse(input))
  .handler(async ({ data, context }) => {
    await requireAdmin(context);
    const { encryptLicenseKey, generateLicenseKey, hashValue } = await import("./license-crypto.server");
    const key = generateLicenseKey();
    const { data: id, error } = await context.supabase.rpc("admin_create_license_with_switches", {
      _product_identifier: "browser-extension-core",
      _customer_name: data.customerName,
      _phone: data.phone,
      _email: data.email,
      _handle: data.handle,
      _customer_notes: data.customerNotes,
      _key_hash: hashValue(key),
      _key_ciphertext: encryptLicenseKey(key),
      _key_preview: `${key.slice(0, 9)}••••${key.slice(-5)}`,
      _license_type: data.licenseType,
      _duration_seconds: durationToSeconds(data.duration),
      _amount_paid: data.amountPaid,
      _payment_reference: data.paymentReference,
      _license_notes: data.licenseNotes,
      _device_limit: data.deviceLimit,
      _daily_switch_limit: data.dailySwitchLimit as number, // null = unlimited; generated types omit SQL nullability
    });
    if (error || !id) throw new Error(error?.message ?? "Unable to create license");
    return { id, licenseKey: key };
  });

export const updateCustomer = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => updateCustomerSchema.parse(input))
  .handler(async ({ data, context }) => {
    await requireAdmin(context);
    const { error } = await context.supabase.rpc(data.dailySwitchLimit === undefined ? "admin_update_customer" : "admin_update_customer_with_switches", {
      _license_id: data.licenseId, _name: data.customerName, _phone: data.phone,
      _email: data.email, _handle: data.handle, _notes: data.customerNotes,
      _amount_paid: data.amountPaid, _payment_reference: data.paymentReference, _license_notes: data.licenseNotes,
      ...(data.dailySwitchLimit !== undefined ? { _daily_switch_limit: data.dailySwitchLimit } : {}),
    });
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const performLicenseAction = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => licenseActionSchema.parse(input))
  .handler(async ({ data, context }) => {
    await requireAdmin(context);
    if (data.action === "extend" && !data.seconds) throw new Error("Enter an extension duration");
    const args = data.seconds === undefined
      ? { _license_id: data.licenseId, _action: data.action }
      : { _license_id: data.licenseId, _action: data.action, _seconds: data.seconds };
    const { data: result, error } = await context.supabase.rpc("admin_license_action", args);
    if (error) throw new Error(error.message);
    return result;
  });

export const changeLicenseTime = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => changeTimeSchema.parse(input))
  .handler(async ({ data, context }) => {
    await requireAdmin(context);
    const { data: result, error } = await context.supabase.rpc("admin_change_license_time", {
      _license_id: data.licenseId,
      ...(data.seconds !== undefined ? { _seconds: data.seconds } : {}),
      ...(data.expiresAt !== undefined ? { _expires_at: data.expiresAt } : {}),
    });
    if (error) throw new Error(error.message);
    return result;
  });

export const setDeviceLimit = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => deviceLimitSchema.parse(input))
  .handler(async ({ data, context }) => {
    await requireAdmin(context);
    const { error } = await context.supabase.rpc("admin_set_device_limit", {
      _license_id: data.licenseId,
      _device_limit: data.deviceLimit,
    });
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const resetSwitchCooldown = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => licenseIdSchema.parse(input))
  .handler(async ({ data, context }) => {
    await requireAdmin(context);
    const { data: result, error } = await context.supabase.rpc("admin_reset_license_switches", { _license_id: data.licenseId });
    if (error) throw new Error("Unable to reset switch cooldown");
    return result as { ok: boolean; cleared_logs_count: number };
  });

export const deleteLicense = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => licenseIdSchema.parse(input))
  .handler(async ({ data, context }) => {
    await requireAdmin(context);
    const { error } = await context.supabase.rpc("admin_delete_license", { _license_id: data.licenseId });
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const bulkDeleteLicenses = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => bulkDeleteSchema.parse(input))
  .handler(async ({ data, context }) => {
    await requireAdmin(context);
    const { data: result, error } = await context.supabase.rpc("admin_delete_licenses_bulk", { _scope: data.scope });
    if (error) throw new Error(error.message);
    return { deleted: Number((result as any)?.deleted ?? 0) };
  });

export const revealLicenseKey = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => licenseIdSchema.parse(input))
  .handler(async ({ data, context }) => {
    await requireAdmin(context);
    const { data: ciphertext, error } = await context.supabase.rpc("admin_reveal_license_key", { _license_id: data.licenseId });
    if (error) throw new Error(error.message);
    if (!ciphertext) throw new Error("This license key cannot be shown");
    const { decryptLicenseKey } = await import("./license-crypto.server");
    try {
      return { licenseKey: decryptLicenseKey(ciphertext as string) };
    } catch {
      throw new Error("This license key cannot be shown because it was stored with a different encryption secret");
    }
  });
export const checkLicensingApiHealth = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await requireAdmin(context);
    const { getRequest } = await import("@tanstack/react-start/server");
    const origin = new URL(getRequest().url).origin;
    const checkedAt = new Date().toISOString();
    const { data: product, error: productError } = await context.supabase.from("products").select("identifier").eq("identifier", "browser-extension-core").maybeSingle();
    const productOk = !productError && !!product;
    let apiOk = false;
    let latencyMs: number | null = null;
    let detail = "";
    try {
      const started = Date.now();
      // Deliberately invalid body: rejected by validation before any database call, so no license data or rate-limit rows change.
      const res = await fetch(`${origin}/api/public/v1/licenses`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ operation: "health" }) });
      latencyMs = Date.now() - started;
      const body = await res.json().catch(() => null);
      apiOk = res.status === 400 && body?.status === "invalid_request";
      detail = apiOk ? "Responding" : `Unexpected response (${res.status})`;
    } catch {
      detail = "Unreachable";
    }
    const ok = apiOk && productOk;
    await context.supabase.from("api_health_checks").insert({ ok, api_ok: apiOk, product_ok: productOk, latency_ms: latencyMs, detail: productOk ? detail : "Product missing", checked_at: checkedAt, checked_by: context.userId });
    return { ok, apiOk, productOk, latencyMs, detail, checkedAt };
  });

export const getApiHealthHistory = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await requireAdmin(context);
    const { data, error } = await context.supabase.from("api_health_checks").select("id, checked_at, ok, latency_ms, detail").order("checked_at", { ascending: false }).limit(50);
    if (error) throw new Error("Unable to load health history");
    return data ?? [];
  });
