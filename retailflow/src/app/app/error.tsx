"use client";

import { ErrorState } from "@/components/ui/kit";

export default function AppError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return <ErrorState message={error.message || "Unexpected dashboard error."} onRetry={reset} />;
}
