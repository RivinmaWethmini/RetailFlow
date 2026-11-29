"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Eye, EyeOff, KeyRound, LogOut, ShieldCheck, Trash2 } from "lucide-react";
import { Badge, Field, Input, Panel, Select } from "@/components/ui/kit";
import { Button } from "@/components/ui/button";
import { Tabs, Tab, TabList, TabPanel } from "@/components/ui/tabs";
import { toast } from "@/components/ui/toast";
import { useAuth } from "@/features/auth/auth-context";
import { ApiError, apiRequest, setInMemoryTokens, type AuthSessionData } from "@/lib/api-client";
import { fmtDateTime } from "@/lib/utils";
import { ConfirmDialog } from "./common";

interface TenantDetail {
  id: string;
  slug: string;
  name: string;
  category: string;
  country: string;
  currency: string;
  timezone: string;
  taxRate: number;
  taxLabel: string;
  lowStockThreshold: number;
}

interface SessionItem {
  id: string;
  userAgent: string | null;
  ipAddress: string | null;
  createdAt: string;
  lastUsedAt: string | null;
  expiresAt: string;
  isCurrent: boolean;
}

interface MemberItem {
  membershipId: string;
  status: string;
  user: { id: string; email: string; fullName: string; status: string };
  role: { id: string; code: string; name: string };
}

interface RoleItem {
  id: string;
  code: string;
  name: string;
  description: string | null;
  permissions: string[];
}

interface AuditItem {
  id: string;
  action: string;
  outcome: string;
  resourceType: string;
  resourceId: string | null;
  requestId: string | null;
  createdAt: string;
  actor: { id: string; fullName: string; email: string } | null;
}

export function AuthenticatedSettings() {
  const router = useRouter();
  const { session, hasPermission, reloadSession, logoutAll } = useAuth();

  // Profile state
  const [fullName, setFullName] = useState(session?.user.fullName ?? "");
  const [savingProfile, setSavingProfile] = useState(false);

  // Password state
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [newPasswordConfirm, setNewPasswordConfirm] = useState("");
  const [showPw, setShowPw] = useState(false);
  const [changingPw, setChangingPw] = useState(false);
  const [pwError, setPwError] = useState<string | null>(null);

  // Business settings state
  const [tenant, setTenant] = useState<TenantDetail | null>(null);
  const [savingTenant, setSavingTenant] = useState(false);

  // Team & roles state
  const [members, setMembers] = useState<MemberItem[]>([]);
  const [roles, setRoles] = useState<RoleItem[]>([]);

  // Sessions & audit state
  const [sessions, setSessions] = useState<SessionItem[]>([]);
  const [audits, setAudits] = useState<AuditItem[]>([]);
  const [confirmLogoutAll, setConfirmLogoutAll] = useState(false);

  const canManageSettings = hasPermission("settings.manage");
  const canReadUsers = hasPermission("users.read");
  const canManageUsers = hasPermission("users.manage");
  const canReadAudit = hasPermission("audit.read");

  useEffect(() => {
    if (session?.user.fullName) setFullName(session.user.fullName);
  }, [session?.user.fullName]);

  const loadWorkspaceData = useCallback(async () => {
    if (!session) return;
    try {
      const [tData, sData] = await Promise.all([
        apiRequest<TenantDetail>("/tenants/current"),
        apiRequest<SessionItem[]>("/auth/sessions"),
      ]);
      setTenant(tData);
      setSessions(sData);
    } catch (err) {
      toast(err instanceof ApiError ? err.message : "Failed to load workspace settings", "error");
    }

    if (canReadUsers) {
      try {
        const res = await apiRequest<{ members: MemberItem[]; roles: RoleItem[] }>("/tenants/current/members");
        setMembers(res.members);
        setRoles(res.roles);
      } catch {
        setMembers([]);
      }
    }

    if (canReadAudit) {
      try {
        const res = await apiRequest<AuditItem[]>("/tenants/current/audit-logs?limit=25");
        setAudits(res);
      } catch {
        setAudits([]);
      }
    }
  }, [session, canReadUsers, canReadAudit]);

  useEffect(() => {
    void loadWorkspaceData();
  }, [loadWorkspaceData]);

  if (!session) return null;

  async function onSaveProfile(e: React.FormEvent) {
    e.preventDefault();
    if (fullName.trim().length < 2) return toast("Full name must be at least 2 characters", "error");
    setSavingProfile(true);
    try {
      await apiRequest("/users/me", { method: "PATCH", body: { fullName: fullName.trim() } });
      await reloadSession();
      toast("Profile updated");
    } catch (err) {
      toast(err instanceof ApiError ? err.message : "Could not update profile", "error");
    } finally {
      setSavingProfile(false);
    }
  }

  async function onChangePassword(e: React.FormEvent) {
    e.preventDefault();
    setPwError(null);
    if (newPassword !== newPasswordConfirm) {
      setPwError("New password and confirmation do not match");
      return;
    }
    setChangingPw(true);
    try {
      const res = await apiRequest<AuthSessionData>("/auth/change-password", {
        method: "POST",
        body: { currentPassword, newPassword, newPasswordConfirm },
      });
      setInMemoryTokens(res.accessToken ?? null, res.csrfToken ?? null);
      setCurrentPassword("");
      setNewPassword("");
      setNewPasswordConfirm("");
      toast("Password changed and prior sessions revoked");
      await loadWorkspaceData();
    } catch (err) {
      setPwError(err instanceof ApiError ? err.message : "Could not change password");
    } finally {
      setChangingPw(false);
    }
  }

  async function onSaveTenant(e: React.FormEvent) {
    e.preventDefault();
    if (!tenant) return;
    setSavingTenant(true);
    try {
      const updated = await apiRequest<TenantDetail>("/tenants/current", {
        method: "PATCH",
        body: {
          name: tenant.name,
          category: tenant.category,
          country: tenant.country,
          currency: tenant.currency,
          timezone: tenant.timezone,
          taxRate: Number(tenant.taxRate),
          taxLabel: tenant.taxLabel,
          lowStockThreshold: Number(tenant.lowStockThreshold),
        },
      });
      setTenant(updated);
      await reloadSession();
      toast("Business settings saved");
      await loadWorkspaceData();
    } catch (err) {
      toast(err instanceof ApiError ? err.message : "Could not save business settings", "error");
    } finally {
      setSavingTenant(false);
    }
  }

  async function onRoleChange(membershipId: string, roleId: string) {
    try {
      await apiRequest(`/tenants/current/members/${membershipId}/role`, {
        method: "PATCH",
        body: { roleId },
      });
      toast("Member role updated");
      await loadWorkspaceData();
    } catch (err) {
      toast(err instanceof ApiError ? err.message : "Could not update role", "error");
    }
  }

  async function onRevokeSession(id: string) {
    try {
      await apiRequest(`/auth/sessions/${id}`, { method: "DELETE" });
      toast("Session revoked", "info");
      if (id === session?.sessionId) {
        router.replace("/login");
        return;
      }
      await loadWorkspaceData();
    } catch (err) {
      toast(err instanceof ApiError ? err.message : "Could not revoke session", "error");
    }
  }

  return (
    <Tabs defaultValue="profile" className="space-y-4">
      <TabList label="Settings sections" className="-mx-1 px-1">
        <Tab value="profile">Profile & Password</Tab>
        <Tab value="business">Business Settings</Tab>
        <Tab value="rbac">Role & Permissions</Tab>
        <Tab value="sessions">Sessions & Audit</Tab>
      </TabList>

      <TabPanel value="profile" className="grid gap-4 outline-none lg:grid-cols-2">
        <Panel title="User profile">
          <form onSubmit={onSaveProfile} className="space-y-4 p-5">
            <Field label="Email address" hint="Email changes require verification (scheduled for a future phase)">
              {(f) => <Input {...f} value={session.user.email} disabled />}
            </Field>
            <Field label="Full name">
              {(f) => <Input {...f} value={fullName} onChange={(e) => setFullName(e.target.value)} required />}
            </Field>
            <Button type="submit" disabled={savingProfile}>
              {savingProfile ? "Saving…" : "Save profile"}
            </Button>
          </form>
        </Panel>

        <Panel title="Change password">
          <form onSubmit={onChangePassword} className="space-y-4 p-5">
            {pwError && (
              <div role="alert" className="rounded-xl border border-danger/30 bg-[#f7e5e2] p-3 text-xs text-danger">
                {pwError}
              </div>
            )}
            <Field label="Current password">
              {(f) => (
                <div className="relative">
                  <Input
                    {...f}
                    type={showPw ? "text" : "password"}
                    autoComplete="current-password"
                    value={currentPassword}
                    onChange={(e) => setCurrentPassword(e.target.value)}
                    className="pr-12"
                    required
                  />
                  <button
                    type="button"
                    aria-label={showPw ? "Hide passwords" : "Show passwords"}
                    onClick={() => setShowPw((s) => !s)}
                    className="absolute right-1 top-1/2 grid size-10 -translate-y-1/2 place-items-center rounded-lg text-charcoal/60"
                  >
                    {showPw ? <EyeOff className="size-4" aria-hidden /> : <Eye className="size-4" aria-hidden />}
                  </button>
                </div>
              )}
            </Field>
            <Field label="New password" hint="10+ chars with uppercase, lowercase, number and symbol">
              {(f) => (
                <Input
                  {...f}
                  type={showPw ? "text" : "password"}
                  autoComplete="new-password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  required
                />
              )}
            </Field>
            <Field label="Confirm new password">
              {(f) => (
                <Input
                  {...f}
                  type={showPw ? "text" : "password"}
                  autoComplete="new-password"
                  value={newPasswordConfirm}
                  onChange={(e) => setNewPasswordConfirm(e.target.value)}
                  required
                />
              )}
            </Field>
            <Button type="submit" disabled={changingPw}>
              <KeyRound className="size-4" aria-hidden /> {changingPw ? "Updating…" : "Update password"}
            </Button>
          </form>
        </Panel>
      </TabPanel>

      <TabPanel value="business" className="outline-none">
        <Panel
          title="Business configuration"
          action={<Badge tone={canManageSettings ? "good" : "neutral"}>{canManageSettings ? "Editable (Owner)" : "Read-only"}</Badge>}
        >
          {!tenant ? (
            <p className="p-6 text-sm text-muted">Loading business settings…</p>
          ) : (
            <form onSubmit={onSaveTenant} className="space-y-4 p-5">
              {!canManageSettings && (
                <div role="note" className="rounded-xl bg-champagne/25 p-3 text-xs text-forest">
                  Only roles with <code className="font-mono">settings.manage</code> (such as Owner) can modify business settings. Changes are enforced by the backend.
                </div>
              )}
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Business name">
                  {(f) => <Input {...f} disabled={!canManageSettings} value={tenant.name} onChange={(e) => setTenant({ ...tenant, name: e.target.value })} />}
                </Field>
                <Field label="Workspace slug">
                  {(f) => <Input {...f} disabled value={tenant.slug} />}
                </Field>
                <Field label="Category">
                  {(f) => (
                    <Select {...f} disabled={!canManageSettings} value={tenant.category} onChange={(e) => setTenant({ ...tenant, category: e.target.value })}>
                      <option value="clothing">Clothing store</option>
                      <option value="retail">Retail shop</option>
                      <option value="online">Online seller</option>
                      <option value="electronics">Electronics</option>
                      <option value="beauty">Beauty & wellness</option>
                      <option value="other">Other</option>
                    </Select>
                  )}
                </Field>
                <Field label="Country">
                  {(f) => <Input {...f} disabled={!canManageSettings} value={tenant.country} onChange={(e) => setTenant({ ...tenant, country: e.target.value })} />}
                </Field>
                <Field label="Currency">
                  {(f) => <Input {...f} disabled={!canManageSettings} value={tenant.currency} onChange={(e) => setTenant({ ...tenant, currency: e.target.value })} />}
                </Field>
                <Field label="Time zone">
                  {(f) => <Input {...f} disabled={!canManageSettings} value={tenant.timezone} onChange={(e) => setTenant({ ...tenant, timezone: e.target.value })} />}
                </Field>
                <Field label="Default tax rate (%)">
                  {(f) => <Input {...f} type="number" step="0.1" min={0} max={100} disabled={!canManageSettings} value={tenant.taxRate} onChange={(e) => setTenant({ ...tenant, taxRate: Number(e.target.value) })} />}
                </Field>
                <Field label="Tax label">
                  {(f) => <Input {...f} disabled={!canManageSettings} value={tenant.taxLabel} onChange={(e) => setTenant({ ...tenant, taxLabel: e.target.value })} />}
                </Field>
                <Field label="Low-stock threshold">
                  {(f) => <Input {...f} type="number" min={0} disabled={!canManageSettings} value={tenant.lowStockThreshold} onChange={(e) => setTenant({ ...tenant, lowStockThreshold: Number(e.target.value) })} />}
                </Field>
              </div>
              {canManageSettings && (
                <Button type="submit" disabled={savingTenant}>
                  {savingTenant ? "Saving…" : "Save business settings"}
                </Button>
              )}
            </form>
          )}
        </Panel>
      </TabPanel>

      <TabPanel value="rbac" className="grid gap-4 outline-none lg:grid-cols-2">
        <Panel title={`Your role: ${session.role.name}`}>
          <div className="space-y-3 p-5">
            <p className="text-xs text-muted">
              Authoritative permissions granted by the backend for <strong className="text-charcoal">{session.activeTenant.name}</strong>:
            </p>
            <div className="flex flex-wrap gap-1.5">
              {session.permissions.map((p) => (
                <Badge key={p} tone="good" className="normal-case font-mono text-[11px]">{p}</Badge>
              ))}
            </div>
          </div>
        </Panel>

        <Panel title="Workspace members">
          {!canReadUsers ? (
            <p className="p-5 text-sm text-muted">
              Viewing workspace members requires <code className="font-mono text-xs">users.read</code>. Employee invitations are deferred to a future phase.
            </p>
          ) : (
            <ul className="divide-y divide-line">
              {members.map((m) => (
                <li key={m.membershipId} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-sm">
                  <div>
                    <p className="font-medium">{m.user.fullName}</p>
                    <p className="text-xs text-muted">{m.user.email}</p>
                  </div>
                  {canManageUsers && roles.length > 0 ? (
                    <Select
                      aria-label={`Role for ${m.user.fullName}`}
                      value={m.role.id}
                      onChange={(e) => void onRoleChange(m.membershipId, e.target.value)}
                      className="w-36 !min-h-9 text-xs"
                    >
                      {roles.map((r) => (
                        <option key={r.id} value={r.id}>{r.name}</option>
                      ))}
                    </Select>
                  ) : (
                    <Badge tone="neutral">{m.role.name}</Badge>
                  )}
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </TabPanel>

      <TabPanel value="sessions" className="space-y-4 outline-none">
        <Panel
          title="Active sessions"
          action={
            <Button variant="danger" size="sm" onClick={() => setConfirmLogoutAll(true)}>
              <LogOut className="size-3.5" aria-hidden /> Sign out all devices
            </Button>
          }
        >
          <ul className="divide-y divide-line">
            {sessions.length === 0 && <li className="p-5 text-sm text-muted">No active sessions found.</li>}
            {sessions.map((s) => (
              <li key={s.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-sm">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <ShieldCheck className="size-4 text-emerald" aria-hidden />
                    <span className="truncate font-medium">{s.userAgent ? s.userAgent.slice(0, 64) : "Browser session"}</span>
                    {s.isCurrent && <Badge tone="good">Current</Badge>}
                  </div>
                  <p className="mt-0.5 text-xs text-muted">
                    Created {fmtDateTime(s.createdAt)} · Expires {fmtDateTime(s.expiresAt)}
                  </p>
                </div>
                <Button variant="outline" size="sm" onClick={() => void onRevokeSession(s.id)}>
                  <Trash2 className="size-3.5" aria-hidden /> Revoke
                </Button>
              </li>
            ))}
          </ul>
        </Panel>

        <Panel title="Recent security audit log">
          {!canReadAudit ? (
            <p className="p-5 text-sm text-muted">
              Viewing audit logs requires <code className="font-mono text-xs">audit.read</code> (Owner role).
            </p>
          ) : (
            <ul className="divide-y divide-line">
              {audits.length === 0 && <li className="p-5 text-sm text-muted">No audit events recorded yet.</li>}
              {audits.map((a) => (
                <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-xs">
                  <div>
                    <span className="font-mono font-semibold text-charcoal">{a.action}</span>
                    <span className="ml-2 text-muted">{a.actor ? a.actor.fullName : "System"} · {fmtDateTime(a.createdAt)}</span>
                  </div>
                  <Badge tone={a.outcome === "SUCCESS" ? "good" : a.outcome === "DENIED" ? "bad" : "warn"}>{a.outcome}</Badge>
                </li>
              ))}
            </ul>
          )}
        </Panel>

        <ConfirmDialog
          open={confirmLogoutAll}
          onOpenChange={setConfirmLogoutAll}
          title="Sign out of all devices?"
          body="This revokes every active refresh session across your workspaces and immediately invalidates all issued access tokens."
          confirmLabel="Sign out all"
          danger
          onConfirm={async () => {
            await logoutAll();
            toast("All sessions revoked", "info");
            router.replace("/login");
          }}
        />
      </TabPanel>
    </Tabs>
  );
}
