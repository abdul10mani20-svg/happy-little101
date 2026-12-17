import { createMiddleware } from "@tanstack/react-start";

// Verifies the administrator's session against the external project that holds the accounts.
export const requireBackendAuth = createMiddleware({ type: "function" }).server(async ({ next }) => {
  const { getRequest } = await import("@tanstack/react-start/server");
  const header = getRequest()?.headers.get("authorization") ?? "";
  if (!header.startsWith("Bearer ")) throw new Error("Unauthorized: No authorization header provided");
  const token = header.slice("Bearer ".length).trim();
  if (token.split(".").length !== 3) throw new Error("Unauthorized: Invalid token");

  const { backendUserClient } = await import("./backend.server");
  const supabase = backendUserClient(token);
  const { data, error } = await supabase.auth.getClaims(token);
  if (error || !data?.claims?.sub) throw new Error("Unauthorized: Invalid token");

  return next({ context: { supabase, userId: data.claims.sub, claims: data.claims } });
});
