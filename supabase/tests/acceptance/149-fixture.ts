// 인수 테스트 #149 출결 미체크 알림(ATT-04)의 준비 데이터와 서버 함수 scheduled-pushes를 부르는 장치. QA가 쓴다. 개발은 고치지 않는다.
//
// 근거: 이슈 #149 완료 조건, docs/decisions.md 2026-12-21 "출결 미체크 알림 세부(#149)" (1)~(5),
//   docs/erd.md 8장 `attendance_unchecked`·"예약 보내기", docs/tech-stack.md 3.6(함수 표·예약 작업), docs/screens.md C-06
//
// 준비 데이터(createBundle149Db): #85 준비 데이터(85-fixture.ts createBundle85Db: 기존 알림을 하루 전으로 옮김, 학생2·T11 기기 토큰) 위에
//   기기 토큰을 더한다: 파일럿 트레이너(13) ios·android 두 개, 비노출 트레이너(12) ios 하나, 정지 트레이너(16) android 하나.
//   회차는 각 테스트가 지금 시각(DB now()) 기준으로 만든다(insertSession). seed의 회차는 모두 2026-06~11이라 창 밖이다
//   (149-scheduled-pushes.test.ts "준비 확인"이 본다).
//
// seed에서 쓰는 수강 관계(회차 트리거가 트레이너·반·수강권 유형을 검사하므로 seed의 고정 일정을 쓴다):
//   T13 그룹(고정 일정 8003-04, 반 8002-13): 학생1(수강권 46, active)·학생2(수강권 47, active)
//   T12 1:1(고정 일정 8003-02): 학생1(수강권 41, active)
//   T12 1:1 끝난 수강권(고정 일정 8003-05): 학생2(수강권 43, ended)
//   T16 1:1(고정 일정 8003-03): 학생2(수강권 45, active). T16은 승인 상태 정지(suspended), users.status active
//
// ---------------------------------------------------------------------------
// 서버 함수 계약 (이슈 #149, decisions 2026-12-21, erd 8장, tech-stack 3.6.
// 이름·입력 키·결과 모양 중 문서가 정하지 않은 것은 QA가 정했다. 다르게 하려면 `[질문] 받는 역할: QA`)
// ---------------------------------------------------------------------------
// supabase/functions/scheduled-pushes/index.ts(진입점, Deno) + core.ts(핵심 처리). core.ts는 Deno 전역·npm:·jsr: 가져오기 없이
// Node(vitest)에서 import 된다(#85와 같다). PushDb·FetchLike는 85-fixture.ts 머리말과 같다.
//
//   export async function scheduledPushes(
//     deps: { db: PushDb; env: { CRON_SECRET?: string; EXPO_ACCESS_TOKEN?: string }; fetch: FetchLike },
//     input: { authorization: string | null },   // 요청의 Authorization 헤더 값 그대로(없으면 null)
//   ): Promise<{ ok: true } | { ok: false; error: "unauthorized" | "not_configured" }>
//
//   판정 차례
//   1) env.CRON_SECRET이 없거나 빈 값 → { ok: false, error: "not_configured" }. 헤더와 상관없이. DB·Expo를 건드리지 않는다.
//   2) authorization이 정확히 `Bearer ${CRON_SECRET}`가 아니면 → { ok: false, error: "unauthorized" }. 아무것도 바꾸지 않는다.
//      (헤더 없음, 다른 값, 로그인 사용자의 JWT, "Bearer " 없이 비밀값만, 비밀값 뒤에 글자가 더 붙음 모두.) 비교는 상수 시간.
//   3) 한 트랜잭션으로 대상 회차마다 attendance_unchecked 알림 행을 만든다(이미 있으면 건너뛴다, 고유 인덱스와 충돌해도 실패하지 않는다).
//   4) 이어서 공통 보내기 동작(#85, _shared/push.ts dispatchPendingPushes)을 한다. 그 호출이 만든 알림과, 만든 지 10분 안이고
//      notification_pushes 줄이 없는 다른 알림을 보낸다. env.EXPO_ACCESS_TOKEN이 없거나 비면 보내지 않고 표시 줄도 만들지 않는다
//      (이때도 결과는 { ok: true }). Expo 실패(던짐·500·오류 티켓)는 결과를 바꾸지 않는다({ ok: true }).
//   5) 결과는 { ok: true } 그대로(알림 id·사용자·토큰·회차 id·개수를 담지 않는다).
//   - "지금"은 DB 시각 now()다(10분 창과 같은 시계). 대상: lesson_sessions.status = 'scheduled'이고
//     ends_at + 1시간 ≤ now() < ends_at + 25시간이고, attendance = 'none'이면서 수강권(tickets.status)이 'ended'가 아닌
//     참여 행이 하나 이상 있는 회차. 받는 사람은 lesson_sessions.trainer_id, users.status = 'active'일 때만(승인 상태는 보지 않는다).
//     행: notifications(user_id = 트레이너, type = 'attendance_unchecked', payload = { "session_id": 회차 id }).
//   - 로그(console.*)에는 오류 종류만. 알림 id·사용자 id·토큰·회차 id·비밀값을 남기지 않는다.
//
//   index.ts: 요청의 Authorization 헤더를 input.authorization으로, Deno.env의 CRON_SECRET·EXPO_ACCESS_TOKEN을 env로,
//   전역 fetch를 fetch로 넘긴다. Supabase Auth(JWT)로 부른 사람을 찾지 않는다(supabase/config.toml [functions.scheduled-pushes]
//   verify_jwt = false). 상태 코드: ok 200, unauthorized 401, not_configured 503, 던지면 500 { ok: false, error: "internal" }.
//   상태 표는 send-pending-pushes·mux-webhook처럼 `오류코드: 상태` 모양(예: `unauthorized: 401`)으로 index.ts에 둔다.
import type { PGlite, Transaction } from "@electric-sql/pglite";
import { createBundle85Db, expoToken, loadCore } from "./85-fixture.ts";
import type { FetchLike, PushDb } from "./85-fixture.ts";
import { SEED } from "../helpers/seed-ids.ts";

export { SEED };
export {
  EXPO_ACCESS_TOKEN,
  EXPO_PUSH_URL,
  TOKEN,
  allNicknames,
  ageNotifications,
  committingDb,
  expoDouble,
  inTx,
  insertNotification,
  postgresJsRunner,
  pushedIds,
  savepointDb,
  setStatus,
  tokenRows,
} from "./85-fixture.ts";
export type { Delivery, ExpoDouble, FetchLike, PushDb } from "./85-fixture.ts";

export const CRON_SECRET = "qa149-cron-secret-0123456789abcdef0123456789abcdef";
export const ENV = { CRON_SECRET, EXPO_ACCESS_TOKEN: "qa85-expo-access-token" } as const;
export const AUTH = `Bearer ${CRON_SECRET}`;

export const TYPE = "attendance_unchecked";
/** 고정 문구(docs/screens.md C-06, 이슈 #149 디자인) */
export const TITLE = "출결 체크가 남았어요";
export const BODY = "눌러서 끝난 레슨의 출결을 체크해 주세요.";

export const uuid149 = (n: number) => `00000000-0000-4000-8149-${String(n).padStart(12, "0")}`;

const s8002 = (n: string) => `00000000-0000-4000-8002-0000000000${n}`;
const s8003 = (n: string) => `00000000-0000-4000-8003-0000000000${n}`;

/** seed 수강권 */
export const TK = {
  T41_S1_T12: s8002("41"),
  T43_S2_T12_ENDED: s8002("43"),
  T45_S2_T16: s8002("45"),
  T46_S1_T13_GROUP: s8002("46"),
  T47_S2_T13_GROUP: s8002("47"),
} as const;

export type Attendance = "none" | "present" | "absent" | "makeup" | "pre_canceled";

/** 회차 종류(seed 고정 일정에 묶인 정기 회차) */
export const KIND = {
  /** T13 그룹: 학생1(46)·학생2(47) */
  T13_GROUP: {
    trainer: SEED.trainerPilot,
    fixed: s8003("04"),
    group: s8002("13"),
    seats: [
      [TK.T46_S1_T13_GROUP, SEED.student1],
      [TK.T47_S2_T13_GROUP, SEED.student2],
    ],
  },
  /** T12 1:1: 학생1(41) */
  T12_PRIVATE: {
    trainer: SEED.trainerUnlisted,
    fixed: s8003("02"),
    group: null,
    seats: [[TK.T41_S1_T12, SEED.student1]],
  },
  /** T12 1:1 끝난 수강권: 학생2(43, ended) */
  T12_ENDED: {
    trainer: SEED.trainerUnlisted,
    fixed: s8003("05"),
    group: null,
    seats: [[TK.T43_S2_T12_ENDED, SEED.student2]],
  },
  /** T16(정지) 1:1: 학생2(45) */
  T16_PRIVATE: {
    trainer: SEED.trainerSuspended,
    fixed: s8003("03"),
    group: null,
    seats: [[TK.T45_S2_T16, SEED.student2]],
  },
} as const satisfies Record<
  string,
  {
    trainer: string;
    fixed: string;
    group: string | null;
    seats: readonly (readonly [string, string])[];
  }
>;
export type KindName = keyof typeof KIND;

/**
 * 회차 하나와 참여 행을 만든다(서버 권한으로 이미 들어간 tx).
 * endsAgo: ends_at을 now()에서 얼마 전으로 둘지(Postgres interval 글). 레슨 길이는 50분.
 * attendances: 자리(seats) 차례대로 출결. 생략하면 모두 none.
 */
export async function insertSession(
  tx: Transaction | PGlite,
  spec: {
    id: string;
    kind: KindName;
    endsAgo: string;
    status?: "scheduled" | "canceled";
    attendances?: readonly Attendance[];
  },
): Promise<string> {
  const k = KIND[spec.kind];
  await tx.query(
    `insert into public.lesson_sessions
       (id, trainer_id, group_class_id, fixed_schedule_id, kind, mode, starts_at, ends_at, status)
     values ($1, $2, $3, $4, 'regular', 'offline',
             now() - ($5::text)::interval - interval '50 minutes',
             now() - ($5::text)::interval,
             $6::public.lesson_sessions_status)`,
    [spec.id, k.trainer, k.group, k.fixed, spec.endsAgo, spec.status ?? "scheduled"],
  );
  const seats = k.seats as readonly (readonly [string, string])[];
  for (let i = 0; i < seats.length; i++) {
    const [ticket, student] = seats[i] as readonly [string, string];
    const attendance = spec.attendances?.[i] ?? "none";
    await tx.query(
      `insert into public.session_attendees
         (session_id, ticket_id, student_id, attendance, canceled_by, deducted, checked_at)
       values ($1, $2, $3, $4::public.session_attendees_attendance,
               $5::public.session_attendees_canceled_by, $6,
               case when $4 = 'none' then null else now() end)`,
      [
        spec.id,
        ticket,
        student,
        attendance,
        attendance === "pre_canceled" ? "student" : null,
        attendance === "present" || attendance === "absent" || attendance === "makeup",
      ],
    );
  }
  return spec.id;
}

export type AlertRow = {
  id: string;
  user_id: string;
  type: string;
  payload: unknown;
  read_at: string | null;
};

/** attendance_unchecked 알림 행 전부(서버 권한) */
export async function unchecked(tx: Transaction | PGlite): Promise<AlertRow[]> {
  const r = await tx.query<AlertRow>(
    `select id::text, user_id::text, type, payload, read_at::text
       from public.notifications where type = 'attendance_unchecked'
      order by payload->>'session_id', user_id`,
  );
  return r.rows;
}
/** attendance_unchecked 알림을 받은 회차 id들(정렬) */
export async function uncheckedSessions(tx: Transaction | PGlite): Promise<string[]> {
  return (await unchecked(tx)).map((r) => (r.payload as { session_id?: string }).session_id ?? "?");
}

/** 준비 데이터의 기기 토큰(#149에서 더함) */
export const TTOKEN = {
  T13_IOS: expoToken("t13-ios"),
  T13_ANDROID: expoToken("t13-android"),
  T12: expoToken("t12"),
  T16: expoToken("t16"),
} as const;

/** #85 준비 데이터 + 트레이너 기기 토큰(서버로 넣고 커밋한다) */
export async function createBundle149Db(): Promise<PGlite> {
  const db = await createBundle85Db();
  try {
    await db.transaction(async (tx) => {
      await tx.exec("set local role service_role");
      await tx.query(
        `insert into public.push_tokens (user_id, token, platform) values
           ($1, $2, 'ios'), ($1, $3, 'android'), ($4, $5, 'ios'), ($6, $7, 'android')`,
        [
          SEED.trainerPilot,
          TTOKEN.T13_IOS,
          TTOKEN.T13_ANDROID,
          SEED.trainerUnlisted,
          TTOKEN.T12,
          SEED.trainerSuspended,
          TTOKEN.T16,
        ],
      );
    });
  } catch (error) {
    await db.close();
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`#149 준비 데이터를 서버(service_role)로 넣지 못했다: ${message}`, {
      cause: error,
    });
  }
  return db;
}

export type ScheduledResult =
  { ok: true; [key: string]: unknown } | { ok: false; error: string; [key: string]: unknown };
export type ScheduledPushes = (
  deps: { db: PushDb; env: { CRON_SECRET?: string; EXPO_ACCESS_TOKEN?: string }; fetch: FetchLike },
  input: { authorization: string | null },
) => Promise<ScheduledResult>;

export const loadScheduledPushes = () =>
  loadCore<ScheduledPushes>("scheduled-pushes", "scheduledPushes");
