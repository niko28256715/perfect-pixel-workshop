const BUILT_IN_INVITE_CODES = ["NIKO2026", "VIP-PILOT", "FMO-ACCESS"];

export function getValidInviteCodes(configuredCodes: string): Set<string> {
  return new Set(
    [...BUILT_IN_INVITE_CODES, ...configuredCodes.split(",")]
      .map((code) => code.trim().toUpperCase())
      .filter(Boolean),
  );
}

export function isValidInviteCode(code: string, configuredCodes: string): boolean {
  return getValidInviteCodes(configuredCodes).has(code.trim().toUpperCase());
}
