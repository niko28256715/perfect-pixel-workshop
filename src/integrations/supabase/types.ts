export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "17.1"
  }
  public: {
    Tables: {
      agency_feedback: {
        Row: {
          admin_response: string | null
          agency_name: string
          category: string
          content: string
          created_at: string
          id: string
          status: string
          subject: string
          user_id: string
        }
        Insert: {
          admin_response?: string | null
          agency_name: string
          category: string
          content: string
          created_at?: string
          id?: string
          status?: string
          subject: string
          user_id: string
        }
        Update: {
          admin_response?: string | null
          agency_name?: string
          category?: string
          content?: string
          created_at?: string
          id?: string
          status?: string
          subject?: string
          user_id?: string
        }
        Relationships: []
      }
      agency_leads: {
        Row: {
          agency_id: string | null
          created_at: string
          id: string
          name: string
          phone: string
          previous_plan: string | null
          state: string
          status: string
          tcpa_consent_confirmed: boolean
          unsubscribe_reason: string | null
          updated_at: string
          user_id: string
        }
        Insert: {
          agency_id?: string | null
          created_at?: string
          id?: string
          name: string
          phone: string
          previous_plan?: string | null
          state: string
          status?: string
          tcpa_consent_confirmed?: boolean
          unsubscribe_reason?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          agency_id?: string | null
          created_at?: string
          id?: string
          name?: string
          phone?: string
          previous_plan?: string | null
          state?: string
          status?: string
          tcpa_consent_confirmed?: boolean
          unsubscribe_reason?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "agency_leads_agency_id_fkey"
            columns: ["agency_id"]
            isOneToOne: false
            referencedRelation: "agency_profiles"
            referencedColumns: ["user_id"]
          },
        ]
      }
      agency_profiles: {
        Row: {
          agency_name: string | null
          agent_name: string | null
          agent_voice: string | null
          alert_channels: string[]
          alert_destination: string | null
          alert_preferences: Json
          auto_calling: boolean
          auto_pay: boolean
          avatar: string | null
          caller_voices: string[]
          calls_made: number
          created_at: string
          free_quota: number
          has_active_sip: boolean | null
          knowledge: string | null
          niche: string | null
          paid: boolean
          plan: string
          sip_trunk: string | null
          sip_trunk_host: string | null
          sip_trunk_password: string | null
          sip_trunk_port: number | null
          sip_trunk_uri: string | null
          sip_trunk_username: string | null
          states: string[]
          transfers: number
          updated_at: string
          user_id: string
          whatsapp_ai: string | null
          whatsapp_closer: string | null
        }
        Insert: {
          agency_name?: string | null
          agent_name?: string | null
          agent_voice?: string | null
          alert_channels?: string[]
          alert_destination?: string | null
          alert_preferences?: Json
          auto_calling?: boolean
          auto_pay?: boolean
          avatar?: string | null
          caller_voices?: string[]
          calls_made?: number
          created_at?: string
          free_quota?: number
          has_active_sip?: boolean | null
          knowledge?: string | null
          niche?: string | null
          paid?: boolean
          plan: string
          sip_trunk?: string | null
          sip_trunk_host?: string | null
          sip_trunk_password?: string | null
          sip_trunk_port?: number | null
          sip_trunk_uri?: string | null
          sip_trunk_username?: string | null
          states?: string[]
          transfers?: number
          updated_at?: string
          user_id: string
          whatsapp_ai?: string | null
          whatsapp_closer?: string | null
        }
        Update: {
          agency_name?: string | null
          agent_name?: string | null
          agent_voice?: string | null
          alert_channels?: string[]
          alert_destination?: string | null
          alert_preferences?: Json
          auto_calling?: boolean
          auto_pay?: boolean
          avatar?: string | null
          caller_voices?: string[]
          calls_made?: number
          created_at?: string
          free_quota?: number
          has_active_sip?: boolean | null
          knowledge?: string | null
          niche?: string | null
          paid?: boolean
          plan?: string
          sip_trunk?: string | null
          sip_trunk_host?: string | null
          sip_trunk_password?: string | null
          sip_trunk_port?: number | null
          sip_trunk_uri?: string | null
          sip_trunk_username?: string | null
          states?: string[]
          transfers?: number
          updated_at?: string
          user_id?: string
          whatsapp_ai?: string | null
          whatsapp_closer?: string | null
        }
        Relationships: []
      }
      agency_state: {
        Row: {
          id: string
          payload: Json
          updated_at: string
        }
        Insert: {
          id?: string
          payload: Json
          updated_at?: string
        }
        Update: {
          id?: string
          payload?: Json
          updated_at?: string
        }
        Relationships: []
      }
      app_settings: {
        Row: {
          key: string
          updated_at: string
          value: Json
        }
        Insert: {
          key: string
          updated_at?: string
          value: Json
        }
        Update: {
          key?: string
          updated_at?: string
          value?: Json
        }
        Relationships: []
      }
      demo_calls: {
        Row: {
          call_id: string | null
          created_at: string
          id: string
          ip_hash: string
          niche: string
          owner_name: string
          phone_number: string
        }
        Insert: {
          call_id?: string | null
          created_at?: string
          id?: string
          ip_hash: string
          niche: string
          owner_name: string
          phone_number: string
        }
        Update: {
          call_id?: string | null
          created_at?: string
          id?: string
          ip_hash?: string
          niche?: string
          owner_name?: string
          phone_number?: string
        }
        Relationships: []
      }
      dnc_registry: {
        Row: {
          agency_id: string | null
          created_at: string
          phone_number: string
          reason: string
        }
        Insert: {
          agency_id?: string | null
          created_at?: string
          phone_number: string
          reason: string
        }
        Update: {
          agency_id?: string | null
          created_at?: string
          phone_number?: string
          reason?: string
        }
        Relationships: []
      }
      founder_waitlist: {
        Row: {
          agency_name: string
          created_at: string
          email: string | null
          id: string
          notes: string | null
          owner_name: string
          phone: string
          status: string
          target_lines: number
          user_id: string
          whatsapp: string | null
        }
        Insert: {
          agency_name: string
          created_at?: string
          email?: string | null
          id?: string
          notes?: string | null
          owner_name: string
          phone: string
          status?: string
          target_lines?: number
          user_id: string
          whatsapp?: string | null
        }
        Update: {
          agency_name?: string
          created_at?: string
          email?: string | null
          id?: string
          notes?: string | null
          owner_name?: string
          phone?: string
          status?: string
          target_lines?: number
          user_id?: string
          whatsapp?: string | null
        }
        Relationships: []
      }
      gmail_rotation_inboxes: {
        Row: {
          bounce_rate: number
          count_date: string
          daily_limit: number
          email: string
          id: string
          notes: string | null
          password_ciphertext: string | null
          sent_today: number
          smtp_status: string
          status: string
          tested_at: string | null
          updated_at: string
        }
        Insert: {
          bounce_rate?: number
          count_date?: string
          daily_limit?: number
          email: string
          id: string
          notes?: string | null
          password_ciphertext?: string | null
          sent_today?: number
          smtp_status?: string
          status?: string
          tested_at?: string | null
          updated_at?: string
        }
        Update: {
          bounce_rate?: number
          count_date?: string
          daily_limit?: number
          email?: string
          id?: string
          notes?: string | null
          password_ciphertext?: string | null
          sent_today?: number
          smtp_status?: string
          status?: string
          tested_at?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      hermes_settings: {
        Row: {
          conversion_baseline: number
          daily_lift: number
          id: number
          updated_at: string
        }
        Insert: {
          conversion_baseline?: number
          daily_lift?: number
          id?: number
          updated_at?: string
        }
        Update: {
          conversion_baseline?: number
          daily_lift?: number
          id?: number
          updated_at?: string
        }
        Relationships: []
      }
      hot_transfers: {
        Row: {
          agency_id: string
          created_at: string
          id: string
          is_locked: boolean
          lead_id: string | null
          new_plan_interest: string | null
          previous_plan: string | null
          prospect_expectation: string | null
          prospect_name: string
          prospect_phone: string
          recording_url: string | null
          status: string
          unsubscribe_reason: string | null
        }
        Insert: {
          agency_id: string
          created_at?: string
          id?: string
          is_locked?: boolean
          lead_id?: string | null
          new_plan_interest?: string | null
          previous_plan?: string | null
          prospect_expectation?: string | null
          prospect_name: string
          prospect_phone: string
          recording_url?: string | null
          status?: string
          unsubscribe_reason?: string | null
        }
        Update: {
          agency_id?: string
          created_at?: string
          id?: string
          is_locked?: boolean
          lead_id?: string | null
          new_plan_interest?: string | null
          previous_plan?: string | null
          prospect_expectation?: string | null
          prospect_name?: string
          prospect_phone?: string
          recording_url?: string | null
          status?: string
          unsubscribe_reason?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "hot_transfers_lead_id_fkey"
            columns: ["lead_id"]
            isOneToOne: false
            referencedRelation: "agency_leads"
            referencedColumns: ["id"]
          },
        ]
      }
      live_call_sessions: {
        Row: {
          agency_id: string
          call_id: string
          closer_talk_seconds: number
          connected_at: string | null
          latency_ms: number | null
          lead_name: string
          lead_phone: string
          provider_updated_at: string
          sentiment: number | null
          speaker: string | null
          started_at: string
          status: string
          transcript: string
          voice: string
        }
        Insert: {
          agency_id: string
          call_id: string
          closer_talk_seconds?: number
          connected_at?: string | null
          latency_ms?: number | null
          lead_name?: string
          lead_phone: string
          provider_updated_at?: string
          sentiment?: number | null
          speaker?: string | null
          started_at?: string
          status?: string
          transcript?: string
          voice?: string
        }
        Update: {
          agency_id?: string
          call_id?: string
          closer_talk_seconds?: number
          connected_at?: string | null
          latency_ms?: number | null
          lead_name?: string
          lead_phone?: string
          provider_updated_at?: string
          sentiment?: number | null
          speaker?: string | null
          started_at?: string
          status?: string
          transcript?: string
          voice?: string
        }
        Relationships: []
      }
      objection_playbook: {
        Row: {
          category: string
          id: string
          response: string
          updated_at: string
        }
        Insert: {
          category: string
          id?: string
          response: string
          updated_at?: string
        }
        Update: {
          category?: string
          id?: string
          response?: string
          updated_at?: string
        }
        Relationships: []
      }
      outreach_hooks: {
        Row: {
          created_at: string
          hook_text: string
          id: string
          niche: string
          parent_id: string | null
          persona: string
          positive_replies: number
          sent: number
          status: string
        }
        Insert: {
          created_at?: string
          hook_text: string
          id?: string
          niche: string
          parent_id?: string | null
          persona: string
          positive_replies?: number
          sent?: number
          status?: string
        }
        Update: {
          created_at?: string
          hook_text?: string
          id?: string
          niche?: string
          parent_id?: string | null
          persona?: string
          positive_replies?: number
          sent?: number
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "outreach_hooks_parent_id_fkey"
            columns: ["parent_id"]
            isOneToOne: false
            referencedRelation: "outreach_hooks"
            referencedColumns: ["id"]
          },
        ]
      }
      payment_events: {
        Row: {
          agency_id: string
          amount_cents: number
          created_at: string
          notified: boolean
          payment_type: string
          provider_event_id: string
        }
        Insert: {
          agency_id: string
          amount_cents: number
          created_at?: string
          notified?: boolean
          payment_type: string
          provider_event_id: string
        }
        Update: {
          agency_id?: string
          amount_cents?: number
          created_at?: string
          notified?: boolean
          payment_type?: string
          provider_event_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "payment_events_agency_id_fkey"
            columns: ["agency_id"]
            isOneToOne: false
            referencedRelation: "agency_profiles"
            referencedColumns: ["user_id"]
          },
        ]
      }
      public_ai_quota: {
        Row: {
          requests: number
          subject: string
          window_start: string
        }
        Insert: {
          requests?: number
          subject: string
          window_start?: string
        }
        Update: {
          requests?: number
          subject?: string
          window_start?: string
        }
        Relationships: []
      }
      revenue_milestones: {
        Row: {
          created_at: string
          milestone_cents: number
          notified_at: string | null
          snapshot: Json | null
          status: string
        }
        Insert: {
          created_at?: string
          milestone_cents: number
          notified_at?: string | null
          snapshot?: Json | null
          status?: string
        }
        Update: {
          created_at?: string
          milestone_cents?: number
          notified_at?: string | null
          snapshot?: Json | null
          status?: string
        }
        Relationships: []
      }
      sip_needed_waitlist: {
        Row: {
          agency_name: string
          contact_name: string | null
          created_at: string
          current_telephony_provider: string | null
          desired_lines: number
          email: string
          id: string
          notes: string | null
          phone: string
          status: string
        }
        Insert: {
          agency_name: string
          contact_name?: string | null
          created_at?: string
          current_telephony_provider?: string | null
          desired_lines?: number
          email: string
          id?: string
          notes?: string | null
          phone: string
          status?: string
        }
        Update: {
          agency_name?: string
          contact_name?: string | null
          created_at?: string
          current_telephony_provider?: string | null
          desired_lines?: number
          email?: string
          id?: string
          notes?: string | null
          phone?: string
          status?: string
        }
        Relationships: []
      }
      system_controls: {
        Row: {
          calling_enabled: boolean
          id: string
          updated_at: string
        }
        Insert: {
          calling_enabled?: boolean
          id?: string
          updated_at?: string
        }
        Update: {
          calling_enabled?: boolean
          id?: string
          updated_at?: string
        }
        Relationships: []
      }
      user_roles: {
        Row: {
          id: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Insert: {
          id?: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Update: {
          id?: string
          role?: Database["public"]["Enums"]["app_role"]
          user_id?: string
        }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      activate_plan: { Args: { _plan: string }; Returns: undefined }
      admin_activate_agency: { Args: { _user_id: string }; Returns: undefined }
      agency_has_transfer_funding: {
        Args: { p_agency: string }
        Returns: boolean
      }
      apply_verified_payment: {
        Args: {
          p_agency: string
          p_cents: number
          p_event_id: string
          p_type: string
        }
        Returns: Json
      }
      consume_public_ai_quota: { Args: { p_subject: string }; Returns: boolean }
      has_role: {
        Args: {
          _role: Database["public"]["Enums"]["app_role"]
          _user_id: string
        }
        Returns: boolean
      }
      is_paid_agency: { Args: never; Returns: boolean }
      is_phone_suppressed: { Args: { p_phone: string }; Returns: boolean }
      is_platform_admin: { Args: never; Returns: boolean }
      record_dnc_entry: {
        Args: { p_agency: string; p_phone: string; p_reason: string }
        Returns: undefined
      }
    }
    Enums: {
      app_role: "admin" | "user"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {
      app_role: ["admin", "user"],
    },
  },
} as const
