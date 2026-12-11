import { useLocalSearchParams } from "expo-router";
import { ChatRoomScreen } from "../../../src/screens/chat/ChatRoomScreen";

// S-18(단체)·S-21(1:1) 채팅방. id = chat_rooms.id. 1:1 상대가 트레이너면 [프로필 보기] → S-01
export default function StudentChatRoom() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return (
    <ChatRoomScreen
      key={id}
      roomId={String(id)}
      roomPath={(roomId) => `/chat/${roomId}`}
      trainerProfilePath={(trainerId) => `/trainer/${trainerId}`}
    />
  );
}
