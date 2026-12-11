// 인수 테스트: 이슈 #84 채팅 — 완료 조건 17(금칙어 거르기)과 공유 규칙(메시지 글 규칙·1:1 대화 사이 규칙, packages/shared)
// (QA가 개발 전에 쓴다. 개발은 고치지 않는다. 틀렸다고 보면 `[질문] 받는 역할: QA`)
//
// 근거: 이슈 #84 "데이터 변경" packages/shared(메시지 글 규칙 앞뒤 공백 제거 1~1000자, 금칙어 목록 빈 배열과 거르기 함수,
//   1:1 대화 사이 규칙 DM-01~03), 완료 조건 14·17, 팀장 결정 2026-12-11 #84 (3)(PM 결정: 금칙어 빈 목록·필터 자리만),
//   docs/erd.md 7장 "채팅 서버 쪽 동작", PRD CHAT-05, CHAT-07, DM-01, DM-02, DM-03, DM-04, DM-05, AUTH-09
//
// 기대하는 내보내기(@vocals/shared). 이름은 문서에 없어 QA가 정했다(#83 normalizeFeedbackBody와 같은 방식).
// 앱(S-18·S-21 [보내기])과 서버 함수 send-message·open-direct-chat이 같은 함수를 쓴다.
//   MAX_MESSAGE_BODY_LENGTH: 1000
//   normalizeMessageBody(raw: string): string | null
//     — 앞뒤 공백(String.prototype.trim)을 지운 값이 1~1000자(유니코드 코드 포인트)면 그 값, 아니면 null. 가운데는 그대로.
//   FORBIDDEN_WORDS: readonly string[]  — 파일럿은 빈 배열(PM 결정, 내용은 출시 전)
//   containsForbiddenWord(body: string, words?: readonly string[]): boolean
//     — words(기본 FORBIDDEN_WORDS) 가운데 하나라도 body 안에 들어 있으면 true. 빈 목록이면 항상 false.
//       대소문자·띄어쓰기 변형 처리는 파일럿 범위 밖(그대로 포함 여부만 본다). 빈 문자열 단어는 무시한다.
//   canOpenDirectChat(input: {
//     openerRole: "student" | "trainer" | "admin";
//     targetRole: "student" | "trainer" | "admin";
//     targetApprovalStatus: "pending" | "approved" | "rejected" | "suspended" | null; // 상대가 트레이너일 때만 값
//     hasEnrollment: boolean;   // 두 사람 사이 수강 관계(enrollments)가 있다
//     hasOpenTicket: boolean;   // 학생에게 이 트레이너의 끝나지 않은 수강권이 있다(AUTH-09)
//     sharesGroupRoom: boolean; // 두 사람이 같은 단체 채팅방의 현재 참여자다
//   }): boolean
//     — 새 1:1 대화를 "사이" 기준으로 열 수 있는지. 차단·탈퇴·자기 자신·이용 제한은 서버가 따로 본다(이 함수 밖).
//       학생 → 트레이너: approved, 또는 suspended이고 hasEnrollment (DM-01)
//       트레이너 → 학생: hasOpenTicket (DM-02, AUTH-09)
//       학생 ↔ 학생: sharesGroupRoom (DM-03)
//       트레이너 ↔ 트레이너, 운영자(어느 쪽이든): false
import * as shared from "@vocals/shared";
import { describe, expect, it } from "vitest";

const exports_ = shared as unknown as Record<string, unknown>;
function fn<T>(name: string): T {
  const value = exports_[name];
  if (typeof value !== "function")
    throw new Error(`@vocals/shared에 함수 ${name}이(가) 없다 (이슈 #84)`);
  return value as T;
}
const normalize = (raw: string) => fn<(r: string) => string | null>("normalizeMessageBody")(raw);
const contains = (body: string, words?: readonly string[]) =>
  words === undefined
    ? fn<(b: string) => boolean>("containsForbiddenWord")(body)
    : fn<(b: string, w: readonly string[]) => boolean>("containsForbiddenWord")(body, words);

type Role = "student" | "trainer" | "admin";
type Approval = "pending" | "approved" | "rejected" | "suspended" | null;
type DmInput = {
  openerRole: Role;
  targetRole: Role;
  targetApprovalStatus: Approval;
  hasEnrollment: boolean;
  hasOpenTicket: boolean;
  sharesGroupRoom: boolean;
};
const can = (o: Partial<DmInput> & Pick<DmInput, "openerRole" | "targetRole">) =>
  fn<(i: DmInput) => boolean>("canOpenDirectChat")({
    targetApprovalStatus: o.targetRole === "trainer" ? "approved" : null,
    hasEnrollment: false,
    hasOpenTicket: false,
    sharesGroupRoom: false,
    ...o,
  });

describe("#84 CHAT-05·DM-04 메시지 글 규칙 normalizeMessageBody — 앞뒤 공백을 지우고 1~1000자", () => {
  it("CHAT-05 MAX_MESSAGE_BODY_LENGTH는 1000이다", () => {
    expect(exports_.MAX_MESSAGE_BODY_LENGTH).toBe(1000);
  });
  it("CHAT-05 앞뒤 공백·탭·줄바꿈을 지우고 가운데는 그대로 둔다", () => {
    expect(normalize("  안녕하세요  ")).toBe("안녕하세요");
    expect(normalize("\n첫 줄\n\n둘째 줄  끝\t")).toBe("첫 줄\n\n둘째 줄  끝");
  });
  it("CHAT-05·DM-04 빈 글, 공백뿐인 글은 보낼 수 없다(null)", () => {
    expect(normalize("")).toBeNull();
    expect(normalize("   ")).toBeNull();
    expect(normalize("\n\t \n")).toBeNull();
  });
  it("CHAT-05 경계: 1자·1000자는 되고 1001자는 안 된다(지운 뒤 길이)", () => {
    const thousand = "가".repeat(1000);
    expect(normalize("가")).toBe("가");
    expect(normalize(thousand)).toBe(thousand);
    expect(normalize(` ${thousand}\n`)).toBe(thousand);
    expect(normalize(`${thousand}가`)).toBeNull();
  });
  it("CHAT-05 글자 수는 코드 포인트로 센다: 이모지 1000개는 되고 1001개는 안 된다", () => {
    const emoji = "😀".repeat(1000);
    expect(normalize(emoji)).toBe(emoji);
    expect(normalize(`${emoji}😀`)).toBeNull();
  });
});

describe("#84 완료 조건 17 CHAT-07·DM-05 금칙어 거르기 containsForbiddenWord", () => {
  it("CHAT-07 금칙어 목록 FORBIDDEN_WORDS는 빈 배열이다(PM 결정, 내용은 출시 전)", () => {
    expect(Array.isArray(exports_.FORBIDDEN_WORDS)).toBe(true);
    expect(exports_.FORBIDDEN_WORDS).toEqual([]);
  });
  it("CHAT-07 기본 목록(빈 목록)이면 어떤 글도 통과한다", () => {
    for (const body of ["안녕하세요", "계좌로 직접 보내 주세요", "😀", "a".repeat(1000)]) {
      expect(contains(body), body).toBe(false);
    }
  });
  it("CHAT-07 빈 목록을 직접 넘겨도 통과한다", () => {
    expect(contains("아무 글", [])).toBe(false);
  });
  it("CHAT-07·DM-05 목록에 단어가 있으면 그 단어가 든 글을 걸러낸다(글 가운데·앞·뒤)", () => {
    const words = ["금칙", "직거래"];
    expect(contains("금칙", words)).toBe(true);
    expect(contains("이건 금칙어예요", words)).toBe(true);
    expect(contains("레슨비 직거래 하실래요?", words)).toBe(true);
    expect(contains("끝에 금칙", words)).toBe(true);
  });
  it("CHAT-07 목록의 단어가 없는 글은 통과한다", () => {
    expect(contains("평범한 인사", ["금칙", "직거래"])).toBe(false);
  });
});

describe("#84 DM-01·DM-02·DM-03 1:1 대화 사이 규칙 canOpenDirectChat", () => {
  it("DM-01 학생 → approved 트레이너는 수강 관계가 없어도 열 수 있다(문의)", () => {
    expect(
      can({ openerRole: "student", targetRole: "trainer", targetApprovalStatus: "approved" }),
    ).toBe(true);
  });
  it("DM-01 학생 → pending·rejected 트레이너는 열 수 없다(수강 관계가 있어도)", () => {
    for (const status of ["pending", "rejected"] as const) {
      expect(
        can({ openerRole: "student", targetRole: "trainer", targetApprovalStatus: status }),
      ).toBe(false);
      expect(
        can({
          openerRole: "student",
          targetRole: "trainer",
          targetApprovalStatus: status,
          hasEnrollment: true,
        }),
      ).toBe(false);
    }
  });
  it("DM-01 학생 → suspended 트레이너는 수강 관계가 있을 때만 열 수 있다", () => {
    expect(
      can({ openerRole: "student", targetRole: "trainer", targetApprovalStatus: "suspended" }),
    ).toBe(false);
    expect(
      can({
        openerRole: "student",
        targetRole: "trainer",
        targetApprovalStatus: "suspended",
        hasEnrollment: true,
      }),
    ).toBe(true);
  });
  it("DM-02·AUTH-09 트레이너 → 학생은 그 학생에게 이 트레이너의 끝나지 않은 수강권이 있을 때만 열 수 있다", () => {
    expect(can({ openerRole: "trainer", targetRole: "student", hasOpenTicket: true })).toBe(true);
    expect(can({ openerRole: "trainer", targetRole: "student", hasEnrollment: true })).toBe(false);
    expect(can({ openerRole: "trainer", targetRole: "student", sharesGroupRoom: true })).toBe(
      false,
    );
    expect(can({ openerRole: "trainer", targetRole: "student" })).toBe(false);
  });
  it("DM-03 학생 ↔ 학생은 같은 단체 채팅방의 현재 참여자일 때만 열 수 있다", () => {
    expect(can({ openerRole: "student", targetRole: "student", sharesGroupRoom: true })).toBe(true);
    expect(can({ openerRole: "student", targetRole: "student" })).toBe(false);
  });
  it("DM-01 트레이너끼리와 운영자(여는 쪽이든 상대든)는 열 수 없다", () => {
    const all = { hasEnrollment: true, hasOpenTicket: true, sharesGroupRoom: true };
    expect(can({ openerRole: "trainer", targetRole: "trainer", ...all })).toBe(false);
    expect(can({ openerRole: "admin", targetRole: "student", ...all })).toBe(false);
    expect(can({ openerRole: "admin", targetRole: "trainer", ...all })).toBe(false);
    expect(
      can({ openerRole: "student", targetRole: "admin", targetApprovalStatus: null, ...all }),
    ).toBe(false);
    expect(
      can({ openerRole: "trainer", targetRole: "admin", targetApprovalStatus: null, ...all }),
    ).toBe(false);
  });
});
