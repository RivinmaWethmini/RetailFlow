"use client";

import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

const FOREST = "#172620";
const EMERALD = "#1E4D3F";
const CHAMPAGNE = "#C6A469";
const MUTED = "#6A756E";

function formatShortNumber(v: number): string {
  if (Math.abs(v) >= 1_000_000) return `${(v / 1_000_000).toFixed(1)}M`;
  if (Math.abs(v) >= 1_000) return `${(v / 1_000).toFixed(0)}k`;
  return String(Math.round(v));
}

export function SalesTrendChart({
  data,
  currency,
  showProfit,
}: {
  data: Array<{ bucket: string; netSales: number; orders: number; estimatedGrossProfit?: number }>;
  currency: string;
  showProfit: boolean;
}) {
  return (
    <div className="h-72 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ top: 10, right: 16, left: 0, bottom: 0 }}>
          <defs>
            <linearGradient id="velnoraSalesGrad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="5%" stopColor={EMERALD} stopOpacity={0.28} />
              <stop offset="95%" stopColor={EMERALD} stopOpacity={0.02} />
            </linearGradient>
            <linearGradient id="velnoraProfitGrad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="5%" stopColor={CHAMPAGNE} stopOpacity={0.35} />
              <stop offset="95%" stopColor={CHAMPAGNE} stopOpacity={0.03} />
            </linearGradient>
          </defs>
          <CartesianGrid strokeDasharray="3 3" stroke="#E6E1D6" />
          <XAxis dataKey="bucket" tick={{ fontSize: 11, fill: MUTED }} />
          <YAxis tickFormatter={formatShortNumber} tick={{ fontSize: 11, fill: MUTED }} width={52} />
          <Tooltip
            formatter={(value: unknown, name: unknown) => [
              `${currency} ${Math.round(Number(value ?? 0)).toLocaleString()}`,
              String(name ?? ""),
            ]}
            contentStyle={{ borderRadius: 12, borderColor: "#E6E1D6", fontSize: 12 }}
          />
          <Legend wrapperStyle={{ fontSize: 12 }} />
          <Area
            type="monotone"
            dataKey="netSales"
            name="Net sales"
            stroke={EMERALD}
            strokeWidth={2.2}
            fill="url(#velnoraSalesGrad)"
          />
          {showProfit && (
            <Area
              type="monotone"
              dataKey="estimatedGrossProfit"
              name="Est. gross profit"
              stroke={CHAMPAGNE}
              strokeWidth={2}
              fill="url(#velnoraProfitGrad)"
            />
          )}
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

export function AttributeDemandChart({
  data,
  labelKey,
  currency,
}: {
  data: Array<Record<string, string | number>>;
  labelKey: string;
  currency: string;
}) {
  return (
    <div className="h-64 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 10, right: 12, left: 0, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="#E6E1D6" />
          <XAxis dataKey={labelKey} tick={{ fontSize: 11, fill: MUTED }} />
          <YAxis tick={{ fontSize: 11, fill: MUTED }} width={38} />
          <Tooltip
            formatter={(value: unknown, name: unknown) => {
              const label = String(name ?? "");
              if (label.toLowerCase().includes("revenue")) {
                return [`${currency} ${Math.round(Number(value ?? 0)).toLocaleString()}`, label];
              }
              return [Number(value ?? 0).toLocaleString(), label];
            }}
            contentStyle={{ borderRadius: 12, borderColor: "#E6E1D6", fontSize: 12 }}
          />
          <Legend wrapperStyle={{ fontSize: 12 }} />
          <Bar dataKey="unitsSold" name="Units sold" fill={EMERALD} radius={[6, 6, 0, 0]} />
          <Bar dataKey="stockOnHand" name="Stock on hand" fill={CHAMPAGNE} radius={[6, 6, 0, 0]} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

export function RetentionTrendChart({
  data,
}: {
  data: Array<{ month: string; orders: number; activeCustomers: number }>;
}) {
  return (
    <div className="h-64 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 10, right: 12, left: 0, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="#E6E1D6" />
          <XAxis dataKey="month" tick={{ fontSize: 11, fill: MUTED }} />
          <YAxis tick={{ fontSize: 11, fill: MUTED }} width={38} />
          <Tooltip contentStyle={{ borderRadius: 12, borderColor: "#E6E1D6", fontSize: 12 }} />
          <Legend wrapperStyle={{ fontSize: 12 }} />
          <Bar dataKey="orders" name="Orders" fill={FOREST} radius={[6, 6, 0, 0]} />
          <Bar dataKey="activeCustomers" name="Active customers" fill={CHAMPAGNE} radius={[6, 6, 0, 0]} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

export function WhatIfComparisonChart({
  data,
  currency,
}: {
  data: Array<{ metric: string; current: number; simulated: number }>;
  currency: string;
}) {
  return (
    <div className="h-64 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 10, right: 12, left: 0, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="#E6E1D6" />
          <XAxis dataKey="metric" tick={{ fontSize: 11, fill: MUTED }} />
          <YAxis tickFormatter={formatShortNumber} tick={{ fontSize: 11, fill: MUTED }} width={52} />
          <Tooltip
            formatter={(value: unknown, name: unknown) => [
              `${currency} ${Math.round(Number(value ?? 0)).toLocaleString()}`,
              String(name ?? ""),
            ]}
            contentStyle={{ borderRadius: 12, borderColor: "#E6E1D6", fontSize: 12 }}
          />
          <Legend wrapperStyle={{ fontSize: 12 }} />
          <Bar dataKey="current" name="Current baseline" fill="#9BA6A0" radius={[6, 6, 0, 0]} />
          <Bar dataKey="simulated" name="Simulated scenario" fill={EMERALD} radius={[6, 6, 0, 0]} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
