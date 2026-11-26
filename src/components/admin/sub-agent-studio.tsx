import {
  AlertCircle,
  Bot,
  CheckCircle2,
  Mic,
  Play,
  Plus,
  ShieldAlert,
  Sparkles,
  Volume2,
  XCircle,
} from "lucide-react";
import React, { useState } from "react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  approveSubAgent,
  createSubAgent,
  rejectSubAgent,
  useStore,
  type AgencySubAgent,
} from "@/lib/store";
import { cn } from "@/lib/utils";
import { STUDIO_VOICES, speak, type SubAgentPersonalityId } from "@/lib/voices";

interface SubAgentStudioProps {
  agencyId?: string;
  isSuperAdmin?: boolean;
}

export function SubAgentStudio({ agencyId, isSuperAdmin = false }: SubAgentStudioProps) {
  const storeSubAgents = useStore((s) => s.subAgents) || [];
  const tenants = useStore((s) => s.tenants) || [];
  const activeTenantId = useStore((s) => s.activeTenantId);

  const effectiveTenantId = agencyId || activeTenantId;
  const currentTenant = tenants.find((t) => t.id === effectiveTenantId) || tenants[0];

  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
  const [playingVoice, setPlayingVoice] = useState<SubAgentPersonalityId | null>(null);
  const [rejectingAgentId, setRejectingAgentId] = useState<string | null>(null);
  const [rejectionNotes, setRejectionNotes] = useState("");

  const [formData, setFormData] = useState<{
    subAgentName: string;
    primaryNiche: AgencySubAgent["primaryNiche"];
    customUnderwritingKnowledge: string;
    assignedVoicePersonality: SubAgentPersonalityId;
    specialInstructions: string;
  }>({
    subAgentName: "",
    primaryNiche: "term_life",
    customUnderwritingKnowledge: "",
    assignedVoicePersonality: "ava",
    specialInstructions: "",
  });

  // Filter sub-agents: if super-admin, can view all or tenant's; if agency, view only tenant's
  const displaySubAgents = isSuperAdmin
    ? storeSubAgents
    : storeSubAgents.filter(
        (sa) => sa.agencyId === effectiveTenantId || sa.agencyId === currentTenant?.agencyId,
      );

  const pendingApprovals = storeSubAgents.filter((sa) => sa.status === "pending_admin_approval");

  const handleAuditionVoice = (voiceId: SubAgentPersonalityId) => {
    setPlayingVoice(voiceId);
    const cfg = STUDIO_VOICES[voiceId];
    const sampleText =
      cfg?.openers?.[0] ||
      `Hello, this is ${cfg.name} with Niko Insurance. Verifying your life protection benefit.`;
    speak(voiceId, sampleText, () => setPlayingVoice(null));
  };

  const handleCreateSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData.subAgentName.trim()) {
      toast.error("Sub-agent name is required");
      return;
    }

    const created = createSubAgent({
      agencyId: effectiveTenantId || "tenant-apex-101",
      subAgentName: formData.subAgentName.trim(),
      primaryNiche: formData.primaryNiche,
      customUnderwritingKnowledge: formData.customUnderwritingKnowledge.trim(),
      assignedVoicePersonality: formData.assignedVoicePersonality,
      specialInstructions: formData.specialInstructions.trim() || undefined,
    });

    if (created.status === "pending_admin_approval") {
      toast.warning(
        `Sub-agent "${created.subAgentName}" submitted for Super-Admin Dilshan approval due to custom underwriting rules or special instructions.`,
      );
    } else {
      toast.success(
        `Sub-agent "${created.subAgentName}" provisioned and live for outbound calling fleet.`,
      );
    }

    setIsCreateModalOpen(false);
    setFormData({
      subAgentName: "",
      primaryNiche: "term_life",
      customUnderwritingKnowledge: "",
      assignedVoicePersonality: "ava",
      specialInstructions: "",
    });
  };

  const handleApprove = (sa: AgencySubAgent) => {
    approveSubAgent(sa.id);
    const tenant = tenants.find((t) => t.id === sa.agencyId);
    toast.success(
      `Approved custom sub-agent "${sa.subAgentName}" for Agency "${tenant?.name || sa.agencyId}". Calling fleet unlocked.`,
    );
  };

  const handleConfirmReject = () => {
    if (!rejectingAgentId) return;
    rejectSubAgent(rejectingAgentId, rejectionNotes.trim() || "Compliance review required.");
    toast.error("Sub-agent configuration rejected. Rejection notes sent to agency manager.");
    setRejectingAgentId(null);
    setRejectionNotes("");
  };

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b pb-5">
        <div>
          <div className="flex items-center gap-2">
            <Bot className="h-5 w-5 text-primary" />
            <h2 className="text-xl font-bold tracking-tight text-foreground">
              {isSuperAdmin
                ? "Autonomous Sub-Agent Fleet & Approval Desk"
                : `Sub-Agent Studio · ${currentTenant?.name || "Agency"}`}
            </h2>
            <Badge
              variant="outline"
              className="text-xs bg-primary/10 text-primary border-primary/30 font-semibold"
            >
              5 Institutional Voices
            </Badge>
          </div>
          <p className="text-sm text-muted-foreground mt-0.5">
            Configure custom life insurance sub-agents with specialized underwriting rules,
            human-paced voice personalities, and supervised admin approvals.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            size="sm"
            onClick={() => setIsCreateModalOpen(true)}
            className="gap-1.5 text-xs h-9 font-semibold shadow-sm"
          >
            <Plus className="h-4 w-4" />
            Create Sub-Agent
          </Button>
        </div>
      </div>

      {/* Super-Admin Approval Gate Alert Banner */}
      {isSuperAdmin && pendingApprovals.length > 0 && (
        <div className="rounded-xl border border-[#222222] bg-[#0E0E10] p-4 shadow-sm space-y-3">
          <div className="flex items-center gap-2">
            <ShieldAlert className="h-5 w-5 text-[#EF4444]" />
            <h3 className="text-sm font-bold text-white uppercase tracking-wider">
              [ADMIN ACTION REQUIRED] Pending Sub-Agent Governance Queue ({pendingApprovals.length})
            </h3>
          </div>
          <p className="text-xs text-muted-foreground">
            Agencies have submitted custom underwriting guidelines or special dialing instructions.
            Review and approve to unlock live calling.
          </p>

          <div className="grid gap-2.5 pt-1">
            {pendingApprovals.map((sa) => {
              const agency = tenants.find((t) => t.id === sa.agencyId);
              return (
                <div
                  key={sa.id}
                  className="rounded-lg border border-[#222222] bg-[#050505] p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
                >
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-foreground">{sa.subAgentName}</span>
                      <Badge variant="outline" className="text-[10px] uppercase font-mono">
                        {agency?.name || sa.agencyId}
                      </Badge>
                      <Badge className="bg-[#161618] text-[#A1A1AA] border-[#222222] text-[10px]">
                        Pending Review
                      </Badge>
                    </div>
                    <p className="text-muted-foreground">
                      Niche: <strong className="text-foreground">{sa.primaryNiche}</strong> · Voice:{" "}
                      <strong className="text-foreground capitalize">
                        {sa.assignedVoicePersonality}
                      </strong>
                    </p>
                    {sa.specialInstructions && (
                      <p className="text-white font-mono text-[11px] bg-[#161618] border border-[#222222] p-1.5 rounded">
                        Special Instructions: &quot;{sa.specialInstructions}&quot;
                      </p>
                    )}
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <Button
                      size="sm"
                      onClick={() => handleApprove(sa)}
                      className="h-8 gap-1 text-xs bg-white hover:bg-neutral-200 text-[#050505] font-semibold"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      Approve
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => setRejectingAgentId(sa.id)}
                      className="h-8 gap-1 text-xs border-[#222222] text-[#A1A1AA] hover:text-white hover:bg-[#161618]"
                    >
                      <XCircle className="h-3.5 w-3.5 text-[#EF4444]" />
                      Reject with Notes
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Voice Personality Audition Showcase */}
      <div className="rounded-xl border bg-card p-4 space-y-3 shadow-sm">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Volume2 className="h-4 w-4 text-primary" />
            <h3 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
              Institutional Voice Personality Roster (5 Conversational Cadences)
            </h3>
          </div>
        </div>
        <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-5">
          {(
            [
              { id: "ava", badge: "1.0x Momentum", tag: "Term & Mortgage Closer" },
              { id: "james", badge: "0.98x Baritone", tag: "Universal Life & Audit" },
              { id: "sophia", badge: "1.0x Consultative", tag: "Whole Life & Family" },
              { id: "marcus", badge: "1.0x Pragmatic", tag: "Underwriting Principal" },
              { id: "elena", badge: "1.0x Senior Warmth", tag: "Final Expense Specialist" },
            ] as const
          ).map((v) => {
            const cfg = STUDIO_VOICES[v.id];
            const isPlaying = playingVoice === v.id;
            return (
              <div
                key={v.id}
                className="rounded-lg border bg-muted/20 p-3 space-y-2 flex flex-col justify-between text-xs"
              >
                <div>
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-foreground text-sm">{cfg.name}</span>
                    <Badge variant="outline" className="text-[9px] font-mono">
                      {v.badge}
                    </Badge>
                  </div>
                  <p className="text-[11px] text-muted-foreground mt-1 line-clamp-2">{v.tag}</p>
                </div>
                <Button
                  size="sm"
                  variant={isPlaying ? "destructive" : "outline"}
                  onClick={() => handleAuditionVoice(v.id)}
                  className="h-7 text-[10px] gap-1.5 w-full font-medium mt-2"
                >
                  {isPlaying ? (
                    <>
                      <Volume2 className="h-3 w-3 animate-pulse" /> Playing…
                    </>
                  ) : (
                    <>
                      <Play className="h-3 w-3" /> Audition Opener
                    </>
                  )}
                </Button>
              </div>
            );
          })}
        </div>
      </div>

      {/* Sub-Agent Roster Grid */}
      <div className="space-y-3">
        <h3 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
          Deployed Sub-Agent Roster ({displaySubAgents.length})
        </h3>
        {displaySubAgents.length === 0 ? (
          <div className="rounded-xl border border-dashed p-8 text-center text-xs text-muted-foreground">
            No sub-agents created yet. Click &quot;Create Sub-Agent&quot; to configure your
            agency&apos;s first autonomous caller.
          </div>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {displaySubAgents.map((sa) => {
              const agency = tenants.find((t) => t.id === sa.agencyId);
              const isLive = sa.status === "live_active";
              const isPending = sa.status === "pending_admin_approval";
              const isRejected = sa.status === "rejected";

              return (
                <div
                  key={sa.id}
                  className={cn(
                    "rounded-xl border border-[#222222] bg-[#0E0E10] p-4 space-y-3 shadow-sm flex flex-col justify-between transition-all",
                  )}
                >
                  <div className="space-y-2 text-xs">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <h4 className="font-bold text-foreground text-sm">{sa.subAgentName}</h4>
                        <div className="text-[11px] text-muted-foreground mt-0.5">
                          Agency:{" "}
                          <strong className="text-foreground">{agency?.name || "Apex"}</strong>
                        </div>
                      </div>
                      <Badge
                        variant={isLive ? "default" : isPending ? "outline" : "destructive"}
                        className={cn(
                          "text-[9px] uppercase font-mono tracking-wider shrink-0",
                          isLive && "bg-white hover:bg-neutral-200 text-[#050505]",
                          isPending && "bg-[#161618] text-[#A1A1AA] border-[#222222]",
                        )}
                      >
                        {isLive ? "Live Active" : isPending ? "Pending Review" : "Rejected"}
                      </Badge>
                    </div>

                    <div className="grid grid-cols-2 gap-2 text-[11px] pt-1 border-t border-muted">
                      <div>
                        <span className="text-muted-foreground block text-[10px]">Niche:</span>
                        <strong className="text-foreground capitalize">
                          {sa.primaryNiche.replace("_", " ")}
                        </strong>
                      </div>
                      <div>
                        <span className="text-muted-foreground block text-[10px]">Voice:</span>
                        <strong className="text-foreground capitalize">
                          {sa.assignedVoicePersonality} (
                          {STUDIO_VOICES[sa.assignedVoicePersonality]?.name})
                        </strong>
                      </div>
                    </div>

                    {sa.customUnderwritingKnowledge && (
                      <div className="text-[11px] text-muted-foreground line-clamp-2 bg-muted/30 p-2 rounded">
                        {sa.customUnderwritingKnowledge}
                      </div>
                    )}

                    {sa.specialInstructions && (
                      <div className="text-[10px] text-white font-mono bg-[#161618] border border-[#222222] p-1.5 rounded">
                        Special Rule: &quot;{sa.specialInstructions}&quot;
                      </div>
                    )}

                    {isRejected && sa.rejectionNotes && (
                      <div className="text-[10px] text-[#EF4444] bg-[#050505] border border-[#222222] p-1.5 rounded">
                        Rejection Notes: {sa.rejectionNotes}
                      </div>
                    )}
                  </div>

                  <div className="pt-2 border-t border-muted/80 flex items-center justify-between gap-2">
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => handleAuditionVoice(sa.assignedVoicePersonality)}
                      className="h-7 text-[10px] gap-1 flex-1 font-medium"
                    >
                      <Play className="h-3 w-3" />
                      Test Voice Pitch
                    </Button>
                    {isSuperAdmin && isPending && (
                      <Button
                        size="sm"
                        onClick={() => handleApprove(sa)}
                        className="h-7 text-[10px] bg-white hover:bg-neutral-200 text-[#050505] font-semibold px-2"
                      >
                        Approve
                      </Button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Creation Modal Wizard */}
      <Dialog open={isCreateModalOpen} onOpenChange={setIsCreateModalOpen}>
        <DialogContent className="sm:max-w-[520px]">
          <form onSubmit={handleCreateSubmit}>
            <DialogHeader>
              <DialogTitle>Configure Custom Autonomous Sub-Agent</DialogTitle>
              <DialogDescription className="text-xs">
                Deploy an agency-specific caller persona with tailored underwriting parameters,
                script knowledge, and voice cadences.
              </DialogDescription>
            </DialogHeader>

            <div className="grid gap-3 py-4 text-xs">
              <div className="space-y-1">
                <label className="font-semibold text-foreground">Sub-Agent Identity / Name *</label>
                <Input
                  required
                  placeholder="e.g. Apex Life Coverage Desk, Senior Burial Specialist"
                  value={formData.subAgentName}
                  onChange={(e) =>
                    setFormData((prev) => ({ ...prev, subAgentName: e.target.value }))
                  }
                  className="h-8 text-xs"
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div className="space-y-1">
                  <label className="font-semibold text-foreground">Primary Life Niche *</label>
                  <select
                    value={formData.primaryNiche}
                    onChange={(e) =>
                      setFormData((prev) => ({
                        ...prev,
                        primaryNiche: e.target.value as AgencySubAgent["primaryNiche"],
                      }))
                    }
                    className="w-full h-8 rounded-md border border-input bg-background px-2 text-xs"
                  >
                    <option value="term_life">Level Term Life</option>
                    <option value="whole_life">Whole Life</option>
                    <option value="final_expense">Final Expense (Burial)</option>
                    <option value="mortgage_protection">Mortgage Protection</option>
                    <option value="iul">Index Universal Life (IUL)</option>
                    <option value="policy_replacement">Policy Replacement Audit</option>
                  </select>
                </div>

                <div className="space-y-1">
                  <label className="font-semibold text-foreground">Voice Personality *</label>
                  <select
                    value={formData.assignedVoicePersonality}
                    onChange={(e) =>
                      setFormData((prev) => ({
                        ...prev,
                        assignedVoicePersonality: e.target.value as SubAgentPersonalityId,
                      }))
                    }
                    className="w-full h-8 rounded-md border border-input bg-background px-2 text-xs capitalize"
                  >
                    <option value="ava">Ava (1.0x Momentum Closer)</option>
                    <option value="james">James (0.98x Baritone Authority)</option>
                    <option value="sophia">Sophia (1.0x Consultative Empathy)</option>
                    <option value="marcus">Marcus (1.0x Pragmatic Principal)</option>
                    <option value="elena">Elena (1.0x Senior Warmth)</option>
                  </select>
                </div>
              </div>

              <div className="space-y-1">
                <label className="font-semibold text-foreground">
                  Custom Underwriting Guidelines &amp; Health Tiers
                </label>
                <textarea
                  rows={3}
                  placeholder="e.g. Lincoln Financial preferred non-smoker up to $1M. Strict NAIC 613 disclosure if replacing existing coverage."
                  value={formData.customUnderwritingKnowledge}
                  onChange={(e) =>
                    setFormData((prev) => ({
                      ...prev,
                      customUnderwritingKnowledge: e.target.value,
                    }))
                  }
                  className="w-full rounded-md border border-input bg-background p-2 text-xs focus:ring-1 focus:ring-primary outline-none"
                />
              </div>

              <div className="space-y-1">
                <div className="flex items-center justify-between">
                  <label className="font-semibold text-foreground">
                    Special Dialing Instructions / Rules
                  </label>
                  <Badge
                    variant="outline"
                    className="text-[9px] text-[#A1A1AA] border-[#222222]"
                  >
                    Triggers Super-Admin Approval
                  </Badge>
                </div>
                <Input
                  placeholder="e.g. Restrict dials to high-income zip codes, or custom introductory phrase."
                  value={formData.specialInstructions}
                  onChange={(e) =>
                    setFormData((prev) => ({ ...prev, specialInstructions: e.target.value }))
                  }
                  className="h-8 text-xs font-mono"
                />
                <span className="text-[10px] text-muted-foreground block">
                  Any custom rule or non-standard instructions will route to Super-Admin Dilshan for
                  compliance sign-off.
                </span>
              </div>
            </div>

            <DialogFooter className="gap-2 sm:gap-0">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setIsCreateModalOpen(false)}
              >
                Cancel
              </Button>
              <Button type="submit" size="sm">
                Submit &amp; Provision Sub-Agent
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Reject Reason Dialog */}
      <Dialog
        open={Boolean(rejectingAgentId)}
        onOpenChange={(open) => !open && setRejectingAgentId(null)}
      >
        <DialogContent className="sm:max-w-[420px]">
          <DialogHeader>
            <DialogTitle>Reject Sub-Agent Configuration</DialogTitle>
            <DialogDescription className="text-xs">
              Provide specific operational or compliance reasons so the agency manager can revise.
            </DialogDescription>
          </DialogHeader>

          <div className="py-2 text-xs">
            <textarea
              rows={3}
              placeholder="e.g. Special instruction violates NAIC 570 buzzword rules. Please remove retirement savings claim."
              value={rejectionNotes}
              onChange={(e) => setRejectionNotes(e.target.value)}
              className="w-full rounded-md border border-input bg-background p-2 text-xs outline-none focus:ring-1 focus:ring-primary"
            />
          </div>

          <DialogFooter className="gap-2 sm:gap-0">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setRejectingAgentId(null)}
            >
              Cancel
            </Button>
            <Button type="button" variant="destructive" size="sm" onClick={handleConfirmReject}>
              Confirm Rejection
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
