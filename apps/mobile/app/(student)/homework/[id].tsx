import { useLocalSearchParams } from "expo-router";
import { HomeworkDetailScreen } from "../../../src/screens/HomeworkDetailScreen";

// S-14 숙제 상세. id = homeworks.id
export default function HomeworkDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <HomeworkDetailScreen key={id} homeworkId={String(id)} />;
}
