// 영상 고르기(HW-08, HW-09, design VideoSourcePicker): 새로 촬영(5분이 되면 멈춤) · 갤러리.
// 길이 판정은 packages/shared allowedVideoDurationSec(웹훅과 같은 규칙, 팀장 결정 2026-12-11 #76 (3)).
// expo-image-picker의 asset.duration은 밀리초다.
import { allowedVideoDurationSec, MAX_VIDEO_DURATION_SEC } from "@vocals/shared";
import * as ImagePicker from "expo-image-picker";

export type VideoSource = "camera" | "gallery";

export interface PickedVideo {
  uri: string;
  /** 고른 영상의 길이(초, 반올림). 기기가 알려 주지 않으면 null(서버가 다시 판정한다) */
  durationSec: number | null;
  /** 고른 영상의 가로·세로 픽셀(asset.width·height). 모르면 null → 줄이지 않고 원본(#150, HW-08) */
  width: number | null;
  height: number | null;
}

export type PickResult =
  | { kind: "picked"; video: PickedVideo }
  | { kind: "canceled" }
  /** 5분(또는 1초 미만)을 벗어남. seconds = 고른 영상 길이(반올림) */
  | { kind: "tooLong"; seconds: number }
  /** 카메라 권한이 꺼짐 */
  | { kind: "denied" }
  | { kind: "error" };

export async function pickVideo(source: VideoSource): Promise<PickResult> {
  try {
    if (source === "camera") {
      const permission = await ImagePicker.requestCameraPermissionsAsync();
      if (!permission.granted) return { kind: "denied" };
    }
    const options: ImagePicker.ImagePickerOptions = { mediaTypes: ["videos"], quality: 1 };
    const result =
      source === "camera"
        ? await ImagePicker.launchCameraAsync({
            ...options,
            videoMaxDuration: MAX_VIDEO_DURATION_SEC,
          })
        : await ImagePicker.launchImageLibraryAsync(options);
    if (result.canceled || !result.assets?.[0]) return { kind: "canceled" };
    const asset = result.assets[0];
    let durationSec: number | null = null;
    if (typeof asset.duration === "number") {
      durationSec = allowedVideoDurationSec(asset.duration / 1000);
      if (durationSec === null)
        return { kind: "tooLong", seconds: Math.round(asset.duration / 1000) };
    }
    const size = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v > 0 ? v : null);
    return {
      kind: "picked",
      video: { uri: asset.uri, durationSec, width: size(asset.width), height: size(asset.height) },
    };
  } catch {
    return { kind: "error" };
  }
}

/** "5:12예요" · "6:20이에요" (5분 넘는 영상 안내, design S-15·T-15) */
export function durationIs(text: string): string {
  // 끝 숫자를 읽는 소리에 받침이 있으면 "이에요"(0 영, 1 일, 3 삼, 6 육, 7 칠, 8 팔)
  return /[013678]$/.test(text) ? `${text}이에요` : `${text}예요`;
}
