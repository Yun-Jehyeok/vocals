// 스켈레톤 300ms 규칙(design 5장)의 기준 시각: 사용자가 누른 때.
// 탭·목록 줄·[다시 시도]를 누르면 그 시각을 적어 두고, 그 뒤 1초 안에 시작한 로딩은 그 시각부터 센다.
// 누른 뒤 화면이 늦게 그려져도(느린 기기) 기다린 시간을 사용자 기준으로 맞춘다.

const MAX_AGE_MS = 1000;
let pressedAt: number | null = null;

/** 사용자가 화면 이동·다시 불러오기를 일으키는 것을 눌렀다 */
export function markUserRequest() {
  pressedAt = Date.now();
}

/** 지금 시작하는 로딩의 기준 시각: 1초 안에 누른 적이 있으면 그때, 없으면 지금 */
export function loadingStart(): number {
  const now = Date.now();
  if (pressedAt !== null && now - pressedAt >= 0 && now - pressedAt <= MAX_AGE_MS) {
    return pressedAt;
  }
  return now;
}

/** 기준 시각부터 지난 시간(ms) */
export function elapsedSince(since: number): number {
  return Date.now() - since;
}
