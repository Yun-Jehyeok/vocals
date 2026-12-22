// 인수 테스트: 이슈 #178 회차 시간 변경 쓰기 경로를 서버 함수로 옮긴다 — 완료 조건 14(클라이언트 직접 쓰기 거절)
// (QA가 개발 전에 쓴다. 개발은 고치지 않는다. 틀렸다고 보면 `[질문] 받는 역할: QA`)
//
// 근거: 이슈 #178 팀장 결정 T1 A(추천안: 회차 시간 변경을 서버 함수로, 클라이언트 직접 수정 정책 lesson_sessions_update_trainer를
//   새 마이그레이션으로 없앤다. 기존 마이그레이션은 고치지 않는다), docs/erd.md 4장 쓰기 경로("그러면 클라이언트가 직접 쓰는 일정·출결
//   행은 없다"), PRD SCH-03, SCH-06, SCH-08, ADM-02, AUTH-07
//
// 이 이슈로 #32의 "트레이너는 자기 회차 시간을 직접 바꾼다" 기대(32-schedules-attendance-rls.test.ts, 32-schema-seed.test.ts)가
// 바뀐다. 같은 커밋에서 그 테스트를 "거절"로 고쳤다. 컬럼 권한(grant update (starts_at, ends_at))을 남길지 회수할지는 개발이 정한다:
// 정책이 없으면 0행, 권한이 없으면 42501 — 둘 다 "차단"으로 본다.
//
// 회차 읽기(select)는 그대로다(트레이너 자기 회차, 학생 자기 참여 회차, 운영자 전부).
import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { anon, asUser, service } from "../helpers/db.ts";
import { attemptWrite, describeRlsMatrix } from "../helpers/rls-matrix.ts";
import type { OpCase } from "../helpers/rls-matrix.ts";
import { LS, SEED, ST, TR, createBundle178Db } from "./178-fixture.ts";

let db: PGlite;

beforeAll(async () => {
  db = await createBundle178Db();
});
afterAll(async () => {
  await db?.close();
});

const ACTORS = {
  anon,
  나: asUser(TR.ME),
  "정지 트레이너": asUser(TR.SUSP),
  "탈퇴 트레이너": asUser(TR.WD),
  "다른 트레이너": asUser(TR.OTHER),
  학생A: asUser(ST.A),
  운영자: asUser(SEED.admin),
};

const selectSession = (id: string): OpCase => ({
  sql: `select 1 from public.lesson_sessions where id = $1`,
  params: [id],
});
const moveSession = (id: string): OpCase => ({
  sql: `update public.lesson_sessions
           set starts_at = starts_at + interval '1 hour', ends_at = ends_at + interval '1 hour'
         where id = $1`,
  params: [id],
});

describeRlsMatrix(
  {
    title:
      "#178 lesson_sessions 시간 변경은 서버 함수만 — SCH-03, SCH-06, SCH-08, ADM-02, AUTH-07 (결정 T1)",
    actors: ACTORS,
    cases: {
      // 시작 전·scheduled·차감 없음(지금까지는 트레이너가 직접 바꿀 수 있었던 회차)
      "lesson_sessions:내 12/24": {
        select: selectSession(LS.A_NEXT),
        update: moveSession(LS.A_NEXT),
      },
      "lesson_sessions:내 보강": { update: moveSession(LS.A_MK) },
      "lesson_sessions:내 그룹": { update: moveSession(LS.GR) },
      "lesson_sessions:정지 트레이너 회차": { update: moveSession(LS.S1) },
      "lesson_sessions:탈퇴 트레이너 회차": { update: moveSession(LS.W1) },
    },
    rows: [
      // 역할              테이블                                 select   insert  update   delete
      ["나", "lesson_sessions:내 12/24", "allow", "-", "deny", "-"],
      ["나", "lesson_sessions:내 보강", "-", "-", "deny", "-"],
      ["나", "lesson_sessions:내 그룹", "-", "-", "deny", "-"],
      ["정지 트레이너", "lesson_sessions:정지 트레이너 회차", "-", "-", "deny", "-"],
      ["탈퇴 트레이너", "lesson_sessions:탈퇴 트레이너 회차", "-", "-", "deny", "-"],
      ["다른 트레이너", "lesson_sessions:내 12/24", "deny", "-", "deny", "-"],
      ["학생A", "lesson_sessions:내 12/24", "allow", "-", "deny", "-"],
      ["운영자", "lesson_sessions:내 12/24", "allow", "-", "deny", "-"],
      ["anon", "lesson_sessions:내 12/24", "deny", "-", "deny", "-"],
    ],
  },
  { db: () => db },
);

describe("#178 완료 조건 14 회차 시간·상태를 클라이언트가 직접 바꾸지 못한다(서버만) — SCH-03, SCH-06, SCH-08 (결정 T1)", () => {
  it("SCH-03: lesson_sessions에 authenticated용 UPDATE 정책이 없다(lesson_sessions_update_trainer를 없앴다)", async () => {
    const { rows } = await db.query<{ policyname: string }>(
      `select policyname from pg_policies
        where schemaname = 'public' and tablename = 'lesson_sessions' and cmd in ('UPDATE', 'ALL')
          and ('authenticated' = any(roles) or 'public' = any(roles))`,
    );
    expect(rows.map((r) => r.policyname)).toEqual([]);
  });

  it.each<[string, OpCase]>([
    ["시간 옮기기", moveSession(LS.A_NEXT)],
    [
      "시작만 옮기기",
      {
        sql: `update public.lesson_sessions set starts_at = starts_at - interval '10 minutes' where id = $1`,
        params: [LS.A_NEXT],
      },
    ],
    [
      "끝만 늘리기",
      {
        sql: `update public.lesson_sessions set ends_at = ends_at + interval '30 minutes' where id = $1`,
        params: [LS.A_NEXT],
      },
    ],
    [
      "status → canceled",
      {
        sql: `update public.lesson_sessions set status = 'canceled' where id = $1`,
        params: [LS.A_NEXT],
      },
    ],
  ])(
    "SCH-03 SCH-06: 나(트레이너) × 내 회차 %s → 거절, 서버(service_role)는 허용",
    async (_w, opCase) => {
      expect(await attemptWrite(db, ACTORS.나, opCase)).toBe("reject");
      expect(await attemptWrite(db, service, opCase)).toBe("allow");
    },
  );

  it("SCH-08: 나(트레이너) × 보강 회차·참여 행 직접 만들기 → 거절, 서버는 허용", async () => {
    const insertMakeup: OpCase = {
      sql: `insert into public.lesson_sessions (trainer_id, kind, starts_at, ends_at)
            values ($1, 'makeup', '2026-12-28 11:00:00+09', '2026-12-28 11:50:00+09')`,
      params: [TR.ME],
    };
    expect(await attemptWrite(db, ACTORS.나, insertMakeup)).toBe("reject");
    expect(await attemptWrite(db, service, insertMakeup)).toBe("allow");
  });

  it("SCH-06: 나(트레이너) × 참여 행을 직접 사전 취소로 → 거절(참여 행은 서버만)", async () => {
    const preCancel: OpCase = {
      sql: `update public.session_attendees set attendance = 'pre_canceled', canceled_by = 'trainer'
             where session_id = $1`,
      params: [LS.A_NEXT],
    };
    expect(await attemptWrite(db, ACTORS.나, preCancel)).toBe("reject");
    expect(await attemptWrite(db, service, preCancel)).toBe("allow");
  });
});
