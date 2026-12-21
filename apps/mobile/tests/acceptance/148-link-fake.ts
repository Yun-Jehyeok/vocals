// #148 트레이너 link_slug를 본인·운영자만 읽기 — 앱 테스트 대역(QA). 렌더 테스트(148-app·81-app·124-app·134-app·137-app)가 함께 쓴다.
// 근거: 이슈 #148 완료 조건 1·2·12·13·14, docs/erd.md 2장 "`link_slug`"(문서 PR #151), docs/decisions.md 2026-12-21 `link_slug` 읽기 좁히기.
//
// 1) withColumnGrants(from): DB의 컬럼 단위 읽기 권한을 흉내 낸다(63-postgrest-fake는 RLS·권한을 흉내 내지 않는다).
//    anon·authenticated에게 trainer_profiles.link_slug 읽기 권한이 없으므로, 실제 PostgREST처럼 아래 쿼리는 42501(권한 오류)로 실패한다.
//    - select에 link_slug를 고른다(어느 깊이의 embed든). link_slug 컬럼은 trainer_profiles에만 있다.
//    - trainer_profiles를 `*`로 고른다(최상위 `from("trainer_profiles").select("*")`·embed `trainer_profiles(*)`·`trainer_profiles()`).
//      Postgres는 `*`를 모든 컬럼으로 펼치므로 권한 없는 컬럼이 하나라도 있으면 실패한다.
//    - 조건·정렬에 link_slug를 쓴다(eq·neq·like·ilike·in·is·match·filter·not·or·order 등). Postgres는 where에 쓴 컬럼에도 읽기 권한을 요구한다.
//    - 쓰기 뒤 `.select(...)`(returning)도 같은 규칙.
//    실패한 쿼리는 violations에 남는다. 테스트는 violations가 비었는지로 "앱이 link_slug를 고르거나 거르지 않는다"(완료 조건 13)를 본다.
// 2) linkRpc: 두 DB 함수의 대역. 실제 판정은 supabase/tests/acceptance/148-link-slug-private.test.ts.
//    - rpc("find_trainer_by_link_slug", { slug }): 정확히 같은 slug이고 approved·users.status = active인 트레이너 한 줄
//      [{ user_id, is_pilot }], 그 밖에는 [](구분하지 않음). link_slug는 돌려주지 않는다. 인자 이름은 slug 하나(다르면 PGRST202).
//    - rpc("my_trainer_link_slug"): 로그인한 사람 자기 trainer_profiles.link_slug(text), 프로필이 없으면 null.
//      로그인하지 않았으면(anon) 42501. 인자는 없다(있으면 PGRST202).
//    - 다른 함수 이름은 PGRST202(없는 함수).
//    supabase-js처럼 결과는 await할 수 있고 .single()·.maybeSingle()·.limit()·.abortSignal()·.throwOnError()·.returns()를 붙일 수 있다.
import type { PgResult, Row, Tables } from "./63-postgrest-fake";
import { parseSelect, resolveRelation } from "./63-postgrest-fake";

/** anon·authenticated가 읽을 수 없는 컬럼(#148) */
export const HIDDEN_COLUMNS: Readonly<Record<string, readonly string[]>> = {
  trainer_profiles: ["link_slug"],
};
const HIDDEN_ANYWHERE = new Set(Object.values(HIDDEN_COLUMNS).flat());

const FILTER_METHODS = new Set([
  "eq",
  "neq",
  "gt",
  "gte",
  "lt",
  "lte",
  "like",
  "ilike",
  "likeAllOf",
  "likeAnyOf",
  "ilikeAllOf",
  "ilikeAnyOf",
  "is",
  "in",
  "contains",
  "containedBy",
  "rangeGt",
  "rangeGte",
  "rangeLt",
  "rangeLte",
  "rangeAdjacent",
  "overlaps",
  "textSearch",
  "not",
  "filter",
  "order",
]);

function permissionDenied(table: string): PgResult {
  return {
    data: null,
    error: {
      message: `permission denied for table ${table}`,
      code: "42501",
      details: null,
      hint: null,
    },
    count: null,
    status: 403,
    statusText: "Forbidden",
  };
}

/** 컬럼 글자(`link_slug`, `trainer_profiles.link_slug`, `link_slug->>x`)의 마지막 컬럼 이름 */
function columnName(text: string): string {
  const noJson = text.split("->")[0] ?? text;
  const parts = noJson.split(".");
  return (parts[parts.length - 1] ?? "").trim();
}

type Field = ReturnType<typeof parseSelect>[number];

/** select 글자가 숨긴 컬럼을 고르는지(하나라도 있으면 그 설명) */
function selectViolation(
  tables: Tables,
  table: string,
  fields: Field[],
  path: string,
): string | null {
  for (const f of fields) {
    if (f.kind === "star" && HIDDEN_COLUMNS[table])
      return `${path}${table}: * (숨긴 컬럼 ${HIDDEN_COLUMNS[table]?.join(",")} 포함)`;
    if (
      f.kind === "column" &&
      (HIDDEN_COLUMNS[table]?.includes(f.column) || HIDDEN_ANYWHERE.has(f.column))
    )
      return `${path}${table}.${f.column}`;
    if (f.kind === "embed") {
      let target = f.name;
      try {
        target = resolveRelation(tables, table, f.name, f.hint).target;
      } catch {
        // 관계를 못 찾으면 이름 그대로(63 대역이 쿼리를 실패시킨다)
      }
      const inner = selectViolation(tables, target, f.fields, `${path}${table} → `);
      if (inner) return inner;
    }
  }
  return null;
}

function filterViolation(method: string, args: unknown[]): string | null {
  if (method === "match") {
    const obj = (args[0] ?? {}) as Record<string, unknown>;
    const hit = Object.keys(obj).find((k) => HIDDEN_ANYWHERE.has(columnName(k)));
    return hit ? `match(${hit})` : null;
  }
  if (method === "or") {
    const text = String(args[0] ?? "");
    for (const col of HIDDEN_ANYWHERE)
      if (new RegExp(`(^|[,(.!])${col}\\.`).test(text)) return `or(${text})`;
    return null;
  }
  if (!FILTER_METHODS.has(method)) return null;
  const col = args[0];
  if (typeof col !== "string") return null;
  return HIDDEN_ANYWHERE.has(columnName(col)) ? `${method}(${col})` : null;
}

/**
 * from(table)이 돌려주는 빌더를 감싸 컬럼 단위 읽기 권한을 흉내 낸다.
 * onViolation: 권한 오류로 실패시킨 쿼리마다 한 번(테스트가 모은다).
 */
export function withColumnGrants<F extends (table: string) => unknown>(
  from: F,
  getTables: () => Tables,
  onViolation: (v: string) => void,
): F {
  const wrapped = (table: string) => {
    const builder = from(table) as object;
    const problems: string[] = [];
    let selected = false;
    const proxy: object = new Proxy(builder, {
      get(target, prop, receiver) {
        const value = Reflect.get(target, prop, receiver) as unknown;
        if (typeof value !== "function") return value;
        if (prop === "then") {
          return (resolve?: (v: unknown) => unknown, reject?: (e: unknown) => unknown) => {
            if (selected && problems.length > 0) {
              onViolation(`${table}: ${problems.join(" / ")}`);
              return Promise.resolve(permissionDenied(table)).then(resolve, reject);
            }
            return (value as (...a: unknown[]) => Promise<unknown>).call(target, resolve, reject);
          };
        }
        const name = String(prop);
        return (...args: unknown[]) => {
          if (name === "select") {
            selected = true;
            const text = typeof args[0] === "string" ? args[0] : "*";
            let fields: Field[];
            try {
              fields = parseSelect(text);
            } catch {
              fields = [];
            }
            const v = selectViolation(getTables(), table, fields, "");
            if (v) problems.push(`select ${v}`);
          } else {
            const v = filterViolation(name, args);
            if (v) problems.push(v);
          }
          const out = (value as (...a: unknown[]) => unknown).apply(target, args);
          return out === target ? proxy : out;
        };
      },
    });
    return proxy;
  };
  return wrapped as unknown as F;
}

export type RpcCall = { fn: string; args: unknown };

export interface LinkRpcContext {
  tables: () => Tables;
  /** 로그인한 사용자 id(세션 없음 = anon이면 null) */
  caller: () => Promise<string | null> | string | null;
  onCall?: (call: RpcCall) => void;
  /** 이 함수 호출을 붙잡거나(로딩) 실패시키기(연결 오류) */
  before?: (fn: string) => Promise<void> | void;
  fail?: (fn: string) => boolean;
}

function ok(data: unknown): PgResult {
  return { data, error: null, count: null, status: 200, statusText: "OK" };
}
function err(status: number, code: string, message: string): PgResult {
  return {
    data: null,
    error: { message, code, details: null, hint: null },
    count: null,
    status,
    statusText: "",
  };
}

function argKeys(args: unknown): string[] | null {
  if (args === undefined || args === null) return [];
  if (typeof args !== "object" || Array.isArray(args)) return null;
  return Object.keys(args as Record<string, unknown>);
}

/** 두 DB 함수의 판정(실제 DB와 같은 결과) */
export async function runLinkRpc(
  ctx: LinkRpcContext,
  fn: string,
  args: unknown,
): Promise<PgResult> {
  ctx.onCall?.({ fn, args });
  await ctx.before?.(fn);
  if (ctx.fail?.(fn)) return err(0, "", "TypeError: Network request failed");
  const tables = ctx.tables();
  const keys = argKeys(args);
  if (fn === "find_trainer_by_link_slug") {
    if (!keys || keys.length !== 1 || keys[0] !== "slug")
      return err(
        404,
        "PGRST202",
        `QA 대역: find_trainer_by_link_slug(slug text)의 인자는 { slug } 하나다 (${JSON.stringify(args)})`,
      );
    const slug = (args as { slug: unknown }).slug;
    if (typeof slug !== "string") return ok([]);
    const profile = (tables.trainer_profiles ?? []).find((p) => p.link_slug === slug);
    const owner = profile && (tables.users ?? []).find((u) => u.id === profile.user_id);
    if (!profile || profile.approval_status !== "approved" || owner?.status !== "active")
      return ok([]);
    return ok([{ user_id: profile.user_id, is_pilot: profile.is_pilot === true }]);
  }
  if (fn === "my_trainer_link_slug") {
    if (!keys || keys.length !== 0)
      return err(
        404,
        "PGRST202",
        `QA 대역: my_trainer_link_slug()는 인자가 없다 (${JSON.stringify(args)})`,
      );
    const caller = await ctx.caller();
    if (!caller) return err(401, "42501", "permission denied for function my_trainer_link_slug");
    const mine = (tables.trainer_profiles ?? []).find((p: Row) => p.user_id === caller);
    return ok((mine?.link_slug as string | undefined) ?? null);
  }
  return err(404, "PGRST202", `QA 대역: 없는 함수 ${fn}`);
}

/** supabase-js rpc()와 같은 모양(await·.single()·.maybeSingle() 등) */
export function linkRpc(ctx: LinkRpcContext) {
  return (fn: string, args?: unknown, _options?: unknown) => {
    let mode: "many" | "single" | "maybeSingle" = "many";
    const run = async (): Promise<PgResult> => {
      const r = await runLinkRpc(ctx, fn, args);
      if (r.error || mode === "many" || !Array.isArray(r.data)) return r;
      const list = r.data as unknown[];
      if (list.length > 1 || (mode === "single" && list.length === 0))
        return err(406, "PGRST116", "JSON object requested, multiple (or no) rows returned");
      return ok(list[0] ?? null);
    };
    const builder = {
      single() {
        mode = "single";
        return builder;
      },
      maybeSingle() {
        mode = "maybeSingle";
        return builder;
      },
      limit() {
        return builder;
      },
      select() {
        return builder;
      },
      abortSignal() {
        return builder;
      },
      throwOnError() {
        return builder;
      },
      returns() {
        return builder;
      },
      overrideTypes() {
        return builder;
      },
      then<A = PgResult, B = never>(
        resolve?: ((value: PgResult) => A | PromiseLike<A>) | null,
        reject?: ((reason: unknown) => B | PromiseLike<B>) | null,
      ): Promise<A | B> {
        return run().then(resolve, reject);
      },
    };
    return builder;
  };
}
