import { useLocalSearchParams } from "expo-router";
import { HomeworkRegisterScreen } from "../../../../src/screens/trainer/HomeworkRegisterScreen";

// T-15 숙제 등록. id = 숙제를 낼 lesson_sessions.id
export default function NewHomework() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <HomeworkRegisterScreen key={id} sessionId={String(id)} />;
}
