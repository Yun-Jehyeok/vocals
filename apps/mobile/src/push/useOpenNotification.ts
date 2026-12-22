// 알림을 열기(#85, NOTI-02, docs/screens.md C-06, design.md C-06 “볼 수 없는 알림”).
// C-06 줄 누르기와 알림 푸시 누르기가 같은 동작을 한다:
// 읽지 않은 알림이면 read_at을 채우고 → homework_created는 S-14, feedback_added는 S-16,
// ticket_one_left·schedule_set·schedule_changed는 payload.ticket_id의 S-07(#180 결정 T1). 갈 곳을 볼 수 없거나(RLS로 0행)
// 모르는 type·payload면 이동하지 않고 “볼 수 없는 알림이에요”. 이때도 읽음 표시는 한다.
// 트레이너(#149, ATT-04): attendance_unchecked는 T-12(/session/<session_id>). 그 밖의 종류는 읽음 표시 뒤 “볼 수 없는 알림이에요”.
// 학생에게 attendance_unchecked(트레이너 알림)는 앱만 연다: 읽음 표시·이동·안내 모두 없다.
import { notificationDestination } from "@vocals/shared";
import type { Href } from "expo-router";
import { useRouter } from "expo-router";
import { useCallback } from "react";
import { Alert } from "react-native";
import { useStudent, useTrainer } from "../account/AccountProvider";
import { useAuth } from "../auth/AuthProvider";
import { destinationViewable, markNotificationRead } from "../data/notifications";
import { useStudentData } from "../navigation/StudentShell";
import { ticketPath } from "../screens/tickets/paths";

export const NOT_VIEWABLE_TITLE = "볼 수 없는 알림이에요";

export function showNotViewable() {
  Alert.alert(NOT_VIEWABLE_TITLE, "삭제됐거나 지금은 볼 수 없는 내용이에요.", [{ text: "확인" }]);
}

export interface OpenableNotification {
  id: string;
  type: string;
  payload: unknown;
  /** 모르면(푸시) undefined: 읽지 않은 것일 때만 채운다 */
  read_at?: string | null;
}

/** 읽음 표시만 한다(트레이너가 받은 알림 푸시 등). 실패는 조용히 넘긴다. 바꾸려 했으면 true */
async function markRead(
  client: ReturnType<typeof useAuth>["client"],
  userId: string | null,
  n: OpenableNotification,
): Promise<boolean> {
  if (!client || !userId || n.read_at) return false;
  try {
    await markNotificationRead(client, userId, n.id);
  } catch {
    // 읽음 표시를 못 해도 이동은 한다
  }
  return true;
}

/** 트레이너만 받는 알림 종류(학생 앱에서는 앱만 연다, #149) */
const TRAINER_ONLY_TYPES: ReadonlySet<string> = new Set(["attendance_unchecked"]);

/** 학생 화면 틀(StudentShell) 안에서 쓴다 */
export function useOpenStudentNotification(): (n: OpenableNotification) => Promise<void> {
  const { client } = useAuth();
  const student = useStudent();
  const studentId = student?.me.id ?? null;
  const router = useRouter();
  const { changed } = useStudentData();
  return useCallback(
    async (n: OpenableNotification) => {
      if (!client || !studentId) return;
      if (TRAINER_ONLY_TYPES.has(n.type)) return;
      // S-04 종 버튼 점·새로 온 피드백을 다시 읽는다
      if (await markRead(client, studentId, n)) changed();
      const destination = notificationDestination(n.type, n.payload);
      if (!destination) {
        showNotViewable();
        return;
      }
      if (destination.screen === "T-12") return;
      let viewable = true;
      try {
        viewable = await destinationViewable(client, destination);
      } catch {
        // 확인하지 못하면 그 화면으로 간다(그 화면이 오류·권한 없음을 보인다)
      }
      if (!viewable) {
        showNotViewable();
        return;
      }
      router.push(
        (destination.screen === "S-14"
          ? `/homework/${destination.homework_id}`
          : destination.screen === "S-07"
            ? ticketPath(destination.ticket_id)
            : `/submission/${destination.submission_id}`) as Href,
      );
    },
    [client, studentId, router, changed],
  );
}

/**
 * 트레이너 화면 틀 안에서 쓴다. 읽음 표시 뒤 attendance_unchecked는 그 회차의 T-12로 간다(ATT-04, #149).
 * 회차를 볼 수 없거나(다른 트레이너의 회차·지워진 회차, RLS로 0행) payload가 틀리거나 다른 종류(C-06은 학생 화면)면
 * 이동하지 않고 “볼 수 없는 알림이에요”.
 */
export function useOpenTrainerNotification(): (n: OpenableNotification) => Promise<void> {
  const { client } = useAuth();
  const trainer = useTrainer();
  const trainerId = trainer?.me.id ?? null;
  const router = useRouter();
  return useCallback(
    async (n: OpenableNotification) => {
      if (!client || !trainerId) return;
      await markRead(client, trainerId, n);
      const destination = notificationDestination(n.type, n.payload);
      if (!destination || destination.screen !== "T-12") {
        showNotViewable();
        return;
      }
      let viewable: boolean;
      try {
        viewable = await destinationViewable(client, destination);
      } catch {
        // 확인하지 못하면 그 화면으로 간다(그 화면이 오류·권한 없음을 보인다)
        viewable = true;
      }
      if (!viewable) {
        showNotViewable();
        return;
      }
      router.push(`/session/${destination.session_id}` as Href);
    },
    [client, trainerId, router],
  );
}
