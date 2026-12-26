import { createRoot } from "react-dom/client";
import "@/index.css";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import ExpressionLab from "@/pages/admin/ExpressionLab";

createRoot(document.getElementById("root")!).render(
  <TooltipProvider>
    <ExpressionLab />
    <Toaster />
  </TooltipProvider>
);
