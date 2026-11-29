import { Suspense } from "react";
import type { Metadata } from "next";
import { AuthForm } from "@/components/marketing/auth-form";

export const metadata: Metadata = { title: "Sign in" };

export default function Login() {
  return (
    <section className="container-rf grid min-h-[75dvh] items-center py-12 md:py-20">
      <div className="mx-auto w-full max-w-md rounded-3xl border border-line bg-white p-6 shadow-sm md:p-8">
        <p className="eyebrow">Velnora Workspace</p>
        <h1 className="display-md mb-2 mt-2">Welcome back</h1>
        <p className="mb-6 text-sm text-muted">Sign in to access your authenticated business workspace.</p>
        <Suspense fallback={<div className="h-64 animate-pulse rounded-2xl bg-charcoal/8" />}>
          <AuthForm mode="login" />
        </Suspense>
      </div>
    </section>
  );
}
