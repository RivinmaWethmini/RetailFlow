import Link from "next/link";
import { Wordmark } from "@/components/ui/wordmark";
import { ButtonLink } from "@/components/ui/button";

export default function NotFound() {
  return (
    <main id="main" className="grid min-h-dvh place-items-center px-6 py-16 text-center">
      <div className="max-w-md space-y-5">
        <div className="flex justify-center"><Wordmark /></div>
        <h1 className="display-lg">Page not found</h1>
        <p className="text-sm text-muted">The page you asked for isn’t here. Head back to the storefront or open the Velnora prototype.</p>
        <div className="flex flex-wrap justify-center gap-3">
          <ButtonLink href="/">Home</ButtonLink>
          <ButtonLink href="/app" variant="outline">Open dashboard</ButtonLink>
        </div>
        <p className="text-xs text-muted"><Link href="/demo" className="underline">Explore interactive demo</Link></p>
      </div>
    </main>
  );
}
