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
    PostgrestVersion: "14.1"
  }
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
      access_request_email_jobs: {
        Row: {
          attempts: number
          claim_token: string | null
          claimed_at: string | null
          created_at: string
          delivered_to: string[]
          event: string
          id: string
          last_error: string | null
          next_attempt_at: string
          request_id: string
          request_kind: string
          sent_at: string | null
          status: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          attempts?: number
          claim_token?: string | null
          claimed_at?: string | null
          created_at?: string
          delivered_to?: string[]
          event: string
          id?: string
          last_error?: string | null
          next_attempt_at?: string
          request_id: string
          request_kind: string
          sent_at?: string | null
          status?: string
          updated_at?: string
        }
        Update: {
          attempts?: number
          claim_token?: string | null
          claimed_at?: string | null
          created_at?: string
          delivered_to?: string[]
          event?: string
          id?: string
          last_error?: string | null
          next_attempt_at?: string
          request_id?: string
          request_kind?: string
          sent_at?: string | null
          status?: string
          updated_at?: string
        }
        Relationships: []
      }
      achievements: {
        Row: {
          certificate_number: string | null
          created_at: string | null
          date_earned: string | null
          dog_id: string
          id: string
          notes: string | null
          organization: string | null
          sport: string | null
          title: string
        }
        ComputedFields: never
        Insert: {
          certificate_number?: string | null
          created_at?: string | null
          date_earned?: string | null
          dog_id: string
          id?: string
          notes?: string | null
          organization?: string | null
          sport?: string | null
          title: string
        }
        Update: {
          certificate_number?: string | null
          created_at?: string | null
          date_earned?: string | null
          dog_id?: string
          id?: string
          notes?: string | null
          organization?: string | null
          sport?: string | null
          title?: string
        }
        Relationships: [
          {
            foreignKeyName: "achievements_dog_id_fkey"
            columns: ["dog_id"]
            isOneToOne: false
            referencedRelation: "dogs"
            referencedColumns: ["id"]
          },
        ]
      }
      activity_log: {
        Row: {
          action_type: string
          actor_id: string | null
          actor_name: string | null
          created_at: string
          description: string
          id: string
          metadata: Json | null
          record_id: string | null
          record_type: string | null
          trial_id: string | null
        }
        ComputedFields: never
        Insert: {
          action_type: string
          actor_id?: string | null
          actor_name?: string | null
          created_at?: string
          description: string
          id?: string
          metadata?: Json | null
          record_id?: string | null
          record_type?: string | null
          trial_id?: string | null
        }
        Update: {
          action_type?: string
          actor_id?: string | null
          actor_name?: string | null
          created_at?: string
          description?: string
          id?: string
          metadata?: Json | null
          record_id?: string | null
          record_type?: string | null
          trial_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "activity_log_trial_id_fkey"
            columns: ["trial_id"]
            isOneToOne: false
            referencedRelation: "trials"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "activity_log_trial_id_fkey"
            columns: ["trial_id"]
            isOneToOne: false
            referencedRelation: "view_breed_stats"
            referencedColumns: ["trial_id"]
          },
          {
            foreignKeyName: "activity_log_trial_id_fkey"
            columns: ["trial_id"]
            isOneToOne: false
            referencedRelation: "view_clean_sweep_dogs"
            referencedColumns: ["trial_id"]
          },
          {
            foreignKeyName: "activity_log_trial_id_fkey"
            columns: ["trial_id"]
            isOneToOne: false
            referencedRelation: "view_fastest_times"
            referencedColumns: ["trial_id"]
          },
          {
            foreignKeyName: "activity_log_trial_id_fkey"
            columns: ["trial_id"]
            isOneToOne: false
            referencedRelation: "view_judge_stats"
            referencedColumns: ["trial_id"]
          },
          {
            foreignKeyName: "activity_log_trial_id_fkey"
            columns: ["trial_id"]
            isOneToOne: false
            referencedRelation: "view_myk9q_entries"
            referencedColumns: ["trial_id"]
          },
          {
            foreignKeyName: "activity_log_trial_id_fkey"
            columns: ["trial_id"]
            isOneToOne: false
            referencedRelation: "view_stats_summary"
            referencedColumns: ["trial_id"]
          },
        ]
      }
      allergies: {
        Row: {
          allergen: string
          created_at: string | null
          diagnosed_date: string | null
          dog_id: string
          id: string
          notes: string | null
          reaction: string | null
          severity: string | null
        }
        ComputedFields: never
        Insert: {
          allergen: string
          created_at?: string | null
          diagnosed_date?: string | null
          dog_id: string
          id?: string
          notes?: string | null
          reaction?: string | null
          severity?: string | null
        }
        Update: {
          allergen?: string
          created_at?: string | null
          diagnosed_date?: string | null
          dog_id?: string
          id?: string
          notes?: string | null
          reaction?: string | null
          severity?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "allergies_dog_id_fkey"
            columns: ["dog_id"]
            isOneToOne: false
            referencedRelation: "dogs"
            referencedColumns: ["id"]
          },
        ]
      }
      analytics_events: {
        Row: {
          created_at: string
          event_type: string
          id: string
          metadata: Json | null
          page: string
          section_name: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          event_type: string
          id?: string
          metadata?: Json | null
          page: string
          section_name: string
          user_id?: string
        }
        Update: {
          created_at?: string
          event_type?: string
          id?: string
          metadata?: Json | null
          page?: string
          section_name?: string
          user_id?: string
        }
        Relationships: []
      }
      announcement_reads: {
        Row: {
          announcement_id: string
          id: string
          read_at: string | null
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          announcement_id: string
          id?: string
          read_at?: string | null
          user_id?: string | null
        }
        Update: {
          announcement_id?: string
          id?: string
          read_at?: string | null
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "announcement_reads_announcement_id_fkey"
            columns: ["announcement_id"]
            isOneToOne: false
            referencedRelation: "announcements"
            referencedColumns: ["id"]
          },
        ]
      }
      announcements: {
        Row: {
          content: string
          created_at: string | null
          expires_at: string | null
          id: string
          is_published: boolean | null
          license_key: string | null
          priority: string | null
          published_at: string | null
          show_id: string | null
          target_audience: string[] | null
          title: string
          trial_id: string | null
          type: string | null
          updated_at: string | null
        }
        ComputedFields: never
        Insert: {
          content: string
          created_at?: string | null
          expires_at?: string | null
          id?: string
          is_published?: boolean | null
          license_key?: string | null
          priority?: string | null
          published_at?: string | null
          show_id?: string | null
          target_audience?: string[] | null
          title: string
          trial_id?: string | null
          type?: string | null
          updated_at?: string | null
        }
        Update: {
          content?: string
          created_at?: string | null
          expires_at?: string | null
          id?: string
          is_published?: boolean | null
          license_key?: string | null
          priority?: string | null
          published_at?: string | null
          show_id?: string | null
          target_audience?: string[] | null
          title?: string
          trial_id?: string | null
          type?: string | null
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "announcements_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "shows"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "announcements_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_breed_stats"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "announcements_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_clean_sweep_dogs"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "announcements_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_fastest_times"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "announcements_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_judge_stats"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "announcements_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_myk9q_entries"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "announcements_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_stats_summary"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "announcements_trial_id_fkey"
            columns: ["trial_id"]
            isOneToOne: false
            referencedRelation: "trials"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "announcements_trial_id_fkey"
            columns: ["trial_id"]
            isOneToOne: false
            referencedRelation: "view_breed_stats"
            referencedColumns: ["trial_id"]
          },
          {
            foreignKeyName: "announcements_trial_id_fkey"
            columns: ["trial_id"]
            isOneToOne: false
            referencedRelation: "view_clean_sweep_dogs"
            referencedColumns: ["trial_id"]
          },
          {
            foreignKeyName: "announcements_trial_id_fkey"
            columns: ["trial_id"]
            isOneToOne: false
            referencedRelation: "view_fastest_times"
            referencedColumns: ["trial_id"]
          },
          {
            foreignKeyName: "announcements_trial_id_fkey"
            columns: ["trial_id"]
            isOneToOne: false
            referencedRelation: "view_judge_stats"
            referencedColumns: ["trial_id"]
          },
          {
            foreignKeyName: "announcements_trial_id_fkey"
            columns: ["trial_id"]
            isOneToOne: false
            referencedRelation: "view_myk9q_entries"
            referencedColumns: ["trial_id"]
          },
          {
            foreignKeyName: "announcements_trial_id_fkey"
            columns: ["trial_id"]
            isOneToOne: false
            referencedRelation: "view_stats_summary"
            referencedColumns: ["trial_id"]
          },
        ]
      }
      app_presence: {
        Row: {
          last_seen_at: string
          show_id: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          last_seen_at?: string
          show_id?: string | null
          user_id: string
        }
        Update: {
          last_seen_at?: string
          show_id?: string | null
          user_id?: string
        }
        Relationships: []
      }
      app_signed_out_presence: {
        Row: {
          device_id: string
          last_seen_at: string
          show_id: string | null
        }
        ComputedFields: never
        Insert: {
          device_id: string
          last_seen_at?: string
          show_id?: string | null
        }
        Update: {
          device_id?: string
          last_seen_at?: string
          show_id?: string | null
        }
        Relationships: []
      }
      armbands: {
        Row: {
          armband_number: string
          assigned_at: string | null
          created_at: string | null
          dog_id: string | null
          entry_id: string | null
          id: string
          is_available: boolean | null
          show_id: string
          trial_id: string | null
          updated_at: string
          version: number
        }
        ComputedFields: never
        Insert: {
          armband_number: string
          assigned_at?: string | null
          created_at?: string | null
          dog_id?: string | null
          entry_id?: string | null
          id?: string
          is_available?: boolean | null
          show_id: string
          trial_id?: string | null
          updated_at?: string
          version?: number
        }
        Update: {
          armband_number?: string
          assigned_at?: string | null
          created_at?: string | null
          dog_id?: string | null
          entry_id?: string | null
          id?: string
          is_available?: boolean | null
          show_id?: string
          trial_id?: string | null
          updated_at?: string
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "armbands_dog_id_fkey"
            columns: ["dog_id"]
            isOneToOne: false
            referencedRelation: "dogs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "armbands_entry_id_fkey"
            columns: ["entry_id"]
            isOneToOne: false
            referencedRelation: "entries"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "armbands_entry_id_fkey"
            columns: ["entry_id"]
            isOneToOne: false
            referencedRelation: "view_authenticated_entry_results"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "armbands_entry_id_fkey"
            columns: ["entry_id"]
            isOneToOne: false
            referencedRelation: "view_authenticated_entry_results_replication"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "armbands_entry_id_fkey"
            columns: ["entry_id"]
            isOneToOne: false
            referencedRelation: "view_entry_with_results"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "armbands_entry_id_fkey"
            columns: ["entry_id"]
            isOneToOne: false
            referencedRelation: "view_fastest_times"
            referencedColumns: ["entry_id"]
          },
          {
            foreignKeyName: "armbands_entry_id_fkey"
            columns: ["entry_id"]
            isOneToOne: false
            referencedRelation: "view_myk9q_entries"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "armbands_entry_id_fkey"
            columns: ["entry_id"]
            isOneToOne: false
            referencedRelation: "view_own_entry_results"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "armbands_entry_id_fkey"
            columns: ["entry_id"]
            isOneToOne: false
            referencedRelation: "view_stats_summary"
            referencedColumns: ["entry_id"]
          },
          {
            foreignKeyName: "armbands_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "shows"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "armbands_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_breed_stats"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "armbands_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_clean_sweep_dogs"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "armbands_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_fastest_times"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "armbands_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_judge_stats"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "armbands_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_myk9q_entries"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "armbands_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_stats_summary"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "armbands_trial_id_fkey"
            columns: ["trial_id"]
            isOneToOne: false
            referencedRelation: "trials"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "armbands_trial_id_fkey"
            columns: ["trial_id"]
            isOneToOne: false
            referencedRelation: "view_breed_stats"
            referencedColumns: ["trial_id"]
          },
          {
            foreignKeyName: "armbands_trial_id_fkey"
            columns: ["trial_id"]
            isOneToOne: false
            referencedRelation: "view_clean_sweep_dogs"
            referencedColumns: ["trial_id"]
          },
          {
            foreignKeyName: "armbands_trial_id_fkey"
            columns: ["trial_id"]
            isOneToOne: false
            referencedRelation: "view_fastest_times"
            referencedColumns: ["trial_id"]
          },
          {
            foreignKeyName: "armbands_trial_id_fkey"
            columns: ["trial_id"]
            isOneToOne: false
            referencedRelation: "view_judge_stats"
            referencedColumns: ["trial_id"]
          },
          {
            foreignKeyName: "armbands_trial_id_fkey"
            columns: ["trial_id"]
            isOneToOne: false
            referencedRelation: "view_myk9q_entries"
            referencedColumns: ["trial_id"]
          },
          {
            foreignKeyName: "armbands_trial_id_fkey"
            columns: ["trial_id"]
            isOneToOne: false
            referencedRelation: "view_stats_summary"
            referencedColumns: ["trial_id"]
          },
        ]
      }
      askq_unanswered_questions: {
        Row: {
          created_at: string
          id: string
          question: string
          route: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          question: string
          route?: string | null
        }
        Update: {
          created_at?: string
          id?: string
          question?: string
          route?: string | null
        }
        Relationships: []
      }
      calendar_feed_tokens: {
        Row: {
          created_at: string
          id: string
          last_fetched_at: string | null
          revoked_at: string | null
          show_id: string
          token: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          last_fetched_at?: string | null
          revoked_at?: string | null
          show_id: string
          token: string
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          last_fetched_at?: string | null
          revoked_at?: string | null
          show_id?: string
          token?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "calendar_feed_tokens_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "shows"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "calendar_feed_tokens_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_breed_stats"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "calendar_feed_tokens_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_clean_sweep_dogs"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "calendar_feed_tokens_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_fastest_times"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "calendar_feed_tokens_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_judge_stats"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "calendar_feed_tokens_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_myk9q_entries"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "calendar_feed_tokens_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_stats_summary"
            referencedColumns: ["show_id"]
          },
        ]
      }
      card_page_reservations: {
        Row: {
          amount_cents: number
          money_root_entry_id: string
          page_id: string
          reserved_at: string
          stripe_checkout_session_id: string | null
        }
        ComputedFields: never
        Insert: {
          amount_cents: number
          money_root_entry_id: string
          page_id: string
          reserved_at?: string
          stripe_checkout_session_id?: string | null
        }
        Update: {
          amount_cents?: number
          money_root_entry_id?: string
          page_id?: string
          reserved_at?: string
          stripe_checkout_session_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "card_page_reservations_money_root_entry_id_fkey"
            columns: ["money_root_entry_id"]
            isOneToOne: false
            referencedRelation: "entries"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "card_page_reservations_money_root_entry_id_fkey"
            columns: ["money_root_entry_id"]
            isOneToOne: false
            referencedRelation: "view_authenticated_entry_results"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "card_page_reservations_money_root_entry_id_fkey"
            columns: ["money_root_entry_id"]
            isOneToOne: false
            referencedRelation: "view_authenticated_entry_results_replication"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "card_page_reservations_money_root_entry_id_fkey"
            columns: ["money_root_entry_id"]
            isOneToOne: false
            referencedRelation: "view_entry_with_results"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "card_page_reservations_money_root_entry_id_fkey"
            columns: ["money_root_entry_id"]
            isOneToOne: false
            referencedRelation: "view_fastest_times"
            referencedColumns: ["entry_id"]
          },
          {
            foreignKeyName: "card_page_reservations_money_root_entry_id_fkey"
            columns: ["money_root_entry_id"]
            isOneToOne: false
            referencedRelation: "view_myk9q_entries"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "card_page_reservations_money_root_entry_id_fkey"
            columns: ["money_root_entry_id"]
            isOneToOne: false
            referencedRelation: "view_own_entry_results"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "card_page_reservations_money_root_entry_id_fkey"
            columns: ["money_root_entry_id"]
            isOneToOne: false
            referencedRelation: "view_stats_summary"
            referencedColumns: ["entry_id"]
          },
        ]
      }
      cart_checkout_leases: {
        Row: {
          cart_id: string
          lease_id: string
          lease_until: string
        }
        ComputedFields: never
        Insert: {
          cart_id: string
          lease_id: string
          lease_until: string
        }
        Update: {
          cart_id?: string
          lease_id?: string
          lease_until?: string
        }
        Relationships: [
          {
            foreignKeyName: "cart_checkout_leases_cart_id_fkey"
            columns: ["cart_id"]
            isOneToOne: true
            referencedRelation: "entry_carts"
            referencedColumns: ["id"]
          },
        ]
      }
      cart_fulfillment_lines: {
        Row: {
          cart_item_id: string
          class_id: string
          dog_id: string
          entry_id: string | null
          error_message: string | null
          existing_entry_id: string | null
          handler_id: string | null
          handler_name: string | null
          jump_height: string | null
          junior_fee_declared: boolean
          line_amount_cents: number
          line_no: number
          outcome: string | null
          paid_entry_id: string | null
          resolved_at: string | null
          special_requests: string | null
          stripe_checkout_session_id: string
          trial_id: string | null
          waitlist_entry_id: string | null
        }
        ComputedFields: never
        Insert: {
          cart_item_id: string
          class_id: string
          dog_id: string
          entry_id?: string | null
          error_message?: string | null
          existing_entry_id?: string | null
          handler_id?: string | null
          handler_name?: string | null
          jump_height?: string | null
          junior_fee_declared?: boolean
          line_amount_cents: number
          line_no: number
          outcome?: string | null
          paid_entry_id?: string | null
          resolved_at?: string | null
          special_requests?: string | null
          stripe_checkout_session_id: string
          trial_id?: string | null
          waitlist_entry_id?: string | null
        }
        Update: {
          cart_item_id?: string
          class_id?: string
          dog_id?: string
          entry_id?: string | null
          error_message?: string | null
          existing_entry_id?: string | null
          handler_id?: string | null
          handler_name?: string | null
          jump_height?: string | null
          junior_fee_declared?: boolean
          line_amount_cents?: number
          line_no?: number
          outcome?: string | null
          paid_entry_id?: string | null
          resolved_at?: string | null
          special_requests?: string | null
          stripe_checkout_session_id?: string
          trial_id?: string | null
          waitlist_entry_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "cart_fulfillment_lines_stripe_checkout_session_id_fkey"
            columns: ["stripe_checkout_session_id"]
            isOneToOne: false
            referencedRelation: "cart_fulfillments"
            referencedColumns: ["stripe_checkout_session_id"]
          },
        ]
      }
      cart_fulfillments: {
        Row: {
          cart_id: string | null
          completed_at: string | null
          created_at: string
          exhibitor_id: string
          receipt_sent_at: string | null
          show_id: string
          stripe_checkout_session_id: string
          stripe_payment_intent_id: string
        }
        ComputedFields: never
        Insert: {
          cart_id?: string | null
          completed_at?: string | null
          created_at?: string
          exhibitor_id: string
          receipt_sent_at?: string | null
          show_id: string
          stripe_checkout_session_id: string
          stripe_payment_intent_id: string
        }
        Update: {
          cart_id?: string | null
          completed_at?: string | null
          created_at?: string
          exhibitor_id?: string
          receipt_sent_at?: string | null
          show_id?: string
          stripe_checkout_session_id?: string
          stripe_payment_intent_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "cart_fulfillments_cart_id_fkey"
            columns: ["cart_id"]
            isOneToOne: false
            referencedRelation: "entry_carts"
            referencedColumns: ["id"]
          },
        ]
      }
      cart_spot_holds: {
        Row: {
          cart_id: string
          cart_item_id: string
          class_id: string
          created_at: string
          expires_at: string
          id: string
          release_reason: string | null
          released_at: string | null
          stripe_checkout_session_id: string | null
        }
        ComputedFields: never
        Insert: {
          cart_id: string
          cart_item_id: string
          class_id: string
          created_at?: string
          expires_at: string
          id?: string
          release_reason?: string | null
          released_at?: string | null
          stripe_checkout_session_id?: string | null
        }
        Update: {
          cart_id?: string
          cart_item_id?: string
          class_id?: string
          created_at?: string
          expires_at?: string
          id?: string
          release_reason?: string | null
          released_at?: string | null
          stripe_checkout_session_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "cart_spot_holds_cart_id_fkey"
            columns: ["cart_id"]
            isOneToOne: false
            referencedRelation: "entry_carts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cart_spot_holds_cart_item_id_fkey"
            columns: ["cart_item_id"]
            isOneToOne: false
            referencedRelation: "entry_cart_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cart_spot_holds_class_id_fkey"
            columns: ["class_id"]
            isOneToOne: false
            referencedRelation: "classes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cart_spot_holds_class_id_fkey"
            columns: ["class_id"]
            isOneToOne: false
            referencedRelation: "view_breed_stats"
            referencedColumns: ["class_id"]
          },
          {
            foreignKeyName: "cart_spot_holds_class_id_fkey"
            columns: ["class_id"]
            isOneToOne: false
            referencedRelation: "view_fastest_times"
            referencedColumns: ["class_id"]
          },
          {
            foreignKeyName: "cart_spot_holds_class_id_fkey"
            columns: ["class_id"]
            isOneToOne: false
            referencedRelation: "view_myk9q_entries"
            referencedColumns: ["class_id"]
          },
          {
            foreignKeyName: "cart_spot_holds_class_id_fkey"
            columns: ["class_id"]
            isOneToOne: false
            referencedRelation: "view_stats_summary"
            referencedColumns: ["class_id"]
          },
        ]
      }
      chatbot_feedback: {
        Row: {
          ai_response: string | null
          created_at: string | null
          id: string
          license_key: string | null
          query_log_id: string | null
          question: string | null
          rating: number | null
          report_text: string | null
          show_id: number | null
          tools_used: string[] | null
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          ai_response?: string | null
          created_at?: string | null
          id?: string
          license_key?: string | null
          query_log_id?: string | null
          question?: string | null
          rating?: number | null
          report_text?: string | null
          show_id?: number | null
          tools_used?: string[] | null
          user_id?: string | null
        }
        Update: {
          ai_response?: string | null
          created_at?: string | null
          id?: string
          license_key?: string | null
          query_log_id?: string | null
          question?: string | null
          rating?: number | null
          report_text?: string | null
          show_id?: number | null
          tools_used?: string[] | null
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "chatbot_feedback_query_log_id_fkey"
            columns: ["query_log_id"]
            isOneToOne: false
            referencedRelation: "chatbot_query_log"
            referencedColumns: ["id"]
          },
        ]
      }
      chatbot_query_log: {
        Row: {
          app_source: string
          created_at: string | null
          id: string
          license_key: string | null
          organization_code: string | null
          query: string
          response_time_ms: number | null
          sport_code: string | null
          tools_used: string[] | null
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          app_source?: string
          created_at?: string | null
          id?: string
          license_key?: string | null
          organization_code?: string | null
          query: string
          response_time_ms?: number | null
          sport_code?: string | null
          tools_used?: string[] | null
          user_id?: string | null
        }
        Update: {
          app_source?: string
          created_at?: string | null
          id?: string
          license_key?: string | null
          organization_code?: string | null
          query?: string
          response_time_ms?: number | null
          sport_code?: string | null
          tools_used?: string[] | null
          user_id?: string | null
        }
        Relationships: []
      }
      class_judge_departures: {
        Row: {
          auto_email_enabled: boolean
          class_id: string
          left_at: string
          left_person_id: string
          notified_person_ids: string[]
          resolved_judge_id: string | null
        }
        ComputedFields: never
        Insert: {
          auto_email_enabled?: boolean
          class_id: string
          left_at?: string
          left_person_id: string
          notified_person_ids?: string[]
          resolved_judge_id?: string | null
        }
        Update: {
          auto_email_enabled?: boolean
          class_id?: string
          left_at?: string
          left_person_id?: string
          notified_person_ids?: string[]
          resolved_judge_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "class_judge_departures_class_id_fkey"
            columns: ["class_id"]
            isOneToOne: true
            referencedRelation: "classes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "class_judge_departures_class_id_fkey"
            columns: ["class_id"]
            isOneToOne: true
            referencedRelation: "view_breed_stats"
            referencedColumns: ["class_id"]
          },
          {
            foreignKeyName: "class_judge_departures_class_id_fkey"
            columns: ["class_id"]
            isOneToOne: true
            referencedRelation: "view_fastest_times"
            referencedColumns: ["class_id"]
          },
          {
            foreignKeyName: "class_judge_departures_class_id_fkey"
            columns: ["class_id"]
            isOneToOne: true
            referencedRelation: "view_myk9q_entries"
            referencedColumns: ["class_id"]
          },
          {
            foreignKeyName: "class_judge_departures_class_id_fkey"
            columns: ["class_id"]
            isOneToOne: true
            referencedRelation: "view_stats_summary"
            referencedColumns: ["class_id"]
          },
          {
            foreignKeyName: "class_judge_departures_resolved_judge_id_fkey"
            columns: ["resolved_judge_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
        ]
      }
      class_visibility_overrides: {
        Row: {
          class_id: string
          faults_timing: string | null
          placement_timing: string | null
          preset: string | null
          qualification_timing: string | null
          self_checkin_enabled: boolean | null
          time_timing: string | null
          updated_at: string | null
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          class_id: string
          faults_timing?: string | null
          placement_timing?: string | null
          preset?: string | null
          qualification_timing?: string | null
          self_checkin_enabled?: boolean | null
          time_timing?: string | null
          updated_at?: string | null
          updated_by?: string | null
        }
        Update: {
          class_id?: string
          faults_timing?: string | null
          placement_timing?: string | null
          preset?: string | null
          qualification_timing?: string | null
          self_checkin_enabled?: boolean | null
          time_timing?: string | null
          updated_at?: string | null
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "class_visibility_overrides_class_id_fkey"
            columns: ["class_id"]
            isOneToOne: true
            referencedRelation: "classes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "class_visibility_overrides_class_id_fkey"
            columns: ["class_id"]
            isOneToOne: true
            referencedRelation: "view_breed_stats"
            referencedColumns: ["class_id"]
          },
          {
            foreignKeyName: "class_visibility_overrides_class_id_fkey"
            columns: ["class_id"]
            isOneToOne: true
            referencedRelation: "view_fastest_times"
            referencedColumns: ["class_id"]
          },
          {
            foreignKeyName: "class_visibility_overrides_class_id_fkey"
            columns: ["class_id"]
            isOneToOne: true
            referencedRelation: "view_myk9q_entries"
            referencedColumns: ["class_id"]
          },
          {
            foreignKeyName: "class_visibility_overrides_class_id_fkey"
            columns: ["class_id"]
            isOneToOne: true
            referencedRelation: "view_stats_summary"
            referencedColumns: ["class_id"]
          },
        ]
      }
      classes: {
        Row: {
          actual_end_time: string | null
          actual_start_time: string | null
          age_max: number | null
          age_min: number | null
          allow_waitlist: boolean | null
          breed_restrictions: string[] | null
          checked_in_count: number | null
          class_number: string | null
          competition_type: string | null
          created_at: string | null
          deleted_at: string | null
          deleted_by: string | null
          description: string | null
          display_order: number | null
          distraction_count: number | null
          dogs_ahead_notification_count: number | null
          element: string | null
          entry_fee: number | null
          estimated_duration: number | null
          handler_age_max: number | null
          handler_age_min: number | null
          has_blank: boolean | null
          height_max: number | null
          height_min: number | null
          hides_known: boolean | null
          id: string
          is_results_reviewed: boolean | null
          is_scoring_finalized: boolean | null
          judge_signed_off_at: string | null
          judge_signed_off_by: string | null
          judging_seconds_per_dog: number | null
          jump_heights: string[] | null
          level: string | null
          max_dogs_per_handler: number | null
          max_entries: number | null
          max_faults: number | null
          name: string
          num_areas: number | null
          num_hides: number | null
          qualifying_threshold: number | null
          reopened_after_closeout_at: string | null
          results_inputs_updated_at: string | null
          results_released_at: string | null
          results_released_by: string | null
          results_verified_at: string | null
          results_verified_by: string | null
          results_verified_fingerprint: string | null
          revised_expected_start: string | null
          ring: string | null
          ring_phase: string | null
          ring_phase_time: string | null
          scored_count: number | null
          scores_on_paper: boolean | null
          section: string | null
          start_time: string | null
          status: string | null
          status_before_close: string | null
          status_source: string
          time_limit_area2_seconds: number | null
          time_limit_area3_seconds: number | null
          time_limit_seconds: number | null
          time_limit_set_at: string | null
          timer_mode: string | null
          total_entries_count: number | null
          trial_id: string
          updated_at: string | null
          version: number
        }
        ComputedFields: never
        Insert: {
          actual_end_time?: string | null
          actual_start_time?: string | null
          age_max?: number | null
          age_min?: number | null
          allow_waitlist?: boolean | null
          breed_restrictions?: string[] | null
          checked_in_count?: number | null
          class_number?: string | null
          competition_type?: string | null
          created_at?: string | null
          deleted_at?: string | null
          deleted_by?: string | null
          description?: string | null
          display_order?: number | null
          distraction_count?: number | null
          dogs_ahead_notification_count?: number | null
          element?: string | null
          entry_fee?: number | null
          estimated_duration?: number | null
          handler_age_max?: number | null
          handler_age_min?: number | null
          has_blank?: boolean | null
          height_max?: number | null
          height_min?: number | null
          hides_known?: boolean | null
          id?: string
          is_results_reviewed?: boolean | null
          is_scoring_finalized?: boolean | null
          judge_signed_off_at?: string | null
          judge_signed_off_by?: string | null
          judging_seconds_per_dog?: number | null
          jump_heights?: string[] | null
          level?: string | null
          max_dogs_per_handler?: number | null
          max_entries?: number | null
          max_faults?: number | null
          name: string
          num_areas?: number | null
          num_hides?: number | null
          qualifying_threshold?: number | null
          reopened_after_closeout_at?: string | null
          results_inputs_updated_at?: string | null
          results_released_at?: string | null
          results_released_by?: string | null
          results_verified_at?: string | null
          results_verified_by?: string | null
          results_verified_fingerprint?: string | null
          revised_expected_start?: string | null
          ring?: string | null
          ring_phase?: string | null
          ring_phase_time?: string | null
          scored_count?: number | null
          scores_on_paper?: boolean | null
          section?: string | null
          start_time?: string | null
          status?: string | null
          status_before_close?: string | null
          status_source?: string
          time_limit_area2_seconds?: number | null
          time_limit_area3_seconds?: number | null
          time_limit_seconds?: number | null
          time_limit_set_at?: string | null
          timer_mode?: string | null
          total_entries_count?: number | null
          trial_id: string
          updated_at?: string | null
          version?: number
        }
        Update: {
          actual_end_time?: string | null
          actual_start_time?: string | null
          age_max?: number | null
          age_min?: number | null
          allow_waitlist?: boolean | null
          breed_restrictions?: string[] | null
          checked_in_count?: number | null
          class_number?: string | null
          competition_type?: string | null
          created_at?: string | null
          deleted_at?: string | null
          deleted_by?: string | null
          description?: string | null
          display_order?: number | null
          distraction_count?: number | null
          dogs_ahead_notification_count?: number | null
          element?: string | null
          entry_fee?: number | null
          estimated_duration?: number | null
          handler_age_max?: number | null
          handler_age_min?: number | null
          has_blank?: boolean | null
          height_max?: number | null
          height_min?: number | null
          hides_known?: boolean | null
          id?: string
          is_results_reviewed?: boolean | null
          is_scoring_finalized?: boolean | null
          judge_signed_off_at?: string | null
          judge_signed_off_by?: string | null
          judging_seconds_per_dog?: number | null
          jump_heights?: string[] | null
          level?: string | null
          max_dogs_per_handler?: number | null
          max_entries?: number | null
          max_faults?: number | null
          name?: string
          num_areas?: number | null
          num_hides?: number | null
          qualifying_threshold?: number | null
          reopened_after_closeout_at?: string | null
          results_inputs_updated_at?: string | null
          results_released_at?: string | null
          results_released_by?: string | null
          results_verified_at?: string | null
          results_verified_by?: string | null
          results_verified_fingerprint?: string | null
          revised_expected_start?: string | null
          ring?: string | null
          ring_phase?: string | null
          ring_phase_time?: string | null
          scored_count?: number | null
          scores_on_paper?: boolean | null
          section?: string | null
          start_time?: string | null
          status?: string | null
          status_before_close?: string | null
          status_source?: string
          time_limit_area2_seconds?: number | null
          time_limit_area3_seconds?: number | null
          time_limit_seconds?: number | null
          time_limit_set_at?: string | null
          timer_mode?: string | null
          total_entries_count?: number | null
          trial_id?: string
          updated_at?: string | null
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "classes_trial_id_fkey"
            columns: ["trial_id"]
            isOneToOne: false
            referencedRelation: "trials"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "classes_trial_id_fkey"
            columns: ["trial_id"]
            isOneToOne: false
            referencedRelation: "view_breed_stats"
            referencedColumns: ["trial_id"]
          },
          {
            foreignKeyName: "classes_trial_id_fkey"
            columns: ["trial_id"]
            isOneToOne: false
            referencedRelation: "view_clean_sweep_dogs"
            referencedColumns: ["trial_id"]
          },
          {
            foreignKeyName: "classes_trial_id_fkey"
            columns: ["trial_id"]
            isOneToOne: false
            referencedRelation: "view_fastest_times"
            referencedColumns: ["trial_id"]
          },
          {
            foreignKeyName: "classes_trial_id_fkey"
            columns: ["trial_id"]
            isOneToOne: false
            referencedRelation: "view_judge_stats"
            referencedColumns: ["trial_id"]
          },
          {
            foreignKeyName: "classes_trial_id_fkey"
            columns: ["trial_id"]
            isOneToOne: false
            referencedRelation: "view_myk9q_entries"
            referencedColumns: ["trial_id"]
          },
          {
            foreignKeyName: "classes_trial_id_fkey"
            columns: ["trial_id"]
            isOneToOne: false
            referencedRelation: "view_stats_summary"
            referencedColumns: ["trial_id"]
          },
        ]
      }
      club_access_requests: {
        Row: {
          approved_club_id: string | null
          club_numbers: NonNullable<Json>
          created_at: string
          created_club_id: string | null
          id: string
          request_note: string | null
          requested_club_name: string
          requested_club_website: string | null
          requester_auth_user_id: string
          requester_person_id: string
          review_note: string | null
          reviewed_at: string | null
          reviewed_by: string | null
          status: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          approved_club_id?: string | null
          club_numbers?: NonNullable<Json>
          created_at?: string
          created_club_id?: string | null
          id?: string
          request_note?: string | null
          requested_club_name: string
          requested_club_website?: string | null
          requester_auth_user_id: string
          requester_person_id: string
          review_note?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: string
          updated_at?: string
        }
        Update: {
          approved_club_id?: string | null
          club_numbers?: NonNullable<Json>
          created_at?: string
          created_club_id?: string | null
          id?: string
          request_note?: string | null
          requested_club_name?: string
          requested_club_website?: string | null
          requester_auth_user_id?: string
          requester_person_id?: string
          review_note?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "club_access_requests_approved_club_id_fkey"
            columns: ["approved_club_id"]
            isOneToOne: false
            referencedRelation: "clubs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "club_access_requests_created_club_id_fkey"
            columns: ["created_club_id"]
            isOneToOne: false
            referencedRelation: "clubs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "club_access_requests_requester_person_id_fkey"
            columns: ["requester_person_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "club_access_requests_reviewed_by_fkey"
            columns: ["reviewed_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
        ]
      }
      club_committee_members: {
        Row: {
          club_id: string
          created_at: string
          display_name: string | null
          id: string
          person_id: string | null
          sort_order: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          club_id: string
          created_at?: string
          display_name?: string | null
          id?: string
          person_id?: string | null
          sort_order?: number
          updated_at?: string
        }
        Update: {
          club_id?: string
          created_at?: string
          display_name?: string | null
          id?: string
          person_id?: string | null
          sort_order?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "club_committee_members_club_id_fkey"
            columns: ["club_id"]
            isOneToOne: false
            referencedRelation: "clubs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "club_committee_members_person_id_fkey"
            columns: ["person_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
        ]
      }
      club_follow_alerts: {
        Row: {
          attempts: number
          auth_user_id: string
          claimed_at: string
          club_id: string
          sent_at: string | null
          show_id: string
        }
        ComputedFields: never
        Insert: {
          attempts?: number
          auth_user_id: string
          claimed_at?: string
          club_id: string
          sent_at?: string | null
          show_id: string
        }
        Update: {
          attempts?: number
          auth_user_id?: string
          claimed_at?: string
          club_id?: string
          sent_at?: string | null
          show_id?: string
        }
        Relationships: []
      }
      club_follow_intents: {
        Row: {
          auth_user_id: string
          created_at: string
          show_id: string
        }
        ComputedFields: never
        Insert: {
          auth_user_id: string
          created_at?: string
          show_id: string
        }
        Update: {
          auth_user_id?: string
          created_at?: string
          show_id?: string
        }
        Relationships: []
      }
      club_follow_settings: {
        Row: {
          club_id: string
          enabled: boolean
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          club_id: string
          enabled?: boolean
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          club_id?: string
          enabled?: boolean
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: []
      }
      club_follows: {
        Row: {
          auth_user_id: string
          club_id: string
          created_at: string
          unsubscribe_token: string
        }
        ComputedFields: never
        Insert: {
          auth_user_id: string
          club_id: string
          created_at?: string
          unsubscribe_token?: string
        }
        Update: {
          auth_user_id?: string
          club_id?: string
          created_at?: string
          unsubscribe_token?: string
        }
        Relationships: []
      }
      club_members: {
        Row: {
          club_id: string
          created_at: string
          dues_paid_through: string | null
          id: string
          joined_date: string | null
          membership_status: string
          membership_type: string
          notes: string | null
          person_id: string
          updated_at: string
          voting_eligible: boolean
        }
        ComputedFields: never
        Insert: {
          club_id: string
          created_at?: string
          dues_paid_through?: string | null
          id?: string
          joined_date?: string | null
          membership_status?: string
          membership_type?: string
          notes?: string | null
          person_id: string
          updated_at?: string
          voting_eligible?: boolean
        }
        Update: {
          club_id?: string
          created_at?: string
          dues_paid_through?: string | null
          id?: string
          joined_date?: string | null
          membership_status?: string
          membership_type?: string
          notes?: string | null
          person_id?: string
          updated_at?: string
          voting_eligible?: boolean
        }
        Relationships: [
          {
            foreignKeyName: "club_members_club_id_fkey"
            columns: ["club_id"]
            isOneToOne: false
            referencedRelation: "clubs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "club_members_person_id_fkey"
            columns: ["person_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
        ]
      }
      club_membership_requests: {
        Row: {
          auth_user_id: string
          club_id: string
          created_at: string
          id: string
          person_id: string
          requester_note: string | null
          reviewed_at: string | null
          reviewed_by: string | null
          reviewer_note: string | null
          status: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          auth_user_id: string
          club_id: string
          created_at?: string
          id?: string
          person_id: string
          requester_note?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          reviewer_note?: string | null
          status?: string
          updated_at?: string
        }
        Update: {
          auth_user_id?: string
          club_id?: string
          created_at?: string
          id?: string
          person_id?: string
          requester_note?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          reviewer_note?: string | null
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "club_membership_requests_club_id_fkey"
            columns: ["club_id"]
            isOneToOne: false
            referencedRelation: "clubs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "club_membership_requests_person_id_fkey"
            columns: ["person_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "club_membership_requests_reviewed_by_fkey"
            columns: ["reviewed_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
        ]
      }
      club_officers: {
        Row: {
          club_id: string
          created_at: string
          display_name: string | null
          elected_date: string | null
          id: string
          person_id: string | null
          position: string
          term_end: string | null
          term_start: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          club_id: string
          created_at?: string
          display_name?: string | null
          elected_date?: string | null
          id?: string
          person_id?: string | null
          position: string
          term_end?: string | null
          term_start?: string | null
          updated_at?: string
        }
        Update: {
          club_id?: string
          created_at?: string
          display_name?: string | null
          elected_date?: string | null
          id?: string
          person_id?: string | null
          position?: string
          term_end?: string | null
          term_start?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "club_officers_club_id_fkey"
            columns: ["club_id"]
            isOneToOne: false
            referencedRelation: "clubs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "club_officers_person_id_fkey"
            columns: ["person_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
        ]
      }
      club_premium_templates: {
        Row: {
          accommodations: NonNullable<Json>
          additional_notes: string | null
          awards_description: string | null
          club_id: string
          cover_image_url: string | null
          created_at: string
          hospitality_notes: string | null
          id: string
          is_default: boolean
          limited_mobility_notes: string | null
          name: string
          rv_hookup_notes: string | null
          style: string
          trial_type: string | null
          updated_at: string
          vet_clinic_address: string | null
          vet_clinic_name: string | null
          vet_clinic_phone: string | null
        }
        ComputedFields: never
        Insert: {
          accommodations?: NonNullable<Json>
          additional_notes?: string | null
          awards_description?: string | null
          club_id: string
          cover_image_url?: string | null
          created_at?: string
          hospitality_notes?: string | null
          id?: string
          is_default?: boolean
          limited_mobility_notes?: string | null
          name: string
          rv_hookup_notes?: string | null
          style?: string
          trial_type?: string | null
          updated_at?: string
          vet_clinic_address?: string | null
          vet_clinic_name?: string | null
          vet_clinic_phone?: string | null
        }
        Update: {
          accommodations?: NonNullable<Json>
          additional_notes?: string | null
          awards_description?: string | null
          club_id?: string
          cover_image_url?: string | null
          created_at?: string
          hospitality_notes?: string | null
          id?: string
          is_default?: boolean
          limited_mobility_notes?: string | null
          name?: string
          rv_hookup_notes?: string | null
          style?: string
          trial_type?: string | null
          updated_at?: string
          vet_clinic_address?: string | null
          vet_clinic_name?: string | null
          vet_clinic_phone?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "club_premium_templates_club_id_fkey"
            columns: ["club_id"]
            isOneToOne: false
            referencedRelation: "clubs"
            referencedColumns: ["id"]
          },
        ]
      }
      club_registry_numbers: {
        Row: {
          club_id: string
          created_at: string
          id: string
          number: string
          organization: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          club_id: string
          created_at?: string
          id?: string
          number: string
          organization: string
          updated_at?: string
        }
        Update: {
          club_id?: string
          created_at?: string
          id?: string
          number?: string
          organization?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "club_registry_numbers_club_id_fkey"
            columns: ["club_id"]
            isOneToOne: false
            referencedRelation: "clubs"
            referencedColumns: ["id"]
          },
        ]
      }
      club_stripe_accounts: {
        Row: {
          club_id: string
          created_at: string
          id: string
          livemode: boolean
          onboarding_complete: boolean
          payouts_enabled: boolean
          stripe_account_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          club_id: string
          created_at?: string
          id?: string
          livemode?: boolean
          onboarding_complete?: boolean
          payouts_enabled?: boolean
          stripe_account_id: string
          updated_at?: string
        }
        Update: {
          club_id?: string
          created_at?: string
          id?: string
          livemode?: boolean
          onboarding_complete?: boolean
          payouts_enabled?: boolean
          stripe_account_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "club_stripe_accounts_club_id_fkey"
            columns: ["club_id"]
            isOneToOne: false
            referencedRelation: "clubs"
            referencedColumns: ["id"]
          },
        ]
      }
      club_venue_profiles: {
        Row: {
          accommodations: NonNullable<Json>
          campgrounds: NonNullable<Json>
          club_id: string
          created_at: string
          directions: string | null
          emergency_line: string | null
          hospitals: NonNullable<Json>
          id: string
          restaurants: NonNullable<Json>
          updated_at: string
          venue_key: string | null
          venue_name: string
          vet_clinic_address: string | null
          vet_clinic_name: string | null
          vet_clinic_phone: string | null
        }
        ComputedFields: never
        Insert: {
          accommodations?: NonNullable<Json>
          campgrounds?: NonNullable<Json>
          club_id: string
          created_at?: string
          directions?: string | null
          emergency_line?: string | null
          hospitals?: NonNullable<Json>
          id?: string
          restaurants?: NonNullable<Json>
          updated_at?: string
          venue_key?: never
          venue_name: string
          vet_clinic_address?: string | null
          vet_clinic_name?: string | null
          vet_clinic_phone?: string | null
        }
        Update: {
          accommodations?: NonNullable<Json>
          campgrounds?: NonNullable<Json>
          club_id?: string
          created_at?: string
          directions?: string | null
          emergency_line?: string | null
          hospitals?: NonNullable<Json>
          id?: string
          restaurants?: NonNullable<Json>
          updated_at?: string
          venue_key?: never
          venue_name?: string
          vet_clinic_address?: string | null
          vet_clinic_name?: string | null
          vet_clinic_phone?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "club_venue_profiles_club_id_fkey"
            columns: ["club_id"]
            isOneToOne: false
            referencedRelation: "clubs"
            referencedColumns: ["id"]
          },
        ]
      }
      club_waiver_versions: {
        Row: {
          body: string
          created_at: string
          created_by: string | null
          id: string
          title: string
          version: number
          waiver_id: string
        }
        ComputedFields: never
        Insert: {
          body: string
          created_at?: string
          created_by?: string | null
          id?: string
          title: string
          version: number
          waiver_id: string
        }
        Update: {
          body?: string
          created_at?: string
          created_by?: string | null
          id?: string
          title?: string
          version?: number
          waiver_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "club_waiver_versions_waiver_id_fkey"
            columns: ["waiver_id"]
            isOneToOne: false
            referencedRelation: "club_waivers"
            referencedColumns: ["id"]
          },
        ]
      }
      club_waivers: {
        Row: {
          club_id: string
          created_at: string
          created_by: string | null
          id: string
          retired_at: string | null
          retired_by: string | null
        }
        ComputedFields: never
        Insert: {
          club_id: string
          created_at?: string
          created_by?: string | null
          id?: string
          retired_at?: string | null
          retired_by?: string | null
        }
        Update: {
          club_id?: string
          created_at?: string
          created_by?: string | null
          id?: string
          retired_at?: string | null
          retired_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "club_waivers_club_id_fkey"
            columns: ["club_id"]
            isOneToOne: false
            referencedRelation: "clubs"
            referencedColumns: ["id"]
          },
        ]
      }
      clubs: {
        Row: {
          accent_color: string | null
          address: string | null
          authorized_at: string | null
          authorized_by: string | null
          city: string | null
          club_number: string | null
          cover_image_url: string | null
          created_at: string | null
          created_by: string | null
          default_withdrawal_policy_notes: string | null
          default_withdrawal_policy_text: string | null
          default_withdrawal_retention_type: string | null
          default_withdrawal_retention_value: number | null
          deleted_at: string | null
          deleted_by: string | null
          description: string | null
          email: string | null
          first_show_published_at: string | null
          id: string
          is_demo: boolean
          license_key: string | null
          logo_url: string | null
          name: string
          phone: string | null
          state: string | null
          updated_at: string | null
          version: number
          website: string | null
          zip_code: string | null
        }
        ComputedFields: never
        Insert: {
          accent_color?: string | null
          address?: string | null
          authorized_at?: string | null
          authorized_by?: string | null
          city?: string | null
          club_number?: string | null
          cover_image_url?: string | null
          created_at?: string | null
          created_by?: string | null
          default_withdrawal_policy_notes?: string | null
          default_withdrawal_policy_text?: string | null
          default_withdrawal_retention_type?: string | null
          default_withdrawal_retention_value?: number | null
          deleted_at?: string | null
          deleted_by?: string | null
          description?: string | null
          email?: string | null
          first_show_published_at?: string | null
          id?: string
          is_demo?: boolean
          license_key?: string | null
          logo_url?: string | null
          name: string
          phone?: string | null
          state?: string | null
          updated_at?: string | null
          version?: number
          website?: string | null
          zip_code?: string | null
        }
        Update: {
          accent_color?: string | null
          address?: string | null
          authorized_at?: string | null
          authorized_by?: string | null
          city?: string | null
          club_number?: string | null
          cover_image_url?: string | null
          created_at?: string | null
          created_by?: string | null
          default_withdrawal_policy_notes?: string | null
          default_withdrawal_policy_text?: string | null
          default_withdrawal_retention_type?: string | null
          default_withdrawal_retention_value?: number | null
          deleted_at?: string | null
          deleted_by?: string | null
          description?: string | null
          email?: string | null
          first_show_published_at?: string | null
          id?: string
          is_demo?: boolean
          license_key?: string | null
          logo_url?: string | null
          name?: string
          phone?: string | null
          state?: string | null
          updated_at?: string | null
          version?: number
          website?: string | null
          zip_code?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "clubs_authorized_by_fkey"
            columns: ["authorized_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
        ]
      }
      dog_favorites: {
        Row: {
          armband: string
          created_at: string
          id: string
          show_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          armband: string
          created_at?: string
          id?: string
          show_id: string
          user_id: string
        }
        Update: {
          armband?: string
          created_at?: string
          id?: string
          show_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "dog_favorites_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "shows"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "dog_favorites_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_breed_stats"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "dog_favorites_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_clean_sweep_dogs"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "dog_favorites_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_fastest_times"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "dog_favorites_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_judge_stats"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "dog_favorites_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_myk9q_entries"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "dog_favorites_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_stats_summary"
            referencedColumns: ["show_id"]
          },
        ]
      }
      dog_registrations: {
        Row: {
          application_number: string | null
          breed: string | null
          certificate: string | null
          created_at: string | null
          dog_deleted_at: string | null
          dog_id: string
          id: string
          is_primary: boolean
          organization: string
          registered_name: string | null
          registration_date: string | null
          registration_number: string
          status: string | null
          submission_date: string | null
          updated_at: string | null
          variety: string | null
          verified: boolean | null
          version: number
        }
        ComputedFields: never
        Insert: {
          application_number?: string | null
          breed?: string | null
          certificate?: string | null
          created_at?: string | null
          dog_deleted_at?: string | null
          dog_id: string
          id?: string
          is_primary?: boolean
          organization: string
          registered_name?: string | null
          registration_date?: string | null
          registration_number: string
          status?: string | null
          submission_date?: string | null
          updated_at?: string | null
          variety?: string | null
          verified?: boolean | null
          version?: number
        }
        Update: {
          application_number?: string | null
          breed?: string | null
          certificate?: string | null
          created_at?: string | null
          dog_deleted_at?: string | null
          dog_id?: string
          id?: string
          is_primary?: boolean
          organization?: string
          registered_name?: string | null
          registration_date?: string | null
          registration_number?: string
          status?: string | null
          submission_date?: string | null
          updated_at?: string | null
          variety?: string | null
          verified?: boolean | null
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "dog_registrations_dog_id_fkey"
            columns: ["dog_id"]
            isOneToOne: false
            referencedRelation: "dogs"
            referencedColumns: ["id"]
          },
        ]
      }
      dogs: {
        Row: {
          alert_behavior: string | null
          breed: string
          breeder_id: string | null
          call_name: string
          co_owner_id: string | null
          color: string | null
          created_at: string | null
          created_by: string | null
          created_from_show_id: string | null
          date_of_birth: string | null
          deceased: boolean | null
          deceased_date: string | null
          deleted_at: string | null
          deleted_by: string | null
          height: string | null
          id: string
          image_url: string | null
          license_key: string | null
          microchip_number: string | null
          name: string | null
          owner_id: string | null
          sex: string | null
          spayed_neutered: boolean | null
          status: string | null
          updated_at: string | null
          version: number
          weight: string | null
        }
        ComputedFields: never
        Insert: {
          alert_behavior?: string | null
          breed: string
          breeder_id?: string | null
          call_name: string
          co_owner_id?: string | null
          color?: string | null
          created_at?: string | null
          created_by?: string | null
          created_from_show_id?: string | null
          date_of_birth?: string | null
          deceased?: boolean | null
          deceased_date?: string | null
          deleted_at?: string | null
          deleted_by?: string | null
          height?: string | null
          id?: string
          image_url?: string | null
          license_key?: string | null
          microchip_number?: string | null
          name?: string | null
          owner_id?: string | null
          sex?: string | null
          spayed_neutered?: boolean | null
          status?: string | null
          updated_at?: string | null
          version?: number
          weight?: string | null
        }
        Update: {
          alert_behavior?: string | null
          breed?: string
          breeder_id?: string | null
          call_name?: string
          co_owner_id?: string | null
          color?: string | null
          created_at?: string | null
          created_by?: string | null
          created_from_show_id?: string | null
          date_of_birth?: string | null
          deceased?: boolean | null
          deceased_date?: string | null
          deleted_at?: string | null
          deleted_by?: string | null
          height?: string | null
          id?: string
          image_url?: string | null
          license_key?: string | null
          microchip_number?: string | null
          name?: string | null
          owner_id?: string | null
          sex?: string | null
          spayed_neutered?: boolean | null
          status?: string | null
          updated_at?: string | null
          version?: number
          weight?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "dogs_breeder_id_fkey"
            columns: ["breeder_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "dogs_co_owner_id_fkey"
            columns: ["co_owner_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "dogs_created_from_show_id_fkey"
            columns: ["created_from_show_id"]
            isOneToOne: false
            referencedRelation: "shows"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "dogs_created_from_show_id_fkey"
            columns: ["created_from_show_id"]
            isOneToOne: false
            referencedRelation: "view_breed_stats"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "dogs_created_from_show_id_fkey"
            columns: ["created_from_show_id"]
            isOneToOne: false
            referencedRelation: "view_clean_sweep_dogs"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "dogs_created_from_show_id_fkey"
            columns: ["created_from_show_id"]
            isOneToOne: false
            referencedRelation: "view_fastest_times"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "dogs_created_from_show_id_fkey"
            columns: ["created_from_show_id"]
            isOneToOne: false
            referencedRelation: "view_judge_stats"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "dogs_created_from_show_id_fkey"
            columns: ["created_from_show_id"]
            isOneToOne: false
            referencedRelation: "view_myk9q_entries"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "dogs_created_from_show_id_fkey"
            columns: ["created_from_show_id"]
            isOneToOne: false
            referencedRelation: "view_stats_summary"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "dogs_owner_id_fkey"
            columns: ["owner_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
        ]
      }
      draw_run_undos: {
        Row: {
          drawn_in_count: number
          id: string
          ordered_request_ids: NonNullable<Json>
          reason: string
          request_count: number
          run_at: string
          run_by: string | null
          run_id: string
          seed: string
          show_id: string
          undone_at: string
          undone_by: string | null
          unplaced_count: number
          void_count: number
          waitlisted_count: number
        }
        ComputedFields: never
        Insert: {
          drawn_in_count: number
          id?: string
          ordered_request_ids: NonNullable<Json>
          reason: string
          request_count: number
          run_at: string
          run_by?: string | null
          run_id: string
          seed: string
          show_id: string
          undone_at?: string
          undone_by?: string | null
          unplaced_count: number
          void_count: number
          waitlisted_count: number
        }
        Update: {
          drawn_in_count?: number
          id?: string
          ordered_request_ids?: NonNullable<Json>
          reason?: string
          request_count?: number
          run_at?: string
          run_by?: string | null
          run_id?: string
          seed?: string
          show_id?: string
          undone_at?: string
          undone_by?: string | null
          unplaced_count?: number
          void_count?: number
          waitlisted_count?: number
        }
        Relationships: []
      }
      draw_runs: {
        Row: {
          drawn_in_count: number
          id: string
          ordered_request_ids: NonNullable<Json>
          request_count: number
          run_at: string
          run_by: string | null
          seed: string
          show_id: string
          unplaced_count: number
          void_count: number
          waitlisted_count: number
        }
        ComputedFields: never
        Insert: {
          drawn_in_count: number
          id?: string
          ordered_request_ids: NonNullable<Json>
          request_count: number
          run_at?: string
          run_by?: string | null
          seed: string
          show_id: string
          unplaced_count?: number
          void_count: number
          waitlisted_count: number
        }
        Update: {
          drawn_in_count?: number
          id?: string
          ordered_request_ids?: NonNullable<Json>
          request_count?: number
          run_at?: string
          run_by?: string | null
          seed?: string
          show_id?: string
          unplaced_count?: number
          void_count?: number
          waitlisted_count?: number
        }
        Relationships: []
      }
      email_log: {
        Row: {
          created_at: string
          email_type: string
          error_message: string | null
          id: string
          recipient_email: string | null
          related_id: string | null
          resend_message_id: string | null
          show_id: string | null
          status: string
          status_updated_at: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          email_type: string
          error_message?: string | null
          id?: string
          recipient_email?: string | null
          related_id?: string | null
          resend_message_id?: string | null
          show_id?: string | null
          status?: string
          status_updated_at?: string | null
        }
        Update: {
          created_at?: string
          email_type?: string
          error_message?: string | null
          id?: string
          recipient_email?: string | null
          related_id?: string | null
          resend_message_id?: string | null
          show_id?: string | null
          status?: string
          status_updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "email_log_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "shows"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "email_log_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_breed_stats"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "email_log_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_clean_sweep_dogs"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "email_log_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_fastest_times"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "email_log_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_judge_stats"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "email_log_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_myk9q_entries"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "email_log_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_stats_summary"
            referencedColumns: ["show_id"]
          },
        ]
      }
      email_log_contents: {
        Row: {
          created_at: string
          email_log_id: string
          html: string
          subject: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          email_log_id: string
          html: string
          subject: string
        }
        Update: {
          created_at?: string
          email_log_id?: string
          html?: string
          subject?: string
        }
        Relationships: [
          {
            foreignKeyName: "email_log_contents_email_log_id_fkey"
            columns: ["email_log_id"]
            isOneToOne: true
            referencedRelation: "email_log"
            referencedColumns: ["id"]
          },
        ]
      }
      enrollments: {
        Row: {
          card_covered_cents: number
          check_number: string | null
          confirmation_number: string
          created_at: string
          discount_amount: number | null
          group_reference: string | null
          handler_id: string
          id: string
          notes: string | null
          paid_amount: number
          payment_date: string | null
          payment_method: string | null
          payment_notes: string | null
          payment_reference: string | null
          payment_status: string
          refund_amount: number | null
          refund_notes: string | null
          refunded_at: string | null
          show_id: string
          total_amount: number | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          card_covered_cents?: number
          check_number?: string | null
          confirmation_number?: string
          created_at?: string
          discount_amount?: number | null
          group_reference?: string | null
          handler_id: string
          id?: string
          notes?: string | null
          paid_amount?: number
          payment_date?: string | null
          payment_method?: string | null
          payment_notes?: string | null
          payment_reference?: string | null
          payment_status?: string
          refund_amount?: number | null
          refund_notes?: string | null
          refunded_at?: string | null
          show_id: string
          total_amount?: number | null
          updated_at?: string
        }
        Update: {
          card_covered_cents?: number
          check_number?: string | null
          confirmation_number?: string
          created_at?: string
          discount_amount?: number | null
          group_reference?: string | null
          handler_id?: string
          id?: string
          notes?: string | null
          paid_amount?: number
          payment_date?: string | null
          payment_method?: string | null
          payment_notes?: string | null
          payment_reference?: string | null
          payment_status?: string
          refund_amount?: number | null
          refund_notes?: string | null
          refunded_at?: string | null
          show_id?: string
          total_amount?: number | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "registrations_handler_id_fkey"
            columns: ["handler_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "registrations_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "shows"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "registrations_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_breed_stats"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "registrations_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_clean_sweep_dogs"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "registrations_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_fastest_times"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "registrations_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_judge_stats"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "registrations_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_myk9q_entries"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "registrations_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_stats_summary"
            referencedColumns: ["show_id"]
          },
        ]
      }
      entries: {
        Row: {
          area1_correct: number | null
          area1_faults: number | null
          area1_incorrect: number | null
          area1_time_seconds: number | null
          area2_correct: number | null
          area2_faults: number | null
          area2_incorrect: number | null
          area2_time_seconds: number | null
          area3_correct: number | null
          area3_faults: number | null
          area3_incorrect: number | null
          area3_time_seconds: number | null
          area4_time_seconds: number | null
          area5_time_seconds: number | null
          armband: string | null
          bonus_points: number | null
          capacity_override: boolean
          card_paid: boolean
          check_in_pulled_by: string | null
          check_in_status: string | null
          check_in_status_before_pull: string | null
          class_change_reason: string | null
          class_change_requested_at: string | null
          class_change_target_class_id: string | null
          class_id: string | null
          comped: boolean | null
          comped_reason: string | null
          confirmation_claimed_until: string | null
          confirmation_email_message_id: string | null
          confirmation_email_sent_at: string | null
          confirmation_email_status: string
          created_at: string | null
          deleted_at: string | null
          deleted_by: string | null
          discount_amount: number | null
          disqualification_reason: string | null
          dog_id: string | null
          element_time_seconds: number | null
          entry_fee: number | null
          entry_source: string
          entry_status: string | null
          final_placement: number | null
          handler: string | null
          handler_id: string | null
          handler_is_junior: boolean | null
          has_video_review: boolean | null
          id: string
          is_day_of_show: boolean | null
          is_in_ring: boolean | null
          is_scored: boolean | null
          judge_notes: string | null
          judge_signature: string | null
          judge_signature_timestamp: string | null
          jump_height: string | null
          junior_fee_declared: boolean
          junior_fee_override_by: string | null
          last_synced_at: string | null
          left_before_acceptance: boolean
          license_key: string | null
          local_id: string | null
          mail_in_spot: boolean | null
          move_up_requested: boolean | null
          moved_from_entry_id: string | null
          no_finish_count: number | null
          payment_method: string | null
          payment_notes: string | null
          payment_received_on: string | null
          payment_reference: string | null
          payment_status: string | null
          payment_status_before_comp: string | null
          penalty_points: number | null
          placement_tie: string | null
          placement_tiebreak: number | null
          points_earned: number | null
          points_possible: number | null
          preferred_judge: string | null
          receipt_email_attempted_at: string | null
          receipt_email_message_id: string | null
          receipt_email_sent_at: string | null
          receipt_email_status: string
          refund_amount: number | null
          refund_decided_at: string | null
          refund_decided_by: string | null
          refund_decision: string | null
          refund_decision_reason: string | null
          refund_notes: string | null
          refund_origin: string | null
          refunded_at: string | null
          registration_id: string | null
          reminder_email_sent_at: string | null
          reminder_email_status: string
          result_status: string | null
          ring_entry_time: string | null
          ring_exit_time: string | null
          run_order: number | null
          scoring_completed_at: string | null
          scoring_started_at: string | null
          search_time_seconds: number | null
          show_id: string | null
          special_requests: string | null
          stripe_payment_intent_id: string | null
          submitted_at: string | null
          sync_version: number | null
          time_limit_exceeded_seconds: number | null
          time_over_limit: boolean | null
          total_correct_finds: number | null
          total_faults: number | null
          total_incorrect_finds: number | null
          total_score: number | null
          trial_id: string | null
          updated_at: string | null
          version: number
          video_review_notes: string | null
          withdrawal_policy_snapshot: Json | null
          withdrawal_reason: string | null
          withdrawal_reason_code: string | null
          withdrawn_at: string | null
        }
        ComputedFields: never
        Insert: {
          area1_correct?: number | null
          area1_faults?: number | null
          area1_incorrect?: number | null
          area1_time_seconds?: number | null
          area2_correct?: number | null
          area2_faults?: number | null
          area2_incorrect?: number | null
          area2_time_seconds?: number | null
          area3_correct?: number | null
          area3_faults?: number | null
          area3_incorrect?: number | null
          area3_time_seconds?: number | null
          area4_time_seconds?: number | null
          area5_time_seconds?: number | null
          armband?: string | null
          bonus_points?: number | null
          capacity_override?: boolean
          card_paid?: boolean
          check_in_pulled_by?: string | null
          check_in_status?: string | null
          check_in_status_before_pull?: string | null
          class_change_reason?: string | null
          class_change_requested_at?: string | null
          class_change_target_class_id?: string | null
          class_id?: string | null
          comped?: boolean | null
          comped_reason?: string | null
          confirmation_claimed_until?: string | null
          confirmation_email_message_id?: string | null
          confirmation_email_sent_at?: string | null
          confirmation_email_status?: string
          created_at?: string | null
          deleted_at?: string | null
          deleted_by?: string | null
          discount_amount?: number | null
          disqualification_reason?: string | null
          dog_id?: string | null
          element_time_seconds?: number | null
          entry_fee?: number | null
          entry_source?: string
          entry_status?: string | null
          final_placement?: number | null
          handler?: string | null
          handler_id?: string | null
          handler_is_junior?: boolean | null
          has_video_review?: boolean | null
          id?: string
          is_day_of_show?: boolean | null
          is_in_ring?: boolean | null
          is_scored?: boolean | null
          judge_notes?: string | null
          judge_signature?: string | null
          judge_signature_timestamp?: string | null
          jump_height?: string | null
          junior_fee_declared?: boolean
          junior_fee_override_by?: string | null
          last_synced_at?: string | null
          left_before_acceptance?: boolean
          license_key?: string | null
          local_id?: string | null
          mail_in_spot?: boolean | null
          move_up_requested?: boolean | null
          moved_from_entry_id?: string | null
          no_finish_count?: number | null
          payment_method?: string | null
          payment_notes?: string | null
          payment_received_on?: string | null
          payment_reference?: string | null
          payment_status?: string | null
          payment_status_before_comp?: string | null
          penalty_points?: number | null
          placement_tie?: string | null
          placement_tiebreak?: number | null
          points_earned?: number | null
          points_possible?: number | null
          preferred_judge?: string | null
          receipt_email_attempted_at?: string | null
          receipt_email_message_id?: string | null
          receipt_email_sent_at?: string | null
          receipt_email_status?: string
          refund_amount?: number | null
          refund_decided_at?: string | null
          refund_decided_by?: string | null
          refund_decision?: string | null
          refund_decision_reason?: string | null
          refund_notes?: string | null
          refund_origin?: string | null
          refunded_at?: string | null
          registration_id?: string | null
          reminder_email_sent_at?: string | null
          reminder_email_status?: string
          result_status?: string | null
          ring_entry_time?: string | null
          ring_exit_time?: string | null
          run_order?: number | null
          scoring_completed_at?: string | null
          scoring_started_at?: string | null
          search_time_seconds?: number | null
          show_id?: string | null
          special_requests?: string | null
          stripe_payment_intent_id?: string | null
          submitted_at?: string | null
          sync_version?: number | null
          time_limit_exceeded_seconds?: number | null
          time_over_limit?: boolean | null
          total_correct_finds?: number | null
          total_faults?: number | null
          total_incorrect_finds?: number | null
          total_score?: number | null
          trial_id?: string | null
          updated_at?: string | null
          version?: number
          video_review_notes?: string | null
          withdrawal_policy_snapshot?: Json | null
          withdrawal_reason?: string | null
          withdrawal_reason_code?: string | null
          withdrawn_at?: string | null
        }
        Update: {
          area1_correct?: number | null
          area1_faults?: number | null
          area1_incorrect?: number | null
          area1_time_seconds?: number | null
          area2_correct?: number | null
          area2_faults?: number | null
          area2_incorrect?: number | null
          area2_time_seconds?: number | null
          area3_correct?: number | null
          area3_faults?: number | null
          area3_incorrect?: number | null
          area3_time_seconds?: number | null
          area4_time_seconds?: number | null
          area5_time_seconds?: number | null
          armband?: string | null
          bonus_points?: number | null
          capacity_override?: boolean
          card_paid?: boolean
          check_in_pulled_by?: string | null
          check_in_status?: string | null
          check_in_status_before_pull?: string | null
          class_change_reason?: string | null
          class_change_requested_at?: string | null
          class_change_target_class_id?: string | null
          class_id?: string | null
          comped?: boolean | null
          comped_reason?: string | null
          confirmation_claimed_until?: string | null
          confirmation_email_message_id?: string | null
          confirmation_email_sent_at?: string | null
          confirmation_email_status?: string
          created_at?: string | null
          deleted_at?: string | null
          deleted_by?: string | null
          discount_amount?: number | null
          disqualification_reason?: string | null
          dog_id?: string | null
          element_time_seconds?: number | null
          entry_fee?: number | null
          entry_source?: string
          entry_status?: string | null
          final_placement?: number | null
          handler?: string | null
          handler_id?: string | null
          handler_is_junior?: boolean | null
          has_video_review?: boolean | null
          id?: string
          is_day_of_show?: boolean | null
          is_in_ring?: boolean | null
          is_scored?: boolean | null
          judge_notes?: string | null
          judge_signature?: string | null
          judge_signature_timestamp?: string | null
          jump_height?: string | null
          junior_fee_declared?: boolean
          junior_fee_override_by?: string | null
          last_synced_at?: string | null
          left_before_acceptance?: boolean
          license_key?: string | null
          local_id?: string | null
          mail_in_spot?: boolean | null
          move_up_requested?: boolean | null
          moved_from_entry_id?: string | null
          no_finish_count?: number | null
          payment_method?: string | null
          payment_notes?: string | null
          payment_received_on?: string | null
          payment_reference?: string | null
          payment_status?: string | null
          payment_status_before_comp?: string | null
          penalty_points?: number | null
          placement_tie?: string | null
          placement_tiebreak?: number | null
          points_earned?: number | null
          points_possible?: number | null
          preferred_judge?: string | null
          receipt_email_attempted_at?: string | null
          receipt_email_message_id?: string | null
          receipt_email_sent_at?: string | null
          receipt_email_status?: string
          refund_amount?: number | null
          refund_decided_at?: string | null
          refund_decided_by?: string | null
          refund_decision?: string | null
          refund_decision_reason?: string | null
          refund_notes?: string | null
          refund_origin?: string | null
          refunded_at?: string | null
          registration_id?: string | null
          reminder_email_sent_at?: string | null
          reminder_email_status?: string
          result_status?: string | null
          ring_entry_time?: string | null
          ring_exit_time?: string | null
          run_order?: number | null
          scoring_completed_at?: string | null
          scoring_started_at?: string | null
          search_time_seconds?: number | null
          show_id?: string | null
          special_requests?: string | null
          stripe_payment_intent_id?: string | null
          submitted_at?: string | null
          sync_version?: number | null
          time_limit_exceeded_seconds?: number | null
          time_over_limit?: boolean | null
          total_correct_finds?: number | null
          total_faults?: number | null
          total_incorrect_finds?: number | null
          total_score?: number | null
          trial_id?: string | null
          updated_at?: string | null
          version?: number
          video_review_notes?: string | null
          withdrawal_policy_snapshot?: Json | null
          withdrawal_reason?: string | null
          withdrawal_reason_code?: string | null
          withdrawn_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "entries_class_id_fkey"
            columns: ["class_id"]
            isOneToOne: false
            referencedRelation: "classes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "entries_class_id_fkey"
            columns: ["class_id"]
            isOneToOne: false
            referencedRelation: "view_breed_stats"
            referencedColumns: ["class_id"]
          },
          {
            foreignKeyName: "entries_class_id_fkey"
            columns: ["class_id"]
            isOneToOne: false
            referencedRelation: "view_fastest_times"
            referencedColumns: ["class_id"]
          },
          {
            foreignKeyName: "entries_class_id_fkey"
            columns: ["class_id"]
            isOneToOne: false
            referencedRelation: "view_myk9q_entries"
            referencedColumns: ["class_id"]
          },
          {
            foreignKeyName: "entries_class_id_fkey"
            columns: ["class_id"]
            isOneToOne: false
            referencedRelation: "view_stats_summary"
            referencedColumns: ["class_id"]
          },
          {
            foreignKeyName: "entries_dog_id_fkey"
            columns: ["dog_id"]
            isOneToOne: false
            referencedRelation: "dogs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "entries_handler_id_fkey"
            columns: ["handler_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "entries_moved_from_entry_id_fkey"
            columns: ["moved_from_entry_id"]
            isOneToOne: false
            referencedRelation: "entries"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "entries_moved_from_entry_id_fkey"
            columns: ["moved_from_entry_id"]
            isOneToOne: false
            referencedRelation: "view_authenticated_entry_results"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "entries_moved_from_entry_id_fkey"
            columns: ["moved_from_entry_id"]
            isOneToOne: false
            referencedRelation: "view_authenticated_entry_results_replication"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "entries_moved_from_entry_id_fkey"
            columns: ["moved_from_entry_id"]
            isOneToOne: false
            referencedRelation: "view_entry_with_results"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "entries_moved_from_entry_id_fkey"
            columns: ["moved_from_entry_id"]
            isOneToOne: false
            referencedRelation: "view_fastest_times"
            referencedColumns: ["entry_id"]
          },
          {
            foreignKeyName: "entries_moved_from_entry_id_fkey"
            columns: ["moved_from_entry_id"]
            isOneToOne: false
            referencedRelation: "view_myk9q_entries"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "entries_moved_from_entry_id_fkey"
            columns: ["moved_from_entry_id"]
            isOneToOne: false
            referencedRelation: "view_own_entry_results"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "entries_moved_from_entry_id_fkey"
            columns: ["moved_from_entry_id"]
            isOneToOne: false
            referencedRelation: "view_stats_summary"
            referencedColumns: ["entry_id"]
          },
          {
            foreignKeyName: "entries_registration_id_fkey"
            columns: ["registration_id"]
            isOneToOne: false
            referencedRelation: "enrollments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "entries_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "shows"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "entries_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_breed_stats"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "entries_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_clean_sweep_dogs"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "entries_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_fastest_times"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "entries_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_judge_stats"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "entries_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_myk9q_entries"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "entries_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_stats_summary"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "entries_trial_id_fkey"
            columns: ["trial_id"]
            isOneToOne: false
            referencedRelation: "trials"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "entries_trial_id_fkey"
            columns: ["trial_id"]
            isOneToOne: false
            referencedRelation: "view_breed_stats"
            referencedColumns: ["trial_id"]
          },
          {
            foreignKeyName: "entries_trial_id_fkey"
            columns: ["trial_id"]
            isOneToOne: false
            referencedRelation: "view_clean_sweep_dogs"
            referencedColumns: ["trial_id"]
          },
          {
            foreignKeyName: "entries_trial_id_fkey"
            columns: ["trial_id"]
            isOneToOne: false
            referencedRelation: "view_fastest_times"
            referencedColumns: ["trial_id"]
          },
          {
            foreignKeyName: "entries_trial_id_fkey"
            columns: ["trial_id"]
            isOneToOne: false
            referencedRelation: "view_judge_stats"
            referencedColumns: ["trial_id"]
          },
          {
            foreignKeyName: "entries_trial_id_fkey"
            columns: ["trial_id"]
            isOneToOne: false
            referencedRelation: "view_myk9q_entries"
            referencedColumns: ["trial_id"]
          },
          {
            foreignKeyName: "entries_trial_id_fkey"
            columns: ["trial_id"]
            isOneToOne: false
            referencedRelation: "view_stats_summary"
            referencedColumns: ["trial_id"]
          },
        ]
      }
      entry_agreement_acceptances: {
        Row: {
          acceptance_id: string
          accepted_at: string
          agreement_text: string
          created_at: string
          dog_id: string
          id: string
          method: string
          organization: string
          recorded_by: string
          show_id: string
          signer_person_id: string | null
        }
        ComputedFields: never
        Insert: {
          acceptance_id: string
          accepted_at: string
          agreement_text: string
          created_at?: string
          dog_id: string
          id?: string
          method: string
          organization: string
          recorded_by: string
          show_id: string
          signer_person_id?: string | null
        }
        Update: {
          acceptance_id?: string
          accepted_at?: string
          agreement_text?: string
          created_at?: string
          dog_id?: string
          id?: string
          method?: string
          organization?: string
          recorded_by?: string
          show_id?: string
          signer_person_id?: string | null
        }
        Relationships: []
      }
      entry_cart_items: {
        Row: {
          cart_id: string
          class_id: string
          created_at: string | null
          dog_id: string
          entry_fee_cents: number
          entry_id: string | null
          handler_id: string | null
          handler_name: string | null
          id: string
          jump_height: string | null
          junior_fee_declared: boolean
          special_requests: string | null
        }
        ComputedFields: never
        Insert: {
          cart_id: string
          class_id: string
          created_at?: string | null
          dog_id: string
          entry_fee_cents: number
          entry_id?: string | null
          handler_id?: string | null
          handler_name?: string | null
          id?: string
          jump_height?: string | null
          junior_fee_declared?: boolean
          special_requests?: string | null
        }
        Update: {
          cart_id?: string
          class_id?: string
          created_at?: string | null
          dog_id?: string
          entry_fee_cents?: number
          entry_id?: string | null
          handler_id?: string | null
          handler_name?: string | null
          id?: string
          jump_height?: string | null
          junior_fee_declared?: boolean
          special_requests?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "entry_cart_items_cart_id_fkey"
            columns: ["cart_id"]
            isOneToOne: false
            referencedRelation: "entry_carts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "entry_cart_items_class_id_fkey"
            columns: ["class_id"]
            isOneToOne: false
            referencedRelation: "classes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "entry_cart_items_class_id_fkey"
            columns: ["class_id"]
            isOneToOne: false
            referencedRelation: "view_breed_stats"
            referencedColumns: ["class_id"]
          },
          {
            foreignKeyName: "entry_cart_items_class_id_fkey"
            columns: ["class_id"]
            isOneToOne: false
            referencedRelation: "view_fastest_times"
            referencedColumns: ["class_id"]
          },
          {
            foreignKeyName: "entry_cart_items_class_id_fkey"
            columns: ["class_id"]
            isOneToOne: false
            referencedRelation: "view_myk9q_entries"
            referencedColumns: ["class_id"]
          },
          {
            foreignKeyName: "entry_cart_items_class_id_fkey"
            columns: ["class_id"]
            isOneToOne: false
            referencedRelation: "view_stats_summary"
            referencedColumns: ["class_id"]
          },
          {
            foreignKeyName: "entry_cart_items_dog_id_fkey"
            columns: ["dog_id"]
            isOneToOne: false
            referencedRelation: "dogs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "entry_cart_items_entry_id_fkey"
            columns: ["entry_id"]
            isOneToOne: false
            referencedRelation: "entries"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "entry_cart_items_entry_id_fkey"
            columns: ["entry_id"]
            isOneToOne: false
            referencedRelation: "view_authenticated_entry_results"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "entry_cart_items_entry_id_fkey"
            columns: ["entry_id"]
            isOneToOne: false
            referencedRelation: "view_authenticated_entry_results_replication"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "entry_cart_items_entry_id_fkey"
            columns: ["entry_id"]
            isOneToOne: false
            referencedRelation: "view_entry_with_results"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "entry_cart_items_entry_id_fkey"
            columns: ["entry_id"]
            isOneToOne: false
            referencedRelation: "view_fastest_times"
            referencedColumns: ["entry_id"]
          },
          {
            foreignKeyName: "entry_cart_items_entry_id_fkey"
            columns: ["entry_id"]
            isOneToOne: false
            referencedRelation: "view_myk9q_entries"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "entry_cart_items_entry_id_fkey"
            columns: ["entry_id"]
            isOneToOne: false
            referencedRelation: "view_own_entry_results"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "entry_cart_items_entry_id_fkey"
            columns: ["entry_id"]
            isOneToOne: false
            referencedRelation: "view_stats_summary"
            referencedColumns: ["entry_id"]
          },
          {
            foreignKeyName: "entry_cart_items_handler_id_fkey"
            columns: ["handler_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
        ]
      }
      entry_carts: {
        Row: {
          created_at: string | null
          exhibitor_id: string
          expires_at: string | null
          id: string
          platform_fee_cents: number | null
          show_id: string
          status: string | null
          stripe_checkout_session_id: string | null
          subtotal_cents: number | null
          total_cents: number | null
          updated_at: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string | null
          exhibitor_id: string
          expires_at?: string | null
          id?: string
          platform_fee_cents?: number | null
          show_id: string
          status?: string | null
          stripe_checkout_session_id?: string | null
          subtotal_cents?: number | null
          total_cents?: number | null
          updated_at?: string | null
        }
        Update: {
          created_at?: string | null
          exhibitor_id?: string
          expires_at?: string | null
          id?: string
          platform_fee_cents?: number | null
          show_id?: string
          status?: string | null
          stripe_checkout_session_id?: string | null
          subtotal_cents?: number | null
          total_cents?: number | null
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "entry_carts_exhibitor_id_fkey"
            columns: ["exhibitor_id"]
            isOneToOne: false
            referencedRelation: "exhibitor_profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "entry_carts_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "shows"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "entry_carts_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_breed_stats"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "entry_carts_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_clean_sweep_dogs"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "entry_carts_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_fastest_times"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "entry_carts_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_judge_stats"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "entry_carts_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_myk9q_entries"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "entry_carts_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_stats_summary"
            referencedColumns: ["show_id"]
          },
        ]
      }
      entry_draw_requests: {
        Row: {
          class_id: string
          created_at: string
          dog_id: string
          draw_position: number | null
          draw_run_id: string | null
          exhibitor_id: string | null
          handler_id: string | null
          handler_name: string | null
          id: string
          joined_via: string
          show_id: string
          status: string
          waitlist_entry_id: string | null
        }
        ComputedFields: never
        Insert: {
          class_id: string
          created_at?: string
          dog_id: string
          draw_position?: number | null
          draw_run_id?: string | null
          exhibitor_id?: string | null
          handler_id?: string | null
          handler_name?: string | null
          id?: string
          joined_via?: string
          show_id: string
          status?: string
          waitlist_entry_id?: string | null
        }
        Update: {
          class_id?: string
          created_at?: string
          dog_id?: string
          draw_position?: number | null
          draw_run_id?: string | null
          exhibitor_id?: string | null
          handler_id?: string | null
          handler_name?: string | null
          id?: string
          joined_via?: string
          show_id?: string
          status?: string
          waitlist_entry_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "entry_draw_requests_dog_id_fkey"
            columns: ["dog_id"]
            isOneToOne: false
            referencedRelation: "dogs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "entry_draw_requests_exhibitor_id_fkey"
            columns: ["exhibitor_id"]
            isOneToOne: false
            referencedRelation: "exhibitor_profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "entry_draw_requests_handler_id_fkey"
            columns: ["handler_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
        ]
      }
      entry_form_notes: {
        Row: {
          body: string
          created_at: string
          created_by: string | null
          deleted_at: string | null
          enrollment_id: string
          id: string
          show_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          body: string
          created_at?: string
          created_by?: string | null
          deleted_at?: string | null
          enrollment_id: string
          id?: string
          show_id: string
          updated_at?: string
        }
        Update: {
          body?: string
          created_at?: string
          created_by?: string | null
          deleted_at?: string | null
          enrollment_id?: string
          id?: string
          show_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "entry_form_notes_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "entry_form_notes_enrollment_id_fkey"
            columns: ["enrollment_id"]
            isOneToOne: false
            referencedRelation: "enrollments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "entry_form_notes_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "shows"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "entry_form_notes_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_breed_stats"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "entry_form_notes_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_clean_sweep_dogs"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "entry_form_notes_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_fastest_times"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "entry_form_notes_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_judge_stats"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "entry_form_notes_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_myk9q_entries"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "entry_form_notes_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_stats_summary"
            referencedColumns: ["show_id"]
          },
        ]
      }
      entry_payment_links: {
        Row: {
          amount_cents: number
          created_at: string
          created_by: string | null
          entry_ids: string[]
          id: string
          show_id: string
          status: string
          stripe_checkout_session_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          amount_cents: number
          created_at?: string
          created_by?: string | null
          entry_ids: string[]
          id?: string
          show_id: string
          status?: string
          stripe_checkout_session_id: string
          updated_at?: string
        }
        Update: {
          amount_cents?: number
          created_at?: string
          created_by?: string | null
          entry_ids?: string[]
          id?: string
          show_id?: string
          status?: string
          stripe_checkout_session_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "entry_payment_links_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "shows"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "entry_payment_links_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_breed_stats"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "entry_payment_links_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_clean_sweep_dogs"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "entry_payment_links_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_fastest_times"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "entry_payment_links_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_judge_stats"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "entry_payment_links_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_myk9q_entries"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "entry_payment_links_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_stats_summary"
            referencedColumns: ["show_id"]
          },
        ]
      }
      entry_score_audit: {
        Row: {
          actor_display_name: string | null
          actor_person_id: string | null
          actor_tier: string
          actor_user_id: string | null
          changed_at: string
          changes: NonNullable<Json>
          class_id: string
          client_saved_at: string | null
          entry_id: string
          entry_version: number | null
          id: string
          passcode_generation: string | null
          passcode_id: string | null
          passcode_person_id: string | null
          passcode_role: string | null
          show_id: string
        }
        ComputedFields: never
        Insert: {
          actor_display_name?: string | null
          actor_person_id?: string | null
          actor_tier: string
          actor_user_id?: string | null
          changed_at?: string
          changes?: NonNullable<Json>
          class_id: string
          client_saved_at?: string | null
          entry_id: string
          entry_version?: number | null
          id?: string
          passcode_generation?: string | null
          passcode_id?: string | null
          passcode_person_id?: string | null
          passcode_role?: string | null
          show_id: string
        }
        Update: {
          actor_display_name?: string | null
          actor_person_id?: string | null
          actor_tier?: string
          actor_user_id?: string | null
          changed_at?: string
          changes?: NonNullable<Json>
          class_id?: string
          client_saved_at?: string | null
          entry_id?: string
          entry_version?: number | null
          id?: string
          passcode_generation?: string | null
          passcode_id?: string | null
          passcode_person_id?: string | null
          passcode_role?: string | null
          show_id?: string
        }
        Relationships: []
      }
      entry_status_history: {
        Row: {
          changed_at: string | null
          changed_by: string | null
          entry_id: string
          id: string
          new_status: string
          previous_status: string | null
          reason: string | null
        }
        ComputedFields: never
        Insert: {
          changed_at?: string | null
          changed_by?: string | null
          entry_id: string
          id?: string
          new_status: string
          previous_status?: string | null
          reason?: string | null
        }
        Update: {
          changed_at?: string | null
          changed_by?: string | null
          entry_id?: string
          id?: string
          new_status?: string
          previous_status?: string | null
          reason?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "entry_status_history_changed_by_fkey"
            columns: ["changed_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "entry_status_history_entry_id_fkey"
            columns: ["entry_id"]
            isOneToOne: false
            referencedRelation: "entries"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "entry_status_history_entry_id_fkey"
            columns: ["entry_id"]
            isOneToOne: false
            referencedRelation: "view_authenticated_entry_results"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "entry_status_history_entry_id_fkey"
            columns: ["entry_id"]
            isOneToOne: false
            referencedRelation: "view_authenticated_entry_results_replication"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "entry_status_history_entry_id_fkey"
            columns: ["entry_id"]
            isOneToOne: false
            referencedRelation: "view_entry_with_results"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "entry_status_history_entry_id_fkey"
            columns: ["entry_id"]
            isOneToOne: false
            referencedRelation: "view_fastest_times"
            referencedColumns: ["entry_id"]
          },
          {
            foreignKeyName: "entry_status_history_entry_id_fkey"
            columns: ["entry_id"]
            isOneToOne: false
            referencedRelation: "view_myk9q_entries"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "entry_status_history_entry_id_fkey"
            columns: ["entry_id"]
            isOneToOne: false
            referencedRelation: "view_own_entry_results"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "entry_status_history_entry_id_fkey"
            columns: ["entry_id"]
            isOneToOne: false
            referencedRelation: "view_stats_summary"
            referencedColumns: ["entry_id"]
          },
        ]
      }
      entry_submissions: {
        Row: {
          created_at: string
          id: string
          result: NonNullable<Json>
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id: string
          result: NonNullable<Json>
        }
        Update: {
          created_at?: string
          id?: string
          result?: NonNullable<Json>
        }
        Relationships: []
      }
      exhibitor_profiles: {
        Row: {
          auth_user_id: string
          created_at: string | null
          default_handler_id: string | null
          id: string
          onboarded_roles: string[]
          onboarding_completed_at: string | null
          person_id: string
          results_public: boolean
          results_public_prompt_answered_at: string | null
          stripe_customer_id: string | null
          subscription_expires_at: string | null
          subscription_tier: string | null
          updated_at: string | null
        }
        ComputedFields: never
        Insert: {
          auth_user_id: string
          created_at?: string | null
          default_handler_id?: string | null
          id?: string
          onboarded_roles?: string[]
          onboarding_completed_at?: string | null
          person_id: string
          results_public?: boolean
          results_public_prompt_answered_at?: string | null
          stripe_customer_id?: string | null
          subscription_expires_at?: string | null
          subscription_tier?: string | null
          updated_at?: string | null
        }
        Update: {
          auth_user_id?: string
          created_at?: string | null
          default_handler_id?: string | null
          id?: string
          onboarded_roles?: string[]
          onboarding_completed_at?: string | null
          person_id?: string
          results_public?: boolean
          results_public_prompt_answered_at?: string | null
          stripe_customer_id?: string | null
          subscription_expires_at?: string | null
          subscription_tier?: string | null
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "exhibitor_profiles_default_handler_id_fkey"
            columns: ["default_handler_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "exhibitor_profiles_person_id_fkey"
            columns: ["person_id"]
            isOneToOne: true
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
        ]
      }
      fcm_tokens: {
        Row: {
          auth_user_id: string | null
          created_at: string | null
          device_name: string | null
          device_type: string | null
          id: string
          is_active: boolean | null
          last_used_at: string | null
          token: string
          updated_at: string | null
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          auth_user_id?: string | null
          created_at?: string | null
          device_name?: string | null
          device_type?: string | null
          id?: string
          is_active?: boolean | null
          last_used_at?: string | null
          token: string
          updated_at?: string | null
          user_id?: string | null
        }
        Update: {
          auth_user_id?: string | null
          created_at?: string | null
          device_name?: string | null
          device_type?: string | null
          id?: string
          is_active?: boolean | null
          last_used_at?: string | null
          token?: string
          updated_at?: string | null
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "fcm_tokens_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
        ]
      }
      frontend_logs: {
        Row: {
          category: string
          created_at: string
          fingerprint: string | null
          id: number
          level: number
          message: string
          metadata: Json | null
          page_url: string | null
          session_id: string | null
          source: string
          stack: string | null
          user_agent: string | null
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          category?: string
          created_at?: string
          fingerprint?: string | null
          id?: never
          level: number
          message: string
          metadata?: Json | null
          page_url?: string | null
          session_id?: string | null
          source?: string
          stack?: string | null
          user_agent?: string | null
          user_id?: string | null
        }
        Update: {
          category?: string
          created_at?: string
          fingerprint?: string | null
          id?: never
          level?: number
          message?: string
          metadata?: Json | null
          page_url?: string | null
          session_id?: string | null
          source?: string
          stack?: string | null
          user_agent?: string | null
          user_id?: string | null
        }
        Relationships: []
      }
      genetic_screenings: {
        Row: {
          created_at: string
          dog_id: string
          id: string
          notes: string | null
          owner_id: string
          provider: string
          results: NonNullable<Json>
          test_date: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          dog_id: string
          id?: string
          notes?: string | null
          owner_id: string
          provider: string
          results?: NonNullable<Json>
          test_date: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          dog_id?: string
          id?: string
          notes?: string | null
          owner_id?: string
          provider?: string
          results?: NonNullable<Json>
          test_date?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "genetic_screenings_dog_id_fkey"
            columns: ["dog_id"]
            isOneToOne: false
            referencedRelation: "dogs"
            referencedColumns: ["id"]
          },
        ]
      }
      health_records: {
        Row: {
          attachments: string[] | null
          created_at: string | null
          date: string
          description: string | null
          dog_id: string
          id: string
          record_type: string
          title: string
          updated_at: string | null
          vet_clinic: string | null
          vet_name: string | null
        }
        ComputedFields: never
        Insert: {
          attachments?: string[] | null
          created_at?: string | null
          date: string
          description?: string | null
          dog_id: string
          id?: string
          record_type: string
          title: string
          updated_at?: string | null
          vet_clinic?: string | null
          vet_name?: string | null
        }
        Update: {
          attachments?: string[] | null
          created_at?: string | null
          date?: string
          description?: string | null
          dog_id?: string
          id?: string
          record_type?: string
          title?: string
          updated_at?: string | null
          vet_clinic?: string | null
          vet_name?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "health_records_dog_id_fkey"
            columns: ["dog_id"]
            isOneToOne: false
            referencedRelation: "dogs"
            referencedColumns: ["id"]
          },
        ]
      }
      judge_assignments: {
        Row: {
          class_id: string | null
          confirmed_at: string | null
          created_at: string | null
          day_capacity_override: number | null
          fee: number | null
          id: string
          invited_at: string | null
          notes: string | null
          person_id: string
          show_id: string | null
          status: string | null
          trial_id: string | null
          updated_at: string | null
          version: number
        }
        ComputedFields: never
        Insert: {
          class_id?: string | null
          confirmed_at?: string | null
          created_at?: string | null
          day_capacity_override?: number | null
          fee?: number | null
          id?: string
          invited_at?: string | null
          notes?: string | null
          person_id: string
          show_id?: string | null
          status?: string | null
          trial_id?: string | null
          updated_at?: string | null
          version?: number
        }
        Update: {
          class_id?: string | null
          confirmed_at?: string | null
          created_at?: string | null
          day_capacity_override?: number | null
          fee?: number | null
          id?: string
          invited_at?: string | null
          notes?: string | null
          person_id?: string
          show_id?: string | null
          status?: string | null
          trial_id?: string | null
          updated_at?: string | null
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "judge_assignments_class_id_fkey"
            columns: ["class_id"]
            isOneToOne: false
            referencedRelation: "classes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "judge_assignments_class_id_fkey"
            columns: ["class_id"]
            isOneToOne: false
            referencedRelation: "view_breed_stats"
            referencedColumns: ["class_id"]
          },
          {
            foreignKeyName: "judge_assignments_class_id_fkey"
            columns: ["class_id"]
            isOneToOne: false
            referencedRelation: "view_fastest_times"
            referencedColumns: ["class_id"]
          },
          {
            foreignKeyName: "judge_assignments_class_id_fkey"
            columns: ["class_id"]
            isOneToOne: false
            referencedRelation: "view_myk9q_entries"
            referencedColumns: ["class_id"]
          },
          {
            foreignKeyName: "judge_assignments_class_id_fkey"
            columns: ["class_id"]
            isOneToOne: false
            referencedRelation: "view_stats_summary"
            referencedColumns: ["class_id"]
          },
          {
            foreignKeyName: "judge_assignments_person_id_fkey"
            columns: ["person_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "judge_assignments_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "shows"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "judge_assignments_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_breed_stats"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "judge_assignments_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_clean_sweep_dogs"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "judge_assignments_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_fastest_times"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "judge_assignments_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_judge_stats"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "judge_assignments_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_myk9q_entries"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "judge_assignments_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_stats_summary"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "judge_assignments_trial_id_fkey"
            columns: ["trial_id"]
            isOneToOne: false
            referencedRelation: "trials"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "judge_assignments_trial_id_fkey"
            columns: ["trial_id"]
            isOneToOne: false
            referencedRelation: "view_breed_stats"
            referencedColumns: ["trial_id"]
          },
          {
            foreignKeyName: "judge_assignments_trial_id_fkey"
            columns: ["trial_id"]
            isOneToOne: false
            referencedRelation: "view_clean_sweep_dogs"
            referencedColumns: ["trial_id"]
          },
          {
            foreignKeyName: "judge_assignments_trial_id_fkey"
            columns: ["trial_id"]
            isOneToOne: false
            referencedRelation: "view_fastest_times"
            referencedColumns: ["trial_id"]
          },
          {
            foreignKeyName: "judge_assignments_trial_id_fkey"
            columns: ["trial_id"]
            isOneToOne: false
            referencedRelation: "view_judge_stats"
            referencedColumns: ["trial_id"]
          },
          {
            foreignKeyName: "judge_assignments_trial_id_fkey"
            columns: ["trial_id"]
            isOneToOne: false
            referencedRelation: "view_myk9q_entries"
            referencedColumns: ["trial_id"]
          },
          {
            foreignKeyName: "judge_assignments_trial_id_fkey"
            columns: ["trial_id"]
            isOneToOne: false
            referencedRelation: "view_stats_summary"
            referencedColumns: ["trial_id"]
          },
        ]
      }
      judge_availability: {
        Row: {
          availability_status: string | null
          blackout_dates: string[] | null
          created_at: string | null
          end_date: string | null
          id: string
          max_shows_per_month: number | null
          person_id: string
          start_date: string | null
          travel_radius_miles: number | null
          updated_at: string | null
        }
        ComputedFields: never
        Insert: {
          availability_status?: string | null
          blackout_dates?: string[] | null
          created_at?: string | null
          end_date?: string | null
          id?: string
          max_shows_per_month?: number | null
          person_id: string
          start_date?: string | null
          travel_radius_miles?: number | null
          updated_at?: string | null
        }
        Update: {
          availability_status?: string | null
          blackout_dates?: string[] | null
          created_at?: string | null
          end_date?: string | null
          id?: string
          max_shows_per_month?: number | null
          person_id?: string
          start_date?: string | null
          travel_radius_miles?: number | null
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "judge_availability_person_id_fkey"
            columns: ["person_id"]
            isOneToOne: true
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
        ]
      }
      judge_certifications: {
        Row: {
          certification_date: string | null
          certification_number: string | null
          created_at: string | null
          expiration_date: string | null
          id: string
          is_active: boolean | null
          level: string | null
          organization: string
          person_id: string
          sport: string
          updated_at: string | null
        }
        ComputedFields: never
        Insert: {
          certification_date?: string | null
          certification_number?: string | null
          created_at?: string | null
          expiration_date?: string | null
          id?: string
          is_active?: boolean | null
          level?: string | null
          organization: string
          person_id: string
          sport: string
          updated_at?: string | null
        }
        Update: {
          certification_date?: string | null
          certification_number?: string | null
          created_at?: string | null
          expiration_date?: string | null
          id?: string
          is_active?: boolean | null
          level?: string | null
          organization?: string
          person_id?: string
          sport?: string
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "judge_certifications_person_id_fkey"
            columns: ["person_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
        ]
      }
      judge_qualifications: {
        Row: {
          approval_number: string | null
          approved_by: string | null
          created_at: string | null
          date_obtained: string | null
          disciplines: string[] | null
          expiration_date: string | null
          id: string
          is_active: boolean | null
          judge_number: string | null
          notes: string | null
          organization: string
          person_id: string
          qualification_level: string
          suspension_date: string | null
          suspension_reason: string | null
          updated_at: string | null
          added_by_me: boolean | null
        }
        ComputedFields: "added_by_me"
        Insert: {
          approval_number?: string | null
          approved_by?: string | null
          created_at?: string | null
          date_obtained?: string | null
          disciplines?: string[] | null
          expiration_date?: string | null
          id?: string
          is_active?: boolean | null
          judge_number?: string | null
          notes?: string | null
          organization: string
          person_id: string
          qualification_level: string
          suspension_date?: string | null
          suspension_reason?: string | null
          updated_at?: string | null
        }
        Update: {
          approval_number?: string | null
          approved_by?: string | null
          created_at?: string | null
          date_obtained?: string | null
          disciplines?: string[] | null
          expiration_date?: string | null
          id?: string
          is_active?: boolean | null
          judge_number?: string | null
          notes?: string | null
          organization?: string
          person_id?: string
          qualification_level?: string
          suspension_date?: string | null
          suspension_reason?: string | null
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "judge_qualifications_person_id_fkey"
            columns: ["person_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
        ]
      }
      login_attempts: {
        Row: {
          cleared_at: string | null
          cleared_by: string | null
          cleared_show_id: string | null
          created_at: string
          device_id: string | null
          id: string
          ip_address: string
          license_key: string | null
          passcode_prefix: string | null
          success: boolean
          user_agent: string | null
        }
        ComputedFields: never
        Insert: {
          cleared_at?: string | null
          cleared_by?: string | null
          cleared_show_id?: string | null
          created_at?: string
          device_id?: string | null
          id?: string
          ip_address: string
          license_key?: string | null
          passcode_prefix?: string | null
          success: boolean
          user_agent?: string | null
        }
        Update: {
          cleared_at?: string | null
          cleared_by?: string | null
          cleared_show_id?: string | null
          created_at?: string
          device_id?: string | null
          id?: string
          ip_address?: string
          license_key?: string | null
          passcode_prefix?: string | null
          success?: boolean
          user_agent?: string | null
        }
        Relationships: []
      }
      manual_results: {
        Row: {
          created_at: string
          dog_id: string
          element: string
          id: string
          judge: string | null
          level: string
          location: string | null
          notes: string | null
          organization: string
          owner_id: string
          placement: number | null
          points_earned: number | null
          result_status: string
          search_time_seconds: number | null
          section: string | null
          show_name: string
          source: string
          sport_template_id: string | null
          trial_date: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          dog_id: string
          element: string
          id?: string
          judge?: string | null
          level: string
          location?: string | null
          notes?: string | null
          organization: string
          owner_id: string
          placement?: number | null
          points_earned?: number | null
          result_status?: string
          search_time_seconds?: number | null
          section?: string | null
          show_name: string
          source?: string
          sport_template_id?: string | null
          trial_date: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          dog_id?: string
          element?: string
          id?: string
          judge?: string | null
          level?: string
          location?: string | null
          notes?: string | null
          organization?: string
          owner_id?: string
          placement?: number | null
          points_earned?: number | null
          result_status?: string
          search_time_seconds?: number | null
          section?: string | null
          show_name?: string
          source?: string
          sport_template_id?: string | null
          trial_date?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "manual_results_dog_id_fkey"
            columns: ["dog_id"]
            isOneToOne: false
            referencedRelation: "dogs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "manual_results_sport_template_id_fkey"
            columns: ["sport_template_id"]
            isOneToOne: false
            referencedRelation: "sport_templates"
            referencedColumns: ["id"]
          },
        ]
      }
      medications: {
        Row: {
          created_at: string | null
          dog_id: string
          dosage: string | null
          end_date: string | null
          frequency: string | null
          id: string
          is_active: boolean | null
          medication_name: string
          prescribing_vet: string | null
          reason: string | null
          start_date: string | null
          updated_at: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string | null
          dog_id: string
          dosage?: string | null
          end_date?: string | null
          frequency?: string | null
          id?: string
          is_active?: boolean | null
          medication_name: string
          prescribing_vet?: string | null
          reason?: string | null
          start_date?: string | null
          updated_at?: string | null
        }
        Update: {
          created_at?: string | null
          dog_id?: string
          dosage?: string | null
          end_date?: string | null
          frequency?: string | null
          id?: string
          is_active?: boolean | null
          medication_name?: string
          prescribing_vet?: string | null
          reason?: string | null
          start_date?: string | null
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "medications_dog_id_fkey"
            columns: ["dog_id"]
            isOneToOne: false
            referencedRelation: "dogs"
            referencedColumns: ["id"]
          },
        ]
      }
      nationals_advancement: {
        Row: {
          advanced: boolean | null
          advancement_rank: number | null
          created_at: string | null
          entry_id: string
          from_day: number
          id: string
          license_key: string | null
          to_day: number
        }
        ComputedFields: never
        Insert: {
          advanced?: boolean | null
          advancement_rank?: number | null
          created_at?: string | null
          entry_id: string
          from_day: number
          id?: string
          license_key?: string | null
          to_day: number
        }
        Update: {
          advanced?: boolean | null
          advancement_rank?: number | null
          created_at?: string | null
          entry_id?: string
          from_day?: number
          id?: string
          license_key?: string | null
          to_day?: number
        }
        Relationships: [
          {
            foreignKeyName: "nationals_advancement_entry_id_fkey"
            columns: ["entry_id"]
            isOneToOne: false
            referencedRelation: "entries"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "nationals_advancement_entry_id_fkey"
            columns: ["entry_id"]
            isOneToOne: false
            referencedRelation: "view_authenticated_entry_results"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "nationals_advancement_entry_id_fkey"
            columns: ["entry_id"]
            isOneToOne: false
            referencedRelation: "view_authenticated_entry_results_replication"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "nationals_advancement_entry_id_fkey"
            columns: ["entry_id"]
            isOneToOne: false
            referencedRelation: "view_entry_with_results"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "nationals_advancement_entry_id_fkey"
            columns: ["entry_id"]
            isOneToOne: false
            referencedRelation: "view_fastest_times"
            referencedColumns: ["entry_id"]
          },
          {
            foreignKeyName: "nationals_advancement_entry_id_fkey"
            columns: ["entry_id"]
            isOneToOne: false
            referencedRelation: "view_myk9q_entries"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "nationals_advancement_entry_id_fkey"
            columns: ["entry_id"]
            isOneToOne: false
            referencedRelation: "view_own_entry_results"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "nationals_advancement_entry_id_fkey"
            columns: ["entry_id"]
            isOneToOne: false
            referencedRelation: "view_stats_summary"
            referencedColumns: ["entry_id"]
          },
        ]
      }
      nationals_rankings: {
        Row: {
          created_at: string | null
          current_rank: number | null
          elements_completed: number | null
          elimination_reason: string | null
          entry_id: string
          id: string
          is_eliminated: boolean | null
          license_key: string | null
          previous_rank: number | null
          total_points: number | null
          total_time_seconds: number | null
          updated_at: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string | null
          current_rank?: number | null
          elements_completed?: number | null
          elimination_reason?: string | null
          entry_id: string
          id?: string
          is_eliminated?: boolean | null
          license_key?: string | null
          previous_rank?: number | null
          total_points?: number | null
          total_time_seconds?: number | null
          updated_at?: string | null
        }
        Update: {
          created_at?: string | null
          current_rank?: number | null
          elements_completed?: number | null
          elimination_reason?: string | null
          entry_id?: string
          id?: string
          is_eliminated?: boolean | null
          license_key?: string | null
          previous_rank?: number | null
          total_points?: number | null
          total_time_seconds?: number | null
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "nationals_rankings_entry_id_fkey"
            columns: ["entry_id"]
            isOneToOne: true
            referencedRelation: "entries"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "nationals_rankings_entry_id_fkey"
            columns: ["entry_id"]
            isOneToOne: true
            referencedRelation: "view_authenticated_entry_results"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "nationals_rankings_entry_id_fkey"
            columns: ["entry_id"]
            isOneToOne: true
            referencedRelation: "view_authenticated_entry_results_replication"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "nationals_rankings_entry_id_fkey"
            columns: ["entry_id"]
            isOneToOne: true
            referencedRelation: "view_entry_with_results"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "nationals_rankings_entry_id_fkey"
            columns: ["entry_id"]
            isOneToOne: true
            referencedRelation: "view_fastest_times"
            referencedColumns: ["entry_id"]
          },
          {
            foreignKeyName: "nationals_rankings_entry_id_fkey"
            columns: ["entry_id"]
            isOneToOne: true
            referencedRelation: "view_myk9q_entries"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "nationals_rankings_entry_id_fkey"
            columns: ["entry_id"]
            isOneToOne: true
            referencedRelation: "view_own_entry_results"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "nationals_rankings_entry_id_fkey"
            columns: ["entry_id"]
            isOneToOne: true
            referencedRelation: "view_stats_summary"
            referencedColumns: ["entry_id"]
          },
        ]
      }
      nationals_scores: {
        Row: {
          competition_day: number
          correct_finds: number | null
          created_at: string | null
          element_type: string
          entry_id: string
          faults: number | null
          id: string
          incorrect_finds: number | null
          is_scored: boolean | null
          license_key: string | null
          no_finish_count: number | null
          points: number | null
          result_status: string | null
          time_seconds: number | null
          updated_at: string | null
        }
        ComputedFields: never
        Insert: {
          competition_day: number
          correct_finds?: number | null
          created_at?: string | null
          element_type: string
          entry_id: string
          faults?: number | null
          id?: string
          incorrect_finds?: number | null
          is_scored?: boolean | null
          license_key?: string | null
          no_finish_count?: number | null
          points?: number | null
          result_status?: string | null
          time_seconds?: number | null
          updated_at?: string | null
        }
        Update: {
          competition_day?: number
          correct_finds?: number | null
          created_at?: string | null
          element_type?: string
          entry_id?: string
          faults?: number | null
          id?: string
          incorrect_finds?: number | null
          is_scored?: boolean | null
          license_key?: string | null
          no_finish_count?: number | null
          points?: number | null
          result_status?: string | null
          time_seconds?: number | null
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "nationals_scores_entry_id_fkey"
            columns: ["entry_id"]
            isOneToOne: false
            referencedRelation: "entries"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "nationals_scores_entry_id_fkey"
            columns: ["entry_id"]
            isOneToOne: false
            referencedRelation: "view_authenticated_entry_results"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "nationals_scores_entry_id_fkey"
            columns: ["entry_id"]
            isOneToOne: false
            referencedRelation: "view_authenticated_entry_results_replication"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "nationals_scores_entry_id_fkey"
            columns: ["entry_id"]
            isOneToOne: false
            referencedRelation: "view_entry_with_results"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "nationals_scores_entry_id_fkey"
            columns: ["entry_id"]
            isOneToOne: false
            referencedRelation: "view_fastest_times"
            referencedColumns: ["entry_id"]
          },
          {
            foreignKeyName: "nationals_scores_entry_id_fkey"
            columns: ["entry_id"]
            isOneToOne: false
            referencedRelation: "view_myk9q_entries"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "nationals_scores_entry_id_fkey"
            columns: ["entry_id"]
            isOneToOne: false
            referencedRelation: "view_own_entry_results"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "nationals_scores_entry_id_fkey"
            columns: ["entry_id"]
            isOneToOne: false
            referencedRelation: "view_stats_summary"
            referencedColumns: ["entry_id"]
          },
        ]
      }
      notification_preferences: {
        Row: {
          auth_user_id: string | null
          created_at: string | null
          email_enabled: boolean | null
          entry_confirmations: boolean | null
          id: string
          lead_dogs: number
          payment_receipts: boolean | null
          promotional: boolean | null
          push_enabled: boolean | null
          results_available: boolean | null
          schedule_changes: boolean | null
          sms_consent_text_version: string | null
          sms_consent_write_token: string | null
          sms_enabled: boolean | null
          sms_opt_in_at: string | null
          sms_opt_in_source: string | null
          sms_opt_out_at: string | null
          sms_phone_e164: string | null
          sms_stop_muted_push_at: string | null
          upcoming_runs: boolean | null
          updated_at: string | null
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          auth_user_id?: string | null
          created_at?: string | null
          email_enabled?: boolean | null
          entry_confirmations?: boolean | null
          id?: string
          lead_dogs?: number
          payment_receipts?: boolean | null
          promotional?: boolean | null
          push_enabled?: boolean | null
          results_available?: boolean | null
          schedule_changes?: boolean | null
          sms_consent_text_version?: string | null
          sms_consent_write_token?: string | null
          sms_enabled?: boolean | null
          sms_opt_in_at?: string | null
          sms_opt_in_source?: string | null
          sms_opt_out_at?: string | null
          sms_phone_e164?: string | null
          sms_stop_muted_push_at?: string | null
          upcoming_runs?: boolean | null
          updated_at?: string | null
          user_id?: string | null
        }
        Update: {
          auth_user_id?: string | null
          created_at?: string | null
          email_enabled?: boolean | null
          entry_confirmations?: boolean | null
          id?: string
          lead_dogs?: number
          payment_receipts?: boolean | null
          promotional?: boolean | null
          push_enabled?: boolean | null
          results_available?: boolean | null
          schedule_changes?: boolean | null
          sms_consent_text_version?: string | null
          sms_consent_write_token?: string | null
          sms_enabled?: boolean | null
          sms_opt_in_at?: string | null
          sms_opt_in_source?: string | null
          sms_opt_out_at?: string | null
          sms_phone_e164?: string | null
          sms_stop_muted_push_at?: string | null
          upcoming_runs?: boolean | null
          updated_at?: string | null
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "notification_preferences_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
        ]
      }
      notification_queue: {
        Row: {
          body: string | null
          channels: string[] | null
          created_at: string | null
          data: Json | null
          error_message: string | null
          id: string
          notification_type: string
          scheduled_for: string | null
          sent_at: string | null
          status: string | null
          title: string
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          body?: string | null
          channels?: string[] | null
          created_at?: string | null
          data?: Json | null
          error_message?: string | null
          id?: string
          notification_type: string
          scheduled_for?: string | null
          sent_at?: string | null
          status?: string | null
          title: string
          user_id?: string | null
        }
        Update: {
          body?: string | null
          channels?: string[] | null
          created_at?: string | null
          data?: Json | null
          error_message?: string | null
          id?: string
          notification_type?: string
          scheduled_for?: string | null
          sent_at?: string | null
          status?: string | null
          title?: string
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "notification_queue_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
        ]
      }
      notifications: {
        Row: {
          created_at: string
          deep_link_url: string | null
          id: string
          message: string
          read_at: string | null
          type: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          deep_link_url?: string | null
          id?: string
          message: string
          read_at?: string | null
          type: string
          user_id: string
        }
        Update: {
          created_at?: string
          deep_link_url?: string | null
          id?: string
          message?: string
          read_at?: string | null
          type?: string
          user_id?: string
        }
        Relationships: []
      }
      ofa_screenings: {
        Row: {
          certification_number: string | null
          created_at: string
          dog_id: string
          id: string
          notes: string | null
          owner_id: string
          result: string | null
          status: string
          test_date: string
          test_type: string
          updated_at: string
          veterinarian: string | null
        }
        ComputedFields: never
        Insert: {
          certification_number?: string | null
          created_at?: string
          dog_id: string
          id?: string
          notes?: string | null
          owner_id: string
          result?: string | null
          status?: string
          test_date: string
          test_type: string
          updated_at?: string
          veterinarian?: string | null
        }
        Update: {
          certification_number?: string | null
          created_at?: string
          dog_id?: string
          id?: string
          notes?: string | null
          owner_id?: string
          result?: string | null
          status?: string
          test_date?: string
          test_type?: string
          updated_at?: string
          veterinarian?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "ofa_screenings_dog_id_fkey"
            columns: ["dog_id"]
            isOneToOne: false
            referencedRelation: "dogs"
            referencedColumns: ["id"]
          },
        ]
      }
      offline_scoring: {
        Row: {
          client_id: string
          conflict_detected: boolean | null
          entry_id: string
          id: string
          resolution: string | null
          scoring_data: NonNullable<Json>
          submitted_at: string | null
          synced: boolean | null
          synced_at: string | null
        }
        ComputedFields: never
        Insert: {
          client_id: string
          conflict_detected?: boolean | null
          entry_id: string
          id?: string
          resolution?: string | null
          scoring_data: NonNullable<Json>
          submitted_at?: string | null
          synced?: boolean | null
          synced_at?: string | null
        }
        Update: {
          client_id?: string
          conflict_detected?: boolean | null
          entry_id?: string
          id?: string
          resolution?: string | null
          scoring_data?: NonNullable<Json>
          submitted_at?: string | null
          synced?: boolean | null
          synced_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "offline_scoring_entry_id_fkey"
            columns: ["entry_id"]
            isOneToOne: false
            referencedRelation: "entries"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "offline_scoring_entry_id_fkey"
            columns: ["entry_id"]
            isOneToOne: false
            referencedRelation: "view_authenticated_entry_results"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "offline_scoring_entry_id_fkey"
            columns: ["entry_id"]
            isOneToOne: false
            referencedRelation: "view_authenticated_entry_results_replication"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "offline_scoring_entry_id_fkey"
            columns: ["entry_id"]
            isOneToOne: false
            referencedRelation: "view_entry_with_results"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "offline_scoring_entry_id_fkey"
            columns: ["entry_id"]
            isOneToOne: false
            referencedRelation: "view_fastest_times"
            referencedColumns: ["entry_id"]
          },
          {
            foreignKeyName: "offline_scoring_entry_id_fkey"
            columns: ["entry_id"]
            isOneToOne: false
            referencedRelation: "view_myk9q_entries"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "offline_scoring_entry_id_fkey"
            columns: ["entry_id"]
            isOneToOne: false
            referencedRelation: "view_own_entry_results"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "offline_scoring_entry_id_fkey"
            columns: ["entry_id"]
            isOneToOne: false
            referencedRelation: "view_stats_summary"
            referencedColumns: ["entry_id"]
          },
        ]
      }
      onboarding_requests: {
        Row: {
          auth_user_id: string
          club_name: string
          club_numbers: NonNullable<Json>
          contact_email: string
          contact_name: string
          contact_phone: string | null
          created_at: string
          first_show_date: string | null
          id: string
          message: string | null
          notes: string | null
          organization: string
          status: string
        }
        ComputedFields: never
        Insert: {
          auth_user_id: string
          club_name: string
          club_numbers?: NonNullable<Json>
          contact_email: string
          contact_name: string
          contact_phone?: string | null
          created_at?: string
          first_show_date?: string | null
          id?: string
          message?: string | null
          notes?: string | null
          organization: string
          status?: string
        }
        Update: {
          auth_user_id?: string
          club_name?: string
          club_numbers?: NonNullable<Json>
          contact_email?: string
          contact_name?: string
          contact_phone?: string | null
          created_at?: string
          first_show_date?: string | null
          id?: string
          message?: string | null
          notes?: string | null
          organization?: string
          status?: string
        }
        Relationships: []
      }
      operator_alerts: {
        Row: {
          created_at: string
          dedupe_key: string | null
          detail: Json | null
          email_attempts: number
          emailed_at: string | null
          id: string
          last_email_attempt_at: string | null
          last_reminder_attempt_at: string | null
          page_attempts: number
          page_detail: Json | null
          page_kind: string | null
          page_lease_token: string | null
          page_lease_until: string | null
          page_show_id: string | null
          page_state: string | null
          paged_at: string | null
          reminded_at: string | null
          reminder_attempts: number
          resolved_at: string | null
          resolved_by: string | null
          severity: string
          source: string
          title: string
          urgent: boolean
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          dedupe_key?: string | null
          detail?: Json | null
          email_attempts?: number
          emailed_at?: string | null
          id?: string
          last_email_attempt_at?: string | null
          last_reminder_attempt_at?: string | null
          page_attempts?: number
          page_detail?: Json | null
          page_kind?: string | null
          page_lease_token?: string | null
          page_lease_until?: string | null
          page_show_id?: string | null
          page_state?: string | null
          paged_at?: string | null
          reminded_at?: string | null
          reminder_attempts?: number
          resolved_at?: string | null
          resolved_by?: string | null
          severity: string
          source: string
          title: string
          urgent?: boolean
        }
        Update: {
          created_at?: string
          dedupe_key?: string | null
          detail?: Json | null
          email_attempts?: number
          emailed_at?: string | null
          id?: string
          last_email_attempt_at?: string | null
          last_reminder_attempt_at?: string | null
          page_attempts?: number
          page_detail?: Json | null
          page_kind?: string | null
          page_lease_token?: string | null
          page_lease_until?: string | null
          page_show_id?: string | null
          page_state?: string | null
          paged_at?: string | null
          reminded_at?: string | null
          reminder_attempts?: number
          resolved_at?: string | null
          resolved_by?: string | null
          severity?: string
          source?: string
          title?: string
          urgent?: boolean
        }
        Relationships: []
      }
      operator_page_tests: {
        Row: {
          accepted: number
          confirmed_at: string | null
          failed: number
          id: string
          sent_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          accepted?: number
          confirmed_at?: string | null
          failed?: number
          id?: string
          sent_at?: string
          user_id: string
        }
        Update: {
          accepted?: number
          confirmed_at?: string | null
          failed?: number
          id?: string
          sent_at?: string
          user_id?: string
        }
        Relationships: []
      }
      organization_agreements: {
        Row: {
          agreement_text: string
          created_at: string | null
          id: string
          organization: string
          updated_at: string | null
        }
        ComputedFields: never
        Insert: {
          agreement_text: string
          created_at?: string | null
          id?: string
          organization: string
          updated_at?: string | null
        }
        Update: {
          agreement_text?: string
          created_at?: string | null
          id?: string
          organization?: string
          updated_at?: string | null
        }
        Relationships: []
      }
      paperwork_prints: {
        Row: {
          class_id: string | null
          coverage: NonNullable<Json>
          created_at: string
          fingerprint: string
          id: string
          printed_at: string
          printed_by: string
          printed_by_name: string
          report_id: string
          scope_kind: string
          show_id: string
          trial_id: string | null
          updated_at: string
          version: number
          void_reason: string | null
          voided_at: string | null
          voided_by: string | null
        }
        ComputedFields: never
        Insert: {
          class_id?: string | null
          coverage: NonNullable<Json>
          created_at?: string
          fingerprint: string
          id: string
          printed_at: string
          printed_by: string
          printed_by_name: string
          report_id: string
          scope_kind: string
          show_id: string
          trial_id?: string | null
          updated_at?: string
          version?: number
          void_reason?: string | null
          voided_at?: string | null
          voided_by?: string | null
        }
        Update: {
          class_id?: string | null
          coverage?: NonNullable<Json>
          created_at?: string
          fingerprint?: string
          id?: string
          printed_at?: string
          printed_by?: string
          printed_by_name?: string
          report_id?: string
          scope_kind?: string
          show_id?: string
          trial_id?: string | null
          updated_at?: string
          version?: number
          void_reason?: string | null
          voided_at?: string | null
          voided_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "paperwork_prints_class_id_fkey"
            columns: ["class_id"]
            isOneToOne: false
            referencedRelation: "classes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "paperwork_prints_class_id_fkey"
            columns: ["class_id"]
            isOneToOne: false
            referencedRelation: "view_breed_stats"
            referencedColumns: ["class_id"]
          },
          {
            foreignKeyName: "paperwork_prints_class_id_fkey"
            columns: ["class_id"]
            isOneToOne: false
            referencedRelation: "view_fastest_times"
            referencedColumns: ["class_id"]
          },
          {
            foreignKeyName: "paperwork_prints_class_id_fkey"
            columns: ["class_id"]
            isOneToOne: false
            referencedRelation: "view_myk9q_entries"
            referencedColumns: ["class_id"]
          },
          {
            foreignKeyName: "paperwork_prints_class_id_fkey"
            columns: ["class_id"]
            isOneToOne: false
            referencedRelation: "view_stats_summary"
            referencedColumns: ["class_id"]
          },
          {
            foreignKeyName: "paperwork_prints_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "shows"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "paperwork_prints_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_breed_stats"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "paperwork_prints_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_clean_sweep_dogs"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "paperwork_prints_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_fastest_times"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "paperwork_prints_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_judge_stats"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "paperwork_prints_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_myk9q_entries"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "paperwork_prints_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_stats_summary"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "paperwork_prints_trial_id_fkey"
            columns: ["trial_id"]
            isOneToOne: false
            referencedRelation: "trials"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "paperwork_prints_trial_id_fkey"
            columns: ["trial_id"]
            isOneToOne: false
            referencedRelation: "view_breed_stats"
            referencedColumns: ["trial_id"]
          },
          {
            foreignKeyName: "paperwork_prints_trial_id_fkey"
            columns: ["trial_id"]
            isOneToOne: false
            referencedRelation: "view_clean_sweep_dogs"
            referencedColumns: ["trial_id"]
          },
          {
            foreignKeyName: "paperwork_prints_trial_id_fkey"
            columns: ["trial_id"]
            isOneToOne: false
            referencedRelation: "view_fastest_times"
            referencedColumns: ["trial_id"]
          },
          {
            foreignKeyName: "paperwork_prints_trial_id_fkey"
            columns: ["trial_id"]
            isOneToOne: false
            referencedRelation: "view_judge_stats"
            referencedColumns: ["trial_id"]
          },
          {
            foreignKeyName: "paperwork_prints_trial_id_fkey"
            columns: ["trial_id"]
            isOneToOne: false
            referencedRelation: "view_myk9q_entries"
            referencedColumns: ["trial_id"]
          },
          {
            foreignKeyName: "paperwork_prints_trial_id_fkey"
            columns: ["trial_id"]
            isOneToOne: false
            referencedRelation: "view_stats_summary"
            referencedColumns: ["trial_id"]
          },
        ]
      }
      pedigree_ancestors: {
        Row: {
          breed: string | null
          call_name: string | null
          color: string | null
          created_at: string
          date_of_birth: string | null
          dog_id: string
          health_info: string | null
          id: string
          linked_dog_id: string | null
          owner_id: string
          photo_url: string | null
          position: string
          registered_name: string
          registration_numbers: Json | null
          sex: string | null
          titles: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          breed?: string | null
          call_name?: string | null
          color?: string | null
          created_at?: string
          date_of_birth?: string | null
          dog_id: string
          health_info?: string | null
          id?: string
          linked_dog_id?: string | null
          owner_id: string
          photo_url?: string | null
          position: string
          registered_name: string
          registration_numbers?: Json | null
          sex?: string | null
          titles?: string | null
          updated_at?: string
        }
        Update: {
          breed?: string | null
          call_name?: string | null
          color?: string | null
          created_at?: string
          date_of_birth?: string | null
          dog_id?: string
          health_info?: string | null
          id?: string
          linked_dog_id?: string | null
          owner_id?: string
          photo_url?: string | null
          position?: string
          registered_name?: string
          registration_numbers?: Json | null
          sex?: string | null
          titles?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "pedigree_ancestors_dog_id_fkey"
            columns: ["dog_id"]
            isOneToOne: false
            referencedRelation: "dogs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pedigree_ancestors_linked_dog_id_fkey"
            columns: ["linked_dog_id"]
            isOneToOne: false
            referencedRelation: "dogs"
            referencedColumns: ["id"]
          },
        ]
      }
      people: {
        Row: {
          agreed_to_tos_at: string | null
          auth_user_id: string | null
          bio: string | null
          city: string | null
          country: string | null
          created_at: string | null
          created_by: string | null
          created_from_show_id: string | null
          deleted_at: string | null
          deleted_by: string | null
          email: string | null
          first_name: string
          id: string
          is_test_account: boolean
          judge_affiliation: string | null
          last_name: string
          license_key: string | null
          merged_into_id: string | null
          phone: string | null
          profile_image: string | null
          state: string | null
          status: string
          street_address: string | null
          updated_at: string | null
          version: number
          zip_code: string | null
        }
        ComputedFields: never
        Insert: {
          agreed_to_tos_at?: string | null
          auth_user_id?: string | null
          bio?: string | null
          city?: string | null
          country?: string | null
          created_at?: string | null
          created_by?: string | null
          created_from_show_id?: string | null
          deleted_at?: string | null
          deleted_by?: string | null
          email?: string | null
          first_name: string
          id?: string
          is_test_account?: boolean
          judge_affiliation?: string | null
          last_name: string
          license_key?: string | null
          merged_into_id?: string | null
          phone?: string | null
          profile_image?: string | null
          state?: string | null
          status?: string
          street_address?: string | null
          updated_at?: string | null
          version?: number
          zip_code?: string | null
        }
        Update: {
          agreed_to_tos_at?: string | null
          auth_user_id?: string | null
          bio?: string | null
          city?: string | null
          country?: string | null
          created_at?: string | null
          created_by?: string | null
          created_from_show_id?: string | null
          deleted_at?: string | null
          deleted_by?: string | null
          email?: string | null
          first_name?: string
          id?: string
          is_test_account?: boolean
          judge_affiliation?: string | null
          last_name?: string
          license_key?: string | null
          merged_into_id?: string | null
          phone?: string | null
          profile_image?: string | null
          state?: string | null
          status?: string
          street_address?: string | null
          updated_at?: string | null
          version?: number
          zip_code?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "people_created_from_show_id_fkey"
            columns: ["created_from_show_id"]
            isOneToOne: false
            referencedRelation: "shows"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "people_created_from_show_id_fkey"
            columns: ["created_from_show_id"]
            isOneToOne: false
            referencedRelation: "view_breed_stats"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "people_created_from_show_id_fkey"
            columns: ["created_from_show_id"]
            isOneToOne: false
            referencedRelation: "view_clean_sweep_dogs"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "people_created_from_show_id_fkey"
            columns: ["created_from_show_id"]
            isOneToOne: false
            referencedRelation: "view_fastest_times"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "people_created_from_show_id_fkey"
            columns: ["created_from_show_id"]
            isOneToOne: false
            referencedRelation: "view_judge_stats"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "people_created_from_show_id_fkey"
            columns: ["created_from_show_id"]
            isOneToOne: false
            referencedRelation: "view_myk9q_entries"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "people_created_from_show_id_fkey"
            columns: ["created_from_show_id"]
            isOneToOne: false
            referencedRelation: "view_stats_summary"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "people_merged_into_id_fkey"
            columns: ["merged_into_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
        ]
      }
      people_private: {
        Row: {
          created_at: string
          date_of_birth: string | null
          junior_handler_numbers: NonNullable<Json>
          person_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          date_of_birth?: string | null
          junior_handler_numbers?: NonNullable<Json>
          person_id: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          date_of_birth?: string | null
          junior_handler_numbers?: NonNullable<Json>
          person_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "people_private_person_id_fkey"
            columns: ["person_id"]
            isOneToOne: true
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
        ]
      }
      performance_metrics: {
        Row: {
          auth_user_id: string | null
          created_at: string | null
          id: string
          license_key: string | null
          metadata: Json | null
          metric_name: string
          metric_type: string
          metric_value: number | null
        }
        ComputedFields: never
        Insert: {
          auth_user_id?: string | null
          created_at?: string | null
          id?: string
          license_key?: string | null
          metadata?: Json | null
          metric_name: string
          metric_type: string
          metric_value?: number | null
        }
        Update: {
          auth_user_id?: string | null
          created_at?: string | null
          id?: string
          license_key?: string | null
          metadata?: Json | null
          metric_name?: string
          metric_type?: string
          metric_value?: number | null
        }
        Relationships: []
      }
      permission_audit_log: {
        Row: {
          action: string
          created_at: string | null
          id: string
          ip_address: string | null
          new_value: Json | null
          old_value: Json | null
          target_id: string | null
          target_type: string | null
          user_agent: string | null
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          action: string
          created_at?: string | null
          id?: string
          ip_address?: string | null
          new_value?: Json | null
          old_value?: Json | null
          target_id?: string | null
          target_type?: string | null
          user_agent?: string | null
          user_id?: string | null
        }
        Update: {
          action?: string
          created_at?: string | null
          id?: string
          ip_address?: string | null
          new_value?: Json | null
          old_value?: Json | null
          target_id?: string | null
          target_type?: string | null
          user_agent?: string | null
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "permission_audit_log_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
        ]
      }
      permissions: {
        Row: {
          category: string | null
          code: string
          created_at: string | null
          description: string | null
          id: string
          name: string
        }
        ComputedFields: never
        Insert: {
          category?: string | null
          code: string
          created_at?: string | null
          description?: string | null
          id?: string
          name: string
        }
        Update: {
          category?: string | null
          code?: string
          created_at?: string | null
          description?: string | null
          id?: string
          name?: string
        }
        Relationships: []
      }
      person_merge_moves: {
        Row: {
          action: string
          column_name: string | null
          detail: NonNullable<Json>
          id: string
          merge_id: string
          new_value: string | null
          old_value: string | null
          row_hash: string
          row_id: string
          seq: number
          table_name: string
          undo_result: string | null
          undone_at: string | null
        }
        ComputedFields: never
        Insert: {
          action: string
          column_name?: string | null
          detail?: NonNullable<Json>
          id?: string
          merge_id: string
          new_value?: string | null
          old_value?: string | null
          row_hash: string
          row_id: string
          seq: number
          table_name: string
          undo_result?: string | null
          undone_at?: string | null
        }
        Update: {
          action?: string
          column_name?: string | null
          detail?: NonNullable<Json>
          id?: string
          merge_id?: string
          new_value?: string | null
          old_value?: string | null
          row_hash?: string
          row_id?: string
          seq?: number
          table_name?: string
          undo_result?: string | null
          undone_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "person_merge_moves_merge_id_fkey"
            columns: ["merge_id"]
            isOneToOne: false
            referencedRelation: "person_merges"
            referencedColumns: ["id"]
          },
        ]
      }
      person_merges: {
        Row: {
          id: string
          kept_auth_user_id: string | null
          kept_person_id: string
          merged_at: string
          merged_by_person_id: string
          merged_person_id: string
          other_auth_user_id: string | null
          preview: NonNullable<Json>
          reason: string
          undo_reason: string | null
          undo_report: Json | null
          undone_at: string | null
          undone_by_person_id: string | null
        }
        ComputedFields: never
        Insert: {
          id?: string
          kept_auth_user_id?: string | null
          kept_person_id: string
          merged_at?: string
          merged_by_person_id: string
          merged_person_id: string
          other_auth_user_id?: string | null
          preview?: NonNullable<Json>
          reason: string
          undo_reason?: string | null
          undo_report?: Json | null
          undone_at?: string | null
          undone_by_person_id?: string | null
        }
        Update: {
          id?: string
          kept_auth_user_id?: string | null
          kept_person_id?: string
          merged_at?: string
          merged_by_person_id?: string
          merged_person_id?: string
          other_auth_user_id?: string | null
          preview?: NonNullable<Json>
          reason?: string
          undo_reason?: string | null
          undo_report?: Json | null
          undone_at?: string | null
          undone_by_person_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "person_merges_kept_person_id_fkey"
            columns: ["kept_person_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "person_merges_merged_by_person_id_fkey"
            columns: ["merged_by_person_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "person_merges_merged_person_id_fkey"
            columns: ["merged_person_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "person_merges_undone_by_person_id_fkey"
            columns: ["undone_by_person_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
        ]
      }
      platform_settings: {
        Row: {
          id: boolean
          payouts_require_approval: boolean
          payouts_require_approval_changed_at: string | null
          payouts_require_approval_changed_by: string | null
          person_merge_enabled: boolean
          platform_fee_flat_cents: number
          platform_fee_min_cents: number
          platform_fee_percent: number
          premium_included: boolean
          stripe_livemode: boolean
          stripe_livemode_since: string | null
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          id?: boolean
          payouts_require_approval?: boolean
          payouts_require_approval_changed_at?: string | null
          payouts_require_approval_changed_by?: string | null
          person_merge_enabled?: boolean
          platform_fee_flat_cents?: number
          platform_fee_min_cents?: number
          platform_fee_percent?: number
          premium_included?: boolean
          stripe_livemode?: boolean
          stripe_livemode_since?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          id?: boolean
          payouts_require_approval?: boolean
          payouts_require_approval_changed_at?: string | null
          payouts_require_approval_changed_by?: string | null
          person_merge_enabled?: boolean
          platform_fee_flat_cents?: number
          platform_fee_min_cents?: number
          platform_fee_percent?: number
          premium_included?: boolean
          stripe_livemode?: boolean
          stripe_livemode_since?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "platform_settings_payouts_require_approval_changed_by_fkey"
            columns: ["payouts_require_approval_changed_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "platform_settings_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
        ]
      }
      platform_waitlist: {
        Row: {
          access_granted_at: string | null
          access_invite_sent_at: string | null
          beta_invited_at: string | null
          created_at: string
          current_system: string | null
          email: string
          id: string
          ip_address: unknown
          name: string | null
          notes: string | null
          notified_at: string | null
          role: string | null
          source: string
          sports: string[] | null
          switch_reason: string | null
          unsubscribed_at: string | null
          user_agent: string | null
        }
        ComputedFields: never
        Insert: {
          access_granted_at?: string | null
          access_invite_sent_at?: string | null
          beta_invited_at?: string | null
          created_at?: string
          current_system?: string | null
          email: string
          id?: string
          ip_address?: unknown
          name?: string | null
          notes?: string | null
          notified_at?: string | null
          role?: string | null
          source: string
          sports?: string[] | null
          switch_reason?: string | null
          unsubscribed_at?: string | null
          user_agent?: string | null
        }
        Update: {
          access_granted_at?: string | null
          access_invite_sent_at?: string | null
          beta_invited_at?: string | null
          created_at?: string
          current_system?: string | null
          email?: string
          id?: string
          ip_address?: unknown
          name?: string | null
          notes?: string | null
          notified_at?: string | null
          role?: string | null
          source?: string
          sports?: string[] | null
          switch_reason?: string | null
          unsubscribed_at?: string | null
          user_agent?: string | null
        }
        Relationships: []
      }
      premium_generation_attempts: {
        Row: {
          attempted_at: string
          auth_user_id: string
          id: string
          show_id: string
        }
        ComputedFields: never
        Insert: {
          attempted_at?: string
          auth_user_id: string
          id?: string
          show_id: string
        }
        Update: {
          attempted_at?: string
          auth_user_id?: string
          id?: string
          show_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "premium_generation_attempts_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "shows"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "premium_generation_attempts_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_breed_stats"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "premium_generation_attempts_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_clean_sweep_dogs"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "premium_generation_attempts_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_fastest_times"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "premium_generation_attempts_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_judge_stats"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "premium_generation_attempts_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_myk9q_entries"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "premium_generation_attempts_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_stats_summary"
            referencedColumns: ["show_id"]
          },
        ]
      }
      premium_generations: {
        Row: {
          club_id: string
          field_overrides: NonNullable<Json>
          generated_at: string
          id: string
          narrative_edits: NonNullable<Json>
          org: string
          show_id: string
          template_id: string | null
        }
        ComputedFields: never
        Insert: {
          club_id: string
          field_overrides?: NonNullable<Json>
          generated_at?: string
          id?: string
          narrative_edits?: NonNullable<Json>
          org: string
          show_id: string
          template_id?: string | null
        }
        Update: {
          club_id?: string
          field_overrides?: NonNullable<Json>
          generated_at?: string
          id?: string
          narrative_edits?: NonNullable<Json>
          org?: string
          show_id?: string
          template_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "premium_generations_club_id_fkey"
            columns: ["club_id"]
            isOneToOne: false
            referencedRelation: "clubs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "premium_generations_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "shows"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "premium_generations_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_breed_stats"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "premium_generations_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_clean_sweep_dogs"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "premium_generations_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_fastest_times"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "premium_generations_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_judge_stats"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "premium_generations_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_myk9q_entries"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "premium_generations_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_stats_summary"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "premium_generations_template_id_fkey"
            columns: ["template_id"]
            isOneToOne: false
            referencedRelation: "club_premium_templates"
            referencedColumns: ["id"]
          },
        ]
      }
      presence_samples: {
        Row: {
          active_users: number
          sampled_at: string
          signed_out_devices: number | null
          zeros_recorded: boolean
        }
        ComputedFields: never
        Insert: {
          active_users: number
          sampled_at: string
          signed_out_devices?: number | null
          zeros_recorded?: boolean
        }
        Update: {
          active_users?: number
          sampled_at?: string
          signed_out_devices?: number | null
          zeros_recorded?: boolean
        }
        Relationships: []
      }
      presence_show_samples: {
        Row: {
          active_users: number
          sampled_at: string
          show_id: string
        }
        ComputedFields: never
        Insert: {
          active_users: number
          sampled_at: string
          show_id: string
        }
        Update: {
          active_users?: number
          sampled_at?: string
          show_id?: string
        }
        Relationships: []
      }
      presence_signed_out_show_samples: {
        Row: {
          devices: number
          sampled_at: string
          show_id: string
        }
        ComputedFields: never
        Insert: {
          devices: number
          sampled_at: string
          show_id: string
        }
        Update: {
          devices?: number
          sampled_at?: string
          show_id?: string
        }
        Relationships: []
      }
      push_notification_queue: {
        Row: {
          attempts: number | null
          body: string | null
          created_at: string | null
          data: Json | null
          error_message: string | null
          id: string
          max_attempts: number | null
          priority: string | null
          scheduled_for: string | null
          sent_at: string | null
          status: string | null
          subscription_id: string | null
          title: string
        }
        ComputedFields: never
        Insert: {
          attempts?: number | null
          body?: string | null
          created_at?: string | null
          data?: Json | null
          error_message?: string | null
          id?: string
          max_attempts?: number | null
          priority?: string | null
          scheduled_for?: string | null
          sent_at?: string | null
          status?: string | null
          subscription_id?: string | null
          title: string
        }
        Update: {
          attempts?: number | null
          body?: string | null
          created_at?: string | null
          data?: Json | null
          error_message?: string | null
          id?: string
          max_attempts?: number | null
          priority?: string | null
          scheduled_for?: string | null
          sent_at?: string | null
          status?: string | null
          subscription_id?: string | null
          title?: string
        }
        Relationships: [
          {
            foreignKeyName: "push_notification_queue_subscription_id_fkey"
            columns: ["subscription_id"]
            isOneToOne: false
            referencedRelation: "push_subscriptions"
            referencedColumns: ["id"]
          },
        ]
      }
      push_subscriptions: {
        Row: {
          auth: string | null
          created_at: string | null
          endpoint: string
          id: string
          license_key: string | null
          p256dh: string | null
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          auth?: string | null
          created_at?: string | null
          endpoint: string
          id?: string
          license_key?: string | null
          p256dh?: string | null
          user_id?: string | null
        }
        Update: {
          auth?: string | null
          created_at?: string | null
          endpoint?: string
          id?: string
          license_key?: string | null
          p256dh?: string | null
          user_id?: string | null
        }
        Relationships: []
      }
      query_speed_snapshots: {
        Row: {
          calls: number
          captured_at: string
          delta_calls: number | null
          delta_total_ms: number | null
          id: string
          label: string
          queryid: string
          stats_since: string
          toplevel: boolean
          total_exec_time_ms: number
          userid: number
        }
        ComputedFields: never
        Insert: {
          calls: number
          captured_at?: string
          delta_calls?: number | null
          delta_total_ms?: number | null
          id?: string
          label: string
          queryid: string
          stats_since: string
          toplevel: boolean
          total_exec_time_ms: number
          userid: number
        }
        Update: {
          calls?: number
          captured_at?: string
          delta_calls?: number | null
          delta_total_ms?: number | null
          id?: string
          label?: string
          queryid?: string
          stats_since?: string
          toplevel?: boolean
          total_exec_time_ms?: number
          userid?: number
        }
        Relationships: []
      }
      refund_request_attempts: {
        Row: {
          approved_by_auth_user_id: string
          attempt_no: number
          created_at: string
          failure_reason: string | null
          id: string
          request_id: string
          status: string
          stripe_refund_id: string | null
          updated_at: string
          version: number
        }
        ComputedFields: never
        Insert: {
          approved_by_auth_user_id: string
          attempt_no: number
          created_at?: string
          failure_reason?: string | null
          id?: string
          request_id: string
          status?: string
          stripe_refund_id?: string | null
          updated_at?: string
          version?: number
        }
        Update: {
          approved_by_auth_user_id?: string
          attempt_no?: number
          created_at?: string
          failure_reason?: string | null
          id?: string
          request_id?: string
          status?: string
          stripe_refund_id?: string | null
          updated_at?: string
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "refund_request_attempts_request_id_fkey"
            columns: ["request_id"]
            isOneToOne: false
            referencedRelation: "refund_requests"
            referencedColumns: ["id"]
          },
        ]
      }
      refund_requests: {
        Row: {
          amount_cents: number
          cart_id: string | null
          created_at: string
          detail: NonNullable<Json>
          entry_payment_link_id: string | null
          id: string
          kind: string
          last_failure: string | null
          reason: string
          resolution_note: string | null
          resolved_at: string | null
          resolved_by_auth_user_id: string | null
          show_id: string | null
          status: string
          stripe_checkout_session_id: string
          stripe_payment_intent_id: string
          stripe_subscription_id: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          amount_cents: number
          cart_id?: string | null
          created_at?: string
          detail?: NonNullable<Json>
          entry_payment_link_id?: string | null
          id?: string
          kind: string
          last_failure?: string | null
          reason: string
          resolution_note?: string | null
          resolved_at?: string | null
          resolved_by_auth_user_id?: string | null
          show_id?: string | null
          status?: string
          stripe_checkout_session_id: string
          stripe_payment_intent_id: string
          stripe_subscription_id?: string | null
          updated_at?: string
        }
        Update: {
          amount_cents?: number
          cart_id?: string | null
          created_at?: string
          detail?: NonNullable<Json>
          entry_payment_link_id?: string | null
          id?: string
          kind?: string
          last_failure?: string | null
          reason?: string
          resolution_note?: string | null
          resolved_at?: string | null
          resolved_by_auth_user_id?: string | null
          show_id?: string | null
          status?: string
          stripe_checkout_session_id?: string
          stripe_payment_intent_id?: string
          stripe_subscription_id?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "refund_requests_cart_id_fkey"
            columns: ["cart_id"]
            isOneToOne: false
            referencedRelation: "entry_carts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "refund_requests_entry_payment_link_id_fkey"
            columns: ["entry_payment_link_id"]
            isOneToOne: false
            referencedRelation: "entry_payment_links"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "refund_requests_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "shows"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "refund_requests_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_breed_stats"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "refund_requests_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_clean_sweep_dogs"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "refund_requests_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_fastest_times"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "refund_requests_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_judge_stats"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "refund_requests_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_myk9q_entries"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "refund_requests_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_stats_summary"
            referencedColumns: ["show_id"]
          },
        ]
      }
      registry_deadline_reminders: {
        Row: {
          accepted_recipients: string[]
          claimed_at: string
          deadline_date: string
          id: string
          recipient_count: number | null
          registry_id: string
          sent_at: string | null
          show_id: string
        }
        ComputedFields: never
        Insert: {
          accepted_recipients?: string[]
          claimed_at?: string
          deadline_date: string
          id?: string
          recipient_count?: number | null
          registry_id: string
          sent_at?: string | null
          show_id: string
        }
        Update: {
          accepted_recipients?: string[]
          claimed_at?: string
          deadline_date?: string
          id?: string
          recipient_count?: number | null
          registry_id?: string
          sent_at?: string | null
          show_id?: string
        }
        Relationships: []
      }
      result_submissions: {
        Row: {
          id: string
          organization: string
          show_id: string
          sport_type: string
          status: string
          submitted_at: string
          submitted_by: string | null
          trial_id: string | null
          withdrawn_at: string | null
          withdrawn_by: string | null
          withdrawn_reason: string | null
          xml_payload: string | null
        }
        ComputedFields: never
        Insert: {
          id?: string
          organization: string
          show_id: string
          sport_type: string
          status?: string
          submitted_at?: string
          submitted_by?: string | null
          trial_id?: string | null
          withdrawn_at?: string | null
          withdrawn_by?: string | null
          withdrawn_reason?: string | null
          xml_payload?: string | null
        }
        Update: {
          id?: string
          organization?: string
          show_id?: string
          sport_type?: string
          status?: string
          submitted_at?: string
          submitted_by?: string | null
          trial_id?: string | null
          withdrawn_at?: string | null
          withdrawn_by?: string | null
          withdrawn_reason?: string | null
          xml_payload?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "result_submissions_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "shows"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "result_submissions_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_breed_stats"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "result_submissions_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_clean_sweep_dogs"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "result_submissions_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_fastest_times"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "result_submissions_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_judge_stats"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "result_submissions_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_myk9q_entries"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "result_submissions_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_stats_summary"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "result_submissions_submitted_by_fkey"
            columns: ["submitted_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "result_submissions_trial_id_fkey"
            columns: ["trial_id"]
            isOneToOne: false
            referencedRelation: "trials"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "result_submissions_trial_id_fkey"
            columns: ["trial_id"]
            isOneToOne: false
            referencedRelation: "view_breed_stats"
            referencedColumns: ["trial_id"]
          },
          {
            foreignKeyName: "result_submissions_trial_id_fkey"
            columns: ["trial_id"]
            isOneToOne: false
            referencedRelation: "view_clean_sweep_dogs"
            referencedColumns: ["trial_id"]
          },
          {
            foreignKeyName: "result_submissions_trial_id_fkey"
            columns: ["trial_id"]
            isOneToOne: false
            referencedRelation: "view_fastest_times"
            referencedColumns: ["trial_id"]
          },
          {
            foreignKeyName: "result_submissions_trial_id_fkey"
            columns: ["trial_id"]
            isOneToOne: false
            referencedRelation: "view_judge_stats"
            referencedColumns: ["trial_id"]
          },
          {
            foreignKeyName: "result_submissions_trial_id_fkey"
            columns: ["trial_id"]
            isOneToOne: false
            referencedRelation: "view_myk9q_entries"
            referencedColumns: ["trial_id"]
          },
          {
            foreignKeyName: "result_submissions_trial_id_fkey"
            columns: ["trial_id"]
            isOneToOne: false
            referencedRelation: "view_stats_summary"
            referencedColumns: ["trial_id"]
          },
          {
            foreignKeyName: "result_submissions_withdrawn_by_fkey"
            columns: ["withdrawn_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
        ]
      }
      ringside_containment: {
        Row: {
          backpressure_ms: number
          calibrated: boolean
          calm_samples: number
          id: boolean
          last_sample_at: string
          last_seq: number
          rearm_after_calm_samples: number
          state: string
          trip_conflict_delta: number | null
          trip_conflicts_per_minute: number
          trip_reason: string | null
          tripped_at: string | null
        }
        ComputedFields: never
        Insert: {
          backpressure_ms?: number
          calibrated?: boolean
          calm_samples?: number
          id?: boolean
          last_sample_at?: string
          last_seq?: number
          rearm_after_calm_samples?: number
          state?: string
          trip_conflict_delta?: number | null
          trip_conflicts_per_minute?: number
          trip_reason?: string | null
          tripped_at?: string | null
        }
        Update: {
          backpressure_ms?: number
          calibrated?: boolean
          calm_samples?: number
          id?: boolean
          last_sample_at?: string
          last_seq?: number
          rearm_after_calm_samples?: number
          state?: string
          trip_conflict_delta?: number | null
          trip_conflicts_per_minute?: number
          trip_reason?: string | null
          tripped_at?: string | null
        }
        Relationships: []
      }
      ringside_containment_audit: {
        Row: {
          actor: string | null
          conflict_delta: number | null
          event: string
          id: number
          occurred_at: string
          reason: string | null
        }
        ComputedFields: never
        Insert: {
          actor?: string | null
          conflict_delta?: number | null
          event: string
          id?: never
          occurred_at?: string
          reason?: string | null
        }
        Update: {
          actor?: string | null
          conflict_delta?: number | null
          event?: string
          id?: never
          occurred_at?: string
          reason?: string | null
        }
        Relationships: []
      }
      ringside_refused_scores: {
        Row: {
          class_id: string
          entry_id: string
          failure_kind: string | null
          fields: NonNullable<Json>
          handled_at: string | null
          handled_by: string | null
          id: string
          mutation_id: string
          reason: string | null
          reported_at: string
          reporter_person_id: string | null
          reporter_role: string | null
          reporter_user_id: string
          show_id: string
        }
        ComputedFields: never
        Insert: {
          class_id: string
          entry_id: string
          failure_kind?: string | null
          fields?: NonNullable<Json>
          handled_at?: string | null
          handled_by?: string | null
          id?: string
          mutation_id: string
          reason?: string | null
          reported_at?: string
          reporter_person_id?: string | null
          reporter_role?: string | null
          reporter_user_id: string
          show_id: string
        }
        Update: {
          class_id?: string
          entry_id?: string
          failure_kind?: string | null
          fields?: NonNullable<Json>
          handled_at?: string | null
          handled_by?: string | null
          id?: string
          mutation_id?: string
          reason?: string | null
          reported_at?: string
          reporter_person_id?: string | null
          reporter_role?: string | null
          reporter_user_id?: string
          show_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "ringside_refused_scores_entry_id_fkey"
            columns: ["entry_id"]
            isOneToOne: false
            referencedRelation: "entries"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ringside_refused_scores_entry_id_fkey"
            columns: ["entry_id"]
            isOneToOne: false
            referencedRelation: "view_authenticated_entry_results"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ringside_refused_scores_entry_id_fkey"
            columns: ["entry_id"]
            isOneToOne: false
            referencedRelation: "view_authenticated_entry_results_replication"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ringside_refused_scores_entry_id_fkey"
            columns: ["entry_id"]
            isOneToOne: false
            referencedRelation: "view_entry_with_results"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ringside_refused_scores_entry_id_fkey"
            columns: ["entry_id"]
            isOneToOne: false
            referencedRelation: "view_fastest_times"
            referencedColumns: ["entry_id"]
          },
          {
            foreignKeyName: "ringside_refused_scores_entry_id_fkey"
            columns: ["entry_id"]
            isOneToOne: false
            referencedRelation: "view_myk9q_entries"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ringside_refused_scores_entry_id_fkey"
            columns: ["entry_id"]
            isOneToOne: false
            referencedRelation: "view_own_entry_results"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ringside_refused_scores_entry_id_fkey"
            columns: ["entry_id"]
            isOneToOne: false
            referencedRelation: "view_stats_summary"
            referencedColumns: ["entry_id"]
          },
        ]
      }
      ringside_sessions: {
        Row: {
          created_at: string
          favorited_armbands: string[]
          last_seen_at: string | null
          last_seen_route: string | null
          role: string
          show_id: string
          show_passcode_id: string | null
          subscription_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          favorited_armbands?: string[]
          last_seen_at?: string | null
          last_seen_route?: string | null
          role: string
          show_id: string
          show_passcode_id?: string | null
          subscription_id: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          favorited_armbands?: string[]
          last_seen_at?: string | null
          last_seen_route?: string | null
          role?: string
          show_id?: string
          show_passcode_id?: string | null
          subscription_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "ringside_sessions_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "shows"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ringside_sessions_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_breed_stats"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "ringside_sessions_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_clean_sweep_dogs"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "ringside_sessions_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_fastest_times"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "ringside_sessions_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_judge_stats"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "ringside_sessions_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_myk9q_entries"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "ringside_sessions_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_stats_summary"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "ringside_sessions_show_passcode_id_fkey"
            columns: ["show_passcode_id"]
            isOneToOne: false
            referencedRelation: "show_passcodes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ringside_sessions_subscription_id_fkey"
            columns: ["subscription_id"]
            isOneToOne: false
            referencedRelation: "push_subscriptions"
            referencedColumns: ["id"]
          },
        ]
      }
      role_permissions: {
        Row: {
          created_at: string | null
          id: string
          permission_id: string
          role_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string | null
          id?: string
          permission_id: string
          role_id: string
        }
        Update: {
          created_at?: string | null
          id?: string
          permission_id?: string
          role_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "role_permissions_permission_id_fkey"
            columns: ["permission_id"]
            isOneToOne: false
            referencedRelation: "permissions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "role_permissions_role_id_fkey"
            columns: ["role_id"]
            isOneToOne: false
            referencedRelation: "roles"
            referencedColumns: ["id"]
          },
        ]
      }
      role_requests: {
        Row: {
          auth_user_id: string
          club_id: string | null
          created_at: string
          id: string
          person_id: string
          requested_role: string
          requested_scope: string
          requester_note: string | null
          reviewed_at: string | null
          reviewed_by: string | null
          reviewer_note: string | null
          show_id: string | null
          status: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          auth_user_id: string
          club_id?: string | null
          created_at?: string
          id?: string
          person_id: string
          requested_role: string
          requested_scope?: string
          requester_note?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          reviewer_note?: string | null
          show_id?: string | null
          status?: string
          updated_at?: string
        }
        Update: {
          auth_user_id?: string
          club_id?: string | null
          created_at?: string
          id?: string
          person_id?: string
          requested_role?: string
          requested_scope?: string
          requester_note?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          reviewer_note?: string | null
          show_id?: string | null
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "role_requests_club_id_fkey"
            columns: ["club_id"]
            isOneToOne: false
            referencedRelation: "clubs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "role_requests_person_id_fkey"
            columns: ["person_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "role_requests_reviewed_by_fkey"
            columns: ["reviewed_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "role_requests_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "shows"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "role_requests_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_breed_stats"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "role_requests_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_clean_sweep_dogs"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "role_requests_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_fastest_times"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "role_requests_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_judge_stats"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "role_requests_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_myk9q_entries"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "role_requests_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_stats_summary"
            referencedColumns: ["show_id"]
          },
        ]
      }
      roles: {
        Row: {
          created_at: string | null
          description: string | null
          id: string
          is_system: boolean | null
          name: string
          permissions: string[] | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string | null
          description?: string | null
          id?: string
          is_system?: boolean | null
          name: string
          permissions?: string[] | null
        }
        Update: {
          created_at?: string | null
          description?: string | null
          id?: string
          is_system?: boolean | null
          name?: string
          permissions?: string[] | null
        }
        Relationships: []
      }
      rule_organizations: {
        Row: {
          code: string
          created_at: string | null
          id: string
          name: string
          website: string | null
        }
        ComputedFields: never
        Insert: {
          code: string
          created_at?: string | null
          id?: string
          name: string
          website?: string | null
        }
        Update: {
          code?: string
          created_at?: string | null
          id?: string
          name?: string
          website?: string | null
        }
        Relationships: []
      }
      rule_sports: {
        Row: {
          code: string
          created_at: string | null
          id: string
          name: string
          organization_id: string | null
        }
        ComputedFields: never
        Insert: {
          code: string
          created_at?: string | null
          id?: string
          name: string
          organization_id?: string | null
        }
        Update: {
          code?: string
          created_at?: string | null
          id?: string
          name?: string
          organization_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "rule_sports_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "rule_organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      rulebooks: {
        Row: {
          created_at: string | null
          effective_date: string | null
          id: string
          organization_id: string | null
          source_url: string | null
          sport_id: string | null
          title: string
          version: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string | null
          effective_date?: string | null
          id?: string
          organization_id?: string | null
          source_url?: string | null
          sport_id?: string | null
          title: string
          version?: string | null
        }
        Update: {
          created_at?: string | null
          effective_date?: string | null
          id?: string
          organization_id?: string | null
          source_url?: string | null
          sport_id?: string | null
          title?: string
          version?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "rulebooks_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "rule_organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "rulebooks_sport_id_fkey"
            columns: ["sport_id"]
            isOneToOne: false
            referencedRelation: "rule_sports"
            referencedColumns: ["id"]
          },
        ]
      }
      rules: {
        Row: {
          content: string
          created_at: string | null
          embedding: string | null
          id: string
          keywords: string[] | null
          rule_number: string | null
          rulebook_id: string | null
          section: string | null
          title: string | null
        }
        ComputedFields: never
        Insert: {
          content: string
          created_at?: string | null
          embedding?: string | null
          id?: string
          keywords?: string[] | null
          rule_number?: string | null
          rulebook_id?: string | null
          section?: string | null
          title?: string | null
        }
        Update: {
          content?: string
          created_at?: string | null
          embedding?: string | null
          id?: string
          keywords?: string[] | null
          rule_number?: string | null
          rulebook_id?: string | null
          section?: string | null
          title?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "rules_rulebook_id_fkey"
            columns: ["rulebook_id"]
            isOneToOne: false
            referencedRelation: "rulebooks"
            referencedColumns: ["id"]
          },
        ]
      }
      rules_feedback: {
        Row: {
          created_at: string | null
          feedback_text: string | null
          helpful: boolean | null
          id: string
          query_log_id: string | null
          rule_id: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string | null
          feedback_text?: string | null
          helpful?: boolean | null
          id?: string
          query_log_id?: string | null
          rule_id?: string | null
        }
        Update: {
          created_at?: string | null
          feedback_text?: string | null
          helpful?: boolean | null
          id?: string
          query_log_id?: string | null
          rule_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "rules_feedback_query_log_id_fkey"
            columns: ["query_log_id"]
            isOneToOne: false
            referencedRelation: "rules_query_log"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "rules_feedback_rule_id_fkey"
            columns: ["rule_id"]
            isOneToOne: false
            referencedRelation: "rules"
            referencedColumns: ["id"]
          },
        ]
      }
      rules_query_log: {
        Row: {
          created_at: string | null
          id: string
          license_key: string | null
          query: string
          response_time_ms: number | null
          results_count: number | null
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string | null
          id?: string
          license_key?: string | null
          query: string
          response_time_ms?: number | null
          results_count?: number | null
          user_id?: string | null
        }
        Update: {
          created_at?: string | null
          id?: string
          license_key?: string | null
          query?: string
          response_time_ms?: number | null
          results_count?: number | null
          user_id?: string | null
        }
        Relationships: []
      }
      secretary_tasks: {
        Row: {
          assignee_id: string | null
          club_id: string
          completed_at: string | null
          created_at: string
          created_by: string
          description: string | null
          due_date: string | null
          id: string
          priority: string | null
          show_id: string | null
          status: string
          title: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          assignee_id?: string | null
          club_id: string
          completed_at?: string | null
          created_at?: string
          created_by: string
          description?: string | null
          due_date?: string | null
          id?: string
          priority?: string | null
          show_id?: string | null
          status?: string
          title: string
          updated_at?: string
        }
        Update: {
          assignee_id?: string | null
          club_id?: string
          completed_at?: string | null
          created_at?: string
          created_by?: string
          description?: string | null
          due_date?: string | null
          id?: string
          priority?: string | null
          show_id?: string | null
          status?: string
          title?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "secretary_tasks_assignee_id_fkey"
            columns: ["assignee_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "secretary_tasks_club_id_fkey"
            columns: ["club_id"]
            isOneToOne: false
            referencedRelation: "clubs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "secretary_tasks_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "secretary_tasks_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "shows"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "secretary_tasks_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_breed_stats"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "secretary_tasks_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_clean_sweep_dogs"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "secretary_tasks_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_fastest_times"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "secretary_tasks_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_judge_stats"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "secretary_tasks_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_myk9q_entries"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "secretary_tasks_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_stats_summary"
            referencedColumns: ["show_id"]
          },
        ]
      }
      show_announcement_reads: {
        Row: {
          announcement_id: string
          id: string
          read_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          announcement_id: string
          id?: string
          read_at?: string
          user_id: string
        }
        Update: {
          announcement_id?: string
          id?: string
          read_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "show_announcement_reads_announcement_id_fkey"
            columns: ["announcement_id"]
            isOneToOne: false
            referencedRelation: "show_announcements"
            referencedColumns: ["id"]
          },
        ]
      }
      show_announcements: {
        Row: {
          author_id: string
          author_name: string | null
          author_role: string
          content: string
          created_at: string
          expires_at: string | null
          id: string
          is_active: boolean
          priority: string
          show_id: string
          title: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          author_id: string
          author_name?: string | null
          author_role: string
          content: string
          created_at?: string
          expires_at?: string | null
          id?: string
          is_active?: boolean
          priority?: string
          show_id: string
          title: string
          updated_at?: string
        }
        Update: {
          author_id?: string
          author_name?: string | null
          author_role?: string
          content?: string
          created_at?: string
          expires_at?: string | null
          id?: string
          is_active?: boolean
          priority?: string
          show_id?: string
          title?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "show_announcements_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "shows"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "show_announcements_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_breed_stats"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "show_announcements_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_clean_sweep_dogs"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "show_announcements_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_fastest_times"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "show_announcements_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_judge_stats"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "show_announcements_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_myk9q_entries"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "show_announcements_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_stats_summary"
            referencedColumns: ["show_id"]
          },
        ]
      }
      show_close_notes: {
        Row: {
          closed_open_lines: Json | null
          reopen_reason: string | null
          show_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          closed_open_lines?: Json | null
          reopen_reason?: string | null
          show_id: string
          updated_at?: string
        }
        Update: {
          closed_open_lines?: Json | null
          reopen_reason?: string | null
          show_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "show_close_notes_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: true
            referencedRelation: "shows"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "show_close_notes_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: true
            referencedRelation: "view_breed_stats"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "show_close_notes_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: true
            referencedRelation: "view_clean_sweep_dogs"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "show_close_notes_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: true
            referencedRelation: "view_fastest_times"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "show_close_notes_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: true
            referencedRelation: "view_judge_stats"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "show_close_notes_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: true
            referencedRelation: "view_myk9q_entries"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "show_close_notes_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: true
            referencedRelation: "view_stats_summary"
            referencedColumns: ["show_id"]
          },
        ]
      }
      show_committee_members: {
        Row: {
          created_at: string
          display_name: string | null
          id: string
          person_id: string | null
          show_id: string
          sort_order: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          display_name?: string | null
          id?: string
          person_id?: string | null
          show_id: string
          sort_order?: number
          updated_at?: string
        }
        Update: {
          created_at?: string
          display_name?: string | null
          id?: string
          person_id?: string | null
          show_id?: string
          sort_order?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "show_committee_members_person_id_fkey"
            columns: ["person_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "show_committee_members_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "shows"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "show_committee_members_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_breed_stats"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "show_committee_members_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_clean_sweep_dogs"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "show_committee_members_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_fastest_times"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "show_committee_members_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_judge_stats"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "show_committee_members_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_myk9q_entries"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "show_committee_members_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_stats_summary"
            referencedColumns: ["show_id"]
          },
        ]
      }
      show_eve_nudge_log: {
        Row: {
          auth_user_id: string
          claimed_at: string
          delivered_at: string | null
          id: string
          show_id: string
          trial_date: string
        }
        ComputedFields: never
        Insert: {
          auth_user_id: string
          claimed_at?: string
          delivered_at?: string | null
          id?: string
          show_id: string
          trial_date: string
        }
        Update: {
          auth_user_id?: string
          claimed_at?: string
          delivered_at?: string | null
          id?: string
          show_id?: string
          trial_date?: string
        }
        Relationships: [
          {
            foreignKeyName: "show_eve_nudge_log_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "shows"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "show_eve_nudge_log_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_breed_stats"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "show_eve_nudge_log_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_clean_sweep_dogs"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "show_eve_nudge_log_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_fastest_times"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "show_eve_nudge_log_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_judge_stats"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "show_eve_nudge_log_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_myk9q_entries"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "show_eve_nudge_log_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_stats_summary"
            referencedColumns: ["show_id"]
          },
        ]
      }
      show_exhibitor_notes: {
        Row: {
          created_at: string
          id: string
          note: string
          person_id: string
          show_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          note: string
          person_id: string
          show_id: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          id?: string
          note?: string
          person_id?: string
          show_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "show_exhibitor_notes_person_id_fkey"
            columns: ["person_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
        ]
      }
      show_incidents: {
        Row: {
          action_taken: string | null
          class_id: string | null
          created_at: string
          created_by: string
          created_by_name: string | null
          description: string | null
          dog_id: string | null
          dog_name: string | null
          entry_id: string | null
          handler_id: string | null
          handler_name: string | null
          id: string
          incident_type: string
          judge_id: string | null
          judge_name: string | null
          occurred_at: string
          severity: string
          show_id: string
          summary: string
          trial_id: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          action_taken?: string | null
          class_id?: string | null
          created_at?: string
          created_by: string
          created_by_name?: string | null
          description?: string | null
          dog_id?: string | null
          dog_name?: string | null
          entry_id?: string | null
          handler_id?: string | null
          handler_name?: string | null
          id?: string
          incident_type: string
          judge_id?: string | null
          judge_name?: string | null
          occurred_at?: string
          severity?: string
          show_id: string
          summary: string
          trial_id?: string | null
          updated_at?: string
        }
        Update: {
          action_taken?: string | null
          class_id?: string | null
          created_at?: string
          created_by?: string
          created_by_name?: string | null
          description?: string | null
          dog_id?: string | null
          dog_name?: string | null
          entry_id?: string | null
          handler_id?: string | null
          handler_name?: string | null
          id?: string
          incident_type?: string
          judge_id?: string | null
          judge_name?: string | null
          occurred_at?: string
          severity?: string
          show_id?: string
          summary?: string
          trial_id?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "show_incidents_class_id_fkey"
            columns: ["class_id"]
            isOneToOne: false
            referencedRelation: "classes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "show_incidents_class_id_fkey"
            columns: ["class_id"]
            isOneToOne: false
            referencedRelation: "view_breed_stats"
            referencedColumns: ["class_id"]
          },
          {
            foreignKeyName: "show_incidents_class_id_fkey"
            columns: ["class_id"]
            isOneToOne: false
            referencedRelation: "view_fastest_times"
            referencedColumns: ["class_id"]
          },
          {
            foreignKeyName: "show_incidents_class_id_fkey"
            columns: ["class_id"]
            isOneToOne: false
            referencedRelation: "view_myk9q_entries"
            referencedColumns: ["class_id"]
          },
          {
            foreignKeyName: "show_incidents_class_id_fkey"
            columns: ["class_id"]
            isOneToOne: false
            referencedRelation: "view_stats_summary"
            referencedColumns: ["class_id"]
          },
          {
            foreignKeyName: "show_incidents_dog_id_fkey"
            columns: ["dog_id"]
            isOneToOne: false
            referencedRelation: "dogs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "show_incidents_entry_id_fkey"
            columns: ["entry_id"]
            isOneToOne: false
            referencedRelation: "entries"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "show_incidents_entry_id_fkey"
            columns: ["entry_id"]
            isOneToOne: false
            referencedRelation: "view_authenticated_entry_results"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "show_incidents_entry_id_fkey"
            columns: ["entry_id"]
            isOneToOne: false
            referencedRelation: "view_authenticated_entry_results_replication"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "show_incidents_entry_id_fkey"
            columns: ["entry_id"]
            isOneToOne: false
            referencedRelation: "view_entry_with_results"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "show_incidents_entry_id_fkey"
            columns: ["entry_id"]
            isOneToOne: false
            referencedRelation: "view_fastest_times"
            referencedColumns: ["entry_id"]
          },
          {
            foreignKeyName: "show_incidents_entry_id_fkey"
            columns: ["entry_id"]
            isOneToOne: false
            referencedRelation: "view_myk9q_entries"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "show_incidents_entry_id_fkey"
            columns: ["entry_id"]
            isOneToOne: false
            referencedRelation: "view_own_entry_results"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "show_incidents_entry_id_fkey"
            columns: ["entry_id"]
            isOneToOne: false
            referencedRelation: "view_stats_summary"
            referencedColumns: ["entry_id"]
          },
          {
            foreignKeyName: "show_incidents_handler_id_fkey"
            columns: ["handler_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "show_incidents_judge_id_fkey"
            columns: ["judge_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "show_incidents_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "shows"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "show_incidents_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_breed_stats"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "show_incidents_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_clean_sweep_dogs"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "show_incidents_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_fastest_times"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "show_incidents_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_judge_stats"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "show_incidents_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_myk9q_entries"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "show_incidents_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_stats_summary"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "show_incidents_trial_id_fkey"
            columns: ["trial_id"]
            isOneToOne: false
            referencedRelation: "trials"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "show_incidents_trial_id_fkey"
            columns: ["trial_id"]
            isOneToOne: false
            referencedRelation: "view_breed_stats"
            referencedColumns: ["trial_id"]
          },
          {
            foreignKeyName: "show_incidents_trial_id_fkey"
            columns: ["trial_id"]
            isOneToOne: false
            referencedRelation: "view_clean_sweep_dogs"
            referencedColumns: ["trial_id"]
          },
          {
            foreignKeyName: "show_incidents_trial_id_fkey"
            columns: ["trial_id"]
            isOneToOne: false
            referencedRelation: "view_fastest_times"
            referencedColumns: ["trial_id"]
          },
          {
            foreignKeyName: "show_incidents_trial_id_fkey"
            columns: ["trial_id"]
            isOneToOne: false
            referencedRelation: "view_judge_stats"
            referencedColumns: ["trial_id"]
          },
          {
            foreignKeyName: "show_incidents_trial_id_fkey"
            columns: ["trial_id"]
            isOneToOne: false
            referencedRelation: "view_myk9q_entries"
            referencedColumns: ["trial_id"]
          },
          {
            foreignKeyName: "show_incidents_trial_id_fkey"
            columns: ["trial_id"]
            isOneToOne: false
            referencedRelation: "view_stats_summary"
            referencedColumns: ["trial_id"]
          },
        ]
      }
      show_judge_supplies: {
        Row: {
          created_at: string
          id: string
          included: boolean
          is_custom: boolean
          item_label: string
          judge_name: string
          note: string | null
          person_id: string | null
          show_id: string
          sort_order: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          included?: boolean
          is_custom?: boolean
          item_label: string
          judge_name: string
          note?: string | null
          person_id?: string | null
          show_id: string
          sort_order?: number
          updated_at?: string
        }
        Update: {
          created_at?: string
          id?: string
          included?: boolean
          is_custom?: boolean
          item_label?: string
          judge_name?: string
          note?: string | null
          person_id?: string | null
          show_id?: string
          sort_order?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "show_judge_supplies_person_id_fkey"
            columns: ["person_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "show_judge_supplies_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "shows"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "show_judge_supplies_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_breed_stats"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "show_judge_supplies_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_clean_sweep_dogs"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "show_judge_supplies_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_fastest_times"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "show_judge_supplies_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_judge_stats"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "show_judge_supplies_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_myk9q_entries"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "show_judge_supplies_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_stats_summary"
            referencedColumns: ["show_id"]
          },
        ]
      }
      show_lifecycle_email_attempts: {
        Row: {
          attempted_at: string
          attempted_by: string | null
          email_log_id: string | null
          error_message: string | null
          id: string
          job_id: string
          resend_message_id: string | null
          status: string
        }
        ComputedFields: never
        Insert: {
          attempted_at?: string
          attempted_by?: string | null
          email_log_id?: string | null
          error_message?: string | null
          id?: string
          job_id: string
          resend_message_id?: string | null
          status: string
        }
        Update: {
          attempted_at?: string
          attempted_by?: string | null
          email_log_id?: string | null
          error_message?: string | null
          id?: string
          job_id?: string
          resend_message_id?: string | null
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "show_lifecycle_email_attempts_email_log_id_fkey"
            columns: ["email_log_id"]
            isOneToOne: false
            referencedRelation: "email_log"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "show_lifecycle_email_attempts_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "show_lifecycle_email_jobs"
            referencedColumns: ["id"]
          },
        ]
      }
      show_lifecycle_email_job_requests: {
        Row: {
          created_at: string
          job_id: string
          request_key: string
          show_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          job_id: string
          request_key: string
          show_id: string
        }
        Update: {
          created_at?: string
          job_id?: string
          request_key?: string
          show_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "show_lifecycle_email_job_requests_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "show_lifecycle_email_jobs"
            referencedColumns: ["id"]
          },
        ]
      }
      show_lifecycle_email_jobs: {
        Row: {
          attempt_id: string | null
          auto_send: boolean
          batch_key: string | null
          body: string | null
          claimed_until: string | null
          correction_for_job_id: string | null
          created_at: string
          created_by: string | null
          dismissed_at: string | null
          due_at: string
          email_log_id: string | null
          enrollment_id: string | null
          entry_changes: NonNullable<Json>
          entry_id: string | null
          id: string
          idempotency_key: string
          judge_changes: NonNullable<Json>
          prepared_at: string
          preview_warnings: NonNullable<Json>
          recipient_email: string | null
          recipient_name: string | null
          recipient_person_id: string | null
          recipient_scope: string
          rendered_body: string | null
          rendered_secretary_note: string | null
          rendered_subject: string | null
          retry_at: string | null
          secretary_note: string | null
          sent_at: string | null
          show_id: string
          skipped_at: string | null
          status: string
          step_id: string
          step_type: string
          subject: string | null
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          attempt_id?: string | null
          auto_send?: boolean
          batch_key?: string | null
          body?: string | null
          claimed_until?: string | null
          correction_for_job_id?: string | null
          created_at?: string
          created_by?: string | null
          dismissed_at?: string | null
          due_at?: string
          email_log_id?: string | null
          enrollment_id?: string | null
          entry_changes?: NonNullable<Json>
          entry_id?: string | null
          id?: string
          idempotency_key: string
          judge_changes?: NonNullable<Json>
          prepared_at?: string
          preview_warnings?: NonNullable<Json>
          recipient_email?: string | null
          recipient_name?: string | null
          recipient_person_id?: string | null
          recipient_scope: string
          rendered_body?: string | null
          rendered_secretary_note?: string | null
          rendered_subject?: string | null
          retry_at?: string | null
          secretary_note?: string | null
          sent_at?: string | null
          show_id: string
          skipped_at?: string | null
          status?: string
          step_id: string
          step_type: string
          subject?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          attempt_id?: string | null
          auto_send?: boolean
          batch_key?: string | null
          body?: string | null
          claimed_until?: string | null
          correction_for_job_id?: string | null
          created_at?: string
          created_by?: string | null
          dismissed_at?: string | null
          due_at?: string
          email_log_id?: string | null
          enrollment_id?: string | null
          entry_changes?: NonNullable<Json>
          entry_id?: string | null
          id?: string
          idempotency_key?: string
          judge_changes?: NonNullable<Json>
          prepared_at?: string
          preview_warnings?: NonNullable<Json>
          recipient_email?: string | null
          recipient_name?: string | null
          recipient_person_id?: string | null
          recipient_scope?: string
          rendered_body?: string | null
          rendered_secretary_note?: string | null
          rendered_subject?: string | null
          retry_at?: string | null
          secretary_note?: string | null
          sent_at?: string | null
          show_id?: string
          skipped_at?: string | null
          status?: string
          step_id?: string
          step_type?: string
          subject?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "show_lifecycle_email_jobs_correction_for_job_id_fkey"
            columns: ["correction_for_job_id"]
            isOneToOne: false
            referencedRelation: "show_lifecycle_email_jobs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "show_lifecycle_email_jobs_email_log_id_fkey"
            columns: ["email_log_id"]
            isOneToOne: false
            referencedRelation: "email_log"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "show_lifecycle_email_jobs_enrollment_id_fkey"
            columns: ["enrollment_id"]
            isOneToOne: false
            referencedRelation: "enrollments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "show_lifecycle_email_jobs_entry_id_fkey"
            columns: ["entry_id"]
            isOneToOne: false
            referencedRelation: "entries"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "show_lifecycle_email_jobs_entry_id_fkey"
            columns: ["entry_id"]
            isOneToOne: false
            referencedRelation: "view_authenticated_entry_results"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "show_lifecycle_email_jobs_entry_id_fkey"
            columns: ["entry_id"]
            isOneToOne: false
            referencedRelation: "view_authenticated_entry_results_replication"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "show_lifecycle_email_jobs_entry_id_fkey"
            columns: ["entry_id"]
            isOneToOne: false
            referencedRelation: "view_entry_with_results"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "show_lifecycle_email_jobs_entry_id_fkey"
            columns: ["entry_id"]
            isOneToOne: false
            referencedRelation: "view_fastest_times"
            referencedColumns: ["entry_id"]
          },
          {
            foreignKeyName: "show_lifecycle_email_jobs_entry_id_fkey"
            columns: ["entry_id"]
            isOneToOne: false
            referencedRelation: "view_myk9q_entries"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "show_lifecycle_email_jobs_entry_id_fkey"
            columns: ["entry_id"]
            isOneToOne: false
            referencedRelation: "view_own_entry_results"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "show_lifecycle_email_jobs_entry_id_fkey"
            columns: ["entry_id"]
            isOneToOne: false
            referencedRelation: "view_stats_summary"
            referencedColumns: ["entry_id"]
          },
          {
            foreignKeyName: "show_lifecycle_email_jobs_recipient_person_id_fkey"
            columns: ["recipient_person_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "show_lifecycle_email_jobs_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "shows"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "show_lifecycle_email_jobs_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_breed_stats"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "show_lifecycle_email_jobs_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_clean_sweep_dogs"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "show_lifecycle_email_jobs_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_fastest_times"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "show_lifecycle_email_jobs_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_judge_stats"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "show_lifecycle_email_jobs_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_myk9q_entries"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "show_lifecycle_email_jobs_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_stats_summary"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "show_lifecycle_email_jobs_step_id_fkey"
            columns: ["step_id"]
            isOneToOne: false
            referencedRelation: "show_lifecycle_email_steps"
            referencedColumns: ["id"]
          },
        ]
      }
      show_lifecycle_email_steps: {
        Row: {
          created_at: string
          id: string
          is_enabled: boolean
          show_id: string
          step_type: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          is_enabled?: boolean
          show_id: string
          step_type: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          id?: string
          is_enabled?: boolean
          show_id?: string
          step_type?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "show_lifecycle_email_steps_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "shows"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "show_lifecycle_email_steps_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_breed_stats"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "show_lifecycle_email_steps_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_clean_sweep_dogs"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "show_lifecycle_email_steps_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_fastest_times"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "show_lifecycle_email_steps_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_judge_stats"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "show_lifecycle_email_steps_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_myk9q_entries"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "show_lifecycle_email_steps_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_stats_summary"
            referencedColumns: ["show_id"]
          },
        ]
      }
      show_message_threads: {
        Row: {
          created_at: string
          id: string
          last_message_at: string
          participant_id: string
          show_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          last_message_at?: string
          participant_id: string
          show_id: string
        }
        Update: {
          created_at?: string
          id?: string
          last_message_at?: string
          participant_id?: string
          show_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "show_message_threads_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "shows"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "show_message_threads_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_breed_stats"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "show_message_threads_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_clean_sweep_dogs"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "show_message_threads_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_fastest_times"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "show_message_threads_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_judge_stats"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "show_message_threads_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_myk9q_entries"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "show_message_threads_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_stats_summary"
            referencedColumns: ["show_id"]
          },
        ]
      }
      show_messages: {
        Row: {
          body: string
          created_at: string
          group_label: string | null
          id: string
          push_alert: boolean
          read_at: string | null
          sender_id: string
          show_id: string
          thread_id: string
        }
        ComputedFields: never
        Insert: {
          body: string
          created_at?: string
          group_label?: string | null
          id?: string
          push_alert?: boolean
          read_at?: string | null
          sender_id: string
          show_id: string
          thread_id: string
        }
        Update: {
          body?: string
          created_at?: string
          group_label?: string | null
          id?: string
          push_alert?: boolean
          read_at?: string | null
          sender_id?: string
          show_id?: string
          thread_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "show_messages_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "shows"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "show_messages_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_breed_stats"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "show_messages_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_clean_sweep_dogs"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "show_messages_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_fastest_times"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "show_messages_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_judge_stats"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "show_messages_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_myk9q_entries"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "show_messages_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_stats_summary"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "show_messages_thread_id_fkey"
            columns: ["thread_id"]
            isOneToOne: false
            referencedRelation: "show_message_threads"
            referencedColumns: ["id"]
          },
        ]
      }
      show_money_locks: {
        Row: {
          created_at: string
          expires_at: string
          holder: string
          lock_id: string
          show_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          expires_at: string
          holder: string
          lock_id: string
          show_id: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          expires_at?: string
          holder?: string
          lock_id?: string
          show_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "show_money_locks_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: true
            referencedRelation: "shows"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "show_money_locks_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: true
            referencedRelation: "view_breed_stats"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "show_money_locks_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: true
            referencedRelation: "view_clean_sweep_dogs"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "show_money_locks_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: true
            referencedRelation: "view_fastest_times"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "show_money_locks_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: true
            referencedRelation: "view_judge_stats"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "show_money_locks_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: true
            referencedRelation: "view_myk9q_entries"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "show_money_locks_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: true
            referencedRelation: "view_stats_summary"
            referencedColumns: ["show_id"]
          },
        ]
      }
      show_officials: {
        Row: {
          created_at: string
          created_by: string | null
          id: string
          person_id: string
          premium_mailing_address: string | null
          role: string
          show_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          id?: string
          person_id: string
          premium_mailing_address?: string | null
          role: string
          show_id: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          id?: string
          person_id?: string
          premium_mailing_address?: string | null
          role?: string
          show_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "show_officials_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "show_officials_person_id_fkey"
            columns: ["person_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "show_officials_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "shows"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "show_officials_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_breed_stats"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "show_officials_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_clean_sweep_dogs"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "show_officials_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_fastest_times"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "show_officials_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_judge_stats"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "show_officials_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_myk9q_entries"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "show_officials_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_stats_summary"
            referencedColumns: ["show_id"]
          },
        ]
      }
      show_passcodes: {
        Row: {
          created_at: string
          id: string
          passcode_ciphertext: string | null
          passcode_hash: string
          person_id: string | null
          role: string
          show_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          passcode_ciphertext?: string | null
          passcode_hash: string
          person_id?: string | null
          role: string
          show_id: string
        }
        Update: {
          created_at?: string
          id?: string
          passcode_ciphertext?: string | null
          passcode_hash?: string
          person_id?: string | null
          role?: string
          show_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "show_passcodes_person_id_fkey"
            columns: ["person_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "show_passcodes_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "shows"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "show_passcodes_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_breed_stats"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "show_passcodes_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_clean_sweep_dogs"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "show_passcodes_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_fastest_times"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "show_passcodes_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_judge_stats"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "show_passcodes_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_myk9q_entries"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "show_passcodes_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_stats_summary"
            referencedColumns: ["show_id"]
          },
        ]
      }
      show_payments: {
        Row: {
          amount: number
          client_payment_id: string | null
          created_at: string
          enrollment_id: string | null
          entry_id: string | null
          for_entry_id: string | null
          id: string
          kind: string
          method: string
          note: string | null
          received_on: string
          recorded_by: string | null
          reference: string | null
          show_id: string
        }
        ComputedFields: never
        Insert: {
          amount: number
          client_payment_id?: string | null
          created_at?: string
          enrollment_id?: string | null
          entry_id?: string | null
          for_entry_id?: string | null
          id?: string
          kind: string
          method: string
          note?: string | null
          received_on: string
          recorded_by?: string | null
          reference?: string | null
          show_id: string
        }
        Update: {
          amount?: number
          client_payment_id?: string | null
          created_at?: string
          enrollment_id?: string | null
          entry_id?: string | null
          for_entry_id?: string | null
          id?: string
          kind?: string
          method?: string
          note?: string | null
          received_on?: string
          recorded_by?: string | null
          reference?: string | null
          show_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "show_payments_enrollment_id_fkey"
            columns: ["enrollment_id"]
            isOneToOne: false
            referencedRelation: "enrollments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "show_payments_entry_id_fkey"
            columns: ["entry_id"]
            isOneToOne: false
            referencedRelation: "entries"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "show_payments_entry_id_fkey"
            columns: ["entry_id"]
            isOneToOne: false
            referencedRelation: "view_authenticated_entry_results"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "show_payments_entry_id_fkey"
            columns: ["entry_id"]
            isOneToOne: false
            referencedRelation: "view_authenticated_entry_results_replication"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "show_payments_entry_id_fkey"
            columns: ["entry_id"]
            isOneToOne: false
            referencedRelation: "view_entry_with_results"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "show_payments_entry_id_fkey"
            columns: ["entry_id"]
            isOneToOne: false
            referencedRelation: "view_fastest_times"
            referencedColumns: ["entry_id"]
          },
          {
            foreignKeyName: "show_payments_entry_id_fkey"
            columns: ["entry_id"]
            isOneToOne: false
            referencedRelation: "view_myk9q_entries"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "show_payments_entry_id_fkey"
            columns: ["entry_id"]
            isOneToOne: false
            referencedRelation: "view_own_entry_results"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "show_payments_entry_id_fkey"
            columns: ["entry_id"]
            isOneToOne: false
            referencedRelation: "view_stats_summary"
            referencedColumns: ["entry_id"]
          },
          {
            foreignKeyName: "show_payments_for_entry_id_fkey"
            columns: ["for_entry_id"]
            isOneToOne: false
            referencedRelation: "entries"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "show_payments_for_entry_id_fkey"
            columns: ["for_entry_id"]
            isOneToOne: false
            referencedRelation: "view_authenticated_entry_results"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "show_payments_for_entry_id_fkey"
            columns: ["for_entry_id"]
            isOneToOne: false
            referencedRelation: "view_authenticated_entry_results_replication"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "show_payments_for_entry_id_fkey"
            columns: ["for_entry_id"]
            isOneToOne: false
            referencedRelation: "view_entry_with_results"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "show_payments_for_entry_id_fkey"
            columns: ["for_entry_id"]
            isOneToOne: false
            referencedRelation: "view_fastest_times"
            referencedColumns: ["entry_id"]
          },
          {
            foreignKeyName: "show_payments_for_entry_id_fkey"
            columns: ["for_entry_id"]
            isOneToOne: false
            referencedRelation: "view_myk9q_entries"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "show_payments_for_entry_id_fkey"
            columns: ["for_entry_id"]
            isOneToOne: false
            referencedRelation: "view_own_entry_results"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "show_payments_for_entry_id_fkey"
            columns: ["for_entry_id"]
            isOneToOne: false
            referencedRelation: "view_stats_summary"
            referencedColumns: ["entry_id"]
          },
          {
            foreignKeyName: "show_payments_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "shows"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "show_payments_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_breed_stats"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "show_payments_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_clean_sweep_dogs"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "show_payments_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_fastest_times"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "show_payments_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_judge_stats"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "show_payments_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_myk9q_entries"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "show_payments_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_stats_summary"
            referencedColumns: ["show_id"]
          },
        ]
      }
      show_payouts: {
        Row: {
          amount_cents: number
          approval_reminded_at: string | null
          approval_reset_reason: string | null
          approved_amount_cents: number | null
          approved_at: string | null
          approved_by: string | null
          approved_stripe_account_id: string | null
          club_stripe_account_id: string | null
          completed_at: string | null
          created_at: string
          failure_reason: string | null
          hold_reason: string | null
          id: string
          paid_destination_checked: boolean | null
          paid_stripe_account_id: string | null
          scheduled_date: string | null
          show_id: string
          status: string
          stripe_transfer_id: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          amount_cents: number
          approval_reminded_at?: string | null
          approval_reset_reason?: string | null
          approved_amount_cents?: number | null
          approved_at?: string | null
          approved_by?: string | null
          approved_stripe_account_id?: string | null
          club_stripe_account_id?: string | null
          completed_at?: string | null
          created_at?: string
          failure_reason?: string | null
          hold_reason?: string | null
          id?: string
          paid_destination_checked?: boolean | null
          paid_stripe_account_id?: string | null
          scheduled_date?: string | null
          show_id: string
          status?: string
          stripe_transfer_id?: string | null
          updated_at?: string
        }
        Update: {
          amount_cents?: number
          approval_reminded_at?: string | null
          approval_reset_reason?: string | null
          approved_amount_cents?: number | null
          approved_at?: string | null
          approved_by?: string | null
          approved_stripe_account_id?: string | null
          club_stripe_account_id?: string | null
          completed_at?: string | null
          created_at?: string
          failure_reason?: string | null
          hold_reason?: string | null
          id?: string
          paid_destination_checked?: boolean | null
          paid_stripe_account_id?: string | null
          scheduled_date?: string | null
          show_id?: string
          status?: string
          stripe_transfer_id?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "show_payouts_club_stripe_account_id_fkey"
            columns: ["club_stripe_account_id"]
            isOneToOne: false
            referencedRelation: "club_stripe_accounts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "show_payouts_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "shows"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "show_payouts_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_breed_stats"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "show_payouts_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_clean_sweep_dogs"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "show_payouts_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_fastest_times"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "show_payouts_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_judge_stats"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "show_payouts_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_myk9q_entries"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "show_payouts_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_stats_summary"
            referencedColumns: ["show_id"]
          },
        ]
      }
      show_templates: {
        Row: {
          club_id: string | null
          created_at: string | null
          created_by: string | null
          default_day_of_show_fee: number | null
          default_entry_period_days: number | null
          default_max_entries_per_dog: number | null
          default_pre_entry_fee: number | null
          description: string | null
          id: string
          is_public: boolean | null
          name: string
          show_type: string
          template_data: Json | null
          updated_at: string | null
        }
        ComputedFields: never
        Insert: {
          club_id?: string | null
          created_at?: string | null
          created_by?: string | null
          default_day_of_show_fee?: number | null
          default_entry_period_days?: number | null
          default_max_entries_per_dog?: number | null
          default_pre_entry_fee?: number | null
          description?: string | null
          id?: string
          is_public?: boolean | null
          name: string
          show_type: string
          template_data?: Json | null
          updated_at?: string | null
        }
        Update: {
          club_id?: string | null
          created_at?: string | null
          created_by?: string | null
          default_day_of_show_fee?: number | null
          default_entry_period_days?: number | null
          default_max_entries_per_dog?: number | null
          default_pre_entry_fee?: number | null
          description?: string | null
          id?: string
          is_public?: boolean | null
          name?: string
          show_type?: string
          template_data?: Json | null
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "show_templates_club_id_fkey"
            columns: ["club_id"]
            isOneToOne: false
            referencedRelation: "clubs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "show_templates_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
        ]
      }
      show_visibility_settings: {
        Row: {
          faults_timing: string
          placement_timing: string
          preset: string | null
          qualification_timing: string
          results_private: boolean
          self_checkin_enabled: boolean
          show_id: string
          time_timing: string
          updated_at: string | null
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          faults_timing?: string
          placement_timing?: string
          preset?: string | null
          qualification_timing?: string
          results_private?: boolean
          self_checkin_enabled?: boolean
          show_id: string
          time_timing?: string
          updated_at?: string | null
          updated_by?: string | null
        }
        Update: {
          faults_timing?: string
          placement_timing?: string
          preset?: string | null
          qualification_timing?: string
          results_private?: boolean
          self_checkin_enabled?: boolean
          show_id?: string
          time_timing?: string
          updated_at?: string | null
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "show_visibility_settings_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: true
            referencedRelation: "shows"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "show_visibility_settings_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: true
            referencedRelation: "view_breed_stats"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "show_visibility_settings_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: true
            referencedRelation: "view_clean_sweep_dogs"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "show_visibility_settings_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: true
            referencedRelation: "view_fastest_times"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "show_visibility_settings_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: true
            referencedRelation: "view_judge_stats"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "show_visibility_settings_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: true
            referencedRelation: "view_myk9q_entries"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "show_visibility_settings_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: true
            referencedRelation: "view_stats_summary"
            referencedColumns: ["show_id"]
          },
        ]
      }
      show_waivers: {
        Row: {
          added_at: string
          added_by: string | null
          show_id: string
          waiver_id: string
        }
        ComputedFields: never
        Insert: {
          added_at?: string
          added_by?: string | null
          show_id: string
          waiver_id: string
        }
        Update: {
          added_at?: string
          added_by?: string | null
          show_id?: string
          waiver_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "show_waivers_waiver_id_fkey"
            columns: ["waiver_id"]
            isOneToOne: false
            referencedRelation: "club_waivers"
            referencedColumns: ["id"]
          },
        ]
      }
      shows: {
        Row: {
          accent_color: string | null
          accept_cash_payments: boolean
          accept_check_payments: boolean
          accepts_day_of_entries: boolean
          address: string | null
          allow_class_changes_after_close: boolean
          allow_non_owner_handlers: boolean | null
          allow_same_day_move_ups: boolean
          allow_waitlist: boolean
          asca_sanction_status: string | null
          brand_color: string
          cc_secretary_on_exhibitor_emails: boolean
          city: string | null
          closed_at: string | null
          club_id: string
          confirmation_message: string | null
          cover_image_url: string | null
          created_at: string | null
          day_of_show_fee: number | null
          default_judge_day_capacity: number
          deleted_at: string | null
          deleted_by: string | null
          description: string | null
          draw_close_date: string | null
          draw_close_time: string | null
          draw_held_on: string | null
          draw_held_place: string | null
          draw_held_time: string | null
          early_discount_ends_on: string | null
          end_date: string
          entry_close_date: string | null
          entry_close_time: string
          entry_method: string
          entry_open_date: string | null
          entry_open_time: string
          experience_is_published: boolean
          experience_published_at: string | null
          experience_published_content: NonNullable<Json>
          experience_published_style: string | null
          first_public_at: string | null
          id: string
          is_nationals: boolean
          junior_handler_fee: number | null
          latitude: number | null
          license_key: string | null
          location: string | null
          logo_url: string | null
          longitude: number | null
          mail_in_auto_release: boolean
          mail_in_deadline: string | null
          mail_in_release_date: string | null
          mail_in_strategy: string | null
          mail_in_value: number | null
          max_entries_per_dog: number | null
          max_total_entries: number | null
          name: string
          online_entries_enabled: boolean
          organization: string
          own_premium_link: string | null
          photographer_contact: string | null
          pre_entry_fee: number | null
          premium_publish_version: number
          published_premium_at: string | null
          published_premium_fingerprint: string | null
          published_premium_path: string | null
          published_premium_url: string | null
          published_premium_version: number | null
          publishes_own_premium: boolean
          reopened_at: string | null
          results_released_at: string | null
          results_visible_to_all: boolean | null
          scents_by_level: string | null
          secretary_email: string | null
          spectators_policy: string | null
          start_date: string
          starting_armband_number: number
          state: string | null
          status: string | null
          style: string
          updated_at: string | null
          uses_device_scoring: boolean
          uses_paper_packet: boolean
          uses_volunteers: boolean
          venue_name: string | null
          venue_wifi_network: string | null
          venue_wifi_password: string | null
          version: number
          waitlist_auto_offer: boolean
          waitlist_close_date: string | null
          waitlist_close_time: string | null
          waitlist_limit: number | null
          waitlist_payment_deadline_hours: number
          withdrawal_cutoff_date: string | null
          withdrawal_policy_notes: string | null
          withdrawal_policy_text: string | null
          withdrawal_retention_type: string | null
          withdrawal_retention_value: number | null
          zip_code: string | null
        }
        ComputedFields: never
        Insert: {
          accent_color?: string | null
          accept_cash_payments?: boolean
          accept_check_payments?: boolean
          accepts_day_of_entries?: boolean
          address?: string | null
          allow_class_changes_after_close?: boolean
          allow_non_owner_handlers?: boolean | null
          allow_same_day_move_ups?: boolean
          allow_waitlist?: boolean
          asca_sanction_status?: string | null
          brand_color?: string
          cc_secretary_on_exhibitor_emails?: boolean
          city?: string | null
          closed_at?: string | null
          club_id: string
          confirmation_message?: string | null
          cover_image_url?: string | null
          created_at?: string | null
          day_of_show_fee?: number | null
          default_judge_day_capacity?: number
          deleted_at?: string | null
          deleted_by?: string | null
          description?: string | null
          draw_close_date?: string | null
          draw_close_time?: string | null
          draw_held_on?: string | null
          draw_held_place?: string | null
          draw_held_time?: string | null
          early_discount_ends_on?: string | null
          end_date: string
          entry_close_date?: string | null
          entry_close_time?: string
          entry_method?: string
          entry_open_date?: string | null
          entry_open_time?: string
          experience_is_published?: boolean
          experience_published_at?: string | null
          experience_published_content?: NonNullable<Json>
          experience_published_style?: string | null
          first_public_at?: string | null
          id?: string
          is_nationals?: boolean
          junior_handler_fee?: number | null
          latitude?: number | null
          license_key?: string | null
          location?: string | null
          logo_url?: string | null
          longitude?: number | null
          mail_in_auto_release?: boolean
          mail_in_deadline?: string | null
          mail_in_release_date?: string | null
          mail_in_strategy?: string | null
          mail_in_value?: number | null
          max_entries_per_dog?: number | null
          max_total_entries?: number | null
          name: string
          online_entries_enabled?: boolean
          organization: string
          own_premium_link?: string | null
          photographer_contact?: string | null
          pre_entry_fee?: number | null
          premium_publish_version?: number
          published_premium_at?: string | null
          published_premium_fingerprint?: string | null
          published_premium_path?: string | null
          published_premium_url?: string | null
          published_premium_version?: number | null
          publishes_own_premium?: boolean
          reopened_at?: string | null
          results_released_at?: string | null
          results_visible_to_all?: boolean | null
          scents_by_level?: string | null
          secretary_email?: string | null
          spectators_policy?: string | null
          start_date: string
          starting_armband_number?: number
          state?: string | null
          status?: string | null
          style?: string
          updated_at?: string | null
          uses_device_scoring?: boolean
          uses_paper_packet?: boolean
          uses_volunteers?: boolean
          venue_name?: string | null
          venue_wifi_network?: string | null
          venue_wifi_password?: string | null
          version?: number
          waitlist_auto_offer?: boolean
          waitlist_close_date?: string | null
          waitlist_close_time?: string | null
          waitlist_limit?: number | null
          waitlist_payment_deadline_hours?: number
          withdrawal_cutoff_date?: string | null
          withdrawal_policy_notes?: string | null
          withdrawal_policy_text?: string | null
          withdrawal_retention_type?: string | null
          withdrawal_retention_value?: number | null
          zip_code?: string | null
        }
        Update: {
          accent_color?: string | null
          accept_cash_payments?: boolean
          accept_check_payments?: boolean
          accepts_day_of_entries?: boolean
          address?: string | null
          allow_class_changes_after_close?: boolean
          allow_non_owner_handlers?: boolean | null
          allow_same_day_move_ups?: boolean
          allow_waitlist?: boolean
          asca_sanction_status?: string | null
          brand_color?: string
          cc_secretary_on_exhibitor_emails?: boolean
          city?: string | null
          closed_at?: string | null
          club_id?: string
          confirmation_message?: string | null
          cover_image_url?: string | null
          created_at?: string | null
          day_of_show_fee?: number | null
          default_judge_day_capacity?: number
          deleted_at?: string | null
          deleted_by?: string | null
          description?: string | null
          draw_close_date?: string | null
          draw_close_time?: string | null
          draw_held_on?: string | null
          draw_held_place?: string | null
          draw_held_time?: string | null
          early_discount_ends_on?: string | null
          end_date?: string
          entry_close_date?: string | null
          entry_close_time?: string
          entry_method?: string
          entry_open_date?: string | null
          entry_open_time?: string
          experience_is_published?: boolean
          experience_published_at?: string | null
          experience_published_content?: NonNullable<Json>
          experience_published_style?: string | null
          first_public_at?: string | null
          id?: string
          is_nationals?: boolean
          junior_handler_fee?: number | null
          latitude?: number | null
          license_key?: string | null
          location?: string | null
          logo_url?: string | null
          longitude?: number | null
          mail_in_auto_release?: boolean
          mail_in_deadline?: string | null
          mail_in_release_date?: string | null
          mail_in_strategy?: string | null
          mail_in_value?: number | null
          max_entries_per_dog?: number | null
          max_total_entries?: number | null
          name?: string
          online_entries_enabled?: boolean
          organization?: string
          own_premium_link?: string | null
          photographer_contact?: string | null
          pre_entry_fee?: number | null
          premium_publish_version?: number
          published_premium_at?: string | null
          published_premium_fingerprint?: string | null
          published_premium_path?: string | null
          published_premium_url?: string | null
          published_premium_version?: number | null
          publishes_own_premium?: boolean
          reopened_at?: string | null
          results_released_at?: string | null
          results_visible_to_all?: boolean | null
          scents_by_level?: string | null
          secretary_email?: string | null
          spectators_policy?: string | null
          start_date?: string
          starting_armband_number?: number
          state?: string | null
          status?: string | null
          style?: string
          updated_at?: string | null
          uses_device_scoring?: boolean
          uses_paper_packet?: boolean
          uses_volunteers?: boolean
          venue_name?: string | null
          venue_wifi_network?: string | null
          venue_wifi_password?: string | null
          version?: number
          waitlist_auto_offer?: boolean
          waitlist_close_date?: string | null
          waitlist_close_time?: string | null
          waitlist_limit?: number | null
          waitlist_payment_deadline_hours?: number
          withdrawal_cutoff_date?: string | null
          withdrawal_policy_notes?: string | null
          withdrawal_policy_text?: string | null
          withdrawal_retention_type?: string | null
          withdrawal_retention_value?: number | null
          zip_code?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "shows_club_id_fkey"
            columns: ["club_id"]
            isOneToOne: false
            referencedRelation: "clubs"
            referencedColumns: ["id"]
          },
        ]
      }
      sms_opt_in_attempts: {
        Row: {
          attempted_at: string
          auth_user_id: string
          id: string
          phone_e164: string
        }
        ComputedFields: never
        Insert: {
          attempted_at?: string
          auth_user_id: string
          id?: string
          phone_e164: string
        }
        Update: {
          attempted_at?: string
          auth_user_id?: string
          id?: string
          phone_e164?: string
        }
        Relationships: []
      }
      sms_opt_in_codes: {
        Row: {
          attempts: number
          auth_user_id: string
          code_hash: string
          consent_text_version: string
          expires_at: string
          opt_in_source: string
          phone_e164: string
        }
        ComputedFields: never
        Insert: {
          attempts?: number
          auth_user_id: string
          code_hash: string
          consent_text_version: string
          expires_at: string
          opt_in_source: string
          phone_e164: string
        }
        Update: {
          attempts?: number
          auth_user_id?: string
          code_hash?: string
          consent_text_version?: string
          expires_at?: string
          opt_in_source?: string
          phone_e164?: string
        }
        Relationships: []
      }
      sms_proximity_sends: {
        Row: {
          auth_user_id: string
          entry_id: string
          sent_at: string
        }
        ComputedFields: never
        Insert: {
          auth_user_id: string
          entry_id: string
          sent_at?: string
        }
        Update: {
          auth_user_id?: string
          entry_id?: string
          sent_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "sms_proximity_sends_entry_id_fkey"
            columns: ["entry_id"]
            isOneToOne: false
            referencedRelation: "entries"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sms_proximity_sends_entry_id_fkey"
            columns: ["entry_id"]
            isOneToOne: false
            referencedRelation: "view_authenticated_entry_results"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sms_proximity_sends_entry_id_fkey"
            columns: ["entry_id"]
            isOneToOne: false
            referencedRelation: "view_authenticated_entry_results_replication"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sms_proximity_sends_entry_id_fkey"
            columns: ["entry_id"]
            isOneToOne: false
            referencedRelation: "view_entry_with_results"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sms_proximity_sends_entry_id_fkey"
            columns: ["entry_id"]
            isOneToOne: false
            referencedRelation: "view_fastest_times"
            referencedColumns: ["entry_id"]
          },
          {
            foreignKeyName: "sms_proximity_sends_entry_id_fkey"
            columns: ["entry_id"]
            isOneToOne: false
            referencedRelation: "view_myk9q_entries"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sms_proximity_sends_entry_id_fkey"
            columns: ["entry_id"]
            isOneToOne: false
            referencedRelation: "view_own_entry_results"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sms_proximity_sends_entry_id_fkey"
            columns: ["entry_id"]
            isOneToOne: false
            referencedRelation: "view_stats_summary"
            referencedColumns: ["entry_id"]
          },
        ]
      }
      sport_class_rules: {
        Row: {
          area_count: number | null
          class_name: string
          created_at: string | null
          default_entry_fee: number | null
          display_order: number | null
          distraction_count_max: number | null
          distraction_count_min: number | null
          element: string
          field_overrides: Json | null
          has_30_second_warning: boolean | null
          has_blank: boolean | null
          hide_count_fixed: number | null
          hide_count_max: number | null
          hide_count_min: number | null
          hides_known: boolean | null
          id: string
          level: string | null
          max_time_seconds_area2: number | null
          max_time_seconds_area3: number | null
          max_time_seconds_fixed: number | null
          max_time_seconds_max: number | null
          max_time_seconds_min: number | null
          mrv_minutes: number | null
          odors: string[] | null
          section: string | null
          sport_template_id: string
          time_type: string | null
          timer_mode: string | null
          updated_at: string | null
          warning_notes: string | null
        }
        ComputedFields: never
        Insert: {
          area_count?: number | null
          class_name: string
          created_at?: string | null
          default_entry_fee?: number | null
          display_order?: number | null
          distraction_count_max?: number | null
          distraction_count_min?: number | null
          element: string
          field_overrides?: Json | null
          has_30_second_warning?: boolean | null
          has_blank?: boolean | null
          hide_count_fixed?: number | null
          hide_count_max?: number | null
          hide_count_min?: number | null
          hides_known?: boolean | null
          id?: string
          level?: string | null
          max_time_seconds_area2?: number | null
          max_time_seconds_area3?: number | null
          max_time_seconds_fixed?: number | null
          max_time_seconds_max?: number | null
          max_time_seconds_min?: number | null
          mrv_minutes?: number | null
          odors?: string[] | null
          section?: string | null
          sport_template_id: string
          time_type?: string | null
          timer_mode?: string | null
          updated_at?: string | null
          warning_notes?: string | null
        }
        Update: {
          area_count?: number | null
          class_name?: string
          created_at?: string | null
          default_entry_fee?: number | null
          display_order?: number | null
          distraction_count_max?: number | null
          distraction_count_min?: number | null
          element?: string
          field_overrides?: Json | null
          has_30_second_warning?: boolean | null
          has_blank?: boolean | null
          hide_count_fixed?: number | null
          hide_count_max?: number | null
          hide_count_min?: number | null
          hides_known?: boolean | null
          id?: string
          level?: string | null
          max_time_seconds_area2?: number | null
          max_time_seconds_area3?: number | null
          max_time_seconds_fixed?: number | null
          max_time_seconds_max?: number | null
          max_time_seconds_min?: number | null
          mrv_minutes?: number | null
          odors?: string[] | null
          section?: string | null
          sport_template_id?: string
          time_type?: string | null
          timer_mode?: string | null
          updated_at?: string | null
          warning_notes?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "sport_class_rules_sport_template_id_fkey"
            columns: ["sport_template_id"]
            isOneToOne: false
            referencedRelation: "sport_templates"
            referencedColumns: ["id"]
          },
        ]
      }
      sport_templates: {
        Row: {
          created_at: string | null
          divisions: string[] | null
          elements: string[]
          export_config: Json | null
          id: string
          is_active: boolean | null
          levels: string[]
          operational_config: Json | null
          organization: string
          section_mode: string
          sport_code: string
          sport_name: string
          updated_at: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string | null
          divisions?: string[] | null
          elements: string[]
          export_config?: Json | null
          id?: string
          is_active?: boolean | null
          levels: string[]
          operational_config?: Json | null
          organization: string
          section_mode?: string
          sport_code: string
          sport_name: string
          updated_at?: string | null
        }
        Update: {
          created_at?: string | null
          divisions?: string[] | null
          elements?: string[]
          export_config?: Json | null
          id?: string
          is_active?: boolean | null
          levels?: string[]
          operational_config?: Json | null
          organization?: string
          section_mode?: string
          sport_code?: string
          sport_name?: string
          updated_at?: string | null
        }
        Relationships: []
      }
      sport_titles: {
        Row: {
          abbreviation: string
          created_at: string | null
          full_name: string
          id: string
          prerequisite_title_id: string | null
          required_elements: string[] | null
          required_legs: number
          sort_order: number | null
          sport_template_id: string
          supersedes_title_ids: string[] | null
          title_type: string
          updated_at: string | null
        }
        ComputedFields: never
        Insert: {
          abbreviation: string
          created_at?: string | null
          full_name: string
          id?: string
          prerequisite_title_id?: string | null
          required_elements?: string[] | null
          required_legs: number
          sort_order?: number | null
          sport_template_id: string
          supersedes_title_ids?: string[] | null
          title_type: string
          updated_at?: string | null
        }
        Update: {
          abbreviation?: string
          created_at?: string | null
          full_name?: string
          id?: string
          prerequisite_title_id?: string | null
          required_elements?: string[] | null
          required_legs?: number
          sort_order?: number | null
          sport_template_id?: string
          supersedes_title_ids?: string[] | null
          title_type?: string
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "sport_titles_prerequisite_title_id_fkey"
            columns: ["prerequisite_title_id"]
            isOneToOne: false
            referencedRelation: "sport_titles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sport_titles_sport_template_id_fkey"
            columns: ["sport_template_id"]
            isOneToOne: false
            referencedRelation: "sport_templates"
            referencedColumns: ["id"]
          },
        ]
      }
      stripe_customers: {
        Row: {
          created_at: string | null
          email: string | null
          id: string
          livemode: boolean
          person_id: string
          stripe_customer_id: string
          updated_at: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string | null
          email?: string | null
          id?: string
          livemode?: boolean
          person_id: string
          stripe_customer_id: string
          updated_at?: string | null
        }
        Update: {
          created_at?: string | null
          email?: string | null
          id?: string
          livemode?: boolean
          person_id?: string
          stripe_customer_id?: string
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "stripe_customers_person_id_fkey"
            columns: ["person_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
        ]
      }
      stripe_order_refunds: {
        Row: {
          amount_cents: number
          club_funded: boolean
          created_at: string
          kind: string
          order_id: string | null
          state: string
          stripe_payment_intent_id: string
          stripe_refund_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          amount_cents: number
          club_funded?: boolean
          created_at?: string
          kind: string
          order_id?: string | null
          state?: string
          stripe_payment_intent_id: string
          stripe_refund_id: string
          updated_at?: string
        }
        Update: {
          amount_cents?: number
          club_funded?: boolean
          created_at?: string
          kind?: string
          order_id?: string | null
          state?: string
          stripe_payment_intent_id?: string
          stripe_refund_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "stripe_order_refunds_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "stripe_orders"
            referencedColumns: ["id"]
          },
        ]
      }
      stripe_orders: {
        Row: {
          amount_cents: number
          club_funded_refunded_cents: number
          created_at: string | null
          currency: string | null
          customer_id: string | null
          enrollment_id: string | null
          entry_ids: string[] | null
          entry_subtotal_cents: number | null
          id: string
          make_whole_refunded_cents: number
          metadata: Json | null
          order_type: string | null
          paid_at: string | null
          platform_fee_cents: number | null
          platform_fee_rate: number | null
          refunded_at: string | null
          refunded_cents: number
          show_id: string | null
          status: string | null
          stripe_checkout_session_id: string | null
          stripe_payment_intent_id: string | null
          stripe_processing_fee_cents: number | null
          updated_at: string | null
        }
        ComputedFields: never
        Insert: {
          amount_cents: number
          club_funded_refunded_cents?: number
          created_at?: string | null
          currency?: string | null
          customer_id?: string | null
          enrollment_id?: string | null
          entry_ids?: string[] | null
          entry_subtotal_cents?: number | null
          id?: string
          make_whole_refunded_cents?: number
          metadata?: Json | null
          order_type?: string | null
          paid_at?: string | null
          platform_fee_cents?: number | null
          platform_fee_rate?: number | null
          refunded_at?: string | null
          refunded_cents?: number
          show_id?: string | null
          status?: string | null
          stripe_checkout_session_id?: string | null
          stripe_payment_intent_id?: string | null
          stripe_processing_fee_cents?: number | null
          updated_at?: string | null
        }
        Update: {
          amount_cents?: number
          club_funded_refunded_cents?: number
          created_at?: string | null
          currency?: string | null
          customer_id?: string | null
          enrollment_id?: string | null
          entry_ids?: string[] | null
          entry_subtotal_cents?: number | null
          id?: string
          make_whole_refunded_cents?: number
          metadata?: Json | null
          order_type?: string | null
          paid_at?: string | null
          platform_fee_cents?: number | null
          platform_fee_rate?: number | null
          refunded_at?: string | null
          refunded_cents?: number
          show_id?: string | null
          status?: string | null
          stripe_checkout_session_id?: string | null
          stripe_payment_intent_id?: string | null
          stripe_processing_fee_cents?: number | null
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "stripe_orders_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "stripe_customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "stripe_orders_enrollment_id_fkey"
            columns: ["enrollment_id"]
            isOneToOne: false
            referencedRelation: "enrollments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "stripe_orders_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "shows"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "stripe_orders_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_breed_stats"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "stripe_orders_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_clean_sweep_dogs"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "stripe_orders_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_fastest_times"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "stripe_orders_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_judge_stats"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "stripe_orders_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_myk9q_entries"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "stripe_orders_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_stats_summary"
            referencedColumns: ["show_id"]
          },
        ]
      }
      stripe_subscriptions: {
        Row: {
          cancel_at_period_end: boolean | null
          cancelled_at: string | null
          created_at: string | null
          current_period_end: string | null
          current_period_start: string | null
          customer_id: string | null
          id: string
          status: string | null
          stripe_price_id: string | null
          stripe_subscription_id: string
          updated_at: string | null
        }
        ComputedFields: never
        Insert: {
          cancel_at_period_end?: boolean | null
          cancelled_at?: string | null
          created_at?: string | null
          current_period_end?: string | null
          current_period_start?: string | null
          customer_id?: string | null
          id?: string
          status?: string | null
          stripe_price_id?: string | null
          stripe_subscription_id: string
          updated_at?: string | null
        }
        Update: {
          cancel_at_period_end?: boolean | null
          cancelled_at?: string | null
          created_at?: string | null
          current_period_end?: string | null
          current_period_start?: string | null
          customer_id?: string | null
          id?: string
          status?: string | null
          stripe_price_id?: string | null
          stripe_subscription_id?: string
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "stripe_subscriptions_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "stripe_customers"
            referencedColumns: ["id"]
          },
        ]
      }
      subscription_entitlement_grants: {
        Row: {
          created_at: string
          ends_at: string
          grant_type: string
          granted_by_person_id: string | null
          id: string
          person_id: string
          reason: string
          revoke_reason: string | null
          revoked_at: string | null
          revoked_by_person_id: string | null
          starts_at: string
          superseded_at: string | null
          superseded_by_grant_id: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          ends_at: string
          grant_type: string
          granted_by_person_id?: string | null
          id?: string
          person_id: string
          reason: string
          revoke_reason?: string | null
          revoked_at?: string | null
          revoked_by_person_id?: string | null
          starts_at: string
          superseded_at?: string | null
          superseded_by_grant_id?: string | null
        }
        Update: {
          created_at?: string
          ends_at?: string
          grant_type?: string
          granted_by_person_id?: string | null
          id?: string
          person_id?: string
          reason?: string
          revoke_reason?: string | null
          revoked_at?: string | null
          revoked_by_person_id?: string | null
          starts_at?: string
          superseded_at?: string | null
          superseded_by_grant_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "subscription_entitlement_grants_granted_by_person_id_fkey"
            columns: ["granted_by_person_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "subscription_entitlement_grants_person_id_fkey"
            columns: ["person_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "subscription_entitlement_grants_revoked_by_person_id_fkey"
            columns: ["revoked_by_person_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "subscription_entitlement_grants_superseded_by_grant_id_fkey"
            columns: ["superseded_by_grant_id"]
            isOneToOne: false
            referencedRelation: "subscription_entitlement_grants"
            referencedColumns: ["id"]
          },
        ]
      }
      support_ticket_messages: {
        Row: {
          body: string
          created_at: string
          id: string
          is_from_operator: boolean
          is_private_note: boolean
          read_at: string | null
          sender_id: string
          ticket_id: string
        }
        ComputedFields: never
        Insert: {
          body: string
          created_at?: string
          id?: string
          is_from_operator?: boolean
          is_private_note?: boolean
          read_at?: string | null
          sender_id: string
          ticket_id: string
        }
        Update: {
          body?: string
          created_at?: string
          id?: string
          is_from_operator?: boolean
          is_private_note?: boolean
          read_at?: string | null
          sender_id?: string
          ticket_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "support_ticket_messages_ticket_id_fkey"
            columns: ["ticket_id"]
            isOneToOne: false
            referencedRelation: "support_tickets"
            referencedColumns: ["id"]
          },
        ]
      }
      support_tickets: {
        Row: {
          created_at: string
          diagnostics: NonNullable<Json>
          id: string
          is_show_day_priority: boolean
          owner_id: string
          question_tag: string | null
          question_tagged_at: string | null
          show_id: string | null
          status: string
          subject: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          diagnostics?: NonNullable<Json>
          id?: string
          is_show_day_priority?: boolean
          owner_id: string
          question_tag?: string | null
          question_tagged_at?: string | null
          show_id?: string | null
          status?: string
          subject: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          diagnostics?: NonNullable<Json>
          id?: string
          is_show_day_priority?: boolean
          owner_id?: string
          question_tag?: string | null
          question_tagged_at?: string | null
          show_id?: string | null
          status?: string
          subject?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "support_tickets_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "shows"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "support_tickets_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_breed_stats"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "support_tickets_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_clean_sweep_dogs"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "support_tickets_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_fastest_times"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "support_tickets_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_judge_stats"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "support_tickets_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_myk9q_entries"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "support_tickets_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_stats_summary"
            referencedColumns: ["show_id"]
          },
        ]
      }
      sync_conflicts: {
        Row: {
          client_data: Json | null
          created_at: string | null
          id: string
          record_id: string
          resolution: string | null
          resolved_at: string | null
          resolved_by: string | null
          server_data: Json | null
          table_name: string
        }
        ComputedFields: never
        Insert: {
          client_data?: Json | null
          created_at?: string | null
          id?: string
          record_id: string
          resolution?: string | null
          resolved_at?: string | null
          resolved_by?: string | null
          server_data?: Json | null
          table_name: string
        }
        Update: {
          client_data?: Json | null
          created_at?: string | null
          id?: string
          record_id?: string
          resolution?: string | null
          resolved_at?: string | null
          resolved_by?: string | null
          server_data?: Json | null
          table_name?: string
        }
        Relationships: [
          {
            foreignKeyName: "sync_conflicts_resolved_by_fkey"
            columns: ["resolved_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
        ]
      }
      system_health_snapshots: {
        Row: {
          checks: NonNullable<Json>
          created_at: string
          id: string
          overall_status: string
          run_duration_ms: number | null
          run_mode: string | null
          source: string
        }
        ComputedFields: never
        Insert: {
          checks: NonNullable<Json>
          created_at?: string
          id?: string
          overall_status: string
          run_duration_ms?: number | null
          run_mode?: string | null
          source: string
        }
        Update: {
          checks?: NonNullable<Json>
          created_at?: string
          id?: string
          overall_status?: string
          run_duration_ms?: number | null
          run_mode?: string | null
          source?: string
        }
        Relationships: []
      }
      timezone_names: {
        Row: {
          name: string
        }
        ComputedFields: never
        Insert: {
          name: string
        }
        Update: {
          name?: string
        }
        Relationships: []
      }
      training_goals: {
        Row: {
          completed_at: string | null
          created_at: string
          dog_id: string
          id: string
          notes: string | null
          owner_id: string
          sport_tag: string | null
          target_date: string | null
          title: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          completed_at?: string | null
          created_at?: string
          dog_id: string
          id?: string
          notes?: string | null
          owner_id: string
          sport_tag?: string | null
          target_date?: string | null
          title: string
          updated_at?: string
        }
        Update: {
          completed_at?: string | null
          created_at?: string
          dog_id?: string
          id?: string
          notes?: string | null
          owner_id?: string
          sport_tag?: string | null
          target_date?: string | null
          title?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "training_goals_dog_id_fkey"
            columns: ["dog_id"]
            isOneToOne: false
            referencedRelation: "dogs"
            referencedColumns: ["id"]
          },
        ]
      }
      training_journal_entries: {
        Row: {
          assessment: string | null
          content: string | null
          created_at: string
          date: string
          details: Json | null
          dog_id: string
          duration_minutes: number | null
          goals: string[] | null
          id: string
          linked_result_id: string | null
          location: string | null
          notes: string | null
          owner_id: string
          sport_tag: string | null
          title: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          assessment?: string | null
          content?: string | null
          created_at?: string
          date?: string
          details?: Json | null
          dog_id: string
          duration_minutes?: number | null
          goals?: string[] | null
          id?: string
          linked_result_id?: string | null
          location?: string | null
          notes?: string | null
          owner_id: string
          sport_tag?: string | null
          title: string
          updated_at?: string
        }
        Update: {
          assessment?: string | null
          content?: string | null
          created_at?: string
          date?: string
          details?: Json | null
          dog_id?: string
          duration_minutes?: number | null
          goals?: string[] | null
          id?: string
          linked_result_id?: string | null
          location?: string | null
          notes?: string | null
          owner_id?: string
          sport_tag?: string | null
          title?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "training_journal_entries_dog_id_fkey"
            columns: ["dog_id"]
            isOneToOne: false
            referencedRelation: "dogs"
            referencedColumns: ["id"]
          },
        ]
      }
      training_milestones: {
        Row: {
          created_at: string
          date: string
          description: string | null
          dog_id: string
          id: string
          linked_title_id: string | null
          owner_id: string
          source: string
          title: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          date?: string
          description?: string | null
          dog_id: string
          id?: string
          linked_title_id?: string | null
          owner_id: string
          source?: string
          title: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          date?: string
          description?: string | null
          dog_id?: string
          id?: string
          linked_title_id?: string | null
          owner_id?: string
          source?: string
          title?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "training_milestones_dog_id_fkey"
            columns: ["dog_id"]
            isOneToOne: false
            referencedRelation: "dogs"
            referencedColumns: ["id"]
          },
        ]
      }
      trial_checklist_state: {
        Row: {
          auto_completed: boolean
          completed: boolean
          completed_at: string | null
          completed_by: string | null
          created_at: string
          id: string
          item_key: string
          item_type: string
          label: string | null
          sort_order: number
          stage: number
          trial_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          auto_completed?: boolean
          completed?: boolean
          completed_at?: string | null
          completed_by?: string | null
          created_at?: string
          id?: string
          item_key: string
          item_type: string
          label?: string | null
          sort_order?: number
          stage: number
          trial_id: string
          updated_at?: string
        }
        Update: {
          auto_completed?: boolean
          completed?: boolean
          completed_at?: string | null
          completed_by?: string | null
          created_at?: string
          id?: string
          item_key?: string
          item_type?: string
          label?: string | null
          sort_order?: number
          stage?: number
          trial_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "trial_checklist_state_trial_id_fkey"
            columns: ["trial_id"]
            isOneToOne: false
            referencedRelation: "trials"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "trial_checklist_state_trial_id_fkey"
            columns: ["trial_id"]
            isOneToOne: false
            referencedRelation: "view_breed_stats"
            referencedColumns: ["trial_id"]
          },
          {
            foreignKeyName: "trial_checklist_state_trial_id_fkey"
            columns: ["trial_id"]
            isOneToOne: false
            referencedRelation: "view_clean_sweep_dogs"
            referencedColumns: ["trial_id"]
          },
          {
            foreignKeyName: "trial_checklist_state_trial_id_fkey"
            columns: ["trial_id"]
            isOneToOne: false
            referencedRelation: "view_fastest_times"
            referencedColumns: ["trial_id"]
          },
          {
            foreignKeyName: "trial_checklist_state_trial_id_fkey"
            columns: ["trial_id"]
            isOneToOne: false
            referencedRelation: "view_judge_stats"
            referencedColumns: ["trial_id"]
          },
          {
            foreignKeyName: "trial_checklist_state_trial_id_fkey"
            columns: ["trial_id"]
            isOneToOne: false
            referencedRelation: "view_myk9q_entries"
            referencedColumns: ["trial_id"]
          },
          {
            foreignKeyName: "trial_checklist_state_trial_id_fkey"
            columns: ["trial_id"]
            isOneToOne: false
            referencedRelation: "view_stats_summary"
            referencedColumns: ["trial_id"]
          },
        ]
      }
      trial_lunch_orders: {
        Row: {
          created_at: string
          dietary_note: string | null
          id: string
          lunch_order: string | null
          name: string
          person_id: string | null
          role: string
          trial_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          dietary_note?: string | null
          id?: string
          lunch_order?: string | null
          name: string
          person_id?: string | null
          role: string
          trial_id: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          dietary_note?: string | null
          id?: string
          lunch_order?: string | null
          name?: string
          person_id?: string | null
          role?: string
          trial_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "trial_lunch_orders_person_id_fkey"
            columns: ["person_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "trial_lunch_orders_trial_id_fkey"
            columns: ["trial_id"]
            isOneToOne: false
            referencedRelation: "trials"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "trial_lunch_orders_trial_id_fkey"
            columns: ["trial_id"]
            isOneToOne: false
            referencedRelation: "view_breed_stats"
            referencedColumns: ["trial_id"]
          },
          {
            foreignKeyName: "trial_lunch_orders_trial_id_fkey"
            columns: ["trial_id"]
            isOneToOne: false
            referencedRelation: "view_clean_sweep_dogs"
            referencedColumns: ["trial_id"]
          },
          {
            foreignKeyName: "trial_lunch_orders_trial_id_fkey"
            columns: ["trial_id"]
            isOneToOne: false
            referencedRelation: "view_fastest_times"
            referencedColumns: ["trial_id"]
          },
          {
            foreignKeyName: "trial_lunch_orders_trial_id_fkey"
            columns: ["trial_id"]
            isOneToOne: false
            referencedRelation: "view_judge_stats"
            referencedColumns: ["trial_id"]
          },
          {
            foreignKeyName: "trial_lunch_orders_trial_id_fkey"
            columns: ["trial_id"]
            isOneToOne: false
            referencedRelation: "view_myk9q_entries"
            referencedColumns: ["trial_id"]
          },
          {
            foreignKeyName: "trial_lunch_orders_trial_id_fkey"
            columns: ["trial_id"]
            isOneToOne: false
            referencedRelation: "view_stats_summary"
            referencedColumns: ["trial_id"]
          },
        ]
      }
      trial_packet_generation_claims: {
        Row: {
          attempts: number
          claimed_at: string
          completed_at: string | null
          failed_at: string | null
          id: string
          last_error: string | null
          show_id: string
          trial_date: string
        }
        ComputedFields: never
        Insert: {
          attempts?: number
          claimed_at?: string
          completed_at?: string | null
          failed_at?: string | null
          id?: string
          last_error?: string | null
          show_id: string
          trial_date: string
        }
        Update: {
          attempts?: number
          claimed_at?: string
          completed_at?: string | null
          failed_at?: string | null
          id?: string
          last_error?: string | null
          show_id?: string
          trial_date?: string
        }
        Relationships: [
          {
            foreignKeyName: "trial_packet_generation_claims_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "shows"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "trial_packet_generation_claims_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_breed_stats"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "trial_packet_generation_claims_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_clean_sweep_dogs"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "trial_packet_generation_claims_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_fastest_times"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "trial_packet_generation_claims_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_judge_stats"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "trial_packet_generation_claims_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_myk9q_entries"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "trial_packet_generation_claims_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_stats_summary"
            referencedColumns: ["show_id"]
          },
        ]
      }
      trial_packet_print_reminders: {
        Row: {
          claimed_at: string
          id: string
          recipient_count: number | null
          reminder_kind: string
          sent_at: string | null
          show_id: string
          trial_date: string
        }
        ComputedFields: never
        Insert: {
          claimed_at?: string
          id?: string
          recipient_count?: number | null
          reminder_kind: string
          sent_at?: string | null
          show_id: string
          trial_date: string
        }
        Update: {
          claimed_at?: string
          id?: string
          recipient_count?: number | null
          reminder_kind?: string
          sent_at?: string | null
          show_id?: string
          trial_date?: string
        }
        Relationships: [
          {
            foreignKeyName: "trial_packet_print_reminders_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "shows"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "trial_packet_print_reminders_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_breed_stats"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "trial_packet_print_reminders_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_clean_sweep_dogs"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "trial_packet_print_reminders_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_fastest_times"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "trial_packet_print_reminders_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_judge_stats"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "trial_packet_print_reminders_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_myk9q_entries"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "trial_packet_print_reminders_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_stats_summary"
            referencedColumns: ["show_id"]
          },
        ]
      }
      trial_packet_snapshots: {
        Row: {
          byte_size: number
          created_at: string
          delivered_at: string | null
          delivery_status: string
          error_message: string | null
          generated_at: string
          generated_by: string | null
          generated_source: string
          id: string
          page_count: number
          provider_message_id: string | null
          recipient_count: number
          sha256: string
          show_id: string
          signed_link_expires_at: string | null
          snapshot_id: string
          storage_path: string
          trial_date: string | null
        }
        ComputedFields: never
        Insert: {
          byte_size: number
          created_at?: string
          delivered_at?: string | null
          delivery_status: string
          error_message?: string | null
          generated_at: string
          generated_by?: string | null
          generated_source?: string
          id?: string
          page_count: number
          provider_message_id?: string | null
          recipient_count?: number
          sha256: string
          show_id: string
          signed_link_expires_at?: string | null
          snapshot_id: string
          storage_path: string
          trial_date?: string | null
        }
        Update: {
          byte_size?: number
          created_at?: string
          delivered_at?: string | null
          delivery_status?: string
          error_message?: string | null
          generated_at?: string
          generated_by?: string | null
          generated_source?: string
          id?: string
          page_count?: number
          provider_message_id?: string | null
          recipient_count?: number
          sha256?: string
          show_id?: string
          signed_link_expires_at?: string | null
          snapshot_id?: string
          storage_path?: string
          trial_date?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "trial_packet_snapshots_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "shows"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "trial_packet_snapshots_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_breed_stats"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "trial_packet_snapshots_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_clean_sweep_dogs"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "trial_packet_snapshots_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_fastest_times"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "trial_packet_snapshots_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_judge_stats"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "trial_packet_snapshots_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_myk9q_entries"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "trial_packet_snapshots_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_stats_summary"
            referencedColumns: ["show_id"]
          },
        ]
      }
      trial_visibility_overrides: {
        Row: {
          faults_timing: string | null
          placement_timing: string | null
          preset: string | null
          qualification_timing: string | null
          self_checkin_enabled: boolean | null
          time_timing: string | null
          trial_id: string
          updated_at: string | null
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          faults_timing?: string | null
          placement_timing?: string | null
          preset?: string | null
          qualification_timing?: string | null
          self_checkin_enabled?: boolean | null
          time_timing?: string | null
          trial_id: string
          updated_at?: string | null
          updated_by?: string | null
        }
        Update: {
          faults_timing?: string | null
          placement_timing?: string | null
          preset?: string | null
          qualification_timing?: string | null
          self_checkin_enabled?: boolean | null
          time_timing?: string | null
          trial_id?: string
          updated_at?: string | null
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "trial_visibility_overrides_trial_id_fkey"
            columns: ["trial_id"]
            isOneToOne: true
            referencedRelation: "trials"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "trial_visibility_overrides_trial_id_fkey"
            columns: ["trial_id"]
            isOneToOne: true
            referencedRelation: "view_breed_stats"
            referencedColumns: ["trial_id"]
          },
          {
            foreignKeyName: "trial_visibility_overrides_trial_id_fkey"
            columns: ["trial_id"]
            isOneToOne: true
            referencedRelation: "view_clean_sweep_dogs"
            referencedColumns: ["trial_id"]
          },
          {
            foreignKeyName: "trial_visibility_overrides_trial_id_fkey"
            columns: ["trial_id"]
            isOneToOne: true
            referencedRelation: "view_fastest_times"
            referencedColumns: ["trial_id"]
          },
          {
            foreignKeyName: "trial_visibility_overrides_trial_id_fkey"
            columns: ["trial_id"]
            isOneToOne: true
            referencedRelation: "view_judge_stats"
            referencedColumns: ["trial_id"]
          },
          {
            foreignKeyName: "trial_visibility_overrides_trial_id_fkey"
            columns: ["trial_id"]
            isOneToOne: true
            referencedRelation: "view_myk9q_entries"
            referencedColumns: ["trial_id"]
          },
          {
            foreignKeyName: "trial_visibility_overrides_trial_id_fkey"
            columns: ["trial_id"]
            isOneToOne: true
            referencedRelation: "view_stats_summary"
            referencedColumns: ["trial_id"]
          },
        ]
      }
      trials: {
        Row: {
          actual_end_time: string | null
          actual_start_time: string | null
          allow_self_checkin: boolean | null
          auto_complete_stale_classes: boolean | null
          category: string | null
          confirmation_date: string | null
          created_at: string | null
          date: string
          deleted_at: string | null
          deleted_by: string | null
          display_order: number | null
          event_number: string | null
          id: string
          image_url: string | null
          max_entries_per_dog: number | null
          max_entries_per_handler: number | null
          max_total_entries: number | null
          name: string
          pipeline_stage: number
          planned_start_time: string | null
          registry_id: string
          show_id: string
          status: string | null
          status_before_close: string | null
          timezone: string
          trial_number: string | null
          trial_type: string | null
          updated_at: string | null
          version: number
        }
        ComputedFields: never
        Insert: {
          actual_end_time?: string | null
          actual_start_time?: string | null
          allow_self_checkin?: boolean | null
          auto_complete_stale_classes?: boolean | null
          category?: string | null
          confirmation_date?: string | null
          created_at?: string | null
          date: string
          deleted_at?: string | null
          deleted_by?: string | null
          display_order?: number | null
          event_number?: string | null
          id?: string
          image_url?: string | null
          max_entries_per_dog?: number | null
          max_entries_per_handler?: number | null
          max_total_entries?: number | null
          name: string
          pipeline_stage?: number
          planned_start_time?: string | null
          registry_id?: string
          show_id: string
          status?: string | null
          status_before_close?: string | null
          timezone?: string
          trial_number?: string | null
          trial_type?: string | null
          updated_at?: string | null
          version?: number
        }
        Update: {
          actual_end_time?: string | null
          actual_start_time?: string | null
          allow_self_checkin?: boolean | null
          auto_complete_stale_classes?: boolean | null
          category?: string | null
          confirmation_date?: string | null
          created_at?: string | null
          date?: string
          deleted_at?: string | null
          deleted_by?: string | null
          display_order?: number | null
          event_number?: string | null
          id?: string
          image_url?: string | null
          max_entries_per_dog?: number | null
          max_entries_per_handler?: number | null
          max_total_entries?: number | null
          name?: string
          pipeline_stage?: number
          planned_start_time?: string | null
          registry_id?: string
          show_id?: string
          status?: string | null
          status_before_close?: string | null
          timezone?: string
          trial_number?: string | null
          trial_type?: string | null
          updated_at?: string | null
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "trials_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "shows"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "trials_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_breed_stats"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "trials_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_clean_sweep_dogs"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "trials_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_fastest_times"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "trials_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_judge_stats"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "trials_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_myk9q_entries"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "trials_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_stats_summary"
            referencedColumns: ["show_id"]
          },
        ]
      }
      user_guide: {
        Row: {
          content: string
          created_at: string | null
          id: string
          keywords: string[] | null
          search_vector: unknown
          section: string
          title: string
          updated_at: string | null
        }
        ComputedFields: never
        Insert: {
          content: string
          created_at?: string | null
          id?: string
          keywords?: string[] | null
          search_vector?: unknown
          section: string
          title: string
          updated_at?: string | null
        }
        Update: {
          content?: string
          created_at?: string | null
          id?: string
          keywords?: string[] | null
          search_vector?: unknown
          section?: string
          title?: string
          updated_at?: string | null
        }
        Relationships: []
      }
      user_milestones: {
        Row: {
          achieved_at: string
          milestone_key: string
          tip_dismissed: boolean
          user_id: string
        }
        ComputedFields: never
        Insert: {
          achieved_at?: string
          milestone_key: string
          tip_dismissed?: boolean
          user_id: string
        }
        Update: {
          achieved_at?: string
          milestone_key?: string
          tip_dismissed?: boolean
          user_id?: string
        }
        Relationships: []
      }
      user_preferences: {
        Row: {
          app: string
          auth_user_id: string | null
          created_at: string | null
          id: string
          license_key: string | null
          preferences: Json | null
          updated_at: string | null
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          app: string
          auth_user_id?: string | null
          created_at?: string | null
          id?: string
          license_key?: string | null
          preferences?: Json | null
          updated_at?: string | null
          user_id?: string | null
        }
        Update: {
          app?: string
          auth_user_id?: string | null
          created_at?: string | null
          id?: string
          license_key?: string | null
          preferences?: Json | null
          updated_at?: string | null
          user_id?: string | null
        }
        Relationships: []
      }
      user_roles: {
        Row: {
          auth_user_id: string | null
          club_id: string | null
          deactivated_at: string | null
          expires_at: string | null
          granted_at: string | null
          granted_by: string | null
          id: string
          is_active: boolean
          role_id: string
          show_id: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          auth_user_id?: string | null
          club_id?: string | null
          deactivated_at?: string | null
          expires_at?: string | null
          granted_at?: string | null
          granted_by?: string | null
          id?: string
          is_active?: boolean
          role_id: string
          show_id?: string | null
          user_id: string
        }
        Update: {
          auth_user_id?: string | null
          club_id?: string | null
          deactivated_at?: string | null
          expires_at?: string | null
          granted_at?: string | null
          granted_by?: string | null
          id?: string
          is_active?: boolean
          role_id?: string
          show_id?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "user_roles_club_id_fkey"
            columns: ["club_id"]
            isOneToOne: false
            referencedRelation: "clubs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "user_roles_granted_by_fkey"
            columns: ["granted_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "user_roles_role_id_fkey"
            columns: ["role_id"]
            isOneToOne: false
            referencedRelation: "roles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "user_roles_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "shows"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "user_roles_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_breed_stats"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "user_roles_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_clean_sweep_dogs"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "user_roles_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_fastest_times"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "user_roles_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_judge_stats"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "user_roles_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_myk9q_entries"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "user_roles_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_stats_summary"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "user_roles_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
        ]
      }
      vaccinations: {
        Row: {
          administered_by: string | null
          created_at: string | null
          date_administered: string
          dog_id: string
          expiration_date: string | null
          id: string
          lot_number: string | null
          notes: string | null
          updated_at: string | null
          vaccine_name: string
        }
        ComputedFields: never
        Insert: {
          administered_by?: string | null
          created_at?: string | null
          date_administered: string
          dog_id: string
          expiration_date?: string | null
          id?: string
          lot_number?: string | null
          notes?: string | null
          updated_at?: string | null
          vaccine_name: string
        }
        Update: {
          administered_by?: string | null
          created_at?: string | null
          date_administered?: string
          dog_id?: string
          expiration_date?: string | null
          id?: string
          lot_number?: string | null
          notes?: string | null
          updated_at?: string | null
          vaccine_name?: string
        }
        Relationships: [
          {
            foreignKeyName: "vaccinations_dog_id_fkey"
            columns: ["dog_id"]
            isOneToOne: false
            referencedRelation: "dogs"
            referencedColumns: ["id"]
          },
        ]
      }
      vet_visits: {
        Row: {
          clinic_name: string | null
          cost: number | null
          created_at: string | null
          diagnosis: string | null
          dog_id: string
          follow_up_date: string | null
          id: string
          notes: string | null
          reason: string
          treatment: string | null
          updated_at: string | null
          vet_name: string | null
          visit_date: string
        }
        ComputedFields: never
        Insert: {
          clinic_name?: string | null
          cost?: number | null
          created_at?: string | null
          diagnosis?: string | null
          dog_id: string
          follow_up_date?: string | null
          id?: string
          notes?: string | null
          reason: string
          treatment?: string | null
          updated_at?: string | null
          vet_name?: string | null
          visit_date: string
        }
        Update: {
          clinic_name?: string | null
          cost?: number | null
          created_at?: string | null
          diagnosis?: string | null
          dog_id?: string
          follow_up_date?: string | null
          id?: string
          notes?: string | null
          reason?: string
          treatment?: string | null
          updated_at?: string | null
          vet_name?: string | null
          visit_date?: string
        }
        Relationships: [
          {
            foreignKeyName: "vet_visits_dog_id_fkey"
            columns: ["dog_id"]
            isOneToOne: false
            referencedRelation: "dogs"
            referencedColumns: ["id"]
          },
        ]
      }
      volunteer_class_assignments: {
        Row: {
          class_id: string
          created_at: string | null
          id: string
          notes: string | null
          role_id: string | null
          role_name: string | null
          status: string | null
          volunteer_id: string
        }
        ComputedFields: never
        Insert: {
          class_id: string
          created_at?: string | null
          id?: string
          notes?: string | null
          role_id?: string | null
          role_name?: string | null
          status?: string | null
          volunteer_id: string
        }
        Update: {
          class_id?: string
          created_at?: string | null
          id?: string
          notes?: string | null
          role_id?: string | null
          role_name?: string | null
          status?: string | null
          volunteer_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "volunteer_class_assignments_class_id_fkey"
            columns: ["class_id"]
            isOneToOne: false
            referencedRelation: "classes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "volunteer_class_assignments_class_id_fkey"
            columns: ["class_id"]
            isOneToOne: false
            referencedRelation: "view_breed_stats"
            referencedColumns: ["class_id"]
          },
          {
            foreignKeyName: "volunteer_class_assignments_class_id_fkey"
            columns: ["class_id"]
            isOneToOne: false
            referencedRelation: "view_fastest_times"
            referencedColumns: ["class_id"]
          },
          {
            foreignKeyName: "volunteer_class_assignments_class_id_fkey"
            columns: ["class_id"]
            isOneToOne: false
            referencedRelation: "view_myk9q_entries"
            referencedColumns: ["class_id"]
          },
          {
            foreignKeyName: "volunteer_class_assignments_class_id_fkey"
            columns: ["class_id"]
            isOneToOne: false
            referencedRelation: "view_stats_summary"
            referencedColumns: ["class_id"]
          },
          {
            foreignKeyName: "volunteer_class_assignments_role_id_fkey"
            columns: ["role_id"]
            isOneToOne: false
            referencedRelation: "volunteer_roles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "volunteer_class_assignments_volunteer_id_fkey"
            columns: ["volunteer_id"]
            isOneToOne: false
            referencedRelation: "volunteers"
            referencedColumns: ["id"]
          },
        ]
      }
      volunteer_general_assignments: {
        Row: {
          created_at: string | null
          id: string
          notes: string | null
          role_id: string | null
          role_name: string | null
          shift_end: string | null
          shift_start: string | null
          show_id: string | null
          status: string | null
          trial_id: string | null
          volunteer_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string | null
          id?: string
          notes?: string | null
          role_id?: string | null
          role_name?: string | null
          shift_end?: string | null
          shift_start?: string | null
          show_id?: string | null
          status?: string | null
          trial_id?: string | null
          volunteer_id: string
        }
        Update: {
          created_at?: string | null
          id?: string
          notes?: string | null
          role_id?: string | null
          role_name?: string | null
          shift_end?: string | null
          shift_start?: string | null
          show_id?: string | null
          status?: string | null
          trial_id?: string | null
          volunteer_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "volunteer_general_assignments_role_id_fkey"
            columns: ["role_id"]
            isOneToOne: false
            referencedRelation: "volunteer_roles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "volunteer_general_assignments_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "shows"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "volunteer_general_assignments_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_breed_stats"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "volunteer_general_assignments_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_clean_sweep_dogs"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "volunteer_general_assignments_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_fastest_times"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "volunteer_general_assignments_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_judge_stats"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "volunteer_general_assignments_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_myk9q_entries"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "volunteer_general_assignments_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_stats_summary"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "volunteer_general_assignments_trial_id_fkey"
            columns: ["trial_id"]
            isOneToOne: false
            referencedRelation: "trials"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "volunteer_general_assignments_trial_id_fkey"
            columns: ["trial_id"]
            isOneToOne: false
            referencedRelation: "view_breed_stats"
            referencedColumns: ["trial_id"]
          },
          {
            foreignKeyName: "volunteer_general_assignments_trial_id_fkey"
            columns: ["trial_id"]
            isOneToOne: false
            referencedRelation: "view_clean_sweep_dogs"
            referencedColumns: ["trial_id"]
          },
          {
            foreignKeyName: "volunteer_general_assignments_trial_id_fkey"
            columns: ["trial_id"]
            isOneToOne: false
            referencedRelation: "view_fastest_times"
            referencedColumns: ["trial_id"]
          },
          {
            foreignKeyName: "volunteer_general_assignments_trial_id_fkey"
            columns: ["trial_id"]
            isOneToOne: false
            referencedRelation: "view_judge_stats"
            referencedColumns: ["trial_id"]
          },
          {
            foreignKeyName: "volunteer_general_assignments_trial_id_fkey"
            columns: ["trial_id"]
            isOneToOne: false
            referencedRelation: "view_myk9q_entries"
            referencedColumns: ["trial_id"]
          },
          {
            foreignKeyName: "volunteer_general_assignments_trial_id_fkey"
            columns: ["trial_id"]
            isOneToOne: false
            referencedRelation: "view_stats_summary"
            referencedColumns: ["trial_id"]
          },
          {
            foreignKeyName: "volunteer_general_assignments_volunteer_id_fkey"
            columns: ["volunteer_id"]
            isOneToOne: false
            referencedRelation: "volunteers"
            referencedColumns: ["id"]
          },
        ]
      }
      volunteer_roles: {
        Row: {
          created_at: string | null
          description: string | null
          id: string
          license_key: string | null
          max_volunteers: number | null
          name: string
          requires_training: boolean | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string | null
          description?: string | null
          id?: string
          license_key?: string | null
          max_volunteers?: number | null
          name: string
          requires_training?: boolean | null
        }
        Update: {
          created_at?: string | null
          description?: string | null
          id?: string
          license_key?: string | null
          max_volunteers?: number | null
          name?: string
          requires_training?: boolean | null
        }
        Relationships: []
      }
      volunteers: {
        Row: {
          created_at: string | null
          email: string | null
          id: string
          is_available: boolean | null
          license_key: string | null
          name: string
          notes: string | null
          person_id: string | null
          phone: string | null
          self_offered: boolean
          show_id: string | null
          updated_at: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string | null
          email?: string | null
          id?: string
          is_available?: boolean | null
          license_key?: string | null
          name: string
          notes?: string | null
          person_id?: string | null
          phone?: string | null
          self_offered?: boolean
          show_id?: string | null
          updated_at?: string | null
        }
        Update: {
          created_at?: string | null
          email?: string | null
          id?: string
          is_available?: boolean | null
          license_key?: string | null
          name?: string
          notes?: string | null
          person_id?: string | null
          phone?: string | null
          self_offered?: boolean
          show_id?: string | null
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "volunteers_person_id_fkey"
            columns: ["person_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "volunteers_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "shows"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "volunteers_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_breed_stats"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "volunteers_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_clean_sweep_dogs"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "volunteers_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_fastest_times"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "volunteers_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_judge_stats"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "volunteers_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_myk9q_entries"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "volunteers_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_stats_summary"
            referencedColumns: ["show_id"]
          },
        ]
      }
      waitlist_entries: {
        Row: {
          class_id: string
          created_at: string | null
          dog_id: string
          exhibitor_id: string | null
          handler_id: string | null
          handler_name: string | null
          id: string
          joined_via: string
          offer_expires_at: string | null
          offered_at: string | null
          position: number
          promoted_entry_id: string | null
          refilled_by_offer_id: string | null
          status: string | null
          updated_at: string | null
          version: number
        }
        ComputedFields: never
        Insert: {
          class_id: string
          created_at?: string | null
          dog_id: string
          exhibitor_id?: string | null
          handler_id?: string | null
          handler_name?: string | null
          id?: string
          joined_via?: string
          offer_expires_at?: string | null
          offered_at?: string | null
          position: number
          promoted_entry_id?: string | null
          refilled_by_offer_id?: string | null
          status?: string | null
          updated_at?: string | null
          version?: number
        }
        Update: {
          class_id?: string
          created_at?: string | null
          dog_id?: string
          exhibitor_id?: string | null
          handler_id?: string | null
          handler_name?: string | null
          id?: string
          joined_via?: string
          offer_expires_at?: string | null
          offered_at?: string | null
          position?: number
          promoted_entry_id?: string | null
          refilled_by_offer_id?: string | null
          status?: string | null
          updated_at?: string | null
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "waitlist_entries_class_id_fkey"
            columns: ["class_id"]
            isOneToOne: false
            referencedRelation: "classes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "waitlist_entries_class_id_fkey"
            columns: ["class_id"]
            isOneToOne: false
            referencedRelation: "view_breed_stats"
            referencedColumns: ["class_id"]
          },
          {
            foreignKeyName: "waitlist_entries_class_id_fkey"
            columns: ["class_id"]
            isOneToOne: false
            referencedRelation: "view_fastest_times"
            referencedColumns: ["class_id"]
          },
          {
            foreignKeyName: "waitlist_entries_class_id_fkey"
            columns: ["class_id"]
            isOneToOne: false
            referencedRelation: "view_myk9q_entries"
            referencedColumns: ["class_id"]
          },
          {
            foreignKeyName: "waitlist_entries_class_id_fkey"
            columns: ["class_id"]
            isOneToOne: false
            referencedRelation: "view_stats_summary"
            referencedColumns: ["class_id"]
          },
          {
            foreignKeyName: "waitlist_entries_dog_id_fkey"
            columns: ["dog_id"]
            isOneToOne: false
            referencedRelation: "dogs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "waitlist_entries_exhibitor_id_fkey"
            columns: ["exhibitor_id"]
            isOneToOne: false
            referencedRelation: "exhibitor_profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "waitlist_entries_handler_id_fkey"
            columns: ["handler_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "waitlist_entries_promoted_entry_id_fkey"
            columns: ["promoted_entry_id"]
            isOneToOne: false
            referencedRelation: "entries"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "waitlist_entries_promoted_entry_id_fkey"
            columns: ["promoted_entry_id"]
            isOneToOne: false
            referencedRelation: "view_authenticated_entry_results"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "waitlist_entries_promoted_entry_id_fkey"
            columns: ["promoted_entry_id"]
            isOneToOne: false
            referencedRelation: "view_authenticated_entry_results_replication"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "waitlist_entries_promoted_entry_id_fkey"
            columns: ["promoted_entry_id"]
            isOneToOne: false
            referencedRelation: "view_entry_with_results"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "waitlist_entries_promoted_entry_id_fkey"
            columns: ["promoted_entry_id"]
            isOneToOne: false
            referencedRelation: "view_fastest_times"
            referencedColumns: ["entry_id"]
          },
          {
            foreignKeyName: "waitlist_entries_promoted_entry_id_fkey"
            columns: ["promoted_entry_id"]
            isOneToOne: false
            referencedRelation: "view_myk9q_entries"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "waitlist_entries_promoted_entry_id_fkey"
            columns: ["promoted_entry_id"]
            isOneToOne: false
            referencedRelation: "view_own_entry_results"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "waitlist_entries_promoted_entry_id_fkey"
            columns: ["promoted_entry_id"]
            isOneToOne: false
            referencedRelation: "view_stats_summary"
            referencedColumns: ["entry_id"]
          },
        ]
      }
      waitlist_notification_events: {
        Row: {
          attempt_count: number
          claim_token: string | null
          created_at: string
          email_sent_at: string | null
          event_type: string
          id: string
          last_attempt_at: string | null
          last_error: string | null
          offer_cycle_at: string
          processing_started_at: string | null
          push_delivered_endpoint_hashes: string[]
          push_sent_at: string | null
          sent_at: string | null
          status: string
          updated_at: string
          waitlist_entry_id: string
        }
        ComputedFields: never
        Insert: {
          attempt_count?: number
          claim_token?: string | null
          created_at?: string
          email_sent_at?: string | null
          event_type: string
          id?: string
          last_attempt_at?: string | null
          last_error?: string | null
          offer_cycle_at: string
          processing_started_at?: string | null
          push_delivered_endpoint_hashes?: string[]
          push_sent_at?: string | null
          sent_at?: string | null
          status?: string
          updated_at?: string
          waitlist_entry_id: string
        }
        Update: {
          attempt_count?: number
          claim_token?: string | null
          created_at?: string
          email_sent_at?: string | null
          event_type?: string
          id?: string
          last_attempt_at?: string | null
          last_error?: string | null
          offer_cycle_at?: string
          processing_started_at?: string | null
          push_delivered_endpoint_hashes?: string[]
          push_sent_at?: string | null
          sent_at?: string | null
          status?: string
          updated_at?: string
          waitlist_entry_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "waitlist_notification_events_waitlist_entry_id_fkey"
            columns: ["waitlist_entry_id"]
            isOneToOne: false
            referencedRelation: "waitlist_entries"
            referencedColumns: ["id"]
          },
        ]
      }
      waiver_acceptances: {
        Row: {
          created_at: string
          dog_id: string
          id: string
          method: string
          recorded_by: string | null
          show_id: string
          signed_name: string | null
          signer_person_id: string | null
          waiver_id: string
          waiver_version_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          dog_id: string
          id?: string
          method: string
          recorded_by?: string | null
          show_id: string
          signed_name?: string | null
          signer_person_id?: string | null
          waiver_id: string
          waiver_version_id: string
        }
        Update: {
          created_at?: string
          dog_id?: string
          id?: string
          method?: string
          recorded_by?: string | null
          show_id?: string
          signed_name?: string | null
          signer_person_id?: string | null
          waiver_id?: string
          waiver_version_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "waiver_acceptances_dog_id_fkey"
            columns: ["dog_id"]
            isOneToOne: false
            referencedRelation: "dogs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "waiver_acceptances_signer_person_id_fkey"
            columns: ["signer_person_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "waiver_acceptances_waiver_id_fkey"
            columns: ["waiver_id"]
            isOneToOne: false
            referencedRelation: "club_waivers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "waiver_acceptances_waiver_version_id_fkey"
            columns: ["waiver_version_id"]
            isOneToOne: false
            referencedRelation: "club_waiver_versions"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      judge_day_summary: {
        Row: {
          class_ids: string[] | null
          class_names: string[] | null
          confirmed_count: number | null
          judge_id: string | null
          judge_name: string | null
          show_date: string | null
          show_id: string | null
          waitlist_count: number | null
        }
        ComputedFields: never
        Relationships: [
          {
            foreignKeyName: "judge_assignments_person_id_fkey"
            columns: ["judge_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "judge_assignments_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "shows"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "judge_assignments_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_breed_stats"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "judge_assignments_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_clean_sweep_dogs"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "judge_assignments_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_fastest_times"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "judge_assignments_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_judge_stats"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "judge_assignments_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_myk9q_entries"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "judge_assignments_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_stats_summary"
            referencedColumns: ["show_id"]
          },
        ]
      }
      view_authenticated_entry_results: {
        Row: {
          area1_correct: number | null
          area1_faults: number | null
          area1_incorrect: number | null
          area1_time_seconds: number | null
          area2_correct: number | null
          area2_faults: number | null
          area2_incorrect: number | null
          area2_time_seconds: number | null
          area3_correct: number | null
          area3_faults: number | null
          area3_incorrect: number | null
          area3_time_seconds: number | null
          area4_time_seconds: number | null
          area5_time_seconds: number | null
          armband: string | null
          awaiting_registration_number: boolean | null
          bonus_points: number | null
          card_paid: boolean | null
          check_in_pulled_by: string | null
          check_in_status: string | null
          class_element: string | null
          class_id: string | null
          class_level: string | null
          class_name: string | null
          class_results_released_at: string | null
          comped: boolean | null
          comped_reason: string | null
          confirmation_email_message_id: string | null
          confirmation_email_sent_at: string | null
          confirmation_email_status: string | null
          created_at: string | null
          deleted_at: string | null
          deleted_by: string | null
          discount_amount: number | null
          disqualification_reason: string | null
          dog_alert_behavior: string | null
          dog_breed: string | null
          dog_call_name: string | null
          dog_id: string | null
          dog_image_url: string | null
          dog_name: string | null
          element_time_seconds: number | null
          entry_fee: number | null
          entry_source: string | null
          entry_status: string | null
          final_placement: number | null
          handler: string | null
          handler_id: string | null
          has_video_review: boolean | null
          id: string | null
          is_day_of_show: boolean | null
          is_finished: boolean | null
          is_in_ring: boolean | null
          is_own_entry: boolean | null
          is_scored: boolean | null
          judge_notes: string | null
          judge_signature: string | null
          judge_signature_timestamp: string | null
          jump_height: string | null
          last_synced_at: string | null
          left_before_acceptance: boolean | null
          license_key: string | null
          local_id: string | null
          move_up_requested: boolean | null
          moved_from_entry_id: string | null
          no_finish_count: number | null
          payment_method: string | null
          payment_notes: string | null
          payment_received_on: string | null
          payment_reference: string | null
          payment_status: string | null
          penalty_points: number | null
          placement_tie: string | null
          placement_tiebreak: number | null
          points_earned: number | null
          points_possible: number | null
          preferred_judge: string | null
          refund_amount: number | null
          refund_notes: string | null
          refunded_at: string | null
          registration_confirmation_number: string | null
          registration_id: string | null
          result_status: string | null
          result_text: string | null
          results_private: boolean | null
          ring_entry_time: string | null
          ring_exit_time: string | null
          run_order: number | null
          scoring_completed_at: string | null
          scoring_started_at: string | null
          search_time_seconds: number | null
          show_id: string | null
          show_name: string | null
          show_organization: string | null
          show_start_date: string | null
          special_requests: string | null
          stripe_payment_intent_id: string | null
          submitted_at: string | null
          sync_version: number | null
          time_limit_exceeded_seconds: number | null
          time_over_limit: boolean | null
          total_correct_finds: number | null
          total_faults: number | null
          total_incorrect_finds: number | null
          total_score: number | null
          trial_id: string | null
          updated_at: string | null
          version: number | null
          video_review_notes: string | null
          withdrawal_reason: string | null
          withdrawal_reason_code: string | null
        }
        ComputedFields: never
        Relationships: [
          {
            foreignKeyName: "entries_class_id_fkey"
            columns: ["class_id"]
            isOneToOne: false
            referencedRelation: "classes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "entries_class_id_fkey"
            columns: ["class_id"]
            isOneToOne: false
            referencedRelation: "view_breed_stats"
            referencedColumns: ["class_id"]
          },
          {
            foreignKeyName: "entries_class_id_fkey"
            columns: ["class_id"]
            isOneToOne: false
            referencedRelation: "view_fastest_times"
            referencedColumns: ["class_id"]
          },
          {
            foreignKeyName: "entries_class_id_fkey"
            columns: ["class_id"]
            isOneToOne: false
            referencedRelation: "view_myk9q_entries"
            referencedColumns: ["class_id"]
          },
          {
            foreignKeyName: "entries_class_id_fkey"
            columns: ["class_id"]
            isOneToOne: false
            referencedRelation: "view_stats_summary"
            referencedColumns: ["class_id"]
          },
          {
            foreignKeyName: "entries_dog_id_fkey"
            columns: ["dog_id"]
            isOneToOne: false
            referencedRelation: "dogs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "entries_handler_id_fkey"
            columns: ["handler_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "entries_moved_from_entry_id_fkey"
            columns: ["moved_from_entry_id"]
            isOneToOne: false
            referencedRelation: "entries"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "entries_moved_from_entry_id_fkey"
            columns: ["moved_from_entry_id"]
            isOneToOne: false
            referencedRelation: "view_authenticated_entry_results"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "entries_moved_from_entry_id_fkey"
            columns: ["moved_from_entry_id"]
            isOneToOne: false
            referencedRelation: "view_authenticated_entry_results_replication"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "entries_moved_from_entry_id_fkey"
            columns: ["moved_from_entry_id"]
            isOneToOne: false
            referencedRelation: "view_entry_with_results"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "entries_moved_from_entry_id_fkey"
            columns: ["moved_from_entry_id"]
            isOneToOne: false
            referencedRelation: "view_fastest_times"
            referencedColumns: ["entry_id"]
          },
          {
            foreignKeyName: "entries_moved_from_entry_id_fkey"
            columns: ["moved_from_entry_id"]
            isOneToOne: false
            referencedRelation: "view_myk9q_entries"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "entries_moved_from_entry_id_fkey"
            columns: ["moved_from_entry_id"]
            isOneToOne: false
            referencedRelation: "view_own_entry_results"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "entries_moved_from_entry_id_fkey"
            columns: ["moved_from_entry_id"]
            isOneToOne: false
            referencedRelation: "view_stats_summary"
            referencedColumns: ["entry_id"]
          },
          {
            foreignKeyName: "entries_registration_id_fkey"
            columns: ["registration_id"]
            isOneToOne: false
            referencedRelation: "enrollments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "entries_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "shows"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "entries_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_breed_stats"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "entries_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_clean_sweep_dogs"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "entries_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_fastest_times"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "entries_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_judge_stats"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "entries_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_myk9q_entries"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "entries_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_stats_summary"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "entries_trial_id_fkey"
            columns: ["trial_id"]
            isOneToOne: false
            referencedRelation: "trials"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "entries_trial_id_fkey"
            columns: ["trial_id"]
            isOneToOne: false
            referencedRelation: "view_breed_stats"
            referencedColumns: ["trial_id"]
          },
          {
            foreignKeyName: "entries_trial_id_fkey"
            columns: ["trial_id"]
            isOneToOne: false
            referencedRelation: "view_clean_sweep_dogs"
            referencedColumns: ["trial_id"]
          },
          {
            foreignKeyName: "entries_trial_id_fkey"
            columns: ["trial_id"]
            isOneToOne: false
            referencedRelation: "view_fastest_times"
            referencedColumns: ["trial_id"]
          },
          {
            foreignKeyName: "entries_trial_id_fkey"
            columns: ["trial_id"]
            isOneToOne: false
            referencedRelation: "view_judge_stats"
            referencedColumns: ["trial_id"]
          },
          {
            foreignKeyName: "entries_trial_id_fkey"
            columns: ["trial_id"]
            isOneToOne: false
            referencedRelation: "view_myk9q_entries"
            referencedColumns: ["trial_id"]
          },
          {
            foreignKeyName: "entries_trial_id_fkey"
            columns: ["trial_id"]
            isOneToOne: false
            referencedRelation: "view_stats_summary"
            referencedColumns: ["trial_id"]
          },
        ]
      }
      view_authenticated_entry_results_replication: {
        Row: {
          area1_correct: number | null
          area1_faults: number | null
          area1_incorrect: number | null
          area1_time_seconds: number | null
          area2_correct: number | null
          area2_faults: number | null
          area2_incorrect: number | null
          area2_time_seconds: number | null
          area3_correct: number | null
          area3_faults: number | null
          area3_incorrect: number | null
          area3_time_seconds: number | null
          area4_time_seconds: number | null
          area5_time_seconds: number | null
          armband: string | null
          awaiting_registration_number: boolean | null
          bonus_points: number | null
          card_paid: boolean | null
          check_in_pulled_by: string | null
          check_in_status: string | null
          class_element: string | null
          class_id: string | null
          class_level: string | null
          class_name: string | null
          class_results_released_at: string | null
          comped: boolean | null
          comped_reason: string | null
          confirmation_email_message_id: string | null
          confirmation_email_sent_at: string | null
          confirmation_email_status: string | null
          created_at: string | null
          deleted_at: string | null
          deleted_by: string | null
          discount_amount: number | null
          disqualification_reason: string | null
          dog_alert_behavior: string | null
          dog_breed: string | null
          dog_call_name: string | null
          dog_id: string | null
          dog_image_url: string | null
          dog_name: string | null
          element_time_seconds: number | null
          entry_fee: number | null
          entry_source: string | null
          entry_status: string | null
          final_placement: number | null
          handler: string | null
          handler_id: string | null
          has_video_review: boolean | null
          id: string | null
          is_day_of_show: boolean | null
          is_finished: boolean | null
          is_in_ring: boolean | null
          is_own_entry: boolean | null
          is_scored: boolean | null
          judge_notes: string | null
          judge_signature: string | null
          judge_signature_timestamp: string | null
          jump_height: string | null
          last_synced_at: string | null
          left_before_acceptance: boolean | null
          license_key: string | null
          local_id: string | null
          move_up_requested: boolean | null
          moved_from_entry_id: string | null
          no_finish_count: number | null
          payment_method: string | null
          payment_notes: string | null
          payment_received_on: string | null
          payment_reference: string | null
          payment_status: string | null
          penalty_points: number | null
          placement_tie: string | null
          placement_tiebreak: number | null
          points_earned: number | null
          points_possible: number | null
          preferred_judge: string | null
          refund_amount: number | null
          refund_notes: string | null
          refunded_at: string | null
          registration_confirmation_number: string | null
          registration_id: string | null
          result_status: string | null
          result_text: string | null
          results_private: boolean | null
          ring_entry_time: string | null
          ring_exit_time: string | null
          run_order: number | null
          scoring_completed_at: string | null
          scoring_started_at: string | null
          search_time_seconds: number | null
          show_deleted_at: string | null
          show_id: string | null
          show_name: string | null
          show_organization: string | null
          show_start_date: string | null
          source_show_end_date: string | null
          source_show_name: string | null
          source_show_start_date: string | null
          special_requests: string | null
          stripe_payment_intent_id: string | null
          submitted_at: string | null
          sync_version: number | null
          time_limit_exceeded_seconds: number | null
          time_over_limit: boolean | null
          total_correct_finds: number | null
          total_faults: number | null
          total_incorrect_finds: number | null
          total_score: number | null
          trial_id: string | null
          updated_at: string | null
          version: number | null
          video_review_notes: string | null
          withdrawal_reason: string | null
          withdrawal_reason_code: string | null
        }
        ComputedFields: never
        Relationships: [
          {
            foreignKeyName: "entries_class_id_fkey"
            columns: ["class_id"]
            isOneToOne: false
            referencedRelation: "classes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "entries_class_id_fkey"
            columns: ["class_id"]
            isOneToOne: false
            referencedRelation: "view_breed_stats"
            referencedColumns: ["class_id"]
          },
          {
            foreignKeyName: "entries_class_id_fkey"
            columns: ["class_id"]
            isOneToOne: false
            referencedRelation: "view_fastest_times"
            referencedColumns: ["class_id"]
          },
          {
            foreignKeyName: "entries_class_id_fkey"
            columns: ["class_id"]
            isOneToOne: false
            referencedRelation: "view_myk9q_entries"
            referencedColumns: ["class_id"]
          },
          {
            foreignKeyName: "entries_class_id_fkey"
            columns: ["class_id"]
            isOneToOne: false
            referencedRelation: "view_stats_summary"
            referencedColumns: ["class_id"]
          },
          {
            foreignKeyName: "entries_dog_id_fkey"
            columns: ["dog_id"]
            isOneToOne: false
            referencedRelation: "dogs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "entries_handler_id_fkey"
            columns: ["handler_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "entries_moved_from_entry_id_fkey"
            columns: ["moved_from_entry_id"]
            isOneToOne: false
            referencedRelation: "entries"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "entries_moved_from_entry_id_fkey"
            columns: ["moved_from_entry_id"]
            isOneToOne: false
            referencedRelation: "view_authenticated_entry_results"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "entries_moved_from_entry_id_fkey"
            columns: ["moved_from_entry_id"]
            isOneToOne: false
            referencedRelation: "view_authenticated_entry_results_replication"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "entries_moved_from_entry_id_fkey"
            columns: ["moved_from_entry_id"]
            isOneToOne: false
            referencedRelation: "view_entry_with_results"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "entries_moved_from_entry_id_fkey"
            columns: ["moved_from_entry_id"]
            isOneToOne: false
            referencedRelation: "view_fastest_times"
            referencedColumns: ["entry_id"]
          },
          {
            foreignKeyName: "entries_moved_from_entry_id_fkey"
            columns: ["moved_from_entry_id"]
            isOneToOne: false
            referencedRelation: "view_myk9q_entries"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "entries_moved_from_entry_id_fkey"
            columns: ["moved_from_entry_id"]
            isOneToOne: false
            referencedRelation: "view_own_entry_results"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "entries_moved_from_entry_id_fkey"
            columns: ["moved_from_entry_id"]
            isOneToOne: false
            referencedRelation: "view_stats_summary"
            referencedColumns: ["entry_id"]
          },
          {
            foreignKeyName: "entries_registration_id_fkey"
            columns: ["registration_id"]
            isOneToOne: false
            referencedRelation: "enrollments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "entries_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "shows"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "entries_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_breed_stats"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "entries_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_clean_sweep_dogs"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "entries_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_fastest_times"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "entries_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_judge_stats"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "entries_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_myk9q_entries"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "entries_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_stats_summary"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "entries_trial_id_fkey"
            columns: ["trial_id"]
            isOneToOne: false
            referencedRelation: "trials"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "entries_trial_id_fkey"
            columns: ["trial_id"]
            isOneToOne: false
            referencedRelation: "view_breed_stats"
            referencedColumns: ["trial_id"]
          },
          {
            foreignKeyName: "entries_trial_id_fkey"
            columns: ["trial_id"]
            isOneToOne: false
            referencedRelation: "view_clean_sweep_dogs"
            referencedColumns: ["trial_id"]
          },
          {
            foreignKeyName: "entries_trial_id_fkey"
            columns: ["trial_id"]
            isOneToOne: false
            referencedRelation: "view_fastest_times"
            referencedColumns: ["trial_id"]
          },
          {
            foreignKeyName: "entries_trial_id_fkey"
            columns: ["trial_id"]
            isOneToOne: false
            referencedRelation: "view_judge_stats"
            referencedColumns: ["trial_id"]
          },
          {
            foreignKeyName: "entries_trial_id_fkey"
            columns: ["trial_id"]
            isOneToOne: false
            referencedRelation: "view_myk9q_entries"
            referencedColumns: ["trial_id"]
          },
          {
            foreignKeyName: "entries_trial_id_fkey"
            columns: ["trial_id"]
            isOneToOne: false
            referencedRelation: "view_stats_summary"
            referencedColumns: ["trial_id"]
          },
        ]
      }
      view_breed_stats: {
        Row: {
          absent_count: number | null
          avg_time: number | null
          class_id: string | null
          dog_breed: string | null
          excused_count: number | null
          fastest_time: number | null
          license_key: string | null
          nq_count: number | null
          qualification_rate: number | null
          qualified_count: number | null
          qualified_times_array: number[] | null
          show_id: string | null
          total_entries: number | null
          trial_id: string | null
          withdrawn_count: number | null
        }
        ComputedFields: never
        Relationships: []
      }
      view_clean_sweep_dogs: {
        Row: {
          armband_number: number | null
          dog_breed: string | null
          dog_call_name: string | null
          elements_entered: number | null
          elements_list: string[] | null
          elements_qualified: number | null
          handler_name: string | null
          is_clean_sweep: boolean | null
          license_key: string | null
          show_id: string | null
          trial_id: string | null
        }
        ComputedFields: never
        Relationships: []
      }
      view_entry_with_results: {
        Row: {
          area1_correct: number | null
          area1_faults: number | null
          area1_incorrect: number | null
          area1_time_seconds: number | null
          area2_correct: number | null
          area2_faults: number | null
          area2_incorrect: number | null
          area2_time_seconds: number | null
          area3_correct: number | null
          area3_faults: number | null
          area3_incorrect: number | null
          area3_time_seconds: number | null
          area4_time_seconds: number | null
          armband: string | null
          bonus_points: number | null
          check_in_status: string | null
          class_element: string | null
          class_id: string | null
          class_level: string | null
          class_name: string | null
          class_results_released_at: string | null
          comped: boolean | null
          comped_reason: string | null
          created_at: string | null
          deleted_at: string | null
          deleted_by: string | null
          discount_amount: number | null
          disqualification_reason: string | null
          dog_breed: string | null
          dog_call_name: string | null
          dog_id: string | null
          dog_name: string | null
          entry_fee: number | null
          entry_status: string | null
          final_placement: number | null
          handler: string | null
          handler_id: string | null
          has_video_review: boolean | null
          id: string | null
          is_in_ring: boolean | null
          is_scored: boolean | null
          judge_notes: string | null
          judge_signature: string | null
          judge_signature_timestamp: string | null
          jump_height: string | null
          last_synced_at: string | null
          license_key: string | null
          local_id: string | null
          move_up_requested: boolean | null
          no_finish_count: number | null
          payment_status: string | null
          penalty_points: number | null
          points_earned: number | null
          points_possible: number | null
          preferred_judge: string | null
          registration_id: string | null
          result_status: string | null
          result_text: string | null
          ring_entry_time: string | null
          ring_exit_time: string | null
          run_order: number | null
          scoring_completed_at: string | null
          scoring_started_at: string | null
          search_time_seconds: number | null
          show_id: string | null
          special_requests: string | null
          submitted_at: string | null
          sync_version: number | null
          time_limit_exceeded_seconds: number | null
          time_over_limit: boolean | null
          total_correct_finds: number | null
          total_faults: number | null
          total_incorrect_finds: number | null
          total_score: number | null
          trial_id: string | null
          updated_at: string | null
          video_review_notes: string | null
        }
        ComputedFields: never
        Relationships: [
          {
            foreignKeyName: "entries_class_id_fkey"
            columns: ["class_id"]
            isOneToOne: false
            referencedRelation: "classes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "entries_class_id_fkey"
            columns: ["class_id"]
            isOneToOne: false
            referencedRelation: "view_breed_stats"
            referencedColumns: ["class_id"]
          },
          {
            foreignKeyName: "entries_class_id_fkey"
            columns: ["class_id"]
            isOneToOne: false
            referencedRelation: "view_fastest_times"
            referencedColumns: ["class_id"]
          },
          {
            foreignKeyName: "entries_class_id_fkey"
            columns: ["class_id"]
            isOneToOne: false
            referencedRelation: "view_myk9q_entries"
            referencedColumns: ["class_id"]
          },
          {
            foreignKeyName: "entries_class_id_fkey"
            columns: ["class_id"]
            isOneToOne: false
            referencedRelation: "view_stats_summary"
            referencedColumns: ["class_id"]
          },
          {
            foreignKeyName: "entries_dog_id_fkey"
            columns: ["dog_id"]
            isOneToOne: false
            referencedRelation: "dogs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "entries_handler_id_fkey"
            columns: ["handler_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "entries_registration_id_fkey"
            columns: ["registration_id"]
            isOneToOne: false
            referencedRelation: "enrollments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "entries_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "shows"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "entries_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_breed_stats"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "entries_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_clean_sweep_dogs"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "entries_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_fastest_times"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "entries_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_judge_stats"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "entries_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_myk9q_entries"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "entries_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_stats_summary"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "entries_trial_id_fkey"
            columns: ["trial_id"]
            isOneToOne: false
            referencedRelation: "trials"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "entries_trial_id_fkey"
            columns: ["trial_id"]
            isOneToOne: false
            referencedRelation: "view_breed_stats"
            referencedColumns: ["trial_id"]
          },
          {
            foreignKeyName: "entries_trial_id_fkey"
            columns: ["trial_id"]
            isOneToOne: false
            referencedRelation: "view_clean_sweep_dogs"
            referencedColumns: ["trial_id"]
          },
          {
            foreignKeyName: "entries_trial_id_fkey"
            columns: ["trial_id"]
            isOneToOne: false
            referencedRelation: "view_fastest_times"
            referencedColumns: ["trial_id"]
          },
          {
            foreignKeyName: "entries_trial_id_fkey"
            columns: ["trial_id"]
            isOneToOne: false
            referencedRelation: "view_judge_stats"
            referencedColumns: ["trial_id"]
          },
          {
            foreignKeyName: "entries_trial_id_fkey"
            columns: ["trial_id"]
            isOneToOne: false
            referencedRelation: "view_myk9q_entries"
            referencedColumns: ["trial_id"]
          },
          {
            foreignKeyName: "entries_trial_id_fkey"
            columns: ["trial_id"]
            isOneToOne: false
            referencedRelation: "view_stats_summary"
            referencedColumns: ["trial_id"]
          },
        ]
      }
      view_fastest_times: {
        Row: {
          armband_number: number | null
          class_id: string | null
          dog_breed: string | null
          dog_call_name: string | null
          element: string | null
          entry_id: string | null
          handler_name: string | null
          level: string | null
          license_key: string | null
          search_time_seconds: number | null
          show_id: string | null
          time_rank: number | null
          trial_id: string | null
        }
        ComputedFields: never
        Relationships: []
      }
      view_judge_stats: {
        Row: {
          avg_qualified_time: number | null
          classes_judged: number | null
          judge_name: string | null
          license_key: string | null
          qualification_rate: number | null
          qualified_count: number | null
          show_id: string | null
          total_entries: number | null
          trial_id: string | null
        }
        ComputedFields: never
        Relationships: []
      }
      view_myk9q_entries: {
        Row: {
          area_count: number | null
          armband: number | null
          class_id: string | null
          class_status: string | null
          created_at: string | null
          dog_breed: string | null
          dog_call_name: string | null
          element: string | null
          entry_status: string | null
          final_placement: number | null
          handler: string | null
          id: string | null
          is_in_ring: boolean | null
          is_scored: boolean | null
          is_scoring_finalized: boolean | null
          judge_name: string | null
          level: string | null
          license_key: string | null
          no_finish_count: number | null
          points_earned: number | null
          result_status: string | null
          results_released_at: string | null
          run_order: number | null
          scoring_completed_at: string | null
          search_time_seconds: number | null
          section: string | null
          show_id: string | null
          show_name: string | null
          time_limit_area2_seconds: number | null
          time_limit_area3_seconds: number | null
          time_limit_seconds: number | null
          total_correct_finds: number | null
          total_faults: number | null
          total_incorrect_finds: number | null
          trial_date: string | null
          trial_id: string | null
          trial_number: string | null
          updated_at: string | null
        }
        ComputedFields: never
        Relationships: []
      }
      view_own_entry_results: {
        Row: {
          armband: string | null
          check_in_status: string | null
          class_id: string | null
          class_results_released_at: string | null
          created_at: string | null
          dog_id: string | null
          dog_image_url: string | null
          entry_fee: number | null
          entry_status: string | null
          final_placement: number | null
          handler: string | null
          handler_id: string | null
          id: string | null
          is_in_ring: boolean | null
          is_scored: boolean | null
          jump_height: string | null
          payment_status: string | null
          registration_id: string | null
          result_status: string | null
          result_text: string | null
          run_order: number | null
          scoring_completed_at: string | null
          search_time_seconds: number | null
          show_id: string | null
          special_requests: string | null
          submitted_at: string | null
          total_faults: number | null
          total_score: number | null
          trial_id: string | null
          updated_at: string | null
        }
        ComputedFields: never
        Relationships: [
          {
            foreignKeyName: "entries_class_id_fkey"
            columns: ["class_id"]
            isOneToOne: false
            referencedRelation: "classes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "entries_class_id_fkey"
            columns: ["class_id"]
            isOneToOne: false
            referencedRelation: "view_breed_stats"
            referencedColumns: ["class_id"]
          },
          {
            foreignKeyName: "entries_class_id_fkey"
            columns: ["class_id"]
            isOneToOne: false
            referencedRelation: "view_fastest_times"
            referencedColumns: ["class_id"]
          },
          {
            foreignKeyName: "entries_class_id_fkey"
            columns: ["class_id"]
            isOneToOne: false
            referencedRelation: "view_myk9q_entries"
            referencedColumns: ["class_id"]
          },
          {
            foreignKeyName: "entries_class_id_fkey"
            columns: ["class_id"]
            isOneToOne: false
            referencedRelation: "view_stats_summary"
            referencedColumns: ["class_id"]
          },
          {
            foreignKeyName: "entries_dog_id_fkey"
            columns: ["dog_id"]
            isOneToOne: false
            referencedRelation: "dogs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "entries_handler_id_fkey"
            columns: ["handler_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "entries_registration_id_fkey"
            columns: ["registration_id"]
            isOneToOne: false
            referencedRelation: "enrollments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "entries_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "shows"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "entries_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_breed_stats"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "entries_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_clean_sweep_dogs"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "entries_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_fastest_times"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "entries_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_judge_stats"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "entries_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_myk9q_entries"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "entries_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_stats_summary"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "entries_trial_id_fkey"
            columns: ["trial_id"]
            isOneToOne: false
            referencedRelation: "trials"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "entries_trial_id_fkey"
            columns: ["trial_id"]
            isOneToOne: false
            referencedRelation: "view_breed_stats"
            referencedColumns: ["trial_id"]
          },
          {
            foreignKeyName: "entries_trial_id_fkey"
            columns: ["trial_id"]
            isOneToOne: false
            referencedRelation: "view_clean_sweep_dogs"
            referencedColumns: ["trial_id"]
          },
          {
            foreignKeyName: "entries_trial_id_fkey"
            columns: ["trial_id"]
            isOneToOne: false
            referencedRelation: "view_fastest_times"
            referencedColumns: ["trial_id"]
          },
          {
            foreignKeyName: "entries_trial_id_fkey"
            columns: ["trial_id"]
            isOneToOne: false
            referencedRelation: "view_judge_stats"
            referencedColumns: ["trial_id"]
          },
          {
            foreignKeyName: "entries_trial_id_fkey"
            columns: ["trial_id"]
            isOneToOne: false
            referencedRelation: "view_myk9q_entries"
            referencedColumns: ["trial_id"]
          },
          {
            foreignKeyName: "entries_trial_id_fkey"
            columns: ["trial_id"]
            isOneToOne: false
            referencedRelation: "view_stats_summary"
            referencedColumns: ["trial_id"]
          },
        ]
      }
      view_public_entry_results: {
        Row: {
          armband: string | null
          check_in_status: string | null
          class_element: string | null
          class_id: string | null
          class_level: string | null
          class_name: string | null
          class_results_released_at: string | null
          created_at: string | null
          dog_breed: string | null
          dog_call_name: string | null
          dog_id: string | null
          dog_image_url: string | null
          dog_name: string | null
          entry_status: string | null
          final_placement: number | null
          handler: string | null
          id: string | null
          is_in_ring: boolean | null
          is_scored: boolean | null
          result_status: string | null
          result_text: string | null
          results_private: boolean | null
          run_order: number | null
          scoring_completed_at: string | null
          search_time_seconds: number | null
          show_id: string | null
          total_faults: number | null
          total_score: number | null
          trial_id: string | null
        }
        ComputedFields: never
        Relationships: [
          {
            foreignKeyName: "classes_trial_id_fkey"
            columns: ["trial_id"]
            isOneToOne: false
            referencedRelation: "trials"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "classes_trial_id_fkey"
            columns: ["trial_id"]
            isOneToOne: false
            referencedRelation: "view_breed_stats"
            referencedColumns: ["trial_id"]
          },
          {
            foreignKeyName: "classes_trial_id_fkey"
            columns: ["trial_id"]
            isOneToOne: false
            referencedRelation: "view_clean_sweep_dogs"
            referencedColumns: ["trial_id"]
          },
          {
            foreignKeyName: "classes_trial_id_fkey"
            columns: ["trial_id"]
            isOneToOne: false
            referencedRelation: "view_fastest_times"
            referencedColumns: ["trial_id"]
          },
          {
            foreignKeyName: "classes_trial_id_fkey"
            columns: ["trial_id"]
            isOneToOne: false
            referencedRelation: "view_judge_stats"
            referencedColumns: ["trial_id"]
          },
          {
            foreignKeyName: "classes_trial_id_fkey"
            columns: ["trial_id"]
            isOneToOne: false
            referencedRelation: "view_myk9q_entries"
            referencedColumns: ["trial_id"]
          },
          {
            foreignKeyName: "classes_trial_id_fkey"
            columns: ["trial_id"]
            isOneToOne: false
            referencedRelation: "view_stats_summary"
            referencedColumns: ["trial_id"]
          },
          {
            foreignKeyName: "entries_class_id_fkey"
            columns: ["class_id"]
            isOneToOne: false
            referencedRelation: "classes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "entries_class_id_fkey"
            columns: ["class_id"]
            isOneToOne: false
            referencedRelation: "view_breed_stats"
            referencedColumns: ["class_id"]
          },
          {
            foreignKeyName: "entries_class_id_fkey"
            columns: ["class_id"]
            isOneToOne: false
            referencedRelation: "view_fastest_times"
            referencedColumns: ["class_id"]
          },
          {
            foreignKeyName: "entries_class_id_fkey"
            columns: ["class_id"]
            isOneToOne: false
            referencedRelation: "view_myk9q_entries"
            referencedColumns: ["class_id"]
          },
          {
            foreignKeyName: "entries_class_id_fkey"
            columns: ["class_id"]
            isOneToOne: false
            referencedRelation: "view_stats_summary"
            referencedColumns: ["class_id"]
          },
          {
            foreignKeyName: "entries_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "shows"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "entries_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_breed_stats"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "entries_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_clean_sweep_dogs"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "entries_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_fastest_times"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "entries_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_judge_stats"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "entries_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_myk9q_entries"
            referencedColumns: ["show_id"]
          },
          {
            foreignKeyName: "entries_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "view_stats_summary"
            referencedColumns: ["show_id"]
          },
        ]
      }
      view_stats_summary: {
        Row: {
          armband_number: number | null
          class_id: string | null
          dog_breed: string | null
          dog_call_name: string | null
          element: string | null
          entry_id: string | null
          final_placement: number | null
          handler_name: string | null
          is_qualified: number | null
          is_scored: boolean | null
          judge_name: string | null
          level: string | null
          license_key: string | null
          qualifying_score: number | null
          result_status: string | null
          score: number | null
          search_time_seconds: number | null
          show_id: string | null
          show_name: string | null
          total_faults: number | null
          trial_date: string | null
          trial_id: string | null
          trial_name: string | null
          valid_time: number | null
        }
        ComputedFields: never
        Relationships: []
      }
    }
    Functions: {
      _account_ringside_show_id: { Args: { p_route: string }; Returns: string }
      _can_manage_show_passcodes: {
        Args: { p_show_id: string }
        Returns: boolean
      }
      _decrypt_show_passcode: {
        Args: { p_ciphertext: string }
        Returns: string
      }
      _encrypt_show_passcode: { Args: { p_code: string }; Returns: string }
      _extract_at_show_route_show_id: {
        Args: { p_route: string }
        Returns: string
      }
      _financial_reconciliation_authorize: {
        Args: { p_club_id: string; p_scope: string; p_show_id: string }
        Returns: undefined
      }
      _generate_unique_role_code: {
        Args: { p_role: string }
        Returns: {
          hash: string
          plaintext: string
        }[]
      }
      _hash_passcode: { Args: { p_code: string }; Returns: string }
      _passcode_any_brake_wait: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      _passcode_brake_wait: { Args: { p_letter: string }; Returns: number }
      _passcode_network_known: { Args: { p_network: string }; Returns: boolean }
      _passcode_paused: {
        Args: { p_network: string; p_show_id: string }
        Returns: {
          liftable: boolean
          network: string
          seconds: number
        }[]
      }
      _passcode_show_networks: {
        Args: { p_network: string; p_show_id: string }
        Returns: string[]
      }
      _passcode_wait: {
        Args: { p_device_id: string; p_network: string }
        Returns: {
          device_failures: number
          device_seconds: number
          network_left: number
          network_seconds: number
        }[]
      }
      _random_role_code: { Args: { p_role: string }; Returns: string }
      _result_timing_visible: {
        Args: { p_state: string; p_timing: string }
        Returns: boolean
      }
      _result_visibility_preset: {
        Args: { p_field: string; p_preset: string }
        Returns: string
      }
      _ringside_judge_in_scope: {
        Args: { p_class_id: string; p_person_id: string }
        Returns: boolean
      }
      _ringside_raise_class_out_of_scope: {
        Args: { p_class_id: string }
        Returns: undefined
      }
      _show_passcode_encryption_key: {
        Args: Record<PropertyKey, never>
        Returns: string
      }
      _sync_judge_passcode: {
        Args: { p_person_id: string; p_show_id: string }
        Returns: undefined
      }
      _sync_show_judge_passcodes: {
        Args: { p_show_id: string }
        Returns: undefined
      }
      _try_sync_judge_passcode: {
        Args: { p_person_id: string; p_show_id: string }
        Returns: undefined
      }
      add_club_admin_by_email: {
        Args: { p_club_id: string; p_email: string }
        Returns: {
          outcome: string
          person_id: string
        }[]
      }
      add_to_waitlist: {
        Args: {
          p_class_id: string
          p_dog_id: string
          p_exhibitor_id: string
          p_handler_id?: string
          p_handler_name?: string
          p_joined_via?: string
        }
        Returns: {
          class_id: string
          created_at: string | null
          dog_id: string
          exhibitor_id: string | null
          handler_id: string | null
          handler_name: string | null
          id: string
          joined_via: string
          offer_expires_at: string | null
          offered_at: string | null
          position: number
          promoted_entry_id: string | null
          refilled_by_offer_id: string | null
          status: string | null
          updated_at: string | null
          version: number
        }
        SetofOptions: {
          from: "*"
          to: "waitlist_entries"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      added_by_me: {
        Args: {
          q: Omit<
            Database["public"]["Tables"]["judge_qualifications"]["Row"],
            Database["public"]["Tables"]["judge_qualifications"]["ComputedFields"]
          >
        }
        Returns: boolean
      }
      admin_club_readiness: {
        Args: Record<PropertyKey, never>
        Returns: {
          blockers: string[]
          club_id: string
          has_published_or_draft_show: boolean
          request_status: string
        }[]
      }
      admin_grant_entitlement: {
        Args: {
          p_ends_at: string
          p_grant_type: string
          p_person_id: string
          p_reason: string
          p_replace_active?: boolean
          p_starts_at: string
        }
        Returns: string
      }
      admin_revoke_entitlement: {
        Args: { p_grant_id: string; p_reason: string }
        Returns: undefined
      }
      approve_club_membership_request: {
        Args: { p_note?: string; p_request_id: string }
        Returns: undefined
      }
      approve_club_role_request: {
        Args: { p_note?: string; p_request_id: string }
        Returns: undefined
      }
      approve_role_request: {
        Args: {
          p_club_id: string
          p_request_id: string
          p_reviewer_note?: string
          p_show_id?: string
        }
        Returns: undefined
      }
      approve_show_payout: {
        Args: {
          p_amount_cents: number
          p_expected_stripe_account_id: string
          p_payout_id: string
        }
        Returns: string
      }
      assign_armband: {
        Args: { p_dog_id: string; p_show_id: string }
        Returns: number
      }
      attempt_passcode_sign_in: {
        Args: {
          p_code: string
          p_device_id?: string
          p_network: string
          p_user_agent?: string
        }
        Returns: {
          blocked_scope: string
          outcome: string
          passcode_generation: string
          person_id: string
          remaining_attempts: number
          retry_after_seconds: number
          role: string
          show_id: string
        }[]
      }
      audit_cron_vault_secrets: {
        Args: Record<PropertyKey, never>
        Returns: {
          jobname: string
          missing_secret: string
        }[]
      }
      begin_cart_fulfillment: {
        Args: {
          p_cart_id: string
          p_line_amounts: Json
          p_payment_intent_id: string
          p_session_id: string
        }
        Returns: {
          cart_status: string
          outcome: string
        }[]
      }
      begin_class_results_push: {
        Args: { p_class_id: string }
        Returns: {
          claim_token: string
          delivered_to: string[]
          outcome: string
        }[]
      }
      begin_or_reconcile_premium_publish: {
        Args: {
          p_prior_path?: string
          p_prior_version?: number
          p_show_id: string
        }
        Returns: Json
      }
      begin_refund_attempt: {
        Args: { p_actor_auth_user_id: string; p_request_id: string }
        Returns: {
          amount_cents: number
          attempt_id: string
          attempt_no: number
          attempt_version: number
          kind: string
          outcome: string
          reason: string
          stripe_checkout_session_id: string
          stripe_payment_intent_id: string
          stripe_refund_id: string
        }[]
      }
      can_accept_online_entry_payment: {
        Args: { p_club_id: string; p_livemode?: boolean }
        Returns: boolean
      }
      can_change_dog_owner: { Args: { p_dog_id: string }; Returns: boolean }
      can_edit_dog: { Args: { p_dog_id: string }; Returns: boolean }
      can_edit_person: { Args: { p_person_id: string }; Returns: boolean }
      can_enter_dog_at_show: {
        Args: { p_dog_id: string; p_entry_id: string; p_show_id: string }
        Returns: boolean
      }
      can_manage_passcode_pause: {
        Args: { p_show_id: string }
        Returns: boolean
      }
      can_manage_show: { Args: { check_show_id: string }; Returns: boolean }
      can_manage_show_lifecycle_email: {
        Args: { p_show_id: string }
        Returns: boolean
      }
      can_manage_show_person: {
        Args: { check_person_id: string }
        Returns: boolean
      }
      can_manage_show_person_for_show: {
        Args: { p_person_id: string; p_show_id: string }
        Returns: boolean
      }
      can_manage_trial: { Args: { check_trial_id: string }; Returns: boolean }
      can_read_dog_directory: {
        Args: Record<PropertyKey, never>
        Returns: boolean
      }
      cancel_own_entry_class_change: {
        Args: { p_entry_id: string; p_expected_version?: number }
        Returns: number
      }
      capture_query_speed_snapshot: {
        Args: { p_max_queries?: number }
        Returns: number
      }
      cart_checkout_lease_seconds: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      cart_waivers_missing: {
        Args: { p_cart_id: string }
        Returns: {
          call_name: string
          dog_id: string
          waiver_titles: string
        }[]
      }
      catalog_junior_handler_numbers: {
        Args: { p_entry_ids: string[] }
        Returns: {
          entry_id: string
          handler_id: string
          junior_handler_number: string
        }[]
      }
      check_and_record_premium_generation_attempt: {
        Args: { p_auth_user_id: string; p_show_id: string }
        Returns: {
          allowed: boolean
          attempts_count: number
          remaining_attempts: number
          retry_after_seconds: number
        }[]
      }
      check_class_availability: {
        Args: { p_class_id: string }
        Returns: {
          available_spots: number
          confirmed_count: number
          entry_limit: number
          is_available: boolean
          waitlist_position: number
        }[]
      }
      check_login_rate_limit: {
        Args: { p_ip_address: string }
        Returns: {
          allowed: boolean
          attempts_count: number
          blocked_until: string
          message: string
          remaining_attempts: number
        }[]
      }
      claim_abandoned_cart_refund: {
        Args: {
          p_amount_cents: number
          p_cart_id: string
          p_detail?: Json
          p_payment_intent_id: string
          p_session_id: string
        }
        Returns: {
          outcome: string
          refund_request_id: string
          request_status: string
        }[]
      }
      claim_access_request_email_jobs: {
        Args: { p_limit?: number }
        Returns: {
          attempts: number
          claim_token: string | null
          claimed_at: string | null
          created_at: string
          delivered_to: string[]
          event: string
          id: string
          last_error: string | null
          next_attempt_at: string
          request_id: string
          request_kind: string
          sent_at: string | null
          status: string
          updated_at: string
        }[]
        SetofOptions: {
          from: "*"
          to: "access_request_email_jobs"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      claim_cart_checkout: {
        Args: { p_cart_id: string; p_lease_id: string }
        Returns: {
          lease_until: string
          outcome: string
        }[]
      }
      claim_club_follow_alerts: {
        Args: { p_limit?: number }
        Returns: {
          auth_user_id: string
          closes_at: string
          club_id: string
          club_name: string
          end_date: string
          opens_at: string
          show_id: string
          show_name: string
          start_date: string
          tz: string
          unsubscribe_token: string
        }[]
      }
      claim_due_auto_email_jobs: {
        Args: { p_lease_until: string; p_limit: number }
        Returns: {
          attempt_id: string
          due_at: string
          idempotency_key: string
          job_id: string
          recipient_email: string
          recipient_name: string
          recipient_person_id: string
          show_id: string
          step_type: string
        }[]
      }
      claim_my_push_subscription: {
        Args: { p_auth: string; p_endpoint: string; p_p256dh: string }
        Returns: undefined
      }
      claim_operator_page: {
        Args: { p_alert_id: string; p_mode: string }
        Returns: {
          id: string
          lease_token: string
          page_attempts: number
          page_detail: Json
          page_kind: string
          page_show_id: string
          page_state: string
          paged_at: string
          reminded_at: string
        }[]
      }
      claim_registration_number_needed_job: {
        Args: {
          p_body: string
          p_entry_id: string
          p_lease_until: string
          p_recipient_email: string
          p_recipient_name: string
          p_request_key: string
          p_secretary_note: string
          p_show_id: string
          p_stale_before?: string
          p_step_id: string
          p_subject: string
          p_user_id: string
        }
        Returns: Json
      }
      claim_show_payout_for_send: {
        Args: {
          p_account_id: string
          p_amount_cents: number
          p_destination: string
          p_show_id: string
        }
        Returns: Json
      }
      claim_sms_code_send: {
        Args: { p_auth_user_id: string; p_phone_e164: string }
        Returns: string
      }
      claim_sms_proximity_send: {
        Args: { p_auth_user_id: string; p_entry_id: string }
        Returns: boolean
      }
      claim_waitlist_notification_event: {
        Args: { p_event_id: string }
        Returns: {
          claim_token: string
          email_sent_at: string
          event_id: string
          event_type: string
          offer_cycle_at: string
          push_delivered_endpoint_hashes: string[]
          push_sent_at: string
          waitlist_entry_id: string
        }[]
      }
      class_allows_waitlist: { Args: { p_class_id: string }; Returns: boolean }
      class_entry_availability: {
        Args: {
          p_class_ids: string[]
          p_count_holds?: boolean
          p_exclude_auth_user_id?: string
        }
        Returns: {
          allow_waitlist: boolean
          class_full: boolean
          class_id: string
          entry_count: number
          has_started: boolean
          judge_day_available: number
          judge_day_full: boolean
          judge_id: string
          self_service_block: string
          waitlist_count: number
        }[]
      }
      class_judge_day_capacity: {
        Args: {
          p_class_ids: string[]
          p_count_holds?: boolean
          p_exclude_auth_user_id?: string
        }
        Returns: {
          class_id: string
          day_capacity: number
          day_mail_in_reserved: number
          day_remaining: number
          day_taken: number
          judge_id: string
          show_date: string
        }[]
      }
      class_results_push_audience: {
        Args: { p_class_id: string }
        Returns: {
          co_owner_auth_user_id: string
          dog_call_name: string
          handler_auth_user_id: string
          owner_auth_user_id: string
        }[]
      }
      class_results_push_health: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      class_substitute_judge_offer: {
        Args: { p_class_id: string }
        Returns: Json
      }
      class_waitlist_switch: { Args: { p_class_id: string }; Returns: boolean }
      classes_visible_trial_ids: {
        Args: Record<PropertyKey, never>
        Returns: string[]
      }
      cleanup_stale_ringside_anon_users: {
        Args: {
          p_claimless_ttl?: string
          p_ended_grace?: string
          p_max_age?: string
        }
        Returns: number
      }
      clear_class_judge_sign_off: {
        Args: { p_class_id: string }
        Returns: number
      }
      clear_class_results_verified: {
        Args: { p_class_id: string }
        Returns: number
      }
      clear_flagged_pull: { Args: { p_entry_id: string }; Returns: string }
      clear_my_sms_consent: {
        Args: {
          p_expected_opt_in_at: string
          p_expected_phone_e164: string
          p_expected_write_token: string
        }
        Returns: boolean
      }
      clear_ringside_session_presence: {
        Args: { p_show_id: string; p_subscription_endpoint: string }
        Returns: undefined
      }
      close_waitlist_offer: {
        Args: { p_terminal_status: string; p_waitlist_entry_id: string }
        Returns: string
      }
      club_first_show_state: { Args: { p_club_id: string }; Returns: Json }
      club_has_public_show: {
        Args: { check_club_id: string }
        Returns: boolean
      }
      club_publish_blockers: { Args: { p_club_id: string }; Returns: Json }
      club_show_payout_figures: {
        Args: { p_club_id: string }
        Returns: {
          collected_cents: number
          owed_cents: number
          paid_cents: number
          payout_amount_cents: number
          payout_completed_at: string
          payout_created_at: string
          payout_failure_reason: string
          payout_id: string
          payout_status: string
          refunded_cents: number
          show_deleted: boolean
          show_end_date: string
          show_id: string
          show_name: string
        }[]
      }
      complete_cart_fulfillment: {
        Args: {
          p_amount_cents?: number
          p_detail?: Json
          p_order: Json
          p_reason?: string
          p_session_id: string
        }
        Returns: {
          amount_cents: number
          cart_status: string
          created: boolean
          latch_closed: boolean
          order_created: boolean
          reason: string
          refund_request_id: string
          request_status: string
          stripe_payment_intent_id: string
        }[]
      }
      confirm_operator_page_test: {
        Args: { p_test_id: string }
        Returns: string
      }
      confirm_sms_opt_in_code: {
        Args: {
          p_auth_user_id: string
          p_code_hash: string
          p_phone_e164: string
        }
        Returns: Json
      }
      convert_manual_results_available_jobs: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      copy_club_committee_to_show: {
        Args: { p_show_id: string }
        Returns: number
      }
      count_blocking_entries_by_dog: {
        Args: { p_dog_id: string }
        Returns: number
      }
      count_live_waitlist_entries: {
        Args: { p_ids: string[] }
        Returns: number
      }
      count_paperwork_prints: { Args: { p_show_id: string }; Returns: number }
      create_dog_with_registrations: {
        Args: { p_dog: Json; p_registrations: Json }
        Returns: string
      }
      create_online_paid_entry: {
        Args: {
          p_class_id: string
          p_dog_id: string
          p_entry_fee: number
          p_exhibitor_id: string
          p_handler_id: string
          p_handler_name?: string
          p_jump_height: string
          p_junior_fee_declared?: boolean
          p_payment_intent_id: string
          p_show_id: string
          p_special_requests: string
          p_submitted_at: string
          p_trial_id: string
        }
        Returns: {
          entry_id: string
          outcome: string
          waitlist_entry_id: string
        }[]
      }
      create_or_reuse_club: {
        Args: { p_club: Json }
        Returns: {
          accent_color: string | null
          address: string | null
          authorized_at: string | null
          authorized_by: string | null
          city: string | null
          club_number: string | null
          cover_image_url: string | null
          created_at: string | null
          created_by: string | null
          default_withdrawal_policy_notes: string | null
          default_withdrawal_policy_text: string | null
          default_withdrawal_retention_type: string | null
          default_withdrawal_retention_value: number | null
          deleted_at: string | null
          deleted_by: string | null
          description: string | null
          email: string | null
          first_show_published_at: string | null
          id: string
          is_demo: boolean
          license_key: string | null
          logo_url: string | null
          name: string
          phone: string | null
          state: string | null
          updated_at: string | null
          version: number
          website: string | null
          zip_code: string | null
        }
        SetofOptions: {
          from: "*"
          to: "clubs"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      create_role_with_permissions: {
        Args: {
          p_description?: string
          p_name: string
          p_permission_codes: string[]
        }
        Returns: Json
      }
      create_show_managed_dog: {
        Args: {
          p_breed: string
          p_call_name?: string
          p_microchip_number?: string
          p_name: string
          p_owner_id: string
          p_sex?: string
          p_show_id: string
        }
        Returns: string
      }
      create_show_managed_person: {
        Args: {
          p_email?: string
          p_first_name: string
          p_last_name: string
          p_phone?: string
          p_show_id: string
        }
        Returns: string
      }
      create_show_with_children: {
        Args: {
          p_classes: Json
          p_judge_ids: string[]
          p_show: Json
          p_trials: Json
        }
        Returns: string
      }
      create_support_ticket: {
        Args: {
          p_body: string
          p_diagnostics: Json
          p_is_show_day_priority: boolean
          p_owner_id: string
          p_show_id: string
          p_subject: string
        }
        Returns: {
          id: string
        }[]
      }
      custom_access_token_hook: { Args: { event: Json }; Returns: Json }
      delete_preview: { Args: { p_id: string; p_scope: string }; Returns: Json }
      delete_show_managed_person: {
        Args: { p_person_id: string; p_show_id: string }
        Returns: undefined
      }
      deny_club_membership_request: {
        Args: { p_note?: string; p_request_id: string }
        Returns: undefined
      }
      deny_club_role_request: {
        Args: { p_note?: string; p_request_id: string }
        Returns: undefined
      }
      deny_role_request: {
        Args: { p_request_id: string; p_reviewer_note?: string }
        Returns: undefined
      }
      derive_registry_id: { Args: { p_organization: string }; Returns: string }
      desk_form_due_cents: {
        Args: { p_handler_id: string; p_show_id: string }
        Returns: number
      }
      dismiss_substitute_judge_email_offer: {
        Args: { p_class_id: string; p_judge_id: string }
        Returns: undefined
      }
      dog_edit_allowed: {
        Args: {
          p_apply_end_date: boolean
          p_co_owner_id: string
          p_created_at: string
          p_created_by: string
          p_created_from_show_id: string
          p_dog_id: string
          p_owner_id: string
        }
        Returns: boolean
      }
      dog_force_delete_audit: {
        Args: { p_deleted_at: string; p_dog_id: string }
        Returns: {
          action_type: string
          actor_id: string | null
          actor_name: string | null
          created_at: string
          description: string
          id: string
          metadata: Json | null
          record_id: string | null
          record_type: string | null
          trial_id: string | null
        }[]
        SetofOptions: {
          from: "*"
          to: "activity_log"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      dog_has_account_holder: {
        Args: { p_co_owner_id: string; p_owner_id: string }
        Returns: boolean
      }
      emergency_packet_input: {
        Args: { p_show_id: string; p_trial_date?: string }
        Returns: Json
      }
      emergency_packet_registry_key: {
        Args: { value: string }
        Returns: string
      }
      emergency_packet_section: { Args: { p_section: string }; Returns: string }
      end_cart_checkout: {
        Args: { p_cart_id: string; p_lease_id: string }
        Returns: boolean
      }
      enqueue_access_request_email_job: {
        Args: { p_event: string; p_request_id: string; p_request_kind: string }
        Returns: undefined
      }
      enqueue_due_waitlist_reminder_events: {
        Args: { p_limit?: number; p_now?: string }
        Returns: {
          event_id: string
          event_type: string
          waitlist_entry_id: string
        }[]
      }
      enqueue_waitlist_notification_event: {
        Args: { p_event_type: string; p_waitlist_entry_id: string }
        Returns: string
      }
      ensure_show_lifecycle_email_steps: {
        Args: { p_show_id: string }
        Returns: undefined
      }
      entry_awaiting_registration_number: {
        Args: {
          p_class_id: string
          p_deleted_at: string
          p_dog_id: string
          p_entry_status: string
        }
        Returns: boolean
      }
      entry_change_actor: {
        Args: {
          p_dog_id: string
          p_prior_handler_id: string
          p_show_id: string
        }
        Returns: string
      }
      entry_draw_undo_status: { Args: { p_show_id: string }; Returns: Json }
      entry_enrollment_select_show_ids: {
        Args: Record<PropertyKey, never>
        Returns: string[]
      }
      entry_queue_places_for_classes: {
        Args: { p_class_ids: string[] }
        Returns: {
          claim_state: string
          entry_id: string
          place: number
        }[]
      }
      entry_results_caller_has_no_show_access: {
        Args: { p_show_id: string }
        Returns: boolean
      }
      entry_results_changed_since: {
        Args: { p_show_id: string; p_since: string }
        Returns: Record<string, unknown>
      }
      entry_results_delta: {
        Args: {
          p_after_id?: string
          p_after_updated_at?: string
          p_limit?: number
          p_show_id: string
          p_since: string
        }
        Returns: Json
      }
      evaluate_entry_capacity: {
        Args: {
          p_allow_override?: boolean
          p_class_id: string
          p_dog_id: string
          p_exhibitor_id: string
          p_handler_id: string
          p_handler_name?: string
          p_submission_source: string
        }
        Returns: {
          capacity_override: boolean
          denial_reason: string
          outcome: string
          resolved_show_id: string
          resolved_trial_id: string
          waitlist_entry_id: string
          waitlist_position: number
        }[]
      }
      fail_unissued_refund_attempt: {
        Args: {
          p_attempt_id: string
          p_expected_version: number
          p_failure_reason: string
        }
        Returns: {
          attempt_status: string
          attempt_version: number
          outcome: string
        }[]
      }
      fill_entry_owner_address: {
        Args: {
          p_city: string
          p_dog_id: string
          p_show_id: string
          p_state: string
          p_street_address: string
          p_zip_code: string
        }
        Returns: {
          city: string
          state: string
          street_address: string
          zip_code: string
        }[]
      }
      financial_reconciliation_orders: {
        Args: {
          p_after_created_at?: string
          p_after_id?: string
          p_club_id?: string
          p_limit?: number
          p_scope: string
          p_show_id?: string
        }
        Returns: {
          amount_cents: number
          created_at: string
          entry_subtotal_cents: number
          make_whole_refunded_cents: number
          order_id: string
          order_type: string
          paid_at: string
          platform_fee_cents: number
          platform_fee_rate: number
          refunded_at: string
          refunded_cents: number
          show_id: string
          show_name: string
          status: string
          stripe_payment_intent_id: string
          stripe_processing_fee_cents: number
        }[]
      }
      financial_reconciliation_payouts: {
        Args: {
          p_after_created_at?: string
          p_after_id?: string
          p_club_id?: string
          p_limit?: number
          p_scope: string
          p_show_id?: string
        }
        Returns: {
          amount_cents: number
          completed_at: string
          created_at: string
          failure_reason: string
          payout_id: string
          scheduled_date: string
          show_id: string
          show_name: string
          status: string
          stripe_transfer_id: string
        }[]
      }
      financial_reconciliation_summary: {
        Args: { p_club_id?: string; p_scope: string; p_show_id?: string }
        Returns: {
          club_funded_refunded_cents: number
          entry_subtotal_cents: number
          gross_charged_cents: number
          make_whole_refunded_cents: number
          non_entry_gross_cents: number
          non_entry_make_whole_refunded_cents: number
          non_entry_order_count: number
          non_entry_refunded_cents: number
          order_count: number
          payout_completed_cents: number
          payout_count: number
          payout_failed_cents: number
          payout_failed_count: number
          payout_pending_cents: number
          pending_fee_club_funded_refunded_cents: number
          pending_fee_platform_fee_cents: number
          pending_fee_refunded_cents: number
          platform_fee_cents: number
          processing_fee_cents: number
          processing_fee_pending_count: number
          refunded_cents: number
          snapshot_missing_count: number
        }[]
      }
      financial_report_forms: { Args: { p_show_id: string }; Returns: Json }
      find_live_club_by_normalized_name: {
        Args: { p_exclude_id?: string; p_name: string }
        Returns: {
          accent_color: string | null
          address: string | null
          authorized_at: string | null
          authorized_by: string | null
          city: string | null
          club_number: string | null
          cover_image_url: string | null
          created_at: string | null
          created_by: string | null
          default_withdrawal_policy_notes: string | null
          default_withdrawal_policy_text: string | null
          default_withdrawal_retention_type: string | null
          default_withdrawal_retention_value: number | null
          deleted_at: string | null
          deleted_by: string | null
          description: string | null
          email: string | null
          first_show_published_at: string | null
          id: string
          is_demo: boolean
          license_key: string | null
          logo_url: string | null
          name: string
          phone: string | null
          state: string | null
          updated_at: string | null
          version: number
          website: string | null
          zip_code: string | null
        }
        SetofOptions: {
          from: "*"
          to: "clubs"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      finish_access_request_email_job: {
        Args: {
          p_claim_token: string
          p_delivered_to?: string[]
          p_error?: string
          p_job_id: string
          p_outcome: string
        }
        Returns: string
      }
      finish_class_results_push: {
        Args: {
          p_claim_token: string
          p_class_id: string
          p_delivered_to: string[]
          p_error: string
          p_outcome: string
        }
        Returns: boolean
      }
      finish_club_follow_alert: {
        Args: { p_auth_user_id: string; p_sent: boolean; p_show_id: string }
        Returns: undefined
      }
      finish_operator_page: {
        Args: {
          p_alert_id: string
          p_emailed_at?: string
          p_lease_token: string
          p_page_detail?: Json
          p_page_state?: string
          p_paged_at?: string
          p_reminded_at?: string
        }
        Returns: boolean
      }
      finish_registration_number_needed_attempt: {
        Args: {
          p_attempt_id: string
          p_email_log_id: string
          p_job_id: string
          p_rendered_body: string
          p_rendered_secretary_note: string
          p_rendered_subject: string
          p_status: string
          p_user_id: string
        }
        Returns: boolean
      }
      follow_club: { Args: { p_club_id: string }; Returns: boolean }
      force_delete_dog: { Args: { p_dog_id: string }; Returns: undefined }
      fulfill_cart_line: {
        Args: { p_cart_item_id: string; p_session_id: string }
        Returns: {
          entry_id: string
          error_message: string
          outcome: string
          replayed: boolean
          waitlist_entry_id: string
        }[]
      }
      get_account_today_entries: {
        Args: Record<PropertyKey, never>
        Returns: {
          class_id: string
          class_name: string
          class_start_time: string
          entry_id: string
          show_id: string
          show_name: string
          trial_id: string
        }[]
      }
      get_account_today_entries_at: {
        Args: { p_at: string }
        Returns: {
          class_id: string
          class_name: string
          class_start_time: string
          entry_id: string
          show_id: string
          show_name: string
          trial_id: string
        }[]
      }
      get_admin_user_list: {
        Args: { show_deleted?: boolean }
        Returns: {
          created_at: string
          deleted_at: string
          deleted_by: string
          email: string
          first_name: string
          id: string
          last_name: string
          last_sign_in_at: string
          phone: string
          profile_image: string
          roles: string[]
          status: string
          updated_at: string
        }[]
      }
      get_club_admin_contacts: {
        Args: { p_club_id: string }
        Returns: {
          display_name: string
          email: string
        }[]
      }
      get_club_admins: {
        Args: { p_club_id: string }
        Returns: {
          person_email: string
          person_id: string
          person_name: string
        }[]
      }
      get_club_follow_admin_state: {
        Args: { p_club_id: string }
        Returns: {
          enabled: boolean
          follower_count: number
        }[]
      }
      get_club_follow_state: {
        Args: { p_club_id: string }
        Returns: {
          enabled: boolean
          following: boolean
        }[]
      }
      get_club_officials: {
        Args: { p_club_id: string }
        Returns: {
          person_id: string
          person_name: string
          role: string
        }[]
      }
      get_club_show_manager_ids: {
        Args: { p_club_id: string }
        Returns: {
          user_id: string
        }[]
      }
      get_club_show_managers: {
        Args: { p_club_id: string }
        Returns: {
          is_club_member: boolean
          membership_status: string
          person_email: string
          person_id: string
          person_name: string
        }[]
      }
      get_club_waiver_library: { Args: { p_show_id: string }; Returns: Json }
      get_deleted_classes: {
        Args: Record<PropertyKey, never>
        Returns: {
          actual_end_time: string | null
          actual_start_time: string | null
          age_max: number | null
          age_min: number | null
          allow_waitlist: boolean | null
          breed_restrictions: string[] | null
          checked_in_count: number | null
          class_number: string | null
          competition_type: string | null
          created_at: string | null
          deleted_at: string | null
          deleted_by: string | null
          description: string | null
          display_order: number | null
          distraction_count: number | null
          dogs_ahead_notification_count: number | null
          element: string | null
          entry_fee: number | null
          estimated_duration: number | null
          handler_age_max: number | null
          handler_age_min: number | null
          has_blank: boolean | null
          height_max: number | null
          height_min: number | null
          hides_known: boolean | null
          id: string
          is_results_reviewed: boolean | null
          is_scoring_finalized: boolean | null
          judge_signed_off_at: string | null
          judge_signed_off_by: string | null
          judging_seconds_per_dog: number | null
          jump_heights: string[] | null
          level: string | null
          max_dogs_per_handler: number | null
          max_entries: number | null
          max_faults: number | null
          name: string
          num_areas: number | null
          num_hides: number | null
          qualifying_threshold: number | null
          reopened_after_closeout_at: string | null
          results_inputs_updated_at: string | null
          results_released_at: string | null
          results_released_by: string | null
          results_verified_at: string | null
          results_verified_by: string | null
          results_verified_fingerprint: string | null
          revised_expected_start: string | null
          ring: string | null
          ring_phase: string | null
          ring_phase_time: string | null
          scored_count: number | null
          scores_on_paper: boolean | null
          section: string | null
          start_time: string | null
          status: string | null
          status_before_close: string | null
          status_source: string
          time_limit_area2_seconds: number | null
          time_limit_area3_seconds: number | null
          time_limit_seconds: number | null
          time_limit_set_at: string | null
          timer_mode: string | null
          total_entries_count: number | null
          trial_id: string
          updated_at: string | null
          version: number
        }[]
        SetofOptions: {
          from: "*"
          to: "classes"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      get_deleted_dogs: {
        Args: Record<PropertyKey, never>
        Returns: {
          breed: string
          call_name: string
          deleted_at: string
          deleted_by: string
          deleted_by_email: string
          deleted_by_name: string
          force_delete_audit: Json
          id: string
          name: string
        }[]
      }
      get_deleted_people: {
        Args: Record<PropertyKey, never>
        Returns: {
          agreed_to_tos_at: string | null
          auth_user_id: string | null
          bio: string | null
          city: string | null
          country: string | null
          created_at: string | null
          created_by: string | null
          created_from_show_id: string | null
          deleted_at: string | null
          deleted_by: string | null
          email: string | null
          first_name: string
          id: string
          is_test_account: boolean
          judge_affiliation: string | null
          last_name: string
          license_key: string | null
          merged_into_id: string | null
          phone: string | null
          profile_image: string | null
          state: string | null
          status: string
          street_address: string | null
          updated_at: string | null
          version: number
          zip_code: string | null
        }[]
        SetofOptions: {
          from: "*"
          to: "people"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      get_deleted_person_role_history: {
        Args: { p_person_id: string }
        Returns: {
          deactivated_at: string
          expires_at: string
          is_active: boolean
          role_name: string
        }[]
      }
      get_deleted_shows: {
        Args: Record<PropertyKey, never>
        Returns: {
          accent_color: string | null
          accept_cash_payments: boolean
          accept_check_payments: boolean
          accepts_day_of_entries: boolean
          address: string | null
          allow_class_changes_after_close: boolean
          allow_non_owner_handlers: boolean | null
          allow_same_day_move_ups: boolean
          allow_waitlist: boolean
          asca_sanction_status: string | null
          brand_color: string
          cc_secretary_on_exhibitor_emails: boolean
          city: string | null
          closed_at: string | null
          club_id: string
          confirmation_message: string | null
          cover_image_url: string | null
          created_at: string | null
          day_of_show_fee: number | null
          default_judge_day_capacity: number
          deleted_at: string | null
          deleted_by: string | null
          description: string | null
          draw_close_date: string | null
          draw_close_time: string | null
          draw_held_on: string | null
          draw_held_place: string | null
          draw_held_time: string | null
          early_discount_ends_on: string | null
          end_date: string
          entry_close_date: string | null
          entry_close_time: string
          entry_method: string
          entry_open_date: string | null
          entry_open_time: string
          experience_is_published: boolean
          experience_published_at: string | null
          experience_published_content: NonNullable<Json>
          experience_published_style: string | null
          first_public_at: string | null
          id: string
          is_nationals: boolean
          junior_handler_fee: number | null
          latitude: number | null
          license_key: string | null
          location: string | null
          logo_url: string | null
          longitude: number | null
          mail_in_auto_release: boolean
          mail_in_deadline: string | null
          mail_in_release_date: string | null
          mail_in_strategy: string | null
          mail_in_value: number | null
          max_entries_per_dog: number | null
          max_total_entries: number | null
          name: string
          online_entries_enabled: boolean
          organization: string
          own_premium_link: string | null
          photographer_contact: string | null
          pre_entry_fee: number | null
          premium_publish_version: number
          published_premium_at: string | null
          published_premium_fingerprint: string | null
          published_premium_path: string | null
          published_premium_url: string | null
          published_premium_version: number | null
          publishes_own_premium: boolean
          reopened_at: string | null
          results_released_at: string | null
          results_visible_to_all: boolean | null
          scents_by_level: string | null
          secretary_email: string | null
          spectators_policy: string | null
          start_date: string
          starting_armband_number: number
          state: string | null
          status: string | null
          style: string
          updated_at: string | null
          uses_device_scoring: boolean
          uses_paper_packet: boolean
          uses_volunteers: boolean
          venue_name: string | null
          venue_wifi_network: string | null
          venue_wifi_password: string | null
          version: number
          waitlist_auto_offer: boolean
          waitlist_close_date: string | null
          waitlist_close_time: string | null
          waitlist_limit: number | null
          waitlist_payment_deadline_hours: number
          withdrawal_cutoff_date: string | null
          withdrawal_policy_notes: string | null
          withdrawal_policy_text: string | null
          withdrawal_retention_type: string | null
          withdrawal_retention_value: number | null
          zip_code: string | null
        }[]
        SetofOptions: {
          from: "*"
          to: "shows"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      get_effective_permissions: {
        Args: {
          filter_scope_id?: string
          filter_scope_type?: string
          user_id: string
        }
        Returns: {
          permission_code: string
          permission_name: string
          scope_id: string
          scope_type: string
          source_role: string
          source_type: string
        }[]
      }
      get_entries_for_export: {
        Args: { p_show_id: string }
        Returns: {
          armband: string
          class_name: string
          class_number: string
          dog_breed: string
          dog_call_name: string
          dog_id: string
          dog_name: string
          dog_registrations: Json
          entry_fee: number
          entry_status: string
          handler: string
          id: string
          jump_height: string
          owner_email: string
          owner_first_name: string
          owner_last_name: string
          owner_phone: string
          payment_status: string
          run_order: number
          special_requests: string
          submitted_at: string
        }[]
      }
      get_judge_day_capacity: {
        Args: { p_date: string; p_judge_id: string; p_show_id: string }
        Returns: {
          available_spots: number
          capacity: number
          class_ids: string[]
          confirmed_count: number
          judge_id: string
          mail_in_reserved: number
          show_date: string
          waitlist_count: number
        }[]
      }
      get_judge_day_capacity_live: {
        Args: {
          p_count_holds?: boolean
          p_date: string
          p_exclude_auth_user_id?: string
          p_judge_id: string
          p_show_id: string
        }
        Returns: {
          available_spots: number
          capacity: number
          class_ids: string[]
          confirmed_count: number
          judge_id: string
          mail_in_reserved: number
          show_date: string
          waitlist_count: number
        }[]
      }
      get_license_key: { Args: Record<PropertyKey, never>; Returns: string }
      get_manager_judge_assignments: {
        Args: Record<PropertyKey, never>
        Returns: {
          class_id: string | null
          confirmed_at: string | null
          created_at: string | null
          day_capacity_override: number | null
          fee: number | null
          id: string
          invited_at: string | null
          notes: string | null
          person_id: string
          show_id: string | null
          status: string | null
          trial_id: string | null
          updated_at: string | null
          version: number
        }[]
        SetofOptions: {
          from: "*"
          to: "judge_assignments"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      get_message_class_entry_counts: {
        Args: { p_class_ids: string[] }
        Returns: {
          class_id: string
          entry_count: number
        }[]
      }
      get_message_sender_names: {
        Args: { p_thread_ids: string[] }
        Returns: {
          sender_id: string
          sender_name: string
        }[]
      }
      get_my_checkout_order: {
        Args: { p_session_id: string }
        Returns: {
          amount_cents: number
          confirmation_number: string
          entry_ids: string[]
          id: string
          metadata: Json
          paid_at: string
          refunded_at: string
          show_id: string
          show_name: string
          status: string
          stripe_payment_intent_id: string
        }[]
      }
      get_my_club_membership_request_status: {
        Args: { p_club_id: string }
        Returns: {
          reviewer_note: string
          state: string
        }[]
      }
      get_my_entry_queue_places: {
        Args: { p_entry_ids: string[] }
        Returns: {
          claim_state: string
          class_claim_state: string
          class_finished: number
          class_total: number
          entry_id: string
          place: number
        }[]
      }
      get_my_followed_clubs: {
        Args: Record<PropertyKey, never>
        Returns: {
          club_id: string
          club_name: string
          followed_at: string
        }[]
      }
      get_my_handled_dog_ids: {
        Args: Record<PropertyKey, never>
        Returns: string[]
      }
      get_my_onboarding_requests: {
        Args: Record<PropertyKey, never>
        Returns: {
          auth_user_id: string
          club_name: string
          contact_email: string
          contact_name: string
          contact_phone: string
          created_at: string
          first_show_date: string
          id: string
          message: string
          organization: string
          status: string
        }[]
      }
      get_my_owned_dog_ids: {
        Args: Record<PropertyKey, never>
        Returns: {
          dog_id: string
          person_id: string
        }[]
      }
      get_my_person_id: { Args: Record<PropertyKey, never>; Returns: string }
      get_nationals_leaderboard_inputs: {
        Args: { p_show_id: string }
        Returns: {
          armband: string
          check_in_status: string
          class_id: string
          class_results_released_at: string
          dog_call_name: string
          dog_id: string
          dog_name: string
          entry_id: string
          entry_status: string
          handler_name: string
          is_scored: boolean
          points_earned: number
          result_status: string
          search_time_seconds: number
          show_start_date: string
          trial_date: string
        }[]
      }
      get_own_entitlement_context: {
        Args: Record<PropertyKey, never>
        Returns: {
          evaluated_at: string
          grant_ends_at: string
          grant_starts_at: string
          grant_status: string
          grant_type: string
          paid_expires_at: string
          paid_tier: string
          scored_show_count: number
        }[]
      }
      get_person_sign_in_status: {
        Args: { p_person_id: string }
        Returns: {
          account_status: string
          email_confirmed_at: string
          has_account: boolean
          invited_at: string
          last_sign_in_at: string
        }[]
      }
      get_presence_day: {
        Args: { p_day?: string; p_show_id?: string }
        Returns: Json
      }
      get_presence_summary: { Args: { p_days?: number }; Returns: Json }
      get_public_show_fullness: {
        Args: { p_show_id: string }
        Returns: {
          class_id: string
          full: boolean
          show_full: boolean
          waitlist_open: boolean
        }[]
      }
      get_secretary_live_entry_count: {
        Args: { p_show_id: string }
        Returns: number
      }
      get_show_access_codes: {
        Args: { p_show_id: string }
        Returns: {
          judge_display_name: string
          passcode: string
          person_id: string
          recoverable: boolean
          role: string
        }[]
      }
      get_show_class_availability: {
        Args: { p_show_id: string }
        Returns: {
          allow_waitlist: boolean
          class_full: boolean
          class_id: string
          entry_count: number
          has_started: boolean
          judge_day_available: number
          judge_day_full: boolean
          judge_id: string
          self_service_block: string
          show_remaining: number
          trial_remaining: number
          waitlist_count: number
        }[]
      }
      get_show_class_hide_counts: {
        Args: { p_show_id: string }
        Returns: {
          class_id: string
          num_hides: number
        }[]
      }
      get_show_class_judge_day_availability: {
        Args: { p_show_id: string }
        Returns: {
          allow_waitlist: boolean
          class_entry_count: number
          class_full: boolean
          class_id: string
          class_max_entries: number
          class_remaining: number
          day_capacity: number
          day_mail_in_reserved: number
          day_remaining: number
          day_taken: number
          judge_id: string
          self_service_block: string
          show_date: string
          show_remaining: number
          trial_id: string
          trial_remaining: number
        }[]
      }
      get_show_club_admin_contacts: {
        Args: { p_show_id: string }
        Returns: {
          display_name: string
          email: string
        }[]
      }
      get_show_club_officers: {
        Args: { p_show_id: string }
        Returns: {
          name: string
          position: string
        }[]
      }
      get_show_committee: {
        Args: { p_show_id: string }
        Returns: {
          name: string
          sort_order: number
        }[]
      }
      get_show_email_content: {
        Args: { p_email_log_id: string }
        Returns: {
          html: string
          subject: string
        }[]
      }
      get_show_email_delivery_history: {
        Args: {
          p_before_created_at?: string
          p_before_id?: string
          p_limit?: number
          p_recipient_email?: string
          p_show_id: string
        }
        Returns: {
          attempted_at: string
          delivery_status: string
          failure_summary: string
          id: string
          lifecycle_step_type: string
          recipient_email: string
          recipient_name: string
          related_id: string
          show_id: string
          source_kind: string
          status_updated_at: string
        }[]
      }
      get_show_entry_agreements: {
        Args: { p_dog_ids: string[]; p_show_id: string }
        Returns: {
          acceptance_id: string
          accepted_at: string
          agreement_text: string
          dog_id: string
          method: string
          organization: string
          recorded_by_name: string
          signer_name: string
        }[]
      }
      get_show_entry_counts: {
        Args: { p_show_ids: string[] }
        Returns: {
          entry_count: number
          show_id: string
        }[]
      }
      get_show_judge_day_capacity_for_manager: {
        Args: { p_show_id: string }
        Returns: {
          class_ids: string[]
          class_names: string[]
          day_capacity: number
          day_mail_in_reserved: number
          day_remaining: number
          day_taken: number
          judge_full_name: string
          judge_id: string
          show_date: string
          waitlist_count: number
        }[]
      }
      get_show_judges: {
        Args: { p_show_id: string }
        Returns: {
          assignment_id: string
          city: string
          class_id: string
          first_name: string
          last_name: string
          person_id: string
          state: string
          status: string
          trial_id: string
        }[]
      }
      get_show_officials: {
        Args: { p_show_id: string }
        Returns: {
          email: string
          first_name: string
          last_name: string
          phone: string
          premium_mailing_address: string
          role: string
          user_id: string
        }[]
      }
      get_show_trial_capacity_for_manager: {
        Args: { p_show_id: string }
        Returns: {
          trial_id: string
          trial_remaining: number
        }[]
      }
      get_show_waitlist_state_for_manager: {
        Args: { p_show_id: string }
        Returns: {
          waitlist_closes_at: string
          waitlist_limit: number
          waitlist_state: string
          waitlist_taken: number
        }[]
      }
      get_show_waiver_acceptances: {
        Args: { p_dog_ids: string[]; p_show_id: string }
        Returns: {
          acceptance_id: string
          accepted_at: string
          current_version: number
          dog_id: string
          method: string
          recorded_by_name: string
          signed_name: string
          signer_name: string
          signer_person_id: string
          title: string
          version: number
          waiver_id: string
          waiver_version_id: string
        }[]
      }
      get_show_waivers: {
        Args: { p_show_id: string }
        Returns: {
          body: string
          title: string
          version: number
          version_id: string
          waiver_id: string
        }[]
      }
      get_shows_class_hide_counts: {
        Args: { p_show_ids: string[] }
        Returns: {
          class_id: string
          num_hides: number
          show_id: string
        }[]
      }
      get_shows_judges: {
        Args: { p_show_ids: string[] }
        Returns: {
          assignment_id: string
          class_id: string
          first_name: string
          last_name: string
          person_id: string
          show_id: string
          status: string
          trial_id: string
        }[]
      }
      get_user_permissions: {
        Args: {
          filter_scope_id?: string
          filter_scope_type?: string
          user_id: string
        }
        Returns: {
          category: string
          description: string
          permission_code: string
          permission_id: string
          permission_name: string
          role_id: string
          role_name: string
          scope_id: string
          scope_type: string
        }[]
      }
      get_user_roles: {
        Args: { user_id: string }
        Returns: {
          expires_at: string
          granted_at: string
          granted_by: string
          is_active: boolean
          is_system: boolean
          role_description: string
          role_id: string
          role_name: string
          scope_id: string
          scope_type: string
          user_role_id: string
        }[]
      }
      get_visible_person_ids_by_role: {
        Args: { p_limit?: number; p_offset?: number; p_role_name: string }
        Returns: {
          person_id: string
        }[]
      }
      get_visible_person_roles: {
        Args: { p_limit?: number; p_offset?: number; p_person_ids: string[] }
        Returns: {
          person_id: string
          role_name: string
        }[]
      }
      get_waiver_acceptance_text: {
        Args: { p_acceptance_id: string }
        Returns: Json
      }
      grant_club_admin: {
        Args: { p_club_id: string; p_person_id: string }
        Returns: string
      }
      grant_club_secretary: {
        Args: { p_club_id: string; p_person_id: string }
        Returns: string
      }
      grant_show_official: {
        Args: { p_person_id: string; p_role_name: string; p_show_id: string }
        Returns: string
      }
      hard_delete_show: { Args: { p_show_id: string }; Returns: undefined }
      has_effective_premium_access: {
        Args: { p_evaluated_at?: string; p_person_id: string }
        Returns: boolean
      }
      has_paid_or_granted_premium: {
        Args: { p_evaluated_at?: string; p_person_id: string }
        Returns: boolean
      }
      has_role: {
        Args: { role_name: string; scope_club_id?: string }
        Returns: boolean
      }
      heal_cart_fees: {
        Args: {
          p_cart_id: string
          p_expected_updated_at: string
          p_lease_id: string
          p_lines: Json
          p_observed_session_id: string
          p_platform_fee_cents: number
          p_subtotal_cents: number
          p_total_cents: number
        }
        Returns: string
      }
      held_spot_count: {
        Args: { p_class_ids: string[]; p_exclude_auth_user_id?: string }
        Returns: number
      }
      hold_cart_spots: {
        Args: {
          p_cart_id: string
          p_checkout_session_id?: string
          p_expected_updated_at: string
          p_expires_at: string
          p_lease_id: string
        }
        Returns: {
          allow_waitlist: boolean
          cart_item_id: string
          class_id: string
          denial_reason: string
          dog_id: string
          outcome: string
        }[]
      }
      hold_show_payout: {
        Args: { p_payout_id: string; p_reason: string }
        Returns: string
      }
      holds_staff_role: { Args: Record<PropertyKey, never>; Returns: boolean }
      insert_show_passcodes: {
        Args: { p_show_id: string }
        Returns: {
          admin: string
          exhibitor: string
          judge: string
          steward: string
        }[]
      }
      insert_signup_role_requests: {
        Args: {
          p_auth_user_id: string
          p_intended_roles: Json
          p_person_id: string
        }
        Returns: undefined
      }
      is_active_club_member: {
        Args: { p_club_id: string; p_person_id: string }
        Returns: boolean
      }
      is_any_secretary: { Args: Record<PropertyKey, never>; Returns: boolean }
      is_club_admin: { Args: { check_club_id?: string }; Returns: boolean }
      is_club_member: { Args: { check_club_id: string }; Returns: boolean }
      is_platform_admin: { Args: Record<PropertyKey, never>; Returns: boolean }
      is_real_account: { Args: Record<PropertyKey, never>; Returns: boolean }
      is_show_club_admin: { Args: { check_show_id: string }; Returns: boolean }
      is_show_manager: { Args: Record<PropertyKey, never>; Returns: boolean }
      is_show_office_manager: {
        Args: { check_show_id: string }
        Returns: boolean
      }
      is_show_official: { Args: { check_show_id: string }; Returns: boolean }
      is_show_operator: { Args: { check_show_id: string }; Returns: boolean }
      is_show_secretary:
        | { Args: Record<PropertyKey, never>; Returns: boolean }
        | { Args: { check_show_id: string }; Returns: boolean }
      is_site_admin: { Args: Record<PropertyKey, never>; Returns: boolean }
      is_trial_secretary: { Args: { check_club_id?: string }; Returns: boolean }
      issue_calendar_feed_token: {
        Args: { p_show_id: string }
        Returns: string
      }
      lift_passcode_pause: {
        Args: { p_network: string; p_show_id: string; p_user_id: string }
        Returns: string
      }
      link_cart_checkout: {
        Args: {
          p_cart_id: string
          p_checkout_session_id: string
          p_expected_updated_at: string
          p_expires_at: string
          p_held_count: number
          p_lease_id: string
          p_platform_fee_cents: number
          p_subtotal_cents: number
          p_total_cents: number
        }
        Returns: string
      }
      list_club_membership_requests: {
        Args: { p_club_id: string }
        Returns: {
          club_id: string
          created_at: string
          id: string
          person_id: string
          requester_email: string
          requester_name: string
          requester_note: string
          status: string
        }[]
      }
      list_club_role_requests: {
        Args: { p_club_id: string }
        Returns: {
          club_id: string
          club_name: string
          created_at: string
          id: string
          person_id: string
          requested_role: string
          requested_scope: string
          requester_email: string
          requester_name: string
          requester_note: string
          reviewed_at: string
          reviewed_by: string
          reviewer_email: string
          reviewer_name: string
          reviewer_note: string
          show_id: string
          status: string
          updated_at: string
        }[]
      }
      list_cron_vault_secret_refs: {
        Args: Record<PropertyKey, never>
        Returns: {
          jobname: string
          secret_exists: boolean
          secret_name: string
        }[]
      }
      list_open_refused_scores: {
        Args: { p_show_id: string }
        Returns: {
          armband: string
          class_id: string
          class_name: string
          dog_call_name: string
          entry_id: string
          failure_kind: string
          fields: Json
          id: string
          reason: string
          reported_at: string
          reporter_name: string
          reporter_role: string
        }[]
      }
      list_retryable_waitlist_notification_events: {
        Args: { p_limit?: number }
        Returns: {
          event_id: string
          event_type: string
          waitlist_entry_id: string
        }[]
      }
      list_task_assignees: {
        Args: { p_club_ids: string[] }
        Returns: {
          club_id: string
          club_name: string
          person_id: string
          person_name: string
        }[]
      }
      list_waitlist_entries_missing_expiry_notice: {
        Args: { p_limit?: number }
        Returns: string[]
      }
      list_waitlist_offer_candidates: {
        Args: Record<PropertyKey, never>
        Returns: {
          class_id: string
          joined_via: string
          waitlist_entry_id: string
        }[]
      }
      live_entry_person_class_pairs: {
        Args: { p_show_id: string }
        Returns: {
          class_id: string
          person_id: string
        }[]
      }
      lock_club_membership_request_pair: {
        Args: { p_club_id: string; p_person_id: string }
        Returns: undefined
      }
      lock_role_request_pair: {
        Args: { p_club_id: string; p_person_id: string }
        Returns: undefined
      }
      manageable_show_ids: {
        Args: Record<PropertyKey, never>
        Returns: string[]
      }
      manager_held_spot_count: {
        Args: { p_class_ids: string[]; p_show_id: string }
        Returns: number
      }
      mark_class_results_verified: {
        Args: {
          p_class_id: string
          p_results_fingerprint: string
          p_verified_at?: string
        }
        Returns: number
      }
      mark_classes_judge_signed_off: {
        Args: { p_class_ids: string[]; p_signed_off_at?: string }
        Returns: number
      }
      mark_enrollment_paid_online: {
        Args: { p_enrollment_id: string }
        Returns: Json
      }
      mark_refused_score_handled: {
        Args: { p_report_id: string }
        Returns: number
      }
      may_write_for_person: { Args: { p_person_id: string }; Returns: boolean }
      merge_user_preferences: {
        Args: {
          p_app: string
          p_category: string
          p_patch: Json
          p_theme_changed_at?: Json
          p_user_id: string
        }
        Returns: Json
      }
      move_show_trial_days: {
        Args: {
          p_apply?: boolean
          p_fingerprint?: string
          p_new_first_day: string
          p_shift_entry_window?: boolean
          p_show_id: string
        }
        Returns: Json
      }
      move_up_entry: {
        Args: {
          p_entry_id: string
          p_new_entry_id: string
          p_reason?: string
          p_target_class_id: string
        }
        Returns: string
      }
      my_deleted_request_class_ids: {
        Args: Record<PropertyKey, never>
        Returns: string[]
      }
      my_entry_payment_link_session_ids: {
        Args: Record<PropertyKey, never>
        Returns: string[]
      }
      normalize_club_name: { Args: { value: string }; Returns: string }
      normalize_club_numbers: { Args: { p_numbers: Json }; Returns: Json }
      normalize_dog_registration_number: {
        Args: { value: string }
        Returns: string
      }
      normalize_dog_registration_organization: {
        Args: { value: string }
        Returns: string
      }
      normalize_registry_organization: {
        Args: { raw: string }
        Returns: string
      }
      notify_mail_in_waitlist_head: {
        Args: { p_waitlist_entry_id: string }
        Returns: string
      }
      notify_waitlist_auto_offer: {
        Args: { p_waitlist_entry_id: string }
        Returns: string
      }
      offer_to_volunteer: { Args: { p_show_id: string }; Returns: string }
      official_show_ids: { Args: Record<PropertyKey, never>; Returns: string[] }
      operator_page_device_count: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      operator_page_recipients: {
        Args: Record<PropertyKey, never>
        Returns: {
          auth_user_id: string
        }[]
      }
      operator_pages_due: {
        Args: { p_limit?: number }
        Returns: {
          alert_id: string
          mode: string
        }[]
      }
      page_payout_waiting: { Args: { p_payout_id: string }; Returns: string }
      passcode_brake_status: {
        Args: { p_network: string }
        Returns: {
          brake_active: boolean
          brake_on: boolean
          retry_after_seconds: number
        }[]
      }
      passcode_pause_status: {
        Args: { p_network: string; p_show_id: string }
        Returns: {
          lifts_left: number
          paused: boolean
          retry_after_seconds: number
        }[]
      }
      payout_run_last_result: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      people_directory_stamp: {
        Args: Record<PropertyKey, never>
        Returns: string
      }
      person_can_sign_in: { Args: { p_person_id: string }; Returns: boolean }
      person_edit_allowed: {
        Args: {
          p_auth_user_id: string
          p_created_by: string
          p_created_from_show_id: string
          p_person_id: string
        }
        Returns: boolean
      }
      person_email_lock_facts: { Args: { p_person_id: string }; Returns: Json }
      person_email_lock_facts_unchecked: {
        Args: { p_person_id: string }
        Returns: Json
      }
      person_live_entry_class_ids: {
        Args: { p_person_id: string; p_show_id: string }
        Returns: string[]
      }
      person_live_id: { Args: { p_person_id: string }; Returns: string }
      person_merge_preview: {
        Args: { p_kept_person_id: string; p_merged_person_id: string }
        Returns: Json
      }
      person_merge_run: {
        Args: {
          p_actor_person_id: string
          p_kept_person_id: string
          p_merged_person_id: string
          p_reason: string
        }
        Returns: Json
      }
      person_merge_undo: {
        Args: {
          p_actor_person_id: string
          p_merge_id: string
          p_reason: string
        }
        Returns: Json
      }
      promote_waitlist_entry: {
        Args: { p_deadline_hours?: number; p_waitlist_entry_id: string }
        Returns: string
      }
      promote_waitlist_entry_from_cron: {
        Args: { p_waitlist_entry_id: string }
        Returns: string
      }
      promote_waitlist_entry_internal: {
        Args: { p_deadline_hours?: number; p_waitlist_entry_id: string }
        Returns: string
      }
      prune_premium_generation_attempts: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      prune_stale_ringside_sessions: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      public_schema_create_acl_probe: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      publish_premium_artifact: {
        Args: {
          p_experience_content: Json
          p_experience_style: string
          p_premium_fingerprint?: string
          p_public_url: string
          p_publish_version: number
          p_show_id: string
          p_storage_path: string
        }
        Returns: Json
      }
      queue_duplicate_subscription_refund: {
        Args: {
          p_amount_cents: number
          p_detail?: Json
          p_payment_intent_id: string
          p_session_id: string
          p_subscription_id: string
        }
        Returns: {
          amount_cents: number
          outcome: string
          refund_request_id: string
          request_status: string
          stripe_checkout_session_id: string
          stripe_payment_intent_id: string
        }[]
      }
      queue_entry_changed_email: {
        Args: { p_entry_id: string; p_events: Json; p_prior_handler_id: string }
        Returns: undefined
      }
      queue_entry_money_email: {
        Args: {
          p_also_person_id?: string
          p_entry_id: string
          p_event: Json
          p_step_type: string
        }
        Returns: undefined
      }
      queue_judge_changed_email_for_class: {
        Args: { p_class_id: string; p_from_person_id: string }
        Returns: undefined
      }
      queue_payment_link_refund: {
        Args: {
          p_amount_cents?: number
          p_close_from?: string
          p_detail?: Json
          p_link_id?: string
          p_order?: Json
          p_paid_entry_ids?: string[]
          p_payment_intent_id?: string
          p_reason?: string
          p_session_id: string
          p_show_id?: string
        }
        Returns: {
          amount_cents: number
          created: boolean
          link_closed: boolean
          link_status: string
          order_created: boolean
          reason: string
          refund_request_id: string
          request_status: string
          stripe_payment_intent_id: string
        }[]
      }
      queue_refund_denied_email: {
        Args: { p_caller_auth_id: string; p_entry_id: string }
        Returns: undefined
      }
      queue_results_available_for_show: {
        Args: { p_show_id: string }
        Returns: undefined
      }
      queue_show_cancelled_email: {
        Args: { p_show_id: string }
        Returns: undefined
      }
      queue_show_changed_email_for_show: {
        Args: { p_show_id: string }
        Returns: undefined
      }
      queue_substitute_judge_emails: {
        Args: { p_class_id: string; p_judge_id: string }
        Returns: number
      }
      queue_unfulfilled_charge_refund: {
        Args: {
          p_amount_cents: number
          p_cart_id?: string
          p_detail?: Json
          p_payment_intent_id: string
          p_reason: string
          p_session_id: string
          p_show_id?: string
        }
        Returns: {
          amount_cents: number
          outcome: string
          reason: string
          refund_request_id: string
          request_status: string
          stripe_payment_intent_id: string
        }[]
      }
      quote_class_change_fees: {
        Args: { p_entry_id: string; p_to_class_ids: string[] }
        Returns: {
          from_fee: number
          to_class_id: string
          to_fee: number
        }[]
      }
      quote_class_change_fees_batch: {
        Args: { p_entry_ids: string[]; p_to_class_ids: string[] }
        Returns: {
          entry_id: string
          from_fee: number
          to_class_id: string
          to_fee: number
        }[]
      }
      recalculate_class_placements: {
        Args: { p_class_ids: string[]; p_is_nationals?: boolean }
        Returns: undefined
      }
      recompute_entry_handler_junior_flags: {
        Args: { p_entry_ids: string[] }
        Returns: number
      }
      recompute_order_refund_totals: {
        Args: { p_payment_intent_id: string }
        Returns: {
          fully_refunded: boolean
          make_whole_cents: number
          order_amount_cents: number
          order_id: string
          order_status: string
          order_type: string
          post_hoc_cents: number
        }[]
      }
      reconcile_cart_closed_classes: {
        Args: { p_cart_id: string }
        Returns: {
          class_id: string
          dog_id: string
          item_id: string
          reason: string
        }[]
      }
      record_app_heartbeat: { Args: { p_show_id?: string }; Returns: undefined }
      record_cart_line_outcome: {
        Args: {
          p_cart_item_id: string
          p_entry_id?: string
          p_error_message?: string
          p_outcome: string
          p_paid_entry_id?: string
          p_session_id: string
        }
        Returns: {
          entry_id: string
          error_message: string
          outcome: string
          paid_entry_id: string
          replayed: boolean
        }[]
      }
      record_club_follow_intent: {
        Args: { p_follow: boolean; p_show_id: string }
        Returns: undefined
      }
      record_enrollment_payment: {
        Args: {
          p_amount?: number
          p_client_payment_id?: string
          p_enrollment_id: string
          p_kind: string
          p_method?: string
          p_note?: string
          p_received_on?: string
          p_reference?: string
        }
        Returns: Json
      }
      record_entry_agreement: {
        Args: {
          p_acceptance_id: string
          p_accepted_at?: string
          p_agreement_text: string
          p_dog_ids: string[]
          p_method: string
          p_show_id: string
        }
        Returns: number
      }
      record_entry_desk_refund: {
        Args: {
          p_amount: number
          p_entry_id: string
          p_method: string
          p_note?: string
          p_received_on?: string
        }
        Returns: Json
      }
      record_entry_form_payment: {
        Args: {
          p_amount: number
          p_client_payment_id?: string
          p_entry_id: string
          p_method: string
          p_note?: string
          p_received_on?: string
          p_reference?: string
        }
        Returns: Json
      }
      record_login_attempt: {
        Args: {
          p_ip_address: string
          p_license_key?: string
          p_passcode_prefix?: string
          p_success: boolean
          p_user_agent?: string
        }
        Returns: undefined
      }
      record_order_processing_fee: {
        Args: { p_fee_cents: number; p_note: string; p_order_id: string }
        Returns: {
          alerts_resolved: number
          fee_written: boolean
        }[]
      }
      record_order_refund_cents: {
        Args: {
          p_amount_cents: number
          p_club_funded?: boolean
          p_kind?: string
          p_payment_intent_id: string
          p_refund_id: string
        }
        Returns: {
          fully_refunded: boolean
          make_whole_cents: number
          order_amount_cents: number
          order_id: string
          order_status: string
          order_type: string
          post_hoc_cents: number
        }[]
      }
      record_payout_run_finished: {
        Args: { p_detail?: string; p_ok: boolean; p_started_at: string }
        Returns: boolean
      }
      record_payout_run_started: {
        Args: Record<PropertyKey, never>
        Returns: string
      }
      record_refund_attempt: {
        Args: {
          p_attempt_id: string
          p_expected_version: number
          p_stripe_refund_id: string
        }
        Returns: {
          attempt_status: string
          attempt_version: number
          outcome: string
          stripe_refund_id: string
        }[]
      }
      record_signed_out_heartbeat: {
        Args: { p_device_id: string; p_show_id?: string }
        Returns: undefined
      }
      record_stripe_reconciliation_result: {
        Args: { p_result: Json }
        Returns: undefined
      }
      record_waitlist_push_delivery: {
        Args: {
          p_claim_token: string
          p_endpoint_hash: string
          p_event_id: string
        }
        Returns: boolean
      }
      record_waiver_acceptances: {
        Args: {
          p_dog_ids: string[]
          p_method?: string
          p_show_id: string
          p_signed_name?: string
          p_signer_person_id?: string
          p_waiver_version_ids: string[]
        }
        Returns: {
          acceptance_id: string
          dog_id: string
          waiver_version_id: string
        }[]
      }
      recorded_entry_handler_junior_flags: {
        Args: { p_entry_ids: string[] }
        Returns: {
          entry_id: string
          is_junior: boolean
        }[]
      }
      refresh_class_scoring_state: {
        Args: { p_class_id: string }
        Returns: undefined
      }
      refresh_class_scoring_state_authorized: {
        Args: { p_class_id: string }
        Returns: undefined
      }
      refund_attempt_next_status: {
        Args: { p_current: string; p_reported: string }
        Returns: string
      }
      refund_attempt_state: {
        Args: { p_attempt_no: number; p_request_id: string }
        Returns: {
          attempt_id: string
          attempt_status: string
          attempt_version: number
          request_kind: string
          request_reason: string
          stripe_payment_intent_id: string
          stripe_refund_id: string
        }[]
      }
      regenerate_judge_passcode: {
        Args: { p_person_id: string; p_show_id: string }
        Returns: string
      }
      regenerate_show_passcodes: {
        Args: { p_show_id: string }
        Returns: {
          admin: string
          exhibitor: string
          judge: string
          steward: string
        }[]
      }
      registry_identity_taken: {
        Args: { p_organization: string; p_registration_number: string }
        Returns: boolean
      }
      release_refused_auto_email_job: {
        Args: { p_attempt_id: string; p_job_id: string; p_retry_at: string }
        Returns: string
      }
      release_sms_proximity_send: {
        Args: { p_auth_user_id: string; p_entry_id: string }
        Returns: boolean
      }
      renew_waitlist_notification_claim: {
        Args: { p_claim_token: string; p_event_id: string }
        Returns: boolean
      }
      replace_judge_qualifications: {
        Args: { p_person_id: string; p_qualifications: Json }
        Returns: undefined
      }
      replace_role_permission_codes: {
        Args: { p_codes: string[]; p_role_id: string }
        Returns: string[]
      }
      replace_show_committee: {
        Args: { p_from_club?: boolean; p_members: Json; p_show_id: string }
        Returns: number
      }
      replication_changes_since: { Args: { p_watermarks: Json }; Returns: Json }
      replication_class_bundle: {
        Args: {
          p_excluded_show_ids?: string[]
          p_excluded_trial_ids?: string[]
          p_max_rows?: number
          p_mode: string
        }
        Returns: Json
      }
      report_refused_score: {
        Args: {
          p_entry_id: string
          p_failure_kind?: string
          p_fields: Json
          p_mutation_id: string
          p_reason?: string
        }
        Returns: string
      }
      report_show_day_problem: {
        Args: { p_kind: string; p_show_id?: string }
        Returns: string
      }
      request_access_request_email_dispatch: {
        Args: { p_base_url: string; p_secret: string }
        Returns: undefined
      }
      request_club_follow_alerts: {
        Args: { p_base_url: string; p_secret: string }
        Returns: undefined
      }
      request_entry_draw: {
        Args: {
          p_class_id: string
          p_dog_id: string
          p_exhibitor_id: string
          p_handler_id?: string
          p_handler_name?: string
          p_joined_via?: string
        }
        Returns: {
          class_id: string
          created_at: string
          dog_id: string
          draw_position: number | null
          draw_run_id: string | null
          exhibitor_id: string | null
          handler_id: string | null
          handler_name: string | null
          id: string
          joined_via: string
          show_id: string
          status: string
          waitlist_entry_id: string | null
        }
        SetofOptions: {
          from: "*"
          to: "entry_draw_requests"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      request_new_club: {
        Args: {
          p_club_name: string
          p_club_numbers: Json
          p_club_website?: string
          p_request_note?: string
        }
        Returns: Json
      }
      request_own_entry_class_change: {
        Args: {
          p_entry_id: string
          p_expected_version?: number
          p_reason: string
          p_target_class_id: string
        }
        Returns: number
      }
      request_registry_deadline_reminders: {
        Args: { p_base_url: string; p_secret: string }
        Returns: undefined
      }
      request_support_question_digest: {
        Args: { p_base_url: string; p_secret: string }
        Returns: undefined
      }
      request_trial_packet_generation: {
        Args: { p_base_url: string; p_secret: string }
        Returns: undefined
      }
      request_trial_packet_print_reminders: {
        Args: { p_base_url: string; p_kind: string; p_secret: string }
        Returns: undefined
      }
      require_cart_checkout_lease: {
        Args: { p_cart_id: string; p_lease_id: string }
        Returns: string
      }
      require_recent_reauth: {
        Args: { p_max_age_seconds?: number }
        Returns: undefined
      }
      resequence_class_waitlist: {
        Args: { p_class_ids: string[] }
        Returns: undefined
      }
      reserve_askq_query: {
        Args: { p_query: string }
        Returns: {
          allowed: boolean
          daily_limit: number
          log_id: string
          remaining: number
          resets_at: string
        }[]
      }
      reserve_card_page: {
        Args: { p_lines: Json; p_page_id: string; p_session_id?: string }
        Returns: Json
      }
      reserve_operator_support_query: {
        Args: Record<PropertyKey, never>
        Returns: {
          allowed: boolean
          daily_limit: number
          log_id: string
          remaining: number
          resets_at: string
        }[]
      }
      resolve_class_result_visibility: {
        Args: { p_class_id: string }
        Returns: {
          faults_visible: boolean
          placement_visible: boolean
          qualification_visible: boolean
          time_visible: boolean
        }[]
      }
      resolve_operator_alert: {
        Args: { p_alert_id: string }
        Returns: {
          created_at: string
          dedupe_key: string | null
          detail: Json | null
          email_attempts: number
          emailed_at: string | null
          id: string
          last_email_attempt_at: string | null
          last_reminder_attempt_at: string | null
          page_attempts: number
          page_detail: Json | null
          page_kind: string | null
          page_lease_token: string | null
          page_lease_until: string | null
          page_show_id: string | null
          page_state: string | null
          paged_at: string | null
          reminded_at: string | null
          reminder_attempts: number
          resolved_at: string | null
          resolved_by: string | null
          severity: string
          source: string
          title: string
          urgent: boolean
        }
        SetofOptions: {
          from: "*"
          to: "operator_alerts"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      resolve_refund_request_without_refund: {
        Args: {
          p_actor_auth_user_id: string
          p_note: string
          p_request_id: string
        }
        Returns: {
          outcome: string
          request_status: string
        }[]
      }
      resolve_settled_processing_fee_alerts: {
        Args: { p_note: string }
        Returns: number
      }
      restore_class: {
        Args: { p_class_id: string }
        Returns: {
          actual_end_time: string | null
          actual_start_time: string | null
          age_max: number | null
          age_min: number | null
          allow_waitlist: boolean | null
          breed_restrictions: string[] | null
          checked_in_count: number | null
          class_number: string | null
          competition_type: string | null
          created_at: string | null
          deleted_at: string | null
          deleted_by: string | null
          description: string | null
          display_order: number | null
          distraction_count: number | null
          dogs_ahead_notification_count: number | null
          element: string | null
          entry_fee: number | null
          estimated_duration: number | null
          handler_age_max: number | null
          handler_age_min: number | null
          has_blank: boolean | null
          height_max: number | null
          height_min: number | null
          hides_known: boolean | null
          id: string
          is_results_reviewed: boolean | null
          is_scoring_finalized: boolean | null
          judge_signed_off_at: string | null
          judge_signed_off_by: string | null
          judging_seconds_per_dog: number | null
          jump_heights: string[] | null
          level: string | null
          max_dogs_per_handler: number | null
          max_entries: number | null
          max_faults: number | null
          name: string
          num_areas: number | null
          num_hides: number | null
          qualifying_threshold: number | null
          reopened_after_closeout_at: string | null
          results_inputs_updated_at: string | null
          results_released_at: string | null
          results_released_by: string | null
          results_verified_at: string | null
          results_verified_by: string | null
          results_verified_fingerprint: string | null
          revised_expected_start: string | null
          ring: string | null
          ring_phase: string | null
          ring_phase_time: string | null
          scored_count: number | null
          scores_on_paper: boolean | null
          section: string | null
          start_time: string | null
          status: string | null
          status_before_close: string | null
          status_source: string
          time_limit_area2_seconds: number | null
          time_limit_area3_seconds: number | null
          time_limit_seconds: number | null
          time_limit_set_at: string | null
          timer_mode: string | null
          total_entries_count: number | null
          trial_id: string
          updated_at: string | null
          version: number
        }[]
        SetofOptions: {
          from: "*"
          to: "classes"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      restore_club: {
        Args: { p_club_id: string }
        Returns: {
          id: string
          name: string
        }[]
      }
      restore_dog: { Args: { p_dog_id: string }; Returns: Json }
      restore_entry: { Args: { p_entry_id: string }; Returns: undefined }
      restore_person: {
        Args: { p_person_id: string }
        Returns: {
          agreed_to_tos_at: string | null
          auth_user_id: string | null
          bio: string | null
          city: string | null
          country: string | null
          created_at: string | null
          created_by: string | null
          created_from_show_id: string | null
          deleted_at: string | null
          deleted_by: string | null
          email: string | null
          first_name: string
          id: string
          is_test_account: boolean
          judge_affiliation: string | null
          last_name: string
          license_key: string | null
          merged_into_id: string | null
          phone: string | null
          profile_image: string | null
          state: string | null
          status: string
          street_address: string | null
          updated_at: string | null
          version: number
          zip_code: string | null
        }[]
        SetofOptions: {
          from: "*"
          to: "people"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      restore_show: {
        Args: { p_show_id: string }
        Returns: {
          accent_color: string | null
          accept_cash_payments: boolean
          accept_check_payments: boolean
          accepts_day_of_entries: boolean
          address: string | null
          allow_class_changes_after_close: boolean
          allow_non_owner_handlers: boolean | null
          allow_same_day_move_ups: boolean
          allow_waitlist: boolean
          asca_sanction_status: string | null
          brand_color: string
          cc_secretary_on_exhibitor_emails: boolean
          city: string | null
          closed_at: string | null
          club_id: string
          confirmation_message: string | null
          cover_image_url: string | null
          created_at: string | null
          day_of_show_fee: number | null
          default_judge_day_capacity: number
          deleted_at: string | null
          deleted_by: string | null
          description: string | null
          draw_close_date: string | null
          draw_close_time: string | null
          draw_held_on: string | null
          draw_held_place: string | null
          draw_held_time: string | null
          early_discount_ends_on: string | null
          end_date: string
          entry_close_date: string | null
          entry_close_time: string
          entry_method: string
          entry_open_date: string | null
          entry_open_time: string
          experience_is_published: boolean
          experience_published_at: string | null
          experience_published_content: NonNullable<Json>
          experience_published_style: string | null
          first_public_at: string | null
          id: string
          is_nationals: boolean
          junior_handler_fee: number | null
          latitude: number | null
          license_key: string | null
          location: string | null
          logo_url: string | null
          longitude: number | null
          mail_in_auto_release: boolean
          mail_in_deadline: string | null
          mail_in_release_date: string | null
          mail_in_strategy: string | null
          mail_in_value: number | null
          max_entries_per_dog: number | null
          max_total_entries: number | null
          name: string
          online_entries_enabled: boolean
          organization: string
          own_premium_link: string | null
          photographer_contact: string | null
          pre_entry_fee: number | null
          premium_publish_version: number
          published_premium_at: string | null
          published_premium_fingerprint: string | null
          published_premium_path: string | null
          published_premium_url: string | null
          published_premium_version: number | null
          publishes_own_premium: boolean
          reopened_at: string | null
          results_released_at: string | null
          results_visible_to_all: boolean | null
          scents_by_level: string | null
          secretary_email: string | null
          spectators_policy: string | null
          start_date: string
          starting_armband_number: number
          state: string | null
          status: string | null
          style: string
          updated_at: string | null
          uses_device_scoring: boolean
          uses_paper_packet: boolean
          uses_volunteers: boolean
          venue_name: string | null
          venue_wifi_network: string | null
          venue_wifi_password: string | null
          version: number
          waitlist_auto_offer: boolean
          waitlist_close_date: string | null
          waitlist_close_time: string | null
          waitlist_limit: number | null
          waitlist_payment_deadline_hours: number
          withdrawal_cutoff_date: string | null
          withdrawal_policy_notes: string | null
          withdrawal_policy_text: string | null
          withdrawal_retention_type: string | null
          withdrawal_retention_value: number | null
          zip_code: string | null
        }[]
        SetofOptions: {
          from: "*"
          to: "shows"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      restore_trial: {
        Args: { p_trial_id: string }
        Returns: {
          id: string
          name: string
        }[]
      }
      retire_club_waiver: { Args: { p_waiver_id: string }; Returns: undefined }
      reverse_move_up_entry: {
        Args: { p_destination_entry_id: string }
        Returns: string
      }
      reverse_order_refund_cents: {
        Args: {
          p_amount_cents?: number
          p_kind?: string
          p_payment_intent_id: string
          p_refund_id: string
          p_terminal_state?: string
        }
        Returns: {
          make_whole_cents: number
          order_amount_cents: number
          order_id: string
          order_status: string
          post_hoc_cents: number
          reversed: boolean
        }[]
      }
      review_club_access_request: {
        Args: {
          p_club_name?: string
          p_decision: string
          p_delete_club?: boolean
          p_existing_club_id?: string
          p_request_id: string
          p_review_note?: string
        }
        Returns: string
      }
      revoke_calendar_feed_token: {
        Args: { p_show_id: string }
        Returns: boolean
      }
      revoke_club_admin: {
        Args: { p_club_id: string; p_person_id: string }
        Returns: undefined
      }
      revoke_club_secretary: {
        Args: { p_club_id: string; p_person_id: string }
        Returns: undefined
      }
      revoke_show_official: {
        Args: { p_person_id: string; p_role_name: string; p_show_id: string }
        Returns: undefined
      }
      ringside_claim_generation_current: {
        Args: Record<PropertyKey, never>
        Returns: boolean
      }
      ringside_complete_stale_class: {
        Args: { p_class_id: string; p_expected_entry_ids: string[] }
        Returns: Json
      }
      ringside_containment_rearm: { Args: { p_reason: string }; Returns: Json }
      ringside_containment_sample: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      ringside_replay_applied_version: {
        Args: { p_allowed_fields: Json; p_entry_id: string }
        Returns: number
      }
      ringside_update_class: {
        Args: { p_class_id: string; p_expected_version: number; p_fields: Json }
        Returns: number
      }
      ringside_update_entry: {
        Args: {
          p_client_saved_at?: string
          p_entry_id: string
          p_expected_version: number
          p_fields: Json
        }
        Returns: number
      }
      run_entry_draw: {
        Args: { p_expected_request_ids?: string[]; p_show_id: string }
        Returns: Json
      }
      run_system_health_check_now: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      sample_app_presence: { Args: Record<PropertyKey, never>; Returns: number }
      save_club_waiver: {
        Args: {
          p_base_version_id?: string
          p_body: string
          p_club_id: string
          p_title: string
          p_waiver_id: string
        }
        Returns: Json
      }
      seed_demo_assert_date_coherence: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      seed_demo_assert_no_paid_strays: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      seed_demo_restore_show_day_fixture: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      seed_demo_retire_stale_fixture_shows: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      seed_demo_show_day_fixture_today: {
        Args: Record<PropertyKey, never>
        Returns: string
      }
      self_checkin_entry: {
        Args: {
          p_entry_id: string
          p_expected_pull_source?: string
          p_expected_status?: string
          p_expected_version?: number
          p_new_status: string
        }
        Returns: number
      }
      send_waitlist_offer_message: {
        Args: { p_payment_link_url?: string; p_waitlist_entry_id: string }
        Returns: string
      }
      send_waitlist_offer_message_internal: {
        Args: {
          p_payment_link_url?: string
          p_sender_auth_user_id: string
          p_waitlist_entry_id: string
        }
        Returns: string
      }
      send_waitlist_withdrawal_message_internal: {
        Args: { p_sender_auth_user_id: string; p_waitlist_entry_id: string }
        Returns: string
      }
      set_class_judge: {
        Args: { p_class_id: string; p_person_id: string }
        Returns: Json
      }
      set_class_tie_order: {
        Args: {
          p_class_id: string
          p_entry_ids: string[]
          p_expected_ids?: string[]
        }
        Returns: number
      }
      set_club_authorization: {
        Args: { p_authorized: boolean; p_club_id: string }
        Returns: undefined
      }
      set_club_follow_enabled: {
        Args: { p_club_id: string; p_enabled: boolean }
        Returns: boolean
      }
      set_entry_refund_decision: {
        Args: { p_decision: string; p_entry_id: string; p_reason: string }
        Returns: undefined
      }
      set_judge_affiliation: {
        Args: { p_affiliation: string; p_person_id: string; p_show_id: string }
        Returns: undefined
      }
      set_judge_day_capacity: {
        Args: {
          p_capacity: number
          p_date: string
          p_judge_id: string
          p_show_id: string
        }
        Returns: number
      }
      set_my_judge_numbers: { Args: { p_numbers: Json }; Returns: number }
      set_my_notification_preferences: {
        Args: {
          p_lead_dogs?: number
          p_push_enabled?: boolean
          p_sms_enabled?: boolean
          p_upcoming_runs?: boolean
        }
        Returns: boolean
      }
      set_own_premium: {
        Args: {
          p_link?: string
          p_public_url?: string
          p_show_id: string
          p_storage_path?: string
        }
        Returns: undefined
      }
      set_show_exhibitor_note: {
        Args: { p_note: string; p_show_id: string }
        Returns: string
      }
      set_show_official_mailing_address: {
        Args: {
          p_address: string
          p_person_id: string
          p_role_name: string
          p_show_id: string
        }
        Returns: undefined
      }
      set_show_online_entries: {
        Args: { p_enabled: boolean; p_show_id: string }
        Returns: number
      }
      set_show_waivers: {
        Args: { p_show_id: string; p_waiver_ids: string[] }
        Returns: number
      }
      settle_refund_attempt: {
        Args: {
          p_attempt_id: string
          p_expected_version: number
          p_failure_reason?: string
          p_status: string
        }
        Returns: {
          attempt_status: string
          attempt_version: number
          live_attempts: number
          outcome: string
          request_id: string
          request_status: string
        }[]
      }
      show_activity_timeline: {
        Args: { p_limit?: number; p_show_id: string }
        Returns: {
          actor_name: string
          class_id: string
          class_name: string
          detail: Json
          dog_name: string
          entry_id: string
          kind: string
          occurred_at: string
          trial_id: string
        }[]
      }
      show_dogs_limited_view: {
        Args: { p_limit?: number; p_offset?: number; p_show_id: string }
        Returns: {
          armband: string
          breed: string
          call_name: string
          check_in_status: string
          class_id: string
          class_name: string
          handler_name: string
          run_claim_state: string
          run_position: number
          trial_date: string
          trial_name: string
        }[]
      }
      show_draw_period_ended: { Args: { p_show_id: string }; Returns: boolean }
      show_entry_phase: { Args: { p_show_id: string }; Returns: string }
      show_entry_total_reached: {
        Args: {
          p_count_holds?: boolean
          p_exclude_auth_user_id?: string
          p_show_id: string
        }
        Returns: boolean
      }
      show_entry_total_remaining: {
        Args: {
          p_count_holds?: boolean
          p_exclude_auth_user_id?: string
          p_show_id: string
        }
        Returns: number
      }
      show_live_entry_person_ids: {
        Args: { p_show_id: string }
        Returns: string[]
      }
      show_person_has_live_entry: {
        Args: { p_person_id: string; p_show_id: string }
        Returns: boolean
      }
      show_publish_blockers: { Args: { p_show_id: string }; Returns: Json }
      show_waitlist_state: { Args: { p_show_id: string }; Returns: string }
      shows_card_entries_paused: {
        Args: { p_show_ids: string[] }
        Returns: string[]
      }
      sign_in_email_drift: { Args: Record<PropertyKey, never>; Returns: Json }
      soft_delete_class: {
        Args: { p_class_id: string; p_override?: boolean; p_reason?: string }
        Returns: undefined
      }
      soft_delete_club: {
        Args: { p_club_id: string }
        Returns: {
          id: string
          name: string
        }[]
      }
      soft_delete_dog: { Args: { p_dog_id: string }; Returns: undefined }
      soft_delete_entry: {
        Args: { p_entry_id: string; p_override?: boolean }
        Returns: number
      }
      soft_delete_person: {
        Args: { p_person_id: string }
        Returns: {
          agreed_to_tos_at: string | null
          auth_user_id: string | null
          bio: string | null
          city: string | null
          country: string | null
          created_at: string | null
          created_by: string | null
          created_from_show_id: string | null
          deleted_at: string | null
          deleted_by: string | null
          email: string | null
          first_name: string
          id: string
          is_test_account: boolean
          judge_affiliation: string | null
          last_name: string
          license_key: string | null
          merged_into_id: string | null
          phone: string | null
          profile_image: string | null
          state: string | null
          status: string
          street_address: string | null
          updated_at: string | null
          version: number
          zip_code: string | null
        }[]
        SetofOptions: {
          from: "*"
          to: "people"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      soft_delete_show: {
        Args: { p_override?: boolean; p_reason?: string; p_show_id: string }
        Returns: undefined
      }
      soft_delete_trial: {
        Args: { p_override?: boolean; p_reason?: string; p_trial_id: string }
        Returns: {
          id: string
          name: string
        }[]
      }
      spot_holding_entry_statuses: {
        Args: Record<PropertyKey, never>
        Returns: string[]
      }
      stamp_show_refund_entries: {
        Args: { p_entry_ids: string[]; p_notes: string }
        Returns: number
      }
      stripe_fee_backfill_candidates: {
        Args: { p_limit: number; p_since: string }
        Returns: {
          created_at: string
          order_id: string
          stripe_checkout_session_id: string
          stripe_payment_intent_id: string
        }[]
      }
      stripe_reconciliation_last_result: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      submit_club_membership_request: {
        Args: { p_club_id: string; p_requester_note?: string }
        Returns: string
      }
      submit_role_request: {
        Args: {
          p_club_id?: string
          p_requested_role: string
          p_requested_scope?: string
          p_requester_note?: string
          p_show_id?: string
        }
        Returns: string
      }
      submit_show_entries: {
        Args: {
          p_entries: Json
          p_payment?: Json
          p_payment_method: string
          p_registration_id: string
          p_show_id: string
          p_submission_id: string
        }
        Returns: Json
      }
      submit_signup_role_requests: {
        Args: { p_intended_roles: Json }
        Returns: undefined
      }
      substitute_judge_email_one_step: {
        Args: { p_class_id: string }
        Returns: boolean
      }
      substitute_judge_email_recipients: {
        Args: { p_class_id: string; p_show_id: string }
        Returns: {
          person_id: string
        }[]
      }
      substitute_judge_email_show: {
        Args: { p_class_id: string }
        Returns: string
      }
      substitute_judge_email_target: {
        Args: { p_class_id: string; p_show_id: string }
        Returns: string
      }
      support_triage_send_operator_reply: {
        Args: {
          p_body: string
          p_expected_last_message_id: string
          p_sender_id: string
          p_ticket_id: string
        }
        Returns: boolean
      }
      system_health_probe:
        | { Args: Record<PropertyKey, never>; Returns: Json }
        | { Args: { p_include_expensive: boolean }; Returns: Json }
      test_as_anon: { Args: Record<PropertyKey, never>; Returns: undefined }
      test_as_user: { Args: { user_id: string }; Returns: undefined }
      test_reset: { Args: Record<PropertyKey, never>; Returns: undefined }
      trial_entry_total_reached: {
        Args: {
          p_count_holds?: boolean
          p_exclude_auth_user_id?: string
          p_trial_id: string
        }
        Returns: boolean
      }
      trial_entry_total_remaining: {
        Args: {
          p_count_holds?: boolean
          p_exclude_auth_user_id?: string
          p_trial_id: string
        }
        Returns: number
      }
      trial_secretary_show_ids: {
        Args: Record<PropertyKey, never>
        Returns: string[]
      }
      trials_visible_show_ids: {
        Args: Record<PropertyKey, never>
        Returns: string[]
      }
      tv_board_entries: {
        Args: { p_class_ids: string[]; p_show_id: string }
        Returns: {
          armband: string
          class_id: string
          dog_call_name: string
          dog_image_url: string
          dog_name: string
          handler: string
          id: string
          is_in_ring: boolean
          is_scored: boolean
          run_order: number
        }[]
      }
      tv_class_entry_counts: {
        Args: { p_class_ids: string[]; p_show_id: string }
        Returns: {
          class_id: string
          entry_count: number
          scored_count: number
        }[]
      }
      undo_entry_draw: {
        Args: { p_reason: string; p_show_id: string }
        Returns: Json
      }
      unfollow_club: { Args: { p_club_id: string }; Returns: boolean }
      unfollow_club_by_token: { Args: { p_token: string }; Returns: boolean }
      unpublish_premium: { Args: { p_show_id: string }; Returns: undefined }
      update_entry_handler: {
        Args: { p_entry_id: string; p_handler: string }
        Returns: undefined
      }
      update_entry_handler_for_entry_management: {
        Args: {
          p_clear_handler_id?: boolean
          p_entry_id: string
          p_expected_handler?: string
          p_expected_handler_id?: string
          p_handler: string
          p_handler_id?: string
        }
        Returns: number
      }
      update_own_entry_jump_height: {
        Args: {
          p_entry_id: string
          p_expected_version: number
          p_jump_height: string
        }
        Returns: number
      }
      update_person_details: {
        Args: {
          p_people?: Json
          p_person_id: string
          p_private?: Json
          p_require_unlinked?: boolean
        }
        Returns: Json
      }
      update_person_details_versioned: {
        Args: {
          p_expected_version: number
          p_people?: Json
          p_person_id: string
          p_private?: Json
        }
        Returns: number
      }
      update_role_with_permissions: {
        Args: {
          p_description?: string
          p_permission_codes?: string[]
          p_role_id: string
          p_set_description?: boolean
        }
        Returns: Json
      }
      update_show_style: {
        Args: { p_show_id: string; p_style: string }
        Returns: number
      }
      upsert_ringside_session: {
        Args: {
          p_favorited_armbands?: string[]
          p_passcode_or_null: string
          p_route?: string
          p_subscription_endpoint: string
        }
        Returns: {
          role: string
          show_id: string
        }[]
      }
      user_has_permission: {
        Args: {
          permission_name: string
          scope_id?: string
          scope_type?: string
          user_id: string
        }
        Returns: boolean
      }
      validate_passcode: {
        Args: { p_code: string }
        Returns: {
          passcode_generation: string
          person_id: string
          role: string
          show_id: string
        }[]
      }
      volunteer_offer_status: { Args: { p_show_id: string }; Returns: string }
      volunteer_show_id: { Args: { vol_id: string }; Returns: string }
      waitlist_class_trial_has_passed: {
        Args: { p_class_id: string }
        Returns: boolean
      }
      waitlist_offer_to_refill: {
        Args: { p_class_id: string; p_offered_at: string }
        Returns: string
      }
      waitlist_visible_class_ids: {
        Args: Record<PropertyKey, never>
        Returns: string[]
      }
      withdraw_entry_draw_request: {
        Args: { p_request_id: string }
        Returns: {
          class_id: string
          created_at: string
          dog_id: string
          draw_position: number | null
          draw_run_id: string | null
          exhibitor_id: string | null
          handler_id: string | null
          handler_name: string | null
          id: string
          joined_via: string
          show_id: string
          status: string
          waitlist_entry_id: string | null
        }
        SetofOptions: {
          from: "*"
          to: "entry_draw_requests"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      withdraw_own_entry: {
        Args: {
          p_entry_id: string
          p_expected_version: number
          p_fields: Json
          p_kind?: string
          p_reason?: string
        }
        Returns: number
      }
      withdraw_result_submission: {
        Args: { p_reason: string; p_submission_id: string }
        Returns: undefined
      }
      withdraw_volunteer_offer: {
        Args: { p_show_id: string }
        Returns: boolean
      }
      withdraw_waitlist_offer_internal: {
        Args: { p_actor_auth_user_id: string; p_waitlist_entry_id: string }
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
  storage: {
    Tables: {
      bucket_lifecycle_states: {
        Row: {
          bucket_id: string
          claim_id: string | null
          claim_until: string | null
          continuation: Json | null
          failure_count: number
          generation: string | null
          last_completed_at: string | null
          last_error: Json | null
          last_result: Json | null
          last_started_at: string | null
          last_success_at: string | null
          next_run_at: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          bucket_id: string
          claim_id?: string | null
          claim_until?: string | null
          continuation?: Json | null
          failure_count?: number
          generation?: string | null
          last_completed_at?: string | null
          last_error?: Json | null
          last_result?: Json | null
          last_started_at?: string | null
          last_success_at?: string | null
          next_run_at?: string | null
          updated_at?: string
        }
        Update: {
          bucket_id?: string
          claim_id?: string | null
          claim_until?: string | null
          continuation?: Json | null
          failure_count?: number
          generation?: string | null
          last_completed_at?: string | null
          last_error?: Json | null
          last_result?: Json | null
          last_started_at?: string | null
          last_success_at?: string | null
          next_run_at?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "bucket_lifecycle_states_bucket_id_fkey"
            columns: ["bucket_id"]
            isOneToOne: true
            referencedRelation: "buckets"
            referencedColumns: ["id"]
          },
        ]
      }
      buckets: {
        Row: {
          allowed_mime_types: string[] | null
          avif_autodetection: boolean | null
          created_at: string | null
          file_size_limit: number | null
          id: string
          lifecycle_configuration: Json | null
          lifecycle_configuration_generation: string | null
          name: string
          owner: string | null
          owner_id: string | null
          public: boolean | null
          type: Database["storage"]["Enums"]["buckettype"]
          updated_at: string | null
          versioning_status: string
        }
        ComputedFields: never
        Insert: {
          allowed_mime_types?: string[] | null
          avif_autodetection?: boolean | null
          created_at?: string | null
          file_size_limit?: number | null
          id: string
          lifecycle_configuration?: Json | null
          lifecycle_configuration_generation?: string | null
          name: string
          owner?: string | null
          owner_id?: string | null
          public?: boolean | null
          type?: Database["storage"]["Enums"]["buckettype"]
          updated_at?: string | null
          versioning_status?: string
        }
        Update: {
          allowed_mime_types?: string[] | null
          avif_autodetection?: boolean | null
          created_at?: string | null
          file_size_limit?: number | null
          id?: string
          lifecycle_configuration?: Json | null
          lifecycle_configuration_generation?: string | null
          name?: string
          owner?: string | null
          owner_id?: string | null
          public?: boolean | null
          type?: Database["storage"]["Enums"]["buckettype"]
          updated_at?: string | null
          versioning_status?: string
        }
        Relationships: []
      }
      buckets_analytics: {
        Row: {
          created_at: string
          deleted_at: string | null
          format: string
          id: string
          name: string
          type: Database["storage"]["Enums"]["buckettype"]
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          deleted_at?: string | null
          format?: string
          id?: string
          name: string
          type?: Database["storage"]["Enums"]["buckettype"]
          updated_at?: string
        }
        Update: {
          created_at?: string
          deleted_at?: string | null
          format?: string
          id?: string
          name?: string
          type?: Database["storage"]["Enums"]["buckettype"]
          updated_at?: string
        }
        Relationships: []
      }
      buckets_vectors: {
        Row: {
          created_at: string
          id: string
          type: Database["storage"]["Enums"]["buckettype"]
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id: string
          type?: Database["storage"]["Enums"]["buckettype"]
          updated_at?: string
        }
        Update: {
          created_at?: string
          id?: string
          type?: Database["storage"]["Enums"]["buckettype"]
          updated_at?: string
        }
        Relationships: []
      }
      lifecycle_abandoned_artifacts: {
        Row: {
          attempted_at: string
          bucket_id: string
          key: string
          name: string
          version: string | null
        }
        ComputedFields: never
        Insert: {
          attempted_at?: string
          bucket_id: string
          key: string
          name: string
          version?: string | null
        }
        Update: {
          attempted_at?: string
          bucket_id?: string
          key?: string
          name?: string
          version?: string | null
        }
        Relationships: []
      }
      migrations: {
        Row: {
          executed_at: string | null
          hash: string
          id: number
          name: string
        }
        ComputedFields: never
        Insert: {
          executed_at?: string | null
          hash: string
          id: number
          name: string
        }
        Update: {
          executed_at?: string | null
          hash?: string
          id?: number
          name?: string
        }
        Relationships: []
      }
      objects: {
        Row: {
          archived_at: string | null
          bucket_id: string | null
          created_at: string | null
          id: string
          is_delete_marker: boolean
          is_versioned: boolean
          last_accessed_at: string | null
          metadata: Json | null
          name: string | null
          owner: string | null
          owner_id: string | null
          path_tokens: string[] | null
          updated_at: string | null
          user_metadata: Json | null
          version: string | null
        }
        ComputedFields: never
        Insert: {
          archived_at?: string | null
          bucket_id?: string | null
          created_at?: string | null
          id?: string
          is_delete_marker?: boolean
          is_versioned?: boolean
          last_accessed_at?: string | null
          metadata?: Json | null
          name?: string | null
          owner?: string | null
          owner_id?: string | null
          path_tokens?: never
          updated_at?: string | null
          user_metadata?: Json | null
          version?: string | null
        }
        Update: {
          archived_at?: string | null
          bucket_id?: string | null
          created_at?: string | null
          id?: string
          is_delete_marker?: boolean
          is_versioned?: boolean
          last_accessed_at?: string | null
          metadata?: Json | null
          name?: string | null
          owner?: string | null
          owner_id?: string | null
          path_tokens?: never
          updated_at?: string | null
          user_metadata?: Json | null
          version?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "objects_bucketId_fkey"
            columns: ["bucket_id"]
            isOneToOne: false
            referencedRelation: "buckets"
            referencedColumns: ["id"]
          },
        ]
      }
      s3_multipart_uploads: {
        Row: {
          bucket_id: string
          created_at: string
          id: string
          in_progress_size: number
          key: string
          metadata: Json | null
          owner_id: string | null
          upload_signature: string
          user_metadata: Json | null
          version: string
        }
        ComputedFields: never
        Insert: {
          bucket_id: string
          created_at?: string
          id: string
          in_progress_size?: number
          key: string
          metadata?: Json | null
          owner_id?: string | null
          upload_signature: string
          user_metadata?: Json | null
          version: string
        }
        Update: {
          bucket_id?: string
          created_at?: string
          id?: string
          in_progress_size?: number
          key?: string
          metadata?: Json | null
          owner_id?: string | null
          upload_signature?: string
          user_metadata?: Json | null
          version?: string
        }
        Relationships: [
          {
            foreignKeyName: "s3_multipart_uploads_bucket_id_fkey"
            columns: ["bucket_id"]
            isOneToOne: false
            referencedRelation: "buckets"
            referencedColumns: ["id"]
          },
        ]
      }
      s3_multipart_uploads_parts: {
        Row: {
          bucket_id: string
          created_at: string
          etag: string
          id: string
          key: string
          owner_id: string | null
          part_number: number
          size: number
          upload_id: string
          version: string
        }
        ComputedFields: never
        Insert: {
          bucket_id: string
          created_at?: string
          etag: string
          id?: string
          key: string
          owner_id?: string | null
          part_number: number
          size?: number
          upload_id: string
          version: string
        }
        Update: {
          bucket_id?: string
          created_at?: string
          etag?: string
          id?: string
          key?: string
          owner_id?: string | null
          part_number?: number
          size?: number
          upload_id?: string
          version?: string
        }
        Relationships: [
          {
            foreignKeyName: "s3_multipart_uploads_parts_bucket_id_fkey"
            columns: ["bucket_id"]
            isOneToOne: false
            referencedRelation: "buckets"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "s3_multipart_uploads_parts_upload_id_fkey"
            columns: ["upload_id"]
            isOneToOne: false
            referencedRelation: "s3_multipart_uploads"
            referencedColumns: ["id"]
          },
        ]
      }
      vector_indexes: {
        Row: {
          bucket_id: string
          created_at: string
          data_type: string
          dimension: number
          distance_metric: string
          id: string
          metadata_configuration: Json | null
          name: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          bucket_id: string
          created_at?: string
          data_type: string
          dimension: number
          distance_metric: string
          id?: string
          metadata_configuration?: Json | null
          name: string
          updated_at?: string
        }
        Update: {
          bucket_id?: string
          created_at?: string
          data_type?: string
          dimension?: number
          distance_metric?: string
          id?: string
          metadata_configuration?: Json | null
          name?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "vector_indexes_bucket_id_fkey"
            columns: ["bucket_id"]
            isOneToOne: false
            referencedRelation: "buckets_vectors"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      allow_any_operation: {
        Args: { expected_operations: string[] }
        Returns: boolean
      }
      allow_only_operation: {
        Args: { expected_operation: string }
        Returns: boolean
      }
      can_insert_object: {
        Args: { bucketid: string; metadata: Json; name: string; owner: string }
        Returns: undefined
      }
      delete_lifecycle_objects: {
        Args: { object_ids: string[] }
        Returns: {
          id: string
          is_delete_marker: boolean
          metadata: Json
        }[]
      }
      extension: { Args: { name: string }; Returns: string }
      filename: { Args: { name: string }; Returns: string }
      foldername: { Args: { name: string }; Returns: string[] }
      get_common_prefix: {
        Args: { p_delimiter: string; p_key: string; p_prefix: string }
        Returns: string
      }
      get_size_by_bucket: {
        Args: { delete_markers?: string; noncurrent_versions?: string }
        Returns: {
          bucket_id: string
          size: number
        }[]
      }
      list_multipart_uploads_with_delimiter: {
        Args: {
          bucket_id: string
          delimiter_param: string
          max_keys?: number
          next_key_token?: string
          next_upload_token?: string
          prefix_param: string
          raw_prefix_param?: string
        }
        Returns: {
          created_at: string
          id: string
          key: string
        }[]
      }
      list_objects_with_delimiter: {
        Args: {
          _bucket_id: string
          delete_markers?: string
          delimiter_param: string
          max_keys?: number
          next_token?: string
          next_token_archived_at?: string
          next_token_version?: string
          noncurrent_versions?: string
          prefix_param: string
          sort_order?: string
          start_after?: string
        }
        Returns: {
          archived_at: string
          created_at: string
          id: string
          is_delete_marker: boolean
          is_versioned: boolean
          last_accessed_at: string
          metadata: Json
          name: string
          updated_at: string
          version: string
        }[]
      }
      operation: { Args: Record<PropertyKey, never>; Returns: string }
      reconcile_lifecycle_state: {
        Args: { policy_changed: boolean; target_bucket_id: string }
        Returns: undefined
      }
      search: {
        Args: {
          bucketname: string
          delete_markers?: string
          levels?: number
          limits?: number
          noncurrent_versions?: string
          offsets?: number
          prefix: string
          search?: string
          sortcolumn?: string
          sortorder?: string
        }
        Returns: {
          archived_at: string
          created_at: string
          id: string
          is_delete_marker: boolean
          is_versioned: boolean
          last_accessed_at: string
          metadata: Json
          name: string
          updated_at: string
          version: string
        }[]
      }
      search_by_timestamp: {
        Args: {
          delete_markers?: string
          noncurrent_versions?: string
          p_bucket_id: string
          p_level: number
          p_limit: number
          p_prefix: string
          p_sort_column: string
          p_sort_column_after: string
          p_sort_order: string
          p_start_after: string
          p_start_after_version?: string
        }
        Returns: {
          archived_at: string
          created_at: string
          id: string
          is_delete_marker: boolean
          is_versioned: boolean
          key: string
          last_accessed_at: string
          metadata: Json
          name: string
          updated_at: string
          version: string
        }[]
      }
      search_v2: {
        Args: {
          bucket_name: string
          delete_markers?: string
          levels?: number
          limits?: number
          noncurrent_versions?: string
          prefix: string
          sort_column?: string
          sort_column_after?: string
          sort_order?: string
          start_after?: string
          start_after_archived_at?: string
          start_after_is_continuation?: boolean
          start_after_version?: string
        }
        Returns: {
          archived_at: string
          created_at: string
          id: string
          is_delete_marker: boolean
          is_versioned: boolean
          key: string
          last_accessed_at: string
          metadata: Json
          name: string
          updated_at: string
          version: string
        }[]
      }
    }
    Enums: {
      buckettype: "STANDARD" | "ANALYTICS" | "VECTOR"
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
  storage: {
    Enums: {
      buckettype: ["STANDARD", "ANALYTICS", "VECTOR"],
    },
  },
} as const
