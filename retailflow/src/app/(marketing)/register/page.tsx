import type { Metadata } from "next";
import { AuthForm } from "@/components/marketing/auth-form";

export const metadata: Metadata = { title: "Start free trial" };
export default function Register() {
  return (
    <section className="container-rf grid min-h-[70dvh] items-center py-12 md:py-20">
      <div className="mx-auto w-full max-w-md"><h1 className="display-md mb-6">Start your free trial</h1><AuthForm mode="register" /></div>
    </section>
  );
}
