import type { TicketType } from "./domain.ts";

/**
 * 트레이너 찾기 규칙 (S-20, MKT-02, MKT-04).
 * 입력 필드 이름은 docs/erd.md의 컬럼 이름(lesson_products, trainer_profiles, reviews)을 그대로 쓴다.
 */

/** 1회당 가격을 정하는 데 쓰는 상품 칸 */
export interface PricedProduct {
  ticket_type: TicketType;
  price: number;
  session_count: number;
}

/** 판매 중 여부까지 있는 상품 칸 */
export interface ListedProduct extends PricedProduct {
  active: boolean;
}

/**
 * 1회당 가격 (MKT-02, 이슈 #63 용어).
 * 정기권은 price ÷ session_count(반올림·버림 없이 나눈 정확한 값), 일회권은 price.
 * 화면에 보일 때만 원 미만을 버린다(displayWon, 2026-11-30 결정 6).
 */
export function perSessionPrice(product: PricedProduct): number {
  return product.ticket_type === "regular" ? product.price / product.session_count : product.price;
}

/**
 * 트레이너의 가장 싼 1회당 가격 (MKT-02).
 * 판매 중(active) 상품(1:1·그룹 모두) 중 최솟값이고, 판매 중 상품이 없으면 null.
 */
export function cheapestPerSessionPrice(products: readonly ListedProduct[]): number | null {
  let cheapest: number | null = null;
  for (const product of products) {
    if (!product.active) continue;
    const value = perSessionPrice(product);
    if (cheapest === null || value < cheapest) cheapest = value;
  }
  return cheapest;
}

/**
 * 표시용 원 단위: 원 미만 버림 (2026-11-30 결정 6). 결제·정산 금액이 아니다.
 * 구간·정렬은 버리기 전 정확한 값으로 정한다.
 */
export function displayWon(value: number): number {
  return Math.floor(value);
}

/**
 * 가격대 구간 (MKT-02, 2026-11-22 결정, design S-20 가격대 시트 문구).
 * 아래 값(min)은 포함하고 위 값(max)은 뺀다. null은 그쪽 끝이 열려 있다는 뜻이다.
 * "전체"(key all)는 상품이 없는 트레이너(null)도 포함한다.
 */
export const PRICE_BANDS = [
  { key: "all", label: "전체", min: null, max: null },
  { key: "under_30000", label: "3만 원 미만", min: null, max: 30_000 },
  { key: "30000_50000", label: "3만~5만 원", min: 30_000, max: 50_000 },
  { key: "50000_70000", label: "5만~7만 원", min: 50_000, max: 70_000 },
  { key: "70000_over", label: "7만 원 이상", min: 70_000, max: null },
] as const satisfies readonly {
  key: string;
  label: string;
  min: number | null;
  max: number | null;
}[];
export type PriceBand = (typeof PRICE_BANDS)[number];

/**
 * 가장 싼 1회당 가격(정확한 값)이 구간에 드는지 (MKT-02, 2026-11-22 결정).
 * 상품이 없는 트레이너(null)는 "전체"에서만 나온다.
 */
export function matchesPriceBand(
  cheapest: number | null,
  band: { key: string; min: number | null; max: number | null },
): boolean {
  if (band.key === "all") return true;
  if (cheapest === null) return false;
  if (band.min !== null && cheapest < band.min) return false;
  if (band.max !== null && cheapest >= band.max) return false;
  return true;
}

/** 목록 정렬 (MKT-04, design S-20 정렬 시트). 맨 앞이 기본(후기 많은 순) */
export const TRAINER_SORTS = [
  { key: "review_count", label: "후기 많은 순" },
  { key: "price", label: "가격 낮은 순" },
  { key: "recent", label: "최근 가입순" },
] as const;
export type TrainerSort = (typeof TRAINER_SORTS)[number];

/** 정렬에 쓰는 트레이너 칸 (trainer_profiles + 그 트레이너의 lesson_products·reviews) */
export interface TrainerForSort {
  user_id: string;
  approved_at: string | null;
  lesson_products: readonly ListedProduct[];
  reviews: readonly { hidden: boolean }[];
}

/**
 * 후기 수 (MKT-03, MKT-04): 가리지 않은 후기(hidden = false)만 센다(2026-11-30 결정 3).
 */
export function visibleReviewCount(reviews: readonly { hidden: boolean }[]): number {
  return reviews.filter((review) => !review.hidden).length;
}

function approvedTime(trainer: TrainerForSort): number {
  if (!trainer.approved_at) return Number.NEGATIVE_INFINITY;
  return new Date(trainer.approved_at).getTime();
}

/**
 * 트레이너 목록 정렬 (MKT-04). 입력을 바꾸지 않고 새 배열을 돌려준다.
 * - 후기 많은 순: 가리지 않은 후기 수 내림차순
 * - 가격 낮은 순: 가장 싼 1회당 가격(정확한 값) 오름차순, 값 없음은 맨 뒤
 * - 최근 가입순: trainer_profiles.approved_at 내림차순(2026-11-30 결정 2)
 * 동률은 모두 최근 가입순(approved_at 내림차순)으로 정한다(같은 결정 2).
 */
export function sortTrainers<T extends TrainerForSort>(
  trainers: readonly T[],
  sort: { key: string },
): T[] {
  const keyed = trainers.map((trainer) => ({
    trainer,
    reviews: visibleReviewCount(trainer.reviews),
    price: cheapestPerSessionPrice(trainer.lesson_products),
    approved: approvedTime(trainer),
  }));
  const byRecent = (a: (typeof keyed)[number], b: (typeof keyed)[number]) =>
    b.approved === a.approved ? 0 : b.approved > a.approved ? 1 : -1;
  keyed.sort((a, b) => {
    if (sort.key === "review_count") {
      if (a.reviews !== b.reviews) return b.reviews - a.reviews;
    } else if (sort.key === "price") {
      if (a.price !== b.price) {
        if (a.price === null) return 1;
        if (b.price === null) return -1;
        return a.price - b.price;
      }
    }
    return byRecent(a, b);
  });
  return keyed.map((k) => k.trainer);
}
