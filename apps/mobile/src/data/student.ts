// 학생 첫 흐름 화면의 조회(이슈 #63). 테이블·컬럼 이름은 docs/erd.md 그대로다.
// 읽기 권한은 기존 RLS가 정한다(완료 조건 A). RLS가 보여 주지만 화면이 걸러야 하는 것은 여기서 거른다:
//   S-20은 approval_status = approved이고 listed = true만(MKT-07), 후기 수는 hidden = false만(결정 3),
//   상품은 active만(TRN-03), 프로필은 approved만(정지 트레이너는 볼 수 없음, ADM-02).
// 쓰기는 S-15 제출(submissions insert, #76)뿐이다. S-16을 열 때의 알림 읽음(read_at, #83)은 data/feedback.ts가 한다.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { ListedProduct, TicketStatus } from "@vocals/shared";
import {
  cheapestPerSessionPrice,
  homeworkBody,
  homeworkState,
  homeworkTitle,
  sortPendingHomeworks,
  visibleReviewCount,
} from "@vocals/shared";
import { must } from "../lib/useLoader";
import { ticketTrainerName } from "./tickets";
import type { FeedbackComment } from "./feedback";
import { FEEDBACK_COLUMNS, orderedComments } from "./feedback";

type Region = { sido: string; sigungu: string };

// ---------------------------------------------------------------------------
// S-20 트레이너 찾기
// ---------------------------------------------------------------------------

export interface TrainerListItemData {
  user_id: string;
  display_name: string;
  approved_at: string | null;
  region_id: number | null;
  region: Region | null;
  profile_image_url: string | null;
  genre_ids: number[];
  genre_names: string[];
  lesson_products: ListedProduct[];
  reviews: { hidden: boolean }[];
  review_count: number;
  cheapest: number | null;
}

export interface TrainerListData {
  trainers: TrainerListItemData[];
  regions: ({ id: number } & Region)[];
  genres: { id: number; name: string }[];
}

interface TrainerListRow {
  user_id: string;
  display_name: string | null;
  approved_at: string | null;
  region_id: number | null;
  regions: Region | null;
  users: { profile_image_url: string | null } | null;
  trainer_genres: { genre_id: number }[];
  lesson_products: ListedProduct[];
  reviews: { hidden: boolean }[];
}

export async function loadTrainerList(client: SupabaseClient): Promise<TrainerListData> {
  const [trainers, regions, genres] = await Promise.all([
    client
      .from("trainer_profiles")
      .select(
        "user_id, display_name, approved_at, region_id, regions(sido, sigungu), users(profile_image_url), trainer_genres(genre_id), lesson_products(ticket_type, price, session_count, active), reviews(hidden)",
      )
      .eq("approval_status", "approved")
      .eq("listed", true),
    client.from("regions").select("id, sido, sigungu").order("id"),
    client.from("genres").select("id, name").order("id"),
  ]);
  const genreRows = must(genres) as { id: number; name: string }[];
  const genreName = new Map(genreRows.map((g) => [g.id, g.name]));
  const rows = must(trainers) as TrainerListRow[];
  return {
    regions: must(regions) as ({ id: number } & Region)[],
    genres: genreRows,
    trainers: rows.map((row) => {
      const genreIds = [...row.trainer_genres.map((g) => g.genre_id)].sort((a, b) => a - b);
      return {
        user_id: row.user_id,
        display_name: row.display_name ?? "",
        approved_at: row.approved_at,
        region_id: row.region_id,
        region: row.regions,
        profile_image_url: row.users?.profile_image_url ?? null,
        genre_ids: genreIds,
        genre_names: genreIds.map((id) => genreName.get(id) ?? "").filter(Boolean),
        lesson_products: row.lesson_products,
        reviews: row.reviews,
        review_count: visibleReviewCount(row.reviews),
        cheapest: cheapestPerSessionPrice(row.lesson_products),
      };
    }),
  };
}

// ---------------------------------------------------------------------------
// S-01 트레이너 프로필
// ---------------------------------------------------------------------------

export interface ProductData {
  id: string;
  lesson_type: "private" | "group";
  ticket_type: "regular" | "single";
  session_count: number;
  price: number;
  duration_min: number;
}

export interface ReviewData {
  id: string;
  body: string;
  created_at: string;
  nickname: string;
  profile_image_url: string | null;
  reply: string | null;
}

export interface TrainerProfileData {
  user_id: string;
  display_name: string;
  bio: string | null;
  career: string | null;
  lesson_place: string | null;
  region: Region | null;
  profile_image_url: string | null;
  genre_names: string[];
  videos: { id: string; duration_sec: number | null }[];
  products: ProductData[];
  review_count: number;
  reviews: ReviewData[];
}

/** 프로필을 볼 수 없으면(없음·RLS로 안 보임·approved가 아님·탈퇴) null (ADM-02) */
export async function loadTrainerProfile(
  client: SupabaseClient,
  trainerId: string,
): Promise<TrainerProfileData | null> {
  const [profile, products, videos, reviews] = await Promise.all([
    client
      .from("trainer_profiles")
      .select(
        "user_id, display_name, bio, career, lesson_place, approval_status, regions(sido, sigungu), users(profile_image_url, status), trainer_genres(genre_id, genres(name))",
      )
      .eq("user_id", trainerId)
      .maybeSingle(),
    client
      .from("lesson_products")
      .select("id, lesson_type, ticket_type, session_count, price, duration_min")
      .eq("trainer_id", trainerId)
      .eq("active", true),
    client
      .from("trainer_profile_videos")
      .select("id, sort_order, videos(id, duration_sec)")
      .eq("trainer_id", trainerId)
      .order("sort_order")
      .limit(3),
    client
      .from("reviews")
      .select("id, body, created_at, users(nickname, profile_image_url), review_replies(body)")
      .eq("trainer_id", trainerId)
      .eq("hidden", false)
      .order("created_at", { ascending: false }),
  ]);
  const row = must(profile) as {
    user_id: string;
    display_name: string | null;
    bio: string | null;
    career: string | null;
    lesson_place: string | null;
    approval_status: string;
    regions: Region | null;
    users: { profile_image_url: string | null; status: string } | null;
    trainer_genres: { genre_id: number; genres: { name: string } | null }[];
  } | null;
  const productRows = must(products) as ProductData[];
  const videoRows = must(videos) as {
    id: string;
    videos: { id: string; duration_sec: number | null } | null;
  }[];
  const reviewRows = must(reviews) as {
    id: string;
    body: string;
    created_at: string;
    users: { nickname: string; profile_image_url: string | null } | null;
    review_replies: { body: string } | null;
  }[];
  // 탈퇴한 트레이너도 볼 수 없다(#81 완료 조건 14, ADM-02)
  if (!row || row.approval_status !== "approved" || row.users?.status !== "active") return null;

  return {
    user_id: row.user_id,
    display_name: row.display_name ?? "",
    bio: row.bio,
    career: row.career,
    lesson_place: row.lesson_place,
    region: row.regions,
    profile_image_url: row.users?.profile_image_url ?? null,
    genre_names: [...row.trainer_genres]
      .sort((a, b) => a.genre_id - b.genre_id)
      .map((g) => g.genres?.name ?? "")
      .filter(Boolean),
    videos: videoRows.map((v) => ({ id: v.id, duration_sec: v.videos?.duration_sec ?? null })),
    products: productRows,
    review_count: reviewRows.length,
    reviews: reviewRows.slice(0, 2).map((r) => ({
      id: r.id,
      body: r.body,
      created_at: r.created_at,
      nickname: r.users?.nickname ?? "",
      profile_image_url: r.users?.profile_image_url ?? null,
      reply: r.review_replies?.body ?? null,
    })),
  };
}

// ---------------------------------------------------------------------------
// 내 숙제 (S-04 해야 할 숙제, S-13)
// ---------------------------------------------------------------------------

export interface MyHomework {
  id: string;
  title: string;
  due_at: string;
  trainer_id: string;
  trainer_name: string;
  submission_count: number;
  submitted: boolean;
  deadline: "due_soon" | "overdue" | null;
}

export interface MySubmission {
  id: string;
  homework_id: string;
  submitted_at: string;
}

export interface MyHomeworks {
  /** 미제출: 마감 지남 → 마감 임박 → 마감 가까운 순(HW-11) */
  pending: MyHomework[];
  /** 제출됨: 마감 늦은 순 */
  submitted: MyHomework[];
  submissions: MySubmission[];
}

export async function loadMyHomeworks(
  client: SupabaseClient,
  studentId: string,
  now: Date,
): Promise<MyHomeworks> {
  const [targets, submissions] = await Promise.all([
    client
      .from("homework_targets")
      .select(
        "homework_id, homeworks(id, description, due_at, trainer_id, trainer_profiles(display_name))",
      )
      .eq("student_id", studentId),
    client.from("submissions").select("id, homework_id, submitted_at").eq("student_id", studentId),
  ]);
  const targetRows = must(targets) as {
    homework_id: string;
    homeworks: {
      id: string;
      description: string;
      due_at: string;
      trainer_id: string;
      trainer_profiles: { display_name: string | null } | null;
    } | null;
  }[];
  const submissionRows = must(submissions) as MySubmission[];
  const counts = new Map<string, number>();
  for (const s of submissionRows) counts.set(s.homework_id, (counts.get(s.homework_id) ?? 0) + 1);

  const all: MyHomework[] = targetRows
    .map((t) => t.homeworks)
    .filter((h): h is NonNullable<typeof h> => h !== null)
    .map((h) => {
      const submissionCount = counts.get(h.id) ?? 0;
      const state = homeworkState({ due_at: h.due_at, submission_count: submissionCount }, now);
      return {
        id: h.id,
        title: homeworkTitle(h.description),
        due_at: h.due_at,
        trainer_id: h.trainer_id,
        trainer_name: h.trainer_profiles?.display_name ?? "",
        submission_count: submissionCount,
        submitted: state.submitted,
        deadline: state.deadline,
      };
    });
  return {
    pending: sortPendingHomeworks(
      all.filter((h) => !h.submitted),
      now,
    ),
    submitted: all
      .filter((h) => h.submitted)
      .sort((a, b) => new Date(b.due_at).getTime() - new Date(a.due_at).getTime()),
    submissions: submissionRows,
  };
}

// ---------------------------------------------------------------------------
// S-04 학생 홈
// ---------------------------------------------------------------------------

/** 섹션마다 따로 불러온다. 일부만 실패하면 그 섹션 자리에만 한 줄 오류(design 5장) */
export type Section<T> = { ok: true; data: T } | { ok: false };

export interface UpcomingLesson {
  id: string;
  starts_at: string;
  minutes: number;
  lesson_type: string;
  trainer_name: string;
  group_name: string | null;
  place: string | null;
}

export interface HomeTicket {
  id: string;
  enrollment_id: string;
  status: TicketStatus;
  remaining_sessions: number;
  lesson_type: string;
  ticket_type: string;
  total_sessions: number;
  created_at: string;
  trainer_id: string;
  trainer_name: string;
}

/** 수강 관계(#81: 수강권이 없는 수강 관계는 S-04 '일정 대기' 카드, 팀장 결정 2026-12-11 (6)) */
export interface HomeEnrollment {
  id: string;
  trainer_id: string;
  trainer_name: string;
  created_at: string;
}

export interface NewFeedback {
  submission_id: string;
  homework_id: string;
  homework_title: string;
  trainer_name: string;
  ordinal: number;
  feedback_count: number;
  notified_at: string;
}

export interface HomeData {
  tickets: Section<HomeTicket[]>;
  enrollments: Section<HomeEnrollment[]>;
  upcoming: Section<UpcomingLesson[]>;
  homeworks: Section<MyHomeworks>;
  feedback: Section<NewFeedback[]>;
}

async function section<T>(run: () => Promise<T>): Promise<Section<T>> {
  try {
    return { ok: true, data: await run() };
  } catch {
    return { ok: false };
  }
}

export async function loadHome(
  client: SupabaseClient,
  studentId: string,
  now: Date,
): Promise<HomeData> {
  const homeworks = section(() => loadMyHomeworks(client, studentId, now));
  const enrollments = section(async () => {
    const rows = must(
      await client
        .from("enrollments")
        .select("id, trainer_id, created_at, trainer_profiles(display_name)")
        .eq("student_id", studentId)
        .order("created_at"),
    ) as {
      id: string;
      trainer_id: string;
      created_at: string;
      trainer_profiles: { display_name: string | null } | null;
    }[];
    return rows.map((r) => ({
      id: r.id,
      trainer_id: r.trainer_id,
      created_at: r.created_at,
      trainer_name: r.trainer_profiles?.display_name ?? "",
    }));
  });
  const [tickets, upcoming, feedback, homeworkData, enrollmentData] = await Promise.all([
    section(async () => {
      const rows = must(
        await client
          .from("tickets")
          .select(
            "id, enrollment_id, status, remaining_sessions, lesson_type, ticket_type, total_sessions, created_at, enrollments!inner(student_id, trainer_id, trainer_profiles(display_name))",
          )
          .eq("enrollments.student_id", studentId),
      ) as (Omit<HomeTicket, "trainer_id" | "trainer_name"> & {
        enrollments: {
          trainer_id: string;
          trainer_profiles: { display_name: string | null } | null;
        };
      })[];
      return rows.map(({ enrollments, ...t }) => ({
        ...t,
        trainer_id: enrollments.trainer_id,
        // S-04 종료 카드(#63): 탈퇴한 트레이너는 "탈퇴한 사용자"(AUTH-08)
        trainer_name: ticketTrainerName(enrollments.trainer_profiles),
      }));
    }),
    section(async () => {
      const rows = must(
        await client
          .from("session_attendees")
          .select(
            "id, attendance, tickets(lesson_type), lesson_sessions!inner(id, starts_at, ends_at, status, group_classes(name), trainer_profiles(display_name, lesson_place))",
          )
          .eq("student_id", studentId)
          .neq("attendance", "pre_canceled")
          .eq("lesson_sessions.status", "scheduled")
          .gt("lesson_sessions.starts_at", now.toISOString()),
      ) as {
        id: string;
        tickets: { lesson_type: string } | null;
        lesson_sessions: {
          id: string;
          starts_at: string;
          ends_at: string;
          group_classes: { name: string } | null;
          trainer_profiles: { display_name: string | null; lesson_place: string | null } | null;
        };
      }[];
      return rows
        .map((r) => ({
          id: r.lesson_sessions.id,
          starts_at: r.lesson_sessions.starts_at,
          minutes: Math.round(
            (new Date(r.lesson_sessions.ends_at).getTime() -
              new Date(r.lesson_sessions.starts_at).getTime()) /
              60_000,
          ),
          lesson_type: r.tickets?.lesson_type ?? "private",
          trainer_name: r.lesson_sessions.trainer_profiles?.display_name ?? "",
          group_name: r.lesson_sessions.group_classes?.name ?? null,
          place: r.lesson_sessions.trainer_profiles?.lesson_place ?? null,
        }))
        .sort((a, b) => new Date(a.starts_at).getTime() - new Date(b.starts_at).getTime());
    }),
    section(async () => {
      // NOTI-02, 2026-11-22 결정: 읽지 않은 feedback_added 알림이 있는 제출. payload는 { submission_id }(결정 5)
      const notifications = must(
        await client
          .from("notifications")
          .select("id, payload, created_at")
          .eq("user_id", studentId)
          .eq("type", "feedback_added")
          .is("read_at", null)
          .order("created_at", { ascending: false }),
      ) as { id: string; payload: { submission_id?: unknown } | null; created_at: string }[];
      const latest = new Map<string, string>();
      for (const n of notifications) {
        const id = n.payload?.submission_id;
        if (typeof id === "string" && !latest.has(id)) latest.set(id, n.created_at);
      }
      if (latest.size === 0) return [];
      const rows = must(
        await client
          .from("submissions")
          .select(
            "id, homework_id, submitted_at, homeworks(description, trainer_profiles(display_name)), feedback_comments(id)",
          )
          .eq("student_id", studentId)
          .in("id", [...latest.keys()]),
      ) as {
        id: string;
        homework_id: string;
        submitted_at: string;
        homeworks: {
          description: string;
          trainer_profiles: { display_name: string | null } | null;
        } | null;
        feedback_comments: { id: string }[];
      }[];
      return { rows, latest };
    }),
    homeworks,
    enrollments,
  ]);

  // 새 피드백 줄: 몇 번째 제출인지는 그 숙제의 내 제출을 시각 순으로 센다
  let feedbackSection: Section<NewFeedback[]> = { ok: false };
  if (feedback.ok) {
    if (Array.isArray(feedback.data)) {
      feedbackSection = { ok: true, data: [] };
    } else if (homeworkData.ok) {
      const { rows, latest } = feedback.data;
      const mine = homeworkData.data.submissions;
      feedbackSection = {
        ok: true,
        data: rows
          .map((r) => {
            const same = mine
              .filter((s) => s.homework_id === r.homework_id)
              .sort(
                (a, b) => new Date(a.submitted_at).getTime() - new Date(b.submitted_at).getTime(),
              );
            const index = same.findIndex((s) => s.id === r.id);
            return {
              submission_id: r.id,
              homework_id: r.homework_id,
              homework_title: homeworkTitle(r.homeworks?.description ?? ""),
              trainer_name: r.homeworks?.trainer_profiles?.display_name ?? "",
              ordinal: index >= 0 ? index + 1 : 1,
              feedback_count: r.feedback_comments.length,
              notified_at: latest.get(r.id) ?? r.submitted_at,
            };
          })
          .sort((a, b) => new Date(b.notified_at).getTime() - new Date(a.notified_at).getTime()),
      };
    }
  }

  return {
    tickets,
    enrollments: enrollmentData,
    upcoming,
    homeworks: homeworkData,
    feedback: feedbackSection,
  };
}

// ---------------------------------------------------------------------------
// S-14 숙제 상세
// ---------------------------------------------------------------------------

export interface HomeworkDetailData {
  id: string;
  title: string;
  body: string;
  due_at: string;
  trainer_name: string;
  session_starts_at: string | null;
  /** 예시 영상. ready가 아니면 "영상 준비 중"(재생 요청 없음, #76) */
  examples: { id: string; video_id: string | null; duration_sec: number | null; ready: boolean }[];
  submissions: {
    id: string;
    ordinal: number;
    submitted_at: string;
    has_question: boolean;
    duration_sec: number | null;
    feedback_count: number;
  }[];
  state: { submitted: boolean; deadline: "due_soon" | "overdue" | null };
}

/** 볼 수 없으면(대상이 아님 — RLS로 0행, HW-12) null */
export async function loadHomeworkDetail(
  client: SupabaseClient,
  studentId: string,
  homeworkId: string,
  now: Date,
): Promise<HomeworkDetailData | null> {
  const [homework, submissions] = await Promise.all([
    client
      .from("homeworks")
      .select(
        "id, description, due_at, lesson_sessions(starts_at), trainer_profiles(display_name), homework_videos(id, videos(id, duration_sec, upload_status))",
      )
      .eq("id", homeworkId)
      .maybeSingle(),
    client
      .from("submissions")
      .select("id, submitted_at, created_at, question, videos(duration_sec), feedback_comments(id)")
      .eq("homework_id", homeworkId)
      .eq("student_id", studentId)
      .order("submitted_at", { ascending: true }),
  ]);
  const row = must(homework) as {
    id: string;
    description: string;
    due_at: string;
    lesson_sessions: { starts_at: string } | null;
    trainer_profiles: { display_name: string | null } | null;
    homework_videos: {
      id: string;
      videos: { id: string; duration_sec: number | null; upload_status: string } | null;
    }[];
  } | null;
  const submissionRows = must(submissions) as {
    id: string;
    submitted_at: string | null;
    created_at: string;
    question: string | null;
    videos: { duration_sec: number | null } | null;
    feedback_comments: { id: string }[];
  }[];
  if (!row) return null;
  return {
    id: row.id,
    title: homeworkTitle(row.description),
    body: homeworkBody(row.description),
    due_at: row.due_at,
    trainer_name: row.trainer_profiles?.display_name ?? "",
    session_starts_at: row.lesson_sessions?.starts_at ?? null,
    // 예시 영상은 연결된 것 모두(보관함에서 숨긴 영상 포함, C20)
    examples: row.homework_videos.map((hv) => ({
      id: hv.id,
      video_id: hv.videos?.id ?? null,
      duration_sec: hv.videos?.duration_sec ?? null,
      ready: hv.videos?.upload_status === "ready",
    })),
    // 최근 제출이 위
    submissions: submissionRows
      .map((s, index) => ({
        id: s.id,
        ordinal: index + 1,
        // submitted_at은 DB가 넣는다(기본값). 없으면 행을 만든 시각
        submitted_at: s.submitted_at ?? s.created_at,
        has_question: Boolean(s.question),
        duration_sec: s.videos?.duration_sec ?? null,
        feedback_count: s.feedback_comments.length,
      }))
      .reverse(),
    state: homeworkState({ due_at: row.due_at, submission_count: submissionRows.length }, now),
  };
}

// ---------------------------------------------------------------------------
// S-15 숙제 제출 (#76)
// ---------------------------------------------------------------------------

export interface SubmitFormData {
  id: string;
  title: string;
  due_at: string;
  trainer_name: string;
}

/** 볼 수 없으면(대상이 아님 — RLS로 0행) null */
export async function loadSubmitForm(
  client: SupabaseClient,
  homeworkId: string,
): Promise<SubmitFormData | null> {
  const row = must(
    await client
      .from("homeworks")
      .select("id, description, due_at, trainer_profiles(display_name)")
      .eq("id", homeworkId)
      .maybeSingle(),
  ) as {
    id: string;
    description: string;
    due_at: string;
    trainer_profiles: { display_name: string | null } | null;
  } | null;
  if (!row) return null;
  return {
    id: row.id,
    title: homeworkTitle(row.description),
    due_at: row.due_at,
    trainer_name: row.trainer_profiles?.display_name ?? "",
  };
}

/**
 * 제출 한 줄(HW-06, HW-13). 영상이 ready가 된 뒤 앱이 직접 만든다(팀장 결정 2026-12-11 #76 (5)).
 * 질문은 앞뒤 공백을 지우고 비면 null(결정 (9)). submitted_at은 DB가 넣는다. 실패하면 던진다
 */
export async function createSubmission(
  client: SupabaseClient,
  input: { homeworkId: string; studentId: string; videoId: string; question: string },
): Promise<void> {
  const question = input.question.trim();
  must(
    await client.from("submissions").insert({
      homework_id: input.homeworkId,
      student_id: input.studentId,
      video_id: input.videoId,
      question: question.length > 0 ? question : null,
    }),
  );
}

// ---------------------------------------------------------------------------
// S-16 제출 상세 (#76 재생, #83 피드백 코멘트)
// ---------------------------------------------------------------------------

export interface SubmissionDetailData {
  id: string;
  homework_title: string;
  ordinal: number;
  submitted_at: string;
  question: string | null;
  video_id: string;
  /** 영상 길이(초). 시점 표시 위치에 쓴다 */
  duration_sec: number | null;
  /** 피드백 코멘트(HW-10 순서, #83) */
  comments: FeedbackComment[];
}

/** 내 제출이 아니면(RLS로 0행) null (HW-12) */
export async function loadSubmissionDetail(
  client: SupabaseClient,
  studentId: string,
  submissionId: string,
): Promise<SubmissionDetailData | null> {
  const row = must(
    await client
      .from("submissions")
      .select(
        `id, homework_id, video_id, question, submitted_at, created_at, homeworks(description), videos(duration_sec), feedback_comments(${FEEDBACK_COLUMNS})`,
      )
      .eq("id", submissionId)
      .eq("student_id", studentId)
      .maybeSingle(),
  ) as {
    id: string;
    homework_id: string;
    video_id: string;
    question: string | null;
    submitted_at: string | null;
    created_at: string;
    homeworks: { description: string } | null;
    videos: { duration_sec: number | null } | null;
    feedback_comments: FeedbackComment[];
  } | null;
  if (!row) return null;
  const same = must(
    await client
      .from("submissions")
      .select("id")
      .eq("homework_id", row.homework_id)
      .eq("student_id", studentId)
      .order("submitted_at", { ascending: true }),
  ) as { id: string }[];
  const index = same.findIndex((s) => s.id === row.id);
  return {
    id: row.id,
    homework_title: homeworkTitle(row.homeworks?.description ?? ""),
    ordinal: index >= 0 ? index + 1 : 1,
    submitted_at: row.submitted_at ?? row.created_at,
    question: row.question,
    video_id: row.video_id,
    duration_sec: row.videos?.duration_sec ?? null,
    comments: orderedComments(row.feedback_comments ?? []),
  };
}
