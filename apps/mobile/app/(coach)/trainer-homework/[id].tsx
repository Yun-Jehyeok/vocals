import { useLocalSearchParams } from "expo-router";
import { HomeworkStatusScreen } from "../../../src/screens/trainer/HomeworkStatusScreen";

// T-17 숙제 제출 현황. id = homeworks.id
export default function HomeworkStatus() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <HomeworkStatusScreen key={id} homeworkId={String(id)} />;
}
