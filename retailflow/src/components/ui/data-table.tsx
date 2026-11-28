"use client";

import { useMemo, useState } from "react";
import { ArrowDown, ArrowUp, ChevronLeft, ChevronRight, Search } from "lucide-react";
import { cn } from "@/lib/utils";
import { EmptyState, Input } from "./kit";
import { Button } from "./button";

export interface Column<T> {
  key: string;
  header: string;
  cell: (row: T) => React.ReactNode;
  sort?: (row: T) => string | number;
  align?: "right";
  /** Shown as the card title on mobile */
  primary?: boolean;
  hideOnMobile?: boolean;
}

/**
 * Searchable, sortable, paginated table. Below `md` it renders as stacked cards instead of a squeezed table.
 */
export function DataTable<T>({ rows, columns, rowKey, searchText, pageSize = 8, toolbar, empty = "No records match your filters." }: {
  rows: T[]; columns: Column<T>[]; rowKey: (r: T) => string; searchText?: (r: T) => string; pageSize?: number; toolbar?: React.ReactNode; empty?: string;
}) {
  const [q, setQ] = useState("");
  const [sort, setSort] = useState<{ key: string; dir: 1 | -1 } | null>(null);
  const [page, setPage] = useState(0);

  const filtered = useMemo(() => {
    let r = rows;
    if (q && searchText) r = r.filter((x) => searchText(x).toLowerCase().includes(q.toLowerCase()));
    if (sort) {
      const col = columns.find((c) => c.key === sort.key);
      if (col?.sort) r = [...r].sort((a, b) => { const x = col.sort!(a), y = col.sort!(b); return (x > y ? 1 : x < y ? -1 : 0) * sort.dir; });
    }
    return r;
  }, [rows, q, sort, columns, searchText]);

  const pages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const cur = Math.min(page, pages - 1);
  const view = filtered.slice(cur * pageSize, cur * pageSize + pageSize);
  const primary = columns.find((c) => c.primary) ?? columns[0];

  return (
    <div>
      <div className="flex flex-wrap items-center gap-3 border-b border-line p-3 md:p-4">
        {searchText && (
          <div className="relative min-w-0 flex-1 basis-56">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-charcoal/45" aria-hidden />
            <Input aria-label="Search table" placeholder="Search…" value={q} onChange={(e) => { setQ(e.target.value); setPage(0); }} className="pl-10" />
          </div>
        )}
        {toolbar}
      </div>

      {view.length === 0 ? <EmptyState title="Nothing here" body={empty} /> : (
        <>
          <div className="hidden overflow-x-auto md:block">
            <table className="w-full text-[13px]">
              <thead>
                <tr className="border-b border-line text-left text-[11px] uppercase tracking-wider text-muted">
                  {columns.map((c) => (
                    <th key={c.key} scope="col" aria-sort={sort?.key === c.key ? (sort.dir === 1 ? "ascending" : "descending") : undefined} className={cn("px-4 py-2.5 font-semibold", c.align === "right" && "text-right")}>
                      {c.sort ? (
                        <button className="inline-flex min-h-8 items-center gap-1 uppercase tracking-wider hover:text-charcoal" onClick={() => setSort((s) => (s?.key === c.key ? (s.dir === 1 ? { key: c.key, dir: -1 } : null) : { key: c.key, dir: 1 }))}>
                          {c.header}
                          {sort?.key === c.key && (sort.dir === 1 ? <ArrowUp className="size-3" aria-hidden /> : <ArrowDown className="size-3" aria-hidden />)}
                        </button>
                      ) : c.header}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {view.map((r) => (
                  <tr key={rowKey(r)} className="border-b border-line/70 last:border-0 hover:bg-sage/30">
                    {columns.map((c) => <td key={c.key} className={cn("px-4 py-3 align-middle", c.align === "right" && "num text-right")}>{c.cell(r)}</td>)}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <ul className="divide-y divide-line md:hidden">
            {view.map((r) => (
              <li key={rowKey(r)} className="space-y-2 p-4">
                <div className="font-medium">{primary.cell(r)}</div>
                <dl className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-[13px]">
                  {columns.filter((c) => c !== primary && !c.hideOnMobile).map((c) => (
                    <div key={c.key} className="min-w-0"><dt className="text-[11px] uppercase tracking-wider text-muted">{c.header}</dt><dd className="num truncate">{c.cell(r)}</dd></div>
                  ))}
                </dl>
              </li>
            ))}
          </ul>
        </>
      )}

      <div className="flex items-center justify-between gap-3 border-t border-line px-3 py-2.5 text-xs text-muted md:px-4">
        <span className="num">{filtered.length} record{filtered.length === 1 ? "" : "s"}</span>
        <div className="flex items-center gap-1">
          <Button variant="ghost" size="icon" aria-label="Previous page" disabled={cur === 0} onClick={() => setPage(cur - 1)}><ChevronLeft className="size-4" /></Button>
          <span className="num min-w-14 text-center">{cur + 1} / {pages}</span>
          <Button variant="ghost" size="icon" aria-label="Next page" disabled={cur >= pages - 1} onClick={() => setPage(cur + 1)}><ChevronRight className="size-4" /></Button>
        </div>
      </div>
    </div>
  );
}
