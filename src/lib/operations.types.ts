export type LeadStatus = "queued" | "dialing" | "completed" | "transfer_connected" | "dnc_opt_out";

export type TransferBillingStatus = "free_tier" | "paid_unlock" | "pending";

export type CarrierProvider = "telnyx" | "twilio" | "vapi";

export interface AgencyLead {
  id: string;
  agency_id: string;
  full_name: string;
  phone_number: string;
  timezone: string;
  previous_plan: string | null;
  unsubscribe_reason: string | null;
  status: LeadStatus;
  created_at: string;
  updated_at: string;
}

export interface HotTransfer {
  id: string;
  agency_id: string;
  lead_id: string;
  call_duration_seconds: number;
  recording_url: string | null;
  transcript_snippet: string | null;
  agent_voice_id: string;
  closer_destination_phone: string;
  is_locked: boolean;
  billing_status: TransferBillingStatus;
  created_at: string;
}

export interface TelephonyConfig {
  agency_id: string;
  sip_trunk_uri: string;
  outbound_caller_id: string;
  allocated_lines: number;
  daily_call_target: number;
  carrier_provider: CarrierProvider;
}

export interface Subscription {
  id: string;
  agency_id: string;
  stripe_customer_id: string;
  stripe_subscription_id: string;
  plan_id: "starter" | "pro" | "enterprise";
  status: "active" | "trialing" | "past_due" | "canceled" | "incomplete";
  current_period_end: string;
  created_at: string;
  updated_at: string;
}

export interface Tenant {
  id: string;
  owner_user_id: string;
  agency_name: string;
  status: "trial" | "active" | "locked" | "suspended";
  created_at: string;
  updated_at: string;
}

export interface SubAgent {
  id: string;
  agency_id: string;
  name: string;
  voice_id: string;
  enabled: boolean;
  created_at: string;
  updated_at: string;
}

export interface BillingLedgerEntry {
  id: string;
  agency_id: string;
  transfer_id: string | null;
  amount_cents: number;
  currency: "usd";
  status: "pending" | "paid" | "failed" | "refunded";
  stripe_payment_intent_id: string | null;
  idempotency_key: string;
  created_at: string;
}

export interface AgencyCall {
  id: string;
  agency_id: string;
  lead_id: string;
  gateway_call_id: string | null;
  status: "queued" | "ringing" | "in_progress" | "completed" | "failed";
  started_at: string | null;
  ended_at: string | null;
  created_at: string;
}

export type Transfer = HotTransfer;
