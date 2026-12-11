// 인수 테스트: 이슈 #63 첫 흐름 화면 — 완료 조건 B(공유 규칙 함수, packages/shared)
// (QA가 개발 전에 쓴다. 개발은 고치지 않는다. 틀렸다고 보면 `[질문] 받는 역할: QA`)
//
// 규칙은 packages/shared의 순수 함수로 만든다(CLAUDE.md 도메인 규칙). 개발 전에는 함수가 없어 모두 실패한다.
// 아래 "기대하는 내보내기"가 이 테스트가 부르는 계약이다. 이름·입력이 다르게 필요하면 [질문] 받는 역할: QA.
//   입력 필드 이름은 docs/erd.md의 컬럼 이름을 그대로 쓴다(CLAUDE.md 이름 규칙).
//
// 기대하는 내보내기 (@vocals/shared)
//   perSessionPrice(product: { ticket_type: "regular" | "single"; price: number; session_count: number }): number
//     — 1회당 가격. 정기권 price ÷ session_count(나누기만, 반올림·버림 없음), 일회권 price (MKT-02)
//   cheapestPerSessionPrice(products: { ticket_type; price; session_count; active: boolean; lesson_type }[]): number | null
//     — 판매 중(active) 상품의 1회당 가격 최솟값(1:1·그룹 모두), 없으면 null (MKT-02)
//   PRICE_BANDS: readonly { label: string }[] — 화면 순서대로 "전체", "3만 원 미만", "3만~5만 원", "5만~7만 원", "7만 원 이상"
//     (design S-20 가격대 시트 문구)
//   matchesPriceBand(cheapest: number | null, band: (typeof PRICE_BANDS)[number]): boolean (MKT-02, 2026-11-22 결정)
//   TRAINER_SORTS: readonly { label: string }[] — "후기 많은 순"(기본, 맨 앞), "가격 낮은 순", "최근 가입순" (design S-20 정렬 시트)
//   sortTrainers<T extends TrainerForSort>(trainers: T[], sort: (typeof TRAINER_SORTS)[number]): T[] — 새 배열 (MKT-04)
//     TrainerForSort = { user_id: string; approved_at: string; lesson_products: 상품[]; reviews: { hidden: boolean }[] }
//   homeworkState(input: { due_at: string; submission_count: number }, now: Date):
//     { submitted: boolean; deadline: "due_soon" | "overdue" | null } (HW-11, 2026-11-22 결정)
//   sortPendingHomeworks<T extends { due_at: string }>(homeworks: T[], now: Date): T[] — 미제출 숙제 정렬, 새 배열 (HW-11, design S-13)
//   landingScreen(input: { hasSession: boolean; user: { role: "student" | "trainer" | "admin"; status: "active" | "withdrawn" } | null;
//     enrollmentCount: number }): "C-02" | "C-04" | "S-04" | "S-05" | "role-pending" (AUTH-02, screens 1장, 결정 후보 1)
//     (#79 B3: users 행 없음은 "가입 이어서 하기"(signup-pending) 대신 C-04. 79-shared-rules.test.ts, #79 QA가 고침)
//   알림 종류 상수: 값 "feedback_added"가 내보내기(문자열이나 객체·배열의 값) 어딘가에 있다 (erd 8장, 이슈 #63 데이터 변경)
import * as shared from "@vocals/shared";
import { describe, expect, it } from "vitest";

type TicketType = "regular" | "single";
type Product = {
  ticket_type: TicketType;
  price: number;
  session_count: number;
  active: boolean;
  lesson_type: "private" | "group";
};
type Band = { label: string };
type Sort = { label: string };
type TrainerForSort = {
  user_id: string;
  approved_at: string;
  lesson_products: Product[];
  reviews: { hidden: boolean }[];
};
type HomeworkState = { submitted: boolean; deadline: "due_soon" | "overdue" | null };
type Landing = "C-02" | "C-04" | "S-04" | "S-05" | "role-pending";

const exports_ = shared as unknown as Record<string, unknown>;

/** 내보내기를 이름으로 꺼낸다. 없으면(개발 전) 이름을 밝히고 실패한다 */
function fn<T>(name: string): T {
  const value = exports_[name];
  if (typeof value !== "function") {
    throw new Error(`@vocals/shared에 함수 ${name}이(가) 없다 (이슈 #63 B)`);
  }
  return value as T;
}
function constant<T>(name: string): T {
  const value = exports_[name];
  if (value === undefined) throw new Error(`@vocals/shared에 상수 ${name}이(가) 없다 (이슈 #63 B)`);
  return value as T;
}

const perSessionPrice = (p: Pick<Product, "ticket_type" | "price" | "session_count">) =>
  fn<(p: Pick<Product, "ticket_type" | "price" | "session_count">) => number>("perSessionPrice")(p);
const cheapest = (ps: Product[]) =>
  fn<(ps: Product[]) => number | null>("cheapestPerSessionPrice")(ps);
const bands = () => constant<readonly Band[]>("PRICE_BANDS");
const band = (label: string) => {
  const found = bands().find((b) => b.label === label);
  if (!found) throw new Error(`PRICE_BANDS에 "${label}"이(가) 없다`);
  return found;
};
const matches = (value: number | null, label: string) =>
  fn<(v: number | null, b: Band) => boolean>("matchesPriceBand")(value, band(label));
const sorts = () => constant<readonly Sort[]>("TRAINER_SORTS");
const sortBy = (label: string) => {
  const found = sorts().find((s) => s.label === label);
  if (!found) throw new Error(`TRAINER_SORTS에 "${label}"이(가) 없다`);
  return found;
};
const sortTrainers = (ts: TrainerForSort[], label: string) =>
  fn<(t: TrainerForSort[], s: Sort) => TrainerForSort[]>("sortTrainers")(ts, sortBy(label)).map(
    (t) => t.user_id,
  );
const state = (dueAt: string, submissionCount: number, now: Date) =>
  fn<(i: { due_at: string; submission_count: number }, n: Date) => HomeworkState>("homeworkState")(
    { due_at: dueAt, submission_count: submissionCount },
    now,
  );
const landing = (input: {
  hasSession: boolean;
  user: { role: "student" | "trainer" | "admin"; status: "active" | "withdrawn" } | null;
  enrollmentCount: number;
}) => fn<(i: typeof input) => Landing>("landingScreen")(input);

const regular = (price: number, count: number, extra: Partial<Product> = {}): Product => ({
  ticket_type: "regular",
  price,
  session_count: count,
  active: true,
  lesson_type: "private",
  ...extra,
});
const single = (price: number, extra: Partial<Product> = {}): Product => ({
  ticket_type: "single",
  price,
  session_count: 1,
  active: true,
  lesson_type: "private",
  ...extra,
});

// ===========================================================================
// B1 1회당 가격
// ===========================================================================

describe("#63 B1 1회당 가격·가장 싼 1회당 가격 — MKT-02", () => {
  it("MKT-02 정기권 200,000원·4회 → 50,000", () => {
    expect(perSessionPrice(regular(200_000, 4))).toBe(50_000);
  });
  it("MKT-02 일회권 60,000원 → 60,000", () => {
    expect(perSessionPrice(single(60_000))).toBe(60_000);
  });
  it("MKT-02 나누어떨어지지 않으면 나눈 정확한 값(200,000원·7회 = 200000/7)", () => {
    expect(perSessionPrice(regular(200_000, 7))).toBeCloseTo(200_000 / 7, 9);
    expect(perSessionPrice(regular(200_000, 7))).not.toBe(28_571);
  });
  it("MKT-02 가장 싼 1회당 가격은 판매 중 상품(1:1·그룹 모두) 중 최솟값", () => {
    const products = [
      single(60_000),
      regular(200_000, 4), // 50,000
      regular(360_000, 8, { lesson_type: "group" }), // 45,000 (그룹)
      regular(120_000, 4, { active: false }), // 30,000 — 판매 중지라 빠진다
    ];
    expect(cheapest(products)).toBe(45_000);
  });
  it("MKT-02 판매 중 상품이 없으면 값 없음(null)", () => {
    expect(cheapest([])).toBeNull();
    expect(cheapest([single(40_000, { active: false })])).toBeNull();
  });
});

// ===========================================================================
// B2 가격대 구간
// ===========================================================================

describe("#63 B2 가격대 구간(아래 값 포함, 위 값 미포함) — MKT-02", () => {
  it("MKT-02 구간은 화면 순서대로 전체 · 3만 원 미만 · 3만~5만 원 · 5만~7만 원 · 7만 원 이상", () => {
    expect(bands().map((b) => b.label)).toEqual([
      "전체",
      "3만 원 미만",
      "3만~5만 원",
      "5만~7만 원",
      "7만 원 이상",
    ]);
  });

  const LABELS = ["3만 원 미만", "3만~5만 원", "5만~7만 원", "7만 원 이상"] as const;
  it.each([
    [29_999, "3만 원 미만"],
    [30_000, "3만~5만 원"],
    [49_999, "3만~5만 원"],
    [50_000, "5만~7만 원"],
    [69_999, "5만~7만 원"],
    [70_000, "7만 원 이상"],
    [150_000, "7만 원 이상"],
    [0, "3만 원 미만"],
  ])("MKT-02 1회당 %d원은 '%s' 한 구간에만 든다", (value, expected) => {
    for (const label of LABELS) expect(matches(value, label), label).toBe(label === expected);
    expect(matches(value, "전체")).toBe(true);
  });

  it("MKT-02 나누어떨어지지 않는 값도 반올림 없이 구간을 정한다: 200,000원·7회(28,571.4…)는 3만 원 미만", () => {
    const value = cheapest([regular(200_000, 7)]);
    expect(matches(value, "3만 원 미만")).toBe(true);
    expect(matches(value, "3만~5만 원")).toBe(false);
  });

  it("MKT-02 경계 바로 아래의 나눗셈 값: 299,999원·10회(29,999.9)는 3만 원 미만, 350,000원·7회(50,000)는 5만~7만 원", () => {
    expect(matches(cheapest([regular(299_999, 10)]), "3만 원 미만")).toBe(true);
    expect(matches(cheapest([regular(299_999, 10)]), "3만~5만 원")).toBe(false);
    expect(matches(cheapest([regular(350_000, 7)]), "5만~7만 원")).toBe(true);
  });

  it("MKT-02 상품이 없는 트레이너(null)는 '전체'에서만 나온다", () => {
    expect(matches(null, "전체")).toBe(true);
    for (const label of LABELS) expect(matches(null, label), label).toBe(false);
  });
});

// ===========================================================================
// B3 정렬
// ===========================================================================

describe("#63 B3 트레이너 목록 정렬 — MKT-04 (결정 후보 2·3: 최근 가입순 = approved_at 내림차순, 후기 수는 hidden = false만)", () => {
  const reviews = (visible: number, hidden = 0) => [
    ...Array.from({ length: visible }, () => ({ hidden: false })),
    ...Array.from({ length: hidden }, () => ({ hidden: true })),
  ];
  const trainer = (
    id: string,
    approvedAt: string,
    products: Product[],
    rv: { hidden: boolean }[],
  ): TrainerForSort => ({
    user_id: id,
    approved_at: approvedAt,
    lesson_products: products,
    reviews: rv,
  });

  // A: 후기 3(+가린 5) · 1회 50,000 · 11-01 승인
  // B: 후기 5 · 1회 40,000 · 11-03 승인
  // C: 후기 3 · 상품 없음 · 11-05 승인 (후기 수 A와 동률 → 최근 가입순으로 C 먼저)
  // D: 후기 0 · 1회 40,000 · 11-04 승인 (가격 B와 동률 → 최근 가입순으로 D 먼저)
  // E: 후기 0 · 1회 30,000(판매 중지 20,000은 무시) · 10-01 승인
  const T = [
    trainer("A", "2026-11-01T00:00:00Z", [regular(200_000, 4)], reviews(3, 5)),
    trainer("B", "2026-11-03T00:00:00Z", [single(40_000)], reviews(5)),
    trainer("C", "2026-11-05T00:00:00Z", [], reviews(3)),
    trainer("D", "2026-11-04T00:00:00Z", [regular(160_000, 4)], reviews(0)),
    trainer(
      "E",
      "2026-10-01T00:00:00Z",
      [single(30_000), single(20_000, { active: false })],
      reviews(0),
    ),
  ];

  it("MKT-04 정렬은 화면 순서대로 후기 많은 순(기본) · 가격 낮은 순 · 최근 가입순", () => {
    expect(sorts().map((s) => s.label)).toEqual(["후기 많은 순", "가격 낮은 순", "최근 가입순"]);
  });
  it("MKT-04 후기 많은 순: 가린 후기는 세지 않고, 동률은 최근 가입순", () => {
    expect(sortTrainers(T, "후기 많은 순")).toEqual(["B", "C", "A", "D", "E"]);
  });
  it("MKT-04 가격 낮은 순: 가장 싼 1회당 가격 오름차순, 값 없음은 맨 뒤, 동률은 최근 가입순", () => {
    expect(sortTrainers(T, "가격 낮은 순")).toEqual(["E", "D", "B", "A", "C"]);
  });
  it("MKT-04 가격 낮은 순은 나눈 정확한 값으로 비교한다(200,000원·7회 28,571.4… < 일회권 28,572원)", () => {
    const x = trainer("X", "2026-11-01T00:00:00Z", [single(28_572)], []);
    const y = trainer("Y", "2026-10-01T00:00:00Z", [regular(200_000, 7)], []);
    expect(sortTrainers([x, y], "가격 낮은 순")).toEqual(["Y", "X"]);
  });
  it("MKT-04 최근 가입순: approved_at 내림차순", () => {
    expect(sortTrainers(T, "최근 가입순")).toEqual(["C", "D", "B", "A", "E"]);
  });
  it("MKT-04 입력 배열을 바꾸지 않는다", () => {
    const before = T.map((t) => t.user_id);
    sortTrainers(T, "가격 낮은 순");
    expect(T.map((t) => t.user_id)).toEqual(before);
  });
});

// ===========================================================================
// B4 숙제 상태·마감 배지
// ===========================================================================

describe("#63 B4 숙제 상태·마감 배지 — HW-11 (2026-11-22 결정)", () => {
  const NOW = new Date("2026-11-23T03:00:00Z"); // 2026-11-23 12:00 KST
  const after = (ms: number) => new Date(NOW.getTime() + ms).toISOString();
  const H = 3_600_000;

  it("HW-11 제출이 1개 이상이면 제출됨이고 마감 배지가 없다(마감이 지났어도)", () => {
    expect(state(after(-48 * H), 1, NOW)).toEqual({ submitted: true, deadline: null });
    expect(state(after(2 * H), 3, NOW)).toEqual({ submitted: true, deadline: null });
  });
  it("HW-11 제출이 없고 마감이 24시간보다 많이 남으면 미제출, 배지 없음", () => {
    expect(state(after(24 * H + 1000), 0, NOW)).toEqual({ submitted: false, deadline: null });
  });
  it("HW-11 정확히 24시간 남음은 마감 임박", () => {
    expect(state(after(24 * H), 0, NOW)).toEqual({ submitted: false, deadline: "due_soon" });
  });
  it("HW-11 1초 남음은 마감 임박", () => {
    expect(state(after(1000), 0, NOW)).toEqual({ submitted: false, deadline: "due_soon" });
  });
  it("HW-11 마감 시각과 같은 때는 마감 지남", () => {
    expect(state(after(0), 0, NOW)).toEqual({ submitted: false, deadline: "overdue" });
  });
  it("HW-11 마감이 지났으면 마감 지남", () => {
    expect(state(after(-1000), 0, NOW)).toEqual({ submitted: false, deadline: "overdue" });
  });
  it("HW-11 +09:00 표기 마감도 같은 시각으로 본다(2026-11-24 12:00+09 = 정확히 24시간 뒤)", () => {
    expect(state("2026-11-24T12:00:00+09:00", 0, NOW)).toEqual({
      submitted: false,
      deadline: "due_soon",
    });
  });
});

// ===========================================================================
// B5 미제출 정렬
// ===========================================================================

describe("#63 B5 미제출 숙제 정렬: 마감 지남 → 마감 임박 → 마감 가까운 순 — HW-11 (design S-13, S-04)", () => {
  const NOW = new Date("2026-11-23T03:00:00Z");
  const H = 3_600_000;
  const at = (hours: number) => new Date(NOW.getTime() + hours * H).toISOString();
  const sortPending = (items: { id: string; due_at: string }[]) =>
    fn<(h: { id: string; due_at: string }[], n: Date) => { id: string; due_at: string }[]>(
      "sortPendingHomeworks",
    )(items, NOW).map((h) => h.id);

  it("HW-11 지남이 맨 앞, 그다음 임박(가까운 순), 그다음 나머지(가까운 순)", () => {
    const items = [
      { id: "far", due_at: at(72) },
      { id: "soon2", due_at: at(20) },
      { id: "over", due_at: at(-5) },
      { id: "near", due_at: at(30) },
      { id: "soon1", due_at: at(2) },
    ];
    expect(sortPending(items)).toEqual(["over", "soon1", "soon2", "near", "far"]);
  });
  it("HW-11 정확히 24시간 남은 숙제는 임박 묶음, 마감 시각과 같은 숙제는 지남 묶음", () => {
    const items = [
      { id: "edge24", due_at: at(24) },
      { id: "now", due_at: at(0) },
      { id: "later", due_at: at(25) },
    ];
    expect(sortPending(items)).toEqual(["now", "edge24", "later"]);
  });
  it("HW-11 마감 지남이 여러 개여도 모두 임박보다 앞이다", () => {
    const items = [
      { id: "soon", due_at: at(1) },
      { id: "over1", due_at: at(-1) },
      { id: "over2", due_at: at(-100) },
    ];
    const order = sortPending(items);
    expect(order.slice(0, 2).sort()).toEqual(["over1", "over2"]);
    expect(order[2]).toBe("soon");
  });
});

// ===========================================================================
// B6 로그인 뒤 갈 화면
// ===========================================================================

describe("#63 B6 로그인 뒤 갈 화면 — AUTH-02 (screens 1장, 결정 후보 1)", () => {
  const active = (role: "student" | "trainer" | "admin") => ({ role, status: "active" as const });

  it("AUTH-02 세션 없음 → C-02", () => {
    expect(landing({ hasSession: false, user: null, enrollmentCount: 0 })).toBe("C-02");
  });
  it("AUTH-02 users 행 없음 → C-04 역할 선택(#79 B3, 파일럿 가입)", () => {
    expect(landing({ hasSession: true, user: null, enrollmentCount: 0 })).toBe("C-04");
  });
  it("AUTH-02 학생이고 수강 관계 0개 → S-05", () => {
    expect(landing({ hasSession: true, user: active("student"), enrollmentCount: 0 })).toBe("S-05");
  });
  it("AUTH-02 학생이고 수강 관계 1개 이상 → S-04", () => {
    expect(landing({ hasSession: true, user: active("student"), enrollmentCount: 1 })).toBe("S-04");
    expect(landing({ hasSession: true, user: active("student"), enrollmentCount: 3 })).toBe("S-04");
  });
  it("AUTH-02 트레이너·운영자 → 역할 화면 준비 중 자리 표시", () => {
    expect(landing({ hasSession: true, user: active("trainer"), enrollmentCount: 0 })).toBe(
      "role-pending",
    );
    expect(landing({ hasSession: true, user: active("admin"), enrollmentCount: 0 })).toBe(
      "role-pending",
    );
  });
  it("AUTH-02 탈퇴(withdrawn) 계정은 학생이어도 준비 중 자리 표시 (결정 후보 1)", () => {
    expect(
      landing({
        hasSession: true,
        user: { role: "student", status: "withdrawn" },
        enrollmentCount: 2,
      }),
    ).toBe("role-pending");
  });
});

// ===========================================================================
// 알림 종류 상수
// ===========================================================================

describe("#63 알림 종류 상수 feedback_added — NOTI-02 (erd 8장, 결정 후보 5)", () => {
  it("NOTI-02 packages/shared 내보내기에 값 'feedback_added'가 있다", () => {
    const found = (value: unknown, depth = 0): boolean => {
      if (value === "feedback_added") return true;
      if (depth > 2 || value === null || typeof value !== "object") return false;
      return Object.values(value as Record<string, unknown>).some((v) => found(v, depth + 1));
    };
    expect(Object.values(exports_).some((v) => found(v))).toBe(true);
  });
});
