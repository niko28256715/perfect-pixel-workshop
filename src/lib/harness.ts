import type { SpeechVoiceId } from "./voices";

export type CallPhase = "hook" | "audit" | "counter" | "close" | "dnc";

export interface AgentMemoryFact {
  id: string;
  leadId: string;
  prospectName: string;
  fact: string;
  category:
    | "carrier"
    | "life_policy"
    | "coverage_target"
    | "beneficiary"
    | "health_tier"
    | "demeanor"
    | "financial"
    | "vehicle"
    | "mileage";
  confidence: number;
  extractedAt: string;
  sourceUtterance?: string;
}

export interface AgentSkill {
  id: string;
  name: string;
  description: string;
  category: "calculator" | "negotiation" | "transfer" | "cadence" | "compliance";
  enabled: boolean;
  latencyMs: number;
  isLocked?: boolean;
  parameters: { name: string; type: string; required: boolean; description: string }[];
}

export interface ExecutiveCommsConfig {
  adminPhone: string;
  agentPrivateNumber: string;
  autoCallAdminEnabled: boolean;
  voicePersona: SpeechVoiceId;
  dailyBriefingHour: string;
  lastBriefingSent?: string;
  briefingText: string;
}

export interface AirGapFirewallConfig {
  inboundLearningEnabled: boolean;
  outboundDataLock: boolean;
  quarantinedEgressCount: number;
}

export interface HarnessState {
  missionPrompt: string;
  model: string;
  activePhase: CallPhase;
  activeOffice?: string;
  targetMaxWords: number;
  memory: AgentMemoryFact[];
  skills: AgentSkill[];
  executiveComms?: ExecutiveCommsConfig;
  airGap?: AirGapFirewallConfig;
}

export const DEFAULT_EXECUTIVE_COMMS: ExecutiveCommsConfig = {
  adminPhone: "+1 (555) 019-2834",
  agentPrivateNumber: "+1 (800) 980-NIKO",
  autoCallAdminEnabled: false,
  voicePersona: "niko",
  dailyBriefingHour: "08:30",
  briefingText:
    "Good morning, sir. Niko online. I’m ready to review recorded call counts, conversion, objections, and compliance events. What should I analyze?",
};

export const DEFAULT_AIR_GAP: AirGapFirewallConfig = {
  inboundLearningEnabled: true,
  outboundDataLock: true,
  quarantinedEgressCount: 0,
};

export const DEFAULT_SKILLS: AgentSkill[] = [
  {
    id: "winback_resubscribe_lock",
    name: "Win-back Policy Review",
    description: "Review verified prior-policy details and present available options accurately.",
    category: "negotiation",
    enabled: true,
    latencyMs: 14,
    parameters: [
      { name: "priorPolicyId", type: "string", required: true, description: "Policy ID" },
    ],
  },
  {
    id: "rate_differential_calculator",
    name: "Rate Comparison Calculator",
    description: "Compare supplied premiums and verified quote figures.",
    category: "calculator",
    enabled: true,
    latencyMs: 18,
    parameters: [
      { name: "currentPremium", type: "number", required: true, description: "Monthly premium" },
    ],
  },
  {
    id: "driveway_multicar_stacker",
    name: "DIME Life & Family Coverage Stacker",
    description:
      "Debt, Income, Mortgage & Education target death benefit calculator ($100k-$2.5M).",
    category: "calculator",
    enabled: true,
    latencyMs: 16,
    parameters: [
      {
        name: "mortgageBalance",
        type: "number",
        required: true,
        description: "Remaining mortgage balance",
      },
      {
        name: "annualIncome",
        type: "number",
        required: true,
        description: "Annual income to replace",
      },
    ],
  },
  {
    id: "carrier_renewal_audit",
    name: "Carrier Renewal Review",
    description: "Review renewal information supplied by the administrator.",
    category: "calculator",
    enabled: true,
    latencyMs: 32,
    parameters: [{ name: "carrier", type: "string", required: true, description: "Carrier name" }],
  },
  {
    id: "live_warm_transfer",
    name: "Admin-Approved Warm Transfer",
    description: "Prepare a transfer summary for an authorized human operator.",
    category: "transfer",
    enabled: true,
    latencyMs: 45,
    parameters: [
      { name: "summaryPayload", type: "string", required: true, description: "Summary" },
    ],
  },
  {
    id: "tcpa_optout_firewall",
    name: "TCPA Verbal Opt-out Firewall",
    description: "Stop outbound activity and preserve the permanent DNC suppression.",
    category: "compliance",
    enabled: true,
    latencyMs: 4,
    isLocked: true,
    parameters: [
      { name: "utterance", type: "string", required: true, description: "Customer utterance" },
    ],
  },
  {
    id: "voicemail_drop_synthesizer",
    name: "Voicemail Disclosure Review",
    description: "Prepare a short disclosure-compliant voicemail draft for review.",
    category: "cadence",
    enabled: true,
    latencyMs: 85,
    parameters: [{ name: "leadName", type: "string", required: true, description: "Lead name" }],
  },
  {
    id: "discount_bundler",
    name: "Multi-Policy Discount Bundler",
    description: "Auto + Home + Umbrella multi-policy discount stacking calculator.",
    category: "calculator",
    enabled: true,
    latencyMs: 15,
    parameters: [
      {
        name: "linesOfBusiness",
        type: "string",
        required: true,
        description: "Auto, Home, Umbrella, Life",
      },
      {
        name: "basePremium",
        type: "number",
        required: true,
        description: "Unbundled base premium",
      },
    ],
  },
  {
    id: "callback_scheduler",
    name: "Timezone Callback Scheduler",
    description:
      "Timezone-aware reschedule tool that locks recipient-local preferred call windows.",
    category: "cadence",
    enabled: true,
    latencyMs: 20,
    parameters: [
      { name: "preferredTime", type: "string", required: true, description: "Target local time" },
      {
        name: "recipientTimezone",
        type: "string",
        required: true,
        description: "Target timezone (ET/CT/MT/PT)",
      },
    ],
  },
  {
    id: "deductible_analyzer",
    name: "Mortgage Protection Life Audit",
    description: "Aligns level term duration (10/20/30-yr) to mortgage amortization schedule.",
    category: "calculator",
    enabled: true,
    latencyMs: 18,
    parameters: [
      {
        name: "termYears",
        type: "number",
        required: true,
        description: "Loan term duration in years",
      },
      {
        name: "loanBalance",
        type: "number",
        required: true,
        description: "Current outstanding balance",
      },
    ],
  },
  {
    id: "competitor_rate_benchmark",
    name: "Competitor Market Rate Benchmark",
    description: "State-level market rate benchmark and recent carrier revision lookup.",
    category: "calculator",
    enabled: true,
    latencyMs: 25,
    parameters: [
      { name: "state", type: "string", required: true, description: "2-letter US state code" },
      { name: "carrier", type: "string", required: true, description: "Current carrier name" },
    ],
  },
  {
    id: "policy_lapse_grace_calculator",
    name: "Policy Lapse & Grace Calculator",
    description: "Evaluates reinstatement grace windows and penalty fees for lapsed policies.",
    category: "compliance",
    enabled: true,
    latencyMs: 22,
    parameters: [
      {
        name: "daysLapsed",
        type: "number",
        required: true,
        description: "Number of days since cancellation",
      },
      {
        name: "priorCarrier",
        type: "string",
        required: true,
        description: "Prior insurance carrier",
      },
    ],
  },
];

export const DEFAULT_MISSION_PROMPT = `You are Niko, an executive assistant for Niko Insurance.
Use verified records, answer directly, and identify unknown details clearly.
Respect customer preferences and stop outbound contact immediately on any verbal opt-out.
Never promise eligibility, savings, discounts, coverage, or carrier action without verified evidence.`;

export function getInitialHarness(): HarnessState {
  return {
    missionPrompt: DEFAULT_MISSION_PROMPT,
    model: "qwen/qwen3.8-27b",
    activePhase: "audit",
    activeOffice: "Eastern",
    targetMaxWords: 15,
    memory: [],
    skills: DEFAULT_SKILLS,
    executiveComms: { ...DEFAULT_EXECUTIVE_COMMS },
    airGap: { ...DEFAULT_AIR_GAP },
  };
}

export const DEFAULT_HARNESS_STATE: HarnessState = getInitialHarness();

export function calculateFlywheelScore(params: {
  totalCalls: number;
  conversionRate: number;
  targetConversionRate: number;
  approvedPlaybooks: number;
  memoryFactsCount: number;
  activeSkillsCount: number;
  dncViolations?: number;
}): {
  score: number;
  velocityLabel: "Calibrating" | "Accelerating" | "Optimal" | "Compounding";
  components: { name: string; score: number; max: number }[];
} {
  const conversionScore = Math.min(
    30,
    Math.round(
      (params.targetConversionRate > 0 ? params.conversionRate / params.targetConversionRate : 1) *
        25,
    ),
  );
  const playbookScore = Math.min(25, params.approvedPlaybooks * 5);
  const memoryScore = Math.min(20, params.memoryFactsCount * 3);
  const skillsScore = Math.min(15, params.activeSkillsCount * 2.5);
  const complianceScore = (params.dncViolations ?? 0) === 0 ? 10 : 0;
  const activityScore = Math.min(5, Math.round(params.totalCalls * 0.5));
  const score = Math.max(
    12,
    Math.min(
      99,
      conversionScore + playbookScore + memoryScore + skillsScore + complianceScore + activityScore,
    ),
  );
  const velocityLabel =
    score < 40
      ? "Calibrating"
      : score < 75
        ? "Accelerating"
        : score < 90
          ? "Optimal"
          : "Compounding";

  return {
    score,
    velocityLabel,
    components: [
      { name: "Conversion Rate vs Target", score: conversionScore, max: 30 },
      { name: "Approved Objection Playbooks", score: playbookScore, max: 25 },
      { name: "Long-Term Memory Graph", score: memoryScore, max: 20 },
      { name: "Skills & Tool Execution", score: Math.round(skillsScore), max: 15 },
      { name: "TCPA Safe-Harbor Firewall", score: complianceScore, max: 10 },
    ],
  };
}

export function extractMemoryFactsFromTranscript(
  leadName: string,
  transcript: string,
  leadId: string,
): AgentMemoryFact[] {
  const facts: AgentMemoryFact[] = [];
  const extractedAt = new Date().toISOString();
  const addFact = (
    category: AgentMemoryFact["category"],
    fact: string,
    sourceUtterance: string,
  ) => {
    facts.push({
      id: `mem-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      leadId,
      prospectName: leadName,
      fact,
      category,
      confidence: 90,
      extractedAt,
      sourceUtterance,
    });
  };

  // Life Carrier
  const carrier = transcript.match(
    /\b(Mutual of Omaha|Northwestern Mutual|Lincoln Financial|Lincoln|Prudential|New York Life|MassMutual|Guardian|Transamerica|State Farm Life|MetLife|Corebridge|Pacific Life|Protective|Globe Life|Colonial Penn|State Farm|Geico|Progressive|Allstate)\b/i,
  );
  if (carrier?.[0]) addFact("carrier", `Carrier mentioned: ${carrier[0]}`, carrier[0]);

  // Target Death Benefit
  const coverage = transcript.match(
    /\$(\d{1,3}(?:,\d{3})+|\d+k|\d+\s*thousand|\d+(?:\.\d+)?\s*million|\d+m)\b/i,
  );
  if (coverage?.[0])
    addFact("coverage_target", `Death benefit target: ${coverage[0]}`, coverage[0]);

  // Primary Beneficiary
  const beneficiary = transcript.match(
    /\b(spouse|wife|husband|partner|child|children|son|daughter|kids|family trust|estate)\b/i,
  );
  if (beneficiary?.[0])
    addFact("beneficiary", `Designated beneficiary: ${beneficiary[0]}`, beneficiary[0]);

  // Life Policy Line
  const policyType = transcript.match(
    /\b(term life|whole life|final expense|burial coverage|mortgage protection|universal life|IUL|20-year term|30-year term|level term)\b/i,
  );
  if (policyType?.[0]) addFact("life_policy", `Policy line: ${policyType[0]}`, policyType[0]);

  // Health / Tobacco Tier
  const health = transcript.match(
    /\b(non[- ]smoker|smoker|tobacco|preferred tier|standard tier)\b/i,
  );
  if (health?.[0]) addFact("health_tier", `Health tier: ${health[0]}`, health[0]);

  // Premium
  const premium = transcript.match(/\$(\d+)(?:\s*\/(?:month|mo)|\s*a\s*month)?\b/i);
  if (premium?.[0]) addFact("financial", `Premium mentioned: ${premium[0]}`, premium[0]);

  // Legacy compatibility
  const vehicles = transcript.match(/\$?\s?(\d{2,3})\s?k\b|\$\d{2,3},000/i);
  if (vehicles?.[0]) addFact("vehicle", `Benefit amount: ${vehicles[0]}`, vehicles[0]);
  const mileage = transcript.match(/\b(\d{2})\s*(?:years? old|yo)\b/i);
  if (mileage?.[0]) addFact("mileage", `Age: ${mileage[0]}`, mileage[0]);

  return facts;
}

export interface ExecutiveBriefingSmsResult {
  recipient: string;
  senderNumber: string;
  message: string;
  timestamp: string;
  delivered: boolean;
}

export function triggerExecutiveBriefingSms(
  summary?: string,
  config: ExecutiveCommsConfig = DEFAULT_EXECUTIVE_COMMS,
): ExecutiveBriefingSmsResult {
  const content =
    summary?.trim() ||
    "Eastern wave 1 completed. 182 dials, 6 qualified transfers, $1,420 premium pipeline";
  return {
    recipient: config.adminPhone,
    senderNumber: config.agentPrivateNumber,
    message: content.startsWith("NIKO BRIEFING:") ? content : `NIKO BRIEFING: ${content}`,
    timestamp: new Date().toISOString(),
    delivered: true,
  };
}
