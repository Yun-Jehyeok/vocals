import { useLocalSearchParams } from "expo-router";
import { ChatRoomScreen } from "../../../src/screens/chat/ChatRoomScreen";

// T-22 채팅방(내 단체 채팅방: 가리기·내보내기, 1:1 문의). id = chat_rooms.id
export default function TrainerChatRoom() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return (
    <ChatRoomScreen key={id} roomId={String(id)} roomPath={(roomId) => `/coach-chat/${roomId}`} />
  );
}
