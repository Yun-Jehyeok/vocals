// 인수 테스트(재현): 이슈 #129(버그, 원래 이슈 #76) 영상 업로드가 Mux 400(invalid_parameters)으로 실패한다
// (QA가 개발 전에 쓴다. 개발은 고치지 않는다. 틀렸다고 보면 `[질문] 받는 역할: QA`)
//
// 근거: 이슈 #129 완료 조건·팀장 결정(720p는 Mux가 받지 않는 값, 가장 낮은 허용 값 1080p), Mux API 문서
//   create direct upload(new_asset_settings.max_resolution_tier 허용 값 1080p·1440p·2160p, cors_origin 필수),
//   PRD NFR-04, HW-04, HW-06, docs/tech-stack.md 3.3 "Mux 연결 방식", 이슈 #76 계약(76-fixture.ts 머리말)
//
// 판정 방법(#76과 같다): 테스트마다 바깥 트랜잭션을 열고 되돌린다. Mux는 가짜 fetch(76-fixture.ts muxDouble)로 대신한다.
//   업로드 요청 본문 전체를 본다:
//   - new_asset_settings가 정확히 { playback_policies: ["signed"], passthrough: videos.id, video_quality: "basic",
//     max_resolution_tier: "1080p" }다(나머지 설정 그대로, 새 설정을 더하지 않음).
//   - max_resolution_tier는 Mux 허용 값(1080p·1440p·2160p) 중 하나이고 그중 가장 낮은 1080p다.
//   - 최상위 cors_origin이 "*"다.
//   - 응답은 그대로 { ok: true, video_id, upload_url }(upload_url = Mux data.url)이고 videos 행은 uploading이다.
//   - core.ts 머리말에 "최대 720p"가 남지 않는다.
//   - docs(tech-stack 3.3, prd 결정 필요 6)에 "최대 720p"·"최대 해상도 720p"가 남지 않는다.
//   - docs/decisions.md는 기존 줄을 지우지 않는 로그라 720p 유무가 아니라 #129 결정 줄(1080p, cors_origin)이 있는지 본다.
//     docs는 기획이 다른 브랜치에서 고친다. 이 판정은 기획 브랜치가 합쳐진 뒤에 통과한다.
//     (Mux 요금 표의 "0.0024달러(720p)" 같은 가격 표기는 결정이 아니라 판정하지 않는다.)
// 지금 코드는 max_resolution_tier "720p"를 보내고 cors_origin이 없어 요청 판정이 실패한다.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { SUPABASE_DIR } from "../helpers/db.ts";
import {
  ENV,
  HW,
  TK,
  U,
  asService,
  createBundle76Db,
  inTx,
  loadCreateVideoUpload,
  muxDouble,
  savepointDb,
} from "./76-fixture.ts";
import type { MuxDouble, UploadResult } from "./76-fixture.ts";

const REPO_DIR = join(SUPABASE_DIR, "..");

let db: PGlite;
beforeAll(async () => {
  db = await createBundle76Db();
});
afterAll(async () => {
  await db?.close();
});

/** Mux create direct upload 문서의 max_resolution_tier 허용 값(낮은 순) */
const MUX_RESOLUTION_TIERS = ["1080p", "1440p", "2160p"];

type Body = { new_asset_settings?: Record<string, unknown>; cors_origin?: unknown } & Record<
  string,
  unknown
>;
type Run = { result: UploadResult; mux: MuxDouble; body: Body; status: string | undefined };

async function upload(callerId: string, reqBody: unknown): Promise<Run> {
  const createVideoUpload = await loadCreateVideoUpload();
  return inTx(db, async (tx) => {
    const mux = muxDouble();
    const result = await createVideoUpload(
      { db: savepointDb(tx), env: ENV, fetch: mux.fetch },
      { callerId, body: reqBody },
    );
    await asService(tx);
    const calls = mux.calls.filter((c) => c.method === "POST" && c.path === "/video/v1/uploads");
    expect(calls).toHaveLength(1);
    const status = result.ok
      ? (
          await tx.query<{ s: string }>(
            `select upload_status::text as s from public.videos where id = $1`,
            [result.video_id],
          )
        ).rows[0]?.s
      : undefined;
    return { result, mux, body: (calls[0]?.body ?? {}) as Body, status };
  });
}

const CASES: [string, string, unknown][] = [
  ["예시 영상(approved 트레이너 T1, HW-04)", U.T1, { purpose: "example" }],
  ["연습 영상(학생A, HW1, HW-06)", U.SA, { purpose: "practice", homework_id: HW.HW1 }],
];

describe("#129 1 Mux 업로드 요청의 최대 해상도는 Mux 허용 값 중 가장 낮은 1080p다", () => {
  it.each(CASES)(
    "NFR-04 %s: max_resolution_tier = 1080p (720p가 아님)",
    async (_l, caller, body) => {
      const run = await upload(caller, body);
      const tier = run.body.new_asset_settings?.max_resolution_tier;
      expect(tier).not.toBe("720p");
      expect(MUX_RESOLUTION_TIERS).toContain(tier);
      expect(tier).toBe(MUX_RESOLUTION_TIERS[0]);
    },
  );
});

describe('#129 2 Mux 업로드 요청에 cors_origin "*"가 있다(Mux 문서상 필수)', () => {
  it.each(CASES)('NFR-04 %s: 최상위 cors_origin = "*"', async (_l, caller, body) => {
    const run = await upload(caller, body);
    expect(run.body.cors_origin).toBe("*");
    // new_asset_settings 안이 아니라 업로드 요청 최상위 필드다
    expect(run.body.new_asset_settings).not.toHaveProperty("cors_origin");
  });
});

describe("#129 3 나머지 설정·응답은 그대로다", () => {
  it.each(CASES)(
    "NFR-04 %s: new_asset_settings는 signed만·passthrough = videos.id·basic·1080p 그 밖에 없음, 응답 ok·video_id·upload_url, 행 uploading",
    async (_l, caller, body) => {
      const run = await upload(caller, body);
      expect(run.result.ok).toBe(true);
      if (!run.result.ok) return;
      expect(Object.keys(run.result).sort()).toEqual(["ok", "upload_url", "video_id"]);
      expect(run.result.upload_url).toBe(run.mux.uploadUrls[0]);
      expect(run.status).toBe("uploading");
      const settings = { ...(run.body.new_asset_settings ?? {}) };
      // 옛 이름 playback_policy도 76 계약상 허용한다
      if ("playback_policy" in settings && !("playback_policies" in settings)) {
        const p = settings.playback_policy;
        settings.playback_policies = Array.isArray(p) ? p : [p];
        delete settings.playback_policy;
      }
      expect(settings).toEqual({
        playback_policies: ["signed"],
        passthrough: run.result.video_id,
        video_quality: "basic",
        max_resolution_tier: "1080p",
      });
      expect(Object.keys(run.body).sort()).toEqual(["cors_origin", "new_asset_settings"]);
    },
  );

  it("HW-06 연습 영상 행의 ticket_id는 그대로 그 숙제 회차 참여 행의 수강권이다", async () => {
    const createVideoUpload = await loadCreateVideoUpload();
    await inTx(db, async (tx) => {
      const mux = muxDouble();
      const result = await createVideoUpload(
        { db: savepointDb(tx), env: ENV, fetch: mux.fetch },
        { callerId: U.SA, body: { purpose: "practice", homework_id: HW.HW1 } },
      );
      await asService(tx);
      expect(result.ok).toBe(true);
      if (!result.ok) return;
      const r = await tx.query<{ ticket_id: string }>(
        `select ticket_id from public.videos where id = $1`,
        [result.video_id],
      );
      expect(r.rows[0]?.ticket_id).toBe(TK.A);
    });
  });
});

// ---------------------------------------------------------------------------
// 머리말·문서
// ---------------------------------------------------------------------------

const MAX_720 = /최대\s*(해상도\s*)?720p/;
const linesWith720 = (text: string) =>
  text
    .split("\n")
    .map((line, i) => `${i + 1}: ${line}`)
    .filter((line) => MAX_720.test(line));

describe('#129 4 "최대 720p" 표현이 남지 않는다', () => {
  it("NFR-04 create-video-upload/core.ts 머리말 주석", () => {
    const core = readFileSync(
      join(SUPABASE_DIR, "functions", "create-video-upload", "core.ts"),
      "utf8",
    );
    expect(linesWith720(core)).toEqual([]);
    expect(core).not.toMatch(/max_resolution_tier:\s*"720p"/);
  });

  // 기획 브랜치(docs 수정)가 합쳐진 뒤에 통과한다
  it.each([["docs/tech-stack.md"], ["docs/prd.md"]])(
    "NFR-04 %s (기획 브랜치가 합쳐진 뒤 통과)",
    (file) => {
      expect(linesWith720(readFileSync(join(REPO_DIR, file), "utf8"))).toEqual([]);
    },
  );
});

// docs/decisions.md는 "바꿔도 기존 줄은 지우지 않는다" 로그다. 옛 #76 줄의 "최대 720p"와
// 새 #129 줄이 옛 결정을 인용한 글자는 남는 것이 맞다(팀장 결정, 2026-12-14).
// 그래서 "720p가 없다"가 아니라 "#129 결정 줄(1080p, cors_origin)이 있다"로 판정한다.
describe("#129 5 docs/decisions.md에 #129 결정 줄이 있다", () => {
  it("NFR-04 decisions.md: #129 링크가 있는 줄에 max_resolution_tier 1080p와 cors_origin이 있다", () => {
    const text = readFileSync(join(REPO_DIR, "docs", "decisions.md"), "utf8");
    const rows = text.split("\n").filter((line) => /\/issues\/129\)/.test(line));
    expect(rows.length).toBeGreaterThan(0);
    expect(
      rows.some(
        (line) =>
          /max_resolution_tier/.test(line) && /1080p/.test(line) && /cors_origin/.test(line),
      ),
    ).toBe(true);
  });
});
