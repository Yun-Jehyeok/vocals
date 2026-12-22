import { useLocalSearchParams } from "expo-router";
import { StudentLessonScreen } from "../../../src/screens/StudentLessonScreen";

// S-11 레슨 회차 상세(학생, #179). id = lesson_sessions.id
export default function StudentLesson() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <StudentLessonScreen key={id} sessionId={String(id)} />;
}
