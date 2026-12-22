import { useLocalSearchParams } from "expo-router";
import { MakeupScreen } from "../../../src/screens/trainer/MakeupScreen";

// T-14 보강 만들기(#178). id = tickets.id
export default function Makeup() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <MakeupScreen key={id} ticketId={String(id)} />;
}
