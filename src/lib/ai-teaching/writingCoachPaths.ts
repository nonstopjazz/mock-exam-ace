/**
 * 寫作教練的入口網址。寫作教練不是獨立的地方，而是每一篇作文的延伸：
 *   學生：作文頁的「進階表達法」頁籤；跨作文的收藏在「我的作文」的「我的寫作筆記」
 *   老師：作文批改頁的「進階表達法」頁籤（產生、審核、推薦、發布）
 */
export const WRITING_NOTES_PATH = "/learn/student/writing?tab=notes";
export const essayExpressionPath = (essayId: string) => `/learn/student/writing/${essayId}?tab=expression`;
export const teacherCoachPath = (essayId: string, setId?: string | null) =>
  `/admin/writing/${essayId}?tab=expression${setId ? `&set=${setId}` : ""}`;
