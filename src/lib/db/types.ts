import type {
  DataOrigin,
  IncidentLinkStatus,
  OfficialStatus,
  OutboxStatus,
  Priority,
  WorkflowStage,
} from "@/lib/constants/enums";

export interface DepartmentRow {
  department_id: string;
  department_name: string;
  service_scope: string;
  jurisdiction_type: string;
  jurisdiction_mapping: string;
  contact_email_demo: string;
  contact_channel: string;
  mock_webhook_id: string;
  is_real_contact: boolean;
  notes: string | null;
}

export interface CategoryMasterRow {
  category_id: string;
  category: string;
  subcategory: string;
  responsible_department_id: string;
  responsible_department: string;
  default_assignee: string;
  sla_days: number;
  sensitive: boolean;
  identity_hiding: boolean;
  default_priority: Priority;
  auto_resolution_allowed: boolean;
  policy_note: string;
}

export interface GrievanceRow {
  grievance_id: string;
  complaint_text: string;
  category_id: string | null;
  category: string | null;
  subcategory: string | null;
  department_id: string | null;
  broad_location_taluka: string | null;
  broad_location_locality: string | null;
  normalized_taluka: string | null;
  normalized_locality: string | null;
  submission_date: string;
  resolution_date: string | null;
  status: OfficialStatus;
  workflow_stage: WorkflowStage;
  resolution_text: string | null;
  citizen_feedback: string | null;
  priority: Priority | null;
  sla_days: number | null;
  due_at: string | null;
  sensitive: boolean;
  identity_hiding: boolean;
  resolution_actor: string;
  ai_auto_closed: boolean;
  data_origin: DataOrigin;
  language: string | null;
  summary_en: string | null;
  citizen_ack: string | null;
  officer_rationale: string | null;
  missing_fields: string[];
  embedding: number[] | string | null;
  embedding_model: string | null;
  trace_id: string | null;
  created_at: string;
  updated_at: string;
}

export interface IncidentGroupRow {
  incident_id: string;
  category_id: string | null;
  normalized_locality: string | null;
  normalized_taluka: string | null;
  case_count: number;
  risk_band: string;
  first_seen: string;
  last_seen: string;
}

export interface IncidentMemberRow {
  incident_id: string;
  grievance_id: string;
  score_total: number;
  score_s: number | null;
  score_g: number | null;
  score_t: number | null;
  link_status: IncidentLinkStatus;
  confirmed_by: string | null;
  created_at: string;
}

export interface ActionLogRow {
  id: string;
  grievance_id: string;
  actor: string;
  action: string;
  arguments: Record<string, unknown>;
  result: Record<string, unknown>;
  idempotency_key: string | null;
  created_at: string;
}

export interface NotificationOutboxRow {
  id: string;
  grievance_id: string;
  mock_webhook_id: string;
  event_type: string;
  payload: Record<string, unknown>;
  status: OutboxStatus;
  attempts: number;
  next_retry_at: string;
  created_at: string;
}

export interface WebhookDeliveryRow {
  id: string;
  outbox_id: string | null;
  mock_webhook_id: string;
  grievance_id: string;
  request_payload: Record<string, unknown>;
  response_status: number;
  latency_ms: number;
  created_at: string;
}

export interface AssignTxRow {
  grievance_id: string;
  department_id: string;
  workflow_stage: string;
  status: string;
  audit_id: string;
  outbox_id: string | null;
  mock_webhook_id: string;
  outbox_status: string;
  deduplicated: boolean;
}

