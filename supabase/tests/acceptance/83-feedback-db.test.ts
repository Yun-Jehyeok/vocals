// 인수 테스트: 이슈 #83 트레이너 피드백(T-18·S-16) — 완료 조건 1~3·5~9·10(DB 쪽)·18(재생 토큰)
// (QA가 개발 전에 쓴다. 개발은 고치지 않는다. 틀렸다고 보면 `[질문] 받는 역할: QA`)
//
// 근거: 이슈 #83 완료 조건, docs/decisions.md 2026-12-11 #83 줄 (1)~(4), docs/erd.md 5장 "DB 제약"(feedback_comments)·"피드백"·
//   8장 `feedback_added`, PRD HW-10, HW-12, NFR-04, NOTI-02, ADM-02, AUTH-07
//
// 준비 데이터는 #35(35-fixture.ts createBundle4Db) 위의 #76(76-fixture.ts createBundle76Db)을 그대로 쓴다.
//   T1 = 숙제 트레이너, T2 = 다른 트레이너, 학생G·학생H = T1 그룹반(HW2를 함께 받음), 학생A = T1 1:1, 학생B = T2의 학생
//   SUB.G = HW2 학생G 제출(연습 영상 PG1, 120초, 코멘트 없음), SUB.H = HW2 학생H 제출(코멘트 2개), SUB.A1 = HW1 학생A 제출(코멘트 1개)
//   준비 데이터의 코멘트는 서버(service_role)로 넣었으므로, 새 트리거가 있으면 그때 학생H·학생A에게 feedback_added 알림이 생긴다.
//
// 계약(문서가 정한 것만): 앱은 feedback_comments에 직접 insert(submission_id, author_id = 나, body, at_sec)한다.
//   insert 뒤 DB 트리거가 그 제출의 학생에게 notifications(type 'feedback_added', payload {"submission_id": …}) 한 줄을 만든다.
//   그 학생에게 같은 제출의 읽지 않은(read_at null) feedback_added가 이미 있으면 만들지 않는다.
//   body는 앞뒤 공백 없이 1~1000자(char_length = 유니코드 코드 포인트)이고 DB가 검사한다. 막는 방법(check·트리거)은 개발이 고른다.
//   읽음은 학생이 자기 알림의 read_at만 채운다(기존 권한).
import type { PGlite, Transaction } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { asUser, service } from "../helpers/db.ts";
import type { Actor } from "../helpers/db.ts";
import { attempt, attemptWrite, describeRlsMatrix } from "../helpers/rls-matrix.ts";
import type { OpCase } from "../helpers/rls-matrix.ts";
import { FB, SUB, suspendT1, withdrawT1 } from "./35-fixture.ts";
import {
  ENV,
  U,
  V,
  asService,
  createBundle76Db,
  inTx,
  loadVideoPlayback,
  savepointDb,
} from "./76-fixture.ts";

let db: PGlite;
beforeAll(async () => {
  db = await createBundle76Db();
});
afterAll(async () => {
  await db?.close();
});
const getDb = () => db;

/** 준비 데이터 연습 영상 길이(35-fixture.ts DURATION) */
const DURATION = 120;

const ACTORS: Record<string, Actor> = {
  T1: asUser(U.T1),
  T2: asUser(U.T2),
  학생G: asUser(U.SG),
  학생H: asUser(U.SH),
  학생A: asUser(U.SA),
  학생B: asUser(U.SB),
  anon: { kind: "anon" },
};

/** 그 사람으로 그 제출에 코멘트를 단다(author_id = 나, 앱이 쓰는 모양) */
const insertComment = (
  authorId: string,
  submissionId: string,
  body: string,
  atSec: number | null,
  setup?: OpCase["setup"],
): OpCase => ({
  sql: `insert into public.feedback_comments (submission_id, author_id, body, at_sec) values ($1, $2, $3, $4)`,
  params: [submissionId, authorId, body, atSec],
  ...(setup ? { setup } : {}),
});

// ---------------------------------------------------------------------------
// 한 트랜잭션 안에서 사람을 바꿔 가며 쓰고 읽는 도우미(항상 되돌린다)
// ---------------------------------------------------------------------------

async function asActor(tx: Transaction, userId: string): Promise<void> {
  await tx.exec("reset role");
  await tx.query("select set_config('request.jwt.claims', $1, true)", [
    JSON.stringify({ role: "authenticated", sub: userId }),
  ]);
  await tx.exec("set local role authenticated");
}
async function comment(
  tx: Transaction,
  trainerId: string,
  submissionId: string,
  body: string,
  atSec: number | null = null,
): Promise<void> {
  await asActor(tx, trainerId);
  await tx.query(
    `insert into public.feedback_comments (submission_id, author_id, body, at_sec) values ($1, $2, $3, $4)`,
    [submissionId, trainerId, body, atSec],
  );
  await asService(tx);
}
type Noti = {
  id: string;
  user_id: string;
  type: string;
  payload: unknown;
  read_at: string | null;
};
/** 그 제출을 가리키는 feedback_added 알림(서버 권한으로 읽는다) */
async function feedbackNotis(tx: Transaction, submissionId: string): Promise<Noti[]> {
  await asService(tx);
  const r = await tx.query<Noti>(
    `select id, user_id, type, payload, read_at from public.notifications
      where type = 'feedback_added' and payload->>'submission_id' = $1 order by created_at, id`,
    [submissionId],
  );
  return r.rows;
}
async function allNotiCount(tx: Transaction): Promise<number> {
  await asService(tx);
  const r = await tx.query<{ n: number }>(`select count(*)::int as n from public.notifications`);
  return r.rows[0]?.n ?? 0;
}
async function markRead(tx: Transaction, notificationId: string): Promise<void> {
  await asService(tx);
  await tx.query(`update public.notifications set read_at = now() where id = $1`, [notificationId]);
}

// ===========================================================================
// 1·2. 텍스트 코멘트와 시점 코멘트가 저장된다, 시점 경계
// ===========================================================================

describe("#83 1 HW-10 숙제를 낸 트레이너가 at_sec을 비운 코멘트를 달면 텍스트 코멘트로 저장된다", () => {
  it("HW-10 T1이 학생G 제출(SUB.G)에 at_sec null 코멘트 → 그 행이 저장되고 at_sec은 null, author_id는 T1", async () => {
    const row = await inTx(db, async (tx) => {
      await comment(tx, U.T1, SUB.G, "83 텍스트 코멘트", null);
      const r = await tx.query<{ author_id: string; body: string; at_sec: number | null }>(
        `select author_id, body, at_sec from public.feedback_comments where submission_id = $1`,
        [SUB.G],
      );
      return r.rows;
    });
    expect(row).toEqual([{ author_id: U.T1, body: "83 텍스트 코멘트", at_sec: null }]);
  });
});

describe("#83 2 HW-10 시점 at_sec은 0부터 영상 duration_sec(120)까지 저장되고, 음수나 길이보다 큰 값은 거절된다", () => {
  it.each([
    [0, "allow"],
    [1, "allow"],
    [DURATION - 1, "allow"],
    [DURATION, "allow"],
    [-1, "reject"],
    [DURATION + 1, "reject"],
  ] as const)("HW-10 T1이 SUB.G에 at_sec %s → %s", async (atSec, expected) => {
    expect(
      await attemptWrite(db, asUser(U.T1), insertComment(U.T1, SUB.G, "83 시점 코멘트", atSec)),
    ).toBe(expected);
  });

  it("HW-10 저장된 시점 코멘트의 at_sec은 넣은 값 그대로다(42)", async () => {
    const rows = await inTx(db, async (tx) => {
      await comment(tx, U.T1, SUB.G, "83 42초", 42);
      const r = await tx.query<{ at_sec: number | null }>(
        `select at_sec from public.feedback_comments where submission_id = $1`,
        [SUB.G],
      );
      return r.rows;
    });
    expect(rows).toEqual([{ at_sec: 42 }]);
  });
});

// ===========================================================================
// 3. body 검사(DB) — 서버로도 걸린다
// ===========================================================================

describe("#83 3 HW-10 앞뒤 공백·빈 글·1000자를 넘는 body는 DB가 거절하고, 1000자는 저장된다", () => {
  const thousand = "가".repeat(1000);
  const cases: [string, string, "allow" | "reject"][] = [
    ["한 글자", "좋", "allow"],
    ["가운데 공백·줄바꿈은 괜찮다", "좋아요\n다음에는 호흡을 길게", "allow"],
    ["1000자", thousand, "allow"],
    ["이모지 1000개(코드 포인트 1000, JS length 2000)", "😀".repeat(1000), "allow"],
    ["1001자", `${thousand}가`, "reject"],
    ["빈 글", "", "reject"],
    ["공백뿐", "   ", "reject"],
    ["앞 공백", " 좋아요", "reject"],
    ["뒤 공백", "좋아요 ", "reject"],
    ["뒤 줄바꿈", "좋아요\n", "reject"],
    ["앞 탭", "\t좋아요", "reject"],
  ];
  for (const [label, actor] of [
    ["숙제 트레이너(T1)", asUser(U.T1)],
    ["서버(service_role)", service],
  ] as const) {
    it.each(cases.map(([name, body, expected]) => ({ name, body, expected })))(
      `HW-10 ${label}: $name → $expected`,
      async ({ body, expected }) => {
        expect(await attemptWrite(db, actor, insertComment(U.T1, SUB.G, body, null))).toBe(
          expected,
        );
      },
    );
  }
});

// 앱은 normalizeFeedbackBody(String.prototype.trim)로 다듬어 보낸다. DB가 다른 공백 묶음을 쓰면
// 앱이 보낸 글이 거절되거나(DB가 더 넓을 때) 공백 붙은 글이 들어간다(DB가 더 좁을 때). 그래서 문자마다 JS trim과 같은지 본다.
describe("#83 3 HW-10 DB의 '앞뒤 공백'은 JS trim과 같은 문자 묶음이다(NBSP·전각 공백·BOM 등)", () => {
  // U+0085(NEL)은 뺐다: 정규식 \s가 로캘에 따라 다르다(PGlite는 공백으로, PG16 C.UTF-8은 글자로 본다). JS trim은 글자로 본다.
  const codePoints = [
    0x09, 0x0a, 0x0b, 0x0c, 0x0d, 0x20, 0xa0, 0x1680, 0x180e, 0x2000, 0x2005, 0x200a, 0x200b,
    0x2028, 0x2029, 0x202f, 0x205f, 0x3000, 0xfeff,
  ];
  const cases = codePoints.flatMap((cp) => {
    const ch = String.fromCodePoint(cp);
    const trimmed = `${ch}좋아요` !== `${ch}좋아요`.trim();
    const expected: "allow" | "reject" = trimmed ? "reject" : "allow";
    const hex = `U+${cp.toString(16).toUpperCase().padStart(4, "0")}`;
    return [
      { name: `${hex} 앞`, body: `${ch}좋아요`, expected },
      { name: `${hex} 뒤`, body: `좋아요${ch}`, expected },
      { name: `${hex} 가운데`, body: `좋${ch}아요`, expected: "allow" as const },
    ];
  });
  it.each(cases)("HW-10 T1: $name → $expected", async ({ body, expected }) => {
    expect(await attemptWrite(db, asUser(U.T1), insertComment(U.T1, SUB.G, body, null))).toBe(
      expected,
    );
  });

  it("HW-10 앞뒤에 NBSP·전각 공백·BOM을 붙인 글도 normalizeFeedbackBody로 다듬은 값은 DB가 받는다", async () => {
    const { normalizeFeedbackBody } = await import("@vocals/shared");
    const raw = " 　﻿ 호흡을 길게 좋아요  　";
    const body = normalizeFeedbackBody(raw);
    expect(body).toBe("호흡을 길게 좋아요");
    expect(await attemptWrite(db, asUser(U.T1), insertComment(U.T1, SUB.G, body ?? "", null))).toBe(
      "allow",
    );
  });
});

// ===========================================================================
// 5·6. 누가 달 수 있나, 고치거나 지울 수 없다
// ===========================================================================

describeRlsMatrix(
  {
    title:
      "#83 5 HW-10 HW-12 ADM-02 AUTH-07 학생G 제출에 코멘트 달기: 숙제 트레이너만(정지 포함, 탈퇴 제외)",
    actors: ACTORS,
    cases: {
      "feedback_comments:SUB.G에 T1이": { insert: insertComment(U.T1, SUB.G, "83 T1", null) },
      "feedback_comments:SUB.G에 T1이 시점으로": {
        insert: insertComment(U.T1, SUB.G, "83 T1", 30),
      },
      "feedback_comments:SUB.G에 T1(정지)이": {
        insert: insertComment(U.T1, SUB.G, "83 정지", null, suspendT1),
      },
      "feedback_comments:SUB.G에 T1(탈퇴)이": {
        insert: insertComment(U.T1, SUB.G, "83 탈퇴", null, withdrawT1),
      },
      "feedback_comments:SUB.G에 T2가 T1 이름으로": {
        insert: insertComment(U.T1, SUB.G, "83 T2가 T1인 척", null),
      },
      "feedback_comments:SUB.G에 학생G가 T1 이름으로": {
        insert: insertComment(U.T1, SUB.G, "83 학생G가 T1인 척", null),
      },
      "feedback_comments:SUB.G에 anon이": { insert: insertComment(U.T1, SUB.G, "83 anon", null) },
    },
    rows: [
      ["T1", "feedback_comments:SUB.G에 T1이", "-", "allow", "-", "-"],
      ["T1", "feedback_comments:SUB.G에 T1이 시점으로", "-", "allow", "-", "-"],
      ["T1", "feedback_comments:SUB.G에 T1(정지)이", "-", "allow", "-", "-"],
      ["T1", "feedback_comments:SUB.G에 T1(탈퇴)이", "-", "deny", "-", "-"],
      ["T2", "feedback_comments:SUB.G에 T2가 T1 이름으로", "-", "deny", "-", "-"],
      ["학생G", "feedback_comments:SUB.G에 학생G가 T1 이름으로", "-", "deny", "-", "-"],
      ["anon", "feedback_comments:SUB.G에 anon이", "-", "deny", "-", "-"],
    ],
  },
  { db: getDb },
);

// author_id를 자기로 넣는 시도는 RLS(42501) 대신 기존 무결성 트리거(23514 "그 숙제의 트레이너")가 먼저 막을 수 있다.
// 막는 방법은 개발이 고르므로 제약·권한 거부를 모두 거절로 본다(attemptWrite).
describe("#83 5 HW-10 HW-12 다른 트레이너·제출한 학생·다른 학생이 자기 이름으로 SUB.G에 코멘트를 달면 거절된다", () => {
  it.each([
    ["다른 트레이너 T2", U.T2],
    ["제출한 학생G", U.SG],
    ["같은 숙제를 받은 학생H", U.SH],
    ["다른 트레이너의 학생B", U.SB],
  ] as const)("HW-12 %s → 거절", async (_l, actorId) => {
    expect(
      await attemptWrite(
        db,
        asUser(actorId),
        insertComment(actorId, SUB.G, "83 남이 단 코멘트", null),
      ),
    ).toBe("reject");
  });
  it("HW-12 같은 시도의 허용 짝: T1 자기 이름 → 허용", async () => {
    expect(
      await attemptWrite(db, asUser(U.T1), insertComment(U.T1, SUB.G, "83 T1 코멘트", null)),
    ).toBe("allow");
  });
});

describeRlsMatrix(
  {
    title:
      "#83 6 HW-10 이미 단 코멘트(학생H 제출의 FB.H_TEXT·FB.H_AT)는 트레이너도 학생도 고치거나 지울 수 없다",
    actors: ACTORS,
    cases: {
      "feedback_comments:FB.H_TEXT": {
        update: {
          sql: `update public.feedback_comments set body = '83 고친 코멘트' where id = $1`,
          params: [FB.H_TEXT],
        },
        delete: { sql: `delete from public.feedback_comments where id = $1`, params: [FB.H_TEXT] },
      },
      "feedback_comments:FB.H_AT 시점 바꾸기": {
        update: {
          sql: `update public.feedback_comments set at_sec = 20 where id = $1`,
          params: [FB.H_AT],
        },
        delete: { sql: `delete from public.feedback_comments where id = $1`, params: [FB.H_AT] },
      },
      "feedback_comments:FB.H_TEXT — T1 정지": {
        update: {
          sql: `update public.feedback_comments set body = '83 정지 중 고침' where id = $1`,
          params: [FB.H_TEXT],
          setup: suspendT1,
        },
        delete: {
          sql: `delete from public.feedback_comments where id = $1`,
          params: [FB.H_TEXT],
          setup: suspendT1,
        },
      },
    },
    rows: [
      ["T1", "feedback_comments:FB.H_TEXT", "-", "-", "deny", "deny"],
      ["T1", "feedback_comments:FB.H_AT 시점 바꾸기", "-", "-", "deny", "deny"],
      ["T1", "feedback_comments:FB.H_TEXT — T1 정지", "-", "-", "deny", "deny"],
      ["학생H", "feedback_comments:FB.H_TEXT", "-", "-", "deny", "deny"],
      ["학생H", "feedback_comments:FB.H_AT 시점 바꾸기", "-", "-", "deny", "deny"],
      ["T2", "feedback_comments:FB.H_TEXT", "-", "-", "deny", "deny"],
    ],
  },
  { db: getDb },
);

// ===========================================================================
// 7. 누가 읽나
// ===========================================================================

/** SUB.G에 T1의 코멘트를 하나 단 상태(서버로) */
const withCommentOnG: OpCase["setup"] = async (tx) => {
  await tx.exec("set local role service_role");
  await tx.query(
    `insert into public.feedback_comments (submission_id, author_id, body, at_sec) values ($1, $2, '83 학생G 코멘트', 15)`,
    [SUB.G, U.T1],
  );
  await tx.exec("reset role");
};
const selectComments = (submissionId: string, setup?: OpCase["setup"]): OpCase => ({
  sql: `select id from public.feedback_comments where submission_id = $1`,
  params: [submissionId],
  ...(setup ? { setup } : {}),
});

describeRlsMatrix(
  {
    title:
      "#83 7 HW-12 NFR-04 코멘트는 제출한 학생과 숙제 트레이너만 읽는다(같은 그룹 숙제를 받은 다른 학생·다른 트레이너는 못 읽음)",
    actors: ACTORS,
    cases: {
      "feedback_comments:학생G 제출(SUB.G)": { select: selectComments(SUB.G, withCommentOnG) },
      "feedback_comments:학생H 제출(SUB.H)": { select: selectComments(SUB.H) },
      "feedback_comments:학생A 제출(SUB.A1)": { select: selectComments(SUB.A1) },
    },
    rows: [
      ["T1", "feedback_comments:학생G 제출(SUB.G)", "allow", "-", "-", "-"],
      ["학생G", "feedback_comments:학생G 제출(SUB.G)", "allow", "-", "-", "-"],
      ["학생H", "feedback_comments:학생G 제출(SUB.G)", "deny", "-", "-", "-"],
      ["학생A", "feedback_comments:학생G 제출(SUB.G)", "deny", "-", "-", "-"],
      ["학생B", "feedback_comments:학생G 제출(SUB.G)", "deny", "-", "-", "-"],
      ["T2", "feedback_comments:학생G 제출(SUB.G)", "deny", "-", "-", "-"],
      ["anon", "feedback_comments:학생G 제출(SUB.G)", "deny", "-", "-", "-"],
      ["T1", "feedback_comments:학생H 제출(SUB.H)", "allow", "-", "-", "-"],
      ["학생H", "feedback_comments:학생H 제출(SUB.H)", "allow", "-", "-", "-"],
      ["학생G", "feedback_comments:학생H 제출(SUB.H)", "deny", "-", "-", "-"],
      ["T2", "feedback_comments:학생H 제출(SUB.H)", "deny", "-", "-", "-"],
      ["T1", "feedback_comments:학생A 제출(SUB.A1)", "allow", "-", "-", "-"],
      ["학생A", "feedback_comments:학생A 제출(SUB.A1)", "allow", "-", "-", "-"],
      ["학생H", "feedback_comments:학생A 제출(SUB.A1)", "deny", "-", "-", "-"],
    ],
  },
  { db: getDb },
);

// ===========================================================================
// 8·9. feedback_added 알림 행(트리거)
// ===========================================================================

describe("#83 8 NOTI-02 첫 코멘트를 달면 그 제출의 학생에게 feedback_added 알림 행이 하나 생긴다", () => {
  it("NOTI-02 T1이 SUB.G에 처음 코멘트 → 학생G에게 type feedback_added, payload {submission_id: SUB.G}, read_at null 한 줄", async () => {
    const { before, after, total } = await inTx(db, async (tx) => {
      const before = await feedbackNotis(tx, SUB.G);
      const count0 = await allNotiCount(tx);
      await comment(tx, U.T1, SUB.G, "83 첫 코멘트");
      const after = await feedbackNotis(tx, SUB.G);
      return { before, after, total: (await allNotiCount(tx)) - count0 };
    });
    expect(before).toEqual([]);
    expect(after).toHaveLength(1);
    expect(after[0]).toMatchObject({
      user_id: U.SG,
      type: "feedback_added",
      payload: { submission_id: SUB.G },
      read_at: null,
    });
    // payload에는 submission_id 하나만(erd 8장)
    expect(Object.keys(after[0]?.payload as object)).toEqual(["submission_id"]);
    // 알림은 그 한 줄만 생긴다(트레이너·같은 숙제를 받은 학생H에게는 없다)
    expect(total).toBe(1);
  });

  it("NOTI-02 시점 코멘트로 시작해도 같다(at_sec 30)", async () => {
    const after = await inTx(db, async (tx) => {
      await comment(tx, U.T1, SUB.G, "83 시점 첫 코멘트", 30);
      return feedbackNotis(tx, SUB.G);
    });
    expect(after.map((n) => n.user_id)).toEqual([U.SG]);
  });

  it("NOTI-02 ADM-02 정지된 T1이 달아도 학생G에게 알림 행이 생긴다", async () => {
    const after = await inTx(
      db,
      async (tx) => {
        await comment(tx, U.T1, SUB.G, "83 정지 중 코멘트");
        return feedbackNotis(tx, SUB.G);
      },
      async (tx) => {
        await tx.exec("reset role");
        await tx.query(
          `update public.trainer_profiles set approval_status = 'suspended' where user_id = $1`,
          [U.T1],
        );
        await tx.exec("set local role service_role");
      },
    );
    expect(after.map((n) => n.user_id)).toEqual([U.SG]);
  });

  it("NOTI-02 트레이너에게는 알림 행이 생기지 않는다(T1의 feedback_added 0줄)", async () => {
    const rows = await inTx(db, async (tx) => {
      await comment(tx, U.T1, SUB.G, "83 코멘트");
      const r = await tx.query<{ n: number }>(
        `select count(*)::int as n from public.notifications where user_id = $1`,
        [U.T1],
      );
      return r.rows[0]?.n;
    });
    expect(rows).toBe(0);
  });

  it("NOTI-02 학생G에게 다른 제출의 읽지 않은 feedback_added가 있어도 SUB.G 알림은 새로 생긴다", async () => {
    const after = await inTx(db, async (tx) => {
      await tx.query(
        `insert into public.notifications (user_id, type, payload) values ($1, 'feedback_added', $2)`,
        [U.SG, JSON.stringify({ submission_id: SUB.H })],
      );
      await comment(tx, U.T1, SUB.G, "83 코멘트");
      return feedbackNotis(tx, SUB.G);
    });
    expect(after.map((n) => n.user_id)).toEqual([U.SG]);
  });

  it("NOTI-02 클라이언트(학생·트레이너)는 notifications를 직접 만들지 못한다(알림은 서버·트리거만)", async () => {
    const insertNoti: OpCase = {
      sql: `insert into public.notifications (user_id, type, payload) values ($1, 'feedback_added', $2)`,
      params: [U.SG, JSON.stringify({ submission_id: SUB.G })],
    };
    expect(await attempt(db, asUser(U.T1), "insert", insertNoti)).toBe("deny");
    expect(await attempt(db, asUser(U.SG), "insert", insertNoti)).toBe("deny");
  });
});

describe("#83 9 NOTI-02 읽지 않은 알림이 있으면 더 달아도 늘지 않고, 읽은 뒤에 달면 새 알림 행이 하나 생긴다", () => {
  it("NOTI-02 SUB.G에 코멘트 셋(텍스트·시점·텍스트)을 연달아 → 학생G 알림은 한 줄", async () => {
    const after = await inTx(db, async (tx) => {
      await comment(tx, U.T1, SUB.G, "83 하나");
      await comment(tx, U.T1, SUB.G, "83 둘", 10);
      await comment(tx, U.T1, SUB.G, "83 셋");
      return feedbackNotis(tx, SUB.G);
    });
    expect(after).toHaveLength(1);
    expect(after[0]?.read_at).toBeNull();
  });

  it("NOTI-02 학생이 읽은 뒤(read_at 있음) 코멘트 → 새 알림 행 하나(읽은 행은 그대로, 새 행은 read_at null). 다시 달면 늘지 않는다", async () => {
    const r = await inTx(db, async (tx) => {
      await comment(tx, U.T1, SUB.G, "83 첫");
      const first = await feedbackNotis(tx, SUB.G);
      // 학생G가 S-16을 열어 읽음(앱이 쓰는 권한으로)
      await asActor(tx, U.SG);
      await tx.query(`update public.notifications set read_at = now() where id = $1`, [
        first[0]?.id,
      ]);
      const readRow = (await feedbackNotis(tx, SUB.G))[0];
      await comment(tx, U.T1, SUB.G, "83 읽은 뒤");
      const second = await feedbackNotis(tx, SUB.G);
      await comment(tx, U.T1, SUB.G, "83 또");
      const third = await feedbackNotis(tx, SUB.G);
      return { first, readRow, second, third };
    });
    expect(r.first).toHaveLength(1);
    expect(r.readRow?.read_at).not.toBeNull();
    expect(r.second).toHaveLength(2);
    expect(r.second.filter((n) => n.read_at === null)).toHaveLength(1);
    expect(r.second.find((n) => n.id === r.first[0]?.id)?.read_at).toEqual(r.readRow?.read_at);
    expect(r.second.every((n) => n.user_id === U.SG)).toBe(true);
    expect(r.third).toHaveLength(2);
  });

  it("NOTI-02 준비 데이터: 서버로 넣은 SUB.H 코멘트로 학생H에게 읽지 않은 알림이 이미 하나 있고, T1이 더 달아도 늘지 않는다", async () => {
    const r = await inTx(db, async (tx) => {
      const before = await feedbackNotis(tx, SUB.H);
      await comment(tx, U.T1, SUB.H, "83 학생H에 더");
      return { before, after: await feedbackNotis(tx, SUB.H) };
    });
    expect(r.before).toHaveLength(1);
    expect(r.before[0]).toMatchObject({ user_id: U.SH, read_at: null });
    expect(r.after).toEqual(r.before);
  });

  it("NOTI-02 서버가 읽음 처리한 뒤에도 같다(SUB.H: 읽음 → 코멘트 → 새 한 줄)", async () => {
    const after = await inTx(db, async (tx) => {
      const before = await feedbackNotis(tx, SUB.H);
      for (const n of before) await markRead(tx, n.id);
      await comment(tx, U.T1, SUB.H, "83 학생H 새 코멘트");
      return feedbackNotis(tx, SUB.H);
    });
    expect(after).toHaveLength(2);
    expect(after.filter((n) => n.read_at === null).map((n) => n.user_id)).toEqual([U.SH]);
  });
});

// ===========================================================================
// 10(DB). 학생이 자기 feedback_added 알림의 read_at을 채운다
// ===========================================================================

describe("#83 10 NOTI-02 HW-10 학생은 자기 feedback_added 알림의 read_at만 채우고, 남의 알림은 못 바꾼다", () => {
  /** 학생H의 읽지 않은 SUB.H 알림(서버가 만든 것처럼 준비 작업으로 넣는다. 트리거와 상관없이 본다) */
  const NOTI = "00000000-0000-4000-8083-000000000001";
  const withNoti: OpCase["setup"] = async (tx) => {
    await tx.exec("set local role service_role");
    await tx.query(
      `insert into public.notifications (id, user_id, type, payload) values ($1, $2, 'feedback_added', $3)`,
      [NOTI, U.SH, JSON.stringify({ submission_id: SUB.H })],
    );
    await tx.exec("reset role");
  };
  const subHNoti = `'${NOTI}'`;
  it("NOTI-02 학생H가 SUB.H 알림의 read_at을 채운다 → 허용", async () => {
    expect(
      await attempt(db, asUser(U.SH), "update", {
        sql: `update public.notifications set read_at = now() where id = ${subHNoti} and read_at is null`,
        setup: withNoti,
      }),
    ).toBe("allow");
  });
  it("NOTI-02 학생G·T1은 학생H의 알림 read_at을 채우지 못한다", async () => {
    for (const actor of [asUser(U.SG), asUser(U.T1)]) {
      expect(
        await attempt(db, actor, "update", {
          sql: `update public.notifications set read_at = now() where id = ${subHNoti}`,
          setup: withNoti,
        }),
      ).toBe("deny");
    }
  });
  it("NOTI-02 학생H는 자기 알림의 payload·type을 바꾸지 못한다(read_at만)", async () => {
    expect(
      await attempt(db, asUser(U.SH), "update", {
        sql: `update public.notifications set payload = '{"submission_id":"${SUB.G}"}'::jsonb where id = ${subHNoti}`,
        setup: withNoti,
      }),
    ).toBe("deny");
  });
});

// ===========================================================================
// 10·13(DB). 앱이 보내는 모양 그대로 실제 RLS를 지나는지
//   T-18 [보내기]: feedback_comments insert 뒤 .select(…).single() → INSERT … RETURNING(새 행이 SELECT 정책도 지나야 한다)
//   S-16 열기: 내 읽지 않은 feedback_added select → update { read_at } .in(id, ids).eq(user_id, 나)
// ===========================================================================

describe("#83 10·13 HW-10 NOTI-02 앱이 쓰는 쿼리 모양(insert…returning, read_at update)이 실제 RLS로 된다", () => {
  it("HW-10 T1이 SUB.G에 insert…returning(id, body, at_sec, created_at) → 보낸 줄 한 행을 돌려받는다", async () => {
    const rows = await inTx(db, async (tx) => {
      await asActor(tx, U.T1);
      const r = await tx.query<{ id: string; body: string; at_sec: number | null }>(
        `with s as (
           insert into public.feedback_comments (submission_id, author_id, body, at_sec)
           values ($1, $2, $3, $4) returning id, body, at_sec, created_at
         ) select * from s`,
        [SUB.G, U.T1, "83 돌려받기", 12],
      );
      return r.rows;
    });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ body: "83 돌려받기", at_sec: 12 });
  });

  it("HW-10 ADM-02 정지된 T1도 insert…returning으로 한 행을 돌려받는다", async () => {
    const rows = await inTx(db, async (tx) => {
      await asService(tx);
      await suspendT1(tx);
      await asActor(tx, U.T1);
      const r = await tx.query(
        `with s as (
           insert into public.feedback_comments (submission_id, author_id, body, at_sec)
           values ($1, $2, $3, null) returning id, body, at_sec, created_at
         ) select * from s`,
        [SUB.G, U.T1, "83 정지 돌려받기"],
      );
      return r.rows;
    });
    expect(rows).toHaveLength(1);
  });

  it("NOTI-02 학생G가 S-16 열기 순서대로: 내 읽지 않은 알림을 읽고 update(.in(ids).eq(user_id, 나)) → 그 한 줄만 읽음", async () => {
    const r = await inTx(db, async (tx) => {
      await comment(tx, U.T1, SUB.G, "83 S-16 읽음");
      await asService(tx);
      const othersBefore = await tx.query<{ n: number }>(
        `select count(*)::int as n from public.notifications where read_at is null and not (user_id = $1 and type = 'feedback_added' and payload->>'submission_id' = $2)`,
        [U.SG, SUB.G],
      );
      await asActor(tx, U.SG);
      const mine = await tx.query<{ id: string; payload: { submission_id?: string } }>(
        `select id, payload from public.notifications where user_id = $1 and type = 'feedback_added' and read_at is null`,
        [U.SG],
      );
      const ids = mine.rows.filter((n) => n.payload?.submission_id === SUB.G).map((n) => n.id);
      const upd = await tx.query(
        `update public.notifications set read_at = now() where id = any($1::uuid[]) and user_id = $2`,
        [ids, U.SG],
      );
      const after = await feedbackNotis(tx, SUB.G);
      const othersAfter = await tx.query<{ n: number }>(
        `select count(*)::int as n from public.notifications where read_at is null and not (user_id = $1 and type = 'feedback_added' and payload->>'submission_id' = $2)`,
        [U.SG, SUB.G],
      );
      return { ids, affected: upd.affectedRows, after, othersBefore, othersAfter };
    });
    expect(r.ids).toHaveLength(1);
    expect(r.affected).toBe(1);
    expect(r.after).toHaveLength(1);
    expect(r.after[0]?.read_at).not.toBeNull();
    expect(r.othersAfter.rows[0]?.n).toBe(r.othersBefore.rows[0]?.n);
  });

  it("NOTI-02 학생G가 같은 update에 학생H 알림 id를 넣어도 0행(user_id·RLS)", async () => {
    const r = await inTx(db, async (tx) => {
      await comment(tx, U.T1, SUB.G, "83 남의 알림");
      const hIds = (await feedbackNotis(tx, SUB.H)).map((n) => n.id);
      await asActor(tx, U.SG);
      const upd = await tx.query(
        `update public.notifications set read_at = now() where id = any($1::uuid[]) and user_id = $2`,
        [hIds, U.SG],
      );
      const upd2 = await tx.query(
        `update public.notifications set read_at = now() where id = any($1::uuid[])`,
        [hIds],
      );
      return { hIds, a: upd.affectedRows, b: upd2.affectedRows, h: await feedbackNotis(tx, SUB.H) };
    });
    expect(r.hIds.length).toBeGreaterThan(0);
    expect(r.a).toBe(0);
    expect(r.b).toBe(0);
    expect(r.h.every((n) => n.read_at === null)).toBe(true);
  });
});

// ===========================================================================
// 18(서버 함수). 다른 트레이너는 재생 토큰을 받지 못한다
// ===========================================================================

describe("#83 18 HW-12 NFR-04 다른 트레이너(T2)는 학생G 제출 영상의 재생 토큰을 받지 못하고, 숙제 트레이너(T1)는 받는다", () => {
  async function play(callerId: string, videoId: string) {
    const videoPlayback = await loadVideoPlayback();
    return inTx(db, async (tx) =>
      videoPlayback(
        { db: savepointDb(tx), env: ENV },
        { callerId, body: { video_id: videoId }, now: new Date() },
      ),
    );
  }
  it("NFR-04 T2 → 토큰 없음(ok false)", async () => {
    const r = await play(U.T2, V.PG1);
    expect(r.ok).toBe(false);
    expect(r).not.toHaveProperty("token");
  });
  it("HW-12 T1 → 토큰 있음(ok true)", async () => {
    expect(await play(U.T1, V.PG1)).toMatchObject({ ok: true });
  });
  it("HW-12 ADM-02 정지된 T1도 받는다(T-18을 연다)", async () => {
    const videoPlayback = await loadVideoPlayback();
    const r = await inTx(
      db,
      async (tx) =>
        videoPlayback(
          { db: savepointDb(tx), env: ENV },
          { callerId: U.T1, body: { video_id: V.PG1 }, now: new Date() },
        ),
      async (tx) => {
        await tx.exec("reset role");
        await tx.query(
          `update public.trainer_profiles set approval_status = 'suspended' where user_id = $1`,
          [U.T1],
        );
        await tx.exec("set local role service_role");
      },
    );
    expect(r).toMatchObject({ ok: true });
  });
});
