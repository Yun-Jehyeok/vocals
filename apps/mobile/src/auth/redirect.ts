// 카카오 로그인 뒤 돌아올 주소(#56 결정 5·6, docs/tech-stack.md 3.12, 이슈 #67).
// - Expo Go: exp://<개발 서버>/--/auth/callback (Expo Go는 앱 scheme vocals://를 받지 못한다)
// - 그 밖(스토어 빌드·bare·개발용 빌드): vocals://auth/callback
//
// Expo Go 판별(이슈 #67): expo의 isRunningInExpoGo()(네이티브 모듈 ExpoGo는 Expo Go 앱에만 있다) 또는
// Constants.appOwnership === "expo"(Expo Go가 넣는 값, 그 밖에서는 null). executionEnvironment "storeClient"는
// Expo Go와 개발용 빌드를 함께 뜻하고 기기에 따라 Expo Go에서도 "bare"로 나와(PM 기기) 판별에 쓰지 않는다.
// 그래서 expo-auth-session makeRedirectUri·expo-linking createURL(executionEnvironment로 scheme을 정한다)을 쓰지 않는다.
import { isRunningInExpoGo } from "expo";
import Constants from "expo-constants";
import { getBundleOrigin } from "expo/internal/bundle-origin";
import { APP_SCHEME, AUTH_CALLBACK_PATH } from "../config";

export function isExpoGo(): boolean {
  try {
    if (isRunningInExpoGo()) return true;
  } catch {
    // 네이티브 모듈을 확인하지 못하면 appOwnership만 본다
  }
  return Constants.appOwnership === "expo";
}

/** Expo Go가 번들을 받은 개발 서버(host:port). expo-linking createURL과 같은 출처를 같은 순서로 본다 */
function devServer(): { authority: string; secure: boolean } | null {
  if (Constants.expoGoConfig?.developer) {
    const origin = getBundleOrigin();
    if (origin) {
      const url = new URL(origin);
      return { authority: url.host, secure: url.protocol === "https:" };
    }
  }
  const hostUri = Constants.expoConfig?.hostUri ?? Constants.expoGoConfig?.debuggerHost;
  if (hostUri) return { authority: hostUri.replace(/[/?].*$/, ""), secure: false };
  return null;
}

/** exp(s)://<개발 서버>/--/<path> */
export function expoGoUrl(server: { authority: string; secure: boolean }, path: string): string {
  return `${server.secure ? "exps" : "exp"}://${server.authority}/--/${path.replace(/^\//, "")}`;
}

/** 이 실행 환경에서 로그인 뒤 돌아올 주소 */
export function authRedirectUri(): string {
  if (isExpoGo()) {
    const server = devServer();
    if (server) return expoGoUrl(server, AUTH_CALLBACK_PATH);
  }
  return `${APP_SCHEME}://${AUTH_CALLBACK_PATH}`;
}
