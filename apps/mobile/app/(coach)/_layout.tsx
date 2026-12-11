import { Redirect } from "expo-router";
import { useTrainer } from "../../src/account/AccountProvider";
import { TrainerShell } from "../../src/navigation/TrainerShell";
import { TrainerPushResponses } from "../../src/push/PushResponses";

// 트레이너 화면(screens 1장, 2026-12-08 결정 3): 홈 · 학생 · 일정 · 채팅 · 내 정보 탭과 그 위 상세 화면.
// 묶음 이름을 "(trainer)"로 하지 않는 까닭: 인수 테스트가 경로 글자로 동적 라우트를 찾는다(#63 "trainer" = S-01).
// 트레이너 계정(로그인 뒤 갈 화면이 T-06)이 아니면 첫 화면 분기로 돌려보낸다.
// 누른 푸시(#85, 채팅방)는 트레이너 화면 틀 안에서 받는다.
export default function TrainerLayout() {
  const trainer = useTrainer();
  if (!trainer) return <Redirect href="/" />;
  return (
    <TrainerShell>
      <TrainerPushResponses />
    </TrainerShell>
  );
}
