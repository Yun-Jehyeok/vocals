// 인수 테스트: 이슈 #79 파일럿 가입 — 완료 조건 A3(직접 수정)·A5·A6·A7·A8(직접 수정)
// (QA가 개발 전에 쓴다. 개발은 고치지 않는다. 틀렸다고 보면 `[질문] 받는 역할: QA`)
//
// 근거: 이슈 #79 완료 조건 A3·A5~A8, 팀장 결정 2026-12-10 2·4·6, docs/erd.md 2장(문서 PR #90),
//   PRD AUTH-04, AUTH-05, AUTH-06, AUTH-07, TRN-01, TRN-02, TRN-08, MKT-07, ADM-01
//
// 판정
//   - 권한(RLS·컬럼 권한·트리거의 42501)은 RLS 매트릭스(describeRlsMatrix)와 attempt로 본다.
//   - 값 검사(닉네임·사진 주소)는 "막는 방법을 개발이 고르는" 조건이라 attemptWrite(23xxx·42501·P0001·0행 = 거부)로 보고,
//     같은 시도의 바른 값(허용) 짝을 함께 둔다.
//   - Storage는 로컬 shim(supabase/tests/supabase-shim.sql)의 storage.objects 행 insert·delete로 업로드·삭제를 흉내 낸다.
//     실제 Storage API도 요청한 사람의 역할·JWT로 이 표에 쓰므로 RLS 판정은 같다. 형식·크기 제한은 Storage API가
//     버킷 설정(file_size_limit·allowed_mime_types)으로 막으므로 버킷 설정값을 본다.
//   - 버킷·Storage 정책은 마이그레이션으로 만든다(D1): seed 없이 마이그레이션만 적용한 DB에서도 버킷이 있어야 한다.
// 개발 전: A5·A6의 기존 정책 회귀 칸은 통과하고, 닉네임·사진 주소 검사(거부 칸)와 Storage 칸은 실패한다.
//   거부 칸만 실패하고 허용 짝이 통과하는 것이 정상이다.
import type { PGlite, Transaction } from "@electric-sql/pglite";
import { PGlite as PGliteCtor } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Actor } from "../helpers/db.ts";
import { anon, applyAll, asUser, service } from "../helpers/db.ts";
import type { OpCase } from "../helpers/rls-matrix.ts";
import { attempt, attemptWrite, describeRlsMatrix } from "../helpers/rls-matrix.ts";
import { BUCKET, SEED, U79, createBundle79Db, photoUrl, publicUrl } from "./79-fixture.ts";

let db: PGlite;
beforeAll(async () => {
  db = await createBundle79Db();
});
afterAll(async () => {
  await db?.close();
});
const getDb = () => db;

// ===========================================================================
// A3 닉네임 직접 수정
// ===========================================================================

const setNickname = (id: string, nickname: string): OpCase => ({
  sql: `update public.users set nickname = $2 where id = $1`,
  params: [id, nickname],
});

describe("#79 A3 이미 가입한 사용자가 닉네임을 직접 고칠 때도 DB가 같은 규칙으로 거부한다 — AUTH-06 (팀장 결정 2)", () => {
  it.each([
    ["2자", "가나"],
    ["12자", "가나다라마바사아자차카타"],
    ["가운데 공백", "노래 하는 고래"],
    ["이모지 12개(코드 포인트 12)", "😀".repeat(12)],
  ])("AUTH-06 학생 본인이 %s로 고치면 허용", async (_name, nickname) => {
    expect(
      await attemptWrite(getDb(), asUser(SEED.student1), setNickname(SEED.student1, nickname)),
    ).toBe("allow");
  });
  it.each([
    ["1자", "가"],
    ["빈 문자열", ""],
    ["13자", "가나다라마바사아자차카타파"],
    ["이모지 13개", "😀".repeat(13)],
    ["앞 공백", " 가나다"],
    ["뒤 공백", "가나다 "],
    ["앞뒤 공백(지우면 2자)", " 가나 "],
    ["뒤 탭", "가나다\t"],
    ["앞 줄바꿈", "\n가나다"],
    ["공백뿐", "   "],
  ])("AUTH-06 학생 본인이 %s로 고치면 거부", async (_name, nickname) => {
    expect(
      await attemptWrite(getDb(), asUser(SEED.student1), setNickname(SEED.student1, nickname)),
    ).toBe("reject");
  });
  it("AUTH-06 트레이너 본인도 같은 규칙(1자 거부, 2자 허용)", async () => {
    expect(
      await attemptWrite(
        getDb(),
        asUser(SEED.trainerPending),
        setNickname(SEED.trainerPending, "가"),
      ),
    ).toBe("reject");
    expect(
      await attemptWrite(
        getDb(),
        asUser(SEED.trainerPending),
        setNickname(SEED.trainerPending, "가나"),
      ),
    ).toBe("allow");
  });
  it("AUTH-06 DB 검사는 서버(service_role)의 쓰기에도 걸린다: 1자 update·insert 거부, 2자는 허용", async () => {
    expect(await attemptWrite(getDb(), service, setNickname(SEED.student1, "가"))).toBe("reject");
    expect(await attemptWrite(getDb(), service, setNickname(SEED.student1, "가나"))).toBe("allow");
    const insertUser = (nickname: string): OpCase => ({
      sql: `insert into public.users (id, role, nickname) values ($1, 'student', $2)`,
      params: [U79.NEW, nickname],
    });
    expect(await attemptWrite(getDb(), service, insertUser(" 가 "))).toBe("reject");
    expect(await attemptWrite(getDb(), service, insertUser("가나"))).toBe("allow");
  });
  it("AUTH-06 닉네임 중복은 허용(2026-11-22 결정): 다른 사람과 같은 닉네임으로 고친다", async () => {
    const same: OpCase = {
      sql: `update public.users set nickname = (select nickname from public.users where id = $2) where id = $1`,
      params: [SEED.student1, SEED.student2],
    };
    expect(await attemptWrite(getDb(), asUser(SEED.student1), same)).toBe("allow");
  });
});

// ===========================================================================
// A8 사진 주소 직접 수정
// ===========================================================================

const setPhoto = (id: string, url: string | null): OpCase => ({
  sql: `update public.users set profile_image_url = $2 where id = $1`,
  params: [id, url],
});

describe("#79 A8 users.profile_image_url은 null이거나 profile-images 버킷 안 본인 폴더 주소만 받는다 — AUTH-06 (팀장 결정 4)", () => {
  it.each([
    ["본인 폴더 주소", photoUrl(SEED.student1)],
    [
      "본인 폴더 다른 파일(png)",
      photoUrl(SEED.student1, "a1b2c3d4-0000-4000-8000-000000000001.png"),
    ],
    [
      "다른 프로젝트 ref 모양",
      publicUrl(`${SEED.student1}/x.webp`, "https://abcdefghijklmnop.supabase.co"),
    ],
    ["null(사진 지우기)", null],
  ])("AUTH-06 학생 본인이 %s로 고치면 허용", async (_name, url) => {
    expect(await attemptWrite(getDb(), asUser(SEED.student1), setPhoto(SEED.student1, url))).toBe(
      "allow",
    );
  });
  it.each([
    ["다른 사람 폴더", photoUrl(SEED.student2)],
    ["가입 중 사용자 폴더", photoUrl(U79.NEW)],
    [
      "다른 버킷",
      `https://qa79testref.supabase.co/storage/v1/object/public/avatars/${SEED.student1}/a.jpg`,
    ],
    [
      "sign 주소",
      `https://qa79testref.supabase.co/storage/v1/object/sign/profile-images/${SEED.student1}/a.jpg`,
    ],
    ["외부 주소", "https://example.com/me.jpg"],
    ["외부 호스트에 같은 경로", publicUrl(`${SEED.student1}/a.jpg`, "https://example.com")],
    ["http", publicUrl(`${SEED.student1}/a.jpg`, "http://qa79testref.supabase.co")],
    ["본인 폴더에서 ..로 남의 폴더", photoUrl(SEED.student1, `../${SEED.student2}/a.jpg`)],
    ["폴더 안 파일 이름 없음", publicUrl(`${SEED.student1}/`)],
    ["빈 문자열", ""],
  ])("AUTH-06 학생 본인이 %s로 고치면 거부", async (_name, url) => {
    expect(await attemptWrite(getDb(), asUser(SEED.student1), setPhoto(SEED.student1, url))).toBe(
      "reject",
    );
  });
  it("AUTH-06 트레이너 본인도 같다(본인 폴더 허용, 남의 폴더 거부)", async () => {
    const t = SEED.trainerPending;
    expect(await attemptWrite(getDb(), asUser(t), setPhoto(t, photoUrl(t)))).toBe("allow");
    expect(
      await attemptWrite(getDb(), asUser(t), setPhoto(t, photoUrl(SEED.trainerApproved))),
    ).toBe("reject");
  });
  it("AUTH-06 서버(service_role)의 쓰기에도 걸린다: 남의 폴더 거부, 그 사람 폴더 허용", async () => {
    expect(
      await attemptWrite(getDb(), service, setPhoto(SEED.student1, photoUrl(SEED.student2))),
    ).toBe("reject");
    expect(
      await attemptWrite(getDb(), service, setPhoto(SEED.student1, photoUrl(SEED.student1))),
    ).toBe("allow");
  });
});

// ===========================================================================
// A5 회귀: 클라이언트 insert 금지, 트레이너가 못 바꾸는 컬럼, 승인 전 프로필 숨김
// ===========================================================================

describeRlsMatrix(
  {
    title: "#79 A5 클라이언트는 계정 행을 만들지 못한다 — AUTH-02, AUTH-03, AUTH-06",
    actors: {
      anon,
      "가입 중(users 행 없음)": asUser(U79.NEW),
      "운영자(본인인증 행 없음)": asUser(SEED.admin),
    },
    cases: {
      "users:가입 중 본인": {
        insert: {
          sql: `insert into public.users (id, role, nickname) values ($1, 'student', '가입중학생')`,
          params: [U79.NEW],
        },
      },
      "users:가입 중 본인 트레이너": {
        insert: {
          sql: `insert into public.users (id, role, nickname) values ($1, 'trainer', '가입중코치')`,
          params: [U79.NEW],
        },
      },
      "user_account_records:가입 중 본인": {
        insert: {
          sql: `insert into public.user_account_records (user_id) values ($1)`,
          params: [U79.NEW],
        },
      },
      "user_private_profiles:운영자 본인": {
        insert: {
          sql: `insert into public.user_private_profiles (user_id, legal_name, birth_date, phone)
                values ($1, '테스트운영', '1990-01-01', '01000000079')`,
          params: [SEED.admin],
        },
      },
      "trainer_profiles:가입 중 본인": {
        insert: {
          sql: `insert into public.trainer_profiles (user_id, display_name) values ($1, '가입중')`,
          params: [U79.NEW],
          // 기존 트리거(trainer_profiles_before_write)가 RLS보다 먼저 23514로 막는다
          deniedBy: /role = trainer인 사용자만/,
        },
      },
    },
    rows: [
      // 역할                       테이블                                select insert update delete
      ["anon", "users:가입 중 본인", "-", "deny", "-", "-"],
      ["가입 중(users 행 없음)", "users:가입 중 본인", "-", "deny", "-", "-"],
      ["가입 중(users 행 없음)", "users:가입 중 본인 트레이너", "-", "deny", "-", "-"],
      ["가입 중(users 행 없음)", "user_account_records:가입 중 본인", "-", "deny", "-", "-"],
      ["anon", "user_account_records:가입 중 본인", "-", "deny", "-", "-"],
      ["운영자(본인인증 행 없음)", "user_private_profiles:운영자 본인", "-", "deny", "-", "-"],
      ["가입 중(users 행 없음)", "trainer_profiles:가입 중 본인", "-", "deny", "-", "-"],
    ],
  },
  { db: getDb },
);

const pendingT = SEED.trainerPending;
const updateProfile = (id: string, set: string): OpCase => ({
  sql: `update public.trainer_profiles set ${set} where user_id = $1`,
  params: [id],
  deniedBy: /approval_status|is_pilot|link_slug|운영자/,
});

describeRlsMatrix(
  {
    title:
      "#79 A5 트레이너는 승인 상태·파일럿·링크·승인 시각·정산 컬럼을 바꾸지 못한다 — AUTH-05, ADM-01, TRN-02",
    actors: {
      "pending 트레이너(본인)": asUser(pendingT),
      "rejected 트레이너(본인)": asUser(SEED.trainerRejected),
    },
    cases: {
      "trainer_profiles.approval_status": {
        update: updateProfile(pendingT, `approval_status = 'approved'`),
      },
      "trainer_profiles.approval_status:rejected": {
        update: updateProfile(SEED.trainerRejected, `approval_status = 'pending'`),
      },
      "trainer_profiles.is_pilot": { update: updateProfile(pendingT, `is_pilot = true`) },
      "trainer_profiles.link_slug": { update: updateProfile(pendingT, `link_slug = 'qa79-mine'`) },
      "trainer_profiles.approved_at": { update: updateProfile(pendingT, `approved_at = now()`) },
      "trainer_business_profiles.payout_seller_id": {
        update: {
          sql: `update public.trainer_business_profiles set payout_seller_id = 'qa79-seller' where trainer_id = $1`,
          params: [pendingT],
        },
      },
      "trainer_business_profiles.payout_account_masked": {
        update: {
          sql: `update public.trainer_business_profiles set payout_account_masked = 'QA은행 0079' where trainer_id = $1`,
          params: [pendingT],
        },
      },
    },
    rows: [
      ["pending 트레이너(본인)", "trainer_profiles.approval_status", "-", "-", "deny", "-"],
      [
        "rejected 트레이너(본인)",
        "trainer_profiles.approval_status:rejected",
        "-",
        "-",
        "deny",
        "-",
      ],
      ["pending 트레이너(본인)", "trainer_profiles.is_pilot", "-", "-", "deny", "-"],
      ["pending 트레이너(본인)", "trainer_profiles.link_slug", "-", "-", "deny", "-"],
      ["pending 트레이너(본인)", "trainer_profiles.approved_at", "-", "-", "deny", "-"],
      [
        "pending 트레이너(본인)",
        "trainer_business_profiles.payout_seller_id",
        "-",
        "-",
        "deny",
        "-",
      ],
      [
        "pending 트레이너(본인)",
        "trainer_business_profiles.payout_account_masked",
        "-",
        "-",
        "deny",
        "-",
      ],
    ],
  },
  { db: getDb },
);

const selectProfile = (id: string): OpCase => ({
  sql: `select 1 from public.trainer_profiles where user_id = $1`,
  params: [id],
});
const selectGenres = (id: string, setup?: (tx: Transaction) => Promise<void>): OpCase => ({
  sql: `select 1 from public.trainer_genres where trainer_id = $1`,
  params: [id],
  ...(setup ? { setup } : {}),
});
const giveGenre = (id: string) => async (tx: Transaction) => {
  await tx.query(
    `insert into public.trainer_genres (trainer_id, genre_id) values ($1, 1) on conflict do nothing`,
    [id],
  );
};

describeRlsMatrix(
  {
    title:
      "#79 A5 pending·rejected 트레이너 프로필은 anon과 다른 사용자에게 보이지 않는다 — AUTH-05, TRN-02",
    actors: {
      anon,
      학생: asUser(SEED.student1),
      "가입 중(users 행 없음)": asUser(U79.NEW),
      "다른 트레이너": asUser(SEED.trainerApproved),
      "pending 트레이너(본인)": asUser(pendingT),
      "rejected 트레이너(본인)": asUser(SEED.trainerRejected),
    },
    cases: {
      "trainer_profiles:pending": { select: selectProfile(pendingT) },
      "trainer_profiles:rejected": { select: selectProfile(SEED.trainerRejected) },
      "trainer_profiles:approved": { select: selectProfile(SEED.trainerApproved) },
      "trainer_genres:pending": { select: selectGenres(pendingT, giveGenre(pendingT)) },
    },
    rows: [
      ["anon", "trainer_profiles:pending", "deny", "-", "-", "-"],
      ["anon", "trainer_profiles:rejected", "deny", "-", "-", "-"],
      ["anon", "trainer_genres:pending", "deny", "-", "-", "-"],
      ["학생", "trainer_profiles:pending", "deny", "-", "-", "-"],
      ["학생", "trainer_profiles:rejected", "deny", "-", "-", "-"],
      ["학생", "trainer_genres:pending", "deny", "-", "-", "-"],
      ["가입 중(users 행 없음)", "trainer_profiles:pending", "deny", "-", "-", "-"],
      ["다른 트레이너", "trainer_profiles:pending", "deny", "-", "-", "-"],
      ["다른 트레이너", "trainer_profiles:rejected", "deny", "-", "-", "-"],
      // 짝: 본인은 보이고, approved는 누구나 보인다
      ["pending 트레이너(본인)", "trainer_profiles:pending", "allow", "-", "-", "-"],
      ["pending 트레이너(본인)", "trainer_genres:pending", "allow", "-", "-", "-"],
      ["rejected 트레이너(본인)", "trainer_profiles:rejected", "allow", "-", "-", "-"],
      ["anon", "trainer_profiles:approved", "allow", "-", "-", "-"],
    ],
  },
  { db: getDb },
);

// ===========================================================================
// A6 트레이너 본인의 T-03 항목 수정(상태별), 탈퇴 불가, 사업자 정보는 pending만
// ===========================================================================

const T03_SET = `display_name = '바꾼이름', bio = '바꾼 소개', career = '바꾼 경력', lesson_place = '바꾼 연습실',
  region_id = 2, listed = false`;
const STATUS_TRAINERS: [string, string][] = [
  ["pending", SEED.trainerPending],
  ["rejected", SEED.trainerRejected],
  ["approved", SEED.trainerApproved],
  ["suspended", SEED.trainerSuspended],
];

describe("#79 A6 트레이너 본인은 pending·rejected·approved·suspended에서 T-03 항목을 고친다 — TRN-01, TRN-08, MKT-07", () => {
  describe.each(STATUS_TRAINERS)("%s 트레이너", (_status, id) => {
    const me = asUser(id);
    it("TRN-01 MKT-07 trainer_profiles(display_name·bio·career·lesson_place·region_id·listed) 수정 허용", async () => {
      expect(
        await attempt(getDb(), me, "update", {
          sql: `update public.trainer_profiles set ${T03_SET} where user_id = $1`,
          params: [id],
        }),
      ).toBe("allow");
    });
    it("TRN-01 MKT-07 목록 노출(listed)을 다시 켠다", async () => {
      expect(
        await attempt(getDb(), me, "update", {
          sql: `update public.trainer_profiles set listed = true where user_id = $1`,
          params: [id],
          setup: async (tx) => {
            await tx.query(`update public.trainer_profiles set listed = false where user_id = $1`, [
              id,
            ]);
          },
        }),
      ).toBe("allow");
    });
    it("TRN-01 지역·이름 등 비우기(null) 허용(팀장 결정 6: 지역·장르는 비워 둘 수 있다)", async () => {
      expect(
        await attempt(getDb(), me, "update", {
          sql: `update public.trainer_profiles set region_id = null, bio = null, career = null, lesson_place = null where user_id = $1`,
          params: [id],
        }),
      ).toBe("allow");
    });
    it("TRN-08 trainer_genres 넣기 허용", async () => {
      expect(
        await attempt(getDb(), me, "insert", {
          sql: `insert into public.trainer_genres (trainer_id, genre_id) values ($1, 7)`,
          params: [id],
          setup: async (tx) => {
            await tx.query(
              `delete from public.trainer_genres where trainer_id = $1 and genre_id = 7`,
              [id],
            );
          },
        }),
      ).toBe("allow");
    });
    it("TRN-08 trainer_genres 지우기 허용", async () => {
      expect(
        await attempt(getDb(), me, "delete", {
          sql: `delete from public.trainer_genres where trainer_id = $1 and genre_id = 1`,
          params: [id],
          setup: giveGenre(id),
        }),
      ).toBe("allow");
    });
    it("TRN-01 users.profile_image_url(본인 폴더 주소) 수정 허용", async () => {
      expect(await attempt(getDb(), me, "update", setPhoto(id, photoUrl(id)))).toBe("allow");
    });
  });
});

describe("#79 A6 탈퇴한 트레이너는 T-03 항목을 고치지 못한다 — AUTH-07", () => {
  const me = asUser(U79.WD_TRAINER);
  const id = U79.WD_TRAINER;
  it.each<[string, "update" | "insert" | "delete", OpCase]>([
    [
      "trainer_profiles 내용",
      "update",
      { sql: `update public.trainer_profiles set ${T03_SET} where user_id = $1`, params: [id] },
    ],
    [
      "trainer_genres 넣기",
      "insert",
      {
        sql: `insert into public.trainer_genres (trainer_id, genre_id) values ($1, 7)`,
        params: [id],
      },
    ],
    [
      "trainer_genres 지우기",
      "delete",
      {
        sql: `delete from public.trainer_genres where trainer_id = $1 and genre_id = 1`,
        params: [id],
        setup: giveGenre(id),
      },
    ],
    ["users.profile_image_url", "update", setPhoto(id, photoUrl(id))],
    ["users.nickname", "update", setNickname(id, "다시왔어요")],
    [
      "trainer_business_profiles(pending이어도)",
      "update",
      {
        sql: `update public.trainer_business_profiles set business_type = 'sole_proprietor', business_registration_no = '1234567890' where trainer_id = $1`,
        params: [id],
      },
    ],
  ])("AUTH-07 %s → 차단", async (_name, op, opCase) => {
    expect(await attempt(getDb(), me, op, opCase)).toBe("deny");
  });
  it("AUTH-07 짝: 서버로 보면 탈퇴 트레이너의 장르 행이 setup으로 생긴다(지우기 차단이 헛돌지 않음)", async () => {
    expect(
      await attempt(getDb(), service, "select", {
        sql: `select 1 from public.trainer_genres where trainer_id = $1 and genre_id = 1`,
        params: [id],
        setup: giveGenre(id),
      }),
    ).toBe("allow");
  });
});

// QA 추가(판정): T-03 저장 쓰기(trainer_profiles update·trainer_genres insert/delete·users.profile_image_url)는 본인 것만.
// 기존 trainer-genres/trainer-profiles 테스트는 approved 대상이다. #79로 생긴 pending·rejected 대상을 더한다.
describe("#79 A6 다른 사람의 T-03 항목은 고치지 못한다(pending·rejected 대상) — TRN-01, TRN-08, MKT-07", () => {
  const targets = [
    ["pending", SEED.trainerPending],
    ["rejected", SEED.trainerRejected],
  ] as const;
  const others = [
    ["다른 트레이너(approved)", asUser(SEED.trainerApproved)],
    ["학생", asUser(SEED.student1)],
    ["가입 중(users 행 없음)", asUser(U79.NEW)],
    ["anon", anon],
  ] as const;
  const cases = targets.flatMap(([state, target]) =>
    others.map(([who, actor]) => [state, target, who, actor] as const),
  );
  it.each(cases)(
    "%s 트레이너의 trainer_profiles 내용을 %s가 고치면 차단",
    async (_s, target, _w, actor) => {
      expect(
        await attempt(getDb(), actor, "update", {
          sql: `update public.trainer_profiles set display_name = 'QA79 침입' where user_id = $1`,
          params: [target],
        }),
      ).toBe("deny");
    },
  );
  it.each(cases)("%s 트레이너에게 %s가 장르를 붙이면 차단", async (_s, target, _w, actor) => {
    expect(
      await attempt(getDb(), actor, "insert", {
        sql: `insert into public.trainer_genres (trainer_id, genre_id)
              select $1, g.id from public.genres g
               where not exists (select 1 from public.trainer_genres t where t.trainer_id = $1 and t.genre_id = g.id)
               limit 1`,
        params: [target],
      }),
    ).toBe("deny");
  });
  it.each(cases)("%s 트레이너의 장르를 %s가 지우면 차단", async (_s, target, _w, actor) => {
    expect(
      await attempt(getDb(), actor, "delete", {
        sql: `delete from public.trainer_genres where trainer_id = $1`,
        params: [target],
        setup: async (tx) => {
          await tx.query(
            `insert into public.trainer_genres (trainer_id, genre_id)
             select $1, min(id) from public.genres on conflict do nothing`,
            [target],
          );
        },
      }),
    ).toBe("deny");
  });
  it.each(cases)(
    "%s 트레이너의 users.profile_image_url을 %s가 고치면 차단",
    async (_s, target, _w, actor) => {
      expect(
        await attempt(getDb(), actor, "update", {
          sql: `update public.users set profile_image_url = null where id = $1`,
          params: [target],
        }),
      ).toBe("deny");
    },
  );
});

describe("#79 A6 사업자 정보는 pending일 때만 본인이 고친다(기존 정책 회귀) — AUTH-04", () => {
  const updateBusiness = (id: string): OpCase => ({
    sql: `update public.trainer_business_profiles
             set business_type = 'sole_proprietor', business_registration_no = '1234567890'
           where trainer_id = $1`,
    params: [id],
  });
  it.each<[string, string, "allow" | "deny"]>([
    ["pending", SEED.trainerPending, "allow"],
    ["rejected", SEED.trainerRejected, "deny"],
    ["approved", SEED.trainerApproved, "deny"],
    ["suspended", SEED.trainerSuspended, "deny"],
  ])("AUTH-04 %s 트레이너 본인 → %s", async (_name, id, expected) => {
    expect(await attempt(getDb(), asUser(id), "update", updateBusiness(id))).toBe(expected);
  });
});

// ===========================================================================
// A7 프로필 사진 버킷 (팀장 결정 4)
// ===========================================================================

const OBJ = (owner: string, file = "6f1c2d3e-0000-4000-8079-00000000f001.jpg") =>
  `${owner}/${file}`;
const uploadTo = (
  folderOwner: string,
  callerId: string | null,
  mimetype = "image/jpeg",
): OpCase => ({
  sql: `insert into storage.objects (bucket_id, name, owner_id, metadata)
        values ('${BUCKET}', $1, $2, jsonb_build_object('mimetype', $3::text, 'size', 120000))`,
  params: [OBJ(folderOwner), callerId, mimetype],
});
/** 지울 파일을 서버로 미리 올려 둔다 */
const existing = (folderOwner: string) => async (tx: Transaction) => {
  await tx.query(
    `insert into storage.objects (bucket_id, name, owner_id, metadata)
     values ('${BUCKET}', $1, $2, '{"mimetype":"image/jpeg","size":120000}')
     on conflict (bucket_id, name) do nothing`,
    [OBJ(folderOwner, "old.jpg"), folderOwner],
  );
};
const removeFrom = (folderOwner: string): OpCase => ({
  sql: `delete from storage.objects where bucket_id = '${BUCKET}' and name = $1`,
  params: [OBJ(folderOwner, "old.jpg")],
  setup: existing(folderOwner),
});

const storageActors: Record<string, Actor> = {
  anon,
  "가입 중(users 행 없음)": asUser(U79.NEW),
  학생: asUser(SEED.student1),
  "pending 트레이너": asUser(SEED.trainerPending),
  "탈퇴 학생": asUser(U79.WD_STUDENT),
};

describeRlsMatrix(
  {
    title: "#79 A7 프로필 사진: 로그인한 사람은 자기 폴더에만 올리고 지운다 — AUTH-06, AUTH-07",
    actors: storageActors,
    cases: {
      "storage.objects:가입 중 폴더": {
        insert: uploadTo(U79.NEW, U79.NEW),
        delete: removeFrom(U79.NEW),
      },
      "storage.objects:학생 폴더": {
        insert: uploadTo(SEED.student1, SEED.student1),
        delete: removeFrom(SEED.student1),
      },
      "storage.objects:트레이너 폴더": {
        insert: uploadTo(SEED.trainerPending, SEED.trainerPending),
        delete: removeFrom(SEED.trainerPending),
      },
      "storage.objects:탈퇴 학생 폴더": {
        insert: uploadTo(U79.WD_STUDENT, U79.WD_STUDENT),
        delete: removeFrom(U79.WD_STUDENT),
      },
      "storage.objects:다른 가입 중 폴더": {
        insert: uploadTo(U79.NEW2, U79.NEW2),
        delete: removeFrom(U79.NEW2),
      },
    },
    rows: [
      // 역할                      대상                               select insert  update delete
      ["가입 중(users 행 없음)", "storage.objects:가입 중 폴더", "-", "allow", "-", "allow"],
      ["학생", "storage.objects:학생 폴더", "-", "allow", "-", "allow"],
      ["pending 트레이너", "storage.objects:트레이너 폴더", "-", "allow", "-", "allow"],
      // 다른 사람 폴더
      ["가입 중(users 행 없음)", "storage.objects:다른 가입 중 폴더", "-", "deny", "-", "deny"],
      ["가입 중(users 행 없음)", "storage.objects:학생 폴더", "-", "deny", "-", "deny"],
      ["학생", "storage.objects:가입 중 폴더", "-", "deny", "-", "deny"],
      ["학생", "storage.objects:트레이너 폴더", "-", "deny", "-", "deny"],
      ["pending 트레이너", "storage.objects:학생 폴더", "-", "deny", "-", "deny"],
      // anon
      ["anon", "storage.objects:가입 중 폴더", "-", "deny", "-", "deny"],
      ["anon", "storage.objects:학생 폴더", "-", "deny", "-", "deny"],
      // 탈퇴 계정은 자기 폴더도 안 된다
      ["탈퇴 학생", "storage.objects:탈퇴 학생 폴더", "-", "deny", "-", "deny"],
    ],
  },
  { db: getDb },
);

describe("#79 A7 버킷 설정: 공개 읽기, JPEG·PNG·WebP, 5MB 이하 — AUTH-06 (팀장 결정 4)", () => {
  type Bucket = {
    id: string;
    public: boolean;
    file_size_limit: string | number | null;
    allowed_mime_types: string[] | null;
  };
  const bucket = async (target: PGlite) =>
    (
      await target.query<Bucket>(
        `select id, public, file_size_limit, allowed_mime_types from storage.buckets where id = $1`,
        [BUCKET],
      )
    ).rows;
  it("AUTH-06 버킷 profile-images가 공개 읽기(public)다", async () => {
    const rows = await bucket(getDb());
    expect(rows).toHaveLength(1);
    expect(rows[0]?.public).toBe(true);
  });
  it("AUTH-06 허용 형식은 정확히 image/jpeg·image/png·image/webp", async () => {
    const rows = await bucket(getDb());
    expect([...(rows[0]?.allowed_mime_types ?? [])].sort()).toEqual([
      "image/jpeg",
      "image/png",
      "image/webp",
    ]);
  });
  it("AUTH-06 크기 제한이 있고 5MB(5,000,000~5,242,880바이트)다", async () => {
    const limit = Number((await bucket(getDb()))[0]?.file_size_limit ?? NaN);
    expect(limit).toBeGreaterThanOrEqual(5_000_000);
    expect(limit).toBeLessThanOrEqual(5_242_880);
  });
  it("D1 버킷과 Storage 정책은 마이그레이션으로 만든다: seed 없이 마이그레이션만 적용해도 버킷과 storage.objects 정책이 있다", async () => {
    const bare = new PGliteCtor();
    try {
      await applyAll(bare, { seed: false });
      expect(await bucket(bare)).toHaveLength(1);
      const policies = await bare.query<{ n: number }>(
        `select count(*)::int as n from pg_policies where schemaname = 'storage' and tablename = 'objects'`,
      );
      expect(policies.rows[0]?.n).toBeGreaterThan(0);
    } finally {
      await bare.close();
    }
  });
});

describe("#79 A7 버킷 밖·다른 버킷에는 이번 정책으로 쓰지 못한다 — AUTH-06", () => {
  it("AUTH-06 학생이 다른 버킷(있다면)의 자기 폴더에 올리면 차단", async () => {
    const other: OpCase = {
      sql: `insert into storage.objects (bucket_id, name, owner_id) values ('qa79-other', $1, $2)`,
      params: [OBJ(SEED.student1), SEED.student1],
      setup: async (tx) => {
        await tx.query(
          `insert into storage.buckets (id, name, public) values ('qa79-other', 'qa79-other', false)`,
        );
      },
    };
    expect(await attempt(getDb(), asUser(SEED.student1), "insert", other)).toBe("deny");
  });
  it("AUTH-06 폴더 없이 버킷 맨 위에 올리면 차단", async () => {
    const top: OpCase = {
      sql: `insert into storage.objects (bucket_id, name, owner_id) values ('${BUCKET}', 'top.jpg', $1)`,
      params: [SEED.student1],
    };
    expect(await attempt(getDb(), asUser(SEED.student1), "insert", top)).toBe("deny");
  });
});

// QA 추가(판정): 경계값 — 폴더 깊이, 옮기기·덮어쓰기(update), 다른 사람 폴더 목록 보기(팀장 결정 4 "본인 폴더만")
describe("#79 A7 경계: 하위 폴더·옮기기·남의 폴더 목록 — AUTH-06, AUTH-07 (팀장 결정 4)", () => {
  it("AUTH-06 본인 폴더 아래 하위 폴더(<내 id>/sub/x.jpg)에 올리면 차단(경로는 <user_id>/<파일> 한 단계)", async () => {
    const nested: OpCase = {
      sql: `insert into storage.objects (bucket_id, name, owner_id, metadata)
            values ('${BUCKET}', $1, $2, '{"mimetype":"image/jpeg","size":120000}')`,
      params: [`${SEED.student1}/sub/x.jpg`, SEED.student1],
    };
    expect(await attempt(getDb(), asUser(SEED.student1), "insert", nested)).toBe("deny");
  });
  it.each<[string, string, string]>([
    ["남의 파일을 내 폴더로 옮기기", SEED.trainerPending, SEED.student1],
    ["내 파일을 남의 폴더로 옮기기", SEED.student1, SEED.trainerPending],
    [
      "내 파일을 내 폴더 안에서 이름 바꾸기(덮어쓰기·옮기기 정책 없음)",
      SEED.student1,
      SEED.student1,
    ],
  ])("AUTH-06 학생이 %s(update) → 차단", async (_name, fromOwner, toOwner) => {
    const move: OpCase = {
      sql: `update storage.objects set name = $2
             where bucket_id = '${BUCKET}' and name = $1`,
      params: [OBJ(fromOwner, "old.jpg"), OBJ(toOwner, "moved.jpg")],
      setup: existing(fromOwner),
    };
    expect(await attempt(getDb(), asUser(SEED.student1), "update", move)).toBe("deny");
  });
  it.each<[string, Actor, string, "allow" | "deny"]>([
    ["학생이 자기 폴더", asUser(SEED.student1), SEED.student1, "allow"],
    ["학생이 트레이너 폴더", asUser(SEED.student1), SEED.trainerPending, "deny"],
    ["가입 중 사용자가 학생 폴더", asUser(U79.NEW), SEED.student1, "deny"],
    ["anon이 학생 폴더", anon, SEED.student1, "deny"],
    ["탈퇴 학생이 자기 폴더", asUser(U79.WD_STUDENT), U79.WD_STUDENT, "deny"],
  ])(
    "AUTH-06 storage.objects 행 보기(목록·지우기 전 확인): %s → %s (공개 주소 읽기는 Storage API가 따로 준다)",
    async (_name, actor, owner, expected) => {
      const list: OpCase = {
        sql: `select name from storage.objects where bucket_id = '${BUCKET}' and name = $1`,
        params: [OBJ(owner, "old.jpg")],
        setup: existing(owner),
      };
      expect(await attempt(getDb(), actor, "select", list)).toBe(expected);
    },
  );
});

// ===========================================================================
// D2 로컬 shim의 Storage 흉내와 README
// ===========================================================================

describe("#79 D2 로컬 shim에 Storage 최소 흉내가 있고, 실제와 다른 점을 README에 적는다", () => {
  it("D2 shim에 storage.buckets·storage.objects·storage.foldername이 있고 foldername이 실제와 같은 결과다", async () => {
    const r = await getDb().query<{ f: string[]; top: string[] }>(
      `select storage.foldername('a/b/c.jpg') as f, storage.foldername('c.jpg') as top`,
    );
    expect(r.rows[0]?.f).toEqual(["a", "b"]);
    expect(r.rows[0]?.top ?? []).toEqual([]);
    const t = await getDb().query<{ n: number }>(
      `select count(*)::int as n from information_schema.tables
        where table_schema = 'storage' and table_name in ('buckets', 'objects')`,
    );
    expect(t.rows[0]?.n).toBe(2);
  });
  it("D2 supabase/README.md 'shim이 실제 Supabase와 다른 점' 절에 Storage(파일 내용 없음·버킷 형식·크기 제한은 Storage API가 막음)를 적는다", async () => {
    const { readFileSync } = await import("node:fs");
    const { join } = await import("node:path");
    const { SUPABASE_DIR } = await import("../helpers/db.ts");
    const lines = readFileSync(join(SUPABASE_DIR, "README.md"), "utf8").split("\n");
    const start = lines.findIndex(
      (l) => /^#{2,4}\s/.test(l) && /shim/.test(l) && /다른 점/.test(l),
    );
    expect(start).toBeGreaterThanOrEqual(0);
    const rest = lines.slice(start + 1);
    const end = rest.findIndex((l) => /^#{1,2}\s/.test(l));
    const section = rest.slice(0, end < 0 ? undefined : end).join("\n");
    expect(section).toMatch(/[Ss]torage/);
    expect(section).toMatch(/storage\.objects/);
    expect(section).toMatch(/크기|file_size_limit/);
  });
});
