"use client";

import type { ReactNode } from "react";
import { MotionConfig } from "motion/react";
import { CitizenSessionProvider } from "@/components/citizen/account-session";
import { TooltipProvider } from "@/components/ui/tooltip";

export function Providers({ children }: { children: ReactNode }) {
  return (
    <MotionConfig reducedMotion="user">
      <CitizenSessionProvider>
        <TooltipProvider delayDuration={150}>{children}</TooltipProvider>
      </CitizenSessionProvider>
    </MotionConfig>
  );
}
