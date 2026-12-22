// 인수 테스트: 이슈 #169 앱 안 탈퇴 — 서버 함수 delete-account (완료 조건 5~11, 15의 서버 쪽)
// (QA가 개발 전에 쓴다. 개발은 고치지 않는다. 틀렸다고 보면 `[질문] 받는 역할: QA`)
//
// 근거: 이슈 #169 완료 조건 5~11·15, 팀장 결정 T1·T2·T4·T8(추천 A), 문서 PR #170 docs/erd.md 2장 "탈퇴 처리(#169)"·5장,
//   docs/tech-stack.md 3.12, PRD AUTH-07, AUTH-08, HW-14, CHAT-04.
// PM 결정 대기 P1(보관 기간): 답이 없어 추천 A(6개월 그대로 + C-08 안내)로 썼다. B(30일)로 정해지면 QA가 고친다.
// 애플 토큰 취소 완료 조건 14·16(앱의 애플 확인 창)과 15의 실제 교환·취소는 #163(PR #167) 머지 뒤 더한다.
//   여기서는 #163 없이 판정할 수 있는 것: 비밀값이 없으면(apple = null) 취소를 건너뛰고 탈퇴는 끝남, 취소가 실패해도 탈퇴는 끝남,
//   코드를 결과·로그에 남기지 않음, 코드가 없으면(카카오·구글·이메일) 취소를 부르지 않음.
//
// 계약(입력·결과·오류 코드·판정 차례·바꾸는 것)은 169-fixture.ts 머리말에 있다.
// 판정 방법: 84-send-message.test.ts와 같다(바깥 트랜잭션 + savepoint, 실패 시 표 전체 그대로, 성공 경로 두 드라이버).
//   개발 전에는 core.ts가 없어 모두 실패한다. 정상이다.
// 해석(기획 확인 대상, 판정에 씀): 트레이너가 탈퇴해 끝난 학생 수강권의 연습 영상은 학생 것이므로 "종료 + 1년"과 기존 값 중 빠른 날이다
//   (학생 본인의 탈퇴 값이 아니다. erd 5장 "연습 영상은 두 날짜 중 빠른 날"을 올린 사람 기준으로 읽었다).
import type { PGlite, Transaction } from "@electric-sql/pglite";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { SUPABASE_DIR } from "../helpers/db.ts";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import {
  DM,
  EARLY_PURGE,
  FB,
  FUNCTION_DIR,
  HW,
  INDEX_PATH,
  MSG,
  NOW,
  OLD_PURGE,
  P,
  PRACTICE_PURGE_KST,
  PURGE_KST,
  SEED,
  SS,
  SUB,
  TK,
  TOKEN,
  VID,
  committingDb,
  createBundle169Db,
  loadDeleteAccount,
  postgresJsRunner,
  savepointDb,
  snapshot,
} from "./169-fixture.ts";
import type { AppleDep, DeleteResult } from "./169-fixture.ts";

let db: PGlite;
beforeAll(async () => {
  db = await createBundle169Db();
});
afterAll(async () => {
  await db?.close();
});
afterEach(() => {
  vi.restoreAllMocks();
});

type Driver = "pglite" | "postgres.js";
type CallOptions = { apple?: AppleDep; now?: Date | null };
type Ctx = {
  tx: Transaction;
  call: (callerId: string | null, body?: unknown, opts?: CallOptions) => Promise<DeleteResult>;
  /** endSessions 호출 인자와, 그때 그 사용자의 users.status */
  ended: { userId: string; statusAtCall: string | null }[];
};

async function inWorld<T>(
  fn: (ctx: Ctx) => Promise<T>,
  options: { driver?: Driver; setup?: (tx: Transaction) => Promise<void> } = {},
): Promise<T> {
  const deleteAccount = await loadDeleteAccount();
  let result: T | undefined;
  let failure: unknown;
  let failed = false;
  await db.transaction(async (tx) => {
    try {
      if (options.setup) await options.setup(tx);
      await tx.exec("set local role service_role");
      const accountDb = savepointDb(
        tx,
        options.driver === "postgres.js" ? postgresJsRunner(tx) : undefined,
      );
      const ended: Ctx["ended"] = [];
      result = await fn({
        tx,
        ended,
        call: (callerId, body = {}, opts = {}) =>
          deleteAccount(
            {
              db: accountDb,
              endSessions: async (userId: string) => {
                const r = await tx.query<{ status: string }>(
                  `select status::text from public.users where id = $1`,
                  [userId],
                );
                ended.push({ userId, statusAtCall: r.rows[0]?.status ?? null });
              },
              apple: opts.apple ?? null,
              ...(opts.now === null ? {} : { now: () => new Date((opts.now ?? NOW).getTime()) }),
            },
            { callerId, body },
          ),
      });
    } catch (error) {
      failed = true;
      failure = error;
    }
    await tx.rollback();
  });
  if (failed) throw failure;
  return result as T;
}

const one = async <R>(tx: Transaction, sql: string, params: unknown[] = []) =>
  (await tx.query<R>(sql, params)).rows[0];
const all = async <R>(tx: Transaction, sql: string, params: unknown[] = []) =>
  (await tx.query<R>(sql, params)).rows;
const ms = (v: unknown) => (v === null || v === undefined ? null : new Date(v as string).getTime());
const at = (kst: string) => new Date(kst).getTime();

const statusOf = async (tx: Transaction, id: string) =>
  (await one<{ s: string }>(tx, `select status::text as s from public.users where id = $1`, [id]))
    ?.s;
const record = (tx: Transaction, id: string) =>
  one<{ withdrawn_at: string | null; purge_after: string | null; identity_key: string | null }>(
    tx,
    `select withdrawn_at, purge_after, identity_key from public.user_account_records where user_id = $1`,
    [id],
  );
const ticketOf = (tx: Transaction, id: string) =>
  one<{ status: string; end_reason: string | null; remaining_sessions: number }>(
    tx,
    `select status::text, end_reason::text, remaining_sessions from public.tickets where id = $1`,
    [id],
  );
const sessionStatus = async (tx: Transaction, id: string) =>
  (
    await one<{ s: string }>(
      tx,
      `select status::text as s from public.lesson_sessions where id = $1`,
      [id],
    )
  )?.s;
const purgeOf = async (tx: Transaction, id: string) =>
  ms(
    (
      await one<{ p: string | null }>(
        tx,
        `select purge_after as p from public.videos where id = $1`,
        [id],
      )
    )?.p,
  );

function expectOk(result: DeleteResult) {
  expect(result, JSON.stringify(result)).toEqual(expect.objectContaining({ ok: true }));
}

/** 실패하고 아무것도 바뀌지 않았는지 */
async function expectRejected(
  ctx: Ctx,
  callerId: string | null,
  body: unknown,
  codes: string[],
  opts: CallOptions = {},
) {
  const before = await snapshot(ctx.tx);
  const result = await ctx.call(callerId, body, opts);
  expect(result.ok, JSON.stringify(result)).toBe(false);
  if (!result.ok) expect(codes).toContain(result.error);
  expect(await snapshot(ctx.tx)).toEqual(before);
  expect(ctx.ended).toEqual([]);
  return result;
}

// ===========================================================================
// 완료 조건 5: 로그인한 본인(student·trainer, active)만
// ===========================================================================

describe("#169 완료 조건 5 [AUTH-07] 로그인한 본인(student·trainer, active)만 탈퇴시킨다", () => {
  it("AUTH-07: 로그인하지 않았으면(callerId 없음) unauthenticated, 아무것도 바꾸지 않는다", async () => {
    await inWorld(async (ctx) => {
      await expectRejected(ctx, null, {}, ["unauthenticated"]);
    });
  });

  it("AUTH-07: 운영자는 not_allowed, 아무것도 바꾸지 않는다", async () => {
    await inWorld(async (ctx) => {
      await expectRejected(ctx, SEED.admin, {}, ["not_allowed"]);
    });
  });

  it("AUTH-07: 이미 탈퇴한 사용자는 not_allowed, withdrawn_at·purge_after가 그대로다", async () => {
    await inWorld(async (ctx) => {
      await expectRejected(ctx, P.WD, {}, ["not_allowed"]);
    });
  });

  it("AUTH-07: users 행이 없는 로그인 사용자(가입 미완료, T8)는 not_allowed, 행을 만들지 않는다", async () => {
    await inWorld(async (ctx) => {
      await expectRejected(ctx, P.NOROW, {}, ["not_allowed"]);
    });
  });

  for (const [name, body] of [
    ["문자열", "탈퇴"],
    ["숫자", 42],
    ["배열", []],
    ["apple_authorization_code가 숫자", { apple_authorization_code: 123 }],
    ["apple_authorization_code가 빈 문자열", { apple_authorization_code: "" }],
  ] as [string, unknown][]) {
    it(`AUTH-07: body가 틀리면(${name}) invalid_request, 아무것도 바꾸지 않는다`, async () => {
      await inWorld(async (ctx) => {
        await expectRejected(ctx, P.SA, body, ["invalid_request"]);
      });
    });
  }

  it("AUTH-07: body로 다른 사용자 id(user_id)를 보내도 그 사람은 바뀌지 않는다(부른 본인만)", async () => {
    await inWorld(async ({ tx, call }) => {
      await call(P.SA, { user_id: P.SB });
      expect(await statusOf(tx, P.SB)).toBe("active");
      expect(await record(tx, P.SB)).toBeUndefined();
      expect((await ticketOf(tx, TK.SB_TA))?.status).toBe("active");
      expect(
        await all(tx, `select 1 from public.push_tokens where user_id = $1`, [P.SB]),
      ).toHaveLength(1);
    });
  });

  it("AUTH-07: 학생·승인 트레이너·승인 전(pending)·정지(suspended) 트레이너는 탈퇴할 수 있다", async () => {
    for (const id of [
      P.SA,
      P.TA,
      SEED.trainerPending,
      SEED.trainerSuspended,
      SEED.trainerRejected,
    ]) {
      await inWorld(async ({ tx, call }) => {
        expectOk(await call(id, {}));
        expect(await statusOf(tx, id)).toBe("withdrawn");
      });
    }
  });

  it("AUTH-07: body가 없어도(null) 탈퇴한다", async () => {
    await inWorld(async ({ tx, call }) => {
      expectOk(await call(P.SA, null));
      expect(await statusOf(tx, P.SA)).toBe("withdrawn");
    });
  });
});

// ===========================================================================
// 완료 조건 6: users·user_account_records
// ===========================================================================

describe("#169 완료 조건 6 [AUTH-08] status = withdrawn, withdrawn_at = 탈퇴 시각, purge_after = 6개월 뒤 같은 날짜·시각", () => {
  for (const driver of ["pglite", "postgres.js"] as const) {
    it(`AUTH-08: 기록 행이 없는 학생은 행을 만든다(identity_key null)(${driver})`, async () => {
      await inWorld(
        async ({ tx, call }) => {
          expectOk(await call(P.SA, {}));
          expect(await statusOf(tx, P.SA)).toBe("withdrawn");
          const r = await record(tx, P.SA);
          expect(r).toBeDefined();
          expect(ms(r?.withdrawn_at)).toBe(NOW.getTime());
          expect(ms(r?.purge_after)).toBe(at(PURGE_KST));
          expect(r?.identity_key).toBeNull();
        },
        { driver },
      );
    });
  }

  it("AUTH-08: 기록 행이 있는 트레이너는 그 행을 고친다(행이 하나다)", async () => {
    await inWorld(async ({ tx, call }) => {
      expectOk(await call(P.TA, {}));
      expect(await statusOf(tx, P.TA)).toBe("withdrawn");
      const rows = await all<{ withdrawn_at: string; purge_after: string }>(
        tx,
        `select withdrawn_at, purge_after from public.user_account_records where user_id = $1`,
        [P.TA],
      );
      expect(rows).toHaveLength(1);
      expect(ms(rows[0]?.withdrawn_at)).toBe(NOW.getTime());
      expect(ms(rows[0]?.purge_after)).toBe(at(PURGE_KST));
    });
  });

  it("AUTH-08: 8월 31일 23:30 KST에 탈퇴하면 삭제 예정일은 다음 해 2월 28일 23:30 KST(Asia/Seoul 달력, 그 달 마지막 날)", async () => {
    await inWorld(async ({ tx, call }) => {
      expectOk(await call(P.SA, {}, { now: new Date("2026-08-31T23:30:00+09:00") }));
      const r = await record(tx, P.SA);
      expect(ms(r?.withdrawn_at)).toBe(at("2026-08-31T23:30:00+09:00"));
      expect(ms(r?.purge_after)).toBe(at("2027-02-28T23:30:00+09:00"));
    });
  });

  it("AUTH-08: 시각을 주지 않으면(now 없음) 지금 시각으로 탈퇴하고 purge_after는 그 6개월 뒤다", async () => {
    await inWorld(async ({ tx, call }) => {
      const before = Date.now();
      expectOk(await call(P.SA, {}, { now: null }));
      const after = Date.now();
      const r = await record(tx, P.SA);
      const w = ms(r?.withdrawn_at) as number;
      expect(w).toBeGreaterThanOrEqual(before - 1000);
      expect(w).toBeLessThanOrEqual(after + 1000);
      const p = ms(r?.purge_after) as number;
      // 6개월 = 181~184일
      expect(p - w).toBeGreaterThanOrEqual(181 * 86_400_000);
      expect(p - w).toBeLessThanOrEqual(184 * 86_400_000);
    });
  });

  it("AUTH-08: 결과에 다른 사람 정보·토큰을 담지 않는다(ok만, 또는 ok와 삭제 예정일)", async () => {
    await inWorld(async ({ call }) => {
      const result = await call(P.SA, {});
      expectOk(result);
      const keys = Object.keys(result).filter((k) => k !== "ok" && k !== "purge_after");
      expect(keys).toEqual([]);
    });
  });
});

// ===========================================================================
// 완료 조건 7: 올린 영상 모두
// ===========================================================================

describe("#169 완료 조건 7 [AUTH-08, HW-14] 그 사용자가 올린 영상 모두 purge_after = min(탈퇴 값, 기존 값)", () => {
  it("HW-14: 학생 탈퇴 — 연습 영상은 탈퇴 값, 더 이른 기존 값은 그대로, 끝난 수강권 영상(더 늦은 값)도 탈퇴 값", async () => {
    await inWorld(async ({ tx, call }) => {
      expectOk(await call(P.SA, {}));
      expect(await purgeOf(tx, VID.SA_P1)).toBe(at(PURGE_KST));
      expect(await purgeOf(tx, VID.SA_P2_EARLY)).toBe(at(EARLY_PURGE));
      expect(await purgeOf(tx, VID.SA_P_OLD)).toBe(at(PURGE_KST));
    });
  });

  it("AUTH-08: 트레이너 탈퇴 — 프로필·예시 영상(용도 무관)도 탈퇴 값", async () => {
    await inWorld(async ({ tx, call }) => {
      expectOk(await call(P.TA, {}));
      expect(await purgeOf(tx, VID.TA_PROFILE)).toBe(at(PURGE_KST));
      expect(await purgeOf(tx, VID.TA_EXAMPLE)).toBe(at(PURGE_KST));
    });
  });

  it("AUTH-08: 다른 사람이 올린 영상은 이 규칙으로 바뀌지 않는다(학생 탈퇴 때 SB·SC·트레이너 영상 그대로)", async () => {
    await inWorld(async ({ tx, call }) => {
      expectOk(await call(P.SA, {}));
      for (const v of [VID.SB_P1, VID.SC_P1, VID.TA_PROFILE, VID.TA_EXAMPLE, VID.TB_EXAMPLE])
        expect(await purgeOf(tx, v)).toBeNull();
    });
  });

  it("AUTH-08: 영상 행과 업로드 상태·연결은 지우거나 바꾸지 않는다", async () => {
    await inWorld(async ({ tx, call }) => {
      const cols = `id, owner_id, purpose::text, storage_key, upload_status::text, ticket_id, hidden_in_library`;
      const before = await all(tx, `select ${cols} from public.videos order by id`);
      expectOk(await call(P.SA, {}));
      expect(await all(tx, `select ${cols} from public.videos order by id`)).toEqual(before);
    });
  });
});

// ===========================================================================
// 완료 조건 8: 끝나지 않은 수강권
// ===========================================================================

describe("#169 완료 조건 8 [AUTH-07] 끝나지 않은 수강권은 ended·withdrawn, 시작 전 scheduled 회차는 canceled", () => {
  it("AUTH-07: 학생 탈퇴 — 자기 active·waiting_schedule 수강권만 끝나고 횟수는 그대로, 다른 학생 수강권은 그대로", async () => {
    await inWorld(async ({ tx, call }) => {
      expectOk(await call(P.SA, {}));
      expect(await ticketOf(tx, TK.SA_TA)).toEqual({
        status: "ended",
        end_reason: "withdrawn",
        remaining_sessions: 7,
      });
      expect(await ticketOf(tx, TK.SA_TB)).toEqual({
        status: "ended",
        end_reason: "withdrawn",
        remaining_sessions: 8,
      });
      expect(await ticketOf(tx, TK.SA_TA_OLD)).toEqual({
        status: "ended",
        end_reason: "used_up",
        remaining_sessions: 0,
      });
      expect((await ticketOf(tx, TK.SB_TA))?.status).toBe("active");
      expect((await ticketOf(tx, TK.SC_TB))?.status).toBe("active");
    });
  });

  it("AUTH-07: 학생 탈퇴 — 시작 전 scheduled 회차(1분 뒤·정기)만 canceled, 지난·진행 중·이미 취소·남의 회차는 그대로", async () => {
    await inWorld(async ({ tx, call }) => {
      expectOk(await call(P.SA, {}));
      expect(await sessionStatus(tx, SS.SA_SOON)).toBe("canceled");
      expect(await sessionStatus(tx, SS.SA_NEXT)).toBe("canceled");
      expect(await sessionStatus(tx, SS.SA_CANCELED)).toBe("canceled");
      expect(await sessionStatus(tx, SS.SA_STARTED)).toBe("scheduled");
      expect(await sessionStatus(tx, SS.SA_PAST)).toBe("scheduled");
      expect(await sessionStatus(tx, SS.SA_OLD_PAST)).toBe("scheduled");
      expect(await sessionStatus(tx, SS.SB_NEXT)).toBe("scheduled");
      expect(await sessionStatus(tx, SS.SC_NEXT)).toBe("scheduled");
    });
  });

  it("AUTH-07: 지난 회차의 출결·차감 기록은 그대로다", async () => {
    await inWorld(async ({ tx, call }) => {
      const q = `select session_id, ticket_id, attendance::text, canceled_by::text, deducted, session_amount, checked_at
                 from public.session_attendees where session_id = any($1::uuid[]) order by session_id`;
      const ids = [SS.SA_PAST, SS.SA_OLD_PAST, SS.SA_STARTED];
      const before = await all(tx, q, [ids]);
      expectOk(await call(P.SA, {}));
      expect(await all(tx, q, [ids])).toEqual(before);
    });
  });

  it("AUTH-07: 트레이너 탈퇴 — 자기 학생들의 끝나지 않은 수강권이 끝나고, 다른 트레이너 수강권은 그대로", async () => {
    await inWorld(async ({ tx, call }) => {
      expectOk(await call(P.TA, {}));
      for (const t of [TK.SA_TA, TK.SB_TA])
        expect(await ticketOf(tx, t)).toEqual(
          expect.objectContaining({ status: "ended", end_reason: "withdrawn" }),
        );
      expect((await ticketOf(tx, TK.SA_TA_OLD))?.end_reason).toBe("used_up");
      expect((await ticketOf(tx, TK.SA_TB))?.status).toBe("waiting_schedule");
      expect((await ticketOf(tx, TK.SC_TB))?.status).toBe("active");
    });
  });

  it("AUTH-07: 트레이너 탈퇴 — 그 수강권들의 시작 전 회차는 canceled, 다른 트레이너 회차·지난 회차는 그대로", async () => {
    await inWorld(async ({ tx, call }) => {
      expectOk(await call(P.TA, {}));
      for (const s of [SS.SA_SOON, SS.SA_NEXT, SS.SB_NEXT])
        expect(await sessionStatus(tx, s)).toBe("canceled");
      for (const s of [SS.SA_PAST, SS.SA_STARTED, SS.SC_NEXT])
        expect(await sessionStatus(tx, s)).toBe("scheduled");
    });
  });

  it("HW-14: 트레이너 탈퇴 — 끝난 수강권의 연습 영상은 종료 + 1년(더 이른 기존 값은 그대로), 이미 끝난 수강권·남의 영상은 그대로", async () => {
    await inWorld(async ({ tx, call }) => {
      expectOk(await call(P.TA, {}));
      expect(await purgeOf(tx, VID.SA_P1)).toBe(at(PRACTICE_PURGE_KST));
      expect(await purgeOf(tx, VID.SB_P1)).toBe(at(PRACTICE_PURGE_KST));
      expect(await purgeOf(tx, VID.SA_P2_EARLY)).toBe(at(EARLY_PURGE));
      expect(await purgeOf(tx, VID.SA_P_OLD)).toBe(at(OLD_PURGE));
      expect(await purgeOf(tx, VID.SC_P1)).toBeNull();
    });
  });

  it("AUTH-07: DB enum tickets_end_reason에 withdrawn이 있다(새 마이그레이션)", async () => {
    const r = await db.query<{ r: string }>(
      `select enum_range(null::public.tickets_end_reason)::text as r`,
    );
    expect(r.rows[0]?.r.replace(/[{}]/g, "").split(",").sort()).toEqual(
      ["expired", "refunded", "used_up", "withdrawn"].sort(),
    );
  });
});

// ===========================================================================
// 완료 조건 9: 지우지 않는 것
// ===========================================================================

describe("#169 완료 조건 9 [CHAT-04, AUTH-08] 메시지·참여 행·1:1 대화·숙제·제출·피드백은 지우지 않는다", () => {
  it("CHAT-04: 메시지·1:1 대화 참여 행은 그대로, 단체 채팅방 참여 행은 수강권 트리거대로 ticket_ended", async () => {
    await inWorld(async ({ tx, call }) => {
      const msgs = await all(tx, `select * from public.messages order by id`);
      const dmMembers = await all(
        tx,
        `select * from public.chat_members where room_id = $1 order by id`,
        [DM.SA_SB],
      );
      expectOk(await call(P.SA, {}));
      expect(await all(tx, `select * from public.messages order by id`)).toEqual(msgs);
      expect(
        await all(tx, `select * from public.chat_members where room_id = $1 order by id`, [
          DM.SA_SB,
        ]),
      ).toEqual(dmMembers);
      const group = await all<{
        trainer_id: string;
        left_at: string | null;
        left_reason: string | null;
      }>(
        tx,
        `select r.trainer_id::text, m.left_at, m.left_reason::text
         from public.chat_members m join public.chat_rooms r on r.id = m.room_id
         where r.type = 'group' and m.user_id = $1 order by r.trainer_id`,
        [P.SA],
      );
      expect(group).toHaveLength(2);
      for (const g of group) {
        expect(g.left_reason).toBe("ticket_ended");
        expect(g.left_at).not.toBeNull();
      }
    });
  });

  it("AUTH-08: users 행(닉네임)·auth 사용자·수강 관계·숙제·대상·제출·피드백 행은 그대로다", async () => {
    await inWorld(async ({ tx, call }) => {
      const q = `select json_build_object(
        'nickname', (select nickname from public.users where id = '${P.SA}'),
        'auth', (select count(*) from auth.users where id = '${P.SA}'),
        'enrollments', (select json_agg(e order by e.id) from public.enrollments e where e.student_id = '${P.SA}'),
        'homework', (select json_agg(h) from public.homeworks h where h.id = '${HW.TA_SA}'),
        'targets', (select json_agg(t) from public.homework_targets t where t.homework_id = '${HW.TA_SA}'),
        'submission', (select json_agg(s) from public.submissions s where s.id = '${SUB.SA}'),
        'feedback', (select json_agg(f) from public.feedback_comments f where f.id = '${FB.TA_SA}')
      ) as s`;
      const before = (await one<{ s: unknown }>(tx, q))?.s;
      expectOk(await call(P.SA, {}));
      expect((await one<{ s: unknown }>(tx, q))?.s).toEqual(before);
    });
  });

  it("CHAT-04: 다른 사람(SB)은 탈퇴한 사람의 1:1 대화 메시지를 계속 읽고, 그 사람이 탈퇴했음(status)을 안다", async () => {
    await inWorld(async ({ tx, call }) => {
      expectOk(await call(P.SA, {}));
      await tx.exec("reset role");
      await tx.query("select set_config('request.jwt.claims', $1, true)", [
        JSON.stringify({ role: "authenticated", sub: P.SB }),
      ]);
      await tx.exec("set local role authenticated");
      const m = await all<{ id: string }>(
        tx,
        `select id::text from public.messages where room_id = $1 order by created_at`,
        [DM.SA_SB],
      );
      expect(m.map((r) => r.id)).toEqual([MSG.SA_DM, MSG.SB_DM]);
      expect(await statusOf(tx, P.SA)).toBe("withdrawn");
    });
  });
});

// ===========================================================================
// 완료 조건 10: 한 트랜잭션, 한 번만
// ===========================================================================

async function failingTrigger(tx: Transaction, table: string, when: string) {
  await tx.exec(`
    create function public.qa169_fail() returns trigger language plpgsql as $$
    begin raise exception 'qa169 중간 실패'; end $$;
    create trigger qa169_fail before update on public.${table}
      for each row when (${when}) execute function public.qa169_fail();
  `);
}

describe("#169 완료 조건 10 [AUTH-07] 한 트랜잭션: 중간에 실패하면 아무것도 바뀌지 않고, 두 번 불려도 한 번만 처리", () => {
  for (const [name, table, when] of [
    ["회차 취소", "lesson_sessions", "new.status = 'canceled'"],
    ["영상 purge_after", "videos", "new.purge_after is distinct from old.purge_after"],
    ["수강권 종료", "tickets", "new.status = 'ended'"],
  ] as const) {
    it(`AUTH-07: ${name}에서 실패하면 users·기록·영상·수강권·회차·기기 토큰 모두 그대로, 세션도 끝내지 않는다`, async () => {
      await inWorld(
        async (ctx) => {
          const before = await snapshot(ctx.tx);
          // 던져도 된다(진입점이 500으로 바꾼다)
          const result: DeleteResult | null = await ctx.call(P.SA, {}).catch(() => null);
          if (result) expect(result.ok, JSON.stringify(result)).toBe(false);
          expect(await snapshot(ctx.tx)).toEqual(before);
          expect(ctx.ended).toEqual([]);
        },
        { setup: (tx) => failingTrigger(tx, table, when) },
      );
    });
  }

  it("AUTH-07: 탈퇴가 끝난 뒤 다시 부르면 바꾸지 않는다(withdrawn_at·purge_after 그대로, not_allowed 또는 ok)", async () => {
    await inWorld(async ({ tx, call }) => {
      expectOk(await call(P.SA, {}));
      const first = await snapshot(tx);
      const again = await call(P.SA, {}, { now: new Date(NOW.getTime() + 60_000) });
      if (!again.ok) expect(again.error).toBe("not_allowed");
      expect(await snapshot(tx)).toEqual(first);
    });
  });

  it("AUTH-07: 동시에 두 번 불려도 한 번만 처리된다(커밋하는 연결 둘)", async () => {
    const own = await createBundle169Db();
    try {
      const deleteAccount = await loadDeleteAccount();
      const ended: string[] = [];
      const deps = (now: Date) => ({
        db: committingDb(own),
        endSessions: async (userId: string) => void ended.push(userId),
        apple: null,
        now: () => new Date(now.getTime()),
      });
      const later = new Date(NOW.getTime() + 60_000);
      const results = await Promise.all([
        deleteAccount(deps(NOW), { callerId: P.SA, body: {} }),
        deleteAccount(deps(later), { callerId: P.SA, body: {} }),
      ]);
      const oks = results.filter((r) => r.ok).length;
      expect(oks).toBeGreaterThanOrEqual(1);
      for (const r of results) if (!r.ok) expect(r.error).toBe("not_allowed");
      const rec = (
        await own.query<{ withdrawn_at: string; purge_after: string }>(
          `select withdrawn_at, purge_after from public.user_account_records where user_id = $1`,
          [P.SA],
        )
      ).rows;
      expect(rec).toHaveLength(1);
      const w = ms(rec[0]?.withdrawn_at);
      expect([NOW.getTime(), later.getTime()]).toContain(w);
      // purge_after는 그 한 번의 탈퇴 시각과 짝이 맞는다
      expect(ms(rec[0]?.purge_after)).toBe(at(PURGE_KST) + ((w as number) - NOW.getTime()));
      const tickets = (
        await own.query<{ status: string; end_reason: string }>(
          `select status::text, end_reason::text from public.tickets where id = $1`,
          [TK.SA_TA],
        )
      ).rows;
      expect(tickets[0]).toEqual({ status: "ended", end_reason: "withdrawn" });
      expect(ended.length).toBeLessThanOrEqual(oks);
      expect(ended.every((x) => x === P.SA)).toBe(true);
    } finally {
      await own.close();
    }
  });

  it("AUTH-07: 탈퇴 처리용 DB 함수가 있으면 anon·authenticated에게 실행 권한이 없다(서버 권한만)", async () => {
    const r = await db.query<{ fn: string; anon: boolean; auth: boolean }>(
      `select p.oid::regprocedure::text as fn,
              has_function_privilege('anon', p.oid, 'execute') as anon,
              has_function_privilege('authenticated', p.oid, 'execute') as auth
       from pg_proc p join pg_namespace n on n.oid = p.pronamespace
       where n.nspname in ('public', 'private')
         and (p.proname ilike '%withdraw%' or p.proname ilike '%delete_account%')`,
    );
    for (const row of r.rows) {
      expect({ fn: row.fn, anon: row.anon }).toEqual({ fn: row.fn, anon: false });
      expect({ fn: row.fn, authenticated: row.auth }).toEqual({ fn: row.fn, authenticated: false });
    }
  });
});

// ===========================================================================
// 완료 조건 11: 기기 토큰·세션
// ===========================================================================

describe("#169 완료 조건 11 [AUTH-07] 성공 뒤 기기 토큰이 모두 없고 모든 기기 세션을 끝낸다", () => {
  for (const driver of ["pglite", "postgres.js"] as const) {
    it(`AUTH-07: 그 사용자의 push_tokens는 모두 지워지고 다른 사람 것은 그대로(${driver})`, async () => {
      await inWorld(
        async ({ tx, call }) => {
          expectOk(await call(P.SA, {}));
          const rows = await all<{ token: string }>(
            tx,
            `select token from public.push_tokens where user_id = any($1::uuid[]) order by token`,
            [[P.SA, P.SB, P.TA]],
          );
          expect(rows.map((r) => r.token).sort()).toEqual([TOKEN.SB_IOS, TOKEN.TA_IOS].sort());
        },
        { driver },
      );
    });
  }

  it("AUTH-07: endSessions를 그 사용자 id로 한 번 부르고, 부를 때는 이미 탈퇴 처리가 끝나 있다", async () => {
    await inWorld(async ({ call, ended }) => {
      expectOk(await call(P.TA, {}));
      expect(ended).toEqual([{ userId: P.TA, statusAtCall: "withdrawn" }]);
    });
  });
});

// ===========================================================================
// 완료 조건 15(서버 쪽, #163 없이): 애플 토큰 취소는 탈퇴를 막지 않고 코드를 남기지 않는다
// ===========================================================================

const CODE = "qa169-apple-authorization-code-c0ffee";
function spyConsole() {
  return (["log", "info", "warn", "error", "debug"] as const).map((m) =>
    vi.spyOn(console, m).mockImplementation(() => undefined),
  );
}
const logged = (spies: ReturnType<typeof spyConsole>) =>
  spies.flatMap((s) =>
    s.mock.calls.map((c) =>
      c.map((x) => (typeof x === "string" ? x : JSON.stringify(x))).join(" "),
    ),
  );

describe("#169 완료 조건 15(서버 쪽) [AUTH-07] 애플 토큰 취소 — 비밀값이 없거나 실패해도 탈퇴는 끝나고 코드를 남기지 않는다", () => {
  it("AUTH-07: 비밀값이 없으면(apple = null) 코드를 받아도 취소를 건너뛰고 탈퇴는 끝난다", async () => {
    const spies = spyConsole();
    await inWorld(async ({ tx, call, ended }) => {
      const result = await call(P.SA, { apple_authorization_code: CODE }, { apple: null });
      expectOk(result);
      expect(JSON.stringify(result)).not.toContain(CODE);
      expect(await statusOf(tx, P.SA)).toBe("withdrawn");
      expect(ended).toHaveLength(1);
    });
    expect(logged(spies).join("\n")).not.toContain(CODE);
  });

  it("AUTH-07: 비밀값이 있으면 받은 코드로 취소를 한 번 부른다", async () => {
    const revoke = vi.fn(async (_code: string) => undefined);
    await inWorld(async ({ tx, call }) => {
      const result = await call(P.SA, { apple_authorization_code: CODE }, { apple: { revoke } });
      expectOk(result);
      expect(JSON.stringify(result)).not.toContain(CODE);
      expect(await statusOf(tx, P.SA)).toBe("withdrawn");
    });
    expect(revoke).toHaveBeenCalledTimes(1);
    expect(revoke).toHaveBeenCalledWith(CODE);
  });

  it("AUTH-07: 취소가 실패해도 탈퇴(6~11)는 끝나고, 로그에는 이유만 남는다(코드·사용자 id 없음)", async () => {
    const spies = spyConsole();
    const revoke = vi.fn(async (_code: string) => {
      throw new Error("apple revoke failed: invalid_grant");
    });
    await inWorld(async ({ tx, call, ended }) => {
      const result = await call(P.SA, { apple_authorization_code: CODE }, { apple: { revoke } });
      expectOk(result);
      expect(await statusOf(tx, P.SA)).toBe("withdrawn");
      expect(ms((await record(tx, P.SA))?.purge_after)).toBe(at(PURGE_KST));
      expect((await ticketOf(tx, TK.SA_TA))?.end_reason).toBe("withdrawn");
      expect(
        await all(tx, `select 1 from public.push_tokens where user_id = $1`, [P.SA]),
      ).toHaveLength(0);
      expect(ended).toHaveLength(1);
    });
    expect(revoke).toHaveBeenCalledTimes(1);
    const lines = logged(spies);
    expect(lines.length, "취소 실패를 함수 로그에 남긴다").toBeGreaterThan(0);
    const text = lines.join("\n");
    expect(text).not.toContain(CODE);
    expect(text).not.toContain(P.SA);
  });

  it("AUTH-07: 코드가 없으면(카카오·구글·이메일 계정) 비밀값이 있어도 취소를 부르지 않고 탈퇴한다", async () => {
    const revoke = vi.fn(async (_code: string) => undefined);
    for (const body of [{}, null]) {
      await inWorld(async ({ tx, call }) => {
        expectOk(await call(P.SA, body, { apple: { revoke } }));
        expect(await statusOf(tx, P.SA)).toBe("withdrawn");
      });
    }
    expect(revoke).not.toHaveBeenCalled();
  });

  it("AUTH-07: 거절된 요청(이미 탈퇴)에는 취소를 부르지 않는다", async () => {
    const revoke = vi.fn(async (_code: string) => undefined);
    await inWorld(async (ctx) => {
      await expectRejected(ctx, P.WD, { apple_authorization_code: CODE }, ["not_allowed"], {
        apple: { revoke },
      });
    });
    expect(revoke).not.toHaveBeenCalled();
  });

  it("AUTH-07: 진입점은 비밀값 APPLE_TEAM_ID·APPLE_KEY_ID·APPLE_PRIVATE_KEY로 애플 토큰을 교환·취소한다(tech-stack 3.12)", () => {
    expect(existsSync(INDEX_PATH), "supabase/functions/delete-account/index.ts가 없다").toBe(true);
    // 진입점과 그것이 가져다 쓰는 함수 폴더·_shared의 파일을 함께 본다(애플 호출을 어디에 둘지는 개발이 정한다)
    const files = [FUNCTION_DIR, join(SUPABASE_DIR, "functions", "_shared")].flatMap((dir) =>
      existsSync(dir)
        ? readdirSync(dir)
            .filter((f) => f.endsWith(".ts") && f !== "core.ts")
            .map((f) => join(dir, f))
        : [],
    );
    const src = files.map((f) => readFileSync(f, "utf8")).join("\n");
    for (const name of ["APPLE_TEAM_ID", "APPLE_KEY_ID", "APPLE_PRIVATE_KEY"])
      expect(src).toContain(name);
    expect(src).toContain("https://appleid.apple.com/auth/token");
    expect(src).toContain("https://appleid.apple.com/auth/revoke");
    expect(src).toContain("com.bbak.vocals");
  });
});
