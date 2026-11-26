/** Identity is an additional restriction, never a substitute for a verified database role. */
export const SUPER_ADMIN_EMAILS = ["niko.supportt@gmail.com", "nkawindu0729@gmail.com"] as const;

export const isSuperAdminEmail = (email: string | null | undefined): boolean => {
  if (!email) return false;
  const normalized = email.trim().toLowerCase();
  return SUPER_ADMIN_EMAILS.some((admin) => admin.toLowerCase() === normalized);
};

// Preserve backwards-compatibility for single-string imports:
export const SUPER_ADMIN_EMAIL = SUPER_ADMIN_EMAILS[0];
