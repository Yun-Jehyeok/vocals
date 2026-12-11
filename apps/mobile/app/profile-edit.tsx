import { Redirect } from "expo-router";
import { useTrainerApplicant } from "../src/account/AccountProvider";
import { TrainerProfileEditScreen } from "../src/screens/signup/TrainerProfileEditScreen";

// T-03 프로필 편집(#79). 승인 대기(pending) 트레이너가 T-02 [프로필 편집]으로 연다. 그 밖이면 첫 화면 분기로.
export default function ProfileEditRoute() {
  const applicant = useTrainerApplicant();
  if (!applicant || applicant.approval !== "pending") return <Redirect href="/" />;
  return <TrainerProfileEditScreen userId={applicant.me.id} />;
}
