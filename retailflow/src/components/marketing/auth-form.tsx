"use client";

import { useState } from "react";
import Link from "next/link";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/kit";

const login = z.object({ email: z.string().trim().email("Enter a valid email"), password: z.string().min(8, "At least 8 characters") });
const register = login.extend({ business: z.string().trim().min(2, "Enter your business name").max(80) });

/** Front-end only. No account is created and nothing is stored or sent. NOT production authentication. */
export function AuthForm({ mode }: { mode: "login" | "register" }) {
  const [ok, setOk] = useState(false);
  const schema = mode === "login" ? login : register;
  const { register: reg, handleSubmit, formState: { errors } } = useForm<{ email: string; password: string; business?: string }>({ resolver: zodResolver(schema) });
  return (
    <form noValidate onSubmit={handleSubmit(() => setOk(true))} className="space-y-4">
      <div role="note" className="rounded-xl bg-champagne/30 p-3 text-xs leading-relaxed text-forest"><strong>Prototype screen.</strong> Authentication is not implemented: no account is created, no password is stored and nothing is sent. Real authentication, authorization and tenant isolation arrive in Phase 3.</div>
      {mode === "register" && <Field label="Business name" error={errors.business?.message}>{(f) => <Input {...f} autoComplete="organization" {...reg("business")} />}</Field>}
      <Field label="Email" error={errors.email?.message}>{(f) => <Input {...f} type="email" autoComplete="email" {...reg("email")} />}</Field>
      <Field label="Password" error={errors.password?.message}>{(f) => <Input {...f} type="password" autoComplete={mode === "login" ? "current-password" : "new-password"} {...reg("password")} />}</Field>
      <Button type="submit" size="lg" className="w-full">{mode === "login" ? "Sign in (demo)" : "Create account (demo)"}</Button>
      {ok && <p role="status" className="rounded-xl bg-sage p-3 text-sm text-forest">Input is valid. This is a demo — <Link href="/app" className="font-semibold underline">open the dashboard prototype</Link>.</p>}
      <p className="text-center text-sm text-muted">{mode === "login" ? <>New here? <Link href="/register" className="font-medium text-emerald underline">Start a free trial</Link></> : <>Already registered? <Link href="/login" className="font-medium text-emerald underline">Sign in</Link></>}</p>
    </form>
  );
}
