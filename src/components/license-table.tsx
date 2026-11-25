import { useEffect, useMemo, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { useQueryClient } from "@tanstack/react-query";
import { Archive, Ban, Copy, Ellipsis, Eye, KeyRound, MonitorSmartphone, Pencil, RefreshCcw, RotateCcw, Search, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { StatusBadge } from "./status-badge";
import { effectiveStatus, formatDate, formatDuration, formatLastActive, lastActiveAt, type LicenseRow } from "@/lib/license-ui";
import { bulkDeleteLicenses, deleteLicense, changeLicenseTime, performLicenseAction, revealLicenseKey, setDeviceLimit, updateCustomer } from "@/lib/licenses.functions";

export function LicenseTable({ licenses }: { licenses: LicenseRow[] }) {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, []);
  const [search, setSearch] = useState(""); const [status, setStatus] = useState("all"); const [type, setType] = useState("all"); const [selected, setSelected] = useState<LicenseRow | null>(null); const [mode, setMode] = useState<"view" | "edit" | "extend" | "limit" | "reveal">("view");
  const action = useServerFn(performLicenseAction); const update = useServerFn(updateCustomer); const client = useQueryClient();
  const removeLicense = useServerFn(deleteLicense); const bulkRemove = useServerFn(bulkDeleteLicenses); const [busyBulk, setBusyBulk] = useState<string | null>(null);
  const expiredCount = useMemo(() => licenses.filter(l => effectiveStatus(l) === "expired").length, [licenses]);
  const revokedCount = useMemo(() => licenses.filter(l => effectiveStatus(l) === "revoked").length, [licenses]);
  async function removeOne(license: LicenseRow) {
    if (!window.confirm(`Permanently delete ${license.key_preview}? This cannot be undone and the key will stop working everywhere.`)) return;
    try { await removeLicense({ data: { licenseId: license.id } }); await client.invalidateQueries({ queryKey: ["admin-workspace"] }); toast.success("License deleted"); }
    catch (error) { toast.error(error instanceof Error ? error.message : "Unable to delete license"); }
  }
  async function removeMany(scope: "expired" | "revoked", count: number) {
    if (count === 0) { toast.info(`No ${scope} licenses to delete`); return; }
    if (!window.confirm(`Permanently delete ${count} ${scope} license${count === 1 ? "" : "s"}? This cannot be undone.`)) return;
    setBusyBulk(scope);
    try { const result = await bulkRemove({ data: { scope } }); await client.invalidateQueries({ queryKey: ["admin-workspace"] }); toast.success(`${result.deleted} license${result.deleted === 1 ? "" : "s"} deleted`); }
    catch (error) { toast.error(error instanceof Error ? error.message : "Unable to delete licenses"); }
    finally { setBusyBulk(null); }
  }
  const rows = useMemo(() => licenses.filter(l => { const haystack = [l.key_preview, l.customers.name, l.customers.email, l.customers.phone, l.customers.handle].join(" ").toLowerCase(); return haystack.includes(search.toLowerCase()) && (status === "all" || effectiveStatus(l) === status) && (type === "all" || l.license_type === type); }), [licenses, search, status, type]);
  async function run(license: LicenseRow, nextAction: "revoke" | "reactivate" | "reset_device" | "archive", warning: string) { if (!window.confirm(warning)) return; try { await action({ data: { licenseId: license.id, action: nextAction } }); await client.invalidateQueries({ queryKey: ["admin-workspace"] }); toast.success("License updated"); } catch (error) { toast.error(error instanceof Error ? error.message : "Update failed"); } }
  const renderActions = (license: LicenseRow) => <DropdownMenu modal={false}><DropdownMenuTrigger asChild><Button size="icon" variant="ghost"><Ellipsis /><span className="sr-only">License actions</span></Button></DropdownMenuTrigger><DropdownMenuContent align="end" collisionPadding={12} avoidCollisions sticky="always"><DropdownMenuItem onSelect={() => { setSelected(license); setMode("reveal"); }}><Eye />Reveal key</DropdownMenuItem><DropdownMenuItem onSelect={() => { setSelected(license); setMode("edit"); }}><Pencil />Edit customer</DropdownMenuItem><DropdownMenuItem onSelect={() => { setSelected(license); setMode("extend"); }}><RefreshCcw />Change time</DropdownMenuItem><DropdownMenuItem onSelect={() => { setSelected(license); setMode("limit"); }}><MonitorSmartphone />Device limit</DropdownMenuItem>{license.state === "revoked" ? <DropdownMenuItem onSelect={() => run(license,"reactivate","Reactivate this license?")}><RotateCcw />Reactivate</DropdownMenuItem> : <DropdownMenuItem className="text-destructive" onSelect={() => run(license,"revoke","Revoke this license? Validation will stop immediately.")}><Ban />Revoke</DropdownMenuItem>}<DropdownMenuItem onSelect={() => run(license,"reset_device","Release all devices on this license? Every slot becomes free again.")}><RefreshCcw />Release devices</DropdownMenuItem><DropdownMenuItem className="text-destructive" onSelect={() => run(license,"archive","Archive this license? It will no longer validate.")}><Archive />Archive</DropdownMenuItem><DropdownMenuItem className="text-destructive" onSelect={() => removeOne(license)}><Trash2 />Delete key</DropdownMenuItem></DropdownMenuContent></DropdownMenu>;
  return <><div className="border bg-card"><div className="flex flex-col gap-3 border-b p-4 lg:flex-row"><div className="relative flex-1"><Search className="absolute left-3 top-2.5 size-4 text-muted-foreground" /><Input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search key, customer, phone, email, handle…" className="pl-9" /></div><Select value={status} onValueChange={setStatus}><SelectTrigger className="lg:w-44"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="all">All statuses</SelectItem><SelectItem value="active">Active</SelectItem><SelectItem value="unactivated">Unactivated</SelectItem><SelectItem value="expired">Expired</SelectItem><SelectItem value="revoked">Revoked</SelectItem></SelectContent></Select><Select value={type} onValueChange={setType}><SelectTrigger className="lg:w-40"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="all">All types</SelectItem><SelectItem value="trial">Trial</SelectItem><SelectItem value="paid">Paid</SelectItem><SelectItem value="custom">Custom</SelectItem></SelectContent></Select><div className="grid grid-cols-2 gap-2 sm:flex"><Button variant="outline" className="min-w-0 text-destructive" disabled={busyBulk !== null} onClick={() => removeMany("expired", expiredCount)}><Trash2 /><span className="truncate"><span className="hidden sm:inline">Delete </span>Expired ({expiredCount})</span></Button><Button variant="outline" className="min-w-0 text-destructive" disabled={busyBulk !== null} onClick={() => removeMany("revoked", revokedCount)}><Trash2 /><span className="truncate"><span className="hidden sm:inline">Delete </span>Revoked ({revokedCount})</span></Button></div></div>
    {rows.length === 0 ? <div className="px-6 py-20 text-center"><KeyRound className="mx-auto mb-3 size-8 text-muted-foreground" /><h3 className="font-medium">No licenses found</h3><p className="mt-1 text-sm text-muted-foreground">Create a license or adjust your filters.</p></div> : <><div className="divide-y md:hidden">{rows.map(license => <div key={license.id} className="flex gap-3 p-4"><div className="min-w-0 flex-1"><div className="flex items-center gap-2"><button className="truncate text-left font-medium hover:text-primary" onClick={() => { setSelected(license); setMode("view"); }}>{license.customers.name}</button><StatusBadge status={effectiveStatus(license)} /></div><p className="mt-0.5 truncate text-xs text-muted-foreground">{license.customers.email || license.customers.phone || "No contact"}</p><p className="mt-2 break-all font-mono text-xs">{license.key_preview}</p><div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground"><span className="capitalize">{license.license_type}</span><span>{formatDuration(license.duration_seconds)}</span><span>Expires {formatDate(license.expires_at)}</span><span className={license.active_device_count ? "text-success" : ""}>Devices {license.active_device_count} / {license.device_limit}</span><span>Last active <LastActive value={lastActiveAt(license.license_activations)} now={now} /></span></div></div><div className="shrink-0">{renderActions(license)}</div></div>)}</div><div className="hidden overflow-x-auto md:block"><table className="w-full text-left text-sm"><thead className="border-b bg-muted/50 text-xs text-muted-foreground"><tr>{["License key","Customer","Type","Duration","Status","Created","Expiration","Last active","Devices",""] .map(h => <th key={h} className="whitespace-nowrap px-4 py-3 font-medium">{h}</th>)}</tr></thead><tbody>{rows.map(license => <tr key={license.id} className="border-b last:border-0 hover:bg-muted/30"><td className="px-4 py-4 font-mono text-xs font-medium">{license.key_preview}</td><td className="px-4 py-4"><button className="font-medium hover:text-primary" onClick={() => { setSelected(license); setMode("view"); }}>{license.customers.name}</button><p className="mt-0.5 text-xs text-muted-foreground">{license.customers.email || license.customers.phone || "No contact"}</p></td><td className="px-4 py-4 capitalize">{license.license_type}</td><td className="px-4 py-4 whitespace-nowrap">{formatDuration(license.duration_seconds)}</td><td className="px-4 py-4"><StatusBadge status={effectiveStatus(license)} /></td><td className="px-4 py-4 whitespace-nowrap text-muted-foreground">{formatDate(license.created_at)}</td><td className="px-4 py-4 whitespace-nowrap text-muted-foreground">{formatDate(license.expires_at)}</td><td className="px-4 py-4 whitespace-nowrap text-muted-foreground"><LastActive value={lastActiveAt(license.license_activations)} now={now} /></td><td className="px-4 py-4 whitespace-nowrap"><span className={license.active_device_count ? "text-success" : "text-muted-foreground"}>{license.active_device_count} / {license.device_limit}</span></td><td className="px-4 py-4">{renderActions(license)}</td></tr>)}</tbody></table></div></>}</div>
    <Dialog open={!!selected} onOpenChange={open => !open && setSelected(null)}><DialogContent className="max-h-[85dvh] overflow-y-auto sm:max-w-lg"><DialogHeader><DialogTitle>{mode === "view" ? "License details" : mode === "edit" ? "Edit customer" : mode === "limit" ? "Device limit" : mode === "reveal" ? "License key" : "Change license time"}</DialogTitle><DialogDescription>{mode === "reveal" ? "The complete license key for this record." : mode === "edit" ? "Update the customer and payment details for this license." : selected?.key_preview}</DialogDescription></DialogHeader>{selected && (mode === "view" ? <div className="grid gap-4 text-sm sm:grid-cols-2"><Detail label="Customer" value={selected.customers.name} /><Detail label="Email" value={selected.customers.email} /><Detail label="Phone" value={selected.customers.phone} /><Detail label="Handle" value={selected.customers.handle} /><Detail label="Activated" value={formatDate(selected.activated_at)} /><Detail label="Last active" value={lastActiveAt(selected.license_activations) ? formatDate(lastActiveAt(selected.license_activations)) : "Never"} /><Detail label="Expires" value={formatDate(selected.expires_at)} /><Detail label="Payment" value={selected.amount_paid != null ? String(selected.amount_paid) : null} /><Detail label="Reference" value={selected.payment_reference} /><Detail label="Devices in use" value={`${selected.active_device_count} of ${selected.device_limit}`} />{selected.license_activations.length > 0 && <div className="sm:col-span-2"><p className="mb-2 text-xs text-muted-foreground">Device activity</p><div className="divide-y">{selected.license_activations.map((device, index) => <div key={device.id} className="flex flex-wrap items-center justify-between gap-2 py-2"><span className="font-medium">Device {index + 1}<span className="ml-2 text-xs font-normal text-muted-foreground">{device.deactivated_at ? "Released" : "Connected"}</span></span><span className="text-muted-foreground">Last active: {Number.isFinite(Date.parse(device.last_seen_at)) ? formatDate(device.last_seen_at) : "Never"}</span></div>)}</div></div>}</div> : mode === "reveal" ? <RevealPanel license={selected} /> : mode === "limit" ? <LimitForm license={selected} onDone={() => setSelected(null)} /> : mode === "extend" ? <ExtendForm license={selected} onDone={() => setSelected(null)} /> : <EditForm license={selected} update={update} onDone={() => { setSelected(null); client.invalidateQueries({ queryKey: ["admin-workspace"] }); }} />)}</DialogContent></Dialog>
  </>;
}
function LastActive({ value, now }: { value: string | null; now: number | null }) {
  if (!value) return <span>Never</span>;
  return <TooltipProvider><Tooltip><TooltipTrigger asChild><time dateTime={value} tabIndex={0} className="cursor-default">{now === null ? formatDate(value) : formatLastActive(value, now)}</time></TooltipTrigger><TooltipContent>{formatDate(value)}</TooltipContent></Tooltip></TooltipProvider>;
}
function Detail({ label, value }: { label: string; value: string | null }) { return <div><p className="text-xs text-muted-foreground">{label}</p><p className="mt-1 font-medium break-words">{value || "—"}</p></div>; }
function RevealPanel({ license }: { license: LicenseRow }) {
  const fn = useServerFn(revealLicenseKey);
  const [value, setValue] = useState<string | null>(null); const [error, setError] = useState<string | null>(null); const [busy, setBusy] = useState(false);
  async function reveal() {
    setBusy(true); setError(null);
    try { const result = await fn({ data: { licenseId: license.id } }); setValue(result.licenseKey); }
    catch (e) { setError(e instanceof Error ? e.message : "Unable to show this license key"); }
    finally { setBusy(false); }
  }
  return <div className="space-y-4">
    {value
      ? <div className="space-y-3"><p className="break-all rounded-md bg-muted p-3 text-center font-mono text-base font-semibold select-all">{value}</p><Button variant="outline" className="w-full" onClick={() => { navigator.clipboard.writeText(value); toast.success("License key copied"); }}><Copy />Copy key</Button></div>
      : <><p className="text-sm text-muted-foreground">The full key is stored encrypted. Showing it is recorded in the history log.</p>{error && <p className="text-sm text-destructive">{error}</p>}<Button className="w-full" disabled={busy} onClick={reveal}><Eye />{busy ? "Opening…" : "Reveal key"}</Button></>}
  </div>;
}
function ExtendForm({ license, onDone }: { license: LicenseRow; onDone: () => void }) {
  const fn = useServerFn(changeLicenseTime); const client = useQueryClient();
  const [how, setHow] = useState<"add" | "remove" | "date">("add"); const [busy, setBusy] = useState(false);
  const activated = !!license.activated_at;
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault(); const fd = new FormData(e.currentTarget);
    let payload: { licenseId: string; seconds?: number; expiresAt?: string } = { licenseId: license.id };
    if (how === "date") { const v = String(fd.get("date") || ""); if (!v) { toast.error("Pick a date and time"); return; } payload.expiresAt = new Date(v).toISOString(); }
    else { const s = Number(fd.get("days"))*86400+Number(fd.get("hours"))*3600+Number(fd.get("minutes"))*60+Number(fd.get("seconds")); if (!s) { toast.error("Enter an amount of time"); return; } payload.seconds = how === "remove" ? -s : s; }
    setBusy(true);
    try { await fn({ data: payload }); await client.invalidateQueries({ queryKey: ["admin-workspace"] }); toast.success("License time updated"); onDone(); }
    catch (error) { toast.error(error instanceof Error ? error.message : "Unable to change time"); }
    finally { setBusy(false); }
  }
  return <form onSubmit={submit} className="space-y-4">
    <p className="rounded-md bg-muted p-3 text-sm">{activated ? <>Current expiration: <strong>{formatDate(license.expires_at)}</strong></> : <>Not activated yet. Length: <strong>{formatDuration(license.duration_seconds)}</strong> (starts on first activation)</>}</p>
    <div className="grid grid-cols-3 gap-2">{([["add","Add time"],["remove","Remove time"],["date","Set date"]] as const).map(([v,l]) => <Button key={v} type="button" variant={how === v ? "default" : "outline"} className="px-2" onClick={() => setHow(v)}>{l}</Button>)}</div>
    {how === "date" ? <div className="space-y-1.5"><Label htmlFor="exp-date">{activated ? "New expiration date and time" : "Expires on (sets the license length from now)"}</Label><Input id="exp-date" name="date" type="datetime-local" step="1" /><p className="text-xs text-muted-foreground">You can pick an earlier or later date. A past date makes the license expired.</p></div>
    : <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">{[["days","Days"],["hours","Hours"],["minutes","Minutes"],["seconds","Seconds"]].map(([name,label]) => <div key={name}><Label htmlFor={name}>{label}</Label><Input id={name} name={name} type="number" min="0" defaultValue={name === "days" ? "7" : "0"} /></div>)}</div>}
    <Button className="w-full" disabled={busy}>{how === "add" ? "Add time" : how === "remove" ? "Remove time" : "Set date"}</Button>
  </form>;
}
function EditField({ id, label, children }: { id: string; label: string; children: React.ReactNode }) { return <div className="space-y-1.5"><Label htmlFor={id}>{label}</Label>{children}</div>; }
function EditForm({ license, update, onDone }: { license: LicenseRow; update: ReturnType<typeof useServerFn<typeof updateCustomer>>; onDone: () => void }) { async function submit(e: React.FormEvent<HTMLFormElement>) { e.preventDefault(); const f = new FormData(e.currentTarget); try { await update({ data: { licenseId: license.id, customerName: String(f.get("name")), email: String(f.get("email")), phone: String(f.get("phone")), handle: String(f.get("handle")), customerNotes: String(f.get("customerNotes")), licenseNotes: String(f.get("licenseNotes")), amountPaid: Number(f.get("amount")), paymentReference: String(f.get("paymentReference")) } }); toast.success("Customer updated"); onDone(); } catch (error) { toast.error(error instanceof Error ? error.message : "Unable to save"); } } return <form onSubmit={submit} className="grid gap-3 sm:grid-cols-2">
  <EditField id="edit-name" label="Customer name"><Input id="edit-name" name="name" defaultValue={license.customers.name} required /></EditField>
  <EditField id="edit-email" label="Email"><Input id="edit-email" name="email" type="email" defaultValue={license.customers.email ?? ""} /></EditField>
  <EditField id="edit-phone" label="Phone"><Input id="edit-phone" name="phone" defaultValue={license.customers.phone ?? ""} /></EditField>
  <EditField id="edit-handle" label="Handle"><Input id="edit-handle" name="handle" defaultValue={license.customers.handle ?? ""} /></EditField>
  <EditField id="edit-amount" label="Amount paid"><Input id="edit-amount" name="amount" type="number" min="0" step=".01" defaultValue={license.amount_paid ?? 0} /></EditField>
  <EditField id="edit-reference" label="Payment reference"><Input id="edit-reference" name="paymentReference" defaultValue={license.payment_reference ?? ""} /></EditField>
  <EditField id="edit-customer-notes" label="Customer notes"><Input id="edit-customer-notes" name="customerNotes" defaultValue={license.customers.notes ?? ""} /></EditField>
  <EditField id="edit-license-notes" label="License notes"><Input id="edit-license-notes" name="licenseNotes" defaultValue={license.notes ?? ""} /></EditField>
  <Button className="sm:col-span-2">Save changes</Button></form>; }
function LimitForm({ license, onDone }: { license: LicenseRow; onDone: () => void }) {
  const fn = useServerFn(setDeviceLimit); const client = useQueryClient();
  const [value, setValue] = useState(String(license.device_limit)); const [busy, setBusy] = useState(false);
  async function save() {
    setBusy(true);
    try { await fn({ data: { licenseId: license.id, deviceLimit: Number(value) } }); await client.invalidateQueries({ queryKey: ["admin-workspace"] }); toast.success("Device limit updated"); onDone(); }
    catch (error) { toast.error(error instanceof Error ? error.message : "Unable to update device limit"); }
    finally { setBusy(false); }
  }
  return <div className="space-y-4">
    <p className="rounded-md bg-muted p-3 text-sm">Currently <strong>{license.active_device_count}</strong> of <strong>{license.device_limit}</strong> device slots are in use.</p>
    <div className="space-y-1.5"><Label>Devices allowed at the same time</Label><Input type="number" min="1" step="1" inputMode="numeric" value={value} onChange={e => setValue(e.target.value)} /></div>
    <p className="text-xs text-muted-foreground">Lowering the limit does not sign existing devices out; release devices to free slots.</p>
    <Button className="w-full" disabled={busy} onClick={save}>Save device limit</Button>
  </div>;
}
