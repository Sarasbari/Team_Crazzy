import type {
  DataOrigin,
  OfficialStatus,
  OutboxStatus,
  Priority,
  WorkflowStage,
} from "@/lib/constants/enums";
import type { SlaAssessmentDto } from "@/lib/schemas";

export interface IncidentPeer {
  grievance_id: string;
  language: string | null;
  normalized_locality: string | null;
  category_id: string | null;
  submission_date: string;
  data_origin: DataOrigin;
}
export interface OfficerIncidentLink {
  peers?: IncidentPeer[];
  incident_id: string;
  score_total: number;
  score_s: number | null;
  score_g: number | null;
  score_t: number | null;
  link_status: "CANDIDATE" | "CONFIRMED" | "REJECTED";
}

export interface OfficerActionLogItem {
  id: string;
  grievance_id: string;
  actor: string;
  action: string;
  arguments: Record<string, unknown>;
  result: Record<string, unknown>;
  created_at: string;
}

export interface OfficerOutboxSummary {
  id: string;
  grievance_id: string;
  mock_webhook_id: string;
  status: OutboxStatus;
  attempts: number;
  created_at: string;
}

export interface OfficerQueueItem {
  decision_evidence?: {
    confidence?: number;
    sentiment?: string;
    reported_impact?: {count:number;unit:string};
    policy_rule_ids?: string[];
    resolution_eligible?: boolean;
    proposal?: {id:string;intervention:string;similarity:number}|null;
    precedents?: {id:string;intervention:string}[];
    reasons?: string[];
    safety?: string[];
    injection?: boolean;
    department_id?: string;
    duration_ms?: number;
    recurrence?: number | null;
    extraction_attempts?: number;
    fallback?: boolean;
    simulation?: string;
    failure?: string;
  };
  last_reveal?: string;
  grievance_id: string;
  complaint_text: string;
  category_id: string | null;
  category: string | null;
  subcategory: string | null;
  department_id: string | null;
  department_name: string | null;
  recommended_department_id: string | null;
  recommended_department_name: string | null;
  mock_webhook_id: string | null;
  broad_location_taluka: string | null;
  broad_location_locality: string | null;
  normalized_taluka: string | null;
  normalized_locality: string | null;
  submission_date: string;
  resolution_date: string | null;
  status: OfficialStatus;
  workflow_stage: WorkflowStage;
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
  trace_id: string | null;
  langfuse_trace_url: string | null;
  created_at: string;
  updated_at: string;
  incident_links: OfficerIncidentLink[];
  sla_assessment: SlaAssessmentDto | null;
  recent_action_logs: OfficerActionLogItem[];
  unmask_events_count: number;
  latest_outbox: OfficerOutboxSummary | null;
}

export interface OfficerDepartmentOption {
  department_id: string;
  department_name: string;
  mock_webhook_id: string;
}

export interface OfficerQueueResponse {
  filter: string;
  offset: number;
  limit: number;
  has_more: boolean;
  next_cursor?: string | null;
  total?: number;
  kpis: {
    needs_review: number;
    sla_risk: number;
    sensitive: number;
    repeat: number;
    all: number;
  };
  taluka_hotspots: Array<{ taluka: string; count: number }>;
  departments: OfficerDepartmentOption[];
  items: OfficerQueueItem[];
}

export interface SimilarRagCase {
  grievance_id: string;
  data_origin: DataOrigin;
  status: OfficialStatus;
  similarity: number;
  category_id: string | null;
  normalized_taluka: string | null;
  normalized_locality: string | null;
  submission_date: string;
  summary_en: string | null;
}

export interface WebhookDeliveryLogItem {
  id: string;
  outbox_id: string | null;
  mock_webhook_id: string;
  grievance_id: string;
  request_payload: Record<string, unknown>;
  response_status: number;
  latency_ms: number;
  created_at: string;
}

export interface SeedStatusResponse {
  departments_count: number;
  categories_count: number;
  synthetic_grievances_count: number;
  live_grievances_count: number;
  embedded_grievances_count: number;
}
