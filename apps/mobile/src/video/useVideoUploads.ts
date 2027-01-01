// 화면에 붙인 영상 목록과 올리기 상태(S-15 1개, T-15 최대 3개). 화면을 떠나면 올리기·상태 읽기를 멈춘다.
// 보관함에서 고른 영상(T-16)은 이미 ready라 올리지 않고 바로 "준비됐어요"로 붙는다.
import type { SupabaseClient } from "@supabase/supabase-js";
import { useCallback, useEffect, useRef, useState } from "react";
import type { PickedVideo } from "./pick";
import type { CancelToken, UploadPhase, UploadRequest } from "./upload";
import { runVideoUpload } from "./upload";

export type AttachSource = "camera" | "gallery" | "library";

export interface AttachedVideo {
  key: string;
  source: AttachSource;
  /** videos.id. 업로드 주소를 받기 전에는 null */
  videoId: string | null;
  durationSec: number | null;
  phase: UploadPhase;
}

/** 줄이는 중(#150)·올리는 중·다시 연결하는 중·영상 준비 중(나가면 확인을 받는다) */
export function isInProgress(video: AttachedVideo): boolean {
  return (
    video.phase.kind === "compressing" ||
    video.phase.kind === "uploading" ||
    video.phase.kind === "reconnecting" ||
    video.phase.kind === "processing"
  );
}

let keySeq = 0;

export function useVideoUploads(client: SupabaseClient | null) {
  const [videos, setVideos] = useState<AttachedVideo[]>([]);
  const tokens = useRef(new Map<string, CancelToken>());

  useEffect(() => {
    const map = tokens.current;
    return () => {
      for (const token of map.values()) token.cancelled = true;
      map.clear();
    };
  }, []);

  const patch = useCallback((key: string, change: Partial<AttachedVideo>) => {
    setVideos((list) => list.map((v) => (v.key === key ? { ...v, ...change } : v)));
  }, []);

  /** 고른 영상을 붙이고 올리기 시작 */
  const upload = useCallback(
    (picked: PickedVideo, source: "camera" | "gallery", request: UploadRequest) => {
      if (!client) return;
      const key = `v${++keySeq}`;
      const token: CancelToken = { cancelled: false };
      tokens.current.set(key, token);
      setVideos((list) => [
        ...list,
        {
          key,
          source,
          videoId: null,
          durationSec: picked.durationSec,
          phase: { kind: "uploading", percent: 0 },
        },
      ]);
      void runVideoUpload({
        client,
        request,
        uri: picked.uri,
        width: picked.width,
        height: picked.height,
        file: picked.file ?? null,
        token,
        onCreated: (videoId) => patch(key, { videoId }),
        onPhase: (phase) =>
          patch(
            key,
            phase.kind === "ready" && phase.durationSec !== null
              ? { phase, durationSec: phase.durationSec }
              : { phase },
          ),
      }).finally(() => tokens.current.delete(key));
    },
    [client, patch],
  );

  /** 보관함에서 고른 ready 영상 붙이기 */
  const attachReady = useCallback((videoId: string, durationSec: number | null) => {
    const key = `v${++keySeq}`;
    setVideos((list) => [
      ...list,
      { key, source: "library", videoId, durationSec, phase: { kind: "ready", durationSec } },
    ]);
  }, []);

  /** 빼기(올리는 중이면 멈춘다) */
  const remove = useCallback((key: string) => {
    const token = tokens.current.get(key);
    if (token) token.cancelled = true;
    tokens.current.delete(key);
    setVideos((list) => list.filter((v) => v.key !== key));
  }, []);

  const clear = useCallback(() => {
    for (const token of tokens.current.values()) token.cancelled = true;
    tokens.current.clear();
    setVideos([]);
  }, []);

  return { videos, upload, attachReady, remove, clear };
}
