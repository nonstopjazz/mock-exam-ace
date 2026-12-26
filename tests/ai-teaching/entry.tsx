import { createRoot } from "react-dom/client";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import "@/index.css";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { AuthProvider } from "@/contexts/AuthContext";
import ExpressionLab from "@/pages/admin/ExpressionLab";
import ConciergeLab from "@/pages/admin/ConciergeLab";
import WritingCoachAdmin from "@/pages/admin/WritingCoachAdmin";
import StudentWritingCoach from "@/pages/learn/StudentWritingCoach";

// ?page=concierge 顯示訊息審核佇列；?page=coach&path=... 顯示接 RPC 的寫作教練頁
// （validate-coach.mjs 攔截 Supabase 請求，回傳本機 PostgreSQL 的真實 RPC 輸出）；預設顯示作文進階表達法原型
const params = new URLSearchParams(location.search);
const page = params.get("page");

function Coach() {
  return (
    <QueryClientProvider client={new QueryClient()}>
      <AuthProvider>
        <MemoryRouter initialEntries={[params.get("path") ?? "/admin/writing-coach"]}>
          <Routes>
            <Route path="/admin/writing-coach" element={<WritingCoachAdmin />} />
            <Route path="/admin/writing-coach/:essayId" element={<WritingCoachAdmin />} />
            <Route path="/learn/student/writing-coach" element={<StudentWritingCoach />} />
            <Route path="/learn/student/writing-coach/:essayId" element={<StudentWritingCoach />} />
          </Routes>
        </MemoryRouter>
      </AuthProvider>
    </QueryClientProvider>
  );
}

createRoot(document.getElementById("root")!).render(
  <TooltipProvider>
    {page === "concierge" ? <ConciergeLab /> : page === "coach" ? <Coach /> : <ExpressionLab />}
    <Toaster />
  </TooltipProvider>
);
