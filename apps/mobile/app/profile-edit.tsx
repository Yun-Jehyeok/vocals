import { Redirect } from "expo-router";
import { useTrainer, useTrainerApplicant } from "../src/account/AccountProvider";
import { TrainerProfileEditScreen } from "../src/screens/signup/TrainerProfileEditScreen";

// T-03 프로필 편집(#79, #142). 승인 대기(pending) 트레이너는 T-02 [프로필 편집]으로, 승인(approved)·정지(suspended)
// 트레이너는 T-23 [프로필 편집]으로 연다(팀장 결정 2026-12-15 (2), ADM-02). 거절(rejected)이거나 그 밖이면 첫 화면 분기로.
export default function ProfileEditRoute() {
  const trainer = useTrainer();
  const applicant = useTrainerApplicant();
  if (trainer) return <TrainerProfileEditScreen userId={trainer.me.id} />;
  if (applicant && applicant.approval === "pending")
    return <TrainerProfileEditScreen userId={applicant.me.id} />;
  return <Redirect href="/" />;
}
