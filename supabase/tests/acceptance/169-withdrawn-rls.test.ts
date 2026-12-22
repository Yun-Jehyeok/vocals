// 인수 테스트: 이슈 #169 앱 안 탈퇴 — 탈퇴 계정의 직접 쓰기 막기(완료 조건 12, 회귀)와 탈퇴한 트레이너 공개 범위(완료 조건 13)
// (QA가 개발 전에 쓴다. 개발은 고치지 않는다. 틀렸다고 보면 `[질문] 받는 역할: QA`)
//
// 근거: 이슈 #169 완료 조건 12·13, 팀장 결정 T7(RLS: trainer_profile_is_public 판정에 users.status = active),
//   문서 PR #170 docs/erd.md 2장("탈퇴한 사용자는 자기 정보를 고칠 수 없다", "탈퇴한 트레이너는 S-20에 나오지 않고 S-01은 '볼 수 없음'"),
//   5장("직접 쓰기는 모두 탈퇴하지 않은 사용자만"), 7장(채팅 직접 쓰기), PRD AUTH-07, TRN-02, MKT-01.
//
// 판정 방법: 서버 함수와 상관없이 준비 단계에서 users.status를 withdrawn으로 바꾼 뒤 그 사람(또는 다른 사람)으로 실행한다.
//   완료 조건 12는 기존 RLS의 회귀 확인이라 지금도 통과할 수 있다. 완료 조건 13은 지금 main에서 실패해야 한다.
//   "막힘"은 오류(권한·정책·제약) 또는 바뀐 행 0개 둘 다로 본다.
import type { PGlite, Transaction } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { anon, asUser, queryAs } from "../helpers/db.ts";
import type { Actor } from "../helpers/db.ts";
import {
  DM,
  HW,
  P,
  PRODUCT,
  SEED,
  SS,
  SUB,
  TV_SLUG,
  VID,
  createBundle169Db,
} from "./169-fixture.ts";

let db: PGlite;
beforeAll(async () => {
  db = await createBundle169Db();
});
afterAll(async () => {
  await db?.close();
});

const withdraw =
  (...ids: string[]) =>
  async (tx: Transaction) => {
    await tx.query(`update public.users set status = 'withdrawn' where id = any($1::uuid[])`, [
      ids,
    ]);
  };

async function expectBlocked(
  actor: Actor,
  sql: string,
  params: unknown[],
  setup: (tx: Transaction) => Promise<void>,
) {
  // 권한·정책·제약 오류 = 막힘(null)
  const affected = await queryAs(db, actor, sql, params, { setup }).then(
    (r) => r.affectedRows,
    () => null,
  );
  if (affected !== null) expect(affected, `${sql} 이(가) 막히지 않았다`).toBe(0);
}

/** 같은 쓰기가 탈퇴 전에는 되는지(판정이 탈퇴 때문에 막힌 것인지 확인) */
async function expectAllowed(actor: Actor, sql: string, params: unknown[]) {
  const r = await queryAs(db, actor, sql, params);
  expect(r.affectedRows, `${sql} 이(가) 탈퇴 전에도 되지 않는다(테스트 준비 확인)`).toBeGreaterThan(
    0,
  );
}

type Write = { name: string; actor: string; sql: string; params: unknown[]; control?: boolean };
const WRITES: Write[] = [
  {
    name: "학생 닉네임 고치기",
    actor: P.SA,
    sql: `update public.users set nickname = '큐에이바꿈' where id = $1`,
    params: [P.SA],
    control: true,
  },
  {
    name: "학생 프로필 사진 주소 고치기",
    actor: P.SA,
    sql: `update public.users set profile_image_url = null where id = $1`,
    params: [P.SA],
    control: true,
  },
  {
    name: "학생 숙제 제출 만들기",
    actor: P.SA,
    sql: `insert into public.submissions (homework_id, student_id, video_id) values ($1, $2, $3)`,
    params: [HW.TA_SA, P.SA, VID.SA_P2_EARLY],
    control: true,
  },
  {
    name: "학생 1:1 대화 메시지 직접 넣기",
    actor: P.SA,
    sql: `insert into public.messages (room_id, sender_id, kind, body) values ($1, $2, 'text', 'qa169 탈퇴 뒤')`,
    params: [DM.SA_SB, P.SA],
  },
  {
    name: "학생 프로필 사진 파일 올리기(profile-images 본인 폴더)",
    actor: P.SA,
    sql: `insert into storage.objects (bucket_id, name, owner_id, metadata)
          values ('profile-images', $1, $2, '{"mimetype":"image/jpeg","size":120000}')`,
    params: [`${P.SA}/qa169-after.jpg`, P.SA],
    control: true,
  },
  {
    name: "트레이너 프로필(소개글) 고치기",
    actor: P.TA,
    sql: `update public.trainer_profiles set bio = 'qa169 바꿈' where user_id = $1`,
    params: [P.TA],
    control: true,
  },
  {
    name: "트레이너 숙제 만들기",
    actor: P.TA,
    sql: `insert into public.homeworks (session_id, trainer_id, description, due_at) values ($1, $2, 'qa169 새 숙제', '2026-12-30 23:59:00+09')`,
    params: [SS.SA_PAST, P.TA],
    control: true,
  },
  {
    name: "트레이너 피드백 달기",
    actor: P.TA,
    sql: `insert into public.feedback_comments (submission_id, author_id, body) values ($1, $2, 'qa169 탈퇴 뒤 피드백')`,
    params: [SUB.SA, P.TA],
    control: true,
  },
  {
    name: "트레이너 장르 넣기",
    actor: P.TA,
    sql: `insert into public.trainer_genres (trainer_id, genre_id) values ($1, 2)`,
    params: [P.TA],
    control: true,
  },
];

describe("#169 완료 조건 12 [AUTH-07] 탈퇴 뒤 그 사용자의 직접 쓰기는 모두 거절된다(기존 RLS 회귀)", () => {
  for (const w of WRITES) {
    it(`AUTH-07: ${w.name} — 탈퇴 뒤 거절`, async () => {
      if (w.control) await expectAllowed(asUser(w.actor), w.sql, w.params);
      await expectBlocked(asUser(w.actor), w.sql, w.params, withdraw(w.actor));
    });
  }
});

// ---------------------------------------------------------------------------

const PROFILE_BY_ID = `select user_id::text from public.trainer_profiles where user_id = $1`;
const LIST = `select user_id::text from public.trainer_profiles where approval_status = 'approved' and listed`;
const GENRES = `select genre_id from public.trainer_genres where trainer_id = $1`;
const PRODUCTS = `select id::text from public.lesson_products where id = $1`;
const VIEWERS: [string, Actor][] = [
  ["로그인하지 않은 사람", anon],
  ["수강 관계 없는 학생", asUser(SEED.student1)],
  ["다른 트레이너", asUser(P.TB)],
];

describe("#169 완료 조건 13 [TRN-02, MKT-01] 탈퇴한 트레이너는 S-20 목록·검색에 없고 S-01도 '볼 수 없음', 링크 진입은 빈 결과", () => {
  for (const [who, actor] of VIEWERS) {
    it(`MKT-01: (준비 확인) 탈퇴 전에는 S-20 목록·S-01에 보인다(${who})`, async () => {
      const list = await queryAs<{ user_id: string }>(db, actor, LIST);
      expect(list.rows.map((r) => r.user_id)).toContain(P.TV);
      expect((await queryAs(db, actor, PROFILE_BY_ID, [P.TV])).rows).toHaveLength(1);
    });

    it(`MKT-01: 탈퇴하면 S-20 목록·검색에 나오지 않는다(${who})`, async () => {
      const list = await queryAs<{ user_id: string }>(db, actor, LIST, [], {
        setup: withdraw(P.TV),
      });
      expect(list.rows.map((r) => r.user_id)).not.toContain(P.TV);
    });

    it(`TRN-02: 탈퇴하면 S-01을 id로 열어도 프로필·장르·상품이 보이지 않는다('볼 수 없음', ${who})`, async () => {
      const setup = withdraw(P.TV);
      expect((await queryAs(db, actor, PROFILE_BY_ID, [P.TV], { setup })).rows).toHaveLength(0);
      expect((await queryAs(db, actor, GENRES, [P.TV], { setup })).rows).toHaveLength(0);
      expect((await queryAs(db, actor, PRODUCTS, [PRODUCT.TV], { setup })).rows).toHaveLength(0);
    });

    it(`TRN-02: 탈퇴하면 링크 진입(find_trainer_by_link_slug)은 빈 결과다(${who})`, async () => {
      const r = await queryAs(
        db,
        actor,
        `select * from public.find_trainer_by_link_slug($1)`,
        [TV_SLUG],
        {
          setup: withdraw(P.TV),
        },
      );
      expect(r.rows).toHaveLength(0);
    });
  }

  it("TRN-02: 다른 공개 트레이너는 그대로 보인다(탈퇴한 트레이너만 빠진다)", async () => {
    const list = await queryAs<{ user_id: string }>(db, anon, LIST, [], { setup: withdraw(P.TV) });
    const ids = list.rows.map((r) => r.user_id);
    expect(ids).toContain(P.TA);
    expect(ids).toContain(SEED.trainerApproved);
  });
});
