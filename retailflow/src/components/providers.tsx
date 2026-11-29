"use client";

import { useEffect } from "react";
import { MotionConfig } from "motion/react";
import { useAppStore } from "@/store/retail";
import { Toaster } from "@/components/ui/toast";
import { AuthProvider } from "@/features/auth/auth-context";

export function Providers({ children }: { children: React.ReactNode }) {
  useEffect(() => {
    void useAppStore.persist.rehydrate();
    if ("serviceWorker" in navigator && process.env.NODE_ENV === "production") {
      navigator.serviceWorker.register("/sw.js").catch(() => undefined);
    }
  }, []);
  return (
    <MotionConfig reducedMotion="user">
      <AuthProvider>
        {children}
        <Toaster />
      </AuthProvider>
    </MotionConfig>
  );
}
