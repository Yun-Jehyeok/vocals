/**
 * 도메인 enum 값. docs/erd.md의 영문 이름을 그대로 쓴다.
 * 이름을 바꾸려면 docs/erd.md를 먼저 고친다.
 */

export const USER_ROLES = ["student", "trainer", "admin"] as const;
export type UserRole = (typeof USER_ROLES)[number];

export const USER_STATUSES = ["active", "withdrawn"] as const;
export type UserStatus = (typeof USER_STATUSES)[number];

/**
 * 로그인 수단. Supabase Auth의 provider 이름과 같다.
 * 로그인 수단은 Supabase Auth(auth.identities)가 저장하므로 DB enum은 없다.
 */
export const AUTH_PROVIDERS = ["kakao", "google", "apple"] as const;
export type AuthProvider = (typeof AUTH_PROVIDERS)[number];

export const TRAINER_APPROVAL_STATUSES = ["pending", "approved", "rejected", "suspended"] as const;
export type TrainerApprovalStatus = (typeof TRAINER_APPROVAL_STATUSES)[number];

export const LESSON_TYPES = ["private", "group"] as const;
export type LessonType = (typeof LESSON_TYPES)[number];

export const TICKET_TYPES = ["regular", "single"] as const;
export type TicketType = (typeof TICKET_TYPES)[number];

export const TICKET_STATUSES = ["waiting_schedule", "active", "ended"] as const;
export type TicketStatus = (typeof TICKET_STATUSES)[number];

/** withdrawn: 학생·트레이너 탈퇴로 끝남 (AUTH-07, 이슈 #169 T4) */
export const TICKET_END_REASONS = ["used_up", "expired", "refunded", "withdrawn"] as const;
export type TicketEndReason = (typeof TICKET_END_REASONS)[number];

/** 유입 경로. DB enum `enrollments_source`, `fee_policies_source`가 같은 값을 쓴다. */
export const ENROLLMENT_SOURCES = ["trainer_link", "marketplace"] as const;
export type EnrollmentSource = (typeof ENROLLMENT_SOURCES)[number];

/** 결제 수단 (PAY-01) */
export const PAYMENT_METHODS = ["card", "kakaopay", "naverpay", "tosspay"] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

/** 결제 상태 (PAY-03, PAY-11) */
export const PAYMENT_STATUSES = ["paid", "partially_refunded", "refunded"] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

/** 환불 요청 상태 (PAY-10, PAY-11) */
export const REFUND_REQUEST_STATUSES = ["requested", "processed"] as const;
export type RefundRequestStatus = (typeof REFUND_REQUEST_STATUSES)[number];

/** 회차 종류: 정기(고정 일정에서 생김), 일회권, 보강 (SCH-01, SCH-02, SCH-08). DB enum `lesson_sessions_kind` */
export const LESSON_SESSION_KINDS = ["regular", "single", "makeup"] as const;
export type LessonSessionKind = (typeof LESSON_SESSION_KINDS)[number];

/** 수업 방식. 1단계는 offline만 쓴다(erd 9장, online은 2단계 대비). DB enum `lesson_sessions_mode` */
export const LESSON_SESSION_MODES = ["offline", "online"] as const;
export type LessonSessionMode = (typeof LESSON_SESSION_MODES)[number];

/** 회차 상태 (SCH-06). DB enum `lesson_sessions_status` */
export const LESSON_SESSION_STATUSES = ["scheduled", "canceled"] as const;
export type LessonSessionStatus = (typeof LESSON_SESSION_STATUSES)[number];

/** 출결 상태 (ATT-01). DB enum `session_attendees_attendance` */
export const ATTENDANCE_STATUSES = ["none", "present", "absent", "pre_canceled", "makeup"] as const;
export type AttendanceStatus = (typeof ATTENDANCE_STATUSES)[number];

/** 사전 취소한 사람 (SCH-05, SCH-06). DB enum `session_attendees_canceled_by` */
export const CANCELED_BY = ["student", "trainer"] as const;
export type CanceledBy = (typeof CANCELED_BY)[number];

export const BUSINESS_TYPES = ["individual", "sole_proprietor", "corporation"] as const;
export type BusinessType = (typeof BUSINESS_TYPES)[number];

/** 영상 용도 (HW-04, HW-06, TRN-07). DB enum `videos_purpose` */
export const VIDEO_PURPOSES = ["profile", "example", "practice"] as const;
export type VideoPurpose = (typeof VIDEO_PURPOSES)[number];

/** 영상 업로드 상태 (HW-09). DB enum `videos_upload_status`. 서버(업로드 완료 처리)가 바꾼다 */
export const VIDEO_UPLOAD_STATUSES = ["uploading", "ready", "failed"] as const;
export type VideoUploadStatus = (typeof VIDEO_UPLOAD_STATUSES)[number];

/** 영상 공개 범위 (HW-12). DB enum `videos_visibility`. 1단계는 private만(erd 9장) */
export const VIDEO_VISIBILITIES = ["private"] as const;
export type VideoVisibility = (typeof VIDEO_VISIBILITIES)[number];

/** 영상 최대 길이(초) (HW-08, TRN-07: 5분). DB 제약 `videos_duration_sec_check`와 같다 */
export const MAX_VIDEO_DURATION_SEC = 300;

/** 채팅방 종류: 단체 채팅방(트레이너당 하나), 1:1 대화 (CHAT-01, DM-01). DB enum `chat_rooms_type` */
export const CHAT_ROOM_TYPES = ["group", "direct"] as const;
export type ChatRoomType = (typeof CHAT_ROOM_TYPES)[number];

/** 채팅방 참여 역할. 단체 채팅방의 트레이너만 admin (CHAT-06). DB enum `chat_members_member_role` */
export const CHAT_MEMBER_ROLES = ["admin", "member"] as const;
export type ChatMemberRole = (typeof CHAT_MEMBER_ROLES)[number];

/** 채팅방을 나간 이유: 스스로, 내보내짐, 수강권 종료 (CHAT-03, CHAT-06). DB enum `chat_members_left_reason` */
export const CHAT_MEMBER_LEFT_REASONS = ["self", "kicked", "ticket_ended"] as const;
export type ChatMemberLeftReason = (typeof CHAT_MEMBER_LEFT_REASONS)[number];

/** 메시지 종류: 텍스트·사진만 (CHAT-05, DM-04). DB enum `messages_kind` */
export const MESSAGE_KINDS = ["text", "image"] as const;
export type MessageKind = (typeof MESSAGE_KINDS)[number];

/** 신고 대상 (CHAT-07, DM-05, REV-05). DB enum `reports_target_type` */
export const REPORT_TARGET_TYPES = ["message", "review", "user"] as const;
export type ReportTargetType = (typeof REPORT_TARGET_TYPES)[number];

/** 신고 처리 상태 (ADM-04). DB enum `reports_status` */
export const REPORT_STATUSES = ["open", "resolved"] as const;
export type ReportStatus = (typeof REPORT_STATUSES)[number];

/** 푸시 기기 플랫폼 (NOTI-01). DB enum `push_tokens_platform` */
export const PUSH_TOKEN_PLATFORMS = ["ios", "android"] as const;
export type PushTokenPlatform = (typeof PUSH_TOKEN_PLATFORMS)[number];

/**
 * 알림 종류 (NOTI-02, erd 8장 "값 목록은 packages/shared에 둔다"). DB 컬럼 notifications.type은 text다.
 * feedback_added(2026-11-30 결정 5), ticket_one_left(PAY-07, 2026-12-09 결정, #73),
 * schedule_set·schedule_changed(PAY-05, SCH-04, 2026-12-11 결정 #82),
 * homework_created(HW-01, HW-03, 2026-12-11 결정 #85 (1)), attendance_unchecked(ATT-04, 2026-12-21 결정 #149).
 * 파일럿은 이 여섯 개뿐이다. payload는 NotificationPayloads를 따른다.
 * 채팅 푸시 종류(CHAT_PUSH_TYPE, notification.ts)는 알림 행 종류가 아니다.
 */
export const NOTIFICATION_TYPES = [
  "homework_created",
  "feedback_added",
  "ticket_one_left",
  "schedule_set",
  "schedule_changed",
  "attendance_unchecked",
] as const;
export type NotificationType = (typeof NOTIFICATION_TYPES)[number];

/** 알림 종류별 payload 모양 (erd 8장) */
export interface NotificationPayloads {
  /** 숙제 등록(학생). homework_targets insert 뒤 DB 트리거가 대상 학생마다 만든다 (HW-01, HW-03, #85) */
  homework_created: { homework_id: string };
  feedback_added: { submission_id: string };
  /** 수강권 1회 남음(학생). 출결 체크 서버 함수가 만든다 (PAY-07) */
  ticket_one_left: { ticket_id: string };
  /** 트레이너가 첫 고정 일정을 입력함(파일럿 발급 포함, 학생). set-fixed-schedule이 만든다 (PAY-05, PLT-03) */
  schedule_set: { ticket_id: string };
  /** 고정 일정이 바뀜(학생). set-fixed-schedule이 만든다 (SCH-04) */
  schedule_changed: { ticket_id: string };
  /** 출결 미체크(트레이너). 예약 작업이 부르는 scheduled-pushes가 회차마다 하나 만든다 (ATT-04, #149) */
  attendance_unchecked: { session_id: string };
}
