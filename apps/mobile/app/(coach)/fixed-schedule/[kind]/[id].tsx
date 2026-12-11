import { useLocalSearchParams } from "expo-router";
import { ScheduleInputScreen } from "../../../../src/screens/trainer/ScheduleInputScreen";

// T-09 고정 일정 입력·수정·파일럿 수강권 발급(#82).
// kind = "enrollment"(발급 모드, id = enrollments.id) | "ticket"(첫 일정·수정 모드, id = tickets.id)
export default function ScheduleInput() {
  const { kind, id } = useLocalSearchParams<{ kind: string; id: string }>();
  const target = kind === "enrollment" ? "enrollment" : "ticket";
  return <ScheduleInputScreen key={`${target}:${id}`} kind={target} id={String(id)} />;
}
