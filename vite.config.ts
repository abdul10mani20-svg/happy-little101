// @lovable.dev/vite-tanstack-config already includes the following — do NOT add them manually
// or the app will break with duplicate plugins:
//   - TanStack devtools (dev-only, first), tanstackStart, viteReact, tailwindcss, tsConfigPaths,
//     nitro (build-only using cloudflare as a default target), VITE_* env injection, @ path alias,
//     React/TanStack dedupe, error logger plugins, and sandbox detection (port/host/strictPort).
// You can pass additional config via defineConfig({ vite: { ... }, etc... }) if needed.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { defineConfig } from "@lovable.dev/vite-tanstack-config";

// The website's accounts and data live in the owner's external project. Its URL and publishable
// key are public values kept in supabase.public.json, and they deliberately win over the
// platform's Cloud variables so the browser always talks to the same database as the server.
function publicCloudConfig() {
  try {
    const path = fileURLToPath(new URL("./supabase.public.json", import.meta.url));
    return JSON.parse(readFileSync(path, "utf8")) as { url?: string; publishableKey?: string };
  } catch {
    return {};
  }
}

const fallback = publicCloudConfig();
const publicCloudUrl =
  fallback.url ?? process.env["VITE_SUPABASE_URL"] ?? process.env["SUPABASE_URL"];
const publicCloudKey =
  fallback.publishableKey ??
  process.env["VITE_SUPABASE_PUBLISHABLE_KEY"] ??
  process.env["SUPABASE_PUBLISHABLE_KEY"];

export default defineConfig({
  vite: {
    define: {
      ...(publicCloudUrl
        ? { "import.meta.env.VITE_SUPABASE_URL": JSON.stringify(publicCloudUrl) }
        : {}),
      ...(publicCloudKey
        ? { "import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY": JSON.stringify(publicCloudKey) }
        : {}),
    },
  },
  tanstackStart: {
    // Redirect TanStack Start's bundled server entry to src/server.ts (our SSR error wrapper).
    // nitro/vite builds from this
    server: { entry: "server" },
  },
});
