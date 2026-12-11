// 누른 푸시로 화면 열기(#85, NOTI-02, CHAT-08, DM-06). 학생·트레이너 화면 틀 안에 둔다.
// 알림 푸시는 C-06 줄을 누른 것과 같고, 채팅 푸시는 그 방(학생 /chat/<id>, 트레이너 /coach-chat/<id>)으로 간다.
import type { Href } from "expo-router";
import { useRouter } from "expo-router";
import { usePushResponses } from "./usePush";
import { useOpenStudentNotification, useOpenTrainerNotification } from "./useOpenNotification";

export function StudentPushResponses() {
  const router = useRouter();
  const open = useOpenStudentNotification();
  usePushResponses((target) => {
    if (target.kind === "chat") router.push(`/chat/${target.roomId}` as Href);
    else void open(target);
  });
  return null;
}

export function TrainerPushResponses() {
  const router = useRouter();
  const open = useOpenTrainerNotification();
  usePushResponses((target) => {
    if (target.kind === "chat") router.push(`/coach-chat/${target.roomId}` as Href);
    else void open(target);
  });
  return null;
}
