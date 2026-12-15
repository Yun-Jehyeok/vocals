import { useStudent } from "../../src/account/AccountProvider";
import { StudentProfileEditScreen } from "../../src/screens/me/StudentProfileEditScreen";

// S-19 › 프로필 수정(#142). S-19 [프로필 수정]에서 연다. 학생이 아니면 학생 화면 틀(_layout)이 첫 화면 분기로 돌려보낸다.
export default function StudentProfileEditRoute() {
  const student = useStudent();
  if (!student) return null;
  return <StudentProfileEditScreen me={student.me} />;
}
