import { createHash, timingSafeEqual } from "node:crypto";
import { switchJson } from "./switch-http";
import { machineCreateLicenseSchema, machineLicenseKeySchema, switchConsumeSchema, switchResponseStatus, switchRollbackSchema, switchVerifySchema } from "./switch-schemas";
import { encryptLicenseKey, generateLicenseKey, hashValue } from "./license-crypto.server";

export function adminKeyMatches(provided: string | null, expected: string | undefined) {
  if (!provided || !expected || expected.length < 32) return false;
  return timingSafeEqual(createHash("sha256").update(provided).digest(), createHash("sha256").update(expected).digest());
}
function authorizeMachine(request: Request) {
  if (!process.env["ADMIN_API_KEY"]) return switchJson({ ok: false, error: "admin_api_not_configured" }, 503);
  if (!adminKeyMatches(request.headers.get("X-Admin-Key"), process.env["ADMIN_API_KEY"])) return switchJson({ ok: false, error: "unauthorized" }, 401);
  return null;
}
async function requestBody(request: Request) {
  const text = await request.text();
  if (text.length > 8192) return null;
  try { return JSON.parse(text) as unknown; } catch { return null; }
}
type SwitchResult = { valid?: boolean; error?: string; status?: string };
export async function handleSwitchRequest(request: Request, operation: "verify" | "consume" | "rollback") {
  // Mutations are Worker-only: possession of a customer key is not enough to refund or consume pool quota.
  if (operation !== "verify") {
    const denied = authorizeMachine(request);
    if (denied) return denied;
  }
  try {
    const input = await requestBody(request);
    const schema = operation === "verify" ? switchVerifySchema : operation === "consume" ? switchConsumeSchema : switchRollbackSchema;
    const parsed = schema.safeParse(input);
    if (!parsed.success) return switchJson({ ok: false, valid: false, allowed: false, status: "invalid_request" }, 400);
    const { license_key: key, device_id: device } = parsed.data;
    const account = "account_email" in parsed.data ? parsed.data.account_email : undefined;
    const keyHash = hashValue(key);
    const bucket = hashValue(`${request.headers.get("cf-connecting-ip") ?? "unknown"}:${key.slice(0, 9)}`);
    // The validated license key authorizes verification; the shared Worker key authorizes mutations.
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const response = operation === "rollback"
      ? await supabaseAdmin.rpc("worker_rollback_switch", { _key_hash: keyHash, _account_email: account ?? "", _bucket_key: bucket, ...(device ? { _device_hash: hashValue(device) } : {}) })
      : await supabaseAdmin.rpc("worker_license_switch", { _operation: operation, _key_hash: keyHash, _device_hash: hashValue(device ?? ""), _bucket_key: bucket, ...(account ? { _account_email: account } : {}) });
    if (response.error || !response.data) return switchJson({ ok: false, error: "unavailable" }, 503);
    const result = response.data as SwitchResult;
    return switchJson(operation === "verify" && result.valid ? { ...result, license_key: key } : result, switchResponseStatus(result));
  } catch {
    return switchJson({ ok: false, error: "unavailable" }, 503);
  }
}

export async function handleMachineRequest(request: Request, operation: "info" | "reset" | "create") {
  const denied = authorizeMachine(request);
  if (denied) return denied;
  try {
    const input = await requestBody(request);
    if (operation === "create") {
      const parsed = machineCreateLicenseSchema.safeParse(input);
      if (!parsed.success) return switchJson({ ok: false, error: "invalid_request" }, 400);
      const key = generateLicenseKey();
      const ciphertext = encryptLicenseKey(key);
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const { data, error } = await supabaseAdmin.rpc("machine_create_license", {
        _customer_name: parsed.data.customer_name, _plan: parsed.data.plan,
        _duration_seconds: parsed.data.duration_days * 86400, _daily_switch_limit: parsed.data.daily_switch_limit as number,
        _key_hash: hashValue(key), _key_ciphertext: ciphertext, _key_preview: `${key.slice(0, 9)}••••${key.slice(-5)}`,
      });
      if (error || !data) return switchJson({ ok: false, error: "unable_to_create_license" }, 503);
      return switchJson({ ok: true, id: data, license_key: key, daily_switch_limit: parsed.data.daily_switch_limit }, 201);
    }
    const parsed = machineLicenseKeySchema.safeParse(input);
    if (!parsed.success) return switchJson({ ok: false, error: "invalid_request" }, 400);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data, error } = await supabaseAdmin.rpc("machine_license_info", { _key_hash: hashValue(parsed.data.license_key), _reset: operation === "reset" });
    if (error || !data) return switchJson({ ok: false, error: "unavailable" }, 503);
    const result = data as SwitchResult;
    return switchJson(result, result.error === "license_not_found" ? 404 : 200);
  } catch {
    return switchJson({ ok: false, error: "unavailable" }, 503);
  }
}