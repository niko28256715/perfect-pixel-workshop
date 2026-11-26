export type ProspectPersona = "agency_owner" | "solo_broker" | "cold_caller";

export interface ProspectRecord {
  id: string;
  name: string;
  company: string;
  persona: ProspectPersona;
  email: string;
  linkedinUrl: string;
  profileSummary: string;
  status: "discovered" | "contacted" | "replied" | "price_waitlist" | "converted";
  createdAt: string;
}

export class ProspectDiscoveryEngine {
  private prospects: ProspectRecord[] = [];

  ingestRegistryTargets(
    targets: Omit<ProspectRecord, "id" | "status" | "createdAt">[],
    existingAgencyEmails: string[] = [],
  ): ProspectRecord[] {
    const newlyAdded: ProspectRecord[] = [];
    for (const raw of targets) {
      if (existingAgencyEmails.includes(raw.email.toLowerCase())) continue;
      const res = this.discoverAndClassify(raw);
      if (res) newlyAdded.push(res);
    }
    return newlyAdded;
  }

  discoverAndClassify(
    rawLead: Omit<ProspectRecord, "id" | "status" | "createdAt">,
  ): ProspectRecord {
    const existing = this.prospects.find(
      (p) =>
        p.email.toLowerCase() === rawLead.email.toLowerCase() ||
        p.linkedinUrl === rawLead.linkedinUrl,
    );
    if (existing) return existing;

    const record: ProspectRecord = {
      id: `pros-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      ...rawLead,
      status: "discovered",
      createdAt: new Date().toISOString(),
    };

    this.prospects.push(record);
    return record;
  }

  tagPriceWaitlist(prospectId: string): boolean {
    const p = this.prospects.find((item) => item.id === prospectId);
    if (p) {
      p.status = "price_waitlist";
      return true;
    }
    return false;
  }

  tagPriceWaitlistByEmail(email: string): boolean {
    const prospect = this.prospects.find(
      (item) => item.email.toLowerCase() === email.trim().toLowerCase(),
    );
    return prospect ? this.tagPriceWaitlist(prospect.id) : false;
  }

  getProspectsByPersona(persona: ProspectPersona): ProspectRecord[] {
    return this.prospects.filter((p) => p.persona === persona);
  }

  getAllProspects(): ProspectRecord[] {
    return this.prospects;
  }
}

export const prospectDiscoveryEngine = new ProspectDiscoveryEngine();
