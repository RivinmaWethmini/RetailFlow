import Link from "next/link";
import { Wordmark } from "@/components/ui/wordmark";

const COLS = [
  { h: "Product", l: [["Features", "/features"], ["Pricing", "/pricing"], ["Interactive demo", "/demo"], ["Demo dashboard", "/demo/app"], ["Workspace sign in", "/login"]] },
  { h: "Solutions", l: [["Retail shops", "/solutions/retail"], ["Clothing stores", "/solutions/clothing-stores"], ["Online sellers", "/solutions/online-sellers"]] },
  { h: "Company", l: [["About", "/about"], ["Contact", "/contact"], ["Sign in", "/login"], ["Start free trial", "/register"]] },
];

export function Footer() {
  return (
    <footer className="on-dark bg-forest text-ivory">
      <div className="container-rf py-16 md:py-24">
        <div className="grid gap-12 md:grid-cols-[1.4fr_2fr]">
          <div>
            <Wordmark tone="ivory" />
            <p className="display-md mt-6 max-w-sm !text-ivory/90">Every sale, every customer, every decision — connected.</p>
          </div>
          <div className="grid grid-cols-2 gap-8 sm:grid-cols-3">
            {COLS.map((c) => (
              <nav key={c.h} aria-label={c.h}>
                <h2 className="text-xs font-semibold uppercase tracking-widest text-champagne">{c.h}</h2>
                <ul className="mt-4 space-y-1">{c.l.map(([t, h]) => <li key={t}><Link href={h} className="inline-flex min-h-10 items-center text-sm text-ivory/75 hover:text-ivory">{t}</Link></li>)}</ul>
              </nav>
            ))}
          </div>
        </div>
        <div className="mt-16 flex flex-col gap-3 border-t border-ivory/15 pt-6 text-xs text-ivory/55 md:flex-row md:justify-between">
          <p>© 2026 Velnora — product prototype. All data shown is fictional and illustrative.</p>
          <p>Pricing is proposed and not final. No integrations with Meta, WhatsApp or couriers are active.</p>
        </div>
      </div>
    </footer>
  );
}
