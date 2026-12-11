// 인수 테스트: 이슈 #84 채팅 — 파일럿 단체 채팅방 권한(완료 조건 1·4와 이어짐)과 서버 함수 정적 검사(배포 절차·공유 규칙·로그)
// (QA가 개발 전에 쓴다. 개발은 고치지 않는다. 틀렸다고 보면 `[질문] 받는 역할: QA`)
//
// 근거: 이슈 #84 완료 조건 1·4·14·17, 개발 요점, 팀장 결정 2026-12-11 #84 (1)(3), docs/erd.md 7장·8장,
//   CLAUDE.md 보안(비밀 값·로그), #73 D1(함수 배포 절차), PRD CHAT-01, CHAT-02, CHAT-04, CHAT-06, PLT-03
//
// 계약
//   - 상품 없는 파일럿 수강권으로 들어간 학생과 그 트레이너는 상품 수강권 방과 똑같이 쓴다:
//     학생은 방·참여자·참여 뒤 메시지를 읽고 스스로 나갈 수 있다. 트레이너는 그 방 메시지를 가리고 학생을 내보낼 수 있다.
//     (RLS는 #41 그대로. 여기서는 트리거가 만든 파일럿 방에서 그 권한이 막히지 않는지만 본다)
//   - 서버 함수 open-direct-chat·send-message:
//       supabase/functions/<이름>/index.ts·core.ts가 있다. core.ts는 @vocals/shared 규칙 함수를 부른다
//         (send-message: normalizeMessageBody·containsForbiddenWord, open-direct-chat: canOpenDirectChat).
//       supabase/README.md 함수 목록·표·배포 절에 두 함수가 있다(배포는 PM, #73 D1과 같은 형식).
//       console.* 로그에 메시지 글·요청 본문·사용자 id를 넣지 않는다.
//       환경 변수는 SUPABASE_ 로 시작하는 것뿐이다(73-attendance-function.test.ts D1이 함께 본다).
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import type { PGlite, Transaction } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { SUPABASE_DIR, asUser, withActor } from "../helpers/db.ts";
import { EN, OPEN_DIR, SEND_DIR, ST, TR, createBundle84Db, uuid84 } from "./84-fixture.ts";

let db: PGlite;
beforeAll(async () => {
  db = await createBundle84Db();
});
afterAll(async () => {
  await db?.close();
});

const PILOT_TICKET = uuid84(601);
const PILOT_MSG = uuid84(602);

/** 파일럿 수강권(상품 없음)을 만들고(트리거가 방·참여 행을 만든다) 학생A가 메시지 하나를 남긴 상태 */
async function pilotRoom(tx: Transaction) {
  await tx.exec("set local role service_role");
  await tx.query(
    `insert into public.tickets (id, enrollment_id, product_id, lesson_type, ticket_type, total_sessions, remaining_sessions,
       price_paid, fee_rate, valid_until, status)
     values ($1, $2, null, 'private', 'regular', 8, 8, 0, null, '2027-12-14', 'active')`,
    [PILOT_TICKET, EN.A_P],
  );
  await tx.query(
    `insert into public.messages (id, room_id, sender_id, kind, body, created_at)
     select $1, r.id, $2, 'text', 'qa84 파일럿 방 첫 메시지', now() + interval '1 second'
     from public.chat_rooms r where r.type = 'group' and r.trainer_id = $3`,
    [PILOT_MSG, ST.A, TR.PILOT],
  );
  await tx.exec("reset role");
}

const roomSql = `(select id from public.chat_rooms where type = 'group' and trainer_id = '${TR.PILOT}')`;

describe("파일럿 단체 채팅방(상품 없는 수강권) 권한 [CHAT-01, CHAT-02, CHAT-04, CHAT-06, PLT-03]", () => {
  it("CHAT-01·PLT-03: 파일럿 학생A는 방·참여자·참여 뒤 메시지를 읽는다", async () => {
    const seen = await withActor(
      db,
      asUser(ST.A),
      async (tx) => ({
        rooms: (await tx.query(`select id from public.chat_rooms where id = ${roomSql}`)).rows
          .length,
        members: (
          await tx.query(`select user_id from public.chat_members where room_id = ${roomSql}`)
        ).rows.length,
        messages: (
          await tx.query<{ id: string }>(
            `select id from public.messages where room_id = ${roomSql}`,
          )
        ).rows.map((r) => r.id),
      }),
      { setup: pilotRoom },
    );
    expect(seen.rooms).toBe(1);
    expect(seen.members).toBe(2);
    expect(seen.messages).toContain(PILOT_MSG);
  });

  it("CHAT-03: 파일럿 학생A는 스스로 나갈 수 있다(left_reason = self)", async () => {
    const n = await withActor(
      db,
      asUser(ST.A),
      async (tx) =>
        (
          await tx.query(
            `update public.chat_members set left_at = now(), left_reason = 'self'
             where room_id = ${roomSql} and user_id = '${ST.A}'`,
          )
        ).affectedRows,
      { setup: pilotRoom },
    );
    expect(n).toBe(1);
  });

  it("CHAT-06: 파일럿 트레이너는 자기 방 메시지를 가리고 학생을 내보낼 수 있다", async () => {
    const result = await withActor(
      db,
      asUser(TR.PILOT),
      async (tx) => ({
        hide: (
          await tx.query(`update public.messages set hidden_by = $1 where id = $2`, [
            TR.PILOT,
            PILOT_MSG,
          ])
        ).affectedRows,
        kick: (
          await tx.query(
            `update public.chat_members set left_at = now(), left_reason = 'kicked'
             where room_id = ${roomSql} and user_id = '${ST.A}'`,
          )
        ).affectedRows,
      }),
      { setup: pilotRoom },
    );
    expect(result).toEqual({ hide: 1, kick: 1 });
  });

  it("CHAT-04: 파일럿 방 밖의 학생(N의 학생G1)은 그 방 메시지를 읽지 못한다", async () => {
    const rows = await withActor(
      db,
      asUser(ST.G1),
      async (tx) =>
        (await tx.query(`select id from public.messages where id = $1`, [PILOT_MSG])).rows,
      { setup: pilotRoom },
    );
    expect(rows).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// 정적 검사
// ---------------------------------------------------------------------------

function filesIn(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true }).flatMap((d) =>
    d.isDirectory() ? filesIn(join(dir, d.name)) : [join(dir, d.name)],
  );
}
const codeOf = (dir: string) =>
  filesIn(dir)
    .filter((p) => /\.(ts|js|mjs)$/.test(p))
    .map((p) => readFileSync(p, "utf8"))
    .join("\n");

describe("서버 함수 open-direct-chat·send-message 정적 검사 [DM-01, CHAT-05, CHAT-07]", () => {
  for (const [name, dir] of [
    ["open-direct-chat", OPEN_DIR],
    ["send-message", SEND_DIR],
  ] as const) {
    it(`${name}: index.ts와 core.ts가 있다`, () => {
      expect(existsSync(join(dir, "index.ts")), `${name}/index.ts`).toBe(true);
      expect(existsSync(join(dir, "core.ts")), `${name}/core.ts`).toBe(true);
    });
    it(`${name}: console.* 로그에 메시지 글·요청 본문·사용자 id를 넣지 않는다(CLAUDE.md 보안)`, () => {
      const bad = codeOf(dir)
        .split("\n")
        .filter(
          (l) =>
            /console\.\w+\(/.test(l) &&
            /\bbody\b|user_id|callerId|sender_id|room_id|\.sub\b|\btext\b/.test(l),
        );
      expect(bad).toEqual([]);
    });
  }

  it("CHAT-05·CHAT-07: send-message는 @vocals/shared의 normalizeMessageBody·containsForbiddenWord를 부른다", () => {
    const code = codeOf(SEND_DIR);
    expect(code).toMatch(/@vocals\/shared/);
    expect(code).toMatch(/\bnormalizeMessageBody\s*\(/);
    expect(code).toMatch(/\bcontainsForbiddenWord\s*\(/);
  });

  it("DM-01: open-direct-chat은 @vocals/shared의 canOpenDirectChat을 부른다", () => {
    const code = codeOf(OPEN_DIR);
    expect(code).toMatch(/@vocals\/shared/);
    expect(code).toMatch(/\bcanOpenDirectChat\s*\(/);
  });

  it("CHAT-08: 두 함수는 notifications 표에 쓰지 않는다(푸시·알림은 #85)", () => {
    for (const dir of [OPEN_DIR, SEND_DIR]) {
      expect(codeOf(dir)).not.toMatch(/insert\s+into\s+(public\.)?notifications/i);
    }
  });

  it("README: 함수 목록·표·배포 절에 두 함수가 있다(배포는 PM, #73 D1 형식)", () => {
    const readme = readFileSync(join(SUPABASE_DIR, "README.md"), "utf8");
    for (const name of ["open-direct-chat", "send-message"]) {
      expect(
        readme.match(new RegExp("`" + name + "`", "g"))?.length ?? 0,
        name,
      ).toBeGreaterThanOrEqual(2);
      expect(readme, name).toMatch(
        new RegExp(
          String.raw`supabase(@[\d.]+)?\s+functions\s+deploy\s+` +
            name +
            String.raw`\b[^\n]*lzymeasuarakudsbsvpt`,
        ),
      );
    }
  });
});
