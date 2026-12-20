export interface PricingBreakdown {
  isInternational: boolean;
  location: string | null;
  yearsExperience: number;
  resumeExperienceRange: string;
  linkedinExperienceRange: string;
  resumePriceInr: number | null;
  resumePriceDisplay: string;
  resumePriceNote: string;
  linkedinPriceInr: number | null;
  linkedinPriceDisplay: string;
  linkedinPriceNote: string;
}

interface ResumePricingTier {
  minYears: number;
  range: string;
  priceInr: number | null;
  display: string;
  note: string;
}

interface LinkedinPricingTier {
  minYears: number;
  range: string;
  priceInr: number;
  display: string;
}

// Spreadsheet pricing rules:
// Resume Only: 0-4 -> Rs 1200-1500, 4-8 -> Rs 2000, 8-15 -> Rs 2200, 15-30 -> Rs 3000, 30+ -> Rs 4000
// LinkedIn Add-on (only when Resume already opted): 0-8 -> Rs 500, 8-15 -> Rs 800, 15-30 -> Rs 1000, 30+ -> Rs 1500
const RESUME_TIERS: readonly ResumePricingTier[] = [
  {
    minYears: 30,
    range: '30+',
    priceInr: 4000,
    display: 'Rs 4000/- INR',
    note: 'As per the Experience, Customised Resume with a Result Oriented approach attracting opportunities'
  },
  {
    minYears: 15,
    range: '15-30',
    priceInr: 3000,
    display: 'Rs 3000/- INR',
    note: 'As per the Experience, Customised Resume with a Result Oriented approach attracting opportunities'
  },
  {
    minYears: 8,
    range: '8-15',
    priceInr: 2200,
    display: 'Rs 2200/- INR',
    note: 'As per the Experience, Customised Resume with a Result Oriented approach attracting opportunities'
  },
  {
    minYears: 4,
    range: '4-8',
    priceInr: 2000,
    display: 'Rs 2000/- INR',
    note: 'As per the Experience, Customised Resume with a Result Oriented approach attracting opportunities'
  },
  {
    minYears: 0,
    range: '0-4',
    priceInr: null,
    display: 'Rs 1200 - 1500/- INR',
    note: 'From 1200 to 1500 based on complexity — Customised Resume with a Result Oriented approach attracting opportunities'
  }
];

const LINKEDIN_TIERS: readonly LinkedinPricingTier[] = [
  { minYears: 30, range: '30+', priceInr: 1500, display: 'Rs 1500/- INR' },
  { minYears: 15, range: '15-30', priceInr: 1000, display: 'Rs 1000/- INR' },
  { minYears: 8, range: '8-15', priceInr: 800, display: 'Rs 800/- INR' },
  { minYears: 0, range: '0-8', priceInr: 500, display: 'Rs 500/- INR' }
];

export interface CalculatePricingOptions {
  isInternational?: boolean;
  location?: string | null;
}

export function calculatePricing(
  yearsExperience: number,
  options: CalculatePricingOptions = {}
): PricingBreakdown {
  const safeYears =
    Number.isFinite(yearsExperience) && yearsExperience > 0 ? Math.round(yearsExperience) : 0;
  const location = options.location?.trim() || null;
  const isInternational = Boolean(options.isInternational);

  const resumeTier =
    RESUME_TIERS.find((tier) => safeYears >= tier.minYears) ??
    RESUME_TIERS[RESUME_TIERS.length - 1]!;
  const linkedinTier =
    LINKEDIN_TIERS.find((tier) => safeYears >= tier.minYears) ??
    LINKEDIN_TIERS[LINKEDIN_TIERS.length - 1]!;

  if (isInternational) {
    const contextLabel = [location ?? 'International', `${safeYears} yrs exp`].join(', ');
    return {
      isInternational: true,
      location,
      yearsExperience: safeYears,
      resumeExperienceRange: resumeTier.range,
      linkedinExperienceRange: linkedinTier.range,
      resumePriceInr: null,
      resumePriceDisplay: `[VERIFY INTERNATIONAL PRICING — ${contextLabel}]`,
      resumePriceNote:
        'Customised Resume aligned to international hiring & regional ATS standards',
      linkedinPriceInr: null,
      linkedinPriceDisplay: `[VERIFY INTERNATIONAL ADD-ON PRICING — ${contextLabel}]`,
      linkedinPriceNote:
        'Only when Resume already opted — Help you Position yourself and stand out globally'
    };
  }

  return {
    isInternational: false,
    location,
    yearsExperience: safeYears,
    resumeExperienceRange: resumeTier.range,
    linkedinExperienceRange: linkedinTier.range,
    resumePriceInr: resumeTier.priceInr,
    resumePriceDisplay: resumeTier.display,
    resumePriceNote: resumeTier.note,
    linkedinPriceInr: linkedinTier.priceInr,
    linkedinPriceDisplay: linkedinTier.display,
    linkedinPriceNote:
      'Only when Resume already opted — Help you Position yourself and will make stand out from the crowd'
  };
}
