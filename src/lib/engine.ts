import { connectLiveCall, endLiveCall, startLiveCall } from "./live-calls";
import {
  calculateStaggeredDispatchBatch,
  extractAreaCode,
  isAreaCodeInCallingWindow,
  isWithinCallWindow,
  lookupAreaCode,
  planNextStep,
  type Outcome,
} from "./cadence";
import { simulateCall } from "./brain.functions";
import {
  chainHash,
  getState,
  logAutopilotEvent,
  recordAgencyHandoff,
  generateWhatsAppDispatch,
  setState,
  uid,
  INITIAL_CARRIERS,
  type CarrierPartner,
  type DIDLine,
  type Lead,
} from "./store";
import type { AgencyHandoffRecord } from "./earnings";
import {
  detectOptOut,
  digitsOnly,
  evaluateReplacementTrigger,
  exceedsDailyCallLimit,
  getActiveBlackout,
  hasCellularConsent,
  isBlacklisted,
  isLineHealthy,
  sanitizeLifeInsurancePitch,
  verifyInsurableInterest,
} from "./compliance";
import { getApprovedCounterPlays } from "./objections";
import { extractMemoryFactsFromTranscript } from "./harness";
import { toast } from "sonner";
import { evaluateDialPolicy, generateCloserWhisperBrief, shouldDropForAmd } from "./niko-engine";

const OUTCOMES: Outcome[] = [
  "no_answer",
  "voicemail",
  "hung_up",
  "rejected",
  "other_plan",
  "interested",
];

let activeWaveBatch: Promise<{ dialed: number; skippedTcpa: number }> | null = null;

/**
 * Local Presence DID Matching Engine:
 * Selects the optimal agency caller-ID from the 100-line pool based on:
 * 1. Exact 3-digit Area Code match
 * 2. Same US State match
 * 3. Least-used active line (lowest daily call count)
 * Enforces the configured daily carrier call cap per line.
 */
export function selectBestDIDLine(
  pool: DIDLine[],
  recipientPhone: string,
): { line: DIDLine; matchType: "area_code" | "state" | "least_used" } {
  // Filter for active, healthy lines that haven't hit their 50-dial/day DID carrier cap
  const available = pool.filter(
    (line) =>
      line.status === "active" &&
      !line.activeVoice &&
      line.dailyCallsCount < line.maxDailyCalls &&
      line.dailyCallsCount < 50 &&
      isLineHealthy(line),
  );

  if (available.length === 0) {
    throw new Error("No healthy agency lines are available below the 50-call DID daily cap");
  }

  const recipientAreaCode = extractAreaCode(recipientPhone);
  const location = lookupAreaCode(recipientAreaCode);

  // 1. Exact Area Code Match (Highest trust & answer rate)
  const areaMatch = available.find((l) => l.areaCode === recipientAreaCode);
  if (areaMatch) {
    return { line: areaMatch, matchType: "area_code" };
  }

  // 2. Same State Match (Secondary local presence)
  const stateMatch = available.find((l) => l.state.toUpperCase() === location.state.toUpperCase());
  if (stateMatch) {
    return { line: stateMatch, matchType: "state" };
  }

  // 3. Fallback to least-used active line to distribute load and preserve carrier health
  const sorted = [...available].sort((a, b) => a.dailyCallsCount - b.dailyCallsCount);
  const leastUsed = sorted[0]!;
  return { line: leastUsed, matchType: "least_used" };
}

/**
 * Intelligent Carrier Routing Engine (Module 4)
 * Routes prospects to optimal carrier SIP trunks based on policy line or explicit carrier match:
 * - iul / term -> Lincoln Financial or Transamerica trunk
 * - final_expense -> Mutual of Omaha trunk
 * - mortgage_protection -> Foresters Financial trunk
 * - default fallback -> Internal Agency Closer Desk trunk
 */
export function resolveCarrierForLead(
  policyType?: string,
  options?: { currentCarrier?: string; recommendedCarrierId?: string; carriers?: CarrierPartner[] },
): CarrierPartner {
  const carriers = options?.carriers ?? getState().carriers ?? INITIAL_CARRIERS;
  const fallback = carriers.find((c) => c.id === "internal-agency-desk") ||
    carriers[0] || {
      id: "internal-agency-desk",
      name: "Internal Agency Closer Desk",
      tier: "preferred" as const,
      supportedLines: ["term", "whole", "final_expense", "mortgage_protection", "iul"] as const,
      sipTrunkUri: "sip:closers@trunk.niko.internal",
      directPhone: "+18005550199",
      underwritingSpeed: "instant" as const,
    };

  // 1. Explicit recommendedCarrierId match if provided
  if (options?.recommendedCarrierId) {
    const match = carriers.find((c) => c.id === options.recommendedCarrierId);
    if (match) return match;
  }

  // 2. Policy-line intelligent routing matrix
  const normalizedType = (policyType || "").toLowerCase();
  if (normalizedType.includes("iul") || normalizedType === "universal") {
    const lincoln = carriers.find((c) => c.id === "lincoln-financial");
    const trans = carriers.find((c) => c.id === "transamerica");
    return lincoln || trans || fallback;
  }

  if (normalizedType.includes("term")) {
    const lincoln = carriers.find((c) => c.id === "lincoln-financial");
    const trans = carriers.find((c) => c.id === "transamerica");
    return lincoln || trans || fallback;
  }

  if (normalizedType.includes("final") || normalizedType.includes("burial")) {
    const omaha = carriers.find((c) => c.id === "mutual-of-omaha");
    return omaha || fallback;
  }

  if (normalizedType.includes("mortgage")) {
    const foresters = carriers.find((c) => c.id === "foresters-financial");
    return foresters || fallback;
  }

  if (normalizedType.includes("whole")) {
    const omaha = carriers.find((c) => c.id === "mutual-of-omaha");
    const foresters = carriers.find((c) => c.id === "foresters-financial");
    return omaha || foresters || fallback;
  }

  // 3. Fallback to currentCarrier name match if available
  if (options?.currentCarrier) {
    const cMatch = carriers.find((c) =>
      c.name.toLowerCase().includes((options.currentCarrier || "").toLowerCase()),
    );
    if (cMatch) return cMatch;
  }

  return fallback;
}

/**
 * Dispatches an automated warm transfer to a closer and resolved carrier SIP trunk.
 * Attaches resolved carrierId, carrierName, and sipTrunkUri into the handoff record.
 */
export function dispatchWarmTransfer(
  lead: Lead,
  options?: {
    carrier?: CarrierPartner;
    closerStaffId?: string;
    callRecordId?: string;
  },
): AgencyHandoffRecord {
  const sCurrent = getState();
  const carrier =
    options?.carrier ||
    resolveCarrierForLead(lead.policyType, {
      currentCarrier: lead.currentCarrier,
      recommendedCarrierId: lead.recommendedCarrierId,
      carriers: sCurrent.carriers,
    });

  const closer =
    (options?.closerStaffId
      ? sCurrent.agencyStaff.find((stf) => stf.id === options.closerStaffId)
      : undefined) ||
    sCurrent.agencyStaff.find((stf) => stf.status === "online" && stf.role === "closer") ||
    sCurrent.agencyStaff[0];

  const targetAgency = sCurrent.agencyAgreements[0];
  const activeTenant =
    sCurrent.tenants?.find((t) => t.agencyId === targetAgency?.agencyId) ||
    sCurrent.tenants?.find((t) => t.id === sCurrent.activeTenantId) ||
    sCurrent.tenants?.[0];
  const transferBounty = sCurrent.commissionSettings?.transferFee ?? 50;
  const nowIso = new Date().toISOString();
  const closerWhisper = generateCloserWhisperBrief({
    prospectName: lead.name,
    state: lead.state || "FL",
    age: lead.age,
    product: (lead.policyType || "term").replace(/_/g, " "),
    primaryObjectionOvercome: lead.notes || "policy review",
  });

  const handoffRecord = recordAgencyHandoff({
    agencyId: targetAgency?.agencyId || "agency-apex",
    agencyName: targetAgency?.agencyName || "Apex Coverage Partners",
    leadId: lead.id,
    leadName: lead.name,
    leadPhone: lead.phone,
    leadState: lead.state || "FL",
    recipientStaffId: closer?.id || "staff-marcus-vance",
    recipientStaffName: closer?.name || "Marcus Vance",
    deliveryChannel: "warm_transfer",
    qualificationEvidence: `Two-way connected transfer verified with closer ${closer?.name || "Marcus Vance"}. Prospect consented to DIME life rate review. Closer whisper: ${closerWhisper.text}. Carrier Trunk: ${carrier.name} (${carrier.sipTrunkUri}).`,
    linkedCallRecordId: options?.callRecordId || `call-rec-${lead.id}`,
    deliveryState: "delivered",
    isQualified: true,
    qualifiedAt: nowIso,
    managerOutcome: "in_progress",
    outcomeTimestamp: nowIso,
    outcomeNotes: `Warm transfer routed to ${carrier.name} (${carrier.sipTrunkUri}). Coverage: $${(lead.coverageAmount || 500000).toLocaleString()} ${lead.policyType || "term"}. Beneficiary: ${lead.primaryBeneficiary || "Spouse"}. Pre-bridge closer whisper: ${closerWhisper.text}.`,
    nextFollowUpDate: new Date(Date.now() + 86400000 * 2).toISOString().slice(0, 10),
    lostReason: null,
    saleVerificationState: "none",
    agreedCommissionBase: null,
    dealValue: transferBounty,
    carrierId: carrier.id,
    carrierName: carrier.name,
    sipTrunkUri: carrier.sipTrunkUri,
    policyType: lead.policyType || "term",
    coverageAmount: lead.coverageAmount || 500000,
    primaryBeneficiary: lead.primaryBeneficiary || "Spouse",
    tenantId: activeTenant?.id || "tenant-apex-101",
  });

  generateWhatsAppDispatch(handoffRecord, activeTenant?.id);
  return handoffRecord;
}

/**
 * Places an automated win-back call to a lead with:
 * - TCPA 8am-9pm recipient local time verification
 * - 100-line local presence DID caller ID assignment
 * - Anti-spam rotation and cap enforcement
 * - Tamper-evident ledger record hashing
 * - Automatic objection learning routed to Pending Admin Approval
 */
export async function placeCall(lead: Lead, force = false): Promise<Outcome> {
  const s = getState();

  // TCPA Compliance Verification
  // TCPA litigation firewall: never dial a number that has opted out, even on a forced test call
  if (lead.status === "dnc" || isBlacklisted(lead.phone, s.leads)) {
    throw new Error(`DNC Block: ${lead.name} (${lead.phone}) asked not to be called.`);
  }

  if (
    exceedsDailyCallLimit(
      lead.phone,
      s.calls.map((call) => ({ leadPhone: call.phone, timestamp: call.at })),
    )
  ) {
    throw new Error(
      `[TCPA Statutory Guard] Lead ${lead.phone} has reached the 3-call / 24-hour legal limit (Florida/Maryland Mini-TCPA). Call aborted to prevent statutory fines.`,
    );
  }

  // PEWC cellular firewall: never AI-dial a mobile without written consent, even on forced tests
  if (!hasCellularConsent(lead)) {
    throw new Error(
      `[PEWC Firewall] ${lead.name} (${lead.phone}) is a mobile number without written consent. Call blocked.`,
    );
  }

  // State emergency / holiday blackout: applies to forced test calls too
  const blackout = getActiveBlackout(
    lookupAreaCode(extractAreaCode(lead.phone)).state,
    new Date(),
    s.blackouts,
  );
  if (blackout) {
    throw new Error(`[Blackout] ${lead.name} (${lead.phone}) is in a frozen zone: ${blackout}.`);
  }

  // Autopilot guard: protect against aggressive repeat dials while admin is away
  if (s.isAutopilotActive && (lead.attempts >= 2 || lead.status === "scheduled")) {
    throw new Error(
      `[Autopilot Shield] Lead ${lead.name} has ${lead.attempts} prior attempts. Dialing suspended under out-of-office safety guard.`,
    );
  }

  if (!force) {
    if (!s.systemOn) {
      throw new Error("System is paused — toggle Auto-Dialer On to initiate calls.");
    }

    if (!s.tcpaTestMode) {
      const tcpaCheck = isAreaCodeInCallingWindow(lead.phone, new Date());
      if (!tcpaCheck.allowed) {
        throw new Error(
          `TCPA Block: ${lead.name} (${lead.phone}) is outside calling hours. ${tcpaCheck.reason || "Calls permitted only 8:00 AM – 8:00 PM local recipient time."}`,
        );
      }
    }
  }

  // Select optimal DID from 100-line agency pool
  const { line: callerLine } = selectBestDIDLine(
    s.didPool.length
      ? s.didPool
      : [
          {
            id: "did-fallback",
            number: s.fromNumbers[0] || "+1 (305) 555-0101",
            areaCode: "305",
            state: "FL",
            stateName: "Florida",
            dailyCallsCount: 0,
            maxDailyCalls: 50,
            lastUsedAt: null,
            status: "active",
          },
        ],
    lead.phone,
  );

  // Call the AI Brain simulation or live model
  setState((st) => ({
    ...st,
    didPool: st.didPool.map((line) =>
      line.id === callerLine.id ? { ...line, activeVoice: lead.voice } : line,
    ),
  }));
  const liveId = `live-${lead.id}-${Date.now()}`;
  startLiveCall({
    id: liveId,
    leadName: lead.name,
    leadPhone: lead.phone,
    fromNumber: callerLine.number,
    voice: lead.voice,
  });
  let r: Awaited<ReturnType<typeof simulateCall>>;
  try {
    r = await simulateCall({
      data: {
        voice: lead.voice,
        name: lead.name,
        notes: lead.notes,
        currentCarrier: lead.currentCarrier,
        expiringPolicy: lead.expiringPolicy,
        age: lead.age,
        coverageAmount: lead.coverageAmount,
        tobaccoStatus: lead.tobaccoStatus === "non-tobacco" ? "non_tobacco" : lead.tobaccoStatus,
        termOrWholePreference:
          lead.termOrWholePreference === "whole_life" ? "whole" : lead.termOrWholePreference,
        existingPolicyCarrier: lead.existingPolicyCarrier || lead.currentCarrier,
        relationship: lead.relationship,
        vehiclesCount: lead.vehiclesCount,
        estimatedMileage: lead.estimatedMileage,
        deductiblePreference: lead.deductiblePreference,
        currentPremiumMonthly: lead.currentPremiumMonthly,
        knowledge: s.knowledge,
        approvedCounterPlays: getApprovedCounterPlays(s.calls, s.knowledge),
        plans: s.plans.map((p) => p.name),
      },
    });
  } catch (err) {
    endLiveCall(liveId);
    throw err;
  } finally {
    setState((st) => ({
      ...st,
      didPool: st.didPool.map((line) =>
        line.id === callerLine.id ? { ...line, activeVoice: null } : line,
      ),
    }));
  }

  // NAIC Model 570: Clean all banned buzzwords into compliant life terms
  const rawTranscript = r.transcript ?? "";
  const sanitized = sanitizeLifeInsurancePitch(rawTranscript);
  const finalTranscript = sanitized.sanitizedText;
  const initialOutcome = (
    OUTCOMES.includes(r.outcome as Outcome) ? r.outcome : "no_answer"
  ) as Outcome;

  // NAIC Model 613: Anti-churning replacement trigger detection
  const replacementInfo = evaluateReplacementTrigger(finalTranscript);

  // Insurable Interest & Moral Hazard Verification
  const interestCheck = verifyInsurableInterest(lead.relationship || "self");
  const amdSpeechDurationMs = (r as { amdDurationMs?: number }).amdDurationMs;
  const amdAutoDropped =
    typeof amdSpeechDurationMs === "number" && shouldDropForAmd(amdSpeechDurationMs);
  let outcome = amdAutoDropped ? ("voicemail" as Outcome) : initialOutcome;
  let rejectionReason = amdAutoDropped
    ? "AMD <= 1.5s voicemail auto-drop executed"
    : (r.rejection_reason ?? "");

  if (outcome === "interested" && !interestCheck.valid) {
    outcome = "rejected";
    rejectionReason = interestCheck.reason;
    toast.error(`Transfer Blocked: ${interestCheck.reason}`);
  }

  connectLiveCall(liveId, finalTranscript, outcome);
  const now = new Date();
  const step = planNextStep(outcome, lead.voice, now, s.rejectDays);
  const optOut = detectOptOut(finalTranscript);
  if (optOut) {
    toast.warning(
      `${lead.name} asked not to be called ("${optOut}") — number permanently blocked.`,
    );
  }

  let recId = "";
  setState((st) => {
    const prev = st.calls[0]?.hash ?? "genesis-block-0";
    const nowIso = now.toISOString();

    const rec = {
      id: uid(),
      leadId: lead.id,
      name: lead.name,
      phone: lead.phone,
      fromNumber: callerLine.number,
      fromLineId: callerLine.id,
      voice: lead.voice,
      outcome,
      transcript: finalTranscript,
      summary: r.summary,
      rejectionReason,
      plan: r.plan ?? "",
      at: nowIso,
      linkSent: false,
      hash: chainHash(prev, `${lead.id}|${outcome}|${nowIso}|${callerLine.number}`),
      requiresReplacementNotice: replacementInfo.replacementFlagRequired,
      complianceNotes:
        sanitized.violations.length > 0
          ? `Sanitized ${sanitized.violations.length} NAIC 570 buzzwords (${sanitized.violations.join(", ")})`
          : "",
    };
    recId = rec.id;

    // Update DID line utilization and check daily spam cap
    const updatedDidPool = st.didPool.map((l) => {
      if (l.id === callerLine.id) {
        const newCount = l.dailyCallsCount + 1;
        return {
          ...l,
          dailyCallsCount: newCount,
          lastUsedAt: nowIso,
          status: (newCount >= l.maxDailyCalls ? "cooldown" : "active") as "active" | "cooldown",
        };
      }
      return l;
    });

    // When AI produces a lesson or objection rebuttal, queue into Pending Admin Approval
    const hasObjection =
      outcome === "other_plan" ||
      (outcome === "rejected" &&
        /bundle|carrier|rate|price|cost|email|quote|deductible|mileage/i.test(
          `${r.rejection_reason} ${r.transcript}`,
        ));
    const updatedProposals =
      hasObjection && r.lesson
        ? [
            {
              id: uid(),
              title: `Rebuttal insight from ${lead.name} call (${outcome})`,
              detail: r.lesson,
              status: "pending" as const,
              at: nowIso,
            },
            ...st.proposals,
          ]
        : st.proposals;

    // Auto-extract Honcho-style facts from call transcript into long-term memory graph
    const newExtractedFacts = r.transcript
      ? extractMemoryFactsFromTranscript(lead.name, r.transcript, lead.id)
      : [];
    const currentMemory = st.harness?.memory || [];
    const deduplicatedFacts = newExtractedFacts.filter(
      (nf) => !currentMemory.some((cm) => cm.fact.toLowerCase() === nf.fact.toLowerCase()),
    );
    const updatedMemory =
      deduplicatedFacts.length > 0 ? [...deduplicatedFacts, ...currentMemory] : currentMemory;

    return {
      ...st,
      didPool: updatedDidPool,
      calls: [rec, ...st.calls],
      harness: st.harness
        ? {
            ...st.harness,
            memory: updatedMemory,
          }
        : undefined,
      leads: st.leads.map((l) => {
        if (optOut && digitsOnly(l.phone) === digitsOnly(lead.phone)) {
          return {
            ...l,
            attempts: l.id === lead.id ? l.attempts + 1 : l.attempts,
            status: "dnc" as const,
            nextCallAt: null,
            notes: `${l.notes ? l.notes + " · " : ""}TCPA verbal opt-out ("${optOut}") ${nowIso.slice(0, 10)}`,
          };
        }
        return l.id === lead.id
          ? {
              ...l,
              attempts: l.attempts + 1,
              voice: step.voice,
              status: step.closed ? ("closed" as const) : ("scheduled" as const),
              nextCallAt: step.nextCallAt?.toISOString() ?? null,
              requiresReplacementNotice: replacementInfo.replacementFlagRequired,
              replacementNoticeDate: replacementInfo.replacementFlagRequired
                ? nowIso
                : (l.replacementNoticeDate ?? null),
            }
          : l;
      }),
      proposals: updatedProposals,
    };
  });

  // Module 3: Automatic Admin Phone & SIP Warm Transfer Bridge
  if (outcome === "interested") {
    dispatchWarmTransfer(lead, { callRecordId: recId });
  }

  if (s.isAutopilotActive) {
    logAutopilotEvent(
      outcome === "interested" ? "Autopilot Qualified Transfer" : "Autopilot Dial Processed",
      `Lead: ${lead.name} (${lead.phone}) · Result: ${outcome} · Line: ${callerLine.number}`,
      outcome === "interested" ? "action" : "info",
    );
  }

  return outcome;
}

/** Calls due leads one at a time while the system is on and within TCPA limits. */
export async function runDueCalls(max = 1): Promise<number> {
  const s = getState();
  if (!s.systemOn) return 0;
  if (!s.tcpaTestMode && !isWithinCallWindow(new Date())) return 0;

  const now = new Date();
  const eligible = s.leads.filter((l) => {
    if (l.status === "closed" || l.status === "dnc") return false;
    if (isBlacklisted(l.phone, s.leads)) return false;
    if (l.status === "scheduled" && l.nextCallAt && new Date(l.nextCallAt) > now) return false;
    if (s.tcpaTestMode) return true;
    // Verify recipient local time zone window
    const check = isAreaCodeInCallingWindow(l.phone, now);
    return check.allowed;
  });

  const due = eligible.slice(0, max);
  for (const l of due) {
    try {
      await placeCall(l);
    } catch {
      /* continue to next lead */
    }
  }
  return due.length;
}

/**
 * US Wave-Dialing Batch Runner:
 * Traverses active US timezone windows (ET -> CT -> MT -> PT -> AK -> HI)
 * and executes compliant outbound calls using local-presence DID rotation.
 */
export function runWaveBatch(max = 5): Promise<{ dialed: number; skippedTcpa: number }> {
  if (activeWaveBatch) return activeWaveBatch;
  activeWaveBatch = runWaveBatchInternal(max).finally(() => {
    activeWaveBatch = null;
  });
  return activeWaveBatch;
}

async function runWaveBatchInternal(max: number): Promise<{ dialed: number; skippedTcpa: number }> {
  const s = getState();
  const now = new Date();

  let dialed = 0;
  let skippedTcpa = 0;

  const candidates = s.leads.filter(
    (l) =>
      l.status === "queued" ||
      (l.status === "scheduled" && (!l.nextCallAt || new Date(l.nextCallAt) <= now)),
  );

  // Boost Priority: Prioritize leads currently in peak Golden Calling Windows (8:45–10:15 AM & 4:15–6:30 PM local)
  const sorted = [...candidates].sort((a, b) => {
    const aCheck = isAreaCodeInCallingWindow(a.phone, now);
    const bCheck = isAreaCodeInCallingWindow(b.phone, now);
    if (aCheck.isGolden && !bCheck.isGolden) return -1;
    if (!aCheck.isGolden && bCheck.isGolden) return 1;
    return 0;
  });

  const activeLineCount =
    s.didPool.filter(
      (line) =>
        line.status === "active" &&
        !line.activeVoice &&
        line.dailyCallsCount < line.maxDailyCalls &&
        line.dailyCallsCount < 50 &&
        isLineHealthy(line),
    ).length || (s.didPool.length === 0 ? 1 : 0);

  if (!s.tcpaTestMode) {
    const startOfDayMs = new Date(
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()),
    ).getTime();
    const callsToday = s.calls.filter(
      (call) => !call.isSimulation && new Date(call.at).getTime() >= startOfDayMs,
    ).length;
    const onlineClosers = s.agencyStaff.filter(
      (stf) => stf.status === "online" && stf.role === "closer",
    ).length;
    const activeBridged = s.didPool.filter((l) => Boolean(l.activeVoice)).length;
    const avgDialsPerLineToday = Math.floor(callsToday / Math.max(1, activeLineCount));
    const lowestDidCallsToday =
      s.didPool.length > 0 ? Math.min(...s.didPool.map((l) => l.dailyCallsCount)) : 0;

    const dialPolicy = evaluateDialPolicy({
      dayOfWeek: now.getUTCDay(),
      callsOnLineToday: avgDialsPerLineToday,
      dialsOnDidToday: lowestDidCallsToday,
      activeBridgedCalls: activeBridged,
      availableClosers:
        s.agencyStaff.length > 0 ? Math.max(1, onlineClosers) : Math.max(1, activeLineCount),
    });
    if (!dialPolicy.allowed) {
      return { dialed: 0, skippedTcpa: candidates.length };
    }
  }

  const oneHourAgo = now.getTime() - 60 * 60 * 1000;
  const previousCallsThisHour = s.calls.filter(
    (call) => !call.isSimulation && new Date(call.at).getTime() >= oneHourAgo,
  ).length;
  const dispatchPlan = calculateStaggeredDispatchBatch(
    sorted,
    activeLineCount,
    previousCallsThisHour,
    now,
  );
  skippedTcpa = dispatchPlan.skippedOutsideWindow;
  const effectiveMax = Math.min(
    s.isAutopilotActive ? Math.min(max, 2) : max,
    dispatchPlan.hourlyCapacity,
  );

  for (const { lead, voiceId } of dispatchPlan.dispatches.slice(0, effectiveMax)) {
    const assignedLead = { ...lead, voice: voiceId };

    try {
      await placeCall(assignedLead, false);
      dialed++;
    } catch (err) {
      console.warn("Wave dial error for lead:", lead.name, err);
    }
  }

  return { dialed, skippedTcpa };
}
