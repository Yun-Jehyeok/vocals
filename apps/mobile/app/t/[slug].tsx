import { useLocalSearchParams } from "expo-router";
import { LinkEntryScreen } from "../../src/screens/LinkEntryScreen";

// C-01 링크 진입(#81): vocals://t/<link_slug>, Expo Go exps://<터널 주소>/--/t/<link_slug>.
// 로그인과 관계없이 열린다(첫 화면 분기를 거치지 않는다). slug = trainer_profiles.link_slug
export default function TrainerLinkRoute() {
  const { slug } = useLocalSearchParams<{ slug: string }>();
  return <LinkEntryScreen key={slug} slug={String(slug)} />;
}
