import { z } from "zod";

export const dailySwitchLimitSchema = z.number().int().min(0).max(2147483647).nullable();
export function switchLimitFromField(value: FormDataEntryValue | null) {
  const text = String(value ?? "").trim();
  return dailySwitchLimitSchema.parse(text === "" ? null : Number(text));
}
const keySchema = z.string().trim().min(16).max(100).transform(value => value.toUpperCase());
const deviceSchema = z.string().trim().min(8).max(512);
const emailSchema = z.string().trim().email().max(254).transform(value => value.toLowerCase());
export const switchVerifySchema = z.object({ license_key: keySchema, device_id: deviceSchema });
export const switchConsumeSchema = switchVerifySchema.extend({ account_email: emailSchema.optional() });
export const switchRollbackSchema = z.object({ license_key: keySchema, account_email: emailSchema, device_id: deviceSchema.optional() });
export const machineLicenseKeySchema = z.object({ license_key: keySchema });
export const machineCreateLicenseSchema = z.object({
  customer_name: z.string().trim().min(1).max(160),
  plan: z.enum(["trial", "paid", "custom"]),
  duration_days: z.number().int().min(1).max(365000),
  daily_switch_limit: dailySwitchLimitSchema.default(2),
});

export function switchResponseStatus(result: { error?: string; status?: string }) {
  if (result.error === "daily_switch_limit_reached" || result.status === "rate_limited") return 429;
  if (result.error === "license_not_found" || result.status === "invalid") return 401;
  if (result.error === "invalid_or_expired_license") return 403;
  return 200;
}