"use client";

import { useCallback, useEffect, useState } from "react";
import { CloudOff, Cloud, RefreshCw, Copy, Trash2, Wifi, WifiOff } from "lucide-react";
import { idbAll, idbClear, idbPut } from "@/lib/idb";
import { syncQueue, type QueuedSale } from "@/domain/offline";
import { Switch, Badge } from "@/components/ui/kit";
import { Button } from "@/components/ui/button";
import { cn, lkr } from "@/lib/utils";

const ITEMS = [
  { name: "Linen Camp Shirt", price: 6900 },
  { name: "Everyday Cotton Tee", price: 2900 },
  { name: "Canvas Tote", price: 3400 },
  { name: "Dad Cap", price: 1900 },
];

interface LogEntry { t: string; msg: string; tone: "info" | "good" | "warn" }
const stamp = () => new Date().toLocaleTimeString("en-GB", { hour12: false });

export function OfflineDemo({ dark = false }: { dark?: boolean }) {
  const [online, setOnline] = useState(true);
  const [queue, setQueue] = useState<QueuedSale[]>([]);
  const [server, setServer] = useState<QueuedSale[]>([]);
  const [basket, setBasket] = useState<number[]>([]);
  const [log, setLog] = useState<LogEntry[]>([]);
  const [supported, setSupported] = useState(true);
  const [last, setLast] = useState<QueuedSale | null>(null);

  const say = useCallback((msg: string, tone: LogEntry["tone"] = "info") => setLog((l) => [{ t: stamp(), msg, tone }, ...l].slice(0, 30)), []);

  const refresh = useCallback(async () => {
    try { setQueue(await idbAll<QueuedSale>("queue")); setServer(await idbAll<QueuedSale>("server")); }
    catch { setSupported(false); }
  }, []);
  useEffect(() => { void refresh(); }, [refresh]);

  const total = basket.reduce((a, i) => a + ITEMS[i].price, 0);
  const mk = (): QueuedSale => ({
    key: `sale-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    createdAt: new Date().toISOString(),
    items: Object.values(basket.reduce<Record<number, { name: string; qty: number; price: number }>>((m, i) => { (m[i] ??= { name: ITEMS[i].name, qty: 0, price: ITEMS[i].price }).qty++; return m; }, {})),
    total,
  });

  async function record() {
    if (!basket.length) return;
    const sale = mk();
    try {
      if (online) {
        await idbPut("server", sale);
        say(`Online: sale ${sale.key.slice(-4)} accepted by the simulated server (${lkr(sale.total)})`, "good");
      } else {
        await idbPut("queue", sale);
        say(`Offline: sale ${sale.key.slice(-4)} saved locally in IndexedDB — queued for sync`, "warn");
      }
      setLast(sale); setBasket([]); await refresh();
    } catch { setSupported(false); say("IndexedDB unavailable in this browser context", "warn"); }
  }

  async function sync() {
    if (!online) { say("Cannot sync while offline", "warn"); return; }
    if (!queue.length) { say("Nothing queued"); return; }
    const rep = syncQueue(queue, server.map((s) => s.key));
    for (const a of rep.accepted) await idbPut("server", a);
    await idbClear("queue");
    say(`Sync complete: ${rep.accepted.length} accepted, ${rep.duplicates.length} duplicate(s) ignored via idempotency key`, rep.duplicates.length ? "warn" : "good");
    await refresh();
  }

  async function duplicate() {
    if (!last) { say("Record a sale first, then replay it", "warn"); return; }
    await idbPut("queue", last);
    say(`Replayed sale ${last.key.slice(-4)} into the queue (simulating a retry after a dropped connection)`, "info");
    await refresh();
  }

  function toggle(v: boolean) {
    setOnline(v);
    say(v ? `Connectivity restored. ${queue.length} queued sale(s) waiting — press “Sync now”.` : "Connection lost. New sales will be stored locally.", v ? "good" : "warn");
  }

  const card = dark ? "border-ivory/15 bg-ivory/[0.05]" : "border-line bg-white";
  const sub = dark ? "text-ivory/65" : "text-muted";

  return (
    <div className="space-y-4">
      <div className={cn("flex flex-wrap items-center justify-between gap-4 rounded-2xl border p-4", card)}>
        <div className="flex items-center gap-3">
          <span className={cn("grid size-11 place-items-center rounded-full", online ? "bg-emerald text-white" : "bg-champagne text-forest")}>{online ? <Wifi className="size-5" aria-hidden /> : <WifiOff className="size-5" aria-hidden />}</span>
          <div><p className="font-medium" aria-live="polite">{online ? "Online" : "Offline — working locally"}</p><p className={cn("text-xs", sub)}>Simulated toggle — your real connection is not changed.</p></div>
        </div>
        <Switch checked={online} onChange={toggle} label="Simulated internet connection" />
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <div className={cn("rounded-2xl border p-4", card)}>
          <h3 className="text-sm font-semibold">1 · Build a sale</h3>
          <div className="mt-3 grid grid-cols-2 gap-2">
            {ITEMS.map((it, i) => <button key={it.name} onClick={() => setBasket((b) => [...b, i])} className={cn("min-h-14 rounded-xl border p-2 text-left text-xs transition-colors", dark ? "border-ivory/20 hover:border-champagne" : "border-charcoal/20 hover:border-emerald")}><span className="block font-medium">{it.name}</span><span className={cn("num", sub)}>{lkr(it.price)}</span></button>)}
          </div>
          <p className="num mt-3 text-sm">{basket.length} item(s) · <strong>{lkr(total)}</strong></p>
          <div className="mt-3 flex gap-2">
            <Button variant={dark ? "champagne" : "primary"} size="sm" onClick={record} disabled={!basket.length}>{online ? "Record sale" : "Save locally"}</Button>
            <Button variant="ghost" size="sm" onClick={() => setBasket([])} disabled={!basket.length} className={dark ? "text-ivory hover:bg-ivory/10" : ""}>Clear</Button>
          </div>
        </div>

        <div className={cn("rounded-2xl border p-4", card)}>
          <h3 className="flex items-center gap-2 text-sm font-semibold"><CloudOff className="size-4" aria-hidden /> 2 · Local queue <Badge tone={queue.length ? "warn" : "neutral"}>{queue.length}</Badge></h3>
          <ul className="mt-3 max-h-40 space-y-1.5 overflow-y-auto text-xs">
            {queue.length === 0 && <li className={sub}>Empty. Go offline and record a sale — it persists across reloads.</li>}
            {queue.map((q, i) => <li key={q.key + i} className={cn("num flex justify-between rounded-lg px-2.5 py-1.5", dark ? "bg-ivory/10" : "bg-sage/50")}><span className="font-mono">{q.key.slice(-8)}</span><span>{lkr(q.total)}</span></li>)}
          </ul>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button variant={dark ? "champagne" : "emerald"} size="sm" onClick={sync} disabled={!online || !queue.length}><RefreshCw className="size-3.5" aria-hidden /> Sync now</Button>
            <Button variant="outline" size="sm" onClick={duplicate} className={dark ? "border-ivory/30 text-ivory hover:bg-ivory/10" : ""}><Copy className="size-3.5" aria-hidden /> Replay last sale</Button>
          </div>
        </div>

        <div className={cn("rounded-2xl border p-4", card)}>
          <h3 className="flex items-center gap-2 text-sm font-semibold"><Cloud className="size-4" aria-hidden /> 3 · Simulated server <Badge tone="good">{server.length}</Badge></h3>
          <ul className="mt-3 max-h-40 space-y-1.5 overflow-y-auto text-xs">
            {server.length === 0 && <li className={sub}>No transactions yet.</li>}
            {server.map((q) => <li key={q.key} className={cn("num flex justify-between rounded-lg px-2.5 py-1.5", dark ? "bg-ivory/10" : "bg-sage/50")}><span className="font-mono">{q.key.slice(-8)}</span><span>{lkr(q.total)}</span></li>)}
          </ul>
          <Button variant="ghost" size="sm" className={cn("mt-3", dark && "text-ivory hover:bg-ivory/10")} onClick={async () => { await idbClear("queue"); await idbClear("server"); setLast(null); setLog([]); await refresh(); }}><Trash2 className="size-3.5" aria-hidden /> Reset demo</Button>
        </div>
      </div>

      <div className={cn("rounded-2xl border p-4", card)}>
        <h3 className="text-sm font-semibold">Event log</h3>
        <ul className="mt-2 max-h-44 space-y-1 overflow-y-auto font-mono text-xs" role="log" aria-live="polite">
          {log.length === 0 && <li className={sub}>Events will appear here.</li>}
          {log.map((l, i) => <li key={i} className={l.tone === "good" ? (dark ? "text-sage" : "text-emerald") : l.tone === "warn" ? (dark ? "text-champagne" : "text-warn") : ""}><span className="opacity-60">{l.t}</span> {l.msg}</li>)}
        </ul>
      </div>
      <p className={cn("text-xs leading-relaxed", sub)}>
        <strong>Local demonstration only.</strong> The “server” above is a set of idempotency keys stored in this browser’s IndexedDB — nothing is transmitted. A real deployment needs server-side idempotency, conflict handling and authenticated sync.{!supported && " IndexedDB is unavailable here, so persistence is disabled."}
      </p>
    </div>
  );
}
