import { useLocalSearchParams } from "expo-router";
import { AttendanceCheckScreen } from "../../../../src/screens/trainer/AttendanceCheckScreen";

// T-13 출결 체크. id = 출결을 기록할 lesson_sessions.id
export default function AttendanceCheck() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <AttendanceCheckScreen key={id} sessionId={String(id)} />;
}
