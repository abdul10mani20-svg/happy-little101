import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export function DailySwitchLimitField({ value = 2, id = "daily-switch-limit" }: { value?: number | null; id?: string }) {
  return <div className="space-y-1.5">
    <Label htmlFor={id}>Daily Switch Limit</Label>
    <Input id={id} name="dailySwitchLimit" type="number" min="0" max="2147483647" step="1" inputMode="numeric" defaultValue={value ?? ""} aria-describedby={`${id}-hint`} />
    <p id={`${id}-hint`} className="text-xs text-muted-foreground">Max pool switches allowed in a rolling 24-hour + 5-minute window. Leave blank for unlimited.</p>
  </div>;
}