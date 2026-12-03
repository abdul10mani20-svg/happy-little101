export const switchCorsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-License-Key, X-Admin-Key",
  "Cache-Control": "no-store",
};
export function switchJson(data: unknown, status = 200) {
  return Response.json(data, { status, headers: switchCorsHeaders });
}
export function switchOptions() {
  return new Response(null, { status: 204, headers: switchCorsHeaders });
}