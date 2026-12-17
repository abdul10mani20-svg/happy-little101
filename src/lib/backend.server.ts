// The website's database and sign-in live in the owner's external project, not Lovable Cloud.
// Every server-side connection goes through this module so nothing can silently fall back
// to the old Cloud database: when the external settings are missing, calls fail closed.
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";

type BackendClient = SupabaseClient<Database>;

function required(name: string) {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`Backend is not configured (${name})`);
  return value;
}

export function backendConfig() {
  return {
    url: required("EXTERNAL_SUPABASE_URL").replace(/\/+$/, ""),
    publishableKey: required("EXTERNAL_SUPABASE_ANON_KEY"),
  };
}

// Opaque sb_ keys are not JWTs: they travel as `apikey`, never as a bearer token.
function keyedFetch(key: string): typeof fetch {
  return (input, init) => {
    const headers = new Headers(
      typeof Request !== "undefined" && input instanceof Request ? input.headers : undefined,
    );
    if (init?.headers) new Headers(init.headers).forEach((value, name) => headers.set(name, value));
    if (key.startsWith("sb_") && headers.get("Authorization") === `Bearer ${key}`) headers.delete("Authorization");
    headers.set("apikey", key);
    return fetch(input, { ...init, headers });
  };
}

const serverAuth = { storage: undefined, persistSession: false, autoRefreshToken: false } as const;

let adminClient: BackendClient | undefined;

/** Privileged client (bypasses row-level security). Only use after the caller has been verified. */
export function backendAdmin(): BackendClient {
  if (!adminClient) {
    const { url } = backendConfig();
    const serviceKey = required("EXTERNAL_SUPABASE_SERVICE_ROLE_KEY");
    adminClient = createClient<Database>(url, serviceKey, { global: { fetch: keyedFetch(serviceKey) }, auth: serverAuth });
  }
  return adminClient;
}

/** Client that acts as the signed-in administrator, so row-level security applies. */
export function backendUserClient(token: string): BackendClient {
  const { url, publishableKey } = backendConfig();
  return createClient<Database>(url, publishableKey, {
    global: { fetch: keyedFetch(publishableKey), headers: { Authorization: `Bearer ${token}` } },
    auth: serverAuth,
  });
}
