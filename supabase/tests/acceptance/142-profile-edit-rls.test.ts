// 인수 테스트: 이슈 #142 파일럿 프로필 수정 — 저장이 기존 RLS로 되는지(완료 조건 5·9·11·12·13·14의 DB 쪽)
// (QA가 개발 전에 쓴다. 개발은 고치지 않는다. 틀렸다고 보면 `[질문] 받는 역할: QA`)
//
// 근거: 이슈 #142 완료 조건·데이터 변경(없음), docs/screens.md S-19·T-03·T-23 #142 줄, docs/decisions.md 2026-12-15 #142 (3),
//   docs/erd.md 2장(users 컬럼 권한 nickname·profile_image_url, users_update_own, trainer_profiles_update는 승인 상태 조건 없음,
//   trainer_genres_*_own, profile-images 저장소 정책). PRD AUTH-06, AUTH-07, TRN-01, TRN-08, MKT-07, ADM-02.
//
// 이번 이슈는 마이그레이션·서버 함수가 없다(기획 판단). 그래서 이 파일은 개발 전에도 통과해야 정상이다.
//   화면이 쓰는 쓰기(학생 users update, 트레이너 T-03 저장)가 지금 RLS로 되고, 그 밖은 막히는지를 고정한다(회귀 보호).
//   상태별 T-03 항목 수정의 자세한 칸은 79-account-rls.test.ts A6, 저장소 정책은 A7에 있다. 여기서는 #142의 진입 사용자
//   (활성 학생, T-23에 오는 approved·suspended 트레이너)만 다시 본다.
// 판정
//   - 권한은 RLS 매트릭스(describeRlsMatrix): 1행 이상 바뀌면 허용, 0행·42501이면 차단.
//   - 저장한 값이 학생에게 보이는지(S-01·S-20 읽기)는 한 트랜잭션 안에서 트레이너로 쓰고 학생으로 읽어 본다(끝나면 되돌린다).
import type { PGlite, Transaction } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { asUser, createTestDb } from "../helpers/db.ts";
import type { OpCase } from "../helpers/rls-matrix.ts";
import { describeRlsMatrix } from "../helpers/rls-matrix.ts";
import { SEED } from "../helpers/seed-ids.ts";
import { BUCKET, photoUrl } from "./79-fixture.ts";

let db: PGlite;
beforeAll(async () => {
  db = await createTestDb();
});
afterAll(async () => {
  await db?.close();
});
const getDb = () => db;

const setUser = (id: string, set: string, params: unknown[] = []): OpCase => ({
  sql: `update public.users set ${set} where id = $1`,
  params: [id, ...params],
});
const OBJ = (owner: string, file: string) => `${owner}/${file}`;
const upload = (owner: string): OpCase => ({
  sql: `insert into storage.objects (bucket_id, name, owner_id, metadata)
        values ('${BUCKET}', $1, $2, '{"mimetype":"image/jpeg","size":120000}')`,
  params: [OBJ(owner, "5a1d0142-0000-4000-8142-00000000f001.jpg"), owner],
});
const removeOld = (owner: string): OpCase => ({
  sql: `delete from storage.objects where bucket_id = '${BUCKET}' and name = $1`,
  params: [OBJ(owner, "old-142.jpg")],
  setup: async (tx: Transaction) => {
    await tx.query(
      `insert into storage.objects (bucket_id, name, owner_id, metadata)
       values ('${BUCKET}', $1, $2, '{"mimetype":"image/jpeg","size":120000}')
       on conflict (bucket_id, name) do nothing`,
      [OBJ(owner, "old-142.jpg"), owner],
    );
  },
});

// ===========================================================================
// 완료 조건 9(+5): 학생 프로필 저장은 내 users 행의 nickname·profile_image_url만
// ===========================================================================

describeRlsMatrix(
  {
    title:
      "#142 완료 조건 9 학생 프로필 저장은 내 users 행의 nickname·profile_image_url만 바꾼다(역할·상태·남의 행 불가) — AUTH-06, AUTH-07",
    actors: { 학생: asUser(SEED.student1) },
    cases: {
      "users:내 닉네임": { update: setUser(SEED.student1, "nickname = $2", ["노래하는고래"]) },
      "users:내 사진 주소": {
        update: setUser(SEED.student1, "profile_image_url = $2", [photoUrl(SEED.student1)]),
      },
      "users:내 닉네임+사진 한 번에": {
        update: setUser(SEED.student1, "nickname = $2, profile_image_url = $3", [
          "새닉네임",
          photoUrl(SEED.student1),
        ]),
      },
      "users:내 역할": { update: setUser(SEED.student1, "role = 'trainer'") },
      "users:내 상태": { update: setUser(SEED.student1, "status = 'withdrawn'") },
      "users:다른 학생 닉네임": {
        update: setUser(SEED.student2, "nickname = $2", ["침입닉네임"]),
      },
      "users:트레이너 사진 주소": {
        update: setUser(SEED.trainerApproved, "profile_image_url = $2", [
          photoUrl(SEED.trainerApproved),
        ]),
      },
      "storage.objects:내 폴더": {
        insert: upload(SEED.student1),
        delete: removeOld(SEED.student1),
      },
      "storage.objects:다른 학생 폴더": {
        insert: upload(SEED.student2),
        delete: removeOld(SEED.student2),
      },
    },
    rows: [
      ["학생", "users:내 닉네임", "-", "-", "allow", "-"],
      ["학생", "users:내 사진 주소", "-", "-", "allow", "-"],
      ["학생", "users:내 닉네임+사진 한 번에", "-", "-", "allow", "-"],
      ["학생", "users:내 역할", "-", "-", "deny", "-"],
      ["학생", "users:내 상태", "-", "-", "deny", "-"],
      ["학생", "users:다른 학생 닉네임", "-", "-", "deny", "-"],
      ["학생", "users:트레이너 사진 주소", "-", "-", "deny", "-"],
      ["학생", "storage.objects:내 폴더", "-", "allow", "-", "allow"],
      ["학생", "storage.objects:다른 학생 폴더", "-", "deny", "-", "deny"],
    ],
  },
  { db: getDb },
);

// ===========================================================================
// 완료 조건 11·13: T-23에 오는 approved·suspended 트레이너는 T-03 저장(프로필·장르·사진)을 할 수 있다
// ===========================================================================

const T03_SET = `display_name = '바꾼이름142', bio = '바꾼 소개 142', career = '바꾼 경력 142',
  lesson_place = '바꾼 연습실 142', region_id = 2, listed = false`;
const trainerCases = (id: string) => ({
  "trainer_profiles:내 T-03 칸": {
    update: {
      sql: `update public.trainer_profiles set ${T03_SET} where user_id = $1`,
      params: [id],
    },
  },
  "trainer_genres:내 장르": {
    insert: {
      sql: `insert into public.trainer_genres (trainer_id, genre_id) values ($1, 7)`,
      params: [id],
      setup: async (tx: Transaction) => {
        await tx.query(`delete from public.trainer_genres where trainer_id = $1 and genre_id = 7`, [
          id,
        ]);
      },
    },
    delete: {
      sql: `delete from public.trainer_genres where trainer_id = $1 and genre_id = 7`,
      params: [id],
      setup: async (tx: Transaction) => {
        await tx.query(
          `insert into public.trainer_genres (trainer_id, genre_id) values ($1, 7) on conflict do nothing`,
          [id],
        );
      },
    },
  },
  "users:내 사진 주소": { update: setUser(id, "profile_image_url = $2", [photoUrl(id)]) },
  "storage.objects:내 폴더": { insert: upload(id), delete: removeOld(id) },
  "trainer_profiles:다른 트레이너 T-03 칸": {
    update: {
      sql: `update public.trainer_profiles set display_name = '침입142' where user_id = $1`,
      params: [SEED.trainerPilot],
    },
  },
});

describe.each([
  ["approved", SEED.trainerApproved, "TRN-01, TRN-08, MKT-07"],
  ["suspended", SEED.trainerSuspended, "ADM-02, TRN-01, TRN-08"],
])("#142 완료 조건 11·13 %s 트레이너의 T-03 저장", (status, id, ids) => {
  describeRlsMatrix(
    {
      title: `#142 ${status} 트레이너는 T-03 칸·장르·사진을 저장하고 남의 프로필은 못 고친다 — ${ids}`,
      actors: { [status]: asUser(id) },
      cases: trainerCases(id),
      rows: [
        [status, "trainer_profiles:내 T-03 칸", "-", "-", "allow", "-"],
        [status, "trainer_genres:내 장르", "-", "allow", "-", "allow"],
        [status, "users:내 사진 주소", "-", "-", "allow", "-"],
        [status, "storage.objects:내 폴더", "-", "allow", "-", "allow"],
        [status, "trainer_profiles:다른 트레이너 T-03 칸", "-", "-", "deny", "-"],
      ],
    },
    { db: getDb },
  );
});

// ===========================================================================
// 완료 조건 12·14: approved 트레이너가 저장한 값이 학생에게 보인다(S-01), 목록 노출을 끄면 S-20 목록에서 빠진다
// ===========================================================================

/** 한 트랜잭션 안에서 trainer로 쓰고 student로 읽는다. 끝나면 되돌린다 */
async function writeThenRead<R>(
  trainer: string,
  writeSql: string,
  student: string,
  readSql: string,
  params: unknown[],
): Promise<R[]> {
  let rows: R[] = [];
  let failure: unknown;
  let failed = false;
  await getDb().transaction(async (tx) => {
    try {
      const claims = (sub: string) => JSON.stringify({ role: "authenticated", sub });
      await tx.exec("set local role authenticated");
      await tx.query("select set_config('request.jwt.claims', $1, true)", [claims(trainer)]);
      const written = await tx.query(writeSql, params);
      if ((written.affectedRows ?? 0) !== 1)
        throw new Error(
          `트레이너 본인의 저장이 1행을 바꾸지 않았다(${written.affectedRows ?? 0}행)`,
        );
      await tx.query("select set_config('request.jwt.claims', $1, true)", [claims(student)]);
      rows = (await tx.query<R>(readSql, params)).rows;
    } catch (error) {
      failed = true;
      failure = error;
    }
    await tx.rollback();
  });
  if (failed) throw failure;
  return rows;
}

/** S-20 목록 읽기(apps/mobile/src/data/student.ts loadTrainerList와 같은 조건) */
const LIST_SQL = `select user_id from public.trainer_profiles
  where approval_status = 'approved' and listed = true and user_id = $1`;

describe("#142 완료 조건 12·14 approved 트레이너의 저장은 곧바로 학생 화면(S-01·S-20) 읽기에 보인다 — TRN-08, MKT-07", () => {
  it("TRN-08 이름·소개·경력·레슨 장소·지역을 바꿔 저장하면 학생이 읽는 S-01 행에 바뀐 값이 보인다", async () => {
    const rows = await writeThenRead<Record<string, unknown>>(
      SEED.trainerApproved,
      `update public.trainer_profiles set ${T03_SET.replace("listed = false", "listed = true")} where user_id = $1`,
      SEED.student1,
      `select display_name, bio, career, lesson_place, region_id from public.trainer_profiles where user_id = $1`,
      [SEED.trainerApproved],
    );
    expect(rows).toEqual([
      {
        display_name: "바꾼이름142",
        bio: "바꾼 소개 142",
        career: "바꾼 경력 142",
        lesson_place: "바꾼 연습실 142",
        region_id: 2,
      },
    ]);
  });
  it("MKT-07 목록 노출을 끄고 저장하면 학생의 S-20 목록 읽기에서 빠진다", async () => {
    const rows = await writeThenRead(
      SEED.trainerApproved,
      `update public.trainer_profiles set listed = false where user_id = $1`,
      SEED.student1,
      LIST_SQL,
      [SEED.trainerApproved],
    );
    expect(rows).toEqual([]);
  });
  it("MKT-07 꺼져 있던 목록 노출을 켜고 저장하면 학생의 S-20 목록 읽기에 나온다(seed 비노출 트레이너)", async () => {
    const rows = await writeThenRead(
      SEED.trainerUnlisted,
      `update public.trainer_profiles set listed = true where user_id = $1`,
      SEED.student1,
      LIST_SQL,
      [SEED.trainerUnlisted],
    );
    expect(rows).toEqual([{ user_id: SEED.trainerUnlisted }]);
  });
  it("TRN-01 사진을 바꿔 저장하면 학생이 읽는 트레이너 users.profile_image_url이 새 주소다", async () => {
    const url = photoUrl(SEED.trainerApproved, "5a1d0142-0000-4000-8142-00000000f002.jpg");
    const rows = await writeThenRead<{ profile_image_url: string | null }>(
      SEED.trainerApproved,
      `update public.users set profile_image_url = $2 where id = $1`,
      SEED.student1,
      `select profile_image_url from public.users where id = $1 and $2::text is not null`,
      [SEED.trainerApproved, url],
    );
    expect(rows).toEqual([{ profile_image_url: url }]);
  });
});
