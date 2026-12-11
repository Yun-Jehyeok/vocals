// 푸시 알림 훅(#85, NOTI-01, NOTI-02, CHAT-08, DM-06).
// PushSetup: 앱 맨 위(루트 레이아웃)에 둔다. 앱을 쓰는 중 온 푸시 보이기 규칙을 걸고, 로그인한 채 권한이 있으면 토큰을 등록한다.
// useAskPushPermission: 역할 홈(S-04·T-06)이 처음 그려진 뒤(로딩이 끝난 뒤) 한 번 권한을 묻는다.
// usePushResponses: 학생·트레이너 화면 틀(로그인한 역할 화면)에서 누른 푸시를 받는다. 로그아웃 상태에는 이 틀이 없어 아무 데도 가지 않는다.
import * as Notifications from "expo-notifications";
import { useEffect, useRef } from "react";
import { useAuth } from "../auth/AuthProvider";
import { askPermissionOnce, installForegroundHandler, registerIfPermitted } from "./push";
import type { PushTarget } from "./pushData";
import { parsePushData } from "./pushData";

export function PushSetup() {
  const { client, state } = useAuth();
  const userId = state.status === "signedIn" ? state.userId : null;
  useEffect(() => {
    installForegroundHandler();
  }, []);
  useEffect(() => {
    if (client && userId) void registerIfPermitted(client, userId);
  }, [client, userId]);
  return null;
}

/** ready가 처음 true가 되면 알림 권한을 (이 기기에서 한 번만) 묻는다 */
export function useAskPushPermission(ready: boolean) {
  const { client, state } = useAuth();
  const userId = state.status === "signedIn" ? state.userId : null;
  useEffect(() => {
    if (ready && client && userId) askPermissionOnce(client, userId);
  }, [ready, client, userId]);
}

/** 이 실행에서 처리한 푸시(같은 푸시를 두 번 열지 않는다) */
const handled = new Set<string>();

/**
 * 누른 푸시를 받는다: 앱이 켜져 있을 때 누른 것과, 누른 푸시로 앱이 켜진 것(마지막 응답).
 * data가 알 수 없는 모양이면 아무것도 하지 않는다.
 */
export function usePushResponses(onOpen: (target: PushTarget) => void) {
  const onOpenRef = useRef(onOpen);
  useEffect(() => {
    onOpenRef.current = onOpen;
  });
  useEffect(() => {
    let active = true;
    const handle = (response: Notifications.NotificationResponse | null) => {
      const request = response?.notification?.request;
      if (!active || !request) return;
      if (typeof request.identifier === "string") {
        if (handled.has(request.identifier)) return;
        handled.add(request.identifier);
      }
      void Promise.resolve()
        .then(() => Notifications.clearLastNotificationResponseAsync())
        .catch(() => undefined);
      const target = parsePushData(request.content?.data);
      if (target) onOpenRef.current(target);
    };
    let subscription: { remove?: unknown } | null = null;
    try {
      subscription = Notifications.addNotificationResponseReceivedListener(handle);
    } catch {
      // 알림 모듈이 없는 환경(웹 등)
      subscription = null;
    }
    void (async () => {
      try {
        handle(await Notifications.getLastNotificationResponseAsync());
      } catch {
        // 마지막 응답을 읽지 못하면 넘어간다
      }
    })();
    return () => {
      active = false;
      try {
        if (typeof subscription?.remove === "function") subscription.remove();
      } catch {
        // 이미 풀린 구독
      }
    };
  }, []);
}
