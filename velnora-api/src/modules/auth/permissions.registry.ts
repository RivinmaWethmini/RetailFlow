/**
 * Canonical server-side Velnora RBAC Permission & Default Role Registry.
 * Authoritative source of truth for seeding, tenant onboarding, and PermissionsGuard.
 */

export const PERMISSION_DEFINITIONS = [
  { id: "d0000001-0000-4000-8000-000000000001", code: "business.read", module: "business", description: "View business profile and workspace details" },
  { id: "d0000002-0000-4000-8000-000000000002", code: "business.manage", module: "business", description: "Manage business profile and workspace lifecycle" },
  { id: "d0000003-0000-4000-8000-000000000003", code: "users.read", module: "users", description: "View workspace team members and roles" },
  { id: "d0000004-0000-4000-8000-000000000004", code: "users.manage", module: "users", description: "Update member roles and access" },
  { id: "d0000005-0000-4000-8000-000000000005", code: "catalog.read", module: "catalog", description: "View products and variants" },
  { id: "d0000006-0000-4000-8000-000000000006", code: "catalog.manage", module: "catalog", description: "Create and edit products and variants" },
  { id: "d0000007-0000-4000-8000-000000000007", code: "inventory.read", module: "inventory", description: "View stock levels and movements" },
  { id: "d0000008-0000-4000-8000-000000000008", code: "inventory.manage", module: "inventory", description: "Adjust stock and receive purchase orders" },
  { id: "d0000009-0000-4000-8000-000000000009", code: "pos.checkout", module: "pos", description: "Complete point-of-sale transactions" },
  { id: "d0000010-0000-4000-8000-000000000010", code: "orders.read", module: "orders", description: "View orders across channels" },
  { id: "d0000011-0000-4000-8000-000000000011", code: "orders.manage", module: "orders", description: "Create and fulfill orders" },
  { id: "d0000012-0000-4000-8000-000000000012", code: "customers.read", module: "customers", description: "View customer profiles and history" },
  { id: "d0000013-0000-4000-8000-000000000013", code: "customers.manage", module: "customers", description: "Create and update customer records" },
  { id: "d0000014-0000-4000-8000-000000000014", code: "finance.read", module: "finance", description: "View expenses, payments and financial summaries" },
  { id: "d0000015-0000-4000-8000-000000000015", code: "finance.manage", module: "finance", description: "Record expenses and manage settlements" },
  { id: "d0000016-0000-4000-8000-000000000016", code: "reports.read", module: "reports", description: "View operational analytics and reports" },
  { id: "d0000017-0000-4000-8000-000000000017", code: "reports.profit", module: "reports", description: "View gross profit margins and cost data" },
  { id: "d0000018-0000-4000-8000-000000000018", code: "refunds.request", module: "refunds", description: "Initiate return or refund requests" },
  { id: "d0000019-0000-4000-8000-000000000019", code: "refunds.approve", module: "refunds", description: "Approve and issue customer refunds" },
  { id: "d0000020-0000-4000-8000-000000000020", code: "pricing.override", module: "pricing", description: "Override product prices or discretionary discounts" },
  { id: "d0000021-0000-4000-8000-000000000021", code: "audit.read", module: "audit", description: "Inspect security and business audit logs" },
  { id: "d0000022-0000-4000-8000-000000000022", code: "settings.manage", module: "settings", description: "Modify business tax, currency and system settings" },
] as const;

export type PermissionCode = (typeof PERMISSION_DEFINITIONS)[number]["code"];

export const ALL_PERMISSIONS: PermissionCode[] = PERMISSION_DEFINITIONS.map((p) => p.code);

export interface DefaultRoleDefinition {
  code: "owner" | "manager" | "staff" | "cashier";
  name: string;
  description: string;
  permissions: PermissionCode[];
}

export const DEFAULT_ROLES: readonly DefaultRoleDefinition[] = [
  {
    code: "owner",
    name: "Owner",
    description: "Full administrative control over the business workspace, finances, settings and team",
    permissions: ALL_PERMISSIONS,
  },
  {
    code: "manager",
    name: "Manager",
    description: "Operational leadership across inventory, orders, team visibility, finance read and approvals",
    permissions: [
      "business.read",
      "users.read",
      "catalog.read",
      "catalog.manage",
      "inventory.read",
      "inventory.manage",
      "pos.checkout",
      "orders.read",
      "orders.manage",
      "customers.read",
      "customers.manage",
      "finance.read",
      "reports.read",
      "reports.profit",
      "refunds.request",
      "refunds.approve",
      "pricing.override",
    ],
  },
  {
    code: "staff",
    name: "Staff",
    description: "Day-to-day catalog, stock, order fulfillment and customer operations",
    permissions: [
      "business.read",
      "catalog.read",
      "inventory.read",
      "inventory.manage",
      "orders.read",
      "orders.manage",
      "customers.read",
      "customers.manage",
      "refunds.request",
    ],
  },
  {
    code: "cashier",
    name: "Cashier",
    description: "Counter checkout, customer lookup and order viewing without finance or settings access",
    permissions: [
      "business.read",
      "catalog.read",
      "inventory.read",
      "pos.checkout",
      "orders.read",
      "customers.read",
      "refunds.request",
    ],
  },
] as const;
