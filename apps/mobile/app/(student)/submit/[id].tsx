import { useLocalSearchParams } from "expo-router";
import { SubmitScreen } from "../../../src/screens/SubmitScreen";

// S-15 숙제 제출. id = homeworks.id
export default function Submit() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <SubmitScreen key={id} homeworkId={String(id)} />;
}
