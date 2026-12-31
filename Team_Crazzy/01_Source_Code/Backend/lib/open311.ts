/**
 * Open311 GeoReport v2 public projection helper (Task 8).
 * Allowlists public fields only; excludes protected cases, coordinates, free text,
 * contact details, evidence, internal notes and private receipt credentials.
 */
export interface Open311SourceRow {
  public_request_id: string;
  category_id: string | null;
  category: string | null;
  status: string;
  normalized_taluka: string | null;
  normalized_locality: string | null;
  submission_date: string;
  updated_at: string;
}

export function toPublicOpen311Request(row: Open311SourceRow) {
  return {
    service_request_id: row.public_request_id,
    status: row.status === "Resolved" || row.status === "Closed" ? ("closed" as const) : ("open" as const),
    status_notes: row.status,
    service_code: row.category_id,
    service_name: row.category,
    requested_datetime: row.submission_date,
    updated_datetime: row.updated_at,
    address_area:
      [row.normalized_locality, row.normalized_taluka].filter(Boolean).join(", ") || null,
  };
}
