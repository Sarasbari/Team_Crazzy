import type { OfficialStatus, WorkflowStage } from "@/lib/constants/enums";

export type CitizenStep = 1 | 2 | 3;

export const AUTO_VALUE = "__AUTO__";

export interface CitizenRecordState {
  grievance_id: string;
  public_tracking?: boolean;
  data_origin?: "SYNTHETIC_DEMO" | "LIVE";
  status: OfficialStatus;
  workflow_stage: WorkflowStage;
  category_id: string | null;
  category: string | null;
  subcategory: string | null;
  department_id: string | null;
  department_name: string | null;
  recommended_department_id?: string | null;
  recommended_department_name?: string | null;
  normalized_taluka: string | null;
  normalized_locality: string | null;
  sla_days: number | null;
  sensitive: boolean;
  identity_hiding: boolean;
  language: string | null;
  summary_en: string | null;
  citizen_ack: string | null;
  missing_fields: string[];
}

export interface CitizenStatusStep {
  key: string;
  label: string;
  done: boolean;
}
