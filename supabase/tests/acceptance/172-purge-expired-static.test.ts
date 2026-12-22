// 인수 테스트: 이슈 #172 탈퇴 계정 삭제 배치 — 예약 작업 설정 SQL(테스트 프로젝트)·함수 설정·운영 비적용의 정적 검사
// (QA가 개발 전에 쓴다. 개발은 고치지 않는다. 틀렸다고 보면 `[질문] 받는 역할: QA`)
//
// 근거: 이슈 #172 완료 조건 1(예약 작업·부른 쪽 확인)·14(켜기·끄기 SQL)·16(운영 DB 비적용), 결정 D5 추천 A(매일 04:00 KST,
//   pg_cron UTC `0 19 * * *`), docs/tech-stack.md 3.2 "보관 기간 뒤 삭제 배치", 3.6 "예약 작업", PRD AUTH-08.
// 결정 D1~D6은 답이 없어 추천 A로 썼다(D1·D6은 PM 답 대기, 추천안 기준). 이 파일은 D5만 쓴다.
//
// PGlite에는 pg_cron·pg_net·Vault가 없어 설정 SQL을 실행해 볼 수 없다. 파일 내용 규칙으로 본다(#149와 같은 방식).
//
// 설정 SQL 계약(이슈가 정한 것 + QA가 정한 이름. 다르게 하려면 `[질문] 받는 역할: QA`)
//   supabase/test-project/purge-expired-on.sql
//   - 입력: PM이 파일 맨 앞에 붙이는 두 줄 `set local vocals.purge_expired_url = '…';`, `set local vocals.cron_secret = '…';`
//     (cron_secret은 #149와 같은 입력 이름·같은 값). 파일은 current_setting(…, true)로 읽고, 파일 자체(주석 밖)에는 set 줄이 없다.
//   - 입력이 없거나 비면, pg_cron·pg_net이 꺼져 있으면('Extensions' 안내) raise exception으로 멈춘다. 둘 다 Vault·cron 쓰기보다 앞.
//   - Vault 비밀 이름(QA가 정함): vocals_purge_expired_url, vocals_purge_expired_cron_secret. 없으면 create_secret, 있으면 update_secret.
//     #149 것(vocals_scheduled_pushes_url, vocals_cron_secret)과 작업 vocals-scheduled-pushes는 건드리지 않는다.
//   - 작업: cron.schedule('vocals-purge-expired', '0 19 * * *', <명령>) 하나. 명령은 vault.decrypted_secrets에서 주소·비밀값을 읽어
//     net.http_post(url, body '{}'::jsonb, headers에 Authorization 'Bearer ' || 비밀값, timeout_milliseconds 지정)를 부른다.
//     명령에 서비스 롤 키·비밀값 글자가 없다.
//   - 결과: 마지막 문장이 `select jobname, schedule from cron.job where jobname = 'vocals-purge-expired'`.
//   supabase/test-project/purge-expired-off.sql
//   - jobname = 'vocals-purge-expired'만 cron.unschedule, delete from vault.secrets where name in (위 두 이름). 없어도 오류 없이 끝난다.
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";
import { SUPABASE_DIR } from "../helpers/db.ts";

const REPO = join(SUPABASE_DIR, "..");
const TEST_PROJECT = join(SUPABASE_DIR, "test-project");
const ON = join(TEST_PROJECT, "purge-expired-on.sql");
const OFF = join(TEST_PROJECT, "purge-expired-off.sql");
const FUNCTION_DIR = join(SUPABASE_DIR, "functions", "purge-expired");
const JOB = "vocals-purge-expired";
const SECRET_NAMES = ["vocals_purge_expired_url", "vocals_purge_expired_cron_secret"] as const;
const PUSH_NAMES = ["vocals-scheduled-pushes", "vocals_scheduled_pushes_url", "vocals_cron_secret"];

function read(path: string): string {
  if (!existsSync(path)) throw new Error(`${relative(REPO, path)}가 없다 (이슈 #172)`);
  return readFileSync(path, "utf8");
}

/** SQL 주석(-- 줄 끝까지, /* … *\/)을 지운다. 따옴표 안은 그대로, 달러 인용 안은 주석만 지운다 */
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
        out +=
          tag +
          stripSqlComments(sql.slice(i + tag.length, end === -1 ? sql.length : end)) +
          (end === -1 ? "" : tag);
        i = end === -1 ? sql.length : end + tag.length;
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

/** cron.schedule( … ) 호출 글 전체 */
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

const ANY_REF_URL = /https?:\/\/(?!<)[a-z0-9-]+\.supabase\.co/i;
const JWT = /eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/;
const LONG_HEX = /\b[0-9a-f]{32,}\b/i;
const SERVICE_ROLE = /service[_ -]?role|SUPABASE_SERVICE_ROLE_KEY|sb_secret_/i;

describe("#172 완료 조건 14 [AUTH-08] 켜기·끄기 SQL 파일이 있다", () => {
  it.each([ON, OFF])("AUTH-08 %s", (path) => {
    expect(existsSync(path), relative(REPO, path)).toBe(true);
  });
});

describe("#172 완료 조건 14 [AUTH-08] purge-expired-on.sql: 입력이 없거나 확장이 꺼져 있으면 아무것도 바꾸지 않고 멈춘다", () => {
  it("AUTH-08 입력 두 개(함수 주소·CRON_SECRET 값)를 current_setting(…, true)로 읽는다", () => {
    const sql = code(ON);
    expect(sql).toMatch(/current_setting\(\s*'vocals\.purge_expired_url'\s*,\s*true\s*\)/i);
    expect(sql).toMatch(/current_setting\(\s*'vocals\.cron_secret'\s*,\s*true\s*\)/i);
  });

  it("AUTH-08 파일 자체(주석 밖)에는 입력 값을 넣는 set 줄이 없다(PM이 맨 앞에 붙인다)", () => {
    expect(code(ON)).not.toMatch(/\bset\s+(local\s+)?vocals\./i);
    expect(code(ON)).not.toMatch(/set_config\(\s*'vocals\./i);
  });

  it("AUTH-08 입력 검사·확장 검사(pg_cron·pg_net, 'Extensions' 안내)가 raise exception이고 Vault·cron 쓰기보다 앞에 있다", () => {
    const sql = code(ON);
    expect(sql).toMatch(/pg_extension/i);
    expect(sql).toMatch(/'pg_cron'/);
    expect(sql).toMatch(/'pg_net'/);
    expect(sql).toMatch(/raise\s+exception[^;]*Extensions/i);
    const writes = [/vault\.create_secret/i, /vault\.update_secret/i, /cron\.schedule/i]
      .map((re) => sql.search(re))
      .filter((x) => x >= 0);
    expect(writes.length).toBeGreaterThan(0);
    const before = sql.slice(0, Math.min(...writes));
    expect(before).toMatch(/pg_extension/i);
    expect(before).toMatch(/vocals\.purge_expired_url/);
    expect(before).toMatch(/vocals\.cron_secret/);
    expect((before.match(/raise\s+exception/gi) ?? []).length).toBeGreaterThanOrEqual(2);
  });
});

describe("#172 완료 조건 1·14 [AUTH-08] purge-expired-on.sql: 두 번 실행해도 작업 하나, 매일 04:00 KST(0 19 * * *), Vault에서 읽는다", () => {
  it("AUTH-08 Vault 비밀 두 개: 없으면 create_secret, 있으면 update_secret(같은 이름)", () => {
    const sql = code(ON);
    expect(sql).toMatch(/vault\.create_secret/i);
    expect(sql).toMatch(/vault\.update_secret/i);
    expect(sql).toMatch(/vault\.(secrets|decrypted_secrets)[\s\S]*where[\s\S]*name/i);
    for (const name of SECRET_NAMES) expect(sql).toContain(`'${name}'`);
  });

  it("AUTH-08 cron.schedule('vocals-purge-expired', '0 19 * * *', …) 하나(결정 D5)", () => {
    const sql = code(ON);
    expect((sql.match(/cron\.schedule\s*\(/gi) ?? []).length).toBe(1);
    expect(sql).toMatch(/cron\.schedule\s*\(\s*'vocals-purge-expired'\s*,\s*'0 19 \* \* \*'\s*,/i);
  });

  it("AUTH-08 작업 명령: vault.decrypted_secrets에서 주소·비밀값을 읽어 net.http_post(본문 {}, Bearer, timeout 지정)", () => {
    const call = cronScheduleCall(code(ON));
    expect(call).not.toBe("");
    expect(call).toMatch(/net\.http_post/i);
    expect(call).toMatch(/vault\.decrypted_secrets/i);
    for (const name of SECRET_NAMES) expect(call).toContain(name);
    expect(call).toMatch(/'Bearer '\s*\|\|/);
    expect(call).toMatch(/timeout_milliseconds\s*(:=|=>)\s*\d{4,}/i);
    expect(call).toMatch(/body\s*(:=|=>)\s*'\{\}'(::jsonb)?/i);
  });

  it("AUTH-08 결과는 작업 이름·주기만 보여 준다(마지막 문장)", () => {
    const statements = code(ON)
      .split(";")
      .map((s) => s.trim())
      .filter(Boolean);
    expect(statements[statements.length - 1] ?? "").toMatch(
      /^select\s+jobname\s*,\s*schedule\s+from\s+cron\.job\s+where\s+jobname\s*=\s*'vocals-purge-expired'$/i,
    );
  });

  it("AUTH-08 #149 예약 푸시의 작업·Vault 비밀은 건드리지 않는다(이름이 나오지 않는다)", () => {
    const sql = code(ON);
    for (const name of PUSH_NAMES) expect(sql).not.toContain(`'${name}'`);
  });
});

describe("#172 완료 조건 14 [AUTH-08] 레포에 함수 주소의 프로젝트 ref·비밀값이 없고, 작업 명령에 서비스 롤 키가 없다", () => {
  it.each([ON, OFF])(
    "AUTH-08 %s: supabase.co 주소는 <…> 자리 표시만, JWT·긴 16진수·서비스 롤 키 없음",
    (path) => {
      const text = read(path);
      expect(text).not.toMatch(ANY_REF_URL);
      expect(text).not.toMatch(JWT);
      expect(text).not.toMatch(LONG_HEX);
      expect(stripSqlComments(text)).not.toMatch(SERVICE_ROLE);
    },
  );

  it("AUTH-08 작업 명령(cron.schedule 인자)에 서비스 롤 키·비밀값 글자가 없다", () => {
    const call = cronScheduleCall(code(ON));
    expect(call).not.toMatch(SERVICE_ROLE);
    expect(call).not.toMatch(JWT);
    expect(call).not.toMatch(/'Bearer [A-Za-z0-9]/);
  });
});

describe("#172 완료 조건 14 [AUTH-08] purge-expired-off.sql: 이 배치의 작업과 Vault 비밀 두 개만 지우고, 없어도 오류 없이 끝난다", () => {
  it("AUTH-08 cron.job에서 찾은 vocals-purge-expired만 unschedule한다", () => {
    const sql = code(OFF);
    expect(sql).toMatch(/cron\.unschedule/i);
    expect(sql).toMatch(/cron\.job[\s\S]*jobname\s*=\s*'vocals-purge-expired'/i);
  });

  it("AUTH-08 Vault 비밀 두 개를 이름으로 지운다", () => {
    const sql = code(OFF);
    expect(sql).toMatch(/delete\s+from\s+vault\.secrets/i);
    for (const name of SECRET_NAMES) expect(sql).toContain(`'${name}'`);
  });

  it("AUTH-08 #149 예약 푸시의 작업·Vault 비밀(scheduled-pushes 것)은 그대로 둔다", () => {
    const sql = code(OFF);
    for (const name of PUSH_NAMES) expect(sql).not.toContain(`'${name}'`);
  });

  it("AUTH-08 없어도 멈추지 않는다(raise exception 없음), on이 만든 것 말고는 건드리지 않는다", () => {
    const sql = code(OFF);
    expect(sql).not.toMatch(/raise\s+exception/i);
    expect(sql).not.toMatch(/cron\.schedule\s*\(/i);
    expect(sql).not.toMatch(/vault\.(create|update)_secret/i);
    expect(sql).not.toMatch(/delete\s+from\s+vault\.secrets\s*;/i);
    expect(sql).not.toMatch(/drop\s+extension/i);
  });

  it("AUTH-08 on이 만드는 작업 이름·비밀 이름과 off가 지우는 이름이 같다", () => {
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

describe("#172 완료 조건 1 [AUTH-08] 함수 설정: JWT 검사를 끄고 CRON_SECRET으로 확인, 비밀값 셋, auth soft delete", () => {
  it("AUTH-08 supabase/config.toml [functions.purge-expired] verify_jwt = false", () => {
    const toml = read(join(SUPABASE_DIR, "config.toml"));
    expect(toml).toMatch(
      /^\[functions\.purge-expired\]\s*\n(?:[^[\n]*\n)*?verify_jwt\s*=\s*false\s*$/m,
    );
  });

  it("AUTH-08 index.ts·core.ts가 있고, index.ts는 CRON_SECRET·MUX_TOKEN_ID·MUX_TOKEN_SECRET을 Deno.env에서 읽고 Supabase Auth로 부른 사람을 찾지 않는다", () => {
    expect(existsSync(join(FUNCTION_DIR, "core.ts"))).toBe(true);
    const index = read(join(FUNCTION_DIR, "index.ts"));
    for (const name of ["CRON_SECRET", "MUX_TOKEN_ID", "MUX_TOKEN_SECRET"])
      expect(index).toMatch(new RegExp(`Deno\\.env\\.get\\(\\s*["']${name}["']\\s*\\)`));
    expect(index).not.toMatch(/auth\/v1\/user\b|auth\.getUser/);
  });

  it("AUTH-08 상태 표: unauthorized 401, not_configured 503, 던지면 500 internal", () => {
    const index = read(join(FUNCTION_DIR, "index.ts"));
    expect(index).toMatch(/unauthorized["']?\s*:\s*401/);
    expect(index).toMatch(/not_configured["']?\s*:\s*503/);
    expect(index).toMatch(/500/);
    expect(index).toMatch(/["']internal["']/);
  });

  it("AUTH-08 진입점은 Auth 관리 API의 soft delete를 쓴다(deleteUser(…, true) 또는 should_soft_delete: true, 결정 D2)", () => {
    const text = [join(FUNCTION_DIR, "index.ts"), join(FUNCTION_DIR, "core.ts")]
      .filter(existsSync)
      .map((p) => readFileSync(p, "utf8"))
      .join("\n");
    expect(text).toMatch(/deleteUser\([^)]*,\s*true\s*\)|should_soft_delete["']?\s*:\s*true/);
  });

  it("AUTH-08 진입점은 Storage profile-images 버킷을 쓴다(다른 버킷 이름이 없다)", () => {
    const index = read(join(FUNCTION_DIR, "index.ts"));
    const core = read(join(FUNCTION_DIR, "core.ts"));
    expect(`${index}\n${core}`).toMatch(/["']profile-images["']/);
  });
});

describe("#172 완료 조건 16 [AUTH-08] 운영 DB에는 적용하지 않는다 — 마이그레이션·seed·운영 SQL에 예약 작업·Vault·삭제 배치 켜기가 없다", () => {
  const migrations = readdirSync(join(SUPABASE_DIR, "migrations"))
    .filter((n) => n.endsWith(".sql"))
    .map((n) => join(SUPABASE_DIR, "migrations", n));
  it.each<[string, RegExp]>([
    ["작업 등록·지우기", /\bcron\.(schedule|unschedule|alter_job)\b/i],
    ["pg_net 호출", /\bnet\.http_(post|get)\b/i],
    ["Vault", /\bvault\./i],
    ["삭제 배치 함수 주소", /purge-expired/i],
  ])("AUTH-08 마이그레이션에 %s 없음", (_n, re) => {
    const hits = migrations.filter((p) => re.test(stripSqlComments(readFileSync(p, "utf8"))));
    expect(hits.map((p) => relative(REPO, p))).toEqual([]);
  });

  it("AUTH-08 seed.sql·supabase/ops에 삭제 배치 켜기·backdate가 없다", () => {
    const files = [join(SUPABASE_DIR, "seed.sql")];
    const ops = join(SUPABASE_DIR, "ops");
    if (existsSync(ops))
      for (const n of readdirSync(ops)) if (n.endsWith(".sql")) files.push(join(ops, n));
    const hits = files.filter((p) =>
      /purge-expired|purge_expired|vocals-purge|purge_backdate/i.test(readFileSync(p, "utf8")),
    );
    expect(hits.map((p) => relative(REPO, p))).toEqual([]);
  });
});

describe("#172 완료 조건 15 [AUTH-08] 확인 순서는 docs/tech-stack.md에 있다", () => {
  it("AUTH-08 tech-stack 3.2에 on·off·backdate 파일, cron.job_run_details·net._http_response 확인이 있다", () => {
    const doc = read(join(REPO, "docs", "tech-stack.md"));
    expect(doc).toContain("purge-expired-on.sql");
    expect(doc).toContain("purge-expired-off.sql");
    expect(doc).toContain("purge-expired-backdate.sql");
    expect(doc).toContain("cron.job_run_details");
    expect(doc).toContain("net._http_response");
  });
});
