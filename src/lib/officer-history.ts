export interface HistoricalReport {
  id: string;
  area: string;
  department: string;
  submitted: string;
  status: string;
  days: number | null;
  target: number;
}

export function stats(rows: HistoricalReport[]) {
  let done = 0;
  let onTime = 0;
  for (const row of rows) {
    if (row.days === null) continue;
    done++;
    if (row.days <= row.target) onTime++;
  }
  return {
    count: rows.length,
    done,
    onTime,
    open: rows.length - done,
    rate: done ? Math.round((onTime * 100) / done) : null,
  };
}

export function groupReports(rows: HistoricalReport[], by: "area" | "department") {
  const groups = new Map<string, HistoricalReport[]>();
  for (const row of rows) {
    const group = groups.get(row[by]) ?? [];
    group.push(row);
    groups.set(row[by], group);
  }
  return Array.from(groups, ([name, items]) => ({ name, ...stats(items) })).sort(
    (a, b) => b.count - a.count || a.name.localeCompare(b.name)
  );
}

export function quarter(row: HistoricalReport) {
  return row.submitted.slice(0, 4) + " Q" + Math.ceil(Number(row.submitted.slice(5, 7)) / 3);
}
