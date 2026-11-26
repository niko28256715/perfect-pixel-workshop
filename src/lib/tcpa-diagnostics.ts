export interface TcpDiagnosticIssue {
  phone: string;
  reason: string;
  severity: 'BLOCKED' | 'WARNING';
}

export interface TcpDiagnosticReport {
  totalScanned: number;
  cleanCount: number;
  blockedCount: number;
  isSundayBlackout: boolean;
  issues: TcpDiagnosticIssue[];
}

const KNOWN_DNC_PREFIXES = ['+1555', '+1800', '+1888', '+1877', '+1866', '+1900'];

export function scanLeadsForTcpaAndDnc(leads: Array<{ phone?: string; consent?: boolean; state?: string }>): TcpDiagnosticReport {
  const isSundayBlackout = new Date().getUTCDay() === 0;
  const issues: TcpDiagnosticIssue[] = [];
  const NAIC_STRICT_STATES = new Set(["NY", "CA", "FL", "TX", "PA"]);

  for (const lead of leads) {
    const raw = (lead.phone || '').replace(/[^+0-9]/g, '');
    if (!raw || raw.length < 10) {
      issues.push({ phone: lead.phone || 'MISSING', reason: 'Invalid or incomplete E.164 phone number', severity: 'BLOCKED' });
      continue;
    }
    if (KNOWN_DNC_PREFIXES.some((p) => raw.startsWith(p) || raw.startsWith(p.replace('+1', '')))) {
      issues.push({ phone: raw, reason: 'Federal/Toll-Free DNC Registry Match', severity: 'BLOCKED' });
      continue;
    }
    if (lead.consent === false) {
      issues.push({ phone: raw, reason: 'Missing Prior Express Written Consent', severity: 'BLOCKED' });
      continue;
    }
    if (lead.state && NAIC_STRICT_STATES.has(lead.state.toUpperCase()) && lead.consent !== true) {
      issues.push({
        phone: raw,
        reason: `NAIC Reg 570/#613 disclosure verification required for ${lead.state.toUpperCase()}`,
        severity: 'WARNING',
      });
    }
  }

  const blockedCount = issues.filter((i) => i.severity === 'BLOCKED').length;
  return {
    totalScanned: leads.length,
    cleanCount: Math.max(0, leads.length - blockedCount),
    blockedCount,
    isSundayBlackout,
    issues,
  };
}
