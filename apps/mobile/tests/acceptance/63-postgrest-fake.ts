// #63 인수 테스트 대역(QA): supabase-js `from()` 쿼리 빌더를 메모리 표 위에서 흉내 낸다(작은 PostgREST).
// 제품 코드의 mock이 아니다. 앱이 밖(Supabase REST)과 만나는 라이브러리 경계만 바꾼다(apps/mobile/README.md "테스트").
//
// 지원하는 것(PostgREST 문서의 동작을 따른다)
//   select('a, b, alias:c, json->>key, rel(cols), alias:rel!hint!inner(cols), rel(count)', { count, head })
//   관계: 많은→하나(FK 컬럼 → 객체|null), 하나→많은(배열, 자식 FK 컬럼이 혼자 unique면 객체), 다대다(연결 표).
//     같은 두 표 사이에 직접 FK가 둘 이상이면 PostgREST처럼 PGRST201(모호) 오류. 다대다는 직접 관계가 없을 때만 쓴다.
//     힌트(!)는 FK 컬럼 이름, 제약 이름(<표>_<컬럼>_fkey), 연결 표 이름.
//   필터: eq neq gt gte lt lte like ilike is in contains containedBy not or filter match. 'rel.col'은 그 관계 행을 거른다.
//     !inner 관계는 걸러서 비면 부모 행을 뺀다.
//   order(col, { ascending, nullsFirst, referencedTable | foreignTable }), limit(n, { referencedTable }), range
//   single, maybeSingle (PGRST116), count(exact|planned|estimated), head
//   insert·update·upsert·delete는 기록만 하고(onWrite) 바꾸지 않는다.
//   (#71) hooks.applyWrites가 true면 insert는 표에 행을 더하고(id·created_at은 대역이 만든다, 클라이언트가 id를 넣지 못하는
//   DB 권한과 같게 payload의 id는 쓰지 않는다), .select()를 붙이면 넣은 행을 돌려준다. hooks.failWrite가 문자열을 돌려주면
//   그 쓰기는 권한 오류(42501)로 실패한다. hooks.before는 쓰기 앞에서도 기다린다(저장 중 상태 붙잡기).
//   (#84) failWrite가 { message, code }를 돌려주면 그 코드(예: 23505 unique 위반)로 실패한다.
//   (#76) hooks.applyUpdates가 true면 update는 필터(자기 컬럼)에 맞는 행에 payload를 덮어쓴다.
// 표의 행은 실제 DB의 컬럼을 모두 가진다. 없는 컬럼을 고르거나 거르면 PostgREST처럼 42703 오류다.
// RLS는 흉내 내지 않는다: 테스트가 "그 학생에게 RLS가 보여 주는 행"만 표에 넣는다.

export type Row = Record<string, unknown>;
export type Tables = Record<string, Row[]>;

export interface Fk {
  table: string;
  column: string;
  ref: string;
  refColumn: string;
}

/** docs/erd.md·마이그레이션의 FK (이번 화면에서 쓰는 표) */
export const FKS: Fk[] = [
  ["trainer_profiles", "user_id", "users", "id"],
  ["trainer_profiles", "region_id", "regions", "id"],
  ["trainer_genres", "trainer_id", "trainer_profiles", "user_id"],
  ["trainer_genres", "genre_id", "genres", "id"],
  ["lesson_products", "trainer_id", "trainer_profiles", "user_id"],
  ["reviews", "trainer_id", "trainer_profiles", "user_id"],
  ["reviews", "student_id", "users", "id"],
  ["reviews", "ticket_id", "tickets", "id"],
  ["review_replies", "review_id", "reviews", "id"],
  ["trainer_profile_videos", "trainer_id", "trainer_profiles", "user_id"],
  ["trainer_profile_videos", "video_id", "videos", "id"],
  ["videos", "owner_id", "users", "id"],
  ["videos", "ticket_id", "tickets", "id"],
  ["enrollments", "student_id", "users", "id"],
  ["enrollments", "trainer_id", "trainer_profiles", "user_id"],
  ["tickets", "enrollment_id", "enrollments", "id"],
  ["tickets", "product_id", "lesson_products", "id"],
  ["tickets", "payment_id", "payments", "id"],
  ["tickets", "group_class_id", "group_classes", "id"],
  ["group_classes", "trainer_id", "trainer_profiles", "user_id"],
  ["lesson_sessions", "trainer_id", "trainer_profiles", "user_id"],
  ["lesson_sessions", "group_class_id", "group_classes", "id"],
  ["session_attendees", "session_id", "lesson_sessions", "id"],
  ["session_attendees", "ticket_id", "tickets", "id"],
  ["session_attendees", "student_id", "users", "id"],
  ["homeworks", "session_id", "lesson_sessions", "id"],
  ["homeworks", "trainer_id", "trainer_profiles", "user_id"],
  ["homework_targets", "homework_id", "homeworks", "id"],
  ["homework_targets", "student_id", "users", "id"],
  ["homework_videos", "homework_id", "homeworks", "id"],
  ["homework_videos", "video_id", "videos", "id"],
  ["submissions", "homework_id", "homeworks", "id"],
  ["submissions", "student_id", "users", "id"],
  ["submissions", "video_id", "videos", "id"],
  ["feedback_comments", "submission_id", "submissions", "id"],
  ["feedback_comments", "author_id", "users", "id"],
  ["notifications", "user_id", "users", "id"],
  ["payments", "student_id", "users", "id"],
  ["payments", "product_id", "lesson_products", "id"],
  // #71 트레이너 화면
  ["refund_requests", "ticket_id", "tickets", "id"],
  ["fixed_schedules", "ticket_id", "tickets", "id"],
  ["fixed_schedules", "group_class_id", "group_classes", "id"],
  ["lesson_sessions", "fixed_schedule_id", "fixed_schedules", "id"],
  // #73 학생 상세(T-08)
  ["user_private_profiles", "user_id", "users", "id"],
  ["fixed_schedule_slots", "fixed_schedule_id", "fixed_schedules", "id"],
  // #84 채팅(마이그레이션 20261122120000_chat_reviews_reports_notifications.sql·20261122150000_user_restrictions.sql)
  ["chat_rooms", "trainer_id", "trainer_profiles", "user_id"],
  ["chat_members", "room_id", "chat_rooms", "id"],
  ["chat_members", "user_id", "users", "id"],
  ["messages", "room_id", "chat_rooms", "id"],
  ["messages", "sender_id", "users", "id"],
  ["messages", "hidden_by", "users", "id"],
  ["blocks", "blocker_id", "users", "id"],
  ["blocks", "blocked_id", "users", "id"],
  ["reports", "reporter_id", "users", "id"],
  ["reports", "handled_by", "users", "id"],
  ["user_restrictions", "user_id", "users", "id"],
  ["user_restrictions", "restricted_by", "users", "id"],
  ["user_restrictions", "lifted_by", "users", "id"],
].map(([table, column, ref, refColumn]) => ({
  table: table as string,
  column: column as string,
  ref: ref as string,
  refColumn: refColumn as string,
}));

/** 혼자 unique인 컬럼(PK·UNIQUE) — 그 컬럼으로 오는 하나→많은 관계는 하나→하나(객체)다 */
const SINGLE_UNIQUE = new Set([
  "trainer_profiles.user_id",
  "review_replies.review_id",
  "trainer_business_profiles.trainer_id",
  "user_private_profiles.user_id",
  "user_account_records.user_id",
  "reviews.ticket_id",
  "submissions.video_id",
  "tickets.payment_id",
  "trainer_profile_videos.video_id",
  "chat_rooms.trainer_id",
]);

/** 다대다 연결 표가 되는 복합 unique (FK 두 컬럼) */
const COMPOSITE_UNIQUE: Record<string, string[][]> = {
  trainer_genres: [["trainer_id", "genre_id"]],
  enrollments: [["student_id", "trainer_id"]],
  homework_targets: [["homework_id", "student_id"]],
  homework_videos: [["homework_id", "video_id"]],
  session_attendees: [["session_id", "student_id"]],
  chat_members: [["room_id", "user_id"]],
};

export interface PgError {
  message: string;
  code: string;
  details: string | null;
  hint: string | null;
}
export interface PgResult {
  data: unknown;
  error: PgError | null;
  count: number | null;
  status: number;
  statusText: string;
}

class QueryError extends Error {
  constructor(
    public code: string,
    message: string,
  ) {
    super(message);
  }
}

// ---------------------------------------------------------------------------
// select 파싱
// ---------------------------------------------------------------------------

type Field =
  | { kind: "star" }
  | { kind: "column"; alias: string; column: string; path: { key: string; text: boolean }[] }
  | { kind: "count"; alias: string }
  | {
      kind: "embed";
      alias: string;
      name: string;
      hint: string | null;
      inner: boolean;
      fields: Field[];
    };

function splitTop(text: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let current = "";
  for (const ch of text) {
    if (ch === "(") depth++;
    if (ch === ")") depth--;
    if (ch === "," && depth === 0) {
      out.push(current);
      current = "";
    } else current += ch;
  }
  out.push(current);
  return out.map((s) => s.trim()).filter((s) => s.length > 0);
}

export function parseSelect(text: string): Field[] {
  const clean = text.replace(/\s+/g, "");
  if (clean === "") return [{ kind: "star" }];
  return splitTop(clean).map(parseField);
}

function parseField(item: string): Field {
  if (item === "*") return { kind: "star" };
  const embed = item.match(/^(?:(\w+):)?(\w+)((?:![\w]+)*)\((.*)\)$/s);
  if (embed) {
    const [, alias, name, bangs, inside] = embed as unknown as [
      string,
      string | undefined,
      string,
      string,
      string,
    ];
    if ((name === "count" && inside === "") || name === "count") {
      return { kind: "count", alias: alias ?? "count" };
    }
    const marks = bangs.split("!").filter(Boolean);
    const inner = marks.includes("inner");
    const hints = marks.filter((m) => m !== "inner" && m !== "left");
    return {
      kind: "embed",
      alias: alias ?? name,
      name,
      hint: hints[0] ?? null,
      inner,
      fields: inside.trim() === "" ? [{ kind: "star" }] : parseSelect(inside),
    };
  }
  if (item === "count") return { kind: "count", alias: "count" };
  const col = item.match(/^(?:(\w+):)?(\w+)((?:->>?\w+)*)(?:::\w+)?$/);
  if (!col) throw new QueryError("PGRST100", `QA 대역: 읽을 수 없는 select 항목 "${item}"`);
  const [, alias, column, pathText] = col as unknown as [
    string,
    string | undefined,
    string,
    string,
  ];
  const path = [...pathText.matchAll(/(->>?)(\w+)/g)].map((m) => ({
    key: m[2] as string,
    text: m[1] === "->>",
  }));
  const last = path[path.length - 1];
  return { kind: "column", alias: alias ?? (last ? last.key : column), column, path };
}

// ---------------------------------------------------------------------------
// 관계 찾기
// ---------------------------------------------------------------------------

type Relation =
  | { kind: "toOne"; target: string; localColumn: string; targetColumn: string }
  | { kind: "toMany"; target: string; childColumn: string; parentColumn: string; one: boolean }
  | {
      kind: "m2m";
      target: string;
      junction: string;
      parentColumn: string; // parent 쪽 컬럼(부모 표)
      junctionToParent: string;
      junctionToTarget: string;
      targetColumn: string;
    };

const constraintName = (fk: Fk) => `${fk.table}_${fk.column}_fkey`;
const hintMatches = (fk: Fk, hint: string | null) =>
  hint === null || hint === fk.column || hint === constraintName(fk);

export function resolveRelation(
  tables: Tables,
  parent: string,
  name: string,
  hint: string | null,
): Relation {
  // name이 부모의 FK 컬럼 이름: 많은→하나
  const byColumn = FKS.find((fk) => fk.table === parent && fk.column === name);
  if (byColumn && !(name in tables)) {
    return {
      kind: "toOne",
      target: byColumn.ref,
      localColumn: byColumn.column,
      targetColumn: byColumn.refColumn,
    };
  }
  if (!(name in tables)) {
    throw new QueryError("PGRST200", `QA 대역: ${parent}와 ${name} 사이 관계를 찾지 못했다`);
  }
  const direct: Relation[] = [];
  for (const fk of FKS) {
    if (fk.table === parent && fk.ref === name && hintMatches(fk, hint)) {
      direct.push({
        kind: "toOne",
        target: name,
        localColumn: fk.column,
        targetColumn: fk.refColumn,
      });
    }
    if (fk.table === name && fk.ref === parent && hintMatches(fk, hint)) {
      direct.push({
        kind: "toMany",
        target: name,
        childColumn: fk.column,
        parentColumn: fk.refColumn,
        one: SINGLE_UNIQUE.has(`${fk.table}.${fk.column}`),
      });
    }
  }
  if (direct.length > 1) {
    throw new QueryError(
      "PGRST201",
      `QA 대역: ${parent}와 ${name} 사이 관계가 여럿이다. 힌트(!컬럼)를 붙인다`,
    );
  }
  if (direct.length === 1) return direct[0] as Relation;
  const m2m: Relation[] = [];
  for (const [junction, keys] of Object.entries(COMPOSITE_UNIQUE)) {
    if (junction === parent || junction === name) continue;
    if (hint !== null && hint !== junction) continue;
    for (const pair of keys) {
      const toParent = FKS.find(
        (fk) => fk.table === junction && fk.ref === parent && pair.includes(fk.column),
      );
      const toTarget = FKS.find(
        (fk) => fk.table === junction && fk.ref === name && pair.includes(fk.column),
      );
      if (toParent && toTarget && toParent.column !== toTarget.column) {
        m2m.push({
          kind: "m2m",
          target: name,
          junction,
          parentColumn: toParent.refColumn,
          junctionToParent: toParent.column,
          junctionToTarget: toTarget.column,
          targetColumn: toTarget.refColumn,
        });
      }
    }
  }
  if (m2m.length > 1) {
    throw new QueryError("PGRST201", `QA 대역: ${parent}와 ${name} 사이 다대다가 여럿이다`);
  }
  if (m2m.length === 1) return m2m[0] as Relation;
  throw new QueryError("PGRST200", `QA 대역: ${parent}와 ${name} 사이 관계를 찾지 못했다`);
}

// ---------------------------------------------------------------------------
// 필터
// ---------------------------------------------------------------------------

type Op = "eq" | "neq" | "gt" | "gte" | "lt" | "lte" | "like" | "ilike" | "is" | "in" | "cs" | "cd";

type Filter =
  | {
      kind: "op";
      path: string[];
      json: { key: string; text: boolean }[];
      op: Op;
      value: unknown;
      negate: boolean;
    }
  | { kind: "or" | "and"; filters: Filter[]; negate: boolean };

const DATE_LIKE = /^\d{4}-\d{2}-\d{2}([T ][\d:.]+)?(Z|[+-]\d{2}(:?\d{2})?)?$/;

function compare(a: unknown, b: unknown): number {
  if (typeof a === "number" && (typeof b === "number" || /^-?\d+(\.\d+)?$/.test(String(b)))) {
    return a - Number(b);
  }
  if (typeof a === "string" && typeof b === "string" && DATE_LIKE.test(a) && DATE_LIKE.test(b)) {
    return new Date(a).getTime() - new Date(b).getTime();
  }
  if (b instanceof Date) return new Date(String(a)).getTime() - b.getTime();
  return String(a) < String(b) ? -1 : String(a) > String(b) ? 1 : 0;
}

function equals(a: unknown, b: unknown): boolean {
  if (a === null || a === undefined) return false;
  if (typeof a === "boolean") return String(a) === String(b);
  if (typeof a === "number") return a === Number(b);
  if (typeof a === "string" && typeof b === "string" && DATE_LIKE.test(a) && DATE_LIKE.test(b)) {
    return new Date(a).getTime() === new Date(b).getTime();
  }
  return String(a) === String(b);
}

function likeToRegex(pattern: string, flags: string): RegExp {
  const escaped = pattern
    .replace(/[.+?^${}()|[\]\\]/g, "\\$&")
    .replace(/[%*]/g, ".*")
    .replace(/_/g, ".");
  return new RegExp(`^${escaped}$`, flags);
}

function testOp(value: unknown, op: Op, operand: unknown): boolean {
  switch (op) {
    case "eq":
      return equals(value, operand);
    case "neq":
      return value !== null && value !== undefined && !equals(value, operand);
    case "gt":
      return value !== null && value !== undefined && compare(value, operand) > 0;
    case "gte":
      return value !== null && value !== undefined && compare(value, operand) >= 0;
    case "lt":
      return value !== null && value !== undefined && compare(value, operand) < 0;
    case "lte":
      return value !== null && value !== undefined && compare(value, operand) <= 0;
    case "like":
      return typeof value === "string" && likeToRegex(String(operand), "").test(value);
    case "ilike":
      return typeof value === "string" && likeToRegex(String(operand), "i").test(value);
    case "is":
      if (operand === null || operand === "null") return value === null || value === undefined;
      return String(value) === String(operand);
    case "in": {
      const list = Array.isArray(operand)
        ? operand
        : String(operand)
            .replace(/^\(|\)$/g, "")
            .split(",")
            .map((s) => s.replace(/^"|"$/g, ""));
      return list.some((v) => equals(value, v));
    }
    case "cs": {
      const want = Array.isArray(operand) ? operand : [];
      return Array.isArray(value) && want.every((w) => value.some((v) => equals(v, w)));
    }
    case "cd": {
      const allowed = Array.isArray(operand) ? operand : [];
      return Array.isArray(value) && value.every((v) => allowed.some((w) => equals(v, w)));
    }
  }
}

function splitPath(column: string): { path: string[]; json: { key: string; text: boolean }[] } {
  const jsonStart = column.search(/->/);
  const base = jsonStart >= 0 ? column.slice(0, jsonStart) : column;
  const jsonText = jsonStart >= 0 ? column.slice(jsonStart) : "";
  const json = [...jsonText.matchAll(/(->>?)(\w+)/g)].map((m) => ({
    key: m[2] as string,
    text: m[1] === "->>",
  }));
  return { path: base.split("."), json };
}

function parseLogicTree(text: string): Filter[] {
  // "a.eq.1,b.gt.2,and(c.eq.3,d.eq.4)"
  return splitTop(text).map((part): Filter => {
    const nested = part.match(/^(not\.)?(and|or)\((.*)\)$/);
    if (nested) {
      const inner = parseLogicTree(nested[3] as string);
      return { kind: nested[2] as "or" | "and", filters: inner, negate: Boolean(nested[1]) };
    }
    const m = part.match(
      /^([\w.>-]+)\.(not\.)?(eq|neq|gt|gte|lt|lte|like|ilike|is|in|cs|cd)\.(.*)$/,
    );
    if (!m) throw new QueryError("PGRST100", `QA 대역: 읽을 수 없는 or 조건 "${part}"`);
    const { path, json } = splitPath(m[1] as string);
    let value: unknown = m[4];
    if (m[3] === "in")
      value = String(value)
        .replace(/^\(|\)$/g, "")
        .split(",");
    return { kind: "op", path, json, op: m[3] as Op, value, negate: Boolean(m[2]) };
  });
}

function readJson(value: unknown, json: { key: string; text: boolean }[]): unknown {
  let v = value;
  for (const step of json) {
    if (v === null || v === undefined || typeof v !== "object") return null;
    v = (v as Record<string, unknown>)[step.key];
  }
  if (json.length > 0 && json[json.length - 1]?.text && v !== null && v !== undefined) {
    return typeof v === "object" ? JSON.stringify(v) : String(v);
  }
  return v;
}

function checkColumn(tables: Tables, table: string, column: string) {
  const rows = tables[table] ?? [];
  const sample = rows[0];
  if (sample && !(column in sample)) {
    throw new QueryError("42703", `column ${table}.${column} does not exist`);
  }
}

function rowMatches(tables: Tables, table: string, row: Row, filter: Filter): boolean {
  if (filter.kind !== "op") {
    const hit =
      filter.kind === "or"
        ? filter.filters.some((f) => rowMatches(tables, table, row, f))
        : filter.filters.every((f) => rowMatches(tables, table, row, f));
    return filter.negate ? !hit : hit;
  }
  const column = filter.path[0] as string;
  checkColumn(tables, table, column);
  const value = readJson(row[column], filter.json);
  const ok = testOp(value, filter.op, filter.value);
  return filter.negate ? !ok : ok;
}

// ---------------------------------------------------------------------------
// 실행
// ---------------------------------------------------------------------------

interface Order {
  column: string;
  ascending: boolean;
  nullsFirst: boolean;
}

/** 관계(별칭) 단위 조건: 'rel.col' 필터, referencedTable order·limit */
interface Scope {
  filters: Filter[];
  orders: Order[];
  limit: number | null;
  offset: number;
  children: Record<string, Scope>;
}
const emptyScope = (): Scope => ({ filters: [], orders: [], limit: null, offset: 0, children: {} });

function scopeAt(root: Scope, path: string[]): Scope {
  let scope = root;
  for (const step of path) {
    scope.children[step] ??= emptyScope();
    scope = scope.children[step] as Scope;
  }
  return scope;
}

function sortRows(rows: Row[], orders: Order[], tables: Tables, table: string): Row[] {
  for (const o of orders) checkColumn(tables, table, o.column);
  return [...rows].sort((a, b) => {
    for (const o of orders) {
      const va = a[o.column];
      const vb = b[o.column];
      const na = va === null || va === undefined;
      const nb = vb === null || vb === undefined;
      if (na || nb) {
        if (na && nb) continue;
        // PostgreSQL 기본: 오름차순은 null이 뒤, 내림차순은 null이 앞
        const nullsFirst = o.nullsFirst;
        return na ? (nullsFirst ? -1 : 1) : nullsFirst ? 1 : -1;
      }
      const c = compare(va, vb);
      if (c !== 0) return o.ascending ? c : -c;
    }
    return 0;
  });
}

function projectRow(
  tables: Tables,
  table: string,
  row: Row,
  fields: Field[],
  scope: Scope,
): { out: Row; keep: boolean } {
  const out: Row = {};
  let keep = true;
  for (const field of fields) {
    if (field.kind === "star") {
      Object.assign(out, row);
    } else if (field.kind === "column") {
      checkColumn(tables, table, field.column);
      out[field.alias] = readJson(row[field.column], field.path);
    } else if (field.kind === "count") {
      out[field.alias] = 1;
    } else {
      const relation = resolveRelation(tables, table, field.name, field.hint);
      const childScope = scope.children[field.alias] ?? scope.children[field.name] ?? emptyScope();
      const related = relatedRows(tables, relation, row);
      const value = embedValue(tables, relation, related, field, childScope);
      out[field.alias] = value;
      const empty =
        value === null ||
        (Array.isArray(value) && value.length === 0) ||
        (Array.isArray(value) &&
          field.fields.length === 1 &&
          field.fields[0]?.kind === "count" &&
          (value[0] as Row)?.count === 0);
      if (field.inner && empty) keep = false;
      // 관계에 필터를 걸었고 하나짜리 관계가 걸러졌으면 !inner처럼 빼지는 않는다(PostgREST 기본: null)
    }
  }
  return { out, keep };
}

function relatedRows(tables: Tables, relation: Relation, row: Row): Row[] {
  const target = tables[relation.target] ?? [];
  if (relation.kind === "toOne") {
    const key = row[relation.localColumn];
    return key === null || key === undefined
      ? []
      : target.filter((r) => equals(r[relation.targetColumn], key));
  }
  if (relation.kind === "toMany") {
    return target.filter((r) => equals(r[relation.childColumn], row[relation.parentColumn]));
  }
  const links = (tables[relation.junction] ?? []).filter((j) =>
    equals(j[relation.junctionToParent], row[relation.parentColumn]),
  );
  return target.filter((t) =>
    links.some((j) => equals(j[relation.junctionToTarget], t[relation.targetColumn])),
  );
}

function embedValue(
  tables: Tables,
  relation: Relation,
  rows: Row[],
  field: Extract<Field, { kind: "embed" }>,
  scope: Scope,
): unknown {
  let list = rows.filter((r) =>
    scope.filters.every((f) => rowMatches(tables, relation.target, r, f)),
  );
  if (field.fields.length === 1 && field.fields[0]?.kind === "count") {
    return [{ [field.fields[0].alias]: list.length }];
  }
  list = sortRows(list, scope.orders, tables, relation.target);
  if (scope.offset) list = list.slice(scope.offset);
  if (scope.limit !== null) list = list.slice(0, scope.limit);
  const projected: Row[] = [];
  for (const r of list) {
    const { out, keep } = projectRow(tables, relation.target, r, field.fields, scope);
    if (keep) projected.push(out);
  }
  const single = relation.kind === "toOne" || (relation.kind === "toMany" && relation.one);
  if (single) return projected[0] ?? null;
  return projected;
}

export interface FakeHooks {
  /** 쿼리를 보내기 전에 기다린다(로딩 상태 붙잡기) */
  before?: (table: string) => Promise<void> | void;
  /** true면 네트워크 오류처럼 실패한다 */
  fail?: (table: string) => boolean;
  onQuery?: (table: string, select: string) => void;
  onWrite?: (table: string, op: string, payload: unknown) => void;
  /** (#71) insert를 표에 반영한다 */
  applyWrites?: boolean;
  /** (#71) 실패시킬 쓰기: 오류 메시지를 돌려주면 실패 */
  failWrite?: (
    table: string,
    op: string,
    payload: unknown,
  ) => string | { message: string; code: string } | null | undefined;
  /** (#76) update를 표에 반영한다: 필터(자기 컬럼)에 맞는 행에 payload를 덮어쓴다 */
  applyUpdates?: boolean;
}

let insertedSeq = 0;
/** 대역이 만드는 새 행 id */
function newRowId(): string {
  insertedSeq += 1;
  return `00000000-0000-4000-8fff-${String(insertedSeq).padStart(12, "0")}`;
}

export function createFrom(getTables: () => Tables, hooks: FakeHooks = {}) {
  return (table: string) => new Builder(table, getTables, hooks);
}

class Builder {
  private selectText = "*";
  private countMode: string | null = null;
  private head = false;
  private root: Scope = emptyScope();
  private mode: "many" | "single" | "maybeSingle" = "many";
  private write: { op: string; payload: unknown } | null = null;
  private selected = false;

  constructor(
    private table: string,
    private getTables: () => Tables,
    private hooks: FakeHooks,
  ) {}

  select(columns = "*", options: { count?: string; head?: boolean } = {}) {
    this.selected = true;
    this.selectText = columns;
    this.countMode = options.count ?? null;
    this.head = Boolean(options.head);
    return this;
  }
  private add(column: string, op: Op, value: unknown, negate = false) {
    const { path, json } = splitPath(column);
    const scope = scopeAt(this.root, path.slice(0, -1));
    scope.filters.push({ kind: "op", path: path.slice(-1), json, op, value, negate });
    return this;
  }
  eq(c: string, v: unknown) {
    return this.add(c, "eq", v);
  }
  neq(c: string, v: unknown) {
    return this.add(c, "neq", v);
  }
  gt(c: string, v: unknown) {
    return this.add(c, "gt", v);
  }
  gte(c: string, v: unknown) {
    return this.add(c, "gte", v);
  }
  lt(c: string, v: unknown) {
    return this.add(c, "lt", v);
  }
  lte(c: string, v: unknown) {
    return this.add(c, "lte", v);
  }
  like(c: string, v: unknown) {
    return this.add(c, "like", v);
  }
  ilike(c: string, v: unknown) {
    return this.add(c, "ilike", v);
  }
  is(c: string, v: unknown) {
    return this.add(c, "is", v);
  }
  in(c: string, v: unknown[]) {
    return this.add(c, "in", v);
  }
  contains(c: string, v: unknown) {
    return this.add(c, "cs", v);
  }
  containedBy(c: string, v: unknown) {
    return this.add(c, "cd", v);
  }
  match(obj: Record<string, unknown>) {
    for (const [k, v] of Object.entries(obj)) this.add(k, "eq", v);
    return this;
  }
  not(c: string, op: string, v: unknown) {
    let value = v;
    if (op === "in" && typeof v === "string") value = v.replace(/^\(|\)$/g, "").split(",");
    return this.add(c, op as Op, value, true);
  }
  filter(c: string, op: string, v: unknown) {
    const negate = op.startsWith("not.");
    const bare = negate ? op.slice(4) : op;
    let value = v;
    if (bare === "in" && typeof v === "string") value = v.replace(/^\(|\)$/g, "").split(",");
    return this.add(c, bare as Op, value, negate);
  }
  or(text: string, options: { referencedTable?: string; foreignTable?: string } = {}) {
    const ref = options.referencedTable ?? options.foreignTable;
    const scope = scopeAt(this.root, ref ? ref.split(".") : []);
    scope.filters.push({ kind: "or", filters: parseLogicTree(text), negate: false });
    return this;
  }
  order(
    column: string,
    options: {
      ascending?: boolean;
      nullsFirst?: boolean;
      referencedTable?: string;
      foreignTable?: string;
    } = {},
  ) {
    const ref = options.referencedTable ?? options.foreignTable;
    const ascending = options.ascending ?? true;
    const scope = scopeAt(this.root, ref ? ref.split(".") : []);
    scope.orders.push({ column, ascending, nullsFirst: options.nullsFirst ?? !ascending });
    return this;
  }
  limit(n: number, options: { referencedTable?: string; foreignTable?: string } = {}) {
    const ref = options.referencedTable ?? options.foreignTable;
    scopeAt(this.root, ref ? ref.split(".") : []).limit = n;
    return this;
  }
  range(
    from: number,
    to: number,
    options: { referencedTable?: string; foreignTable?: string } = {},
  ) {
    const ref = options.referencedTable ?? options.foreignTable;
    const scope = scopeAt(this.root, ref ? ref.split(".") : []);
    scope.offset = from;
    scope.limit = to - from + 1;
    return this;
  }
  single() {
    this.mode = "single";
    return this;
  }
  maybeSingle() {
    this.mode = "maybeSingle";
    return this;
  }
  abortSignal() {
    return this;
  }
  throwOnError() {
    return this;
  }
  returns() {
    return this;
  }
  overrideTypes() {
    return this;
  }
  insert(payload: unknown) {
    this.write = { op: "insert", payload };
    return this;
  }
  upsert(payload: unknown) {
    this.write = { op: "upsert", payload };
    return this;
  }
  update(payload: unknown) {
    this.write = { op: "update", payload };
    return this;
  }
  delete() {
    this.write = { op: "delete", payload: null };
    return this;
  }

  then<A = PgResult, B = never>(
    resolve?: ((value: PgResult) => A | PromiseLike<A>) | null,
    reject?: ((reason: unknown) => B | PromiseLike<B>) | null,
  ): Promise<A | B> {
    return this.execute().then(resolve, reject);
  }

  private async execute(): Promise<PgResult> {
    if (this.write) {
      this.hooks.onWrite?.(this.table, this.write.op, this.write.payload);
      if (this.hooks.applyWrites) await this.hooks.before?.(this.table);
      const failure = this.hooks.failWrite?.(this.table, this.write.op, this.write.payload);
      if (failure) {
        const { message, code } =
          typeof failure === "string" ? { message: failure, code: "42501" } : failure;
        return {
          data: null,
          error: { message, code, details: null, hint: null },
          count: null,
          status: 403,
          statusText: "Forbidden",
        };
      }
      if (this.hooks.applyWrites && this.write.op === "insert")
        return this.applyInsert(this.write.payload);
      if (this.hooks.applyUpdates && this.write.op === "update")
        return this.applyUpdate(this.write.payload);
      return { data: null, error: null, count: null, status: 204, statusText: "No Content" };
    }
    this.hooks.onQuery?.(this.table, this.selectText);
    await this.hooks.before?.(this.table);
    if (this.hooks.fail?.(this.table)) {
      return {
        data: null,
        error: {
          message: "TypeError: Network request failed",
          code: "",
          details: null,
          hint: null,
        },
        count: null,
        status: 0,
        statusText: "",
      };
    }
    try {
      return this.run();
    } catch (error) {
      const e = error as QueryError;
      return {
        data: null,
        error: { message: e.message, code: e.code ?? "PGRST000", details: null, hint: null },
        count: null,
        status: 400,
        statusText: "Bad Request",
      };
    }
  }

  private applyInsert(payload: unknown): PgResult {
    const tables = this.getTables();
    const rows = (tables[this.table] ??= []);
    const template = rows[0];
    const list = (Array.isArray(payload) ? payload : [payload]) as Row[];
    const inserted = list.map((p) => {
      const row: Row = {};
      if (template) for (const key of Object.keys(template)) row[key] = null;
      const { id: _ignored, ...rest } = p;
      void _ignored;
      Object.assign(row, rest);
      if (!template || "id" in template) row.id = newRowId();
      row.created_at = new Date().toISOString();
      return row;
    });
    rows.push(...inserted);
    if (!this.selected)
      return { data: null, error: null, count: null, status: 201, statusText: "Created" };
    const fields = parseSelect(this.selectText);
    const out = inserted.map((r) => projectRow(tables, this.table, r, fields, emptyScope()).out);
    if (this.mode !== "many") {
      return { data: out[0] ?? null, error: null, count: null, status: 201, statusText: "Created" };
    }
    return { data: out, error: null, count: null, status: 201, statusText: "Created" };
  }

  private applyUpdate(payload: unknown): PgResult {
    const tables = this.getTables();
    const rows = tables[this.table] ?? [];
    const changed = rows.filter((r) =>
      this.root.filters.every((f) => rowMatches(tables, this.table, r, f)),
    );
    for (const r of changed) Object.assign(r, payload as Row);
    if (!this.selected)
      return { data: null, error: null, count: null, status: 204, statusText: "No Content" };
    const fields = parseSelect(this.selectText);
    const out = changed.map((r) => projectRow(tables, this.table, r, fields, emptyScope()).out);
    if (this.mode !== "many")
      return { data: out[0] ?? null, error: null, count: null, status: 200, statusText: "OK" };
    return { data: out, error: null, count: null, status: 200, statusText: "OK" };
  }

  private run(): PgResult {
    const tables = this.getTables();
    const rows = tables[this.table];
    if (!rows) throw new QueryError("42P01", `relation "public.${this.table}" does not exist`);
    const fields = parseSelect(this.selectText);
    // 최상위 필터(자기 컬럼)
    let list = rows.filter((r) =>
      this.root.filters.every((f) => rowMatches(tables, this.table, r, f)),
    );
    // 관계 포함 결과를 만들고 !inner로 거른다
    const projected: { raw: Row; out: Row }[] = [];
    for (const raw of list) {
      const { out, keep } = projectRow(tables, this.table, raw, fields, this.root);
      if (keep) projected.push({ raw, out });
    }
    list = sortRows(
      projected.map((p) => p.raw),
      this.root.orders,
      tables,
      this.table,
    );
    const byRaw = new Map(projected.map((p) => [p.raw, p.out]));
    let result = list.map((r) => byRaw.get(r) as Row);
    const count = result.length;
    if (this.root.offset) result = result.slice(this.root.offset);
    if (this.root.limit !== null) result = result.slice(0, this.root.limit);
    const countValue = this.countMode ? count : null;
    if (this.head)
      return { data: null, error: null, count: countValue, status: 200, statusText: "OK" };
    if (this.mode !== "many") {
      if (result.length > 1 || (this.mode === "single" && result.length === 0)) {
        return {
          data: null,
          error: {
            message: "JSON object requested, multiple (or no) rows returned",
            code: "PGRST116",
            details: `The result contains ${result.length} rows`,
            hint: null,
          },
          count: countValue,
          status: 406,
          statusText: "Not Acceptable",
        };
      }
      return {
        data: result[0] ?? null,
        error: null,
        count: countValue,
        status: 200,
        statusText: "OK",
      };
    }
    return { data: result, error: null, count: countValue, status: 200, statusText: "OK" };
  }
}
