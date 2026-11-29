import { Suspense } from "react";
import type { Metadata } from "next";
import { AuthForm } from "@/components/marketing/auth-form";

export const metadata: Metadata = { title: "Create business workspace" };

export default function Register() {
  return (
    <section className="container-rf grid min-h-[75dvh] items-center py-12 md:py-20">
      <div className="mx-auto w-full max-w-xl rounded-3xl border border-line bg-white p-6 shadow-sm md:p-9">
        <p className="eyebrow">Start with Velnora</p>
        <h1 className="display-md mb-2 mt-2">Register your business</h1>
        <p className="mb-6 text-sm text-muted">
          Create your isolated business workspace with owner access and role-based permissions.
        </p>
        <Suspense fallback={<div className="h-80 animate-pulse rounded-2xl bg-charcoal/8" />}>
          <AuthForm mode="register" />
        </Suspense>
      </div>
    </section>
  );
}
