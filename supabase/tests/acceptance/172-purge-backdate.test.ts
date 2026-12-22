// 인수 테스트: 이슈 #172 테스트 프로젝트 확인용 SQL supabase/test-project/purge-expired-backdate.sql (완료 조건 15)
// (QA가 개발 전에 쓴다. 개발은 고치지 않는다. 틀렸다고 보면 `[질문] 받는 역할: QA`)
//
// 근거: 이슈 #172 완료 조건 15, docs/tech-stack.md 3.2 "보관 기간 뒤 삭제 배치" ⑤, PRD AUTH-08.
// 결정 D1~D6은 답이 없어 추천 A로 썼다(D1·D6은 PM 답 대기, 추천안 기준). 이 파일은 어느 결정에도 기대지 않는다.
//
// 계약(이슈가 정한 것 + QA가 정한 입력 이름. 다르게 하려면 `[질문] 받는 역할: QA`)
//   - 파일 첫 줄(주석)에 "테스트 프로젝트 전용"과 "되돌릴 수 없는 삭제"가 있다.
//   - 입력: PM이 맨 앞에 붙이는 한 줄 `set local vocals.purge_backdate_user_id = '<사용자 id>';`.
//     파일은 current_setting('vocals.purge_backdate_user_id', true)로 읽고, 파일 자체(주석 밖)에는 set 줄이 없다.
//   - 그 사용자가 users.status = withdrawn이고 role ≠ admin이고 user_account_records 행이 있을 때만:
//     user_account_records.purge_after와 그 사람이 올린 모든 videos.purge_after를 지금보다 이르게 바꾼다. 다른 칸·다른 사람은 그대로.
//   - 입력이 없거나 비었거나 uuid가 아니거나, 사용자가 없거나 active·admin이거나 기록 행이 없으면 raise exception으로 멈추고
//     아무것도 바꾸지 않는다. 지우기(delete)·예약 작업·Vault·pg_net은 쓰지 않는다(삭제는 다음 배치 실행이 한다).
// PGlite에서 실제로 실행해 본다(바깥 트랜잭션 안에서 set local 한 줄 + 파일, 끝나면 되돌린다).
import type { PGlite, Transaction } from "@electric-sql/pglite";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { SUPABASE_DIR } from "../helpers/db.ts";
import { P, Q, SEED, VID, createBundle172Db, snapshot } from "./172-fixture.ts";

const FILE = join(SUPABASE_DIR, "test-project", "purge-expired-backdate.sql");
const read = () => {
  if (!existsSync(FILE))
    throw new Error("supabase/test-project/purge-expired-backdate.sql가 없다 (이슈 #172)");
  return readFileSync(FILE, "utf8");
};

let db: PGlite;
beforeAll(async () => {
  db = await createBundle172Db();
});
afterAll(async () => {
  await db?.close();
});

type Outcome = { error: string | null };

/** set local 한 줄(값이 null이면 없음) + 파일을 실행하고 fn으로 판정한 뒤 되돌린다 */
async function withBackdate(
  userId: string | null,
  fn: (tx: Transaction, outcome: Outcome, before: Record<string, unknown>) => Promise<void>,
  setup?: (tx: Transaction) => Promise<void>,
): Promise<void> {
  const sql = read();
  let failure: unknown;
  let failed = false;
  await db.transaction(async (tx) => {
    try {
      if (setup) await setup(tx);
      const before = await snapshot(tx);
      if (userId !== null)
        await tx.query(`select set_config('vocals.purge_backdate_user_id', $1, true)`, [userId]);
      const outcome: Outcome = { error: null };
      await tx.exec("savepoint qa172_backdate");
      try {
        await tx.exec(sql);
        await tx.exec("release savepoint qa172_backdate");
      } catch (error) {
        outcome.error = error instanceof Error ? error.message : String(error);
        await tx.exec("rollback to savepoint qa172_backdate");
      }
      await fn(tx, outcome, before);
    } catch (error) {
      failed = true;
      failure = error;
    }
    await tx.rollback();
  });
  if (failed) throw failure;
}

const ms = (v: unknown) => (v === null || v === undefined ? null : new Date(v as string).getTime());
const dbNow = async (tx: Transaction) =>
  ms((await tx.query<{ n: string }>(`select now() as n`)).rows[0]?.n) as number;

describe("#172 완료 조건 15 [AUTH-08] backdate 파일 머리말·입력", () => {
  it("AUTH-08 첫 줄에 '테스트 프로젝트 전용'과 '되돌릴 수 없는 삭제'가 있다", () => {
    const first = read().split("\n")[0] ?? "";
    expect(first).toMatch(/^--/);
    expect(first).toContain("테스트 프로젝트 전용");
    expect(first).toContain("되돌릴 수 없는 삭제");
  });

  it("AUTH-08 입력은 current_setting('vocals.purge_backdate_user_id', true)로 읽고 파일 자체에 set 줄이 없다", () => {
    const code = read()
      .split("\n")
      .map((l) => l.replace(/--.*$/, ""))
      .join("\n");
    expect(code).toMatch(/current_setting\(\s*'vocals\.purge_backdate_user_id'\s*,\s*true\s*\)/i);
    expect(code).not.toMatch(/\bset\s+(local\s+)?vocals\./i);
    expect(code).not.toMatch(/set_config\(\s*'vocals\./i);
  });

  it("AUTH-08 지우기·예약 작업·Vault·pg_net·auth 스키마를 쓰지 않는다(삭제는 다음 배치가 한다)", () => {
    const code = read()
      .split("\n")
      .map((l) => l.replace(/--.*$/, ""))
      .join("\n");
    expect(code).not.toMatch(/\bdelete\s+from\b|\btruncate\b|\bdrop\s/i);
    expect(code).not.toMatch(/\bcron\.|\bvault\.|\bnet\.http_|\bauth\./i);
  });
});

describe("#172 완료 조건 15 [AUTH-08] 탈퇴 계정이면 그 계정과 그 사람이 올린 영상의 purge_after만 지금보다 이르게 바꾼다", () => {
  it("AUTH-08 탈퇴 학생(SC, 삭제일 미래) → 기록 행·영상 purge_after가 지금보다 이르다, 다른 칸·다른 사람은 그대로", async () => {
    await withBackdate(P.SC, async (tx, outcome, before) => {
      expect(outcome.error).toBeNull();
      const now = await dbNow(tx);
      const rec = await tx.query<{ p: string }>(
        `select purge_after as p from public.user_account_records where user_id = $1`,
        [P.SC],
      );
      expect(ms(rec.rows[0]?.p)).toBeLessThan(now);
      const vids = await tx.query<{ p: string | null }>(
        `select purge_after as p from public.videos where owner_id = $1`,
        [P.SC],
      );
      expect(vids.rows.length).toBeGreaterThan(0);
      for (const v of vids.rows) expect(ms(v.p)).toBeLessThan(now);
      // 다른 것은 그대로: 두 칸만 바꾼 모습과 같다
      const after = await snapshot(tx);
      const strip = (s: Record<string, unknown>) => {
        const copy = JSON.parse(JSON.stringify(s)) as Record<string, Record<string, unknown>[]>;
        for (const r of copy.user_account_records ?? [])
          if (r.user_id === P.SC) delete r.purge_after;
        for (const r of copy.videos ?? []) if (r.owner_id === P.SC) delete r.purge_after;
        return copy;
      };
      expect(strip(after)).toEqual(strip(before));
    });
  });

  it("AUTH-08 purge_after가 비어 있던 영상도 이르게 바꾼다(그 사람이 올린 영상 모두)", async () => {
    await withBackdate(
      P.SC,
      async (tx, outcome) => {
        expect(outcome.error).toBeNull();
        const r = await tx.query<{ p: string | null }>(
          `select purge_after as p from public.videos where id = $1`,
          [VID.SC_P1],
        );
        expect(ms(r.rows[0]?.p)).toBeLessThan(await dbNow(tx));
      },
      async (tx) => {
        await tx.query(`update public.videos set purge_after = null where id = $1`, [VID.SC_P1]);
      },
    );
  });

  it("AUTH-08 두 번 실행해도 오류 없이 지금보다 이르다", async () => {
    await withBackdate(P.WD, async (tx, outcome) => {
      expect(outcome.error).toBeNull();
      await tx.exec("savepoint qa172_again");
      await tx.exec(read());
      await tx.exec("release savepoint qa172_again");
      const r = await tx.query<{ p: string }>(
        `select purge_after as p from public.user_account_records where user_id = $1`,
        [P.WD],
      );
      expect(ms(r.rows[0]?.p)).toBeLessThan(await dbNow(tx));
    });
  });
});

describe("#172 완료 조건 15 [AUTH-08] active·admin·기록 없음·입력 없음이면 멈추고 아무것도 바꾸지 않는다", () => {
  it.each<[string, string | null]>([
    ["입력 줄 없음", null],
    ["빈 값", ""],
    ["uuid가 아님", "not-a-uuid"],
    ["없는 사용자", "00000000-0000-4000-8172-000000000777"],
    ["active 학생(SB)", P.SB],
    ["active 트레이너(TB)", P.TB],
    ["운영자(active)", SEED.admin],
    ["탈퇴한 운영자(WADM)", Q.WADM],
    ["기록 행이 없는 탈퇴 학생(WN)", Q.WN],
  ])("AUTH-08 %s → raise exception, 표 전체 그대로", async (_n, userId) => {
    await withBackdate(userId, async (tx, outcome, before) => {
      expect(outcome.error).not.toBeNull();
      expect(await snapshot(tx)).toEqual(before);
    });
  });
});
