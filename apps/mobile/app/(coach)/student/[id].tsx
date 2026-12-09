import { useLocalSearchParams } from "expo-router";
import { StudentDetailScreen } from "../../../src/screens/trainer/StudentDetailScreen";

// T-08 학생 상세. id = 학생 users.id
export default function StudentDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <StudentDetailScreen key={id} studentId={String(id)} />;
}
