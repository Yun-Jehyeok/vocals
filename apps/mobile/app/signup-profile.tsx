import { useLocalSearchParams } from "expo-router";
import { ProfileSetupScreen } from "../src/screens/signup/ProfileSetupScreen";

// C-05 프로필 설정(#79). C-04에서 [다음]으로 오거나, 링크 진입(#81)이면 ?entry=link&returnTo=<앱 안 경로>로 연다.
export default function SignupProfileRoute() {
  const { entry, returnTo } = useLocalSearchParams<{ entry?: string; returnTo?: string }>();
  return <ProfileSetupScreen {...(entry ? { entry } : {})} {...(returnTo ? { returnTo } : {})} />;
}
