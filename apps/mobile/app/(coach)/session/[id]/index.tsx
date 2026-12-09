import { useLocalSearchParams } from "expo-router";
import { SessionDetailScreen } from "../../../../src/screens/trainer/SessionDetailScreen";

// T-12 레슨 회차 상세. id = lesson_sessions.id
export default function SessionDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <SessionDetailScreen key={id} sessionId={String(id)} />;
}
