// 화면 데이터 불러오기 상태(design 5장): 로딩 · 내용 · 오류. 다시 시도, 당겨서 새로고침.
// 오류 메시지·코드는 상태에 두지 않는다(화면에 보이지 않고 로그에도 남기지 않는다).
import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from "react";
import { elapsedSince, loadingStart, markUserRequest } from "./loadingClock";

export type LoadState<T> =
  { status: "loading"; since: number } | { status: "error" } | { status: "ready"; data: T };

type Resolved<T> = Exclude<LoadState<T>, { status: "loading" }>;

export interface Loader<T> {
  state: LoadState<T>;
  /** 처음부터 다시(로딩 상태로). [다시 시도] */
  reload: () => void;
  /** 내용을 둔 채 다시 읽는다(당겨서 새로고침) */
  refresh: () => Promise<void>;
  refreshing: boolean;
}

/**
 * key(불러올 대상, 예: 트레이너 id)가 바뀌거나 reload하면 새 요청이 되고, 결과가 그 요청 것이 아니면 로딩이다.
 * 요청마다 로딩 기준 시각(since, 스켈레톤 300ms 규칙)을 둔다.
 */
export function useLoader<T>(load: () => Promise<T>, key: string): Loader<T> {
  const [attempt, setAttempt] = useState(0);
  // attempt·key가 바뀔 때마다 새 요청(객체 정체성)이 된다
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const request = useMemo(() => ({ since: loadingStart() }), [attempt, key]);
  const [result, setResult] = useState<{ request: object; value: Resolved<T> } | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const loadRef = useRef(load);
  const latestRequest = useRef(request);
  useEffect(() => {
    loadRef.current = load;
    latestRequest.current = request;
  });

  const settle = useCallback(async (target: object, isCurrent: () => boolean) => {
    let value: Resolved<T>;
    try {
      value = { status: "ready", data: await loadRef.current() };
    } catch {
      value = { status: "error" };
    }
    if (isCurrent()) setResult({ request: target, value });
  }, []);

  useEffect(() => {
    let active = true;
    void settle(request, () => active);
    return () => {
      active = false;
    };
  }, [request, settle]);

  const reload = useCallback(() => {
    markUserRequest();
    setAttempt((n) => n + 1);
  }, []);

  const refresh = useCallback(async () => {
    setRefreshing(true);
    const target = latestRequest.current;
    try {
      await settle(target, () => latestRequest.current === target);
    } finally {
      setRefreshing(false);
    }
  }, [settle]);

  const state: LoadState<T> =
    result && result.request === request
      ? result.value
      : { status: "loading", since: request.since };
  return { state, reload, refresh, refreshing };
}

/**
 * 로딩이 시작(사용자가 누른 때)부터 300ms보다 길어졌을 때만 true
 * (design 5장: 300ms 안의 로딩에는 스켈레톤을 보여 주지 않는다)
 */
export function useSkeleton(state: LoadState<unknown>, ms = 300): boolean {
  const since = state.status === "loading" ? state.since : null;
  const [, rerender] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    if (since === null) return;
    const remaining = ms - elapsedSince(since);
    if (remaining <= 0) return;
    const timer = setTimeout(rerender, remaining);
    return () => clearTimeout(timer);
  }, [since, ms]);
  return since !== null && elapsedSince(since) >= ms;
}

/**
 * supabase-js 결과에서 data를 꺼낸다. error면 던진다(메시지는 화면에 쓰지 않는다).
 * 스키마 타입을 생성하지 않아 관계 포함 결과의 모양은 부르는 쪽이 정한다.
 */
export function must(result: { data: unknown; error: unknown }): unknown {
  if (result.error) throw new Error("query failed");
  return result.data;
}
