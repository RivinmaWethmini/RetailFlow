import type { Metadata } from "next";
import { AuthForm } from "@/components/marketing/auth-form";

export const metadata: Metadata = { title: "Sign in" };
export default function Login() {
  return (
    <section className="container-rf grid min-h-[70dvh] items-center py-12 md:py-20">
      <div className="mx-auto w-full max-w-md"><h1 className="display-md mb-6">Welcome back</h1><AuthForm mode="login" /></div>
    </section>
  );
}
