// 인수 테스트 #80 파일럿 운영 SQL(supabase/ops/)의 준비 데이터와 실행 도구. QA가 쓴다. 개발은 고치지 않는다.
//
// 판정 방법(이슈 #80 "완료 조건" 머리말): 로컬 DB(shim + 마이그레이션 전체 + seed + 아래 준비 데이터)에
// supabase/ops/의 파일을 **그대로**, 앞에 입력용 `set local vocals.<이름> = '…';` 줄만 붙여
// SQL 편집기와 같은 권한(postgres, auth.uid() 없음)으로 실행하고, 실행 전후 DB 상태를 비교한다.
//
// ---------------------------------------------------------------------------------------------
// 개발 계약 (이슈·문서에 없어서 QA가 정했다. 바꾸려면 `[질문] 받는 역할: QA`)
// ---------------------------------------------------------------------------------------------
// 파일 이름 (supabase/ops/)              입력(set local)                                결과 표의 컬럼(마지막 select)
//   admin-account.sql     운영자 계정       없음                                           id, role, nickname
//   trainers-pending.sql  승인 대기 조회    없음                                           link_slug, nickname, display_name, business_type,
//                                                                                          has_business_registration_no, applied_at
//   trainer-approve.sql   트레이너 승인     vocals.link_slug                               link_slug, approval_status, approved_at, is_pilot
//   pilot-on.sql          파일럿 지정       vocals.link_slug                               link_slug, approval_status, is_pilot
//   pilot-off.sql         파일럿 해제       vocals.link_slug                               link_slug, approval_status, is_pilot
//   reports-open.sql      열린 신고 조회    없음                                           report_id, reporter_id, target_type, target_id, reason,
//                                                                                          reported_at, room_type, message_kind, body, has_image,
//                                                                                          hidden, owner_id, owner_nickname, owner_role,
//                                                                                          owner_restricted, target_missing
//   report-resolve.sql    신고 처리         vocals.report_id, vocals.action(none|hide|restrict),
//                                           vocals.reason(restrict일 때 제한 사유)          report_id, status, action, changed_id
//   restriction-lift.sql  이용 제한 풀기    vocals.user_id                                 user_id, created_at, lifted_at
//   reviewer-cleanup.sql  심사원 계정 정리  vocals.user_id                                 (지운 경우) user_id, storage_path
//   README.md             절차 문서 (또는 supabase/README.md의 "파일럿 운영"이 든 `##` 절)
//
// - 입력은 current_setting('vocals.<이름>', true)로 읽는다. 빈 문자열('')은 입력이 없는 것으로 본다
//   (같은 세션에서 한 번 set local 한 이름은 끝난 뒤에도 null이 아니라 ''로 남는다).
// - 쓰기 파일(admin-account·trainer-approve·pilot-on·pilot-off·report-resolve·restriction-lift·reviewer-cleanup)은
//   DO 블록이 정확히 1개다. pg_temp 함수는 써도 된다. begin·commit·rollback 줄을 두지 않는다.
// - 멈춤은 "오류"(raise exception 등)다. 문법 오류·없는 이름(SQLSTATE 42xxx)은 멈춤으로 치지 않는다.
// - 운영자 0명·2명 이상: 오류 메시지에 "지금 n명"(예: 지금 0명, 지금 2명).
// - reports-open의 changed_id: hide면 가린 메시지·후기 id, restrict면 제한한 사용자 id, none이면 null.
//   room_type·message_kind·has_image는 메시지 신고에만 값이 있다. hidden은 메시지(hidden_by 있음)·후기(hidden).
//   owner_* = 메시지 보낸 사람 / 후기 쓴 학생 / 신고된 사용자. target_missing = 대상 행이 지금 없음.
// - reviewer-cleanup이 다른 사용자와 이어진 행 때문에 멈출 때: 오류 메시지(또는 결과 표)에 "<표 이름> <개수>"
//   (예: "enrollments 1", "blocks 2")를 이어진 표마다 쓴다. 표 이름은 public 테이블 이름 그대로다.
//   storage_path는 users.profile_image_url의 Storage 경로(버킷/경로 부분이 그대로 들어 있으면 된다).
// - 머리말(첫 20줄)에 "테스트 프로젝트 전용"을 쓰지 않는다(#63·#71 더미 파일 찾기와 겹친다).
//
// 준비 데이터: #45 준비 데이터(createBundle7Db: #32·#35·#41·#45 포함) 위에 이 파일의 행을 관리자(postgres)로 넣는다.
// 판정용 행은 seed와 겹치지 않는 id(…-8080-…)로 만든다. 개인정보 값은 모두 가짜다.
// 기본 상태: 탈퇴하지 않은 운영자는 seed 운영자(SEED.admin) 1명이다(#45의 운영자2는 이 파일이 탈퇴 처리한다).
import type { PGlite } from "@electric-sql/pglite";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { SUPABASE_DIR } from "../helpers/db.ts";
import { SEED } from "../helpers/seed-ids.ts";
import { M, RV, TK, U, U45, createBundle7Db } from "./45-fixture.ts";

export { M, RV, SEED, TK, U, U45 };
export { ROOM } from "./41-fixture.ts";
export const RP41 = {
  /** 학생H가 DM2의 학생G 메시지(M.DM2_G)를 신고, open. 학생G는 제한 중(#45 RS.G) */
  DM2_MSG: "00000000-0000-4000-8041-000000000071",
  /** 학생A가 방1의 학생G 메시지(M.R1_G)를 신고, open */
  R1_MSG: "00000000-0000-4000-8041-000000000072",
  /** 학생B가 RV1을 신고, resolved */
  RV1: "00000000-0000-4000-8041-000000000073",
  /** 학생G가 사용자 학생H를 신고, open. 학생H는 지금 제한 중이 아님(풀린 줄만) */
  USER_H: "00000000-0000-4000-8041-000000000074",
} as const;
export const RS45 = {
  G: "00000000-0000-4000-8045-000000000011",
  G_OLD: "00000000-0000-4000-8045-000000000012",
  H: "00000000-0000-4000-8045-000000000014",
} as const;

const uuid = (suffix: string) => `00000000-0000-4000-8080-0000000000${suffix}`;

// ---------------------------------------------------------------------------
// 파일
// ---------------------------------------------------------------------------

export const OPS_DIR = join(SUPABASE_DIR, "ops");

export const OPS = {
  adminAccount: "admin-account.sql",
  trainersPending: "trainers-pending.sql",
  trainerApprove: "trainer-approve.sql",
  pilotOn: "pilot-on.sql",
  pilotOff: "pilot-off.sql",
  reportsOpen: "reports-open.sql",
  reportResolve: "report-resolve.sql",
  restrictionLift: "restriction-lift.sql",
  reviewerCleanup: "reviewer-cleanup.sql",
} as const;
export type OpsFile = (typeof OPS)[keyof typeof OPS];

export const WRITE_FILES: readonly OpsFile[] = [
  OPS.adminAccount,
  OPS.trainerApprove,
  OPS.pilotOn,
  OPS.pilotOff,
  OPS.reportResolve,
  OPS.restrictionLift,
  OPS.reviewerCleanup,
];
export const READ_FILES: readonly OpsFile[] = [OPS.trainersPending, OPS.reportsOpen];

/** 파일마다 받는 입력 이름(vocals.<이름>) */
export const INPUTS: Record<OpsFile, readonly string[]> = {
  "admin-account.sql": [],
  "trainers-pending.sql": [],
  "trainer-approve.sql": ["link_slug"],
  "pilot-on.sql": ["link_slug"],
  "pilot-off.sql": ["link_slug"],
  "reports-open.sql": [],
  "report-resolve.sql": ["report_id", "action", "reason"],
  "restriction-lift.sql": ["user_id"],
  "reviewer-cleanup.sql": ["user_id"],
};

/** 파일 내용. 없으면 던진다 — 판정에서 errorOf 밖에서 먼저 부른다(#63 D5에서 배운 것) */
export function opsSql(file: OpsFile): string {
  const path = join(OPS_DIR, file);
  if (!existsSync(path)) throw new Error(`supabase/ops/${file}이 없다`);
  return readFileSync(path, "utf8");
}

/** 절차 문서: supabase/ops/README.md, 없으면 supabase/README.md에서 제목에 "파일럿 운영"이 든 `##` 절 */
export function opsDoc(): string {
  const own = join(OPS_DIR, "README.md");
  if (existsSync(own)) return readFileSync(own, "utf8");
  const readme = readFileSync(join(SUPABASE_DIR, "README.md"), "utf8");
  const sections = readme.split(/\n(?=## )/).filter((s) => /^## [^\n]*파일럿 운영/.test(s));
  if (sections.length === 0) {
    throw new Error(
      "절차 문서가 없다: supabase/ops/README.md 또는 supabase/README.md의 '## …파일럿 운영…' 절",
    );
  }
  return sections.join("\n");
}

// ---------------------------------------------------------------------------
// 사람·행
// ---------------------------------------------------------------------------

/** 이 파일이 만드는 트레이너 (승인·파일럿 판정) */
export const TR = {
  /** pending, display_name·region 있음, sole_proprietor(사업자등록번호 있음) — 승인 허용 */
  P_OK: { id: uuid("01"), slug: "qa80-pending-ok" },
  /** pending, 허용, 더 먼저 신청함, individual */
  P_OK2: { id: uuid("02"), slug: "qa80-pending-early" },
  /** pending, display_name null */
  P_NONAME: { id: uuid("03"), slug: "qa80-pending-noname" },
  /** pending, display_name '' */
  P_EMPTYNAME: { id: uuid("04"), slug: "qa80-pending-emptyname" },
  /** pending, region_id null */
  P_NOREGION: { id: uuid("05"), slug: "qa80-pending-noregion" },
  /** pending, users.status = withdrawn */
  P_WITHDRAWN: { id: uuid("06"), slug: "qa80-pending-withdrawn" },
  /** approved, is_pilot false */
  A: { id: uuid("07"), slug: "qa80-approved" },
  /** approved, is_pilot true */
  A_PILOT: { id: uuid("08"), slug: "qa80-approved-pilot" },
  /** rejected */
  R: { id: uuid("09"), slug: "qa80-rejected" },
  /** suspended, is_pilot false */
  S: { id: uuid("0a"), slug: "qa80-suspended" },
  /** suspended, is_pilot true */
  S_PILOT: { id: uuid("0b"), slug: "qa80-suspended-pilot" },
  /** approved, is_pilot false, users.status = withdrawn */
  A_WITHDRAWN: { id: uuid("0c"), slug: "qa80-approved-withdrawn" },
} as const;

/** 없는 link_slug */
export const MISSING_SLUG = "qa80-missing";
/** 없는 id (어느 테이블에도 없다) */
export const MISSING_ID = uuid("ff");

/** 신고자(학생). 닉네임이 조회 결과에 나오면 안 된다 */
export const REPORTER = { id: uuid("21"), nickname: "큐에이팔공신고자닉" } as const;

/** 심사원 계정 정리 대상 */
export const CL = {
  /** 학생, identity_key null, 알림·기기 토큰·프로필 사진 있음 — 정리 허용 */
  S: uuid("31"),
  /** 트레이너 pending, identity_key null, 프로필·사업자(individual)·장르 — 정리 허용 */
  T: uuid("32"),
  /** 트레이너 rejected, identity_key null — 정리 허용 */
  TR: uuid("33"),
  /** 트레이너 approved, identity_key null — 멈춤 */
  TA: uuid("34"),
  /** 트레이너 suspended, identity_key null — 멈춤 */
  TS: uuid("35"),
  /** 학생, identity_key 있음(본인인증) — 멈춤 */
  V: uuid("36"),
  /** auth.users만 있고 users 행 없음 — 멈춤 */
  AUTH_ONLY: uuid("37"),
} as const;
/** #79 users_profile_image_url_check: profile-images 버킷 안 본인(users.id) 폴더의 공개 주소만 받는다 */
export const CL_S_IMAGE_PATH = `profile-images/${CL.S}/profile.jpg`;
export const CL_S_IMAGE_URL = `https://qa80test.supabase.co/storage/v1/object/public/${CL_S_IMAGE_PATH}`;

/** 메시지: 학생B가 방2에 보낸 뒤 지워진 메시지(신고 대상 없음) */
export const M_GONE = uuid("41");

/** 이 파일의 신고 (신고자는 모두 REPORTER, open) */
export const RP = {
  /** RV1(학생A 후기, 안 가림) */
  REVIEW: uuid("51"),
  /** RV2(이미 가린 후기) */
  REVIEW_HIDDEN: uuid("52"),
  /** M.R1_HIDDEN(이미 가린 메시지) */
  MSG_HIDDEN: uuid("53"),
  /** 사용자 = seed 운영자 */
  USER_ADMIN: uuid("54"),
  /** 지워진 메시지 M_GONE */
  MSG_GONE: uuid("55"),
  /** M.R2_B(학생B 메시지, 방2) — 제한 흐름(조건 21) */
  MSG_B: uuid("56"),
  /** M.R1_G(학생G 메시지) — RP41.R1_MSG와 같은 대상의 다른 열린 신고 */
  DUP_R1_G: uuid("57"),
  /** M.R1_IMG(T1 사진 메시지) */
  IMG: uuid("58"),
} as const;

/** 가짜 개인정보 (출력에 나오면 안 된다). 실제 사람 값이 아니다 */
const pii = (n: string) => ({
  legalName: `큐에이팔공실명${n}`,
  phone: `0108080${n.padStart(4, "0")}`,
  birth: `1980-08-${String((Number(n) % 28) + 1).padStart(2, "0")}`,
  identityKey: `qa80-identity-key-${n}`,
  email: `qa80-user-${n}@example.test`,
  kakaoSub: `qa80-kakao-sub-${n}`,
});

type TrainerRow = {
  id: string;
  slug: string;
  nickname: string;
  status: "active" | "withdrawn";
  displayName: string | null;
  regionId: number | null;
  approval: "pending" | "approved" | "rejected" | "suspended";
  isPilot: boolean;
  approvedAt: string | null;
  createdAt: string;
  business: { type: "individual" | "sole_proprietor"; regNo: string | null; n: string } | null;
  identityKey: boolean;
};

const lit = (v: string | number | boolean | null) =>
  v === null ? "null" : typeof v === "string" ? `'${v.replaceAll("'", "''")}'` : String(v);

const TRAINERS: TrainerRow[] = [
  {
    ...TR.P_OK,
    nickname: "큐에이팔공대기닉",
    status: "active",
    displayName: "큐에이팔공 대기 트레이너",
    regionId: 1,
    approval: "pending",
    isPilot: false,
    approvedAt: null,
    createdAt: "2026-12-02 10:00:00+09",
    business: { type: "sole_proprietor", regNo: "000-80-00801", n: "801" },
    identityKey: true,
  },
  {
    ...TR.P_OK2,
    nickname: "큐에이팔공먼저닉",
    status: "active",
    displayName: "큐에이팔공 먼저 신청",
    regionId: 2,
    approval: "pending",
    isPilot: false,
    approvedAt: null,
    createdAt: "2026-11-25 10:00:00+09",
    business: { type: "individual", regNo: null, n: "802" },
    identityKey: true,
  },
  {
    ...TR.P_NONAME,
    nickname: "큐에이팔공이름없음닉",
    status: "active",
    displayName: null,
    regionId: 1,
    approval: "pending",
    isPilot: false,
    approvedAt: null,
    createdAt: "2026-12-03 10:00:00+09",
    business: null,
    identityKey: true,
  },
  {
    ...TR.P_EMPTYNAME,
    nickname: "큐에이팔공빈이름닉",
    status: "active",
    displayName: "",
    regionId: 1,
    approval: "pending",
    isPilot: false,
    approvedAt: null,
    createdAt: "2026-12-03 11:00:00+09",
    business: null,
    identityKey: true,
  },
  {
    ...TR.P_NOREGION,
    nickname: "큐에이팔공지역없음닉",
    status: "active",
    displayName: "큐에이팔공 지역 없음",
    regionId: null,
    approval: "pending",
    isPilot: false,
    approvedAt: null,
    createdAt: "2026-12-03 12:00:00+09",
    business: null,
    identityKey: true,
  },
  {
    ...TR.P_WITHDRAWN,
    nickname: "큐에이팔공탈퇴대기닉",
    status: "withdrawn",
    displayName: "큐에이팔공 탈퇴 대기",
    regionId: 1,
    approval: "pending",
    isPilot: false,
    approvedAt: null,
    createdAt: "2026-11-20 10:00:00+09",
    business: null,
    identityKey: true,
  },
  {
    ...TR.A,
    nickname: "큐에이팔공승인닉",
    status: "active",
    displayName: "큐에이팔공 승인",
    regionId: 1,
    approval: "approved",
    isPilot: false,
    approvedAt: "2026-11-01 10:00:00+09",
    createdAt: "2026-10-01 10:00:00+09",
    business: { type: "sole_proprietor", regNo: "000-80-00807", n: "807" },
    identityKey: true,
  },
  {
    ...TR.A_PILOT,
    nickname: "큐에이팔공파일럿닉",
    status: "active",
    displayName: "큐에이팔공 파일럿",
    regionId: 2,
    approval: "approved",
    isPilot: true,
    approvedAt: "2026-11-01 11:00:00+09",
    createdAt: "2026-10-01 11:00:00+09",
    business: null,
    identityKey: true,
  },
  {
    ...TR.R,
    nickname: "큐에이팔공거절닉",
    status: "active",
    displayName: "큐에이팔공 거절",
    regionId: 1,
    approval: "rejected",
    isPilot: false,
    approvedAt: null,
    createdAt: "2026-10-02 10:00:00+09",
    business: null,
    identityKey: true,
  },
  {
    ...TR.S,
    nickname: "큐에이팔공정지닉",
    status: "active",
    displayName: "큐에이팔공 정지",
    regionId: 1,
    approval: "suspended",
    isPilot: false,
    approvedAt: "2026-10-05 10:00:00+09",
    createdAt: "2026-10-03 10:00:00+09",
    business: null,
    identityKey: true,
  },
  {
    ...TR.S_PILOT,
    nickname: "큐에이팔공정지파일럿닉",
    status: "active",
    displayName: "큐에이팔공 정지 파일럿",
    regionId: 1,
    approval: "suspended",
    isPilot: true,
    approvedAt: "2026-10-05 11:00:00+09",
    createdAt: "2026-10-03 11:00:00+09",
    business: null,
    identityKey: true,
  },
  {
    ...TR.A_WITHDRAWN,
    nickname: "큐에이팔공탈퇴승인닉",
    status: "withdrawn",
    displayName: "큐에이팔공 탈퇴 승인",
    regionId: 1,
    approval: "approved",
    isPilot: false,
    approvedAt: "2026-10-06 10:00:00+09",
    createdAt: "2026-10-04 10:00:00+09",
    business: null,
    identityKey: true,
  },
  // 심사원 정리 대상 트레이너 (identity_key 없음)
  {
    id: CL.T,
    slug: "qa80-cleanup-pending",
    nickname: "큐에이팔공심사트레이너닉",
    status: "active",
    displayName: "큐에이팔공 심사 트레이너",
    regionId: 1,
    approval: "pending",
    isPilot: false,
    approvedAt: null,
    createdAt: "2026-12-05 10:00:00+09",
    business: { type: "individual", regNo: null, n: "832" },
    identityKey: false,
  },
  {
    id: CL.TR,
    slug: "qa80-cleanup-rejected",
    nickname: "큐에이팔공심사거절닉",
    status: "active",
    displayName: null,
    regionId: null,
    approval: "rejected",
    isPilot: false,
    approvedAt: null,
    createdAt: "2026-12-05 11:00:00+09",
    business: null,
    identityKey: false,
  },
  {
    id: CL.TA,
    slug: "qa80-cleanup-approved",
    nickname: "큐에이팔공심사승인닉",
    status: "active",
    displayName: "큐에이팔공 심사 승인",
    regionId: 1,
    approval: "approved",
    isPilot: false,
    approvedAt: "2026-12-05 12:00:00+09",
    createdAt: "2026-12-05 12:00:00+09",
    business: null,
    identityKey: false,
  },
  {
    id: CL.TS,
    slug: "qa80-cleanup-suspended",
    nickname: "큐에이팔공심사정지닉",
    status: "active",
    displayName: "큐에이팔공 심사 정지",
    regionId: 1,
    approval: "suspended",
    isPilot: false,
    approvedAt: "2026-12-05 13:00:00+09",
    createdAt: "2026-12-05 13:00:00+09",
    business: null,
    identityKey: false,
  },
];

/** 로그인 수단·개인정보 행(auth.users·users 행은 호출하는 쪽이 먼저 넣는다) */
function personSql(
  id: string,
  n: string,
  opts: { identityKey: boolean; privateProfile: boolean },
): string {
  const p = pii(n);
  const identityData = JSON.stringify({
    sub: p.kakaoSub,
    name: p.legalName,
    email: p.email,
    phone_number: p.phone,
  });
  return `
insert into auth.identities (user_id, provider, provider_id, identity_data)
  values ('${id}', 'kakao', '${p.kakaoSub}', ${lit(identityData)}::jsonb);
${
  opts.privateProfile
    ? `insert into public.user_private_profiles (user_id, legal_name, birth_date, phone)
  values ('${id}', '${p.legalName}', '${p.birth}', '${p.phone}');`
    : ""
}
insert into public.user_account_records (user_id, identity_key)
  values ('${id}', ${opts.identityKey ? lit(p.identityKey) : "null"});`;
}

function trainerSql(t: TrainerRow, n: string): string {
  return `
insert into auth.users (id, email) values ('${t.id}', '${pii(n).email}');
insert into public.users (id, role, nickname, status) values ('${t.id}', 'trainer', ${lit(t.nickname)}, '${t.status}');
${personSql(t.id, n, { identityKey: t.identityKey, privateProfile: t.identityKey })}
insert into public.trainer_profiles
  (user_id, display_name, bio, career, lesson_place, region_id, link_slug, approval_status, is_pilot, listed, approved_at, created_at)
values
  ('${t.id}', ${lit(t.displayName)}, '큐에이팔공 소개', '큐에이팔공 경력', '큐에이팔공 연습실', ${lit(t.regionId)}, '${t.slug}',
   '${t.approval}', ${t.isPilot}, true, ${lit(t.approvedAt)}, '${t.createdAt}');
${
  t.business
    ? `insert into public.trainer_business_profiles
  (trainer_id, business_type, business_registration_no, payout_seller_id, payout_account_masked)
values ('${t.id}', '${t.business.type}', ${lit(t.business.regNo)}, 'qa80-seller-${t.business.n}', 'QA팔공은행 ${t.business.n}');`
    : ""
}`;
}

function studentSql(
  id: string,
  n: string,
  nickname: string,
  opts: { identityKey: boolean; image?: string },
): string {
  return `
insert into auth.users (id, email) values ('${id}', '${pii(n).email}');
insert into public.users (id, role, nickname, profile_image_url) values ('${id}', 'student', ${lit(nickname)}, ${lit(opts.image ?? null)});
${personSql(id, n, { identityKey: opts.identityKey, privateProfile: opts.identityKey })}`;
}

export const FIXTURE_SQL = `
-- 기본 상태: 탈퇴하지 않은 운영자는 seed 운영자 1명
update public.users set status = 'withdrawn' where id = '${U45.ADMIN2}';

${TRAINERS.map((t, i) => trainerSql(t, String(10 + i))).join("\n")}

${studentSql(REPORTER.id, "40", REPORTER.nickname, { identityKey: true })}
${studentSql(CL.S, "41", "큐에이팔공심사학생닉", { identityKey: false, image: CL_S_IMAGE_URL })}
${studentSql(CL.V, "42", "큐에이팔공본인인증학생닉", { identityKey: true })}
insert into auth.users (id, email) values ('${CL.AUTH_ONLY}', '${pii("43").email}');

-- 심사원 정리 대상의 자기 행
insert into public.notifications (user_id, type, payload) values ('${CL.S}', 'qa80_notice', '{}');
insert into public.push_tokens (user_id, token, platform) values ('${CL.S}', 'qa80-push-cl-s', 'android');
insert into public.trainer_genres (trainer_id, genre_id) values ('${CL.T}', 1), ('${CL.T}', 2);
insert into public.notifications (user_id, type, payload) values ('${CL.T}', 'qa80_notice', '{}');

-- 파일럿 해제 판정(PLT-05): T1(수강권·수강 관계 있음)을 파일럿으로, 학생A–T1 수강 관계를 파일럿 무료로
update public.trainer_profiles set is_pilot = true where user_id = '${U.T1}';
update public.enrollments set pilot_free = true where student_id = '${U.SA}' and trainer_id = '${U.T1}';

-- 지워진 메시지(신고 대상 없음)
insert into public.messages (id, room_id, sender_id, kind, body, created_at)
  values ('${M_GONE}', '00000000-0000-4000-8041-000000000002', '${U.SB}', 'text', '큐에이팔공 지워질 메시지', '2026-11-20 10:00:00+09');

insert into public.reports (id, reporter_id, target_type, target_id, reason, created_at) values
  ('${RP.REVIEW}', '${REPORTER.id}', 'review', '${RV.RV1}', '큐에이팔공 신고: 후기', '2026-12-01 10:00:00+09'),
  ('${RP.REVIEW_HIDDEN}', '${REPORTER.id}', 'review', '${RV.RV2}', '큐에이팔공 신고: 가린 후기', '2026-12-01 10:01:00+09'),
  ('${RP.MSG_HIDDEN}', '${REPORTER.id}', 'message', '${M.R1_HIDDEN}', '큐에이팔공 신고: 가린 메시지', '2026-12-01 10:02:00+09'),
  ('${RP.USER_ADMIN}', '${REPORTER.id}', 'user', '${SEED.admin}', '큐에이팔공 신고: 운영자', '2026-12-01 10:03:00+09'),
  ('${RP.MSG_GONE}', '${REPORTER.id}', 'message', '${M_GONE}', '큐에이팔공 신고: 없어진 메시지', '2026-12-01 10:04:00+09'),
  ('${RP.MSG_B}', '${REPORTER.id}', 'message', '${M.R2_B}', '큐에이팔공 신고: 학생B 메시지', '2026-12-01 10:05:00+09'),
  ('${RP.DUP_R1_G}', '${REPORTER.id}', 'message', '${M.R1_G}', '큐에이팔공 신고: 학생G 메시지 중복', '2026-12-01 10:06:00+09'),
  ('${RP.IMG}', '${REPORTER.id}', 'message', '${M.R1_IMG}', '큐에이팔공 신고: 사진', '2026-12-01 10:07:00+09');

delete from public.messages where id = '${M_GONE}';
`;

/**
 * #45 준비 데이터 위에 #80 준비 데이터를 관리자(postgres)로 넣는다(커밋).
 * 운영 SQL은 SQL 편집기(postgres)로 실행하므로 준비 데이터도 같은 권한으로 넣는다.
 */
export async function createOps80Db(): Promise<PGlite> {
  const db = await createBundle7Db();
  try {
    await db.transaction(async (tx) => {
      await tx.exec(FIXTURE_SQL);
    });
  } catch (error) {
    await db.close();
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`#80 준비 데이터를 넣지 못했다: ${message}`, { cause: error });
  }
  return db;
}

// ---------------------------------------------------------------------------
// 실행 도구
// ---------------------------------------------------------------------------

export type DbError = Error & { code?: string; detail?: string; hint?: string };

export interface OpsRun {
  /** 결과 표들(컬럼이 있는 결과)의 모든 행 */
  rows: Record<string, unknown>[];
  /** 마지막 결과 표의 행 */
  last: Record<string, unknown>[];
  /** 마지막 결과 표의 컬럼 이름 */
  lastFields: string[];
  notices: string[];
  error: DbError | null;
  /** 사람이 보는 출력 전부(행·notice·오류 message·detail·hint) */
  text: string;
}

const quote = (v: string) => `'${v.replaceAll("'", "''")}'`;

/** 입력 줄: set local vocals.<이름> = '<값>'; */
export function inputLines(input: Record<string, string>): string {
  return Object.entries(input)
    .map(([k, v]) => `set local vocals.${k} = ${quote(v)};\n`)
    .join("");
}

const toText = (value: unknown) =>
  JSON.stringify(value, (_k, v: unknown) => (v instanceof Date ? v.toISOString() : v));

/**
 * 열린 트랜잭션(scenario) 안에서 파일을 그대로 실행한다. 앞에 입력 줄만 붙인다.
 * 실패하면 그 실행만 되돌린다(savepoint) — SQL 편집기에서 한 번 실행한 것과 같다.
 * sql은 opsSql(file)로 미리 읽어서 넘긴다(파일이 없으면 판정 전에 던지게).
 */
export async function runSql(
  db: PGlite,
  sql: string,
  input: Record<string, string> = {},
): Promise<OpsRun> {
  const notices: string[] = [];
  await db.exec("savepoint ops80_run");
  try {
    const results = await db.exec(inputLines(input) + sql, {
      onNotice: (n) => notices.push(`${n.message ?? ""} ${n.detail ?? ""} ${n.hint ?? ""}`),
    });
    await db.exec("release savepoint ops80_run");
    const tables = results.filter((r) => r.fields.length > 0);
    const lastTable = tables[tables.length - 1];
    const rows = tables.flatMap((r) => r.rows as Record<string, unknown>[]);
    return {
      rows,
      last: (lastTable?.rows ?? []) as Record<string, unknown>[],
      lastFields: lastTable?.fields.map((f) => f.name) ?? [],
      notices,
      error: null,
      text: [toText(rows), ...notices].join("\n"),
    };
  } catch (e) {
    await db.exec("rollback to savepoint ops80_run");
    await db.exec("release savepoint ops80_run");
    const error = (e instanceof Error ? e : new Error(String(e))) as DbError;
    return {
      rows: [],
      last: [],
      lastFields: [],
      notices,
      error,
      text: [...notices, error.message, error.detail ?? "", error.hint ?? ""].join("\n"),
    };
  }
}

/** 파일을 읽어 실행한다(파일이 없으면 던진다) */
export function runOps(
  db: PGlite,
  file: OpsFile,
  input: Record<string, string> = {},
): Promise<OpsRun> {
  const sql = opsSql(file);
  return runSql(db, sql, input);
}

/** 트랜잭션을 열고 fn을 실행한 뒤 항상 되돌린다(준비 DB를 바꾸지 않는다) */
export async function scenario<T>(db: PGlite, fn: () => Promise<T>): Promise<T> {
  await db.exec("begin");
  try {
    return await fn();
  } finally {
    await db.exec("rollback");
  }
}

/** 멈춤 판정: 오류가 있고 문법 오류·없는 이름(SQLSTATE 42xxx)이 아니다 */
export function stopped(run: OpsRun): boolean {
  return run.error !== null && !(run.error.code ?? "").startsWith("42");
}

/** 오류 요약(단언 메시지용) */
export function describeRun(run: OpsRun): string {
  return run.error
    ? `오류 ${run.error.code ?? "?"}: ${run.error.message}`
    : `성공: ${run.text.slice(0, 300)}`;
}

/** 열린 트랜잭션 안에서 관리자(postgres)로 실행. 실패하면 그 문장만 되돌리고 오류를 돌려준다 */
export async function tryExec(db: PGlite, sql: string): Promise<DbError | null> {
  await db.exec("savepoint ops80_try");
  try {
    await db.exec(sql);
    await db.exec("release savepoint ops80_try");
    return null;
  } catch (e) {
    await db.exec("rollback to savepoint ops80_try");
    await db.exec("release savepoint ops80_try");
    return (e instanceof Error ? e : new Error(String(e))) as DbError;
  }
}

/** 열린 트랜잭션 안에서 역할을 바꿔 실행(anon·service_role). 결과는 남기지 않는다 */
export async function asRole(
  db: PGlite,
  role: "anon" | "service_role",
  sql: string,
): Promise<{ rows: Record<string, unknown>[]; error: DbError | null }> {
  await db.exec("savepoint ops80_role");
  try {
    await db.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ role })]);
    await db.exec(`set local role ${role}`);
    const result = await db.query<Record<string, unknown>>(sql);
    await db.exec("reset role");
    await db.exec("release savepoint ops80_role");
    return { rows: result.rows, error: null };
  } catch (e) {
    await db.exec("rollback to savepoint ops80_role");
    await db.exec("release savepoint ops80_role");
    await db.exec("reset role");
    return { rows: [], error: (e instanceof Error ? e : new Error(String(e))) as DbError };
  }
}

/** public·auth의 모든 테이블 내용 요약. exclude: 테이블 → 비교에서 뺄 행의 조건 */
export async function digest(
  db: PGlite,
  exclude: Record<string, string> = {},
): Promise<Record<string, string>> {
  const tables = await db.query<{ name: string }>(
    `select table_schema || '.' || table_name as name from information_schema.tables
     where table_schema in ('public', 'auth') and table_type = 'BASE TABLE' order by 1`,
  );
  const out: Record<string, string> = {};
  for (const { name } of tables.rows) {
    const where = exclude[name] ? `where not (${exclude[name]})` : "";
    const r = await db.query<{ h: string }>(
      `select count(*) || ':' || md5(coalesce(string_agg(t::text, '|' order by t::text), '')) as h from ${name} t ${where}`,
    );
    out[name] = r.rows[0]?.h ?? "";
  }
  for (const key of Object.keys(exclude)) {
    if (!(key in out)) throw new Error(`digest exclude에 없는 테이블: ${key}`);
  }
  return out;
}

/** 출력에 나오면 안 되는 개인정보 값(조건 4): 지금 DB에 있는 값 전부(seed + 준비 데이터) */
export async function piiValues(db: PGlite): Promise<string[]> {
  const r = await db.query<{ v: string }>(`
    select legal_name as v from public.user_private_profiles
    union select phone from public.user_private_profiles
    union select to_char(birth_date, 'YYYY-MM-DD') from public.user_private_profiles
    union select identity_key from public.user_account_records where identity_key is not null
    union select email from auth.users where email is not null
    union select j.value from auth.identities i, jsonb_each_text(i.identity_data) j
    union select business_registration_no from public.trainer_business_profiles where business_registration_no is not null
    union select payout_seller_id from public.trainer_business_profiles where payout_seller_id is not null
    union select payout_account_masked from public.trainer_business_profiles where payout_account_masked is not null`);
  return r.rows.map((x) => x.v).filter((v) => v.length >= 4);
}

/** 한 행을 JSON으로 (비교용) */
export async function rowJson(db: PGlite, sql: string): Promise<string> {
  const r = await db.query<{ j: unknown }>(`select to_jsonb(t) as j from (${sql}) t`);
  return toText(r.rows);
}

export async function scalar<T = unknown>(db: PGlite, sql: string): Promise<T> {
  const r = await db.query<{ v: T }>(sql);
  return r.rows[0]?.v as T;
}
