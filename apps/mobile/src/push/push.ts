// 푸시 알림의 기기 쪽 동작(#85, NOTI-01, CHAT-08, DM-06, docs/tech-stack.md 3.6, docs/erd.md 8장, 팀장 결정 2026-12-11 #85).
// - 알림 권한: 로그인 뒤 역할 홈(S-04·T-06)에 처음 들어갈 때 한 번만 묻는다(거부해도, 앱을 다시 켜도 다시 묻지 않는다).
// - 기기 토큰: 권한이 있고 로그인했으면 앱을 켤 때마다(그리고 권한을 받은 직후) register-push-token으로 등록한다.
//   EAS 프로젝트 ID가 없거나 토큰을 받을 수 없으면(Expo Go·시뮬레이터) 조용히 건너뛴다.
// - 로그아웃 직전 unregister-push-token(실패해도 로그아웃은 한다).
// - 앱을 쓰는 중 온 푸시는 보이되, 지금 열어 둔 채팅방의 채팅 푸시만 보이지 않는다.
// - 숙제 등록(T-15)·피드백 코멘트(T-18)가 성공하면 send-pending-pushes를 부른다(실패해도 원래 작업은 성공).
// 토큰·사용자 id·알림 내용은 로그에 남기지 않는다(CLAUDE.md 보안). 실패는 모두 조용히 넘긴다.
import AsyncStorage from "@react-native-async-storage/async-storage";
import type { SupabaseClient } from "@supabase/supabase-js";
import * as Device from "expo-device";
import * as Notifications from "expo-notifications";
import { Platform } from "react-native";
import { readEasProjectId } from "../config";
import { isOpenChatPush } from "./pushData";

/** 알림 권한을 한 번 물었는지(기기에 남긴다. 값은 "1") */
const PERMISSION_ASKED_KEY = "vocals.push.permission-asked";

/** 로그아웃 전 해제를 기다리는 시간. 넘으면 해제 없이 로그아웃한다 */
const UNREGISTER_TIMEOUT_MS = 5_000;

/** 이 실행에서 받은 기기 토큰 */
let deviceToken: string | null = null;
/** 이 실행에서 토큰을 등록한 사용자(같은 사용자로 두 번 등록하지 않는다) */
let registeredUser: string | null = null;
/** 이 실행에서 권한 묻기를 시작했는지 */
let askStarted = false;

function pushPlatform(): "ios" | "android" | null {
  return Platform.OS === "ios" || Platform.OS === "android" ? Platform.OS : null;
}

async function permissionGranted(): Promise<boolean> {
  try {
    const { status } = await Notifications.getPermissionsAsync();
    return status === "granted";
  } catch {
    return false;
  }
}

/**
 * 안드로이드 알림 채널. 채널이 있어야 푸시가 보이고, 안드로이드 13부터는 채널이 있어야 권한 창이 뜬다.
 * 실패해도 넘어간다.
 */
async function ensureAndroidChannel(): Promise<void> {
  if (Platform.OS !== "android") return;
  try {
    await Notifications.setNotificationChannelAsync("default", {
      name: "알림",
      importance: Notifications.AndroidImportance.HIGH,
    });
  } catch {
    // 채널을 못 만들어도 앱은 그대로 쓴다
  }
}

/** Expo 푸시 토큰. 받을 수 없으면 null(오류를 보이지 않는다) */
async function readDeviceToken(): Promise<string | null> {
  if (deviceToken) return deviceToken;
  const projectId = readEasProjectId();
  const platform = pushPlatform();
  if (!projectId || !platform || !Device.isDevice) return null;
  await ensureAndroidChannel();
  try {
    const { data } = await Notifications.getExpoPushTokenAsync({ projectId });
    deviceToken = typeof data === "string" && data.length > 0 ? data : null;
  } catch {
    return null;
  }
  return deviceToken;
}

/** 이 기기 토큰을 등록한다(NOTI-01). 실패해도 조용히 넘긴다 */
async function registerDeviceToken(client: SupabaseClient, userId: string): Promise<void> {
  if (registeredUser === userId) return;
  const token = await readDeviceToken();
  const platform = pushPlatform();
  if (!token || !platform || registeredUser === userId) return;
  registeredUser = userId;
  try {
    await client.functions.invoke("register-push-token", { body: { token, platform } });
  } catch {
    // 등록 실패는 화면에 보이지 않는다(다음에 앱을 켤 때 다시 등록한다)
  }
}

/** 앱을 켰을 때(로그인한 채) 권한이 이미 있으면 등록한다 */
export async function registerIfPermitted(client: SupabaseClient, userId: string): Promise<void> {
  if (await permissionGranted()) await registerDeviceToken(client, userId);
}

/**
 * 역할 홈(S-04·T-06)을 처음 그린 뒤 부른다. 이 기기에서 아직 묻지 않았고 권한이 없으면 한 번 묻고,
 * 허용되면 등록한다. 거부해도 다시 묻지 않는다(design.md “알림 권한 창”).
 */
export function askPermissionOnce(client: SupabaseClient, userId: string): void {
  if (askStarted || !pushPlatform()) return;
  askStarted = true;
  void (async () => {
    try {
      if (await AsyncStorage.getItem(PERMISSION_ASKED_KEY)) return;
      if (await permissionGranted()) return;
      await AsyncStorage.setItem(PERMISSION_ASKED_KEY, "1");
      await ensureAndroidChannel();
      const { status } = await Notifications.requestPermissionsAsync();
      if (status === "granted") await registerDeviceToken(client, userId);
    } catch {
      // 권한을 묻지 못해도 앱은 그대로 쓴다
    }
  })();
}

/**
 * 로그아웃 직전에 이 기기 토큰을 해제한다(NOTI-01). 토큰을 받을 수 없으면 건너뛰고,
 * 실패하거나 오래 걸려도 돌아온다(로그아웃은 그대로 한다).
 */
export async function unregisterBeforeSignOut(client: SupabaseClient): Promise<void> {
  registeredUser = null;
  try {
    const token = deviceToken ?? ((await permissionGranted()) ? await readDeviceToken() : null);
    if (!token) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    await Promise.race([
      Promise.resolve()
        .then(() => client.functions.invoke("unregister-push-token", { body: { token } }))
        .catch(() => undefined),
      new Promise((resolve) => {
        timer = setTimeout(resolve, UNREGISTER_TIMEOUT_MS);
      }),
    ]);
    if (timer) clearTimeout(timer);
  } catch {
    // 해제하지 못해도 로그아웃한다
  }
}

/**
 * 숙제 등록·피드백 코멘트가 저장된 뒤 푸시를 보내 달라고 한다(HW-01, HW-10, NOTI-01).
 * 기다리지 않고, 실패해도 원래 작업은 성공 그대로다(“못했” 안내 없음).
 */
export function requestPendingPushes(client: SupabaseClient): void {
  void Promise.resolve()
    .then(() => client.functions.invoke("send-pending-pushes", { body: {} }))
    .catch(() => undefined);
}

/**
 * 앱을 쓰는 중 온 푸시를 어떻게 보일지(CHAT-08, DM-06): 지금 열어 둔 채팅방의 채팅 푸시만 숨기고 나머지는 보인다.
 * 앱을 켤 때 한 번 건다.
 */
export function installForegroundHandler(): void {
  try {
    Notifications.setNotificationHandler({
      handleNotification: async (notification) => {
        const show = !isOpenChatPush(notification?.request?.content?.data);
        return {
          shouldShowBanner: show,
          shouldShowList: show,
          shouldPlaySound: show,
          shouldSetBadge: false,
        };
      },
    });
  } catch {
    // 알림 모듈이 없는 환경(웹 등)에서는 걸지 않는다
  }
}
