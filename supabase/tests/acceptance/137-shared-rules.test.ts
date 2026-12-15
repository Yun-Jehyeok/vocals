// 인수(재현) 테스트: 버그 #137 트레이너 링크 붙여 넣기가 '-' 있는 slug를 잘라 읽음 — 링크 형식 공유 규칙(packages/shared)
// (QA가 개발 전에 쓴다. 개발은 고치지 않는다. 틀렸다고 보면 `[질문] 받는 역할: QA`)
//
// 근거: 이슈 #137 완료 조건 1~6·8·9, docs/screens.md S-05·docs/design.md "S-05 링크 붙여 넣기"(문서 PR #139),
//   팀장 결정 2026-12-15, 원래 이슈 #81(81-shared-rules.test.ts), PRD TRN-02, MKT-01
//
// 재현: 테스트 트레이너 slug `dummy71-trainer`(supabase/test-project/trainer-mode.sql)를 T-05가
//   `vocals://t/dummy71-trainer`로 보여 주는데, S-05 붙여 넣기는 `dummy71`만 읽어 '링크 오류'가 났다(실기기 2026-12-15 14:02 KST).
//
// 바뀐 규칙(#81 규칙을 넓힌다)
//   findTrainerLinkSlug(text): 처음 나오는 `vocals://t/` 뒤의 slug = `[a-z0-9]+(-[a-z0-9]+)*`
//     - 영문 소문자·숫자 덩어리를 `-` 하나로 이을 수 있다. 끝의 `-`·겹친 `--` 뒤는 slug에 넣지 않는다.
//     - 공백·줄바꿈·문장부호·한글·영문 대문자에서 끝난다(기존과 같음). `-`로 시작하거나 slug가 없으면 null.
import { readdirSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import * as shared from "@vocals/shared";
import { describe, expect, it } from "vitest";

const exports_ = shared as unknown as Record<string, unknown>;
function fn<T>(name: string): T {
  const value = exports_[name];
  if (typeof value !== "function")
    throw new Error(`@vocals/shared에 함수 ${name}이(가) 없다 (이슈 #81·#137 링크 형식)`);
  return value as T;
}
const url = (slug: string) => fn<(s: string) => string>("trainerLinkUrl")(slug);
const find = (text: string) => fn<(t: string) => string | null>("findTrainerLinkSlug")(text);

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
const read = (path: string) => readFileSync(resolve(ROOT, path), "utf8");

/** supabase/test-project/trainer-mode.sql의 테스트 트레이너 slug (이슈 #137 원인) */
const TEST_SLUG = "dummy71-trainer";

describe("#137 완료 조건 1 '-'로 이은 slug 전체를 읽는다 — TRN-02", () => {
  it('TRN-02 findTrainerLinkSlug("vocals://t/dummy71-trainer") → "dummy71-trainer"', () => {
    expect(find("vocals://t/dummy71-trainer")).toBe(TEST_SLUG);
  });
  it.each([
    ["덩어리 셋", "vocals://t/a-b-c", "a-b-c"],
    ["숫자 덩어리", "vocals://t/abc-123", "abc-123"],
    ["숫자로 시작", "vocals://t/71-dummy", "71-dummy"],
  ])("TRN-02 %s → 이은 slug 전체", (_n, text, slug) => {
    expect(find(text)).toBe(slug);
  });
  it("TRN-02 T-05 링크 → S-05 왕복: trainerLinkUrl('dummy71-trainer')를 다시 찾으면 같은 slug다", () => {
    expect(url(TEST_SLUG)).toBe("vocals://t/dummy71-trainer");
    expect(find(url(TEST_SLUG))).toBe(TEST_SLUG);
  });
});

describe("#137 완료 조건 2 T-05 공유 문장을 통째로 붙여 넣어도 slug 전체 — MKT-01, TRN-02", () => {
  it.each([
    [
      "이름·안내·링크(줄바꿈)",
      `한소리 트레이너의 보컬 레슨이에요.\n앱 홈의 링크 붙여 넣기 칸에 붙여 넣어 주세요.\n${url(TEST_SLUG)}`,
    ],
    [
      "링크 뒤에도 글·줄바꿈",
      `한소리 트레이너의 보컬 레슨이에요.\n${url(TEST_SLUG)}\n앱 홈의 링크 붙여 넣기 칸에 붙여 넣어 주세요.`,
    ],
    ["앞뒤 공백·줄바꿈", `  \n ${url(TEST_SLUG)} \n`],
    ["CRLF 줄바꿈", `안내\r\n${url(TEST_SLUG)}\r\n감사합니다`],
  ])("MKT-01 %s → dummy71-trainer", (_n, text) => {
    expect(find(text)).toBe(TEST_SLUG);
  });
});

describe("#137 완료 조건 3 slug는 끝의 문장부호·공백·줄바꿈·한글에서 끝난다 — TRN-02", () => {
  it.each([
    ["마침표", "vocals://t/dummy71-trainer."],
    ["쉼표", "vocals://t/dummy71-trainer,"],
    ["공백 뒤 한글", "vocals://t/dummy71-trainer 입니다"],
    ["한글이 바로 붙음", "vocals://t/dummy71-trainer입니다"],
    ["줄바꿈", "vocals://t/dummy71-trainer\n다음 줄"],
    ["닫는 괄호", "(vocals://t/dummy71-trainer)"],
    ["느낌표", "vocals://t/dummy71-trainer!"],
    ["물음표", "vocals://t/dummy71-trainer?"],
    ["슬래시", "vocals://t/dummy71-trainer/"],
    ["영문 대문자", "vocals://t/dummy71-trainerABC"],
  ])("TRN-02 %s → dummy71-trainer", (_n, text) => {
    expect(find(text)).toBe(TEST_SLUG);
  });
});

describe("#137 완료 조건 4 끝의 '-'는 slug에 넣지 않는다 — TRN-02", () => {
  it.each([
    ["끝의 -", "vocals://t/dummy71-trainer-", "dummy71-trainer"],
    ["끝의 - 뒤 마침표", "vocals://t/dummy71-trainer-.", "dummy71-trainer"],
    ["끝의 -- ", "vocals://t/dummy71-trainer-- 입니다", "dummy71-trainer"],
    ["겹친 --에서 끝남", "vocals://t/abc--def", "abc"],
    ["- 뒤 한글", "vocals://t/abc-한소리", "abc"],
    ["- 뒤 공백", "vocals://t/abc- def", "abc"],
  ])("TRN-02 %s → slug", (_n, text, slug) => {
    expect(find(text)).toBe(slug);
  });
});

describe("#137 완료 조건 5 '-'로 시작하거나 slug가 없으면 null(기존과 같음) — TRN-02", () => {
  it.each([
    ["-로 시작", "vocals://t/-abc"],
    ["-만", "vocals://t/-"],
    ["--로 시작", "vocals://t/--abc"],
    ["slug 없음", "vocals://t/"],
    ["영문 대문자", "vocals://t/ABC"],
    ["slug 자리에 한글", "vocals://t/한소리"],
    ["빈 글", ""],
    ["slug만(링크 아님)", "dummy71-trainer"],
    ["다른 주소(https)", "https://vocals.example/t/dummy71-trainer"],
  ])("TRN-02 %s → null", (_n, text) => {
    expect(find(text)).toBeNull();
  });
});

describe("#137 완료 조건 6 '-' 없는 slug·링크가 여럿일 때 처음 것은 기존과 같다 — MKT-01, TRN-02", () => {
  it.each([
    ["DB 16진수 12자", "vocals://t/a1b2c3d4e5f6", "a1b2c3d4e5f6"],
    ["abc123", "vocals://t/abc123", "abc123"],
    ["abc123 뒤 문장", "여기요 vocals://t/abc123 감사합니다", "abc123"],
    ["abc123 뒤 한글", "vocals://t/abc123입니다", "abc123"],
  ])("TRN-02 %s → 그대로", (_n, text, slug) => {
    expect(find(text)).toBe(slug);
  });
  it.each([
    ["'-' slug가 먼저", "vocals://t/dummy71-trainer 그리고 vocals://t/a1b2c3d4e5f6", TEST_SLUG],
    ["'-' 없는 slug가 먼저", "vocals://t/a1b2c3d4e5f6\nvocals://t/dummy71-trainer", "a1b2c3d4e5f6"],
    [
      "형식이 틀린 앞 링크는 건너뛰고 처음 맞는 것",
      "vocals://t/-x vocals://t/dummy71-trainer",
      TEST_SLUG,
    ],
  ])("MKT-01 링크가 여럿: %s → 처음 것", (_n, text, slug) => {
    expect(find(text)).toBe(slug);
  });
});

describe("#137 완료 조건 8 trainer-link.ts의 정규식·주석이 '[a-z0-9]+(-[a-z0-9]+)*' 규칙과 docs/design.md를 가리킨다 — TRN-02", () => {
  const src = read("packages/shared/src/trainer-link.ts");
  it("TRN-02 slug 규칙 [a-z0-9]+(-[a-z0-9]+)* 가 소스에 있다(정규식 또는 주석)", () => {
    // 정규식 안의 묶음은 (?: … )로 써도 된다
    expect(src).toMatch(/\[a-z0-9\]\+\((\?:)?-\[a-z0-9\]\+\)\*/);
  });
  it("TRN-02 주석이 docs/design.md를 가리킨다", () => {
    expect(src).toContain("docs/design.md");
  });
  it("TRN-02 '영문 소문자·숫자 1자 이상'만 말하던 #81 정규식 [a-z0-9]+) 하나로 끝나는 꼴이 아니다", () => {
    expect(src).not.toMatch(/vocals:\\\/\\\/t\\\/\(\[a-z0-9\]\+\)\//);
  });
});

describe("#137 완료 조건 9 DB slug 형식·테스트 SQL은 바뀌지 않는다 — TRN-02", () => {
  it("TRN-02 테스트 트레이너 slug는 여전히 dummy71-trainer다(supabase/test-project/)", () => {
    expect(read("supabase/test-project/trainer-mode.sql")).toContain(`'${TEST_SLUG}'`);
  });
});

// QA 판정 때 더한 경계값 (개발 뒤, 2e311de 기준)
describe("#137 경계값 보강 — '-' 뒤에 slug 글자가 아닌 것이 오면 그 앞에서 끝난다 — TRN-02", () => {
  it.each([
    ["- 뒤 영문 대문자", "vocals://t/abc-Def", "abc"],
    ["- 뒤 밑줄", "vocals://t/abc-_x", "abc"],
    ["- 뒤 #", "vocals://t/dummy71-trainer-#x", "dummy71-trainer"],
    ["- 뒤 줄바꿈", "vocals://t/dummy71-trainer-\n다음 줄", "dummy71-trainer"],
    ["한 글자 덩어리", "vocals://t/a-1", "a-1"],
  ])("TRN-02 %s → slug", (_n, text, slug) => {
    expect(find(text)).toBe(slug);
  });
});

describe("#137 경계값 보강 — 테스트 프로젝트 트레이너 slug는 모두 T-05 → S-05 왕복으로 같은 slug — MKT-01, TRN-02", () => {
  const sql = [
    "dummy-data.sql",
    "trainer-mode.sql",
    "trainer-pending-mode.sql",
    "trainer-rejected-mode.sql",
    "app-signup-trainer-approve.sql",
  ]
    .map((f) => read(`supabase/test-project/${f}`))
    .join("\n");
  it.each([
    "dummy63-t1",
    "dummy63-t7",
    "dummy63-t8",
    "dummy71-trainer",
    "dummy79-pending",
    "dummy79-rejected",
  ])("TRN-02 %s", (slug) => {
    expect(sql).toContain(`'${slug}'`);
    expect(find(`한소리 트레이너의 보컬 레슨이에요.\n${url(slug)}\n`)).toBe(slug);
  });
});

describe("#137 완료 조건 9 보강 — DB slug 형식(generate_link_slug)은 그대로 16진수 12자 — TRN-02", () => {
  it("TRN-02 마이그레이션에서 generate_link_slug는 한 번만 만들어지고 본문이 그대로다", () => {
    const dir = resolve(ROOT, "supabase/migrations");
    const all = readdirSync(dir)
      .filter((f) => f.endsWith(".sql"))
      .map((f) => readFileSync(resolve(dir, f), "utf8"))
      .join("\n");
    expect(all.match(/create (or replace )?function private\.generate_link_slug\(/g)).toHaveLength(
      1,
    );
    expect(all).toContain("select substr(replace(gen_random_uuid()::text, '-', ''), 1, 12)");
  });
});
