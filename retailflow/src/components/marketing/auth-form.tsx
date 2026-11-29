"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { Check, Eye, EyeOff, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field, Input, Select } from "@/components/ui/kit";
import { toast } from "@/components/ui/toast";
import { useAuth } from "@/features/auth/auth-context";
import { ApiError, safeRedirectPath } from "@/lib/api-client";

const PASSWORD_REGEX = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[^A-Za-z\d]).{10,128}$/;

const loginSchema = z.object({
  email: z.string().trim().email("Enter a valid email address"),
  password: z.string().min(1, "Enter your password"),
});

const registerSchema = z
  .object({
    businessName: z.string().trim().min(2, "Enter your business name").max(120),
    fullName: z.string().trim().min(2, "Enter your full name").max(120),
    email: z.string().trim().email("Enter a valid email address").max(255),
    password: z
      .string()
      .regex(
        PASSWORD_REGEX,
        "Use 10+ characters with uppercase, lowercase, a number and a symbol",
      ),
    passwordConfirm: z.string().min(1, "Confirm your password"),
    category: z.enum(["retail", "clothing", "online", "electronics", "beauty", "other"]),
    country: z.string().trim().min(2, "Country is required").max(64),
    currency: z.string().trim().min(3, "Currency code is required").max(10),
    timezone: z.string().trim().min(2, "Time zone is required").max(64),
    acceptTerms: z.literal(true, { error: "Please accept the terms of service" }),
  })
  .refine((v) => v.password === v.passwordConfirm, {
    path: ["passwordConfirm"],
    message: "Passwords do not match",
  });

type LoginValues = z.infer<typeof loginSchema>;
type RegisterValues = z.infer<typeof registerSchema>;

function PasswordStrength({ password }: { password: string }) {
  const rules = [
    ["10+ characters", password.length >= 10],
    ["Uppercase & lowercase", /[A-Z]/.test(password) && /[a-z]/.test(password)],
    ["Number", /\d/.test(password)],
    ["Symbol", /[^A-Za-z\d]/.test(password)],
  ] as const;

  return (
    <ul className="grid grid-cols-2 gap-1.5 pt-1 text-xs" aria-label="Password requirements">
      {rules.map(([label, ok]) => (
        <li key={label} className={`flex items-center gap-1.5 ${ok ? "text-emerald" : "text-muted"}`}>
          <Check className={`size-3.5 shrink-0 ${ok ? "opacity-100" : "opacity-30"}`} aria-hidden />
          {label}
        </li>
      ))}
    </ul>
  );
}

export function AuthForm({ mode }: { mode: "login" | "register" }) {
  const router = useRouter();
  const params = useSearchParams();
  const { status, login, register: registerAccount } = useAuth();
  const [serverError, setServerError] = useState<string | null>(null);
  const [showPw, setShowPw] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);

  const nextPath = safeRedirectPath(params.get("next"), "/app");

  useEffect(() => {
    if (status === "authenticated") {
      router.replace(nextPath);
    }
  }, [status, router, nextPath]);

  const loginForm = useForm<LoginValues>({ resolver: zodResolver(loginSchema) });
  const regForm = useForm<RegisterValues>({
    resolver: zodResolver(registerSchema),
    defaultValues: {
      category: "clothing",
      country: "LK",
      currency: "LKR",
      timezone: "Asia/Colombo",
    },
  });

  const watchedPw = regForm.watch("password") ?? "";

  const onLogin = loginForm.handleSubmit(async (v) => {
    setServerError(null);
    try {
      const res = await login(v.email, v.password);
      toast(`Welcome back, ${res.user.fullName}`);
      router.push(nextPath);
    } catch (err) {
      setServerError(err instanceof ApiError ? err.message : "Unable to sign in right now.");
    }
  });

  const onRegister = regForm.handleSubmit(async (v) => {
    setServerError(null);
    try {
      const res = await registerAccount(v);
      toast(`Workspace "${res.activeTenant.name}" created`);
      router.push("/app");
    } catch (err) {
      setServerError(err instanceof ApiError ? err.message : "Unable to create your workspace right now.");
    }
  });

  if (mode === "login") {
    return (
      <form noValidate onSubmit={onLogin} className="space-y-4">
        {serverError && (
          <div role="alert" className="rounded-xl border border-danger/30 bg-[#f7e5e2] p-3 text-sm text-danger">
            {serverError}
          </div>
        )}
        <Field label="Email address" error={loginForm.formState.errors.email?.message}>
          {(f) => <Input {...f} type="email" autoComplete="email" inputMode="email" {...loginForm.register("email")} />}
        </Field>
        <Field label="Password" error={loginForm.formState.errors.password?.message}>
          {(f) => (
            <div className="relative">
              <Input
                {...f}
                type={showPw ? "text" : "password"}
                autoComplete="current-password"
                className="pr-12"
                {...loginForm.register("password")}
              />
              <button
                type="button"
                aria-label={showPw ? "Hide password" : "Show password"}
                onClick={() => setShowPw((s) => !s)}
                className="absolute right-1 top-1/2 grid size-10 -translate-y-1/2 place-items-center rounded-lg text-charcoal/60 hover:text-charcoal"
              >
                {showPw ? <EyeOff className="size-4" aria-hidden /> : <Eye className="size-4" aria-hidden />}
              </button>
            </div>
          )}
        </Field>
        <Button type="submit" size="lg" className="w-full" disabled={loginForm.formState.isSubmitting}>
          {loginForm.formState.isSubmitting ? (
            <>
              <Loader2 className="size-4 animate-spin" aria-hidden /> Signing in…
            </>
          ) : (
            "Sign in"
          )}
        </Button>
        <div className="space-y-2 pt-2 text-center text-sm text-muted">
          <p>
            New to Velnora?{" "}
            <Link href="/register" className="font-medium text-emerald underline">
              Register your business
            </Link>
          </p>
          <p className="text-xs">
            Just exploring?{" "}
            <Link href="/demo/app" className="font-medium text-charcoal underline">
              Open the public interactive demo
            </Link>
          </p>
        </div>
      </form>
    );
  }

  return (
    <form noValidate onSubmit={onRegister} className="space-y-4">
      {serverError && (
        <div role="alert" className="rounded-xl border border-danger/30 bg-[#f7e5e2] p-3 text-sm text-danger">
          {serverError}
        </div>
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Business name" error={regForm.formState.errors.businessName?.message}>
          {(f) => <Input {...f} autoComplete="organization" placeholder="e.g. Ceylon Loom" {...regForm.register("businessName")} />}
        </Field>
        <Field label="Owner full name" error={regForm.formState.errors.fullName?.message}>
          {(f) => <Input {...f} autoComplete="name" placeholder="e.g. Amaya Perera" {...regForm.register("fullName")} />}
        </Field>
      </div>
      <Field label="Work email" error={regForm.formState.errors.email?.message}>
        {(f) => <Input {...f} type="email" autoComplete="email" inputMode="email" {...regForm.register("email")} />}
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Password" error={regForm.formState.errors.password?.message}>
          {(f) => (
            <div className="relative">
              <Input
                {...f}
                type={showPw ? "text" : "password"}
                autoComplete="new-password"
                className="pr-12"
                {...regForm.register("password")}
              />
              <button
                type="button"
                aria-label={showPw ? "Hide password" : "Show password"}
                onClick={() => setShowPw((s) => !s)}
                className="absolute right-1 top-1/2 grid size-10 -translate-y-1/2 place-items-center rounded-lg text-charcoal/60 hover:text-charcoal"
              >
                {showPw ? <EyeOff className="size-4" aria-hidden /> : <Eye className="size-4" aria-hidden />}
              </button>
            </div>
          )}
        </Field>
        <Field label="Confirm password" error={regForm.formState.errors.passwordConfirm?.message}>
          {(f) => (
            <div className="relative">
              <Input
                {...f}
                type={showConfirm ? "text" : "password"}
                autoComplete="new-password"
                className="pr-12"
                {...regForm.register("passwordConfirm")}
              />
              <button
                type="button"
                aria-label={showConfirm ? "Hide confirmation password" : "Show confirmation password"}
                onClick={() => setShowConfirm((s) => !s)}
                className="absolute right-1 top-1/2 grid size-10 -translate-y-1/2 place-items-center rounded-lg text-charcoal/60 hover:text-charcoal"
              >
                {showConfirm ? <EyeOff className="size-4" aria-hidden /> : <Eye className="size-4" aria-hidden />}
              </button>
            </div>
          )}
        </Field>
      </div>
      <PasswordStrength password={watchedPw} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Business category">
          {(f) => (
            <Select {...f} {...regForm.register("category")}>
              <option value="clothing">Clothing store</option>
              <option value="retail">Retail shop</option>
              <option value="online">Online seller</option>
              <option value="electronics">Electronics</option>
              <option value="beauty">Beauty & wellness</option>
              <option value="other">Other</option>
            </Select>
          )}
        </Field>
        <Field label="Country" error={regForm.formState.errors.country?.message}>
          {(f) => (
            <Select {...f} {...regForm.register("country")}>
              <option value="LK">Sri Lanka (LK)</option>
              <option value="SG">Singapore (SG)</option>
              <option value="GB">United Kingdom (GB)</option>
              <option value="US">United States (US)</option>
              <option value="AU">Australia (AU)</option>
            </Select>
          )}
        </Field>
        <Field label="Default currency" error={regForm.formState.errors.currency?.message}>
          {(f) => (
            <Select {...f} {...regForm.register("currency")}>
              <option value="LKR">LKR — Sri Lankan Rupee</option>
              <option value="USD">USD — US Dollar</option>
              <option value="GBP">GBP — British Pound</option>
              <option value="SGD">SGD — Singapore Dollar</option>
            </Select>
          )}
        </Field>
        <Field label="Time zone" error={regForm.formState.errors.timezone?.message}>
          {(f) => (
            <Select {...f} {...regForm.register("timezone")}>
              <option value="Asia/Colombo">Asia/Colombo (UTC+5:30)</option>
              <option value="Asia/Singapore">Asia/Singapore (UTC+8)</option>
              <option value="Europe/London">Europe/London (UTC+0)</option>
              <option value="America/New_York">America/New_York (UTC-5)</option>
            </Select>
          )}
        </Field>
      </div>
      <div>
        <label className="flex min-h-11 items-start gap-3 text-sm">
          <input type="checkbox" className="mt-1 size-5 accent-emerald" {...regForm.register("acceptTerms")} />
          <span>I accept the Velnora Terms of Service and understand this creates an isolated business workspace.</span>
        </label>
        {regForm.formState.errors.acceptTerms && (
          <p role="alert" className="text-xs text-danger">{regForm.formState.errors.acceptTerms.message}</p>
        )}
      </div>
      <Button type="submit" size="lg" className="w-full" disabled={regForm.formState.isSubmitting}>
        {regForm.formState.isSubmitting ? (
          <>
            <Loader2 className="size-4 animate-spin" aria-hidden /> Creating workspace…
          </>
        ) : (
          "Create business workspace"
        )}
      </Button>
      <div className="space-y-2 pt-1 text-center text-sm text-muted">
        <p>
          Already registered?{" "}
          <Link href="/login" className="font-medium text-emerald underline">
            Sign in
          </Link>
        </p>
        <p className="text-xs">
          Want to explore sample data first?{" "}
          <Link href="/demo/app" className="font-medium text-charcoal underline">
            Try the public interactive demo
          </Link>
        </p>
      </div>
    </form>
  );
}
