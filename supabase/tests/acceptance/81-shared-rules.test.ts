// 인수 테스트: 이슈 #81 트레이너 링크로 학생 합류 — 링크 형식 공유 규칙(packages/shared). 완료 조건 10·21·22의 바탕
// (QA가 개발 전에 쓴다. 개발은 고치지 않는다. 틀렸다고 보면 `[질문] 받는 역할: QA`)
//
// 근거: 팀장 결정 2026-12-11 (2) 링크 형식 `vocals://t/<link_slug>`, S-05는 붙여 넣은 글 안에서 이 형식을 찾는다(앞뒤 글 허용, 처음 것),
//   docs/screens.md C-01·S-05·T-05, docs/design.md "S-05 링크 붙여 넣기"(`link_slug`는 영문 소문자·숫자), PRD TRN-02, MKT-01
//
// T-05(링크 만들기)와 S-05(링크 찾기)가 같은 형식을 쓰므로 한 곳(@vocals/shared)에 둔다(CLAUDE.md 도메인 규칙).
// 함수 이름은 문서에 없어 QA가 정했다(#79 shared-rules와 같은 방식). 다르게 하려면 `[질문] 받는 역할: QA`.
//
// 기대하는 내보내기 (@vocals/shared)
//   trainerLinkUrl(linkSlug: string): string
//     — `vocals://t/<linkSlug>` (T-05에 보이고 복사·공유하는 링크, TRN-02)
//   findTrainerLinkSlug(text: string): string | null
//     — 글 안에서 처음 나오는 `vocals://t/<영문 소문자·숫자 1자 이상>`의 slug. 앞뒤에 다른 글이 있어도 된다.
//       slug는 영문 소문자·숫자가 아닌 글자(공백·줄바꿈·문장부호·한글 등)에서 끝난다. 없으면 null (S-05, MKT-01)
import * as shared from "@vocals/shared";
import { describe, expect, it } from "vitest";

const exports_ = shared as unknown as Record<string, unknown>;
function fn<T>(name: string): T {
  const value = exports_[name];
  if (typeof value !== "function")
    throw new Error(`@vocals/shared에 함수 ${name}이(가) 없다 (이슈 #81 링크 형식)`);
  return value as T;
}
const url = (slug: string) => fn<(s: string) => string>("trainerLinkUrl")(slug);
const find = (text: string) => fn<(t: string) => string | null>("findTrainerLinkSlug")(text);

describe("#81 trainerLinkUrl — T-05에 보이는 링크 형식 (TRN-02, 팀장 결정 2026-12-11 (2))", () => {
  it.each(["a1b2c3d4e5f6", "qa81pilot001"])("TRN-02 %s → vocals://t/<slug>", (slug) => {
    expect(url(slug)).toBe(`vocals://t/${slug}`);
  });
  it("TRN-02 만든 링크를 다시 찾으면 같은 slug다(T-05 → S-05 왕복)", () => {
    expect(find(url("a1b2c3d4e5f6"))).toBe("a1b2c3d4e5f6");
  });
});

describe("#81 findTrainerLinkSlug — S-05 붙여 넣은 글에서 링크 찾기 (MKT-01, TRN-02, 팀장 결정 2026-12-11 (2))", () => {
  it.each([
    ["링크만", "vocals://t/a1b2c3d4e5f6", "a1b2c3d4e5f6"],
    ["앞뒤 공백·줄바꿈", "  \n vocals://t/a1b2c3d4e5f6 \n", "a1b2c3d4e5f6"],
    [
      "T-05 공유 글 통째로(이름·안내·링크)",
      "한소리 트레이너의 보컬 레슨이에요.\n앱 홈의 링크 붙여 넣기 칸에 붙여 넣어 주세요.\nvocals://t/a1b2c3d4e5f6",
      "a1b2c3d4e5f6",
    ],
    ["링크 뒤에 문장이 이어짐", "여기요 vocals://t/abc123 감사합니다", "abc123"],
    ["링크 뒤에 마침표", "링크는 vocals://t/abc123.", "abc123"],
    ["링크 뒤에 한글이 바로 붙음", "vocals://t/abc123입니다", "abc123"],
    ["괄호 안", "(vocals://t/abc123)", "abc123"],
    ["링크가 둘이면 처음 것", "vocals://t/first111 그리고 vocals://t/second22", "first111"],
    ["숫자만", "vocals://t/123456789012", "123456789012"],
  ])("MKT-01 %s → slug", (_n, text, slug) => {
    expect(find(text)).toBe(slug);
  });
  it.each([
    ["빈 글", ""],
    ["링크 없는 글", "트레이너 이름은 한소리예요"],
    ["다른 주소(https)", "https://vocals.example/t/abc123"],
    ["다른 경로(trainer)", "vocals://trainer/abc123"],
    ["slug 없음", "vocals://t/"],
    ["slug 자리에 영문 소문자·숫자가 아님", "vocals://t/-abc"],
    ["slug만", "abc123"],
  ])("MKT-01 %s → null", (_n, text) => {
    expect(find(text)).toBeNull();
  });
});
