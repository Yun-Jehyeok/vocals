// 인수 테스트: 이슈 #79 파일럿 가입 — 완료 조건 B1~B3(공유 규칙 함수, packages/shared)
// (QA가 개발 전에 쓴다. 개발은 고치지 않는다. 틀렸다고 보면 `[질문] 받는 역할: QA`)
//
// 아래 "기대하는 내보내기"가 이 테스트가 부르는 계약이다(#63·#71·#73 shared-rules와 같은 방식). 입력 필드 이름은 docs/erd.md 컬럼 이름.
// 함수 이름은 문서에 없어 QA가 정했다([질문]으로 확인을 받는다). 가입 서버 함수(complete-signup)와 앱(C-05·T-01)이 같은 함수를 쓴다.
//
// 기대하는 내보내기 (@vocals/shared)
//   SIGNUP_ROLES: readonly ["student", "trainer"]   — 가입으로 만들 수 있는 역할(tech-stack 3.12, 이슈 #79 데이터 변경)
//   normalizeNickname(raw: string): string | null
//     — 앞뒤 공백(String.prototype.trim과 같은 공백)을 지운 뒤 유니코드 코드 포인트 2~12자면 지운 값, 아니면 null
//       (AUTH-06, 팀장 결정 2). 중복 여부는 보지 않는다(2026-11-22 결정)
//   normalizeBusinessInfo(input: { business_type: string; business_registration_no?: string | null }):
//       { business_type: BusinessType; business_registration_no: string | null } | null
//     — individual: 등록번호가 없어야 한다(undefined·null·빈 문자열·공백뿐) → 번호 null
//       sole_proprietor·corporation: 하이픈과 앞뒤 공백을 뺀 값이 숫자 10자리여야 한다 → 그 10자리
//       그 밖(목록에 없는 유형, 자리 수·글자가 틀림)은 null (AUTH-04, 팀장 결정 3. 체크섬은 보지 않는다)
//   landingScreen(input: { hasSession; user; enrollmentCount; trainerApproval?; linkEntry?: boolean }): LandingScreen
//     — #63·#71의 분기에 더해(B3):
//       users 행 없음 → "C-04", 링크 진입(linkEntry true)이면 "C-05" (기존 "signup-pending"은 없어진다)
//       트레이너 pending → "T-02", rejected → "T-02-rejected", approved·suspended → "T-06"(그대로)
//       학생(S-04·S-05)·운영자·탈퇴("role-pending")·세션 없음("C-02")은 그대로
import * as shared from "@vocals/shared";
import { describe, expect, it } from "vitest";

const exports_ = shared as unknown as Record<string, unknown>;
function fn<T>(name: string): T {
  const value = exports_[name];
  if (typeof value !== "function")
    throw new Error(`@vocals/shared에 함수 ${name}이(가) 없다 (이슈 #79 B)`);
  return value as T;
}
const nickname = (raw: string) => fn<(r: string) => string | null>("normalizeNickname")(raw);
type Business = { business_type: string; business_registration_no: string | null };
const business = (input: { business_type: string; business_registration_no?: string | null }) =>
  fn<(i: typeof input) => Business | null>("normalizeBusinessInfo")(input);
type Landing =
  "C-02" | "C-04" | "C-05" | "S-04" | "S-05" | "T-02" | "T-02-rejected" | "T-06" | "role-pending";
type LandingInput = {
  hasSession: boolean;
  user: { role: "student" | "trainer" | "admin"; status: "active" | "withdrawn" } | null;
  enrollmentCount: number;
  trainerApproval?: "pending" | "approved" | "rejected" | "suspended" | null;
  linkEntry?: boolean;
};
const landing = (input: LandingInput) => fn<(i: LandingInput) => Landing>("landingScreen")(input);

// ===========================================================================
// SIGNUP_ROLES
// ===========================================================================

describe("#79 가입 가능한 역할 목록 — AUTH-02 (tech-stack 3.12)", () => {
  it("AUTH-02 SIGNUP_ROLES는 정확히 student·trainer이고 USER_ROLES 안에 있다(admin 없음)", () => {
    const roles = exports_.SIGNUP_ROLES as readonly string[] | undefined;
    expect(Array.isArray(roles)).toBe(true);
    expect([...(roles ?? [])].sort()).toEqual(["student", "trainer"]);
    for (const r of roles ?? []) expect(shared.USER_ROLES as readonly string[]).toContain(r);
  });
});

// ===========================================================================
// B1 닉네임
// ===========================================================================

describe("#79 B1 닉네임 검사·정규화 — AUTH-06 (팀장 결정 2)", () => {
  it.each([
    ["2자", "가나", "가나"],
    ["12자", "가나다라마바사아자차카타", "가나다라마바사아자차카타"],
    ["앞뒤 공백을 지워 2자", "  가나  ", "가나"],
    ["앞뒤 탭·줄바꿈을 지움", "\t노래고래\n", "노래고래"],
    ["앞뒤 공백을 지워 12자", " 가나다라마바사아자차카타 ", "가나다라마바사아자차카타"],
    ["가운데 공백은 그대로", " 노래 하는 고래 ", "노래 하는 고래"],
    ["영문·숫자", "vocal99", "vocal99"],
    ["이모지 12개(UTF-16 24단위, 코드 포인트 12)", "😀".repeat(12), "😀".repeat(12)],
    ["이모지 2개", "🎤🎵", "🎤🎵"],
  ])("AUTH-06 %s → 통과하고 지운 값", (_name, raw, expected) => {
    expect(nickname(raw)).toBe(expected);
  });
  it.each([
    ["빈 문자열", ""],
    ["공백뿐", "    "],
    ["1자", "가"],
    ["공백을 지우면 1자", "  가  "],
    ["13자", "가나다라마바사아자차카타파"],
    ["공백을 지워도 13자", "  가나다라마바사아자차카타파  "],
    ["이모지 13개", "😀".repeat(13)],
    ["이모지 1개(UTF-16 2단위지만 1자)", "😀"],
  ])("AUTH-06 %s → null", (_name, raw) => {
    expect(nickname(raw)).toBeNull();
  });
  it("AUTH-06 다른 사람과 같은 닉네임도 통과한다(중복 허용 — 함수는 다른 사람을 보지 않는다)", () => {
    expect(nickname("노래하는 고래")).toBe("노래하는 고래");
    expect(nickname("노래하는 고래")).toBe("노래하는 고래");
  });
});

// ===========================================================================
// B2 사업자 정보
// ===========================================================================

describe("#79 B2 사업자 정보 검사 — AUTH-04 (팀장 결정 3)", () => {
  it.each([
    ["개인, 번호 없음(undefined)", { business_type: "individual" }, null],
    ["개인, 번호 null", { business_type: "individual", business_registration_no: null }, null],
    ["개인, 빈 문자열", { business_type: "individual", business_registration_no: "" }, null],
    ["개인, 공백뿐", { business_type: "individual", business_registration_no: "   " }, null],
  ])("AUTH-04 %s → 통과, 번호 null", (_name, input, no) => {
    expect(business(input)).toEqual({ business_type: "individual", business_registration_no: no });
  });
  it.each([
    ["개인사업자, 하이픈", "sole_proprietor", "123-45-67890", "1234567890"],
    ["개인사업자, 숫자만", "sole_proprietor", "1234567890", "1234567890"],
    ["개인사업자, 앞뒤 공백", "sole_proprietor", " 123-45-67890 ", "1234567890"],
    ["법인, 하이픈", "corporation", "220-81-12345", "2208112345"],
    ["법인, 0으로 시작", "corporation", "012-34-56789", "0123456789"],
    [
      "체크섬이 맞지 않아도 통과(체크섬은 보지 않는다)",
      "corporation",
      "111-11-11111",
      "1111111111",
    ],
  ])("AUTH-04 %s → 통과, 하이픈을 뺀 숫자 10자리", (_name, type, raw, stored) => {
    expect(business({ business_type: type, business_registration_no: raw })).toEqual({
      business_type: type,
      business_registration_no: stored,
    });
  });
  it.each([
    [
      "개인인데 번호가 있음",
      { business_type: "individual", business_registration_no: "1234567890" },
    ],
    ["개인사업자인데 번호 없음", { business_type: "sole_proprietor" }],
    [
      "개인사업자인데 번호 null",
      { business_type: "sole_proprietor", business_registration_no: null },
    ],
    ["법인인데 빈 문자열", { business_type: "corporation", business_registration_no: "" }],
    ["9자리", { business_type: "sole_proprietor", business_registration_no: "123-45-6789" }],
    ["11자리", { business_type: "corporation", business_registration_no: "123-45-678901" }],
    [
      "글자 O가 섞임",
      { business_type: "sole_proprietor", business_registration_no: "123-45-6789O" },
    ],
    ["가운데 공백", { business_type: "sole_proprietor", business_registration_no: "123 45 67890" }],
    [
      "전각 숫자",
      { business_type: "sole_proprietor", business_registration_no: "１２３４５６７８９０" },
    ],
    ["목록에 없는 유형", { business_type: "freelancer", business_registration_no: "1234567890" }],
    ["빈 유형", { business_type: "", business_registration_no: null }],
  ])("AUTH-04 %s → null", (_name, input) => {
    expect(business(input)).toBeNull();
  });
  it("AUTH-04 유형 목록은 BUSINESS_TYPES와 같다(세 유형 모두 받는 짝이 있다)", () => {
    const ok = shared.BUSINESS_TYPES.filter((t) =>
      business({
        business_type: t,
        business_registration_no: t === "individual" ? null : "1234567890",
      }),
    );
    expect([...ok].sort()).toEqual([...shared.BUSINESS_TYPES].sort());
  });
});

// ===========================================================================
// B3 로그인 뒤 갈 화면
// ===========================================================================

describe("#79 B3 로그인 뒤 갈 화면 — AUTH-02, AUTH-05 (2026-12-08 결정 (3), 팀장 결정 1·5)", () => {
  const active = (role: "student" | "trainer" | "admin") => ({ role, status: "active" as const });
  const trainerWith = (trainerApproval: "pending" | "approved" | "rejected" | "suspended" | null) =>
    landing({ hasSession: true, user: active("trainer"), enrollmentCount: 0, trainerApproval });

  it("AUTH-02 users 행이 없으면 C-04(직접 설치)", () => {
    expect(landing({ hasSession: true, user: null, enrollmentCount: 0 })).toBe("C-04");
    expect(landing({ hasSession: true, user: null, enrollmentCount: 0, linkEntry: false })).toBe(
      "C-04",
    );
  });
  it("AUTH-02 users 행이 없고 링크로 들어왔으면 C-05(학생으로 고정)", () => {
    expect(landing({ hasSession: true, user: null, enrollmentCount: 0, linkEntry: true })).toBe(
      "C-05",
    );
  });
  it("AUTH-05 트레이너 pending → T-02", () => {
    expect(trainerWith("pending")).toBe("T-02");
  });
  it("AUTH-05 트레이너 rejected → T-02 거절 상태(T-02-rejected)", () => {
    expect(trainerWith("rejected")).toBe("T-02-rejected");
  });
  it.each(["approved", "suspended"] as const)("AUTH-02 트레이너 %s → T-06(그대로)", (a) => {
    expect(trainerWith(a)).toBe("T-06");
  });
  it("AUTH-02 회귀: 세션 없음 → C-02(링크 진입이어도)", () => {
    expect(landing({ hasSession: false, user: null, enrollmentCount: 0 })).toBe("C-02");
    expect(landing({ hasSession: false, user: null, enrollmentCount: 0, linkEntry: true })).toBe(
      "C-02",
    );
  });
  it("AUTH-02 회귀: 학생 수강 관계 0개 → S-05, 1개 이상 → S-04(링크 진입 표시는 가입한 사람에게 쓰이지 않는다)", () => {
    expect(landing({ hasSession: true, user: active("student"), enrollmentCount: 0 })).toBe("S-05");
    expect(landing({ hasSession: true, user: active("student"), enrollmentCount: 2 })).toBe("S-04");
    expect(
      landing({ hasSession: true, user: active("student"), enrollmentCount: 0, linkEntry: true }),
    ).toBe("S-05");
  });
  it("AUTH-02 AUTH-07 회귀: 운영자·탈퇴 계정은 그대로 준비 중 자리 표시(role-pending)", () => {
    expect(landing({ hasSession: true, user: active("admin"), enrollmentCount: 0 })).toBe(
      "role-pending",
    );
    expect(
      landing({
        hasSession: true,
        user: { role: "student", status: "withdrawn" },
        enrollmentCount: 1,
      }),
    ).toBe("role-pending");
    expect(
      landing({
        hasSession: true,
        user: { role: "trainer", status: "withdrawn" },
        enrollmentCount: 0,
        trainerApproval: "pending",
      }),
    ).toBe("role-pending");
  });
  it("AUTH-02 C-04·C-05는 users 행이 없을 때만: users 행이 있으면 링크 진입이어도 C-04·C-05가 아니다", () => {
    const all: Landing[] = [];
    for (const role of ["student", "trainer", "admin"] as const)
      for (const status of ["active", "withdrawn"] as const)
        for (const trainerApproval of [
          "pending",
          "approved",
          "rejected",
          "suspended",
          null,
        ] as const)
          for (const linkEntry of [true, false])
            all.push(
              landing({
                hasSession: true,
                user: { role, status },
                enrollmentCount: 0,
                trainerApproval,
                linkEntry,
              }),
            );
    expect(all.filter((s) => s === "C-04" || s === "C-05")).toEqual([]);
  });
});
