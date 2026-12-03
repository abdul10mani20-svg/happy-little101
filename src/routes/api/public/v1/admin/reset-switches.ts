import { createFileRoute } from "@tanstack/react-router";
import { switchOptions } from "@/lib/switch-http";

export const Route = createFileRoute("/api/public/v1/admin/reset-switches")({
  server: { handlers: {
    OPTIONS: switchOptions,
    POST: async ({ request }) => {
      const { handleMachineRequest } = await import("@/lib/switch-api.server");
      return handleMachineRequest(request, "reset");
    },
  } },
});
