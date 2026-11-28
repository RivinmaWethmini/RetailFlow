import { round2 } from "@/lib/utils";

export interface SimInputs {
  price: number;
  cost: number;
  discountPct: number;
  units: number;
  deliveryPerUnit: number;
  campaignCost: number;
  returnPct: number;
}

export interface SimResult {
  netPrice: number; keptUnits: number; revenue: number; cogs: number; grossProfit: number;
  deliveryTotal: number; contribution: number; marginPct: number; breakEvenUnits: number | null;
}

/**
 * Scenario maths (not a prediction). Assumptions, all visible in the UI:
 *  - returned units are restocked at cost and refunded in full (no revenue, no COGS)
 *  - delivery is paid on every dispatched unit, including later returns
 *  - campaign cost is a fixed one-off spend for the scenario
 */
export function simulate(i: SimInputs): SimResult {
  const price = Math.max(0, i.price), cost = Math.max(0, i.cost), units = Math.max(0, Math.floor(i.units));
  const disc = Math.min(100, Math.max(0, i.discountPct)) / 100;
  const ret = Math.min(100, Math.max(0, i.returnPct)) / 100;
  const netPrice = price * (1 - disc);
  const kept = units * (1 - ret);
  const revenue = netPrice * kept;
  const cogs = cost * kept;
  const grossProfit = revenue - cogs;
  const deliveryTotal = Math.max(0, i.deliveryPerUnit) * units;
  const contribution = grossProfit - deliveryTotal - Math.max(0, i.campaignCost);
  const perOrderedUnit = (netPrice - cost) * (1 - ret) - Math.max(0, i.deliveryPerUnit);
  return {
    netPrice: round2(netPrice), keptUnits: round2(kept), revenue: round2(revenue), cogs: round2(cogs), grossProfit: round2(grossProfit),
    deliveryTotal: round2(deliveryTotal), contribution: round2(contribution),
    marginPct: revenue > 0 ? round2((grossProfit / revenue) * 100) : 0,
    breakEvenUnits: perOrderedUnit > 0 ? Math.ceil(Math.max(0, i.campaignCost) / perOrderedUnit) : null,
  };
}
