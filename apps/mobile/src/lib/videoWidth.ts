// 숙제 상세(S-14) 예시 영상 카드 너비(#160 HW-02, 원래 #76. design.md VideoThumbnail)
// 1개는 화면 안 너비(창 너비 − 좌우 screenX)를 꽉 채우고, 2개 이상은 300(화면 안 너비보다 넓으면 그 너비)이다.
// 높이는 카드·플레이어 쪽에서 16:9(aspectRatio)로 맞춘다.

/** 2개 이상일 때 가로 스크롤 카드 너비(design.md VideoThumbnail) */
export const EXAMPLE_CARD_WIDTH_MANY = 300;

/**
 * HW-02 예시 영상 카드·인라인 플레이어 너비.
 * @param windowWidth 화면 너비(창 너비. 웹은 한 단 폭 — lib/webColumn useColumnWidth, #194)
 * @param screenX 화면 좌우 여백(theme spacing.screenX)
 * @param count 예시 영상 개수
 */
export function exampleVideoWidth(windowWidth: number, screenX: number, count: number): number {
  const inner = Math.max(0, windowWidth - screenX * 2);
  return count > 1 ? Math.min(EXAMPLE_CARD_WIDTH_MANY, inner) : inner;
}
