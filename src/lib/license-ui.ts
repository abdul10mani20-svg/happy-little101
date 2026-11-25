export type Customer = { id: string; name: string; phone: string | null; email: string | null; handle: string | null; notes: string | null };
export type Activation = { id: string; device_hash: string; activated_at: string; last_seen_at: string; deactivated_at: string | null };
export type LicenseRow = {
  id: string; key_preview: string; license_type: "trial" | "paid" | "custom";
  state: "active" | "revoked"; duration_seconds: number; created_at: string; activated_at: string | null;
  expires_at: string | null; archived_at: string | null; amount_paid: number | null; payment_reference: string | null;
  notes: string | null; customers: Customer; license_activations: Activation[]; active_device: Activation | null;
  device_limit: number; active_devices: Activation[]; active_device_count: number;
};
export type AuditRow = { id: string; action: string; created_at: string; license_id: string | null; before_data: unknown; after_data: unknown; administrator_name: string };

// Include released devices so releasing a slot does not erase activity history.
export function lastActiveAt(activations: Activation[]): string | null {
  let latest: string | null = null;
  let latestTime = -Infinity;
  for (const activation of activations) {
    const time = Date.parse(activation.last_seen_at);
    if (Number.isFinite(time) && time > latestTime) {
      latest = activation.last_seen_at;
      latestTime = time;
    }
  }
  return latest;
}

export function formatLastActive(value: string | null, now: number): string {
  if (!value || !Number.isFinite(Date.parse(value))) return "Never";
  const seconds = Math.max(0, Math.floor((now - Date.parse(value)) / 1000));
  if (seconds < 60) return "Just now";
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m ago`;
  if (seconds < 86400) return `${Math.floor(seconds / 3600)}h ago`;
  return `${Math.floor(seconds / 86400)}d ago`;
}

export function effectiveStatus(license: LicenseRow, now = Date.now()) {
  if (license.state === "revoked") return "revoked" as const;
  if (!license.activated_at) return "unactivated" as const;
  if (license.expires_at && new Date(license.expires_at).getTime() <= now) return "expired" as const;
  return "active" as const;
}

export function formatDate(value: string | null) {
  if (!value) return "Not set";
  return new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(new Date(value));
}

export function formatDuration(total: number) {
  const parts: string[] = [];
  const days = Math.floor(total / 86400);
  const hours = Math.floor((total % 86400) / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  if (days) parts.push(`${days}d`);
  if (hours) parts.push(`${hours}h`);
  if (minutes) parts.push(`${minutes}m`);
  if (seconds || !parts.length) parts.push(`${seconds}s`);
  return parts.join(" ");
}