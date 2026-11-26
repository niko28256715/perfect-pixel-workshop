import { STATE_TIMEZONE_MAP, US_TIMEZONES } from "./cadence";
import { evaluateReplacementTrigger, sanitizeLifeInsurancePitch } from "./compliance";
import { normalizeUsPhoneE164 } from "./lead-intake";

export type DncRegistryStatus = "clear" | "match" | "unknown";

export interface TcpDiagnosticIssue {
  phone: string;
  reason: string;
  severity: "BLOCKED" | "WARNING";
}

export interface TcpDiagnosticReport {
  totalScanned: number;
  cleanCount: number;
  blockedCount: number;
  isSundayBlackout: boolean;
  issues: TcpDiagnosticIssue[];
}

export interface TcpDiagnosticLead {
  phone?: string;
  consent?: boolean;
  state?: string;
  dncStatus?: DncRegistryStatus;
  scriptText?: string;
}

function isSundayInRecipientTimezone(state: string | undefined, now: Date): boolean {
  const timezoneCode = STATE_TIMEZONE_MAP[(state ?? "").toUpperCase()] ?? "ET";
  const timeZone = US_TIMEZONES[timezoneCode].tzIdentifier;
  return new Intl.DateTimeFormat("en-US", { weekday: "short", timeZone }).format(now) === "Sun";
}

export function scanLeadsForTcpaAndDnc(
  leads: TcpDiagnosticLead[],
  now = new Date(),
): TcpDiagnosticReport {
  const issues: TcpDiagnosticIssue[] = [];
  let blockedCount = 0;

  for (const lead of leads) {
    let blocked = false;
    let phone = lead.phone || "MISSING";

    try {
      phone = normalizeUsPhoneE164(phone);
    } catch {
      issues.push({
        phone,
        reason: "Invalid or incomplete U.S. E.164 phone number",
        severity: "BLOCKED",
      });
      blockedCount += 1;
      continue;
    }

    if (lead.consent !== true) {
      issues.push({
        phone,
        reason: "Prior Express Written Consent is missing or unconfirmed",
        severity: "BLOCKED",
      });
      blocked = true;
    }

    if (lead.dncStatus === "match") {
      issues.push({
        phone,
        reason: "Matched a verified Federal or State Do Not Call registry",
        severity: "BLOCKED",
      });
      blocked = true;
    } else if (lead.dncStatus !== "clear") {
      issues.push({
        phone,
        reason: "Federal and State DNC registry status is unverified; quarantine until checked",
        severity: "BLOCKED",
      });
      blocked = true;
    }

    const script = lead.scriptText ?? "";
    const prohibitedTerms = sanitizeLifeInsurancePitch(script);
    if (!prohibitedTerms.compliant) {
      issues.push({
        phone,
        reason: `Prohibited insurance script terms require review: ${prohibitedTerms.violations.join(", ")}`,
        severity: "BLOCKED",
      });
      blocked = true;
    }

    if (evaluateReplacementTrigger(script).isReplacement) {
      issues.push({
        phone,
        reason: "Potential policy replacement requires NAIC Model 613 review",
        severity: "BLOCKED",
      });
      blocked = true;
    }

    if (blocked) blockedCount += 1;
  }

  return {
    totalScanned: leads.length,
    cleanCount: leads.length - blockedCount,
    blockedCount,
    isSundayBlackout: leads.some((lead) => isSundayInRecipientTimezone(lead.state, now)),
    issues,
  };
}
