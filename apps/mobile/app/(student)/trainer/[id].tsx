import { useLocalSearchParams } from "expo-router";
import { TrainerProfileScreen } from "../../../src/screens/TrainerProfileScreen";

// S-01 트레이너 프로필. id = trainer_profiles.user_id
export default function TrainerProfile() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <TrainerProfileScreen key={id} trainerId={String(id)} />;
}
