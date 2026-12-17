export interface PricingBreakdown {
  resumePriceInr: number;
  linkedinPriceInr: number;
  experienceRange: string;
  yearsExperience: number;
}

interface PricingTier {
  minYears: number;
  range: string;
  resumePriceInr: number;
  linkedinPriceInr: number;
}

const PRICING_TIERS: readonly PricingTier[] = [
  { minYears: 12, range: '12+', resumePriceInr: 8000, linkedinPriceInr: 4000 },
  { minYears: 10, range: '10-12', resumePriceInr: 7000, linkedinPriceInr: 3500 },
  { minYears: 8, range: '8-10', resumePriceInr: 6000, linkedinPriceInr: 3000 },
  { minYears: 6, range: '6-8', resumePriceInr: 4000, linkedinPriceInr: 2500 },
  { minYears: 4, range: '4-6', resumePriceInr: 3000, linkedinPriceInr: 2500 },
  { minYears: 0, range: '0-3', resumePriceInr: 2500, linkedinPriceInr: 2000 }
];

export function calculatePricing(yearsExperience: number): PricingBreakdown {
  const safeYears = Number.isFinite(yearsExperience) && yearsExperience > 0 ? yearsExperience : 0;
  const matched =
    PRICING_TIERS.find((tier) => safeYears >= tier.minYears) ??
    PRICING_TIERS[PRICING_TIERS.length - 1]!;

  return {
    resumePriceInr: matched.resumePriceInr,
    linkedinPriceInr: matched.linkedinPriceInr,
    experienceRange: matched.range,
    yearsExperience: safeYears
  };
}
