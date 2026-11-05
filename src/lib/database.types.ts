/**
 * Hand-maintained until the Supabase project exists, at which point replace with:
 *   npx supabase gen types typescript --project-id <ref> > src/lib/database.types.ts
 *
 * Only the tables Phase 1 actually touches are typed out. The mirror tables
 * (up_*) land in Phase 3 with the sync worker.
 */

export type AppRole = 'owner' | 'manager' | 'team_lead' | 'team_member' | 'bidder' | 'bidding_only'
export type AssignmentTarget = 'room' | 'job'
export type DraftStatus = 'draft' | 'in_review' | 'submitted' | 'discarded'

export type AppUser = {
  /** Server-derived inbox scope; never stored or accepted from form data. */
  biddingChatAccess?: boolean
  id: string
  email: string
  full_name: string | null
  avatar_url: string | null
  role: AppRole
  is_active: boolean
  upwork_user_id: string | null
  created_at: string
  updated_at: string
}

export type UpworkConnection = {
  user_id: string
  upwork_user_id: string
  upwork_user_name: string | null
  org_uid: string
  org_name: string | null
  org_role: string | null
  access_token_ct: string
  access_token_iv: string
  access_token_tag: string
  refresh_token_ct: string
  refresh_token_iv: string
  refresh_token_tag: string
  key_version: number
  scopes: string[]
  refreshed_at: string | null
  last_used_at: string | null
  revoked_at: string | null
  connect_error: string | null
  access_token_expires_at: string | null
  refresh_after: string | null
  consecutive_failures: number
  circuit_open_until: string | null
  created_at: string
  updated_at: string
}

export type UpworkHealth = {
  requests_today: number
  connections_active: number
  connections_circuit_open: number
  connections_needing_refresh: number
  throttled_today: number
  errors_today: number
}

export type ConnectionStatus = {
  user_id: string
  email: string
  full_name: string | null
  role: AppRole
  is_active: boolean
  is_connected: boolean
  upwork_user_name: string | null
  org_name: string | null
  refreshed_at: string | null
  last_used_at: string | null
  connect_error: string | null
}

export type ActivityLog = {
  id: number
  actor_id: string | null
  action: string
  target_type: string | null
  target_id: string | null
  payload: Record<string, unknown>
  succeeded: boolean | null
  error: string | null
  created_at: string
}

// supabase-js requires the Relationships key on every table entry; without it
// the generated Insert/Update argument types collapse to `never`.
export type UpRoom = {
  room_id: string
  org_uid: string
  room_name: string | null
  topic: string | null
  room_type: string | null
  num_users: number | null
  num_unread: number
  is_favorite: boolean
  latest_story_id: string | null
  latest_story_at: string | null
  latest_snippet: string | null
  created_at_upwork: string | null
  last_visited_at: string | null
  contract_id: string | null
  contract_status: string | null
  contract_status_inferred?: boolean
  fetched_at: string
}

export type UpMessage = {
  story_id: string
  room_id: string
  author_id: string | null
  author_name: string | null
  is_outbound: boolean
  direction: 'outbound' | 'inbound' | 'unknown'
  direction_source: string | null
  action_verb: string | null
  is_system: boolean
  body: string | null
  attachments: unknown[]
  mention_targets?: import('./client-mentions').ClientMention[]
  sent_at: string | null
  edited_at: string | null
  fetched_at: string
}

export type Assignment = {
  lead_id: string | null
  project_contract_id?: string | null
  id: string
  target_type: AssignmentTarget
  target_id: string
  assigned_to: string
  assigned_by: string | null
  note: string | null
  created_at: string
}

export type InternalNote = {
  id: string
  target_type: AssignmentTarget
  target_id: string
  author_id: string
  body: string
  created_at: string
  updated_at: string
}

export type UpworkProfileView = {
  id: string
  label: string
  upwork_user_name: string | null
  org_name: string | null
  org_role: string | null
  send_requires_approval: boolean
  is_active: boolean
  connect_error: string | null
  last_used_at: string | null
  refreshed_at: string | null
  room_count: number
  member_count: number
}

export type ProfileGrant = {
  profile_id: string
  user_id: string
  can_send: boolean
  granted_by: string | null
  created_at: string
}

export type RoomGrant = {
  room_id: string
  user_id: string
  profile_id: string
  can_send: boolean
  granted_by: string | null
  created_at: string
}

export type RoomProfile = {
  room_id: string
  profile_id: string
  first_seen_at: string
  last_seen_at: string
}

/**
 * Portal-derived reply state (0019). Outlives up_messages deliberately: it holds
 * a timestamp and an attribution label the portal worked out, not a copy of an
 * Upwork response, so keeping it does not extend their 24h caching window.
 */
export type RoomReplyState = {
  room_id: string
  awaiting_since: string | null
  attribution: string | null
  last_outbound_at: string | null
  message_count: number
  all_unknown: boolean
  observed_at: string
  /** Stamped every attribution attempt, so the backfill queue rotates. */
  attribution_pass_at: string | null
  /** The awaiting_since a "no reply needed" was granted for; see 0023. */
  waived_for: string | null
  waived_by: string | null
  waived_at: string | null
}

/** A dated intention to message a client again (0026). */
export type RoomFollowup = {
  id: number
  room_id: string
  due_at: string
  for_user: string
  note: string | null
  created_by: string | null
  created_at: string
  done_at: string | null
  done_by: string | null
}

/** v_followups — a follow-up with its conversation named. */
export type FollowupView = {
  id: number
  room_id: string
  room_name: string | null
  topic: string | null
  due_at: string
  for_user: string
  for_name: string | null
  note: string | null
  created_by: string | null
  created_at: string
  done_at: string | null
  is_due: boolean | null
}

/** A conversation that ended a working day unanswered (0030). */
export type ReplyMissStatus = 'pending' | 'confirmed' | 'dismissed'

export type ReplyMiss = {
  id: number
  miss_date: string
  room_id: string
  room_name: string | null
  employee_id: string
  employee_name: string
  awaiting_since: string
  waited_seconds: number
  attribution: string | null
  attribution_certain: boolean
  status: ReplyMissStatus
  reviewed_by: string | null
  reviewed_at: string | null
  review_note: string | null
  exported_at: string | null
  created_at: string
}

export type OutboundDraftStatus = 'pending' | 'approved' | 'declined' | 'withdrawn'

export type OutboundDraft = {
  attachments?: import('./draft-attachments').DraftAttachment[]
  id: string
  room_id: string
  author_id: string
  owner_id: string
  body: string
  status: OutboundDraftStatus
  note: string | null
  decline_reason: string | null
  decided_by: string | null
  decided_at: string | null
  sent_at: string | null
  error: string | null
  created_at: string
  updated_at: string
}

export type UpContract = {
  contract_id: string
  org_uid: string
  title: string | null
  client_name: string | null
  status: string | null
  contract_type: string | null
  contract_kind: string | null
  hourly_rate: number | null
  weekly_hours_limit: number | null
  weekly_charge_amount: number | null
  currency: string | null
  started_at: string | null
  ended_at: string | null
  fetched_at: string
}

export type RoomContractView = {
  room_id: string
  contract_id: string
  title: string | null
  client_name: string | null
  status: string | null
  contract_type: string | null
  contract_kind: string | null
  hourly_rate: number | null
  weekly_hours_limit: number | null
  weekly_charge_amount: number | null
  currency: string | null
}

export type ProfileContractCapacityView = {
  profile_id: string
  profile_label: string
  active_contracts: number
  paused_contracts: number
  active_hourly_contracts: number
  hourly_contracts_with_limit: number
  weekly_hours_available: number
  last_week_start: string | null
  last_week_days_synced: number
  last_week_complete: boolean
  last_week_hours: number | null
  last_week_fetched_at: string | null
}

export type ProfileWeeklyHoursDay = {
  contract_hours?: Record<string, number> | null
  profile_id: string
  work_date: string
  week_start: string
  hours_worked: number | null
  report_rows: number
  source_total_count: number
  is_complete: boolean
  fetched_at: string
}

export type ProfilePerformanceSnapshot = {
  id: number
  profile_id: string
  captured_on: string
  jss: number | null
  public_rating: number | null
  public_review_count: number | null
  lifetime_hours: number | null
  talent_badge: string | null
  total_earnings_label: string | null
  total_feedback: number | null
  total_fixed_jobs: number | null
  total_hourly_jobs: number | null
  total_jobs: number | null
  active_hourly_contracts: number | null
  committed_hours_per_week: number | null
  availability_label: string | null
  captured_by: string | null
  api_refreshed_at: string | null
  manual_updated_at: string | null
  created_at: string
  updated_at: string
}

export type ProfileFeedbackEntry = {
  id: number
  profile_id: string
  client_name: string | null
  contract_title: string
  rating: number
  feedback_text: string | null
  ended_on: string | null
  recorded_by: string | null
  created_at: string
}

export type RoomParticipant = {
  room_id: string
  user_id: string
  full_name: string | null
  email: string
  role: AppRole
  can_send: boolean
  profile_id: string
  profile_label: string
  last_seen_at: string
}

export type RoomProfileView = {
  room_id: string
  profile_id: string
  profile_label: string
  org_role: string | null
  last_seen_at: string
  /** Read before offering a Send button, so the gate is announced not discovered. */
  send_requires_approval: boolean
}

/**
 * Per-room reply state from v_room_wait (0017). Severity is not stored: the
 * ramp discounts overnight IST hours, which is computed in src/lib/wait.ts.
 */
/** Where the sync has stopped working (0022). Staff only. */
export type SyncGaps = {
  profiles_broken: number
  rooms_unreachable: number
  broken_labels: string[]
}

export type RoomWaitView = {
  room_id: string
  last_inbound_at: string | null
  last_outbound_at: string | null
  message_count: number
  awaiting_reply: boolean | null
  waiting_since: string | null
  /** direction_source of the unanswered message; 'alternation' means it is a guess. */
  waiting_source: string | null
  direction_unknown: boolean | null
  /** When the portal last confirmed this against live Upwork data. */
  observed_at: string
  /** True only while the waiver still applies to the current unanswered message. */
  waived: boolean | null
  waived_by: string | null
  waived_at: string | null
}

export type ProfileRoomCount = {
  profile_id: string
  profile_label: string
  room_count: number
  unread_rooms: number
}

export type ActivityView = {
  id: number
  actor_id: string | null
  actor_name: string | null
  actor_role: AppRole | null
  action: string
  target_type: string | null
  target_id: string | null
  room_name: string | null
  room_topic: string | null
  payload: Record<string, unknown> | null
  succeeded: boolean | null
  error: string | null
  created_at: string
}

export type SentMessage = {
  id: string
  room_id: string
  author_id: string
  body_sha: string
  sent_at: string
  story_id: string | null
}

type Table<Row, Insert = Partial<Row>, Update = Partial<Row>> = {
  Row: Row
  Insert: Insert
  Update: Update
  Relationships: []
}

export type Database = {
  public: {
    Tables: {
      bidding_benchmarks: Table<import('./profile-benchmarks').Benchmark>
      bidding_public_snapshots: Table<import('./profile-benchmarks').PublicSnapshot>
      bidding_automations: Table<import('./bidding-automations').AutomationSchedule&{revision:number;updated_at:string;anchor_day:number;updated_by:string|null;last_queued_at:string|null;last_note:string|null}>
      bidding_visibility_batches: Table<import('./visibility-refresh').VisibilityBatch>
      bidding_visibility_jobs: Table<import('./visibility-refresh').VisibilityQueueJob>
      bidding_profile_content: Table<import('./profile-content-audit').ProfileContent,Partial<import('./profile-content-audit').ProfileContent>&{profile_id:string}>
      bidding_profile_keywords: Table<{profile_id:string;keyword_id:string;priority:'primary'|'secondary'}>
      bidding_profile_keyword_sets: Table<{profile_id:string;created_at:string}>
      bidding_ranking_keywords: Table<import('./keyword-rankings').RankingKeyword>
      bidding_ranking_runs: Table<import('./keyword-rankings').RankingRun & {started_by:string}>
      bidding_ranking_results: Table<import('./keyword-rankings').RankingResult>
      bidding_profile_assignments: Table<import('./bidding-tracker').BiddingProfileAssignment>
      bidding_records: Table<import('./bidding-tracker').BiddingRecord>
      bidding_members: Table<import('./bidding').BiddingMember>
      up_billing_total_jobs: Table<{contract_id:string;profile_id:string;pending:import('./upwork/lifetime-hours').HoursRange[];total:number;status:string;requested_at:string;updated_at:string}, {contract_id:string;profile_id:string;pending:import('./upwork/lifetime-hours').HoursRange[];total?:number;status?:string;requested_at?:string;updated_at?:string}>
      up_billing_details: Table<{contract_id:string;total_hours:number|null;hours_complete:boolean;milestones:import('./upwork/types').Milestone[]|null;fetched_at:string}, {contract_id:string;total_hours?:number|null;hours_complete?:boolean;milestones?:import('./upwork/types').Milestone[]|null;fetched_at?:string}>
      billing_report_access: Table<{user_id:string;granted_by:string|null;granted_at:string}>
      billing_sync_attempts: Table<{profile_id:string;work_date:string;attempted_at:string;outcome:string}, {profile_id:string;work_date:string;attempted_at?:string;outcome:string}>
      report_week_requests: Table<{week_start:string; requested_at:string}, {week_start:string; requested_at?:string}>
      contract_limit_observations: Table<import('./weekly-report').LimitObservation>
      project_hour_recommendations: Table<{id:number;contract_id:string;week_start:string;hours:number;reason:string;author_id:string|null;created_at:string}>
      member_contacts: Table<{ user_id: string; whatsapp_phone: string | null; updated_by: string | null; updated_at: string }>
      team_workload_settings: Table<import('./workload').WorkloadSetting>
      portal_notifications: Table<import('./execution').PortalNotification>
      project_assignments: Table<{ contract_id: string; assigned_to: string; assigned_by: string | null; updated_at: string; manager_id: string | null }>
      project_execution: Table<{ contract_id: string; lead_id: string | null; worker_id: string | null; last_status: string; activation_version: number; confirmed_version: number | null; confirmed_by: string | null; confirmed_at: string | null; weekly_hours: number | null; instructions: string }>
      project_workload_plans: Table<import('./workload').WorkloadPlan>
      app_users: Table<AppUser>
      profile_report_access: Table<{ user_id: string; granted_by: string | null; granted_at: string }>
      report_email_outbox: Table<{ id: string; user_id: string; contract_id: string; week_start: string; status: string; created_at: string; sent_at: string | null }>
      milestone_email_outbox: Table<{id:string;notification_id:string;user_id:string;contract_id:string;milestone_id:string;due_at:string;kind:string;status:string;created_at:string;sent_at:string|null}>
      upwork_connections: Table<
        UpworkConnection,
        // insert requires the identity + both sealed token triples
        Partial<UpworkConnection> &
          Pick<
            UpworkConnection,
            | 'user_id'
            | 'upwork_user_id'
            | 'org_uid'
            | 'access_token_ct'
            | 'access_token_iv'
            | 'access_token_tag'
            | 'refresh_token_ct'
            | 'refresh_token_iv'
            | 'refresh_token_tag'
          >
      >
      activity_log: Table<ActivityLog, Omit<Partial<ActivityLog>, 'id' | 'created_at'>>
      up_rooms: Table<UpRoom, Partial<UpRoom> & Pick<UpRoom, 'room_id' | 'org_uid'>>
      up_messages: Table<UpMessage, Partial<UpMessage> & Pick<UpMessage, 'story_id' | 'room_id'>>
      up_contracts: Table<
        UpContract,
        Partial<UpContract> & Pick<UpContract, 'contract_id' | 'org_uid'>
      >
      sync_refresh_state: Table<
        { dataset: string; org_uid: string; fetched_at: string },
        { dataset: string; org_uid: string; fetched_at?: string }
      >
      up_profile_weekly_hours_days: Table<
        ProfileWeeklyHoursDay,
        Partial<ProfileWeeklyHoursDay> &
          Pick<ProfileWeeklyHoursDay, 'profile_id' | 'work_date' | 'week_start'>
      >
      profile_performance_snapshots: Table<
        ProfilePerformanceSnapshot,
        Partial<ProfilePerformanceSnapshot> &
          Pick<ProfilePerformanceSnapshot, 'profile_id' | 'captured_on'>
      >
      profile_feedback_entries: Table<
        ProfileFeedbackEntry,
        Partial<ProfileFeedbackEntry> &
          Pick<ProfileFeedbackEntry, 'profile_id' | 'contract_title' | 'rating'>
      >
      assignments: Table<
        Assignment,
        Partial<Assignment> & Pick<Assignment, 'target_type' | 'target_id' | 'assigned_to'>
      >
      upwork_profiles: Table<Record<string, unknown>, Record<string, unknown>>
      profile_grants: Table<
        ProfileGrant,
        Partial<ProfileGrant> & Pick<ProfileGrant, 'profile_id' | 'user_id'>
      >
      room_grants: Table<
        RoomGrant,
        Partial<RoomGrant> & Pick<RoomGrant, 'room_id' | 'user_id' | 'profile_id'>
      >
      room_profiles: Table<
        RoomProfile,
        Partial<RoomProfile> & Pick<RoomProfile, 'room_id' | 'profile_id'>
      >
      message_directions: Table<
        {
          story_id: string
          room_id: string
          direction: 'inbound' | 'outbound' | 'unknown'
          set_by: string | null
          set_at: string
        },
        {
          story_id: string
          room_id: string
          direction: 'inbound' | 'outbound' | 'unknown'
          set_by?: string | null
        }
      >
      up_proposals: Table<
        {
          proposal_id: string
          org_uid: string
          job_id: string | null
          job_title: string | null
          status: string | null
          status_label: string | null
          rate_amount: number | null
          rate_currency: string | null
          created_at_upwork: string | null
          fetched_at: string
        },
        {
          proposal_id: string
          org_uid: string
          job_id?: string | null
          job_title?: string | null
          status?: string | null
          status_label?: string | null
          rate_amount?: number | null
          rate_currency?: string | null
          created_at_upwork?: string | null
          fetched_at?: string
        }
      >
      reply_misses: Table<
        ReplyMiss,
        Partial<ReplyMiss> &
          Pick<ReplyMiss, 'miss_date' | 'room_id' | 'employee_id' | 'employee_name' | 'awaiting_since' | 'waited_seconds'>
      >
      room_followups: Table<
        RoomFollowup,
        Partial<RoomFollowup> & Pick<RoomFollowup, 'room_id' | 'due_at' | 'for_user'>
      >
      room_reply_state: Table<
        RoomReplyState,
        Partial<RoomReplyState> & Pick<RoomReplyState, 'room_id'>
      >
      outbound_drafts: Table<
        OutboundDraft,
        Partial<OutboundDraft> &
          Pick<OutboundDraft, 'room_id' | 'author_id' | 'owner_id' | 'body'>
      >
      outbound_upload_sessions: Table<import('./secure-uploads').SecureUploadSession>
      outbound_draft_files: Table<import('./draft-attachments').StoredDraftFile & {draft_id:string}>
      sent_messages: Table<
        SentMessage,
        Partial<SentMessage> & Pick<SentMessage, 'room_id' | 'author_id' | 'body_sha'>
      >
      internal_notes: Table<
        InternalNote,
        Partial<InternalNote> &
          Pick<InternalNote, 'target_type' | 'target_id' | 'author_id' | 'body'>
      >
    }
    Views: {
      v_project_profiles: { Row: { id: string; label: string; org_uid: string }; Relationships: [] }
      v_upwork_health: { Row: UpworkHealth; Relationships: [] }
      v_room_participants: { Row: RoomParticipant; Relationships: [] }
      v_profiles: { Row: UpworkProfileView; Relationships: [] }
      v_room_profiles: { Row: RoomProfileView; Relationships: [] }
      v_profile_room_counts: { Row: ProfileRoomCount; Relationships: [] }
      v_room_wait: { Row: RoomWaitView; Relationships: [] }
      v_followups: { Row: FollowupView; Relationships: [] }
      v_sync_gaps: { Row: SyncGaps; Relationships: [] }
      v_activity: { Row: ActivityView; Relationships: [] }
        v_room_contracts: { Row: RoomContractView; Relationships: [] }
        v_profile_contract_capacity: { Row: ProfileContractCapacityView; Relationships: [] }
    }
    Functions: {
      refresh_bidding_saved_facts:{Args:Record<string,never>;Returns:{proposals:number;contracts:number}}
      run_due_bidding_report:{Args:Record<string,never>;Returns:number}
      bidding_automation_dashboard:{Args:Record<string,never>;Returns:import('./bidding-automations').AutomationDashboard}
      bidding_automation_schedule:{Args:{p_profile:string};Returns:import('./bidding-automations').AutomationSchedule[]}
      save_bidding_automation:{Args:{p_key:string;p_enabled:boolean;p_cadence:string;p_time:string;p_expected_revision:number};Returns:{ok:boolean;nextRun:string|null}}
      request_visibility_refresh:{Args:{p_profile:string};Returns:string}
      claim_visibility_job:{Args:Record<string,never>;Returns:import('./visibility-refresh').VisibilityJob|null}
      can_see_target: {Args:{p_type:'room'|'job';p_id:string};Returns:boolean}
      store_draft_with_files: {Args:{p_id:string;p_actor:string;p_room:string;p_owner:string;p_body:string;p_note:string|null;p_files:import('./draft-attachments').StoredDraftFile[]};Returns:string}
      can_manage_profile_keywords: {Args:{p_profile:string};Returns:boolean}
      claim_bidding_profile_content: {Args:{p_profile:string};Returns:boolean}
      can_view_bidding_profile_content: {Args:{p_profile:string};Returns:boolean}
      manage_profile_keyword: {Args:{p_profile:string;p_action:string;p_keyword:string|null;p_query:string|null;p_priority?:string|null};Returns:string}
      manage_bidding_keyword: {Args:{p_action:string;p_keyword:string|null;p_query:string|null};Returns:string}
      start_bidding_ranking: {Args:{p_keyword:string;p_reference:string;p_kind:string;p_force?:boolean};Returns:string}
      finish_bidding_ranking: {Args:{p_run:string;p_status:string;p_checked:number;p_organic:number;p_error:string|null;p_jobs:number|null;p_results:import('./keyword-rankings').RankingResult[]};Returns:undefined}
      request_keyword_ranking: {Args:{p_keyword:string;p_reference:string};Returns:{state:'saved'|'queued';runId?:string;jobId?:string;retryAt?:string|null}}
      manage_profile_keyword_and_queue: {Args:{p_profile:string;p_action:string;p_keyword:string|null;p_query:string|null;p_priority:string|null;p_reference:string|null};Returns:{id:string;state:'saved'|'queued'|'waiting_connection'|'unchanged'|'deleted'|'automation_off'}}
      defer_bidding_ranking: {Args:{p_run:string;p_job:string;p_reason:string};Returns:string}
      has_bidding_chat_access: { Args: Record<string, never>; Returns: boolean }
      can_connect_bidding_profile: {Args:Record<string,never>;Returns:boolean}
      store_bidding_profile: {Args:{p_actor:string;p_data:Record<string,unknown>};Returns:string}
      set_bidding_profile_username: {Args: {p_profile:string;p_username:string}; Returns: undefined}
      bidding_conversion_report: {Args:{p_from:string;p_to:string;p_profile:string|null};Returns:import('./bidding-conversions').ConversionReport}
      bidding_connects_report: {Args:{p_from:string;p_to:string;p_profile:string|null};Returns:import('./bidding-connects').ConnectsReport}
      bidding_upwork_report: {Args:{p_from:string;p_to:string;p_profile:string|null;p_offset?:number};Returns:import('./bidding-import').UpworkBiddingReport}
      bidding_activity_report: {Args:{p_from:string;p_to:string;p_group:string;p_profile:string|null;p_manager:string|null;p_person:string|null};Returns:import('./bidding-reports').BiddingReport}
      bidding_tracker_options: {Args: Record<string, never>; Returns: import('./bidding-tracker').TrackerOptions}
      assign_bidding_profile: {Args: {p_profile:string;p_bidder:string;p_handlers:string[]}; Returns: string}
      save_bidding_record: {Args: {p_id:string;p_data:Record<string,unknown>;p_expected_updated_at:string|null}; Returns:string}
      reserve_password_recovery: { Args: { p_subject:string; p_source:string; p_kind:string }; Returns:boolean }
      onboard_bidding_member: { Args: { p_user_id: string; p_role: string; p_parent_id: string | null; p_phone: string | null }; Returns: undefined }
      set_bidding_member_active: { Args: { p_user_id: string; p_active: boolean; p_expected_active: boolean }; Returns: undefined }
      set_bidding_member: { Args: { p_user_id: string; p_role: string; p_parent_id: string | null }; Returns: undefined }
      assign_conversation: { Args: {p_room:string;p_member:string|null;p_actor:string;p_expected:string|null}; Returns:number }
      chat_assignment_context: { Args:{p_room:string}; Returns:{assignedTo:string|null;leadId:string|null;contractId:string|null;canAssign:boolean;memberIds:string[];observers:{id:string;name:string}[];secondaryOnly:boolean}|null }
      set_chat_observer: { Args:{p_room:string;p_member:string;p_enabled:boolean;p_actor:string;p_expected:string|null}; Returns:undefined }
      can_read_billing: {Args:Record<string,never>;Returns:boolean}
      set_billing_report_access: {Args:{p_user:string;p_enabled:boolean};Returns:undefined}
      recommend_project_hours: { Args: {p_contract:string; p_week:string; p_hours:number; p_reason:string}; Returns:undefined }
      set_profile_report_access: { Args: { p_user_id: string; p_enabled: boolean }; Returns: undefined }
      queue_zero_hours_alert: { Args: { p_profile: string; p_contract: string; p_week: string }; Returns: undefined }
      queue_milestone_notice: { Args: {p_contract:string;p_milestone:string;p_due:string;p_kind:string;p_title:string;p_body:string}; Returns:undefined }
      milestone_notice_recipient: { Args: {p_contract:string;p_user:string;p_overdue:boolean}; Returns:boolean }
      report_email_recipient: { Args: { p_contract: string; p_user: string }; Returns: boolean }
      portal_notification_feed: { Args: { p_filter?: string; p_page?: number; p_limit?: number }; Returns: import('./notifications').NotificationFeed }
      mark_all_portal_notifications_read: { Args: { p_through: number }; Returns: undefined }
      execution_dashboard: { Args: Record<string, never>; Returns: import('./execution').ExecutionDashboard }
      mark_portal_notification_read: { Args: { p_id: string }; Returns: undefined }
      save_execution_capacity: { Args: { p_user: string; p_capacity: number; p_actor: string }; Returns: undefined }
      set_execution_lead: { Args: { p_contract: string; p_lead: string; p_actor: string }; Returns: undefined }
      confirm_project_execution: { Args: { p_contract: string; p_worker: string; p_hours: number; p_instructions: string; p_version: number; p_actor: string }; Returns: undefined }
      delegate_project: { Args: { p_contract_id: string; p_member_id: string; p_actor_id: string }; Returns: number }
      set_member_lead: { Args: { p_user_id: string; p_lead_id: string; p_actor_id: string }; Returns: undefined }
      set_team_lead_manager: { Args: { p_user_id: string; p_manager_id: string; p_actor_id: string }; Returns: undefined }
      provision_member: { Args: { p_user_id: string; p_full_name: string; p_whatsapp_phone: string | null; p_actor_id: string; p_role: AppRole; p_lead_id: string | null; p_manager_id: string | null }; Returns: undefined }
      assign_project: { Args: { p_contract_id: string; p_assigned_to: string | null; p_actor_id: string }; Returns: number }
      save_member_details: {
        Args: { p_user_id: string; p_full_name: string | null; p_whatsapp_phone: string | null; p_actor_id: string; p_role?: AppRole }
        Returns: undefined
      }
      bump_sync_budget: {
        Args: {
          p_endpoint: string
          p_requests?: number
          p_errors?: number
          p_throttled?: number
        }
        Returns: number
      }
      waive_room_reply: {
        Args: { p_room_id: string; p_waive: boolean }
        Returns: boolean
      }
      rooms_needing_reply_state: {
        Args: { p_profile_id: string; p_limit?: number }
        Returns: { room_id: string; room_name: string | null; last_visited_at: string | null }[]
      }
      rooms_needing_attribution: {
        Args: { p_limit?: number }
        Returns: string[]
      }
      revoke_member_access: {
        Args: { p_user_id: string }
        Returns: undefined
      }
      pending_approvals_for: {
        Args: { p_user_id?: string }
        Returns: number
      }
      visible_profile_ids: {
        Args: { p_user_id?: string }
        Returns: string[]
      }
      can_see_activity_of: {
        Args: { p_actor: string | null }
        Returns: boolean
      }
      profiles_for_room: {
        Args: { p_room_id: string; p_user_id?: string }
        Returns: { profile_id: string; can_send: boolean }[]
      }
      sync_budget_today: {
        Args: Record<string, never>
        Returns: number
      }
      expire_upwork_mirror: {
        Args: { p_max_age?: string }
        Returns: { table_name: string; deleted: number }[]
      }
    }
    Enums: {
      app_role: AppRole
      assignment_target: AssignmentTarget
      draft_status: DraftStatus
      outbound_draft_status: OutboundDraftStatus
    }
  }
}
