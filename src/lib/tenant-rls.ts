import {
  AccessDenied403Error,
  isSuperAdminEmail,
  SUPER_ADMIN_EMAIL,
  SUPER_ADMIN_EMAILS,
} from "./auth-guard";

export { isSuperAdminEmail, SUPER_ADMIN_EMAIL, SUPER_ADMIN_EMAILS };

export interface TenantRlsTableSpec {
  table:
    | "agency_profiles"
    | "agency_leads"
    | "hot_transfers"
    | "agency_feedback"
    | "founder_waitlist"
    | "sip_needed_waitlist"
    | "user_roles"
    | "demo_calls"
    | "app_settings";
  ownershipColumn: "user_id" | "agency_id" | "service_role_only" | "admin_only";
  clientAccess: "owner_read_write" | "owner_read_only" | "denied";
  superAdminAccess: "full_read_write" | "service_role_rpc";
}

export const RLS_POLICY_MANIFEST: ReadonlyArray<TenantRlsTableSpec> = [
  {
    table: "agency_profiles",
    ownershipColumn: "user_id",
    clientAccess: "owner_read_write",
    superAdminAccess: "full_read_write",
  },
  {
    table: "agency_leads",
    ownershipColumn: "user_id",
    clientAccess: "owner_read_write",
    superAdminAccess: "full_read_write",
  },
  {
    table: "hot_transfers",
    ownershipColumn: "agency_id",
    clientAccess: "owner_read_write",
    superAdminAccess: "full_read_write",
  },
  {
    table: "agency_feedback",
    ownershipColumn: "user_id",
    clientAccess: "owner_read_write",
    superAdminAccess: "full_read_write",
  },
  {
    table: "founder_waitlist",
    ownershipColumn: "user_id",
    clientAccess: "owner_read_write",
    superAdminAccess: "full_read_write",
  },
  {
    table: "sip_needed_waitlist",
    ownershipColumn: "admin_only",
    clientAccess: "denied",
    superAdminAccess: "full_read_write",
  },
  {
    table: "user_roles",
    ownershipColumn: "user_id",
    clientAccess: "owner_read_only",
    superAdminAccess: "full_read_write",
  },
  {
    table: "demo_calls",
    ownershipColumn: "admin_only",
    clientAccess: "denied",
    superAdminAccess: "full_read_write",
  },
  {
    table: "app_settings",
    ownershipColumn: "service_role_only",
    clientAccess: "denied",
    superAdminAccess: "service_role_rpc",
  },
];

export function canAccessTenantRow(params: {
  ownerId: string | null | undefined;
  actorUserId: string | null | undefined;
  actorEmail?: string | null;
  hasAdminRole?: boolean;
}): boolean {
  if (!params.actorUserId) return false;
  if (params.hasAdminRole && isSuperAdminEmail(params.actorEmail)) {
    return true;
  }
  if (!params.ownerId) return false;
  return params.ownerId === params.actorUserId;
}

export function assertTenantOwnership(params: {
  ownerId: string | null | undefined;
  actorUserId: string | null | undefined;
  actorEmail?: string | null;
  hasAdminRole?: boolean;
  resourceName?: string;
}): void {
  if (!canAccessTenantRow(params)) {
    throw new AccessDenied403Error(
      `403 Tenant Isolation Violation: access denied for ${params.resourceName ?? "tenant record"}.`,
    );
  }
}
