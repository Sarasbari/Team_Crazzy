/**
 * Minimal PostgREST filter compiler for the local Paper City REST bridge.
 *
 * Supports equality/range/like/in/is filters and nested `and(...)`/`or(...)`
 * logic trees. Values are always bound as SQL parameters; identifiers are
 * validated and quoted. Used by `Other_Files/scripts/portals.ts` and exercised by tests.
 */

export type RestScalar = string | number | boolean | null;

export function restIdentifier(value: string): string {
  if (!/^[a-z_][a-z0-9_]*$/i.test(value)) throw new Error("Invalid identifier");
  return `"${value}"`;
}

export function parseRestScalar(raw: string): RestScalar {
  const trimmed = raw.trim();
  if (trimmed.length >= 2 && trimmed.startsWith('"') && trimmed.endsWith('"')) {
    return trimmed.slice(1, -1).replace(/\\(["\\])/g, "$1");
  }
  if (trimmed === "null") return null;
  if (trimmed === "true") return true;
  if (trimmed === "false") return false;
  return trimmed;
}

function walk(
  input: string,
  visit: (index: number, char: string, state: { depth: number; quoted: boolean; escaped: boolean }) => boolean,
): void {
  let depth = 0;
  let quoted = false;
  let escaped = false;
  for (let index = 0; index < input.length; index += 1) {
    const char = input[index]!;
    if (quoted) {
      if (escaped) escaped = false;
      else if (char === "\\") escaped = true;
      else if (char === '"') quoted = false;
      continue;
    }
    if (char === '"') {
      quoted = true;
    } else if (char === "(") {
      depth += 1;
    } else if (char === ")") {
      depth -= 1;
      if (depth < 0) throw new Error("Unbalanced filter expression");
    }
    if (visit(index, char, { depth, quoted, escaped })) return;
  }
  if (quoted || depth !== 0) throw new Error("Unbalanced filter expression");
}

function splitTopLevel(input: string, separator = ","): string[] {
  const parts: string[] = [];
  let start = 0;
  let depth = 0;
  let quoted = false;
  let escaped = false;
  for (let index = 0; index < input.length; index += 1) {
    const char = input[index]!;
    if (quoted) {
      if (escaped) escaped = false;
      else if (char === "\\") escaped = true;
      else if (char === '"') quoted = false;
      continue;
    }
    if (char === '"') {
      quoted = true;
      continue;
    }
    if (char === "(") {
      depth += 1;
      continue;
    }
    if (char === ")") {
      depth -= 1;
      if (depth < 0) throw new Error("Unbalanced filter expression");
      continue;
    }
    if (char === separator && depth === 0) {
      parts.push(input.slice(start, index));
      start = index + 1;
    }
  }
  if (quoted || depth !== 0) throw new Error("Unbalanced filter expression");
  parts.push(input.slice(start));
  return parts.map((part) => part.trim());
}

function unwrapOuter(input: string): string {
  const text = input.trim();
  if (!text.startsWith("(") || !text.endsWith(")")) return text;
  let closesAtEnd = true;
  walk(text, (index, _char, state) => {
    if (state.depth === 0 && !state.quoted && index < text.length - 1) {
      closesAtEnd = false;
      return true;
    }
    return false;
  });
  return closesAtEnd ? text.slice(1, -1) : text;
}

const SQL_OPERATORS: Record<string, string> = {
  eq: "=",
  neq: "<>",
  gt: ">",
  gte: ">=",
  lt: "<",
  lte: "<=",
  like: "LIKE",
  ilike: "ILIKE",
};

function compileOperation(
  column: string,
  op: string,
  raw: string,
  params: RestScalar[],
): string {
  const columnSql = restIdentifier(column);
  if (op === "is") {
    const target = raw.trim().toLowerCase();
    if (target === "null") return `${columnSql} IS NULL`;
    if (target === "true") return `${columnSql} IS TRUE`;
    if (target === "false") return `${columnSql} IS FALSE`;
    throw new Error("Invalid is filter");
  }
  if (op === "in") {
    const trimmed = raw.trim();
    if (!trimmed.startsWith("(") || !trimmed.endsWith(")")) {
      throw new Error("Invalid in filter");
    }
    const items = splitTopLevel(unwrapOuter(trimmed)).filter((item) => item.length > 0);
    if (items.length === 0) return "FALSE";
    const placeholders = items.map((item) => {
      params.push(parseRestScalar(item));
      return `$${params.length}`;
    });
    return `${columnSql} IN (${placeholders.join(", ")})`;
  }
  const sqlOp = SQL_OPERATORS[op];
  if (!sqlOp) throw new Error(`Unsupported filter operator: ${op}`);
  params.push(parseRestScalar(raw));
  return `${columnSql} ${sqlOp} $${params.length}`;
}

export function compilePostgrestCondition(
  column: string,
  expression: string,
  params: RestScalar[],
): string {
  let expr = expression.trim();
  let negate = false;
  if (expr.startsWith("not.")) {
    negate = true;
    expr = expr.slice(4);
  }
  const dot = expr.indexOf(".");
  if (dot <= 0) throw new Error("Invalid filter");
  const op = expr.slice(0, dot);
  const raw = expr.slice(dot + 1);
  const compiled = compileOperation(column, op, raw, params);
  return negate ? `NOT (${compiled})` : compiled;
}

function parseLogicWrapper(text: string): { mode: "and" | "or"; inner: string } | null {
  const match = /^(and|or)\(/i.exec(text);
  if (!match) return null;
  if (!text.endsWith(")")) throw new Error("Invalid logic filter");
  const open = text.indexOf("(");
  let closesAtEnd = true;
  let depth = 0;
  let quoted = false;
  let escaped = false;
  for (let index = open; index < text.length; index += 1) {
    const char = text[index]!;
    if (quoted) {
      if (escaped) escaped = false;
      else if (char === "\\") escaped = true;
      else if (char === '"') quoted = false;
      continue;
    }
    if (char === '"') quoted = true;
    else if (char === "(") depth += 1;
    else if (char === ")") {
      depth -= 1;
      if (depth === 0 && index < text.length - 1) {
        closesAtEnd = false;
        break;
      }
    }
  }
  if (!closesAtEnd) throw new Error("Invalid logic filter");
  return {
    mode: match[1]!.toLowerCase() as "and" | "or",
    inner: text.slice(open + 1, -1),
  };
}

function compileLogicItem(item: string, params: RestScalar[]): string {
  const text = item.trim();
  if (!text) throw new Error("Empty filter expression");
  if (text.startsWith("not.")) {
    return `NOT (${compileLogicItem(text.slice(4), params)})`;
  }
  const wrapper = parseLogicWrapper(text);
  if (wrapper) {
    const parts = splitTopLevel(wrapper.inner).filter((part) => part.length > 0);
    if (parts.length === 0) throw new Error("Empty logic filter");
    const compiled = parts.map((part) => `(${compileLogicItem(part, params)})`);
    return compiled.join(wrapper.mode === "and" ? " AND " : " OR ");
  }
  const dot = text.indexOf(".");
  if (dot <= 0) throw new Error("Invalid filter expression");
  return compilePostgrestCondition(text.slice(0, dot), text.slice(dot + 1), params);
}

export function compilePostgrestLogic(
  input: string,
  params: RestScalar[],
  mode: "and" | "or" = "or",
): string {
  const inner = unwrapOuter(input.trim());
  const parts = splitTopLevel(inner).filter((part) => part.length > 0);
  if (parts.length === 0) return mode === "and" ? "TRUE" : "FALSE";
  return parts
    .map((part) => `(${compileLogicItem(part, params)})`)
    .join(mode === "and" ? " AND " : " OR ");
}
