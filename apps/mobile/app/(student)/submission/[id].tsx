import { useLocalSearchParams } from "expo-router";
import { SubmissionScreen } from "../../../src/screens/SubmissionScreen";

// S-16 제출 상세(#76: 재생만). id = submissions.id
export default function Submission() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <SubmissionScreen key={id} submissionId={String(id)} />;
}
