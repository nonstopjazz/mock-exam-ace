import { lazy, Suspense } from "react";
import { Toaster } from "@/components/ui/toaster";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";
import { SidebarProvider, SidebarTrigger } from "@/components/ui/sidebar";
import { AppSidebar } from "@/components/galaxy/AppSidebar";
import { Navbar } from "./components/layout/Navbar";
import { LockedPage } from "./components/gates/LockedPage";
import { PhaseGate } from "./components/gates/PhaseGate";
import { FeatureGate } from "./components/gates/FeatureGate";
import { StudentFeatureGate } from "@/components/gates/StudentFeatureGate";
import { ProtectedRoute } from "./components/auth/ProtectedRoute";
import { RequireAdmin } from "./components/auth/RequireAdmin";
import { AuthProvider } from "./contexts/AuthContext";
import { PhaseProvider } from "./contexts/PhaseContext";
import { IS_PRODUCTION } from "./config/features";
import { useDocumentHead } from "./hooks/useDocumentHead";
import { ErrorBoundary } from "@/components/errors/ErrorBoundary";

// Admin pages
import PacksAdmin from "./pages/admin/PacksAdmin";
import PackItemsAdmin from "./pages/admin/PackItemsAdmin";
import TokensAdmin from "./pages/admin/TokensAdmin";
import BlogAdmin from "./pages/admin/BlogAdmin";
import ExamAdmin from "./pages/admin/ExamAdmin";
import ExamQuestionsEditor from "./pages/admin/ExamQuestionsEditor";
import SiteSettings from "./pages/admin/SiteSettings";
import UsersAdmin from "./pages/admin/UsersAdmin";
import AdminHome from "./pages/admin/AdminHome";
import WritingGrading from "./pages/admin/WritingGrading";
import WritingGradingDetail from "./pages/admin/WritingGradingDetail";
import WritingCoachAdmin from "./pages/admin/WritingCoachAdmin";
import StudentWritingCoach from "./pages/learn/StudentWritingCoach";
import CourseAccessAdmin from "./pages/admin/CourseAccessAdmin";
import LearningPacksAdmin from "./pages/admin/LearningPacksAdmin";
import LearningPackEdit from "./pages/admin/LearningPackEdit";
import ClassesAdmin from "./pages/admin/ClassesAdmin";
import ClassDetail from "./pages/admin/ClassDetail";
import SpeakingPrompts from "./pages/admin/SpeakingPrompts";
import SpeakingGrading from "./pages/admin/SpeakingGrading";
import FeatureAccessAdmin from "./pages/admin/FeatureAccessAdmin";
import ReadingImport from "./pages/admin/ReadingImport";
import ReadingPublish from "./pages/admin/ReadingPublish";
import ReadingHome from "./pages/learn/ReadingHome";
import ReadingArticles from "./pages/admin/ReadingArticles";

import ReadingPractice from "./pages/learn/ReadingPractice";
import ReadingStats from "./pages/learn/ReadingStats";
import Home from "./pages/Home";
import Login from "./pages/Login";
import AuthCallback from "./pages/AuthCallback";
import ForgotPassword from "./pages/ForgotPassword";
import ResetPassword from "./pages/ResetPassword";
import ClaimPack from "./pages/ClaimPack";
import ParentDashboard from "./pages/learn/ParentDashboard";
import TeacherSessionWorkspace from "./pages/learn/TeacherSessionWorkspace";
import StudentDashboard from "./pages/learn/StudentDashboard";
import StudentTasks from "./pages/learn/StudentTasks";
import StudentWriting from "./pages/learn/StudentWriting";
import EssayCompose from "./pages/learn/EssayCompose";
import EssayDetail from "./pages/learn/EssayDetail";
import StudentSpeaking from "./pages/learn/StudentSpeaking";
import ExamList from "./pages/ExamList";
import ExamNew from "./pages/ExamNew";
import ExamResult from "./pages/ExamResult";
import ExamExplanation from "./pages/ExamExplanation";
import Dashboard from "./pages/Dashboard";
import Essay from "./pages/Essay";
import Admin from "./pages/Admin";
import NotFound from "./pages/NotFound";
import Blog from "./pages/Blog";
import BlogPost from "./pages/BlogPost";
import ExamResultSummary from "./pages/ExamResultSummary";

// Galaxy Quest (遊戲化練習)
import Phase0Index from "./pages/practice/Phase0Index";
import PracticeIndex from "./pages/practice/Index";
import PracticeQuests from "./pages/practice/Quests";
import PracticeQuest from "./pages/practice/Quest";
import PracticeAchievements from "./pages/practice/Achievements";
import PracticeShop from "./pages/practice/Shop";
import PracticeProfile from "./pages/practice/Profile";
import VocabularyHub from "./pages/practice/VocabularyHub";
import SRSReview from "./pages/practice/SRSReview";
import Flashcards from "./pages/practice/Flashcards";
import QuickQuiz from "./pages/practice/QuickQuiz";
import SpellingPractice from "./pages/practice/SpellingPractice";
import FillBlank from "./pages/practice/FillBlank";
import MatchGame from "./pages/practice/MatchGame";
import SynonymAntonym from "./pages/practice/SynonymAntonym";
import VocabularyCollections from "./pages/practice/VocabularyCollections";
import VideoCourses from "./pages/practice/VideoCourses";
import CourseDetail from "./pages/practice/CourseDetail";
import DripCourse from "./pages/practice/DripCourse";
import VocabularyPackDetail from "./pages/practice/VocabularyPackDetail";
import WeakWords from "./pages/practice/WeakWords";
import CourseManagement from "./pages/practice/CourseManagement";
import CourseEdit from "./pages/practice/CourseEdit";
import { FEATURE_COURSE, FEATURE_WRITING_COACH } from "./config/gatedFeatures";
import AdminDashboard from "./pages/practice/AdminDashboard";
import AchievementManagement from "./pages/practice/AchievementManagement";
import ExamManagement from "./pages/practice/ExamManagement";
import QuestMapManagement from "./pages/practice/QuestMapManagement";
import ShopManagement from "./pages/practice/ShopManagement";
import TagManagement from "./pages/practice/TagManagement";
import VocabularyManagement from "./pages/practice/VocabularyManagement";
import VocabularyPackList from "./pages/practice/VocabularyPackList";

// AI Teaching 原型頁（虛構資料、不連資料庫）只在本機開發（vite dev）出現。
// 正式 build 時 import.meta.env.DEV 是 false：路由不存在，程式碼也不會被打包。
const ExpressionLab = import.meta.env.DEV ? lazy(() => import("./pages/admin/ExpressionLab")) : null;
const ConciergeLab = import.meta.env.DEV ? lazy(() => import("./pages/admin/ConciergeLab")) : null;

const queryClient = new QueryClient();

// 用於設定動態 document head 的組件
function DocumentHead({ children }: { children: React.ReactNode }) {
  useDocumentHead();
  return <>{children}</>;
}

/**
 * 兩層錯誤邊界，位置是刻意的：
 *
 *   外層（shell）—— 包住所有 provider。AuthProvider / PhaseProvider /
 *     useDocumentHead 這一層丟錯時，內層根本還沒掛上，只有它接得到。
 *     這一層就是「整頁空白」真正的來源。
 *
 *   內層（page）—— 只包 <Routes>。某一頁壞掉時，provider 與 Toaster
 *     還活著，使用者按「重新整理」以外的路也還在。
 *
 * 最近的邊界優先接手，所以頁面層的錯誤不會驚動外層。
 */
const App = () => (
  <ErrorBoundary label="shell">
    <QueryClientProvider client={queryClient}>
      <DocumentHead>
        <TooltipProvider>
          <Toaster />
          <Sonner />
          <BrowserRouter>
            <AuthProvider>
            <PhaseProvider>
            <ErrorBoundary label="page">
            <Routes>
            {/* Main app routes */}
            <Route path="/" element={<Home />} />

            {/* Blog routes */}
            <Route path="/blog" element={<Blog />} />
            <Route path="/blog/:slug" element={<BlogPost />} />

            {/* Auth routes */}
            <Route path="/login" element={<Login />} />
            <Route path="/auth/callback" element={<AuthCallback />} />
            {/*
              兩條都必須是公開路由：走到這裡的人正是「登不進去」的那群。
              /auth/reset-password 還必須列進 Supabase 的 Redirect URLs 允許清單，
              而且三個站各有自己的網域（redirectTo 用 window.location.origin）。
            */}
            <Route path="/auth/forgot-password" element={<ForgotPassword />} />
            <Route path="/auth/reset-password" element={<ResetPassword />} />

            {/* Claim pack route */}
            <Route path="/claim/:token" element={<ClaimPack />} />

          {/* /learn 家長儀表板（設計原型，mock data）
              🛑 仍是示範資料，所以鎖在管理員後面——真實學生／家長絕不能看到假成績。 */}
          <Route path="/learn/parent" element={<RequireAdmin><ParentDashboard /></RequireAdmin>} />

          {/* /learn 老師課堂工作區（設計原型，mock data）
              🛑 同上：示範資料一律鎖在管理員後面。 */}
          <Route path="/learn/teacher/session" element={<RequireAdmin><TeacherSessionWorkspace /></RequireAdmin>} />

          {/* /learn 學生首頁 —— 全部真實資料，需登入 */}
          <Route path="/learn/student" element={<ProtectedRoute><StudentDashboard /></ProtectedRoute>} />

          {/* /learn 任務中心 —— 真實班級任務，需登入。
              由 Dashboard 的「我的任務」卡連過來。 */}
          <Route path="/learn/student/tasks" element={<ProtectedRoute><StudentTasks /></ProtectedRoute>} />

          {/* /learn 寫作系統 Phase 1 —— 真實資料，需登入。
              目前只收文字作文；圖片提交、OCR、AI 分析屬於 Phase 2 之後。 */}
          <Route path="/learn/student/writing" element={<FeatureGate featureId="writing_submission" title="作文提交" description="作文功能暫時關閉，稍後會再開放。"><ProtectedRoute><StudentWriting /></ProtectedRoute></FeatureGate>} />
          <Route path="/learn/student/writing/new" element={<FeatureGate featureId="writing_submission" title="作文提交" description="作文功能暫時關閉，稍後會再開放。"><ProtectedRoute><EssayCompose /></ProtectedRoute></FeatureGate>} />
          <Route path="/learn/student/writing/:essayId" element={<FeatureGate featureId="writing_submission" title="作文提交" description="作文功能暫時關閉，稍後會再開放。"><ProtectedRoute><EssayDetail /></ProtectedRoute></FeatureGate>} />
          {/* 口說練習：預設不對任何人開放，由 /admin/feature-access 決定看得到的人。
              這道閘只管畫面——每一支 speaking_* RPC 都會自己再檢查一次。 */}
          {/* 閱讀練習：預設【不對任何人開放】，由 /admin/feature-access 決定。
              🛑 這道閘只管畫面。真正的把關在 reading_get_passage 與
                 reading_start_session 裡，它們各自再檢查一次
                 learn_feature_enabled('reading')——藏起來的頁面仍然打得到 RPC。 */}
          {/* Writing Coach（M1）：建置旗標 VITE_FEATURE_WRITING_COACH=on → 逐人授權 writing_coach → RPC 內再檢查一次。
              與 /learn/student/writing（作文提交與 AI 批改）完全分開。 */}
          <Route path="/learn/student/writing-coach" element={<FeatureGate featureId="writing_coach" title="寫作教練" description="寫作教練還沒有開放。"><StudentFeatureGate feature={FEATURE_WRITING_COACH} title="寫作教練" description="寫作教練還沒有對你開放，請聯絡老師。"><ProtectedRoute><StudentWritingCoach /></ProtectedRoute></StudentFeatureGate></FeatureGate>} />
          <Route path="/learn/student/writing-coach/:essayId" element={<FeatureGate featureId="writing_coach" title="寫作教練" description="寫作教練還沒有開放。"><StudentFeatureGate feature={FEATURE_WRITING_COACH} title="寫作教練" description="寫作教練還沒有對你開放，請聯絡老師。"><ProtectedRoute><StudentWritingCoach /></ProtectedRoute></StudentFeatureGate></FeatureGate>} />
          <Route path="/learn/student/reading" element={<StudentFeatureGate feature="reading" title="閱讀練習" description="閱讀練習還沒有對你開放，請聯絡老師。"><ProtectedRoute><ReadingHome /></ProtectedRoute></StudentFeatureGate>} />
          {/* 🛑 靜態路段（stats）要排在 :passageId 前面。React Router v6
                 本身就把靜態排在動態之前，但寫在前面才讀得出意圖。 */}
          <Route path="/learn/student/reading/stats" element={<StudentFeatureGate feature="reading" title="閱讀練習" description="閱讀練習還沒有對你開放，請聯絡老師。"><ProtectedRoute><ReadingStats /></ProtectedRoute></StudentFeatureGate>} />
          <Route path="/learn/student/reading/:passageId" element={<StudentFeatureGate feature="reading" title="閱讀練習" description="閱讀練習還沒有對你開放，請聯絡老師。"><ProtectedRoute><ReadingPractice /></ProtectedRoute></StudentFeatureGate>} />
          <Route path="/learn/student/speaking" element={<StudentFeatureGate feature="speaking" title="口說練習" description="口說練習還沒有對你開放，請聯絡老師。"><ProtectedRoute><StudentSpeaking /></ProtectedRoute></StudentFeatureGate>} />

          {/* Phase 2: Exam routes (gated by backend phase) */}
          <Route path="/exams" element={<PhaseGate requiredPhase={2} title="學測模考" description="模考功能即將推出，敬請期待！"><ExamList /></PhaseGate>} />
          <Route path="/exam" element={<PhaseGate requiredPhase={2} title="學測模考" description="模考功能即將推出，敬請期待！"><ExamNew /></PhaseGate>} />
          <Route path="/exam/result/:attemptId" element={<PhaseGate requiredPhase={2} title="模考結果" description="模考功能即將推出，敬請期待！"><ExamResult /></PhaseGate>} />
          <Route path="/exam/explanation/:attemptId" element={<PhaseGate requiredPhase={2} title="題目解析" description="模考功能即將推出，敬請期待！"><ExamExplanation /></PhaseGate>} />
          <Route path="/dashboard" element={<PhaseGate requiredPhase={2} title="學習儀表板" description="儀表板功能即將推出，敬請期待！"><Dashboard /></PhaseGate>} />
          <Route path="/dashboard/result-summary" element={<ExamResultSummary />} />
          <Route path="/essay" element={<PhaseGate requiredPhase={2} title="AI 作文批改" description="作文批改功能即將推出，敬請期待！"><Essay /></PhaseGate>} />

          {/* Admin routes - protected by RequireAdmin (production-ready) */}
          <Route path="/admin/packs" element={
            <RequireAdmin>
              <PacksAdmin />
            </RequireAdmin>
          } />
          <Route path="/admin/packs/:packId/items" element={
            <RequireAdmin>
              <PackItemsAdmin />
            </RequireAdmin>
          } />
          <Route path="/admin/tokens" element={
            <RequireAdmin>
              <TokensAdmin />
            </RequireAdmin>
          } />
          <Route path="/admin/blog" element={
            <RequireAdmin>
              <BlogAdmin />
            </RequireAdmin>
          } />
          {/* 作文批改：佇列與單篇批改頁 */}
          <Route path="/admin/writing" element={
            <RequireAdmin>
              <WritingGrading />
            </RequireAdmin>
          } />
          <Route path="/admin/writing/:essayId" element={
            <RequireAdmin>
              <WritingGradingDetail />
            </RequireAdmin>
          } />
          {/* AI Teaching M0 原型：作文進階表達法。虛構資料、不連資料庫、不呼叫 AI。只在本機開發出現 */}
          {ExpressionLab && (
            <Route path="/admin/ai-teaching/expression-lab" element={
              <RequireAdmin>
                <Suspense fallback={null}><ExpressionLab /></Suspense>
              </RequireAdmin>
            } />
          )}
          {/* Writing Coach（M1）：接真正 RPC 的老師審核頁。建置旗標 VITE_FEATURE_WRITING_COACH=on 才出現 */}
          <Route path="/admin/writing-coach" element={
            <FeatureGate featureId="writing_coach" title="寫作教練" description="寫作教練還沒有開放。">
              <RequireAdmin><WritingCoachAdmin /></RequireAdmin>
            </FeatureGate>
          } />
          <Route path="/admin/writing-coach/:essayId" element={
            <FeatureGate featureId="writing_coach" title="寫作教練" description="寫作教練還沒有開放。">
              <RequireAdmin><WritingCoachAdmin /></RequireAdmin>
            </FeatureGate>
          } />
          {/* AI Teaching M0 原型：教師 AI 秘書訊息審核佇列。虛構資料、沒有傳送功能。只在本機開發出現 */}
          {ConciergeLab && (
            <Route path="/admin/ai-teaching/concierge-lab" element={
              <RequireAdmin>
                <Suspense fallback={null}><ConciergeLab /></Suspense>
              </RequireAdmin>
            } />
          )}
          <Route path="/admin/course-access" element={
            <RequireAdmin>
              <CourseAccessAdmin />
            </RequireAdmin>
          } />
          {/* 主題學習包：把閱讀與單字組成一條有順序的路徑 */}
          <Route path="/admin/learning-packs" element={
            <RequireAdmin>
              <LearningPacksAdmin />
            </RequireAdmin>
          } />
          <Route path="/admin/learning-packs/:packId" element={
            <RequireAdmin>
              <LearningPackEdit />
            </RequireAdmin>
          } />
          {/* 班級與任務指派：老師端的主入口 */}
          <Route path="/admin/classes" element={
            <RequireAdmin>
              <ClassesAdmin />
            </RequireAdmin>
          } />
          <Route path="/admin/classes/:classId" element={
            <RequireAdmin>
              <ClassDetail />
            </RequireAdmin>
          } />
          {/* 口說：題庫，以及「這個功能開放給誰」 */}
          <Route path="/admin/speaking" element={
            <RequireAdmin>
              <SpeakingPrompts />
            </RequireAdmin>
          } />
          <Route path="/admin/speaking/grading" element={
            <RequireAdmin>
              <SpeakingGrading />
            </RequireAdmin>
          } />
          <Route path="/admin/reading" element={
            <RequireAdmin>
              <ReadingPublish />
            </RequireAdmin>
          } />
          {/* 全部文章：管理員抽查題庫用，學生不進這一頁 */}
          <Route path="/admin/reading/articles" element={
            <RequireAdmin>
              <ReadingArticles />
            </RequireAdmin>
          } />
          <Route path="/admin/reading/import" element={
            <RequireAdmin>
              <ReadingImport />
            </RequireAdmin>
          } />
          <Route path="/admin/feature-access" element={
            <RequireAdmin>
              <FeatureAccessAdmin />
            </RequireAdmin>
          } />
          <Route path="/admin/exams" element={
            <RequireAdmin>
              <ExamAdmin />
            </RequireAdmin>
          } />
          <Route path="/admin/exams/:examId/questions" element={
            <RequireAdmin>
              <ExamQuestionsEditor />
            </RequireAdmin>
          } />
          <Route path="/admin/settings" element={
            <RequireAdmin>
              <SiteSettings />
            </RequireAdmin>
          } />
          <Route path="/admin/users" element={
            <RequireAdmin>
              <UsersAdmin />
            </RequireAdmin>
          } />

          {/* Admin Home - main dashboard */}
          <Route path="/admin" element={
            <RequireAdmin>
              <AdminHome />
            </RequireAdmin>
          } />

          {/* Legacy admin routes - only in dev mode */}
          {!IS_PRODUCTION && (
            <>
              <Route path="/admin/upload" element={<><Navbar /><Admin /></>} />
              <Route path="/admin/exam-management" element={<><Navbar /><ExamManagement /></>} />
              <Route path="/admin/vocabulary-management" element={<><Navbar /><VocabularyManagement /></>} />
              <Route path="/admin/vocabulary-packs" element={<><Navbar /><VocabularyPackList /></>} />
              <Route path="/admin/quest-map-management" element={<><Navbar /><QuestMapManagement /></>} />
              <Route path="/admin/shop-management" element={<><Navbar /><ShopManagement /></>} />
              <Route path="/admin/achievement-management" element={<><Navbar /><AchievementManagement /></>} />
              <Route path="/admin/tag-management" element={<><Navbar /><TagManagement /></>} />
            </>
          )}

          {/* 影片課程 —— 逐人／逐班開放，不綁 phase。
              🛑 原本這三條是 PhaseGate requiredPhase={2}。那擋不住也開不了：
                 current_phase 調到 2 會【同時】解鎖學測模考、儀表板、
                 AI 作文批改、任務地圖、成就系統、寶石商店與個人檔案，
                 而那些都還沒完成。課程要能上線，就不能跟它們綁在一起。
              🛑 這道閘只管畫面。真正的把關在 learn_course_list() 與
                 learn_course_playback() 裡，它們各自會再驗一次。 */}
          <Route path="/courses" element={<StudentFeatureGate feature={FEATURE_COURSE} title="影片課程" description="課程還沒有對你開放，請聯絡老師。"><Navbar /><VideoCourses /></StudentFeatureGate>} />
          <Route path="/course/:courseId" element={<StudentFeatureGate feature={FEATURE_COURSE} title="影片課程" description="課程還沒有對你開放，請聯絡老師。"><Navbar /><CourseDetail /></StudentFeatureGate>} />
          <Route path="/drip-course/:courseId" element={<StudentFeatureGate feature={FEATURE_COURSE} title="影片課程" description="課程還沒有對你開放，請聯絡老師。"><Navbar /><DripCourse /></StudentFeatureGate>} />
          {/* 管理端：課程。🛑 不再放在 !IS_PRODUCTION 區塊裡——
              放課本來就要在正式環境做，而 RequireAdmin 才是對的保護。 */}
          <Route path="/admin/courses" element={
            <RequireAdmin><Navbar /><CourseManagement /></RequireAdmin>
          } />
          <Route path="/admin/courses/:courseId/edit" element={
            <RequireAdmin><Navbar /><CourseEdit /></RequireAdmin>
          } />
          {/* 舊路徑。原本是 Navigate to="/"——按「編輯」會被踢回首頁。 */}
          <Route path="/admin/course-management" element={<Navigate to="/admin/courses" replace />} />
          <Route path="/course-management" element={<Navigate to="/admin/courses" replace />} />
          <Route path="/course-management/:courseId/edit" element={<Navigate to="/admin/courses" replace />} />

          {/* Phase 0: Practice pages (require login for progress sync) */}
          <Route path="/practice" element={<ProtectedRoute><Navbar /><Phase0Index /></ProtectedRoute>} />
          <Route path="/practice/vocabulary" element={<ProtectedRoute><Navbar /><VocabularyHub /></ProtectedRoute>} />
          <Route path="/practice/vocabulary/srs" element={<ProtectedRoute><Navbar /><SRSReview /></ProtectedRoute>} />
          <Route path="/practice/vocabulary/flashcards" element={<ProtectedRoute><Navbar /><Flashcards /></ProtectedRoute>} />
          <Route path="/practice/vocabulary/quiz" element={<ProtectedRoute><Navbar /><QuickQuiz /></ProtectedRoute>} />
          <Route path="/practice/vocabulary/spelling" element={<ProtectedRoute><Navbar /><SpellingPractice /></ProtectedRoute>} />
          <Route path="/practice/vocabulary/fill-blank" element={<ProtectedRoute><Navbar /><FillBlank /></ProtectedRoute>} />
          <Route path="/practice/vocabulary/match" element={<ProtectedRoute><Navbar /><MatchGame /></ProtectedRoute>} />
          <Route path="/practice/vocabulary/synonym-antonym" element={<ProtectedRoute><Navbar /><SynonymAntonym /></ProtectedRoute>} />
          <Route path="/practice/vocabulary/collections" element={<ProtectedRoute><Navbar /><VocabularyCollections /></ProtectedRoute>} />
          <Route path="/practice/vocabulary/pack/:packId" element={<ProtectedRoute><Navbar /><VocabularyPackDetail /></ProtectedRoute>} />
          <Route path="/practice/vocabulary/weak-words" element={<ProtectedRoute><Navbar /><WeakWords /></ProtectedRoute>} />

          {/* Phase 1: Game features (gated by backend phase) */}
          <Route path="/practice/quest/:lessonId" element={<PhaseGate requiredPhase={1} title="任務關卡" description="任務地圖功能即將推出，敬請期待！"><ProtectedRoute><Navbar /><PracticeQuest /></ProtectedRoute></PhaseGate>} />
          <Route path="/practice/quests" element={<PhaseGate requiredPhase={1} title="任務地圖" description="任務地圖功能即將推出，敬請期待！"><ProtectedRoute><Navbar /><PracticeQuests /></ProtectedRoute></PhaseGate>} />
          <Route path="/practice/achievements" element={<PhaseGate requiredPhase={1} title="成就系統" description="成就系統功能即將推出，敬請期待！"><ProtectedRoute><Navbar /><PracticeAchievements /></ProtectedRoute></PhaseGate>} />
          <Route path="/practice/shop" element={<PhaseGate requiredPhase={1} title="寶石商店" description="寶石商店功能即將推出，敬請期待！"><ProtectedRoute><Navbar /><PracticeShop /></ProtectedRoute></PhaseGate>} />
          <Route path="/practice/profile" element={<PhaseGate requiredPhase={1} title="個人檔案" description="個人檔案功能即將推出，敬請期待！"><ProtectedRoute><Navbar /><PracticeProfile /></ProtectedRoute></PhaseGate>} />

            <Route path="*" element={<NotFound />} />
            </Routes>
            </ErrorBoundary>
            </PhaseProvider>
            </AuthProvider>
          </BrowserRouter>
        </TooltipProvider>
      </DocumentHead>
    </QueryClientProvider>
  </ErrorBoundary>
);

export default App;
