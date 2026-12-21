// 인수 테스트: 이슈 #149 출결 미체크 알림 — 예약 작업 설정 SQL(테스트 프로젝트)·함수 설정·마이그레이션의 정적 검사
// (QA가 개발 전에 쓴다. 개발은 고치지 않는다. 틀렸다고 보면 `[질문] 받는 역할: QA`)
//
// 근거: 이슈 #149 완료 조건 "예약 작업 설정 SQL(테스트 프로젝트)"·"부른 쪽 확인", "만드는 것"(config.toml, 설정 SQL, README),
//   docs/decisions.md 2026-12-21 #149 (2)(3)(5), docs/tech-stack.md 3.6 "예약 작업", PRD ATT-04
//
// PGlite에는 pg_cron·pg_net·Vault가 없어 설정 SQL을 실행해 볼 수 없다. 파일 내용 규칙으로 본다. 실제 실행(두 번 실행, 끄기 두 번)은
//   판정 때 테스트 프로젝트가 아니라 로컬 실 PostgreSQL에 대역 스키마를 두고 따로 확인하거나, PM 설정 뒤 확인 SQL로 본다.
//
// 설정 SQL 계약(이슈가 정한 것 + QA가 정한 이름. 다르게 하려면 `[질문] 받는 역할: QA`)
//   supabase/test-project/scheduled-pushes-on.sql
//   - 입력: PM이 파일 맨 앞에 붙이는 두 줄 `set local vocals.scheduled_pushes_url = '…';`, `set local vocals.cron_secret = '…';`.
//     파일은 current_setting('vocals.scheduled_pushes_url', true)·current_setting('vocals.cron_secret', true)로 읽는다.
//     파일 자체(주석 밖)에는 set local vocals.… 줄이 없다(값을 파일에 두지 않는다).
//   - 입력이 없거나 비면 raise exception으로 멈춘다. pg_extension에 pg_cron·pg_net이 없으면 대시보드 Database → Extensions에서
//     켜라는 안내(글에 "Extensions")와 함께 raise exception으로 멈춘다. 두 검사 모두 Vault·cron 쓰기보다 앞에 있다.
//   - Vault 비밀 이름: vocals_scheduled_pushes_url, vocals_cron_secret(QA가 정함). 없으면 vault.create_secret, 있으면 vault.update_secret.
//   - 작업: cron.schedule('vocals-scheduled-pushes', '*/5 * * * *', <명령>) — 같은 이름이면 pg_cron이 바꾼다(작업 하나).
//     명령은 vault.decrypted_secrets에서 주소·비밀값을 읽어 net.http_post(url, body '{}'::jsonb, headers에 Authorization
//     'Bearer ' || 비밀값, timeout_milliseconds 30000)를 부른다. 명령에 서비스 롤 키·비밀값 글자가 없다.
//   - 결과: 마지막 문장이 `select jobname, schedule from cron.job where jobname = 'vocals-scheduled-pushes'`(작업 이름·주기만).
//   supabase/test-project/scheduled-pushes-off.sql
//   - cron.job에서 jobname = 'vocals-scheduled-pushes'를 찾아 cron.unschedule(없으면 아무것도 하지 않는다),
//     delete from vault.secrets where name in (두 이름). 없으면 오류 없이 끝난다(raise exception 없음).
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";
import { SUPABASE_DIR } from "../helpers/db.ts";

const REPO = join(SUPABASE_DIR, "..");
const TEST_PROJECT = join(SUPABASE_DIR, "test-project");
const ON = join(TEST_PROJECT, "scheduled-pushes-on.sql");
const OFF = join(TEST_PROJECT, "scheduled-pushes-off.sql");
const FUNCTION_DIR = join(SUPABASE_DIR, "functions", "scheduled-pushes");
const JOB = "vocals-scheduled-pushes";
const SECRET_NAMES = ["vocals_scheduled_pushes_url", "vocals_cron_secret"] as const;

function read(path: string): string {
  if (!existsSync(path)) throw new Error(`${relative(REPO, path)}가 없다 (이슈 #149)`);
  return readFileSync(path, "utf8");
}

/** SQL 주석(-- 줄 끝까지, /* … *\/)을 지운다. 따옴표·달러 인용 안은 그대로 둔다 */
function stripSqlComments(sql: string): string {
  let out = "";
  let i = 0;
  while (i < sql.length) {
    const ch = sql[i] as string;
    const next = sql[i + 1];
    if (ch === "-" && next === "-") {
      while (i < sql.length && sql[i] !== "\n") i++;
    } else if (ch === "/" && next === "*") {
      const end = sql.indexOf("*/", i + 2);
      i = end === -1 ? sql.length : end + 2;
    } else if (ch === "'") {
      const end = sql.indexOf("'", i + 1);
      const stop = end === -1 ? sql.length : end + 1;
      out += sql.slice(i, stop);
      i = stop;
    } else if (ch === "$") {
      const tag = /^\$[A-Za-z0-9_]*\$/.exec(sql.slice(i))?.[0];
      if (tag) {
        const end = sql.indexOf(tag, i + tag.length);
        const stop = end === -1 ? sql.length : end + tag.length;
        // 달러 인용 안(DO 블록·cron 명령)도 주석을 지운 뒤 붙인다
        out +=
          tag +
          stripSqlComments(sql.slice(i + tag.length, end === -1 ? sql.length : end)) +
          (end === -1 ? "" : tag);
        i = stop;
      } else {
        out += ch;
        i++;
      }
    } else {
      out += ch;
      i++;
    }
  }
  return out;
}
const code = (path: string) => stripSqlComments(read(path));

/** cron.schedule( … ) 호출 글 전체(괄호 짝을 맞춘다, 따옴표·달러 인용 안의 괄호는 센다 — 명령 글 안 괄호도 짝이 맞는다) */
function cronScheduleCall(sql: string): string {
  const start = sql.search(/cron\.schedule\s*\(/i);
  if (start < 0) return "";
  let depth = 0;
  for (let i = sql.indexOf("(", start); i < sql.length; i++) {
    if (sql[i] === "(") depth++;
    else if (sql[i] === ")") {
      depth--;
      if (depth === 0) return sql.slice(start, i + 1);
    }
  }
  return sql.slice(start);
}

/** 레포의 프로젝트 ref·비밀값 모양 */
const REAL_FUNCTION_URL = /https?:\/\/[a-z0-9]{20}\.supabase\.co\/functions\/v1\/scheduled-pushes/i;
const ANY_REF_URL = /https?:\/\/(?!<)[a-z0-9-]+\.supabase\.co/i;
const JWT = /eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/;
const LONG_HEX = /\b[0-9a-f]{32,}\b/i;
const SERVICE_ROLE = /service[_ -]?role|SUPABASE_SERVICE_ROLE_KEY|sb_secret_/i;

describe("#149 설정 SQL 파일이 있다 — ATT-04", () => {
  it.each([ON, OFF])("ATT-04 %s", (path) => {
    expect(existsSync(path)).toBe(true);
  });
});

describe("#149 scheduled-pushes-on.sql: 입력이 없거나 확장이 꺼져 있으면 아무것도 바꾸지 않고 멈춘다 — ATT-04", () => {
  it("ATT-04 입력 두 개를 current_setting(…, true)로 읽는다", () => {
    const sql = code(ON);
    expect(sql).toMatch(/current_setting\(\s*'vocals\.scheduled_pushes_url'\s*,\s*true\s*\)/i);
    expect(sql).toMatch(/current_setting\(\s*'vocals\.cron_secret'\s*,\s*true\s*\)/i);
  });

  it("ATT-04 파일 자체(주석 밖)에는 입력 값을 넣는 set 줄이 없다(PM이 맨 앞에 붙인다)", () => {
    expect(code(ON)).not.toMatch(/\bset\s+(local\s+)?vocals\./i);
    expect(code(ON)).not.toMatch(/set_config\(\s*'vocals\./i);
  });

  it("ATT-04 입력 검사·확장 검사(pg_cron·pg_net, 'Extensions' 안내)가 raise exception이고, Vault·cron 쓰기보다 앞에 있다", () => {
    const sql = code(ON);
    expect(sql).toMatch(/pg_extension/i);
    expect(sql).toMatch(/'pg_cron'/);
    expect(sql).toMatch(/'pg_net'/);
    expect(sql).toMatch(/raise\s+exception[^;]*Extensions/i);
    const firstRaise = sql.search(/raise\s+exception/i);
    const lastRaiseBeforeWrite = (() => {
      const writes = [/vault\.create_secret/i, /vault\.update_secret/i, /cron\.schedule/i]
        .map((re) => sql.search(re))
        .filter((x) => x >= 0);
      return writes.length ? Math.min(...writes) : -1;
    })();
    expect(firstRaise).toBeGreaterThanOrEqual(0);
    expect(lastRaiseBeforeWrite).toBeGreaterThan(firstRaise);
    // 확장 검사와 입력 검사가 모두 첫 쓰기 앞에 있다
    const before = sql.slice(0, lastRaiseBeforeWrite);
    expect(before).toMatch(/pg_extension/i);
    expect(before).toMatch(/vocals\.scheduled_pushes_url/);
    expect(before).toMatch(/vocals\.cron_secret/);
    expect((before.match(/raise\s+exception/gi) ?? []).length).toBeGreaterThanOrEqual(2);
  });
});

describe("#149 scheduled-pushes-on.sql: 두 번 실행해도 작업·Vault 비밀은 하나씩, 주기 */5 * * * * — ATT-04", () => {
  it("ATT-04 Vault 비밀 두 개: 없으면 create_secret, 있으면 update_secret(같은 이름)", () => {
    const sql = code(ON);
    expect(sql).toMatch(/vault\.create_secret/i);
    expect(sql).toMatch(/vault\.update_secret/i);
    expect(sql).toMatch(/vault\.(secrets|decrypted_secrets)[\s\S]*where[\s\S]*name/i);
    for (const name of SECRET_NAMES) expect(sql).toContain(`'${name}'`);
  });

  it("ATT-04 cron.schedule('vocals-scheduled-pushes', '*/5 * * * *', …) 하나", () => {
    const sql = code(ON);
    expect((sql.match(/cron\.schedule\s*\(/gi) ?? []).length).toBe(1);
    expect(sql).toMatch(
      /cron\.schedule\s*\(\s*'vocals-scheduled-pushes'\s*,\s*'\*\/5 \* \* \* \*'\s*,/i,
    );
  });

  it("ATT-04 작업 명령: vault.decrypted_secrets에서 주소·비밀값을 읽어 net.http_post(본문 {}, Bearer, timeout 30초)", () => {
    const call = cronScheduleCall(code(ON));
    expect(call).not.toBe("");
    expect(call).toMatch(/net\.http_post/i);
    expect(call).toMatch(/vault\.decrypted_secrets/i);
    for (const name of SECRET_NAMES) expect(call).toContain(name);
    expect(call).toMatch(/'Bearer '\s*\|\|/);
    expect(call).toMatch(/timeout_milliseconds\s*(:=|=>)\s*30000/i);
    expect(call).toMatch(/body\s*(:=|=>)\s*'\{\}'(::jsonb)?/i);
  });

  it("ATT-04 결과는 작업 이름·주기만 보여 준다(마지막 문장)", () => {
    const statements = code(ON)
      .split(";")
      .map((s) => s.trim())
      .filter(Boolean);
    const last = statements[statements.length - 1] ?? "";
    expect(last).toMatch(
      /^select\s+jobname\s*,\s*schedule\s+from\s+cron\.job\s+where\s+jobname\s*=\s*'vocals-scheduled-pushes'$/i,
    );
  });
});

describe("#149 레포에 함수 주소의 프로젝트 ref·비밀값이 없고, 작업 명령에 서비스 롤 키가 없다 — ATT-04", () => {
  it.each([ON, OFF])(
    "ATT-04 %s: supabase.co 주소는 <…> 자리 표시만, JWT·긴 16진수·서비스 롤 키 없음",
    (path) => {
      const text = read(path);
      expect(text).not.toMatch(ANY_REF_URL);
      expect(text).not.toMatch(JWT);
      expect(text).not.toMatch(LONG_HEX);
      expect(stripSqlComments(text)).not.toMatch(SERVICE_ROLE);
    },
  );

  it("ATT-04 작업 명령(cron.schedule 인자)에 서비스 롤 키·비밀값 글자가 없다", () => {
    const call = cronScheduleCall(code(ON));
    expect(call).not.toMatch(SERVICE_ROLE);
    expect(call).not.toMatch(JWT);
    expect(call).not.toMatch(/'Bearer [A-Za-z0-9]/);
  });

  it("ATT-04 문서·SQL·설정 어디에도 scheduled-pushes 함수의 실제 주소(프로젝트 ref)가 없다", () => {
    const files: string[] = [];
    const walk = (dir: string) => {
      for (const name of readdirSync(dir)) {
        if (name === "node_modules" || name.startsWith(".")) continue;
        const p = join(dir, name);
        if (statSync(p).isDirectory()) walk(p);
        else if (/\.(md|sql|toml|ts|json|ya?ml)$/.test(name)) files.push(p);
      }
    };
    for (const dir of ["docs", "supabase", "apps/mobile", "scripts", ".github"])
      if (existsSync(join(REPO, dir))) walk(join(REPO, dir));
    const hits = files.filter((p) => REAL_FUNCTION_URL.test(readFileSync(p, "utf8")));
    expect(hits.map((p) => relative(REPO, p))).toEqual([]);
  });
});

describe("#149 scheduled-pushes-off.sql: 작업과 Vault 비밀 두 개를 지우고, 없어도 오류 없이 끝난다 — ATT-04", () => {
  it("ATT-04 cron.job에서 찾은 vocals-scheduled-pushes만 unschedule한다(없으면 아무것도 하지 않음)", () => {
    const sql = code(OFF);
    expect(sql).toMatch(/cron\.unschedule/i);
    expect(sql).toMatch(/cron\.job[\s\S]*jobname\s*=\s*'vocals-scheduled-pushes'/i);
  });

  it("ATT-04 Vault 비밀 두 개를 이름으로 지운다", () => {
    const sql = code(OFF);
    expect(sql).toMatch(/delete\s+from\s+vault\.secrets/i);
    for (const name of SECRET_NAMES) expect(sql).toContain(`'${name}'`);
  });

  it("ATT-04 없어도 멈추지 않는다(raise exception 없음), on이 만든 것 말고는 건드리지 않는다", () => {
    const sql = code(OFF);
    expect(sql).not.toMatch(/raise\s+exception/i);
    expect(sql).not.toMatch(/cron\.schedule\s*\(/i);
    expect(sql).not.toMatch(/vault\.(create|update)_secret/i);
    expect(sql).not.toMatch(/delete\s+from\s+vault\.secrets\s*;/i);
    expect(sql).not.toMatch(/drop\s+extension/i);
  });

  it("ATT-04 on이 만드는 작업 이름·비밀 이름과 off가 지우는 이름이 같다", () => {
    const on = code(ON);
    const off = code(OFF);
    expect(on).toContain(`'${JOB}'`);
    expect(off).toContain(`'${JOB}'`);
    for (const name of SECRET_NAMES) {
      expect(on).toContain(name);
      expect(off).toContain(name);
    }
  });
});

describe("#149 마이그레이션에는 pg_cron·pg_net 켜기·작업 등록·Vault 쓰기가 없다 — ATT-04", () => {
  const migrations = readdirSync(join(SUPABASE_DIR, "migrations"))
    .filter((n) => n.endsWith(".sql"))
    .map((n) => join(SUPABASE_DIR, "migrations", n));
  it.each<[string, RegExp]>([
    ["확장 켜기(pg_cron·pg_net)", /create\s+extension[^;]*\b(pg_cron|pg_net)\b/i],
    ["작업 등록·지우기", /\bcron\.(schedule|unschedule|alter_job)\b/i],
    ["pg_net 호출", /\bnet\.http_(post|get)\b/i],
    ["Vault", /\bvault\./i],
  ])("ATT-04 %s 없음", (_n, re) => {
    const hits = migrations.filter((p) => re.test(stripSqlComments(readFileSync(p, "utf8"))));
    expect(hits.map((p) => relative(REPO, p))).toEqual([]);
  });

  it("ATT-04 seed.sql에도 없다", () => {
    const seed = stripSqlComments(read(join(SUPABASE_DIR, "seed.sql")));
    expect(seed).not.toMatch(
      /\bcron\.|\bnet\.http_|\bvault\.|create\s+extension[^;]*(pg_cron|pg_net)/i,
    );
  });
});

describe("#149 함수 설정: JWT 검사를 끄고 CRON_SECRET으로 확인한다 — ATT-04", () => {
  it("ATT-04 supabase/config.toml [functions.scheduled-pushes] verify_jwt = false", () => {
    const toml = read(join(SUPABASE_DIR, "config.toml"));
    expect(toml).toMatch(
      /^\[functions\.scheduled-pushes\]\s*\n(?:[^[\n]*\n)*?verify_jwt\s*=\s*false\s*$/m,
    );
  });

  it("ATT-04 index.ts·core.ts가 있고, index.ts는 Deno.env의 CRON_SECRET을 읽고 Supabase Auth로 부른 사람을 찾지 않는다", () => {
    expect(existsSync(join(FUNCTION_DIR, "core.ts"))).toBe(true);
    const index = read(join(FUNCTION_DIR, "index.ts"));
    expect(index).toMatch(/Deno\.env\.get\(\s*["']CRON_SECRET["']\s*\)/);
    expect(index).toMatch(/Deno\.env\.get\(\s*["']EXPO_ACCESS_TOKEN["']\s*\)/);
    expect(index).not.toMatch(/auth\/v1\/user|auth\.getUser/);
  });

  it("ATT-04 상태 표: unauthorized 401, not_configured 503, 던지면 500 internal", () => {
    const index = read(join(FUNCTION_DIR, "index.ts"));
    expect(index).toMatch(/unauthorized["']?\s*:\s*401/);
    expect(index).toMatch(/not_configured["']?\s*:\s*503/);
    expect(index).toMatch(/500/);
    expect(index).toMatch(/["']internal["']/);
  });
});

describe("#149 PM 설정 순서 안내 — ATT-04", () => {
  it("ATT-04 supabase/README.md(또는 test-project 안내)에 on·off 파일, CRON_SECRET, 확장 켜기, 확인 SQL이 있다", () => {
    const docs = [join(SUPABASE_DIR, "README.md"), join(TEST_PROJECT, "README.md")]
      .filter(existsSync)
      .map((p) => readFileSync(p, "utf8"))
      .join("\n");
    expect(docs).toContain("scheduled-pushes-on.sql");
    expect(docs).toContain("scheduled-pushes-off.sql");
    expect(docs).toContain("CRON_SECRET");
    expect(docs).toMatch(/pg_cron/);
    expect(docs).toMatch(/pg_net/);
    expect(docs).toMatch(/cron\.job_run_details/);
    expect(docs).toMatch(/net\._http_response/);
    expect(docs).not.toMatch(REAL_FUNCTION_URL);
  });
});
