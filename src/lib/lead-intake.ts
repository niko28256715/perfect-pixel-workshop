export interface WinbackLeadDraft {
  name: string;
  phone: string;
  previousPlan: string;
  unsubscribeReason: string;
  state: string;
  policyType?: string;
}

export interface CsvColumnMappingReport {
  detectedColumns: string[];
  nameMode: "full_name" | "first_last";
  hasState: boolean;
  hasPolicyType: boolean;
  rowCount: number;
}

export function normalizeUsPhoneE164(value: string): string {
  const phone = value.trim();
  if (!phone || !/^\+?[\d\s().-]+$/.test(phone)) {
    throw new Error("Enter a valid U.S. phone number.");
  }

  const digits = phone.replace(/\D/g, "");
  const nationalNumber =
    digits.length === 10
      ? digits
      : digits.length === 11 && digits.startsWith("1")
        ? digits.slice(1)
        : "";
  if (!/^[2-9][0-8]\d[2-9]\d{6}$/.test(nationalNumber)) {
    throw new Error("Enter a valid 10-digit U.S. phone number.");
  }

  return `+1${nationalNumber}`;
}

function parseCsvRow(line: string): string[] {
  const cells: string[] = [];
  let cell = "";
  let quoted = false;

  for (let index = 0; index < line.length; index += 1) {
    const character = line[index];
    if (character === '"' && line[index + 1] === '"' && quoted) {
      cell += '"';
      index += 1;
    } else if (character === '"') {
      quoted = !quoted;
    } else if (character === "," && !quoted) {
      cells.push(cell.trim());
      cell = "";
    } else {
      cell += character;
    }
  }

  if (quoted) throw new Error("CSV contains an unclosed quoted field.");
  cells.push(cell.trim());
  return cells;
}

function normalizeHeader(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "");
}

export function inspectWinbackLeadCsv(csv: string): {
  drafts: WinbackLeadDraft[];
  mapping: CsvColumnMappingReport;
} {
  const lines = csv.split(/\r?\n/).filter((line) => line.trim());
  if (lines.length < 2) throw new Error("CSV must include a header and at least one lead.");

  const rawHeaders = parseCsvRow(lines[0] ?? "");
  const headers = rawHeaders.map(normalizeHeader);
  const findColumn = (...names: string[]) => headers.findIndex((header) => names.includes(header));

  const nameColumn = findColumn("fullname", "name", "prospectname", "clientname");
  const firstNameColumn = findColumn("firstname", "first", "fname");
  const lastNameColumn = findColumn("lastname", "last", "lname");
  const phoneColumn = findColumn("phone", "phonenumber", "mobile", "telephone", "cell");
  const policyTypeColumn = findColumn("policytype", "product", "niche", "lineofbusiness");
  const previousPlanColumn = findColumn(
    "previousinsurancecarrierplan",
    "previouscarrierplan",
    "previouscarrier",
    "previousplan",
    "priorpolicy",
    "carrier",
  );
  const unsubscribeReasonColumn = findColumn(
    "reasonforunsubscribing",
    "unsubscribereason",
    "cancellationreason",
    "reason",
    "lapserason",
    "lapsereason",
  );
  const stateColumn = findColumn("state", "statetimezone", "st");

  const hasSplitName = firstNameColumn >= 0 && lastNameColumn >= 0;
  if ((nameColumn < 0 && !hasSplitName && firstNameColumn < 0) || phoneColumn < 0) {
    throw new Error("CSV must include Full Name and Phone Number columns (or First/Last Name).");
  }

  const drafts = lines.slice(1).map((line, index) => {
    const values = parseCsvRow(line);
    const fullName =
      nameColumn >= 0
        ? (values[nameColumn]?.trim() ?? "")
        : [values[firstNameColumn]?.trim() ?? "", values[lastNameColumn]?.trim() ?? ""]
            .filter(Boolean)
            .join(" ");
    const phone = values[phoneColumn]?.trim() ?? "";
    if (!fullName || !phone) {
      throw new Error(`CSV row ${index + 2} is missing a name or phone number.`);
    }
    let normalizedPhone: string;
    try {
      normalizedPhone = normalizeUsPhoneE164(phone);
    } catch (error) {
      throw new Error(
        `CSV row ${index + 2}: ${error instanceof Error ? error.message : "Invalid phone number."}`,
      );
    }
    const policyType = policyTypeColumn >= 0 ? (values[policyTypeColumn]?.trim() ?? "") : "";
    return {
      name: fullName,
      phone: normalizedPhone,
      previousPlan: previousPlanColumn >= 0 ? (values[previousPlanColumn]?.trim() ?? "") : "",
      unsubscribeReason:
        unsubscribeReasonColumn >= 0 ? (values[unsubscribeReasonColumn]?.trim() ?? "") : "",
      state: stateColumn >= 0 ? (values[stateColumn]?.trim().toUpperCase() ?? "") : "",
      ...(policyType ? { policyType } : {}),
    };
  });

  return {
    drafts,
    mapping: {
      detectedColumns: rawHeaders.filter(Boolean),
      nameMode: nameColumn >= 0 ? "full_name" : "first_last",
      hasState: stateColumn >= 0,
      hasPolicyType: policyTypeColumn >= 0,
      rowCount: drafts.length,
    },
  };
}

export function parseWinbackLeadCsv(csv: string): WinbackLeadDraft[] {
  return inspectWinbackLeadCsv(csv).drafts;
}
