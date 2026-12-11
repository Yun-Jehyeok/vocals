// 인수 테스트: 이슈 #85 푸시 알림 — 완료 조건 6(숙제 대상 연결 뒤 homework_created 알림 트리거)
// (QA가 개발 전에 쓴다. 개발은 고치지 않는다. 틀렸다고 보면 `[질문] 받는 역할: QA`)
//
// 근거: 팀장 결정 2026-12-11 #85 (1), docs/erd.md 8장 "homework_created: { homework_id } — homework_targets insert 뒤 DB 트리거가
//   그 줄의 학생에게 만든다(대상 학생마다 하나, (숙제, 학생)은 하나라 대상 연결을 다시 시도해도 둘이 되지 않는다)", PRD HW-01, HW-03, NOTI-02
//
// 사람·숙제는 #35 준비 데이터(createBundle4Db)를 쓴다. 준비 데이터의 homework_targets도 서버가 넣은 insert라 트리거가 알림을 만든다.
//   HW1(대상 학생A), HW2(학생G·학생H), HW3(학생G만), HW_C(학생C). 회차 LS.R1A에는 학생G·학생H가 참여한다.
// 트레이너는 자기 JWT로(RLS를 거쳐) 숙제와 대상을 만든다(#71과 같다).
import type { PGlite, Transaction } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { HW, LS, U, createBundle4Db } from "./35-fixture.ts";

let db: PGlite;
beforeAll(async () => {
  db = await createBundle4Db();
});
afterAll(async () => {
  await db?.close();
});

type Row = { user_id: string; type: string; payload: unknown; read_at: string | null };

async function homeworkNotifications(tx: Transaction | PGlite, homeworkId: string): Promise<Row[]> {
  const r = await tx.query<Row>(
    `select user_id::text, type, payload, read_at::text from public.notifications
     where type = 'homework_created' and payload->>'homework_id' = $1 order by user_id`,
    [homeworkId],
  );
  return r.rows;
}

/** T1의 JWT로(RLS) SQL을 실행하고 역할을 되돌린다 */
async function asT1<R>(tx: Transaction, sql: string, params: unknown[] = []): Promise<R[]> {
  await tx.query("select set_config('request.jwt.claims', $1, true)", [
    JSON.stringify({ role: "authenticated", sub: U.T1 }),
  ]);
  await tx.exec("set local role authenticated");
  try {
    return (await tx.query<R>(sql, params)).rows;
  } finally {
    await tx.exec("reset role");
  }
}

async function rollingBack<T>(fn: (tx: Transaction) => Promise<T>): Promise<T> {
  let result: T | undefined;
  let failure: unknown;
  let failed = false;
  await db.transaction(async (tx) => {
    try {
      result = await fn(tx);
    } catch (error) {
      failed = true;
      failure = error;
    }
    await tx.rollback();
  });
  if (failed) throw failure;
  return result as T;
}

describe("#85 완료 조건 6 homework_targets insert 뒤 homework_created 알림 — HW-01, HW-03, NOTI-02", () => {
  it.each<[string, string, string[]]>([
    ["HW1 → 학생A", HW.HW1, [U.SA]],
    ["HW2 → 학생G·학생H", HW.HW2, [U.SG, U.SH]],
    ["HW3 → 학생G", HW.HW3, [U.SG]],
    ["HW_C → 학생C", HW.HW_C, [U.SC]],
  ])(
    "준비 데이터의 대상 연결(서버 insert)도 대상 학생마다 알림 하나: %s",
    async (_n, hw, students) => {
      const rows = await homeworkNotifications(db, hw);
      expect(rows.map((r) => r.user_id)).toEqual([...students].sort());
      for (const row of rows) {
        expect(row.payload).toEqual({ homework_id: hw });
        expect(row.read_at).toBeNull();
      }
    },
  );

  it("트레이너가 숙제를 만들고 학생G·학생H를 한 번에 대상으로 연결하면 두 학생에게 하나씩, payload는 { homework_id }", async () => {
    await rollingBack(async (tx) => {
      const [hw] = await asT1<{ id: string }>(
        tx,
        `insert into public.homeworks (session_id, trainer_id, description, due_at)
         values ($1, $2, '#85 새 숙제', '2026-12-12 10:00:00+09') returning id::text`,
        [LS.R1A, U.T1],
      );
      expect(hw?.id).toBeTruthy();
      // 숙제만 만들었을 때는 알림이 없다(대상 연결 뒤에 만든다)
      expect(await homeworkNotifications(tx, hw!.id)).toEqual([]);
      await asT1(
        tx,
        `insert into public.homework_targets (homework_id, student_id) values ($1, $2), ($1, $3)`,
        [hw!.id, U.SG, U.SH],
      );
      const rows = await homeworkNotifications(tx, hw!.id);
      expect(rows.map((r) => r.user_id)).toEqual([U.SG, U.SH].sort());
      for (const row of rows) expect(row.payload).toEqual({ homework_id: hw!.id });
    });
  });

  it("기존 숙제 HW3에 학생H를 더 연결하면 학생H에게만 하나 더 생긴다(학생G 알림은 그대로 하나)", async () => {
    await rollingBack(async (tx) => {
      await asT1(
        tx,
        `insert into public.homework_targets (homework_id, student_id) values ($1, $2)`,
        [HW.HW3, U.SH],
      );
      const rows = await homeworkNotifications(tx, HW.HW3);
      expect(rows.map((r) => r.user_id)).toEqual([U.SG, U.SH].sort());
    });
  });

  it("같은 (숙제, 학생) 대상 연결을 다시 시도해도(거절됨) 알림은 하나", async () => {
    await rollingBack(async (tx) => {
      await tx.exec("savepoint again");
      let rejected = false;
      try {
        await asT1(
          tx,
          `insert into public.homework_targets (homework_id, student_id) values ($1, $2)`,
          [HW.HW3, U.SG],
        );
      } catch {
        rejected = true;
        await tx.exec("rollback to savepoint again");
      }
      expect(rejected).toBe(true);
      expect((await homeworkNotifications(tx, HW.HW3)).map((r) => r.user_id)).toEqual([U.SG]);
    });
  });

  it("다른 종류의 알림·다른 숙제에는 영향이 없다(HW3 연결로 HW2 알림 수가 바뀌지 않는다)", async () => {
    await rollingBack(async (tx) => {
      const before = await homeworkNotifications(tx, HW.HW2);
      await asT1(
        tx,
        `insert into public.homework_targets (homework_id, student_id) values ($1, $2)`,
        [HW.HW3, U.SH],
      );
      expect(await homeworkNotifications(tx, HW.HW2)).toEqual(before);
    });
  });

  it("트레이너는 학생에게 간 homework_created 알림을 읽지 못한다(받은 사람만 본다, NOTI-02)", async () => {
    const rows = await rollingBack(async (tx) =>
      asT1<{ id: string }>(
        tx,
        `select id::text from public.notifications where type = 'homework_created'`,
      ),
    );
    expect(rows).toEqual([]);
  });
});
