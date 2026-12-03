import { createFileRoute } from "@tanstack/react-router";
import { switchOptions } from "@/lib/switch-http";

export const Route = createFileRoute("/api/public/v1/licenses/rollback-switch")({
  server: { handlers: {
    OPTIONS: switchOptions,
    POST: async ({ request }) => {
      const { handleSwitchRequest } = await import("@/lib/switch-api.server");
      return handleSwitchRequest(request, "rollback");
    },
  } },
});
