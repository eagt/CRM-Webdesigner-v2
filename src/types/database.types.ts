export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  graphql_public: {
    Tables: {
      [_ in never]: never
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      graphql: {
        Args: {
          extensions?: Json
          operationName?: string
          query?: string
          variables?: Json
        }
        Returns: Json
      }
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
  public: {
    Tables: {
      ai_provider_settings: {
        Row: {
          base_url: string | null
          encrypted_key: string | null
          has_key: boolean | null
          key_hint: string | null
          kind: string
          model: string | null
          organisation_id: string
          updated_at: string
          updated_by: string
        }
        Insert: {
          base_url?: string | null
          encrypted_key?: string | null
          has_key?: boolean | null
          key_hint?: string | null
          kind: string
          model?: string | null
          organisation_id: string
          updated_at?: string
          updated_by: string
        }
        Update: {
          base_url?: string | null
          encrypted_key?: string | null
          has_key?: boolean | null
          key_hint?: string | null
          kind?: string
          model?: string | null
          organisation_id?: string
          updated_at?: string
          updated_by?: string
        }
        Relationships: [
          {
            foreignKeyName: "ai_provider_settings_organisation_id_fkey"
            columns: ["organisation_id"]
            isOneToOne: true
            referencedRelation: "organisations"
            referencedColumns: ["id"]
          },
        ]
      }
      ai_usage: {
        Row: {
          author_id: string
          calls: number
          company_id: string
          finished_at: string | null
          id: string
          input_tokens: number
          kind: string
          organisation_id: string
          output_tokens: number
          reserved_tokens: number
          site_id: string | null
          started_at: string
        }
        Insert: {
          author_id: string
          calls?: number
          company_id: string
          finished_at?: string | null
          id?: string
          input_tokens?: number
          kind: string
          organisation_id: string
          output_tokens?: number
          reserved_tokens: number
          site_id?: string | null
          started_at?: string
        }
        Update: {
          author_id?: string
          calls?: number
          company_id?: string
          finished_at?: string | null
          id?: string
          input_tokens?: number
          kind?: string
          organisation_id?: string
          output_tokens?: number
          reserved_tokens?: number
          site_id?: string | null
          started_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "ai_usage_company_same_organisation_fkey"
            columns: ["company_id", "organisation_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id", "organisation_id"]
          },
          {
            foreignKeyName: "ai_usage_organisation_id_fkey"
            columns: ["organisation_id"]
            isOneToOne: false
            referencedRelation: "organisations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ai_usage_site_same_company_fkey"
            columns: ["site_id", "company_id"]
            isOneToOne: false
            referencedRelation: "sites"
            referencedColumns: ["id", "company_id"]
          },
          {
            foreignKeyName: "ai_usage_site_same_organisation_fkey"
            columns: ["site_id", "organisation_id"]
            isOneToOne: false
            referencedRelation: "sites"
            referencedColumns: ["id", "organisation_id"]
          },
        ]
      }
      capability_grants: {
        Row: {
          capability: string
          company_id: string
          created_at: string
          granted_by: string | null
          organisation_id: string
          user_id: string
        }
        Insert: {
          capability: string
          company_id: string
          created_at?: string
          granted_by?: string | null
          organisation_id: string
          user_id: string
        }
        Update: {
          capability?: string
          company_id?: string
          created_at?: string
          granted_by?: string | null
          organisation_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "capability_grants_assignment_fkey"
            columns: ["company_id", "user_id"]
            isOneToOne: false
            referencedRelation: "company_assignments"
            referencedColumns: ["company_id", "user_id"]
          },
          {
            foreignKeyName: "capability_grants_organisation_fkey"
            columns: ["company_id", "organisation_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id", "organisation_id"]
          },
        ]
      }
      companies: {
        Row: {
          archived_at: string | null
          client_text_edits: boolean
          created_at: string
          id: string
          name: string
          organisation_id: string
        }
        Insert: {
          archived_at?: string | null
          client_text_edits?: boolean
          created_at?: string
          id?: string
          name: string
          organisation_id: string
        }
        Update: {
          archived_at?: string | null
          client_text_edits?: boolean
          created_at?: string
          id?: string
          name?: string
          organisation_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "companies_organisation_id_fkey"
            columns: ["organisation_id"]
            isOneToOne: false
            referencedRelation: "organisations"
            referencedColumns: ["id"]
          },
        ]
      }
      company_assignments: {
        Row: {
          assigned_by: string | null
          company_id: string
          created_at: string
          organisation_id: string
          user_id: string
        }
        Insert: {
          assigned_by?: string | null
          company_id: string
          created_at?: string
          organisation_id: string
          user_id: string
        }
        Update: {
          assigned_by?: string | null
          company_id?: string
          created_at?: string
          organisation_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "company_assignments_company_same_organisation_fkey"
            columns: ["company_id", "organisation_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id", "organisation_id"]
          },
          {
            foreignKeyName: "company_assignments_member_fkey"
            columns: ["organisation_id", "user_id"]
            isOneToOne: false
            referencedRelation: "memberships"
            referencedColumns: ["organisation_id", "user_id"]
          },
        ]
      }
      company_notes: {
        Row: {
          author_id: string
          body: string
          company_id: string
          created_at: string
          id: string
          organisation_id: string
        }
        Insert: {
          author_id: string
          body: string
          company_id: string
          created_at?: string
          id?: string
          organisation_id: string
        }
        Update: {
          author_id?: string
          body?: string
          company_id?: string
          created_at?: string
          id?: string
          organisation_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "company_notes_author_member_fkey"
            columns: ["organisation_id", "author_id"]
            isOneToOne: false
            referencedRelation: "memberships"
            referencedColumns: ["organisation_id", "user_id"]
          },
          {
            foreignKeyName: "company_notes_company_same_organisation_fkey"
            columns: ["company_id", "organisation_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id", "organisation_id"]
          },
        ]
      }
      email_outbox: {
        Row: {
          attempts: number
          company_id: string
          created_at: string
          from_address: string
          from_name: string
          html: string
          id: string
          kind: string
          last_error: string | null
          next_attempt_at: string
          organisation_id: string
          provider_message_id: string | null
          recipient_user_id: string
          sent_at: string | null
          source_id: string
          status: string
          subject: string
          text_body: string
        }
        Insert: {
          attempts?: number
          company_id: string
          created_at?: string
          from_address: string
          from_name: string
          html: string
          id?: string
          kind: string
          last_error?: string | null
          next_attempt_at?: string
          organisation_id: string
          provider_message_id?: string | null
          recipient_user_id: string
          sent_at?: string | null
          source_id: string
          status?: string
          subject: string
          text_body: string
        }
        Update: {
          attempts?: number
          company_id?: string
          created_at?: string
          from_address?: string
          from_name?: string
          html?: string
          id?: string
          kind?: string
          last_error?: string | null
          next_attempt_at?: string
          organisation_id?: string
          provider_message_id?: string | null
          recipient_user_id?: string
          sent_at?: string | null
          source_id?: string
          status?: string
          subject?: string
          text_body?: string
        }
        Relationships: []
      }
      export_events: {
        Row: {
          actor_id: string
          company_id: string
          created_at: string
          file_count: number | null
          id: string
          kind: string
          large: boolean | null
          note: string | null
          organisation_id: string
          seq: number
          site_id: string | null
          total_bytes: number | null
          version: number | null
        }
        Insert: {
          actor_id: string
          company_id: string
          created_at?: string
          file_count?: number | null
          id?: string
          kind: string
          large?: boolean | null
          note?: string | null
          organisation_id: string
          seq?: never
          site_id?: string | null
          total_bytes?: number | null
          version?: number | null
        }
        Update: {
          actor_id?: string
          company_id?: string
          created_at?: string
          file_count?: number | null
          id?: string
          kind?: string
          large?: boolean | null
          note?: string | null
          organisation_id?: string
          seq?: never
          site_id?: string | null
          total_bytes?: number | null
          version?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "export_events_actor_member_fkey"
            columns: ["organisation_id", "actor_id"]
            isOneToOne: false
            referencedRelation: "memberships"
            referencedColumns: ["organisation_id", "user_id"]
          },
          {
            foreignKeyName: "export_events_company_same_organisation_fkey"
            columns: ["company_id", "organisation_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id", "organisation_id"]
          },
          {
            foreignKeyName: "export_events_site_same_company_fkey"
            columns: ["site_id", "company_id"]
            isOneToOne: false
            referencedRelation: "sites"
            referencedColumns: ["id", "company_id"]
          },
          {
            foreignKeyName: "export_events_version_fkey"
            columns: ["site_id", "version"]
            isOneToOne: false
            referencedRelation: "site_versions"
            referencedColumns: ["site_id", "version"]
          },
        ]
      }
      memberships: {
        Row: {
          created_at: string
          organisation_id: string
          role: string
          user_id: string
        }
        Insert: {
          created_at?: string
          organisation_id: string
          role: string
          user_id: string
        }
        Update: {
          created_at?: string
          organisation_id?: string
          role?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "memberships_organisation_id_fkey"
            columns: ["organisation_id"]
            isOneToOne: false
            referencedRelation: "organisations"
            referencedColumns: ["id"]
          },
        ]
      }
      organisation_settings: {
        Row: {
          agency_name: string
          email_sender_address: string | null
          email_sender_name: string | null
          features: Json
          limits: Json
          logo_path: string | null
          organisation_id: string
          support_email: string | null
        }
        Insert: {
          agency_name: string
          email_sender_address?: string | null
          email_sender_name?: string | null
          features?: Json
          limits?: Json
          logo_path?: string | null
          organisation_id: string
          support_email?: string | null
        }
        Update: {
          agency_name?: string
          email_sender_address?: string | null
          email_sender_name?: string | null
          features?: Json
          limits?: Json
          logo_path?: string | null
          organisation_id?: string
          support_email?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "organisation_settings_organisation_id_fkey"
            columns: ["organisation_id"]
            isOneToOne: true
            referencedRelation: "organisations"
            referencedColumns: ["id"]
          },
        ]
      }
      organisations: {
        Row: {
          created_at: string
          id: string
          name: string
        }
        Insert: {
          created_at?: string
          id?: string
          name: string
        }
        Update: {
          created_at?: string
          id?: string
          name?: string
        }
        Relationships: []
      }
      review_comments: {
        Row: {
          author_id: string
          body: string
          company_id: string
          created_at: string
          id: string
          organisation_id: string
          page_slug: string | null
          parent_id: string | null
          pin_number: number | null
          point_x: number | null
          point_y: number | null
          quote: string | null
          resolved_at: string | null
          resolved_by: string | null
          section_id: string | null
          site_id: string
          version: number
        }
        Insert: {
          author_id: string
          body: string
          company_id: string
          created_at?: string
          id?: string
          organisation_id: string
          page_slug?: string | null
          parent_id?: string | null
          pin_number?: number | null
          point_x?: number | null
          point_y?: number | null
          quote?: string | null
          resolved_at?: string | null
          resolved_by?: string | null
          section_id?: string | null
          site_id: string
          version: number
        }
        Update: {
          author_id?: string
          body?: string
          company_id?: string
          created_at?: string
          id?: string
          organisation_id?: string
          page_slug?: string | null
          parent_id?: string | null
          pin_number?: number | null
          point_x?: number | null
          point_y?: number | null
          quote?: string | null
          resolved_at?: string | null
          resolved_by?: string | null
          section_id?: string | null
          site_id?: string
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "review_comments_author_member_fkey"
            columns: ["organisation_id", "author_id"]
            isOneToOne: false
            referencedRelation: "memberships"
            referencedColumns: ["organisation_id", "user_id"]
          },
          {
            foreignKeyName: "review_comments_company_same_organisation_fkey"
            columns: ["company_id", "organisation_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id", "organisation_id"]
          },
          {
            foreignKeyName: "review_comments_parent_same_site_fkey"
            columns: ["parent_id", "site_id"]
            isOneToOne: false
            referencedRelation: "review_comments"
            referencedColumns: ["id", "site_id"]
          },
          {
            foreignKeyName: "review_comments_site_same_company_fkey"
            columns: ["site_id", "company_id"]
            isOneToOne: false
            referencedRelation: "sites"
            referencedColumns: ["id", "company_id"]
          },
          {
            foreignKeyName: "review_comments_version_fkey"
            columns: ["site_id", "version"]
            isOneToOne: false
            referencedRelation: "site_versions"
            referencedColumns: ["site_id", "version"]
          },
        ]
      }
      review_events: {
        Row: {
          actor_id: string
          company_id: string
          created_at: string
          id: string
          kind: string
          note: string | null
          organisation_id: string
          seq: number
          site_id: string
          version: number
        }
        Insert: {
          actor_id: string
          company_id: string
          created_at?: string
          id?: string
          kind: string
          note?: string | null
          organisation_id: string
          seq?: never
          site_id: string
          version: number
        }
        Update: {
          actor_id?: string
          company_id?: string
          created_at?: string
          id?: string
          kind?: string
          note?: string | null
          organisation_id?: string
          seq?: never
          site_id?: string
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "review_events_actor_member_fkey"
            columns: ["organisation_id", "actor_id"]
            isOneToOne: false
            referencedRelation: "memberships"
            referencedColumns: ["organisation_id", "user_id"]
          },
          {
            foreignKeyName: "review_events_company_same_organisation_fkey"
            columns: ["company_id", "organisation_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id", "organisation_id"]
          },
          {
            foreignKeyName: "review_events_site_same_company_fkey"
            columns: ["site_id", "company_id"]
            isOneToOne: false
            referencedRelation: "sites"
            referencedColumns: ["id", "company_id"]
          },
          {
            foreignKeyName: "review_events_version_fkey"
            columns: ["site_id", "version"]
            isOneToOne: false
            referencedRelation: "site_versions"
            referencedColumns: ["site_id", "version"]
          },
        ]
      }
      section_grants: {
        Row: {
          company_id: string
          created_at: string
          granted_by: string | null
          organisation_id: string
          section_id: string
          site_id: string
          user_id: string
        }
        Insert: {
          company_id: string
          created_at?: string
          granted_by?: string | null
          organisation_id: string
          section_id: string
          site_id: string
          user_id: string
        }
        Update: {
          company_id?: string
          created_at?: string
          granted_by?: string | null
          organisation_id?: string
          section_id?: string
          site_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "section_grants_assignment_fkey"
            columns: ["company_id", "user_id"]
            isOneToOne: false
            referencedRelation: "company_assignments"
            referencedColumns: ["company_id", "user_id"]
          },
          {
            foreignKeyName: "section_grants_organisation_fkey"
            columns: ["company_id", "organisation_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id", "organisation_id"]
          },
          {
            foreignKeyName: "section_grants_site_fkey"
            columns: ["site_id", "company_id"]
            isOneToOne: false
            referencedRelation: "sites"
            referencedColumns: ["id", "company_id"]
          },
        ]
      }
      site_domains: {
        Row: {
          created_at: string
          host: string
          id: string
          live_at: string | null
          organisation_id: string
          site_id: string
          verification_token: string
          verified_at: string | null
        }
        Insert: {
          created_at?: string
          host: string
          id?: string
          live_at?: string | null
          organisation_id: string
          site_id: string
          verification_token: string
          verified_at?: string | null
        }
        Update: {
          created_at?: string
          host?: string
          id?: string
          live_at?: string | null
          organisation_id?: string
          site_id?: string
          verification_token?: string
          verified_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "site_domains_organisation_id_fkey"
            columns: ["organisation_id"]
            isOneToOne: false
            referencedRelation: "organisations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "site_domains_site_fkey"
            columns: ["site_id", "organisation_id"]
            isOneToOne: false
            referencedRelation: "sites"
            referencedColumns: ["id", "organisation_id"]
          },
        ]
      }
      site_versions: {
        Row: {
          author_id: string
          change_summary: string
          created_at: string
          id: string
          organisation_id: string
          site_id: string
          spec: Json
          version: number
        }
        Insert: {
          author_id: string
          change_summary?: string
          created_at?: string
          id?: string
          organisation_id: string
          site_id: string
          spec: Json
          version: number
        }
        Update: {
          author_id?: string
          change_summary?: string
          created_at?: string
          id?: string
          organisation_id?: string
          site_id?: string
          spec?: Json
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "site_versions_organisation_id_fkey"
            columns: ["organisation_id"]
            isOneToOne: false
            referencedRelation: "organisations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "site_versions_site_same_organisation_fkey"
            columns: ["site_id", "organisation_id"]
            isOneToOne: false
            referencedRelation: "sites"
            referencedColumns: ["id", "organisation_id"]
          },
        ]
      }
      sites: {
        Row: {
          archived_at: string | null
          company_id: string
          created_at: string
          id: string
          organisation_id: string
          published_changed_at: string | null
          published_changed_by: string | null
          published_version: number | null
        }
        Insert: {
          archived_at?: string | null
          company_id: string
          created_at?: string
          id?: string
          organisation_id: string
          published_changed_at?: string | null
          published_changed_by?: string | null
          published_version?: number | null
        }
        Update: {
          archived_at?: string | null
          company_id?: string
          created_at?: string
          id?: string
          organisation_id?: string
          published_changed_at?: string | null
          published_changed_by?: string | null
          published_version?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "sites_company_same_organisation_fkey"
            columns: ["company_id", "organisation_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id", "organisation_id"]
          },
          {
            foreignKeyName: "sites_organisation_id_fkey"
            columns: ["organisation_id"]
            isOneToOne: false
            referencedRelation: "organisations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sites_published_version_fkey"
            columns: ["id", "published_version"]
            isOneToOne: false
            referencedRelation: "site_versions"
            referencedColumns: ["site_id", "version"]
          },
        ]
      }
      text_edits: {
        Row: {
          after_text: string
          author_id: string
          base_version: number
          before_text: string
          company_id: string
          created_at: string
          decided_at: string | null
          decided_by: string | null
          decision_note: string | null
          id: string
          organisation_id: string
          path: string
          section_id: string
          site_id: string
          status: string
        }
        Insert: {
          after_text: string
          author_id: string
          base_version: number
          before_text: string
          company_id: string
          created_at?: string
          decided_at?: string | null
          decided_by?: string | null
          decision_note?: string | null
          id?: string
          organisation_id: string
          path: string
          section_id: string
          site_id: string
          status?: string
        }
        Update: {
          after_text?: string
          author_id?: string
          base_version?: number
          before_text?: string
          company_id?: string
          created_at?: string
          decided_at?: string | null
          decided_by?: string | null
          decision_note?: string | null
          id?: string
          organisation_id?: string
          path?: string
          section_id?: string
          site_id?: string
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "text_edits_author_member_fkey"
            columns: ["organisation_id", "author_id"]
            isOneToOne: false
            referencedRelation: "memberships"
            referencedColumns: ["organisation_id", "user_id"]
          },
          {
            foreignKeyName: "text_edits_company_same_organisation_fkey"
            columns: ["company_id", "organisation_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id", "organisation_id"]
          },
          {
            foreignKeyName: "text_edits_decider_member_fkey"
            columns: ["organisation_id", "decided_by"]
            isOneToOne: false
            referencedRelation: "memberships"
            referencedColumns: ["organisation_id", "user_id"]
          },
          {
            foreignKeyName: "text_edits_site_same_company_fkey"
            columns: ["site_id", "company_id"]
            isOneToOne: false
            referencedRelation: "sites"
            referencedColumns: ["id", "company_id"]
          },
          {
            foreignKeyName: "text_edits_version_fkey"
            columns: ["site_id", "base_version"]
            isOneToOne: false
            referencedRelation: "site_versions"
            referencedColumns: ["site_id", "version"]
          },
        ]
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      ai_usage_snapshot: {
        Args: {
          p_day_start: string
          p_exclude_id?: string
          p_hour_start: string
          p_month_start: string
          p_organisation_id: string
          p_site_id?: string
          p_stale_before: string
        }
        Returns: {
          day_requests: number
          month_tokens: number
          site_hour_requests: number
          site_in_flight: number
        }[]
      }
      ai_usage_totals: {
        Args: { p_from: string; p_organisation_id: string; p_to: string }
        Returns: {
          calls: number
          company_id: string
          input_tokens: number
          output_tokens: number
          requests: number
          unfinished: number
        }[]
      }
      can_read_media: { Args: { name: string }; Returns: boolean }
      can_view_company: {
        Args: { company: string; org: string }
        Returns: boolean
      }
      can_view_site: { Args: { site: string }; Returns: boolean }
      can_write_media: { Args: { name: string }; Returns: boolean }
      claim_email_outbox: {
        Args: {
          batch_size: number
          lease_seconds: number
          max_attempts: number
        }
        Returns: {
          attempts: number
          company_id: string
          created_at: string
          from_address: string
          from_name: string
          html: string
          id: string
          kind: string
          last_error: string | null
          next_attempt_at: string
          organisation_id: string
          provider_message_id: string | null
          recipient_user_id: string
          sent_at: string | null
          source_id: string
          status: string
          subject: string
          text_body: string
        }[]
        SetofOptions: {
          from: "*"
          to: "email_outbox"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      create_site: {
        Args: {
          p_author_id: string
          p_change_summary: string
          p_company_id: string
          p_organisation_id: string
          p_site_id: string
          p_spec: Json
        }
        Returns: string
      }
      erase_company: { Args: { target: string }; Returns: Json }
      erase_person: { Args: { person: string }; Returns: Json }
      erased_person_id: { Args: never; Returns: string }
      has_org_role: { Args: { org: string; roles: string[] }; Returns: boolean }
      is_org_member: { Args: { org: string }; Returns: boolean }
      keepalive: { Args: never; Returns: string }
      media_object_company: { Args: { name: string }; Returns: string }
      media_object_org: { Args: { name: string }; Returns: string }
      member_role: { Args: { org: string; person: string }; Returns: string }
      published_site: {
        Args: { p_site_id: string }
        Returns: {
          organisation_id: string
          site_id: string
          spec: Json
          version: number
        }[]
      }
      published_site_by_host: {
        Args: { p_host: string }
        Returns: {
          organisation_id: string
          site_id: string
          spec: Json
          version: number
        }[]
      }
      site_live_host: { Args: { p_site_id: string }; Returns: string }
      spec_content_keys: { Args: { spec: Json }; Returns: string[] }
      spec_nav_count: { Args: { list: string; spec: Json }; Returns: number }
    }
    Enums: {
      [_ in never]: never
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
  graphql_public: {
    Enums: {},
  },
  public: {
    Enums: {},
  },
} as const

