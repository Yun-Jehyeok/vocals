// 테스트 프로젝트 정리 SQL(supabase/test-project/*-cleanup.sql)이 앱이 만든 행까지 지우는지 (이슈 #107, AUTH-02)
//
// PM이 Maestro 흐름(apps/mobile/tests/acceptance/maestro/)을 반복 실행하려면 데이터를 처음 상태로 되돌릴 수 있어야 한다.
// 로컬 DB(PGlite)에서 모드 파일 → 앱 동작(서버 함수 core·앱이 하는 insert) → cleanup 순서로 돌려,
// cleanup이 오류 없이 끝나고 PM·더미 행이 하나도 남지 않으며(표마다 행 수가 모드 적용 전과 같다) 다른 사용자 행은 남는지 본다.
//   1. trainer-mode-cleanup.sql: 출결 기록·코멘트·숙제 등록(예시 영상 연결)·일정 수정·1:1 대화·기기 토큰 뒤
//   2. app-signup-cleanup.sql: 앱으로 학생 가입(파일럿 합류·수강권 발급·숙제·채팅 포함)·트레이너 가입 신청 뒤 → 가입 중
//   3. trainer-mode.sql: 학생1 고정 일정에 요일·시각(fixed_schedule_slots)이 있어 T-08이 [일정 수정]을 보인다
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import type { Transaction } from "@electric-sql/pglite";
import { describe, expect, it } from "vitest";
import { checkAttendance } from "../functions/check-attendance/core.ts";
import { completeSignup } from "../functions/complete-signup/core.ts";
import { joinTrainerLink } from "../functions/join-trainer-link/core.ts";
import { setFixedSchedule } from "../functions/set-fixed-schedule/core.ts";
import { SUPABASE_DIR, applyAll } from "./helpers/db.ts";

const TP_DIR = join(SUPABASE_DIR, "test-project");
const read = (name: string) => readFileSync(join(TP_DIR, name), "utf8");

/** 가짜 PM(카카오 identity) — 실제 사람 값이 아니다 */
const PM = { id: "00000000-0000-4000-8107-00000000d001", kakaoSub: "1070000001" } as const;
const OTHER_KAKAO = { id: "00000000-0000-4000-8107-00000000d002", kakaoSub: "1070000002" } as const;
const BYSTANDER = "00000000-0000-4000-8107-00000000d009";
/** seed의 파일럿 트레이너(링크 seed-pilot) */
const SEED_PILOT = "00000000-0000-4000-8000-000000000013";

/** trainer-mode.sql의 더미 행 id: 00000000-0000-4071-b<표 번호 3자리>-<번호 12자리> */
const d71 = (kind: number, n: number) =>
  `00000000-0000-4071-b${String(kind).padStart(3, "0")}-${String(n).padStart(12, "0")}`;
const S1 = d71(1, 1);
const S6 = d71(1, 6);
const S7 = d71(1, 7);
const TK1 = d71(5, 1);

// ---------------------------------------------------------------------------
// 로컬 DB
// ---------------------------------------------------------------------------

type Kakao = { readonly id: string; readonly kakaoSub: string };

async function freshDb(options: { seed?: boolean; kakao?: Kakao[] } = {}): Promise<PGlite> {
  const db = new PGlite();
  await applyAll(db, { seed: options.seed ?? false });
  await db.exec(`
    insert into auth.users (id, email) values ('${BYSTANDER}', 'qa107-bystander@example.test');
    insert into public.users (id, role, nickname) values ('${BYSTANDER}', 'student', '기존사용자');
  `);
  for (const k of options.kakao ?? [PM]) {
    await db.query(`insert into auth.users (id, email) values ($1, $2)`, [
      k.id,
      `qa107-${k.kakaoSub}@example.test`,
    ]);
    await db.query(
      `insert into auth.identities (user_id, provider, provider_id, identity_data) values ($1, 'kakao', $2, '{}'::jsonb)`,
      [k.id, k.kakaoSub],
    );
  }
  return db;
}

async function applySql(db: PGlite, sql: string, pmOverride?: string): Promise<void> {
  try {
    if (pmOverride) {
      await db.exec(`begin; set local vocals.dummy_pm_user_id = '${pmOverride}';\n${sql}\ncommit;`);
    } else {
      await db.exec(sql);
    }
  } catch (error) {
    try {
      await db.exec("rollback");
    } catch {
      // 열린 트랜잭션이 없으면 그대로 둔다
    }
    throw error;
  }
}

async function errorOf(fn: () => Promise<unknown>): Promise<string | null> {
  try {
    await fn();
    return null;
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
}

async function count(db: PGlite, sql: string, params: unknown[] = []): Promise<number> {
  const r = await db.query<{ n: number }>(`select count(*)::int as n from (${sql}) q`, params);
  return Number(r.rows[0]?.n ?? 0);
}

/** public 표 전부와 auth 사용자·identity의 행 수 */
async function tableCounts(db: PGlite): Promise<Record<string, number>> {
  const tables = await db.query<{ name: string }>(
    `select c.relname as name from pg_class c
      where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' order by 1`,
  );
  const out: Record<string, number> = {};
  for (const { name } of tables.rows) {
    out[name] = await count(db, `select 1 from public.${name}`);
  }
  out["auth.users"] = await count(db, `select 1 from auth.users`);
  out["auth.identities"] = await count(db, `select 1 from auth.identities`);
  return out;
}

type Sql = { query<R>(text: string, params?: unknown[]): Promise<{ rows: R[] }> };

async function rowsOf<R>(t: Transaction, text: string, params: unknown[]) {
  return { rows: (await t.query<R>(text, params)).rows };
}

/** 서버 함수가 쓰는 연결(service role, 커밋한다) */
function serviceDb(db: PGlite) {
  return {
    query: <R>(text: string, params: unknown[] = []) =>
      db.transaction(async (t) => {
        await t.exec("set local role service_role");
        return rowsOf<R>(t, text, params);
      }),
    transaction: <T>(fn: (tx: Sql) => Promise<T>) =>
      db.transaction(async (t) => {
        await t.exec("set local role service_role");
        return fn({
          query: <R>(text: string, params: unknown[] = []) => rowsOf<R>(t, text, params),
        });
      }),
  };
}

/** 앱(그 사용자로 로그인한 클라이언트)이 하는 쓰기. 커밋한다 */
async function asApp(db: PGlite, userId: string, fn: (t: Transaction) => Promise<void>) {
  await db.transaction(async (t) => {
    await t.query("select set_config('request.jwt.claims', $1, true)", [
      JSON.stringify({ role: "authenticated", sub: userId }),
    ]);
    await t.exec("set local role authenticated");
    await fn(t);
  });
}

function seoulDate(at: Date): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul" }).format(at);
}

/** PM이 가입 중(auth 사용자·카카오 identity만 있고 users 행이 없다)인지 */
async function expectSigningUp(db: PGlite, userId: string = PM.id) {
  expect(await count(db, `select 1 from public.users where id = $1`, [userId])).toBe(0);
  expect(await count(db, `select 1 from auth.users where id = $1`, [userId])).toBe(1);
  expect(await count(db, `select 1 from auth.identities where user_id = $1`, [userId])).toBe(1);
}

/** 1:1 대화를 열고 메시지를 보낸다(open-direct-chat·send-message가 쓰는 행) */
async function openDirectChat(db: PGlite, a: string, b: string) {
  const room = await db.query<{ id: string }>(
    `insert into public.chat_rooms (type, trainer_id) values ('direct', null) returning id`,
  );
  const roomId = room.rows[0]?.id;
  await db.query(
    `insert into public.chat_members (room_id, user_id, member_role) values ($1, $2, 'member'), ($1, $3, 'member')`,
    [roomId, a, b],
  );
  await db.query(
    `insert into public.messages (room_id, sender_id, kind, body) values ($1, $2, 'text', '107 안녕하세요')`,
    [roomId, a],
  );
}

async function registerPushToken(db: PGlite, userId: string, token: string) {
  await db.query(
    `insert into public.push_tokens (user_id, token, platform) values ($1, $2, 'android')`,
    [userId, token],
  );
  // 서버가 보낸 표시(send-pending-pushes)
  await db.query(
    `insert into public.notification_pushes (notification_id)
       select n.id from public.notifications n
        where n.user_id = $1
          and not exists (select 1 from public.notification_pushes p where p.notification_id = n.id)`,
    [userId],
  );
}

// ---------------------------------------------------------------------------
// 1. 트레이너 모드 cleanup
// ---------------------------------------------------------------------------

/** Maestro trainer-writes/01~05와 같은 앱 동작을 서버 함수 core·앱 insert로 한다 */
async function trainerAppWrites(db: PGlite) {
  const svc = serviceDb(db);
  const now = new Date();

  // 01·02 출결 저장(T-13, check-attendance): 2회 남음 → 1회 남음 알림, 1회 남음 → 횟수 소진
  for (const [session, student] of [
    [d71(7, 23), S6],
    [d71(7, 33), S7],
  ] as const) {
    const result = await checkAttendance(
      { db: svc },
      {
        callerId: PM.id,
        body: { session_id: session, records: [{ student_id: student, attendance: "present" }] },
        now,
      },
    );
    expect(result).toEqual({ ok: true });
  }

  // 03 텍스트 코멘트(T-18): 앱이 feedback_comments에 insert → 학생 알림 트리거
  await asApp(db, PM.id, async (t) => {
    await t.query(
      `insert into public.feedback_comments (submission_id, author_id, body, at_sec) values ($1, $2, '107 코멘트', null)`,
      [d71(12, 1), PM.id],
    );
  });

  // 04 숙제 등록(T-15): 오늘 끝난 1:1 회차에 숙제·대상(→ 숙제 알림 트리거)·예시 영상 연결
  const video = await db.query<{ id: string }>(
    `insert into public.videos (owner_id, purpose, storage_key, duration_sec, upload_status)
     values ($1, 'example', 'qa107-example-1', 30, 'ready') returning id`,
    [PM.id],
  );
  await asApp(db, PM.id, async (t) => {
    const hw = await t.query<{ id: string }>(
      `insert into public.homeworks (session_id, trainer_id, description, due_at)
       values ($1, $2, 'Maestro 자동 테스트 숙제', now() + interval '2 days') returning id`,
      [d71(7, 3), PM.id],
    );
    const homeworkId = hw.rows[0]?.id;
    await t.query(`insert into public.homework_targets (homework_id, student_id) values ($1, $2)`, [
      homeworkId,
      S1,
    ]);
    await t.query(`insert into public.homework_videos (homework_id, video_id) values ($1, $2)`, [
      homeworkId,
      video.rows[0]?.id,
    ]);
  });

  // 05 일정 수정(T-09, set-fixed-schedule change): 수요일 오후 7시. 새 고정 일정·회차·참여 행·알림이 생긴다
  const changed = await setFixedSchedule(
    { db: svc },
    {
      callerId: PM.id,
      body: {
        mode: "change",
        ticket_id: TK1,
        effective_from: seoulDate(now),
        slots: [{ weekday: 3, start_time: "19:00" }],
      },
      now,
    },
  );
  expect(changed).toEqual({ ok: true, ticket_id: TK1 });

  // 1:1 대화(DM-01)와 PM 기기 토큰(#85)
  await openDirectChat(db, PM.id, S1);
  await registerPushToken(db, PM.id, "ExponentPushToken[qa107-pm]");
}

describe("#107 trainer-mode-cleanup.sql: 앱이 만든 행까지 지운다", () => {
  it("AUTH-02 출결 기록·코멘트·숙제 등록·일정 수정 뒤에도 cleanup이 오류 없이 끝나고 PM·더미 행이 남지 않는다", async () => {
    const db = await freshDb();
    try {
      const before = await tableCounts(db);
      await applySql(db, read("trainer-mode.sql"));
      await trainerAppWrites(db);

      // 앱이 만든 행(id가 더미가 아님)이 실제로 생겼다
      const appRows = `
        select 'homeworks' from public.homeworks where id::text not like '00000000-0000-4071-b%'
        union all select 'fixed_schedules' from public.fixed_schedules where id::text not like '00000000-0000-4071-b%'
        union all select 'lesson_sessions' from public.lesson_sessions where id::text not like '00000000-0000-4071-b%'
        union all select 'session_attendees' from public.session_attendees where id::text not like '00000000-0000-4071-b%'`;
      expect(await count(db, appRows)).toBeGreaterThanOrEqual(4);

      expect(await errorOf(() => applySql(db, read("trainer-mode-cleanup.sql")))).toBeNull();
      expect(await tableCounts(db)).toEqual(before);
      await expectSigningUp(db);
      expect(await count(db, `select 1 from public.users where id = $1`, [BYSTANDER])).toBe(1);

      // 다시 실행해도 오류가 없고, 트레이너 모드를 다시 넣을 수 있다
      expect(await errorOf(() => applySql(db, read("trainer-mode-cleanup.sql")))).toBeNull();
      expect(await errorOf(() => applySql(db, read("trainer-mode.sql")))).toBeNull();
      expect(await errorOf(() => applySql(db, read("trainer-mode-cleanup.sql")))).toBeNull();
      expect(await tableCounts(db)).toEqual(before);
    } finally {
      await db.close();
    }
  }, 180_000);

  it("AUTH-02 다른 트레이너·학생의 행(seed)과 그들끼리의 대화는 남긴다", async () => {
    const db = await freshDb({ seed: true });
    try {
      await openDirectChat(db, BYSTANDER, SEED_PILOT);
      const before = await tableCounts(db);
      await applySql(db, read("trainer-mode.sql"));
      await trainerAppWrites(db);
      expect(await errorOf(() => applySql(db, read("trainer-mode-cleanup.sql")))).toBeNull();
      expect(await tableCounts(db)).toEqual(before);
    } finally {
      await db.close();
    }
  }, 180_000);
});

// ---------------------------------------------------------------------------
// 2. 앱 가입 되돌리기
// ---------------------------------------------------------------------------

describe("#107 app-signup-cleanup.sql: 앱으로 가입한 PM을 가입 중으로 되돌린다", () => {
  it("AUTH-02 AUTH-06 학생 가입 → 파일럿 합류·수강권 발급·숙제·채팅 뒤 되돌리면 가입 중이고 다른 사람 행은 남는다", async () => {
    const db = await freshDb({ seed: true });
    try {
      const before = await tableCounts(db);
      const svc = serviceDb(db);
      const now = new Date();

      // C-04 → C-05 학생 가입(complete-signup)
      expect(
        await completeSignup(
          { db: svc },
          { callerId: PM.id, body: { role: "student", nickname: "메이스트로학생" } },
        ),
      ).toEqual({ ok: true });
      // S-05 링크로 파일럿 트레이너 합류(join-trainer-link)
      expect(
        await joinTrainerLink({ db: svc }, { callerId: PM.id, body: { link_slug: "seed-pilot" } }),
      ).toEqual({ ok: true, result: "created" });
      // 트레이너가 T-09로 파일럿 수강권 발급과 첫 일정(set-fixed-schedule issue)
      const enrollment = await db.query<{ id: string }>(
        `select id from public.enrollments where student_id = $1`,
        [PM.id],
      );
      const issued = await setFixedSchedule(
        { db: svc },
        {
          callerId: SEED_PILOT,
          body: {
            mode: "issue",
            enrollment_id: enrollment.rows[0]?.id,
            session_count: 4,
            duration_min: 50,
            effective_from: seoulDate(now),
            slots: [{ weekday: 3, start_time: "19:00" }],
          },
          now,
        },
      );
      expect(issued.ok).toBe(true);
      // 트레이너가 PM의 첫 회차에 숙제를 낸다(→ PM 숙제 알림)
      await asApp(db, SEED_PILOT, async (t) => {
        const hw = await t.query<{ id: string }>(
          `insert into public.homeworks (session_id, trainer_id, description, due_at)
           select s.id, $1, '107 파일럿 숙제', s.ends_at + interval '7 days'
             from public.lesson_sessions s
             join public.session_attendees a on a.session_id = s.id
            where a.student_id = $2
            order by s.starts_at limit 1
           returning id`,
          [SEED_PILOT, PM.id],
        );
        await t.query(
          `insert into public.homework_targets (homework_id, student_id) values ($1, $2)`,
          [hw.rows[0]?.id, PM.id],
        );
      });
      // 단체 채팅방(수강권 트리거가 PM을 넣는다)에 메시지, 트레이너와 1:1 대화, 기기 토큰
      expect(
        await count(
          db,
          `select 1 from public.chat_members m join public.chat_rooms r on r.id = m.room_id
            where r.type = 'group' and m.user_id = $1`,
          [PM.id],
        ),
      ).toBe(1);
      await db.query(
        `insert into public.messages (room_id, sender_id, kind, body)
         select m.room_id, $1, 'text', '107 단체방' from public.chat_members m
           join public.chat_rooms r on r.id = m.room_id
          where r.type = 'group' and m.user_id = $1`,
        [PM.id],
      );
      await openDirectChat(db, PM.id, SEED_PILOT);
      await registerPushToken(db, PM.id, "ExponentPushToken[qa107-student]");

      expect(await errorOf(() => applySql(db, read("app-signup-cleanup.sql")))).toBeNull();
      await expectSigningUp(db);
      expect(await tableCounts(db)).toEqual(before);

      // 다시 실행해도 오류 없이 아무것도 바꾸지 않고, 가입 중이라 모드 파일을 바로 넣을 수 있다
      expect(await errorOf(() => applySql(db, read("app-signup-cleanup.sql")))).toBeNull();
      expect(await tableCounts(db)).toEqual(before);
      expect(await errorOf(() => applySql(db, read("trainer-pending-mode.sql")))).toBeNull();
    } finally {
      await db.close();
    }
  }, 180_000);

  it("AUTH-02 AUTH-04 트레이너 가입 신청 → T-03 장르 저장 뒤 되돌리면 가입 중이다(pending cleanup은 앱 가입 행을 남긴다)", async () => {
    const db = await freshDb();
    try {
      const before = await tableCounts(db);
      const svc = serviceDb(db);
      expect(
        await completeSignup(
          { db: svc },
          {
            callerId: PM.id,
            body: { role: "trainer", nickname: "메이스트로트레이너", business_type: "individual" },
          },
        ),
      ).toEqual({ ok: true });
      await db.exec(`
        insert into public.genres (name) values ('큐에이107장르') on conflict (name) do nothing;
        insert into public.trainer_genres (trainer_id, genre_id)
          select '${PM.id}', id from public.genres where name = '큐에이107장르';
      `);
      await registerPushToken(db, PM.id, "ExponentPushToken[qa107-trainer]");
      const genres = await count(db, `select 1 from public.genres`);

      // pending 모드 cleanup은 고정 더미 링크로만 찾으므로 앱으로 가입한 PM은 남는다(#79 계약)
      expect(
        await errorOf(() => applySql(db, read("trainer-pending-mode-cleanup.sql"))),
      ).toBeNull();
      expect(await count(db, `select 1 from public.users where id = $1`, [PM.id])).toBe(1);

      expect(await errorOf(() => applySql(db, read("app-signup-cleanup.sql")))).toBeNull();
      await expectSigningUp(db);
      // 장르 목록(genres)은 참조 데이터라 남는다
      expect(await tableCounts(db)).toEqual({ ...before, genres });
      expect(await errorOf(() => applySql(db, read("trainer-mode.sql")))).toBeNull();
    } finally {
      await db.close();
    }
  }, 180_000);

  for (const [mode, cleanup] of [
    ["trainer-mode.sql", "trainer-mode-cleanup.sql"],
    ["trainer-pending-mode.sql", "trainer-pending-mode-cleanup.sql"],
    ["trainer-rejected-mode.sql", "trainer-rejected-mode-cleanup.sql"],
    ["dummy-data.sql", "dummy-data-cleanup.sql"],
  ] as const) {
    it(`AUTH-02 ${mode}가 들어간 상태면 아무것도 지우지 않고 ${cleanup}를 안내하며 멈춘다`, async () => {
      const db = await freshDb();
      try {
        await applySql(db, read(mode));
        const before = await tableCounts(db);
        const error = await errorOf(() => applySql(db, read("app-signup-cleanup.sql")));
        expect(error ?? "").toContain(cleanup);
        expect(await tableCounts(db)).toEqual(before);
      } finally {
        await db.close();
      }
    }, 180_000);
  }

  it("AUTH-02 카카오 사용자가 2명이면 set local 한 줄 없이는 멈추고, 그 줄로 고른 사람만 되돌린다", async () => {
    const db = await freshDb({ kakao: [PM, OTHER_KAKAO] });
    try {
      const svc = serviceDb(db);
      for (const k of [PM, OTHER_KAKAO]) {
        expect(
          await completeSignup(
            { db: svc },
            { callerId: k.id, body: { role: "student", nickname: `학생${k.kakaoSub.slice(-1)}` } },
          ),
        ).toEqual({ ok: true });
      }
      const before = await tableCounts(db);
      expect(await errorOf(() => applySql(db, read("app-signup-cleanup.sql")))).toContain(
        "지금 2명",
      );
      expect(await tableCounts(db)).toEqual(before);

      expect(await errorOf(() => applySql(db, read("app-signup-cleanup.sql"), PM.id))).toBeNull();
      await expectSigningUp(db);
      expect(await count(db, `select 1 from public.users where id = $1`, [OTHER_KAKAO.id])).toBe(1);
      expect(
        await count(db, `select 1 from public.user_account_records where user_id = $1`, [
          OTHER_KAKAO.id,
        ]),
      ).toBe(1);
    } finally {
      await db.close();
    }
  }, 180_000);
});

// ---------------------------------------------------------------------------
// 3. 트레이너 모드의 고정 일정 요일·시각
// ---------------------------------------------------------------------------

describe("#107 trainer-mode.sql: 학생1 고정 일정에 요일·시각이 있다(T-08 [일정 수정])", () => {
  it("SCH-04 진행 중 1:1 수강권(학생1)의 지금 고정 일정에 요일·시각 1줄이 있고 다시 넣어도 늘지 않는다", async () => {
    const db = await freshDb();
    try {
      await applySql(db, read("trainer-mode.sql"));
      // 앱(T-08)이 읽는 것과 같은 모양: 수강권의 지금 고정 일정(effective_to 없음)과 그 요일·시각
      const current = `
        select sl.weekday, sl.start_time::text as start_time
          from public.fixed_schedules f
          join public.fixed_schedule_slots sl on sl.fixed_schedule_id = f.id
         where f.ticket_id = $1 and f.effective_to is null`;
      const slots = (await db.query<{ weekday: number; start_time: string }>(current, [TK1])).rows;
      expect(slots).toHaveLength(1);
      expect(slots[0]?.start_time).toBe("19:00:00");
      // 다가오는 회차(오늘+2일)의 요일. 수요일이면 목요일(Maestro 05가 수요일로 바꾼다)
      const upcoming = await db.query<{ dow: number }>(
        `select extract(dow from s.starts_at at time zone 'Asia/Seoul')::int as dow
           from public.lesson_sessions s where s.id = $1`,
        [d71(7, 4)],
      );
      const dow = upcoming.rows[0]?.dow;
      expect(slots[0]?.weekday).toBe(dow === 3 ? 4 : dow);
      expect(slots[0]?.weekday).not.toBe(3);
      // 다른 학생의 수강권·반 일정에는 넣지 않는다
      expect(await count(db, `select 1 from public.fixed_schedule_slots`)).toBe(1);

      expect(await errorOf(() => applySql(db, read("trainer-mode.sql")))).toBeNull();
      expect(await count(db, `select 1 from public.fixed_schedule_slots`)).toBe(1);
    } finally {
      await db.close();
    }
  }, 180_000);
});
