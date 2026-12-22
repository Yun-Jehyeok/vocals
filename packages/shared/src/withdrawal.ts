/**
 * 탈퇴 규칙 (AUTH-07, AUTH-08, 이슈 #169, docs/erd.md 2장 "탈퇴 처리").
 * 서버 함수 delete-account(저장 값)와 앱 C-08(삭제 예정일 안내)이 같은 함수를 쓴다.
 */

/**
 * 탈퇴 뒤 보관 기간(개월). AUTH-08. 바꿀 곳은 여기 한 곳이다.
 * #169 P1(PM 답 대기): 답이 없어 추천 A(6개월 그대로)로 둔다.
 */
export const WITHDRAWAL_RETENTION_MONTHS = 6;

const SEOUL_OFFSET_MS = 9 * 60 * 60 * 1000;

/** 그 해·달(0~11, 넘치면 해를 넘긴다)의 마지막 날 */
function lastDayOfMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
}

/**
 * 탈퇴 시각의 삭제 예정일(user_account_records.purge_after, 올린 영상 purge_after의 상한). AUTH-08.
 * Asia/Seoul 달력으로 WITHDRAWAL_RETENTION_MONTHS개월 뒤 같은 날·같은 시각(밀리초까지).
 * 그 달에 그 날이 없으면 그 달 마지막 날(8월 31일 → 2월 28일·29일).
 * 한국은 일광 절약 시간이 없어 UTC+9로 고정해 계산한다(time.ts·practicePurgeAfter와 같다).
 * 넣은 Date는 바꾸지 않는다.
 */
export function withdrawalPurgeAfter(withdrawnAt: string | Date): Date {
  const seoul = new Date(new Date(withdrawnAt).getTime() + SEOUL_OFFSET_MS);
  const monthIndex = seoul.getUTCMonth() + WITHDRAWAL_RETENTION_MONTHS;
  const year = seoul.getUTCFullYear() + Math.floor(monthIndex / 12);
  const month = monthIndex % 12;
  const day = Math.min(seoul.getUTCDate(), lastDayOfMonth(year, month));
  return new Date(
    Date.UTC(
      year,
      month,
      day,
      seoul.getUTCHours(),
      seoul.getUTCMinutes(),
      seoul.getUTCSeconds(),
      seoul.getUTCMilliseconds(),
    ) - SEOUL_OFFSET_MS,
  );
}

/**
 * 삭제 예고 알림(videos.purge_notified_at) 뒤 Mux 자산을 지우기까지 기다리는 날 수. HW-14, AUTH-08.
 * 이슈 #172 결정 D3(추천 A): 예고 기록이 있고 예고 시각 + 이 날 수가 지난 영상만 삭제 배치(purge-expired)가 지운다.
 * 예고 기록이 없는 수강권 종료 영상은 지우지 않는다(docs/erd.md 5장 "보관 기한"). 바꿀 곳은 여기 한 곳이다.
 */
export const PURGE_NOTICE_WAIT_DAYS = 30;
