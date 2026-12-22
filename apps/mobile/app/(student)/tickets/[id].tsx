import { useLocalSearchParams } from "expo-router";
import { TicketDetailScreen } from "../../../src/screens/tickets/TicketDetailScreen";

// S-07 수강권 상세(학생, #180). id = tickets.id
export default function StudentTicket() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <TicketDetailScreen key={id} ticketId={String(id)} />;
}
