// 인수 테스트: 이슈 #76 영상 업로드·재생(Mux) — 완료 조건 15·16(DB 검사, 새 마이그레이션)·17(공유 규칙 packages/shared)
// (QA가 개발 전에 쓴다. 개발은 고치지 않는다. 틀렸다고 보면 `[질문] 받는 역할: QA`)
//
// 근거: 이슈 #76 완료 조건 15~17, 팀장 결정 2026-12-11 #76 (3)(6)(9), docs/erd.md 5장 "DB 제약"(homework_videos·submissions),
//   PRD HW-05, HW-08, HW-13
//
// ---------------------------------------------------------------------------
// 기대하는 내보내기 (@vocals/shared). 함수 이름은 문서에 없어 QA가 정했다(#73·#79·#81·#82 shared-rules와 같은 방식).
// 서버 함수(mux-webhook)와 앱(S-15·T-15 갤러리 길이 검사)이 같은 함수를 쓴다(CLAUDE.md 도메인 규칙).
// ---------------------------------------------------------------------------
//   allowedVideoDurationSec(rawSeconds: number): number | null
//     — Mux 길이(초, 소수)를 반올림(.5는 올림)해 1~300(MAX_VIDEO_DURATION_SEC)이면 그 정수, 아니면 null("허용 안 됨") (HW-08)
//       숫자가 아니거나 유한하지 않거나 음수면 null.
//
// DB 검사는 서버(service_role)로도 걸린다(erd 5장 "서버 쓰기에도 걸린다"). 그래서 서버와 클라이언트 두 경로로 본다.
// "기존 행은 그대로 둔다"(erd 5장): 이미 있는 행에 검사를 걸어 마이그레이션이 실패하지 않게 하는 것은 개발이 고른다.
import * as shared from "@vocals/shared";
import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { asUser, service } from "../helpers/db.ts";
import { attemptWrite } from "../helpers/rls-matrix.ts";
import { HW, U, V, createBundle76Db, uuid76 } from "./76-fixture.ts";

const exports_ = shared as unknown as Record<string, unknown>;
function fn<T>(name: string): T {
  const value = exports_[name];
  if (typeof value !== "function")
    throw new Error(`@vocals/shared에 함수 ${name}이(가) 없다 (이슈 #76)`);
  return value as T;
}
const allowed = (raw: number) => fn<(r: number) => number | null>("allowedVideoDurationSec")(raw);

let db: PGlite;
beforeAll(async () => {
  db = await createBundle76Db();
});
afterAll(async () => {
  await db?.close();
});

// ===========================================================================
// 15. homework_videos에는 ready 예시 영상만
// ===========================================================================

describe("#76 15 HW-05 homework_videos에 ready가 아닌 예시 영상을 붙이면 DB가 거절하고, 숨긴 ready 예시 영상은 붙는다", () => {
  // HW1(T1의 숙제)에 아직 붙지 않은 T1의 예시 영상
  const attach = (actor: typeof service, videoId: string) =>
    attemptWrite(db, actor, {
      sql: `insert into public.homework_videos (homework_id, video_id) values ($1, $2)`,
      params: [HW.HW1, videoId],
    });

  it.each([
    ["서버(service_role)", service],
    ["숙제 트레이너(T1)", asUser(U.T1)],
  ] as const)("HW-05 %s: uploading 예시 영상(EX_UPLOADING)은 거절", async (_l, actor) => {
    expect(await attach(actor, V.EX_UPLOADING)).toBe("reject");
  });

  it("HW-05 서버: failed 예시 영상도 거절", async () => {
    const failedId = uuid76(201);
    const r = await attemptWrite(db, service, {
      sql: `insert into public.homework_videos (homework_id, video_id) values ($1, $2)`,
      params: [HW.HW1, failedId],
      setup: async (tx) => {
        await tx.query(
          `insert into public.videos (id, owner_id, purpose, upload_status) values ($1, $2, 'example', 'failed')`,
          [failedId, U.T1],
        );
      },
    });
    expect(r).toBe("reject");
  });

  it.each([
    ["서버(service_role)", service],
    ["숙제 트레이너(T1)", asUser(U.T1)],
  ] as const)("HW-05 %s: ready 예시 영상(EX_FREE)은 붙는다(짝)", async (_l, actor) => {
    expect(await attach(actor, V.EX_FREE)).toBe("allow");
  });

  it.each([
    ["서버(service_role)", service],
    ["숙제 트레이너(T1)", asUser(U.T1)],
  ] as const)(
    "HW-05 %s: 보관함에서 숨긴 ready 예시 영상(EX_HIDDEN)도 붙는다",
    async (_l, actor) => {
      expect(await attach(actor, V.EX_HIDDEN)).toBe("allow");
    },
  );

  it("HW-05 이미 있는 행(준비 데이터 HW2–EX2 등)은 그대로 남는다", async () => {
    const r = await db.query(`select 1 from public.homework_videos where homework_id = $1`, [
      HW.HW2,
    ]);
    expect(r.rows.length).toBe(2);
  });
});

// ===========================================================================
// 16. submissions.question
// ===========================================================================

describe("#76 16 HW-13 submissions.question은 null이나 앞뒤 공백 없는 1~500자만 들어간다", () => {
  // 학생A의 제출 전 ready 연습 영상 PA2로 HW1 제출
  const submit = (actor: typeof service, question: string | null) =>
    attemptWrite(db, actor, {
      sql: `insert into public.submissions (homework_id, student_id, video_id, question) values ($1, $2, $3, $4)`,
      params: [HW.HW1, U.SA, V.PA2, question],
    });
  const actors = [
    ["학생A(클라이언트)", asUser(U.SA)],
    ["서버(service_role)", service],
  ] as const;

  it.each(actors)("HW-13 %s: 질문 없음(null)은 들어간다", async (_l, actor) => {
    expect(await submit(actor, null)).toBe("allow");
  });
  it.each(actors)("HW-13 %s: 1자·500자는 들어간다", async (_l, actor) => {
    expect(await submit(actor, "음")).toBe("allow");
    expect(await submit(actor, "가".repeat(500))).toBe("allow");
  });
  it.each(actors)("HW-13 %s: 가운데 공백·줄바꿈은 괜찮다", async (_l, actor) => {
    expect(await submit(actor, "고음에서\n목이 조여요 어떻게 할까요?")).toBe("allow");
  });
  it.each(actors)("HW-13 %s: 501자는 거절", async (_l, actor) => {
    expect(await submit(actor, "가".repeat(501))).toBe("reject");
  });
  it.each(actors)("HW-13 %s: 빈 글은 거절", async (_l, actor) => {
    expect(await submit(actor, "")).toBe("reject");
  });
  it.each(actors)("HW-13 %s: 공백만 있는 글은 거절", async (_l, actor) => {
    expect(await submit(actor, "   ")).toBe("reject");
  });
  it.each(actors)(
    "HW-13 %s: 앞뒤 공백(앞 공백·뒤 공백·뒤 줄바꿈·앞 탭)이 있는 글은 거절",
    async (_l, actor) => {
      for (const q of [" 질문", "질문 ", "질문\n", "\t질문"]) {
        expect({ q, r: await submit(actor, q) }).toEqual({ q, r: "reject" });
      }
    },
  );
});

// ===========================================================================
// 17. 길이 규칙 함수
// ===========================================================================

describe("#76 17 HW-08 allowedVideoDurationSec: Mux 길이를 반올림해 1~300이면 그 값, 아니면 허용 안 됨(null)", () => {
  it.each<[number, number | null]>([
    [0.4, null],
    [0.49, null],
    [0.5, 1],
    [1, 1],
    [41.6, 42],
    [59.5, 60],
    [299.5, 300],
    [300, 300],
    [300.49, 300],
    [300.5, null],
    [301, null],
    [0, null],
    [-1, null],
    [3600, null],
  ])("HW-08 %s초 → %s", (raw, expected) => {
    expect(allowed(raw)).toBe(expected);
  });

  it.each([Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY])(
    "HW-08 숫자가 아닌 값(%s) → null",
    (raw) => {
      expect(allowed(raw)).toBeNull();
    },
  );

  it("HW-08 상한은 MAX_VIDEO_DURATION_SEC(300)와 같다", () => {
    expect(exports_.MAX_VIDEO_DURATION_SEC).toBe(300);
    expect(allowed(300)).toBe(exports_.MAX_VIDEO_DURATION_SEC);
  });
});
