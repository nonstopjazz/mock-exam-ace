import { createRoot } from "react-dom/client";
import "@/index.css";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import ExpressionLab from "@/pages/admin/ExpressionLab";
import ConciergeLab from "@/pages/admin/ConciergeLab";

// ?page=concierge 顯示訊息審核佇列，預設顯示作文進階表達法
const page = new URLSearchParams(location.search).get("page");

createRoot(document.getElementById("root")!).render(
  <TooltipProvider>
    {page === "concierge" ? <ConciergeLab /> : <ExpressionLab />}
    <Toaster />
  </TooltipProvider>
);
