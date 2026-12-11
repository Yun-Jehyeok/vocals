import { useLocalSearchParams } from "expo-router";
import { SubmissionFeedbackScreen } from "../../../src/screens/trainer/SubmissionFeedbackScreen";

// T-18 제출 영상 피드백(#83). id = submissions.id
export default function SubmissionFeedback() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <SubmissionFeedbackScreen key={id} submissionId={String(id)} />;
}
