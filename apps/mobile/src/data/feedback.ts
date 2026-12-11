// 트레이너 피드백(이슈 #83): T-18 제출 영상 피드백의 조회·쓰기, S-16 열기의 알림 읽음 처리.
// 테이블·컬럼 이름은 docs/erd.md 그대로다. 읽기·쓰기 권한은 RLS가 정한다(다른 트레이너는 0행, HW-12).
// 쓰기는 둘뿐이다(팀장 결정 2026-12-11 #83 (1)(2)):
//   - T-18 [보내기]: feedback_comments insert 한 번. feedback_added 알림 행은 DB 트리거가 만든다(앱은 notifications insert 없음).
//   - S-16 열기: 그 제출의 내 읽지 않은 feedback_added만 notifications update { read_at }.
// 순서·시점·글 규칙은 packages/shared(sortFeedbackComments, feedbackAtSec, normalizeFeedbackBody)를 쓴다.
import type { SupabaseClient } from "@supabase/supabase-js";
import { homeworkTitle, sortFeedbackComments } from "@vocals/shared";
import { must } from "../lib/useLoader";

export interface FeedbackComment {
  id: string;
  body: string;
  at_sec: number | null;
  created_at: string;
}

/** select 글자: 코멘트 한 줄에 필요한 컬럼 */
export const FEEDBACK_COLUMNS = "id, body, at_sec, created_at";

/** 코멘트 목록 순서(HW-10, 결정 (6)) */
export function orderedComments(rows: readonly FeedbackComment[]): FeedbackComment[] {
  return sortFeedbackComments(rows);
}

// ---------------------------------------------------------------------------
// T-18 제출 영상 피드백
// ---------------------------------------------------------------------------

export interface TrainerSubmissionData {
  id: string;
  homework_title: string;
  student_nickname: string;
  student_image_url: string | null;
  /** 같은 숙제·같은 학생의 제출 중 몇 번째(제출 순, 1부터) */
  ordinal: number;
  total: number;
  prev_id: string | null;
  next_id: string | null;
  submitted_at: string;
  question: string | null;
  video_id: string;
  /** 영상 길이(초). 시점 표시 위치와 시점 상한에 쓴다 */
  duration_sec: number | null;
  comments: FeedbackComment[];
}

/** 내가 낸 숙제의 제출이 아니면(RLS로 0행) null (HW-12, NFR-04) */
export async function loadTrainerSubmission(
  client: SupabaseClient,
  trainerId: string,
  submissionId: string,
): Promise<TrainerSubmissionData | null> {
  const row = must(
    await client
      .from("submissions")
      .select(
        `id, homework_id, student_id, video_id, question, submitted_at, created_at, homeworks!inner(description, trainer_id), users!student_id(nickname, profile_image_url), videos(duration_sec), feedback_comments(${FEEDBACK_COLUMNS})`,
      )
      .eq("id", submissionId)
      .maybeSingle(),
  ) as {
    id: string;
    homework_id: string;
    student_id: string;
    video_id: string;
    question: string | null;
    submitted_at: string | null;
    created_at: string;
    homeworks: { description: string; trainer_id: string } | null;
    users: { nickname: string; profile_image_url: string | null } | null;
    videos: { duration_sec: number | null } | null;
    feedback_comments: FeedbackComment[];
  } | null;
  if (!row || row.homeworks?.trainer_id !== trainerId) return null;
  // 이전·다음 제출: 같은 숙제·같은 학생의 제출을 제출 순으로(결정 (5))
  const same = must(
    await client
      .from("submissions")
      .select("id")
      .eq("homework_id", row.homework_id)
      .eq("student_id", row.student_id)
      .order("submitted_at", { ascending: true }),
  ) as { id: string }[];
  const index = same.findIndex((s) => s.id === row.id);
  return {
    id: row.id,
    homework_title: homeworkTitle(row.homeworks.description),
    student_nickname: row.users?.nickname ?? "",
    student_image_url: row.users?.profile_image_url ?? null,
    ordinal: index >= 0 ? index + 1 : 1,
    total: Math.max(same.length, 1),
    prev_id: index > 0 ? (same[index - 1]?.id ?? null) : null,
    next_id: index >= 0 ? (same[index + 1]?.id ?? null) : null,
    submitted_at: row.submitted_at ?? row.created_at,
    question: row.question,
    video_id: row.video_id,
    duration_sec: row.videos?.duration_sec ?? null,
    comments: orderedComments(row.feedback_comments ?? []),
  };
}

/**
 * T-18 [보내기]: feedback_comments insert 한 번(HW-10). body는 normalizeFeedbackBody 값, at_sec은 정수 또는 null.
 * 실패하면 던진다(화면은 쓴 글을 그대로 둔다).
 */
export async function sendFeedbackComment(
  client: SupabaseClient,
  input: { submission_id: string; author_id: string; body: string; at_sec: number | null },
): Promise<FeedbackComment> {
  const row = must(
    await client
      .from("feedback_comments")
      .insert({
        submission_id: input.submission_id,
        author_id: input.author_id,
        body: input.body,
        at_sec: input.at_sec,
      })
      .select(FEEDBACK_COLUMNS)
      .single(),
  ) as FeedbackComment | null;
  if (!row) throw new Error("insert failed");
  return row;
}

// ---------------------------------------------------------------------------
// S-16 열기: 알림 읽음
// ---------------------------------------------------------------------------

/**
 * 그 제출의 내 읽지 않은 feedback_added 알림의 read_at을 채운다(NOTI-02, 결정 (2)).
 * 다른 제출·다른 종류·이미 읽은 알림은 그대로다. 바꾼 것이 있으면 true.
 */
export async function markFeedbackRead(
  client: SupabaseClient,
  studentId: string,
  submissionId: string,
): Promise<boolean> {
  const rows = must(
    await client
      .from("notifications")
      .select("id, payload")
      .eq("user_id", studentId)
      .eq("type", "feedback_added")
      .is("read_at", null),
  ) as { id: string; payload: { submission_id?: unknown } | null }[];
  const ids = rows.filter((n) => n.payload?.submission_id === submissionId).map((n) => n.id);
  if (ids.length === 0) return false;
  must(
    await client
      .from("notifications")
      .update({ read_at: new Date().toISOString() })
      .in("id", ids)
      .eq("user_id", studentId),
  );
  return true;
}
