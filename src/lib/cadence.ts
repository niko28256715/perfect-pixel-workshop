export type VoiceId = "james" | "sophia" | "ava" | "marcus" | "elena";
export type Outcome =
  "no_answer" | "voicemail" | "hung_up" | "rejected" | "other_plan" | "interested";

export const VOICE_ROTATION: VoiceId[] = ["james", "sophia", "ava"];

export const CALL_START_HOUR = 8; // 08:00 AM recipient local time
export const CALL_END_HOUR = 20; // 08:00 PM recipient local time
export const NATIONAL_ROLLING_WINDOW_HOURS = 15;
export const HOURLY_CALL_RATE_PER_LINE = 4.5;
export const NATIONAL_DISPATCH_VOICES: VoiceId[] = [...VOICE_ROTATION];
let operationalWindow = {
  startHour: CALL_START_HOUR,
  startMinute: 0,
  endHour: CALL_END_HOUR,
  endMinute: 0,
};

export function configureCallingWindow(start: string, end: string): void {
  const startMatch = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(start);
  const endMatch = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(end);
  if (!startMatch || !endMatch) throw new Error("Calling window must use HH:mm format.");
  const startHour = Number(startMatch[1]);
  const startMinute = Number(startMatch[2]);
  const endHour = Number(endMatch[1]);
  const endMinute = Number(endMatch[2]);
  const startTime = startHour * 60 + startMinute;
  const endTime = endHour * 60 + endMinute;
  if (startTime < CALL_START_HOUR * 60 || endTime > CALL_END_HOUR * 60 || startTime >= endTime) {
    throw new Error("Calling window must remain within 8:00 AM–8:00 PM local time.");
  }
  operationalWindow = { startHour, startMinute, endHour, endMinute };
}

export function getOperationalCallingWindow() {
  return { ...operationalWindow };
}

// Campaign-Level Conversion Targets
export const COLD_LEAD_TARGET = 0.08; // 8.0% baseline for win-back operations
export const WIN_BACK_TARGET = 0.08; // 8.0% baseline for former policyholder win-backs
export const CROSS_SELL_TARGET = 0.08; // 8.0% baseline for cross-sell operations

export const MIN_TARGET_CONVERSION = 8;

export type CampaignMode = "cold" | "win_back" | "cross_sell";

/**
 * Returns the target conversion rate in percentage points.
 */
export function getTargetConversion(campaignType?: string): number {
  if (campaignType === "win_back") return WIN_BACK_TARGET * 100; // 8.0%
  if (campaignType === "cross_sell") return CROSS_SELL_TARGET * 100; // 8.0%
  return COLD_LEAD_TARGET * 100; // 8.0%
}

export type USTimezoneCode = "ET" | "CT" | "MT" | "PT" | "AK" | "HI";

export interface USTimezoneInfo {
  code: USTimezoneCode;
  name: string;
  tzIdentifier: string;
  utcOffsetStandard: number;
}

export const US_TIMEZONES: Record<USTimezoneCode, USTimezoneInfo> = {
  ET: { code: "ET", name: "Eastern Time", tzIdentifier: "America/New_York", utcOffsetStandard: -5 },
  CT: { code: "CT", name: "Central Time", tzIdentifier: "America/Chicago", utcOffsetStandard: -6 },
  MT: { code: "MT", name: "Mountain Time", tzIdentifier: "America/Denver", utcOffsetStandard: -7 },
  PT: {
    code: "PT",
    name: "Pacific Time",
    tzIdentifier: "America/Los_Angeles",
    utcOffsetStandard: -8,
  },
  AK: { code: "AK", name: "Alaska Time", tzIdentifier: "America/Anchorage", utcOffsetStandard: -9 },
  HI: {
    code: "HI",
    name: "Hawaii-Aleutian Time",
    tzIdentifier: "Pacific/Honolulu",
    utcOffsetStandard: -10,
  },
};

export interface StaggeredDispatch {
  lead: import("./store").Lead;
  timezone: "ET" | "CT" | "MT" | "PT";
  lineIndex: number;
  voiceId: VoiceId;
}

export interface StaggeredDispatchBatch {
  dispatches: StaggeredDispatch[];
  eligibleCount: number;
  skippedOutsideWindow: number;
  hourlyCapacity: number;
}

/** Plans one recipient-local dispatch batch; callers must pass prior calls in this hour. */
export function calculateStaggeredDispatchBatch(
  leads: import("./store").Lead[],
  activeLineCount: number,
  alreadyDispatchedThisHour = 0,
  now = new Date(),
): StaggeredDispatchBatch {
  const grouped: Record<"ET" | "CT" | "MT" | "PT", import("./store").Lead[]> = {
    ET: [],
    CT: [],
    MT: [],
    PT: [],
  };

  for (const lead of leads) {
    const areaCode = extractAreaCode(lead.phone);
    const timezone = lookupAreaCode(areaCode).tz;
    if (!(timezone in grouped)) continue;

    const local = new Intl.DateTimeFormat("en-US", {
      timeZone: US_TIMEZONES[timezone as keyof typeof grouped].tzIdentifier,
      weekday: "short",
      hour: "2-digit",
      hourCycle: "h23",
    }).formatToParts(now);
    const weekday = local.find((part) => part.type === "weekday")?.value;
    const hour = Number(local.find((part) => part.type === "hour")?.value);
    if (weekday === "Sun" || hour < 8 || hour >= 20) continue;
    grouped[timezone as keyof typeof grouped].push(lead);
  }

  const eligible = (["ET", "CT", "MT", "PT"] as const).flatMap((timezone) =>
    grouped[timezone].map((lead) => ({ lead, timezone })),
  );
  const hourlyCapacity = Math.max(
    0,
    Math.floor(
      Math.max(0, activeLineCount) * HOURLY_CALL_RATE_PER_LINE -
        Math.max(0, alreadyDispatchedThisHour),
    ),
  );
  const dispatches = eligible.slice(0, hourlyCapacity).map(({ lead, timezone }, index) => ({
    lead,
    timezone,
    lineIndex: index % Math.max(1, activeLineCount),
    voiceId: NATIONAL_DISPATCH_VOICES[index % NATIONAL_DISPATCH_VOICES.length],
  }));

  return {
    dispatches,
    eligibleCount: eligible.length,
    skippedOutsideWindow: leads.length - eligible.length,
    hourlyCapacity,
  };
}

/**
 * Mapping of US 3-digit telephone area codes to state and timezone.
 * Covers all 50 states and Washington D.C.
 */
export const AREA_CODE_MAP: Record<
  string,
  { state: string; stateName: string; tz: USTimezoneCode }
> = {
  // Alabama (CT)
  "205": { state: "AL", stateName: "Alabama", tz: "CT" },
  "251": { state: "AL", stateName: "Alabama", tz: "CT" },
  "256": { state: "AL", stateName: "Alabama", tz: "CT" },
  "334": { state: "AL", stateName: "Alabama", tz: "CT" },
  "938": { state: "AL", stateName: "Alabama", tz: "CT" },

  // Alaska (AK)
  "907": { state: "AK", stateName: "Alaska", tz: "AK" },

  // Arizona (MT - Phoenix no DST)
  "480": { state: "AZ", stateName: "Arizona", tz: "MT" },
  "520": { state: "AZ", stateName: "Arizona", tz: "MT" },
  "602": { state: "AZ", stateName: "Arizona", tz: "MT" },
  "623": { state: "AZ", stateName: "Arizona", tz: "MT" },
  "928": { state: "AZ", stateName: "Arizona", tz: "MT" },

  // Arkansas (CT)
  "479": { state: "AR", stateName: "Arkansas", tz: "CT" },
  "501": { state: "AR", stateName: "Arkansas", tz: "CT" },
  "870": { state: "AR", stateName: "Arkansas", tz: "CT" },

  // California (PT)
  "209": { state: "CA", stateName: "California", tz: "PT" },
  "213": { state: "CA", stateName: "California", tz: "PT" },
  "279": { state: "CA", stateName: "California", tz: "PT" },
  "310": { state: "CA", stateName: "California", tz: "PT" },
  "323": { state: "CA", stateName: "California", tz: "PT" },
  "408": { state: "CA", stateName: "California", tz: "PT" },
  "415": { state: "CA", stateName: "California", tz: "PT" },
  "424": { state: "CA", stateName: "California", tz: "PT" },
  "442": { state: "CA", stateName: "California", tz: "PT" },
  "510": { state: "CA", stateName: "California", tz: "PT" },
  "530": { state: "CA", stateName: "California", tz: "PT" },
  "559": { state: "CA", stateName: "California", tz: "PT" },
  "562": { state: "CA", stateName: "California", tz: "PT" },
  "619": { state: "CA", stateName: "California", tz: "PT" },
  "626": { state: "CA", stateName: "California", tz: "PT" },
  "628": { state: "CA", stateName: "California", tz: "PT" },
  "650": { state: "CA", stateName: "California", tz: "PT" },
  "657": { state: "CA", stateName: "California", tz: "PT" },
  "661": { state: "CA", stateName: "California", tz: "PT" },
  "669": { state: "CA", stateName: "California", tz: "PT" },
  "707": { state: "CA", stateName: "California", tz: "PT" },
  "714": { state: "CA", stateName: "California", tz: "PT" },
  "747": { state: "CA", stateName: "California", tz: "PT" },
  "760": { state: "CA", stateName: "California", tz: "PT" },
  "805": { state: "CA", stateName: "California", tz: "PT" },
  "818": { state: "CA", stateName: "California", tz: "PT" },
  "820": { state: "CA", stateName: "California", tz: "PT" },
  "831": { state: "CA", stateName: "California", tz: "PT" },
  "840": { state: "CA", stateName: "California", tz: "PT" },
  "858": { state: "CA", stateName: "California", tz: "PT" },
  "909": { state: "CA", stateName: "California", tz: "PT" },
  "916": { state: "CA", stateName: "California", tz: "PT" },
  "925": { state: "CA", stateName: "California", tz: "PT" },
  "949": { state: "CA", stateName: "California", tz: "PT" },
  "951": { state: "CA", stateName: "California", tz: "PT" },

  // Colorado (MT)
  "303": { state: "CO", stateName: "Colorado", tz: "MT" },
  "719": { state: "CO", stateName: "Colorado", tz: "MT" },
  "720": { state: "CO", stateName: "Colorado", tz: "MT" },
  "970": { state: "CO", stateName: "Colorado", tz: "MT" },

  // Connecticut (ET)
  "203": { state: "CT", stateName: "Connecticut", tz: "ET" },
  "475": { state: "CT", stateName: "Connecticut", tz: "ET" },
  "860": { state: "CT", stateName: "Connecticut", tz: "ET" },
  "959": { state: "CT", stateName: "Connecticut", tz: "ET" },

  // Delaware (ET)
  "302": { state: "DE", stateName: "Delaware", tz: "ET" },

  // District of Columbia (ET)
  "202": { state: "DC", stateName: "District of Columbia", tz: "ET" },

  // Florida (mostly ET, 850 is CT)
  "239": { state: "FL", stateName: "Florida", tz: "ET" },
  "305": { state: "FL", stateName: "Florida", tz: "ET" },
  "321": { state: "FL", stateName: "Florida", tz: "ET" },
  "352": { state: "FL", stateName: "Florida", tz: "ET" },
  "386": { state: "FL", stateName: "Florida", tz: "ET" },
  "407": { state: "FL", stateName: "Florida", tz: "ET" },
  "561": { state: "FL", stateName: "Florida", tz: "ET" },
  "727": { state: "FL", stateName: "Florida", tz: "ET" },
  "754": { state: "FL", stateName: "Florida", tz: "ET" },
  "772": { state: "FL", stateName: "Florida", tz: "ET" },
  "786": { state: "FL", stateName: "Florida", tz: "ET" },
  "813": { state: "FL", stateName: "Florida", tz: "ET" },
  "850": { state: "FL", stateName: "Florida", tz: "CT" },
  "863": { state: "FL", stateName: "Florida", tz: "ET" },
  "904": { state: "FL", stateName: "Florida", tz: "ET" },
  "941": { state: "FL", stateName: "Florida", tz: "ET" },
  "954": { state: "FL", stateName: "Florida", tz: "ET" },

  // Georgia (ET)
  "229": { state: "GA", stateName: "Georgia", tz: "ET" },
  "404": { state: "GA", stateName: "Georgia", tz: "ET" },
  "470": { state: "GA", stateName: "Georgia", tz: "ET" },
  "478": { state: "GA", stateName: "Georgia", tz: "ET" },
  "678": { state: "GA", stateName: "Georgia", tz: "ET" },
  "706": { state: "GA", stateName: "Georgia", tz: "ET" },
  "762": { state: "GA", stateName: "Georgia", tz: "ET" },
  "770": { state: "GA", stateName: "Georgia", tz: "ET" },
  "912": { state: "GA", stateName: "Georgia", tz: "ET" },

  // Hawaii (HI)
  "808": { state: "HI", stateName: "Hawaii", tz: "HI" },

  // Idaho (MT)
  "208": { state: "ID", stateName: "Idaho", tz: "MT" },
  "986": { state: "ID", stateName: "Idaho", tz: "MT" },

  // Illinois (CT)
  "217": { state: "IL", stateName: "Illinois", tz: "CT" },
  "224": { state: "IL", stateName: "Illinois", tz: "CT" },
  "309": { state: "IL", stateName: "Illinois", tz: "CT" },
  "312": { state: "IL", stateName: "Illinois", tz: "CT" },
  "331": { state: "IL", stateName: "Illinois", tz: "CT" },
  "618": { state: "IL", stateName: "Illinois", tz: "CT" },
  "630": { state: "IL", stateName: "Illinois", tz: "CT" },
  "708": { state: "IL", stateName: "Illinois", tz: "CT" },
  "773": { state: "IL", stateName: "Illinois", tz: "CT" },
  "779": { state: "IL", stateName: "Illinois", tz: "CT" },
  "815": { state: "IL", stateName: "Illinois", tz: "CT" },
  "847": { state: "IL", stateName: "Illinois", tz: "CT" },
  "872": { state: "IL", stateName: "Illinois", tz: "CT" },

  // Indiana (mostly ET)
  "219": { state: "IN", stateName: "Indiana", tz: "CT" },
  "260": { state: "IN", stateName: "Indiana", tz: "ET" },
  "317": { state: "IN", stateName: "Indiana", tz: "ET" },
  "463": { state: "IN", stateName: "Indiana", tz: "ET" },
  "574": { state: "IN", stateName: "Indiana", tz: "ET" },
  "765": { state: "IN", stateName: "Indiana", tz: "ET" },
  "812": { state: "IN", stateName: "Indiana", tz: "ET" },
  "930": { state: "IN", stateName: "Indiana", tz: "ET" },

  // Iowa (CT)
  "319": { state: "IA", stateName: "Iowa", tz: "CT" },
  "515": { state: "IA", stateName: "Iowa", tz: "CT" },
  "563": { state: "IA", stateName: "Iowa", tz: "CT" },
  "641": { state: "IA", stateName: "Iowa", tz: "CT" },
  "712": { state: "IA", stateName: "Iowa", tz: "CT" },

  // Kansas (CT)
  "316": { state: "KS", stateName: "Kansas", tz: "CT" },
  "620": { state: "KS", stateName: "Kansas", tz: "CT" },
  "785": { state: "KS", stateName: "Kansas", tz: "CT" },
  "913": { state: "KS", stateName: "Kansas", tz: "CT" },

  // Kentucky (mostly ET)
  "270": { state: "KY", stateName: "Kentucky", tz: "CT" },
  "364": { state: "KY", stateName: "Kentucky", tz: "CT" },
  "502": { state: "KY", stateName: "Kentucky", tz: "ET" },
  "606": { state: "KY", stateName: "Kentucky", tz: "ET" },
  "859": { state: "KY", stateName: "Kentucky", tz: "ET" },

  // Louisiana (CT)
  "225": { state: "LA", stateName: "Louisiana", tz: "CT" },
  "318": { state: "LA", stateName: "Louisiana", tz: "CT" },
  "337": { state: "LA", stateName: "Louisiana", tz: "CT" },
  "504": { state: "LA", stateName: "Louisiana", tz: "CT" },
  "985": { state: "LA", stateName: "Louisiana", tz: "CT" },

  // Maine (ET)
  "207": { state: "ME", stateName: "Maine", tz: "ET" },

  // Maryland (ET)
  "240": { state: "MD", stateName: "Maryland", tz: "ET" },
  "301": { state: "MD", stateName: "Maryland", tz: "ET" },
  "410": { state: "MD", stateName: "Maryland", tz: "ET" },
  "443": { state: "MD", stateName: "Maryland", tz: "ET" },
  "667": { state: "MD", stateName: "Maryland", tz: "ET" },

  // Massachusetts (ET)
  "339": { state: "MA", stateName: "Massachusetts", tz: "ET" },
  "351": { state: "MA", stateName: "Massachusetts", tz: "ET" },
  "413": { state: "MA", stateName: "Massachusetts", tz: "ET" },
  "508": { state: "MA", stateName: "Massachusetts", tz: "ET" },
  "617": { state: "MA", stateName: "Massachusetts", tz: "ET" },
  "774": { state: "MA", stateName: "Massachusetts", tz: "ET" },
  "781": { state: "MA", stateName: "Massachusetts", tz: "ET" },
  "857": { state: "MA", stateName: "Massachusetts", tz: "ET" },
  "978": { state: "MA", stateName: "Massachusetts", tz: "ET" },

  // Michigan (ET)
  "231": { state: "MI", stateName: "Michigan", tz: "ET" },
  "248": { state: "MI", stateName: "Michigan", tz: "ET" },
  "269": { state: "MI", stateName: "Michigan", tz: "ET" },
  "313": { state: "MI", stateName: "Michigan", tz: "ET" },
  "517": { state: "MI", stateName: "Michigan", tz: "ET" },
  "586": { state: "MI", stateName: "Michigan", tz: "ET" },
  "616": { state: "MI", stateName: "Michigan", tz: "ET" },
  "734": { state: "MI", stateName: "Michigan", tz: "ET" },
  "810": { state: "MI", stateName: "Michigan", tz: "ET" },
  "906": { state: "MI", stateName: "Michigan", tz: "ET" },
  "947": { state: "MI", stateName: "Michigan", tz: "ET" },
  "989": { state: "MI", stateName: "Michigan", tz: "ET" },

  // Minnesota (CT)
  "218": { state: "MN", stateName: "Minnesota", tz: "CT" },
  "320": { state: "MN", stateName: "Minnesota", tz: "CT" },
  "507": { state: "MN", stateName: "Minnesota", tz: "CT" },
  "612": { state: "MN", stateName: "Minnesota", tz: "CT" },
  "651": { state: "MN", stateName: "Minnesota", tz: "CT" },
  "763": { state: "MN", stateName: "Minnesota", tz: "CT" },
  "952": { state: "MN", stateName: "Minnesota", tz: "CT" },

  // Mississippi (CT)
  "601": { state: "MS", stateName: "Mississippi", tz: "CT" },
  "662": { state: "MS", stateName: "Mississippi", tz: "CT" },
  "769": { state: "MS", stateName: "Mississippi", tz: "CT" },

  // Missouri (CT)
  "314": { state: "MO", stateName: "Missouri", tz: "CT" },
  "417": { state: "MO", stateName: "Missouri", tz: "CT" },
  "573": { state: "MO", stateName: "Missouri", tz: "CT" },
  "636": { state: "MO", stateName: "Missouri", tz: "CT" },
  "660": { state: "MO", stateName: "Missouri", tz: "CT" },
  "816": { state: "MO", stateName: "Missouri", tz: "CT" },

  // Montana (MT)
  "406": { state: "MT", stateName: "Montana", tz: "MT" },

  // Nebraska (CT)
  "308": { state: "NE", stateName: "Nebraska", tz: "CT" },
  "402": { state: "NE", stateName: "Nebraska", tz: "CT" },
  "531": { state: "NE", stateName: "Nebraska", tz: "CT" },

  // Nevada (PT)
  "702": { state: "NV", stateName: "Nevada", tz: "PT" },
  "725": { state: "NV", stateName: "Nevada", tz: "PT" },
  "775": { state: "NV", stateName: "Nevada", tz: "PT" },

  // New Hampshire (ET)
  "603": { state: "NH", stateName: "New Hampshire", tz: "ET" },

  // New Jersey (ET)
  "201": { state: "NJ", stateName: "New Jersey", tz: "ET" },
  "551": { state: "NJ", stateName: "New Jersey", tz: "ET" },
  "609": { state: "NJ", stateName: "New Jersey", tz: "ET" },
  "640": { state: "NJ", stateName: "New Jersey", tz: "ET" },
  "732": { state: "NJ", stateName: "New Jersey", tz: "ET" },
  "848": { state: "NJ", stateName: "New Jersey", tz: "ET" },
  "856": { state: "NJ", stateName: "New Jersey", tz: "ET" },
  "862": { state: "NJ", stateName: "New Jersey", tz: "ET" },
  "908": { state: "NJ", stateName: "New Jersey", tz: "ET" },
  "973": { state: "NJ", stateName: "New Jersey", tz: "ET" },

  // New Mexico (MT)
  "505": { state: "NM", stateName: "New Mexico", tz: "MT" },
  "575": { state: "NM", stateName: "New Mexico", tz: "MT" },

  // New York (ET)
  "212": { state: "NY", stateName: "New York", tz: "ET" },
  "315": { state: "NY", stateName: "New York", tz: "ET" },
  "347": { state: "NY", stateName: "New York", tz: "ET" },
  "516": { state: "NY", stateName: "New York", tz: "ET" },
  "518": { state: "NY", stateName: "New York", tz: "ET" },
  "585": { state: "NY", stateName: "New York", tz: "ET" },
  "607": { state: "NY", stateName: "New York", tz: "ET" },
  "631": { state: "NY", stateName: "New York", tz: "ET" },
  "716": { state: "NY", stateName: "New York", tz: "ET" },
  "718": { state: "NY", stateName: "New York", tz: "ET" },
  "845": { state: "NY", stateName: "New York", tz: "ET" },
  "914": { state: "NY", stateName: "New York", tz: "ET" },
  "917": { state: "NY", stateName: "New York", tz: "ET" },
  "929": { state: "NY", stateName: "New York", tz: "ET" },
  "934": { state: "NY", stateName: "New York", tz: "ET" },

  // North Carolina (ET)
  "252": { state: "NC", stateName: "North Carolina", tz: "ET" },
  "336": { state: "NC", stateName: "North Carolina", tz: "ET" },
  "704": { state: "NC", stateName: "North Carolina", tz: "ET" },
  "828": { state: "NC", stateName: "North Carolina", tz: "ET" },
  "910": { state: "NC", stateName: "North Carolina", tz: "ET" },
  "919": { state: "NC", stateName: "North Carolina", tz: "ET" },
  "980": { state: "NC", stateName: "North Carolina", tz: "ET" },
  "984": { state: "NC", stateName: "North Carolina", tz: "ET" },

  // North Dakota (CT)
  "701": { state: "ND", stateName: "North Dakota", tz: "CT" },

  // Ohio (ET)
  "216": { state: "OH", stateName: "Ohio", tz: "ET" },
  "220": { state: "OH", stateName: "Ohio", tz: "ET" },
  "234": { state: "OH", stateName: "Ohio", tz: "ET" },
  "330": { state: "OH", stateName: "Ohio", tz: "ET" },
  "380": { state: "OH", stateName: "Ohio", tz: "ET" },
  "419": { state: "OH", stateName: "Ohio", tz: "ET" },
  "440": { state: "OH", stateName: "Ohio", tz: "ET" },
  "513": { state: "OH", stateName: "Ohio", tz: "ET" },
  "567": { state: "OH", stateName: "Ohio", tz: "ET" },
  "614": { state: "OH", stateName: "Ohio", tz: "ET" },
  "740": { state: "OH", stateName: "Ohio", tz: "ET" },
  "937": { state: "OH", stateName: "Ohio", tz: "ET" },

  // Oklahoma (CT)
  "405": { state: "OK", stateName: "Oklahoma", tz: "CT" },
  "539": { state: "OK", stateName: "Oklahoma", tz: "CT" },
  "580": { state: "OK", stateName: "Oklahoma", tz: "CT" },
  "918": { state: "OK", stateName: "Oklahoma", tz: "CT" },

  // Oregon (PT)
  "458": { state: "OR", stateName: "Oregon", tz: "PT" },
  "503": { state: "OR", stateName: "Oregon", tz: "PT" },
  "541": { state: "OR", stateName: "Oregon", tz: "PT" },
  "971": { state: "OR", stateName: "Oregon", tz: "PT" },

  // Pennsylvania (ET)
  "215": { state: "PA", stateName: "Pennsylvania", tz: "ET" },
  "267": { state: "PA", stateName: "Pennsylvania", tz: "ET" },
  "272": { state: "PA", stateName: "Pennsylvania", tz: "ET" },
  "412": { state: "PA", stateName: "Pennsylvania", tz: "ET" },
  "484": { state: "PA", stateName: "Pennsylvania", tz: "ET" },
  "570": { state: "PA", stateName: "Pennsylvania", tz: "ET" },
  "610": { state: "PA", stateName: "Pennsylvania", tz: "ET" },
  "717": { state: "PA", stateName: "Pennsylvania", tz: "ET" },
  "724": { state: "PA", stateName: "Pennsylvania", tz: "ET" },
  "814": { state: "PA", stateName: "Pennsylvania", tz: "ET" },
  "878": { state: "PA", stateName: "Pennsylvania", tz: "ET" },

  // Rhode Island (ET)
  "401": { state: "RI", stateName: "Rhode Island", tz: "ET" },

  // South Carolina (ET)
  "803": { state: "SC", stateName: "South Carolina", tz: "ET" },
  "843": { state: "SC", stateName: "South Carolina", tz: "ET" },
  "854": { state: "SC", stateName: "South Carolina", tz: "ET" },
  "864": { state: "SC", stateName: "South Carolina", tz: "ET" },

  // South Dakota (CT)
  "605": { state: "SD", stateName: "South Dakota", tz: "CT" },

  // Tennessee (mostly CT, east is ET)
  "423": { state: "TN", stateName: "Tennessee", tz: "ET" },
  "615": { state: "TN", stateName: "Tennessee", tz: "CT" },
  "629": { state: "TN", stateName: "Tennessee", tz: "CT" },
  "731": { state: "TN", stateName: "Tennessee", tz: "CT" },
  "865": { state: "TN", stateName: "Tennessee", tz: "ET" },
  "901": { state: "TN", stateName: "Tennessee", tz: "CT" },
  "931": { state: "TN", stateName: "Tennessee", tz: "CT" },

  // Texas (mostly CT, El Paso is MT)
  "210": { state: "TX", stateName: "Texas", tz: "CT" },
  "214": { state: "TX", stateName: "Texas", tz: "CT" },
  "254": { state: "TX", stateName: "Texas", tz: "CT" },
  "281": { state: "TX", stateName: "Texas", tz: "CT" },
  "325": { state: "TX", stateName: "Texas", tz: "CT" },
  "346": { state: "TX", stateName: "Texas", tz: "CT" },
  "361": { state: "TX", stateName: "Texas", tz: "CT" },
  "409": { state: "TX", stateName: "Texas", tz: "CT" },
  "430": { state: "TX", stateName: "Texas", tz: "CT" },
  "432": { state: "TX", stateName: "Texas", tz: "CT" },
  "469": { state: "TX", stateName: "Texas", tz: "CT" },
  "512": { state: "TX", stateName: "Texas", tz: "CT" },
  "713": { state: "TX", stateName: "Texas", tz: "CT" },
  "726": { state: "TX", stateName: "Texas", tz: "CT" },
  "737": { state: "TX", stateName: "Texas", tz: "CT" },
  "806": { state: "TX", stateName: "Texas", tz: "CT" },
  "817": { state: "TX", stateName: "Texas", tz: "CT" },
  "830": { state: "TX", stateName: "Texas", tz: "CT" },
  "832": { state: "TX", stateName: "Texas", tz: "CT" },
  "903": { state: "TX", stateName: "Texas", tz: "CT" },
  "915": { state: "TX", stateName: "Texas", tz: "MT" },
  "936": { state: "TX", stateName: "Texas", tz: "CT" },
  "940": { state: "TX", stateName: "Texas", tz: "CT" },
  "956": { state: "TX", stateName: "Texas", tz: "CT" },
  "972": { state: "TX", stateName: "Texas", tz: "CT" },
  "979": { state: "TX", stateName: "Texas", tz: "CT" },

  // Utah (MT)
  "385": { state: "UT", stateName: "Utah", tz: "MT" },
  "435": { state: "UT", stateName: "Utah", tz: "MT" },
  "801": { state: "UT", stateName: "Utah", tz: "MT" },

  // Vermont (ET)
  "802": { state: "VT", stateName: "Vermont", tz: "ET" },

  // Virginia (ET)
  "276": { state: "VA", stateName: "Virginia", tz: "ET" },
  "434": { state: "VA", stateName: "Virginia", tz: "ET" },
  "540": { state: "VA", stateName: "Virginia", tz: "ET" },
  "571": { state: "VA", stateName: "Virginia", tz: "ET" },
  "703": { state: "VA", stateName: "Virginia", tz: "ET" },
  "757": { state: "VA", stateName: "Virginia", tz: "ET" },
  "804": { state: "VA", stateName: "Virginia", tz: "ET" },

  // Washington (PT)
  "206": { state: "WA", stateName: "Washington", tz: "PT" },
  "253": { state: "WA", stateName: "Washington", tz: "PT" },
  "360": { state: "WA", stateName: "Washington", tz: "PT" },
  "425": { state: "WA", stateName: "Washington", tz: "PT" },
  "509": { state: "WA", stateName: "Washington", tz: "PT" },
  "564": { state: "WA", stateName: "Washington", tz: "PT" },

  // West Virginia (ET)
  "304": { state: "WV", stateName: "West Virginia", tz: "ET" },
  "681": { state: "WV", stateName: "West Virginia", tz: "ET" },

  // Wisconsin (CT)
  "262": { state: "WI", stateName: "Wisconsin", tz: "CT" },
  "414": { state: "WI", stateName: "Wisconsin", tz: "CT" },
  "534": { state: "WI", stateName: "Wisconsin", tz: "CT" },
  "608": { state: "WI", stateName: "Wisconsin", tz: "CT" },
  "715": { state: "WI", stateName: "Wisconsin", tz: "CT" },
  "920": { state: "WI", stateName: "Wisconsin", tz: "CT" },

  // Wyoming (MT)
  "307": { state: "WY", stateName: "Wyoming", tz: "MT" },
};

/** Extracts 3-digit US area code from any formatted phone string */
export function extractAreaCode(phone: string): string {
  const digits = phone.replace(/\D/g, "");
  if (digits.length === 11 && digits.startsWith("1")) {
    return digits.slice(1, 4);
  }
  if (digits.length >= 10) {
    return digits.slice(0, 3);
  }
  return digits.slice(0, 3);
}

/** Looks up state & timezone from 3-digit area code with safe fallbacks */
export function lookupAreaCode(areaCode: string): {
  state: string;
  stateName: string;
  tz: USTimezoneCode;
  tzIdentifier: string;
} {
  const found = AREA_CODE_MAP[areaCode];
  if (found) {
    return {
      ...found,
      tzIdentifier: US_TIMEZONES[found.tz].tzIdentifier,
    };
  }
  return {
    state: "US",
    stateName: "United States",
    tz: "ET",
    tzIdentifier: "America/New_York",
  };
}

/**
 * Checks if a given hour/minute is within the Golden Calling Windows:
 * Peak 1: 08:45 AM – 10:15 AM
 * Peak 2: 04:15 PM – 06:30 PM (16:15 – 18:30)
 */
export function checkIsGoldenWindow(
  hour: number,
  minute: number,
): { isGolden: boolean; peakWindow?: string } {
  const timeInMinutes = hour * 60 + minute;
  // Morning Peak: 8:45 AM (525m) to 10:15 AM (615m)
  if (timeInMinutes >= 525 && timeInMinutes <= 615) {
    return { isGolden: true, peakWindow: "Morning Peak (8:45 AM – 10:15 AM)" };
  }
  // Afternoon Peak: 4:15 PM (975m) to 6:30 PM (1110m)
  if (timeInMinutes >= 975 && timeInMinutes <= 1110) {
    return { isGolden: true, peakWindow: "Evening Peak (4:15 PM – 6:30 PM)" };
  }
  return { isGolden: false };
}

/**
 * TCPA Compliance & Golden Window Checker:
 * Determines if recipient is inside the allowed 08:00 AM – 08:00 PM local calling window,
 * and whether they are in a high-conversion Golden Calling Window.
 */
export function isAreaCodeInCallingWindow(
  phone: string,
  now = new Date(),
): {
  allowed: boolean;
  timezone: string;
  timezoneCode: USTimezoneCode;
  localTime: string;
  localHour: number;
  localMinute: number;
  dayOfWeek: number;
  state: string;
  stateName: string;
  reason?: string | undefined;
  isGolden: boolean;
  peakWindow?: string | undefined;
} {
  const areaCode = extractAreaCode(phone);
  const location = lookupAreaCode(areaCode);

  try {
    const formatter = new Intl.DateTimeFormat("en-US", {
      timeZone: location.tzIdentifier,
      hour: "numeric",
      minute: "numeric",
      hour12: false,
      weekday: "narrow",
    });

    const parts = formatter.formatToParts(now);
    let hour = 12;
    let minute = 0;
    for (const part of parts) {
      if (part.type === "hour") hour = parseInt(part.value, 10);
      if (part.type === "minute") minute = parseInt(part.value, 10);
    }

    const dayFormatter = new Intl.DateTimeFormat("en-US", {
      timeZone: location.tzIdentifier,
      weekday: "short",
    });
    const dayStr = dayFormatter.format(now);
    const dayMap: Record<string, number> = {
      Sun: 0,
      Mon: 1,
      Tue: 2,
      Wed: 3,
      Thu: 4,
      Fri: 5,
      Sat: 6,
    };
    const dayOfWeek = dayMap[dayStr] ?? now.getDay();

    const displayTimeFormatter = new Intl.DateTimeFormat("en-US", {
      timeZone: location.tzIdentifier,
      hour: "numeric",
      minute: "2-digit",
      hour12: true,
    });
    const localTime = displayTimeFormatter.format(now);

    const goldenCheck = checkIsGoldenWindow(hour, minute);

    if (dayOfWeek === 0) {
      return {
        allowed: false,
        timezone: US_TIMEZONES[location.tz].name,
        timezoneCode: location.tz,
        localTime,
        localHour: hour,
        localMinute: minute,
        dayOfWeek,
        state: location.state,
        stateName: location.stateName,
        reason: `Sunday calling strictly prohibited under TCPA (${localTime} ${location.tz})`,
        isGolden: false,
      };
    }

    const localMinutes = hour * 60 + minute;
    const openingMinutes = operationalWindow.startHour * 60 + operationalWindow.startMinute;
    const closingMinutes = operationalWindow.endHour * 60 + operationalWindow.endMinute;

    if (localMinutes < openingMinutes) {
      return {
        allowed: false,
        timezone: US_TIMEZONES[location.tz].name,
        timezoneCode: location.tz,
        localTime,
        localHour: hour,
        localMinute: minute,
        dayOfWeek,
        state: location.state,
        stateName: location.stateName,
        reason: `Too early: ${localTime} ${location.tz} (calling opens at 8:00 AM local)`,
        isGolden: false,
      };
    }

    if (localMinutes >= closingMinutes) {
      return {
        allowed: false,
        timezone: US_TIMEZONES[location.tz].name,
        timezoneCode: location.tz,
        localTime,
        localHour: hour,
        localMinute: minute,
        dayOfWeek,
        state: location.state,
        stateName: location.stateName,
        reason: `Too late: ${localTime} ${location.tz} (calling closes at 8:00 PM local)`,
        isGolden: false,
      };
    }

    return {
      allowed: true,
      timezone: US_TIMEZONES[location.tz].name,
      timezoneCode: location.tz,
      localTime,
      localHour: hour,
      localMinute: minute,
      dayOfWeek,
      state: location.state,
      stateName: location.stateName,
      isGolden: goldenCheck.isGolden,
      peakWindow: goldenCheck.peakWindow,
    };
  } catch {
    const h = now.getHours();
    const localMinutes = h * 60;
    const allowed =
      localMinutes >= operationalWindow.startHour * 60 + operationalWindow.startMinute &&
      localMinutes < operationalWindow.endHour * 60 + operationalWindow.endMinute &&
      now.getDay() !== 0;
    const goldenCheck = checkIsGoldenWindow(h, 0);
    return {
      allowed,
      timezone: US_TIMEZONES.ET.name,
      timezoneCode: "ET",
      localTime: `${h}:00`,
      localHour: h,
      localMinute: 0,
      dayOfWeek: now.getDay(),
      state: location.state,
      stateName: location.stateName,
      reason: allowed ? undefined : "Outside calling window",
      isGolden: goldenCheck.isGolden,
      peakWindow: goldenCheck.peakWindow,
    };
  }
}

export interface WaveZoneStatus {
  code: USTimezoneCode;
  name: string;
  tzIdentifier: string;
  localTime: string;
  isOpen: boolean;
  isGolden: boolean;
  peakWindow?: string | undefined;
  reason?: string | undefined;
  activeHours: string;
}

export function getWaveDialingStatus(now = new Date()): WaveZoneStatus[] {
  const codes: USTimezoneCode[] = ["ET", "CT", "MT", "PT", "AK", "HI"];
  return codes.map((code) => {
    const tzInfo = US_TIMEZONES[code];
    const dummyPhone =
      Object.keys(AREA_CODE_MAP).find((ac) => AREA_CODE_MAP[ac]?.tz === code) ?? "212";
    const check = isAreaCodeInCallingWindow(dummyPhone, now);
    return {
      code,
      name: tzInfo.name,
      tzIdentifier: tzInfo.tzIdentifier,
      localTime: check.localTime,
      isOpen: check.allowed,
      isGolden: check.isGolden,
      peakWindow: check.peakWindow,
      reason: check.reason,
      activeHours: `${operationalWindow.startHour.toString().padStart(2, "0")}:${operationalWindow.startMinute.toString().padStart(2, "0")}–${operationalWindow.endHour.toString().padStart(2, "0")}:${operationalWindow.endMinute.toString().padStart(2, "0")}`,
    };
  });
}

/** Local call window check for system-level controls (Mon–Sat, 08:00–19:59 local). */
export function isWithinCallWindow(d: Date): boolean {
  const day = d.getDay(); // 0 = Sunday
  if (day === 0) return false;
  const localMinutes = d.getHours() * 60 + d.getMinutes();
  return (
    localMinutes >= operationalWindow.startHour * 60 + operationalWindow.startMinute &&
    localMinutes < operationalWindow.endHour * 60 + operationalWindow.endMinute
  );
}

/** Moves a date forward to the next allowed calling moment (Mon–Sat, 8:00 AM). */
export function nextAllowedTime(d: Date): Date {
  const r = new Date(d);
  for (let i = 0; i < 14 && !isWithinCallWindow(r); i++) {
    if (
      r.getDay() !== 0 &&
      r.getHours() * 60 + r.getMinutes() <
        operationalWindow.startHour * 60 + operationalWindow.startMinute
    ) {
      r.setHours(operationalWindow.startHour, operationalWindow.startMinute, 0, 0);
    } else {
      r.setDate(r.getDate() + 1);
      r.setHours(operationalWindow.startHour, operationalWindow.startMinute, 0, 0);
    }
  }
  return r;
}

export function nextVoice(v: VoiceId): VoiceId {
  return VOICE_ROTATION[(VOICE_ROTATION.indexOf(v) + 1) % VOICE_ROTATION.length] ?? "james";
}

export interface NextStep {
  closed: boolean;
  voice: VoiceId;
  nextCallAt: Date | null;
  sendLink: boolean;
}

export const STATE_TIMEZONE_MAP: Record<string, USTimezoneCode> = {
  CT: "ET",
  DE: "ET",
  DC: "ET",
  FL: "ET",
  GA: "ET",
  IN: "ET",
  KY: "ET",
  ME: "ET",
  MD: "ET",
  MA: "ET",
  MI: "ET",
  NH: "ET",
  NJ: "ET",
  NY: "ET",
  NC: "ET",
  OH: "ET",
  PA: "ET",
  RI: "ET",
  SC: "ET",
  VT: "ET",
  VA: "ET",
  WV: "ET",
  AL: "CT",
  AR: "CT",
  IL: "CT",
  IA: "CT",
  KS: "CT",
  LA: "CT",
  MN: "CT",
  MS: "CT",
  MO: "CT",
  NE: "CT",
  ND: "CT",
  OK: "CT",
  SD: "CT",
  TN: "CT",
  TX: "CT",
  WI: "CT",
  AZ: "MT",
  CO: "MT",
  ID: "MT",
  MT: "MT",
  NM: "MT",
  UT: "MT",
  WY: "MT",
  CA: "PT",
  NV: "PT",
  OR: "PT",
  WA: "PT",
  AK: "AK",
  HI: "HI",
};

export function getAgencyCallingWindowStatus(
  states: string[],
  now = new Date(),
): {
  anyOpen: boolean;
  isSunday: boolean;
  activeStates: string[];
  closedStates: string[];
  zoneStatuses: WaveZoneStatus[];
  summaryText: string;
} {
  const wave = getWaveDialingStatus(now);
  const normalized = states
    .map((s) => s.trim().toUpperCase())
    .filter((s) => s in STATE_TIMEZONE_MAP);
  const targetStates = normalized.length > 0 ? normalized : ["TX", "FL", "NY", "CA"];
  const activeStates: string[] = [];
  const closedStates: string[] = [];

  for (const st of targetStates) {
    const code = STATE_TIMEZONE_MAP[st] ?? "ET";
    const zone = wave.find((z) => z.code === code);
    if (zone?.isOpen) activeStates.push(st);
    else closedStates.push(st);
  }

  const relevantZones = new Set(targetStates.map((st) => STATE_TIMEZONE_MAP[st] ?? "ET"));
  const zoneStatuses = wave.filter((z) => relevantZones.has(z.code));
  const isSunday = zoneStatuses.some((z) => (z.reason ?? "").includes("Sunday"));
  const anyOpen = activeStates.length > 0;
  const summaryText = anyOpen
    ? "Calling Active (Within 8 AM – 8 PM Window in your states)"
    : isSunday
      ? "Calling Paused (Sunday Calling Strictly Closed)"
      : "Calling Paused (Outside Legal Calling Hours)";

  return { anyOpen, isSunday, activeStates, closedStates, zoneStatuses, summaryText };
}

export function getStateDialingStatus(
  stateCode: string,
  now = new Date(),
): {
  state: string;
  timezone: USTimezoneCode;
  localTime: string;
  isOpen: boolean;
  isGolden: boolean;
  reason?: string | undefined;
} {
  const normalized = stateCode.trim().toUpperCase();
  const tz = STATE_TIMEZONE_MAP[normalized] ?? "ET";
  const sampleAreaCode =
    Object.keys(AREA_CODE_MAP).find((ac) => AREA_CODE_MAP[ac]?.state === normalized) ??
    Object.keys(AREA_CODE_MAP).find((ac) => AREA_CODE_MAP[ac]?.tz === tz) ??
    "212";
  const check = isAreaCodeInCallingWindow(sampleAreaCode, now);
  return {
    state: normalized || "US",
    timezone: check.timezoneCode,
    localTime: check.localTime,
    isOpen: check.allowed,
    isGolden: check.isGolden,
    reason: check.reason,
  };
}

export function planNextStep(outcome: Outcome, voice: VoiceId, at: Date, rejectDays = 7): NextStep {
  if (outcome === "interested") return { closed: true, voice, nextCallAt: null, sendLink: true };
  const next = new Date(at);
  if (outcome === "no_answer" || outcome === "voicemail") {
    next.setHours(next.getHours() + 24);
    return { closed: false, voice, nextCallAt: nextAllowedTime(next), sendLink: false };
  }
  next.setDate(next.getDate() + rejectDays);
  return {
    closed: false,
    voice: nextVoice(voice),
    nextCallAt: nextAllowedTime(next),
    sendLink: false,
  };
}
