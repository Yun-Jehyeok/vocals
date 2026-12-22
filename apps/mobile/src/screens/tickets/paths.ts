// 학생 수강권 화면 주소(#180): S-06 수강권 목록 /tickets, S-07 수강권 상세 /tickets/<tickets.id>.
// 라우트 파일은 app/(student)/tickets/index.tsx·[id].tsx.

/** S-06 수강권 목록(S-19 [수강권]에서 push) */
export const TICKETS_PATH = "/tickets";

/** S-07 수강권 상세 */
export function ticketPath(ticketId: string): string {
  return `/tickets/${ticketId}`;
}
