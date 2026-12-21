// 인수 테스트: 이슈 #149 — scheduled-pushes가 만든 attendance_unchecked 행의 읽기·읽음 권한(기존 notifications 정책)
// (QA가 판정 때 더했다. 개발은 고치지 않는다. 틀렸다고 보면 `[질문] 받는 역할: QA`)
//
// 근거: 이슈 #149 완료 조건 "다른 트레이너·학생에게는 이 알림 행이 생기지 않고, 트레이너는 자기 attendance_unchecked 행만
//   읽고 read_at만 채운다(기존 notifications 정책)" — NOTI-02. 기존 정책은 #41(41-review-report-rls.test.ts)이 type과 상관없이 본다.
//   여기서는 함수가 실제로 만든 행(서버 권한, 커밋)으로 같은 권한을 본다.
// 준비: T12 1:1 회차(학생1)·T13 그룹 회차(학생1·학생2)를 종료 2시간 전으로 만들고 scheduledPushes를 커밋하는 연결로 한 번 부른다.
import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { anon, asUser, queryAs } from "../helpers/db.ts";
import { attemptWrite, describeRlsMatrix } from "../helpers/rls-matrix.ts";
import type { OpCase } from "../helpers/rls-matrix.ts";
import {
  AUTH,
  ENV,
  SEED,
  committingDb,
  createBundle149Db,
  expoDouble,
  insertSession,
  loadScheduledPushes,
  unchecked,
  uuid149,
} from "./149-fixture.ts";

const S12 = uuid149(9101);
const S13 = uuid149(9102);
const ID = { T12: "", T13: "" };

let db: PGlite;
const getDb = () => db;

beforeAll(async () => {
  db = await createBundle149Db();
  await db.transaction(async (tx) => {
    await tx.exec("set local role service_role");
    await insertSession(tx, { id: S12, kind: "T12_PRIVATE", endsAgo: "2 hours" });
    await insertSession(tx, { id: S13, kind: "T13_GROUP", endsAgo: "2 hours" });
  });
  const scheduledPushes = await loadScheduledPushes();
  const result = await scheduledPushes(
    { db: committingDb(db), env: ENV, fetch: expoDouble().fetch },
    { authorization: AUTH },
  );
  expect(result).toEqual({ ok: true });
  const rows = await unchecked(db);
  const bySession = (s: string) =>
    rows.find((r) => (r.payload as { session_id?: string }).session_id === s);
  ID.T12 = bySession(S12)?.id ?? "";
  ID.T13 = bySession(S13)?.id ?? "";
});
afterAll(async () => {
  await db?.close();
});

const ACTORS = {
  anon,
  T12: asUser(SEED.trainerUnlisted),
  T13: asUser(SEED.trainerPilot),
  T11: asUser(SEED.trainerApproved),
  학생1: asUser(SEED.student1),
  학생2: asUser(SEED.student2),
  운영자: asUser(SEED.admin),
};

const sel = (key: "T12" | "T13"): OpCase => ({
  get sql() {
    return `select 1 from public.notifications where id = '${ID[key]}'`;
  },
});
const upd = (key: "T12" | "T13", set: string): OpCase => ({
  get sql() {
    return `update public.notifications set ${set} where id = '${ID[key]}'`;
  },
});

describe("#149 준비 확인 — ATT-04", () => {
  it("ATT-04 함수가 회차마다 그 트레이너에게 한 줄을 만들었다(받는 사람은 트레이너뿐)", async () => {
    const rows = await unchecked(db);
    expect(rows.map((r) => [r.user_id, (r.payload as { session_id?: string }).session_id])).toEqual(
      expect.arrayContaining([
        [SEED.trainerUnlisted, S12],
        [SEED.trainerPilot, S13],
      ]),
    );
    expect(
      rows.every((r) => r.user_id === SEED.trainerUnlisted || r.user_id === SEED.trainerPilot),
    ).toBe(true);
    expect(ID.T12).not.toBe("");
    expect(ID.T13).not.toBe("");
  });
});

describeRlsMatrix(
  {
    title: "#149 attendance_unchecked 행 권한 — NOTI-02, ATT-04",
    actors: ACTORS,
    cases: {
      "notifications:T12 출결 미체크": {
        select: sel("T12"),
        insert: {
          sql: `insert into public.notifications (user_id, type, payload)
                values ('${SEED.trainerUnlisted}', 'attendance_unchecked', jsonb_build_object('session_id', '${uuid149(9199)}'))`,
        },
        delete: {
          get sql() {
            return `delete from public.notifications where id = '${ID.T12}'`;
          },
        },
      },
      "notifications:T13 출결 미체크": { select: sel("T13") },
    },
    rows: [
      // 역할      테이블                                select   insert   update   delete
      ["T12", "notifications:T12 출결 미체크", "allow", "deny", "-", "deny"],
      ["T12", "notifications:T13 출결 미체크", "deny", "-", "-", "-"],
      ["T13", "notifications:T13 출결 미체크", "allow", "-", "-", "-"],
      ["T13", "notifications:T12 출결 미체크", "deny", "-", "-", "-"],
      ["T11", "notifications:T12 출결 미체크", "deny", "deny", "-", "deny"],
      ["학생1", "notifications:T12 출결 미체크", "deny", "deny", "-", "deny"],
      ["학생2", "notifications:T13 출결 미체크", "deny", "-", "-", "-"],
      ["운영자", "notifications:T12 출결 미체크", "deny", "deny", "-", "deny"],
      ["anon", "notifications:T12 출결 미체크", "deny", "deny", "-", "deny"],
    ],
  },
  { db: getDb },
);

describe("#149 트레이너는 자기 attendance_unchecked 행의 read_at만 채운다 — NOTI-02", () => {
  it.each<[string, keyof typeof ACTORS, () => OpCase, "allow" | "reject"]>([
    ["T12가 자기 행 read_at을 채운다", "T12", () => upd("T12", "read_at = now()"), "allow"],
    [
      "T12는 자기 행의 payload를 바꾸지 못한다",
      "T12",
      () => upd("T12", `payload = '{"session_id":"x"}'`),
      "reject",
    ],
    [
      "T12는 자기 행의 type을 바꾸지 못한다",
      "T12",
      () => upd("T12", "type = 'homework_created'"),
      "reject",
    ],
    [
      "T12는 자기 행을 다른 사람에게 넘기지 못한다",
      "T12",
      () => upd("T12", `user_id = '${SEED.trainerPilot}'`),
      "reject",
    ],
    [
      "T12는 T13 행의 read_at을 채우지 못한다",
      "T12",
      () => upd("T13", "read_at = now()"),
      "reject",
    ],
    [
      "학생1은 T13 행의 read_at을 채우지 못한다",
      "학생1",
      () => upd("T13", "read_at = now()"),
      "reject",
    ],
  ])("NOTI-02 %s", async (_n, actor, opCase, expected) => {
    expect(await attemptWrite(db, ACTORS[actor], opCase())).toBe(expected);
  });

  it("NOTI-02 T12가 보는 알림 목록에 다른 트레이너의 attendance_unchecked가 없다", async () => {
    const r = await queryAs<{ user_id: string }>(
      db,
      ACTORS.T12,
      `select user_id::text from public.notifications where type = 'attendance_unchecked'`,
    );
    expect(r.rows.map((x) => x.user_id)).toEqual([SEED.trainerUnlisted]);
  });
});
