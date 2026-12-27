import { Navigate, useParams } from "react-router-dom";
import { WRITING_NOTES_PATH, essayExpressionPath } from "@/lib/ai-teaching/writingCoachPaths";

/**
 * 舊網址相容（M1.6 驗收時用過的入口）：
 *   /learn/student/writing-coach            → 我的作文 → 「我的寫作筆記」分頁
 *   /learn/student/writing-coach/:essayId   → 該篇作文頁 → 「進階表達法」頁籤
 *
 * 寫作教練不再是獨立的地方：教材在每一篇作文頁，筆記在「我的作文」。
 * 沒有被開放的學生被導過去之後只會看到原本的作文頁（頁籤不會出現；RPC 也會拒絕）。
 */
export default function StudentWritingCoach() {
  const { essayId } = useParams();
  return <Navigate to={essayId ? essayExpressionPath(essayId) : WRITING_NOTES_PATH} replace />;
}
