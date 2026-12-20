import type { FallbackContactExtraction } from '../types.js';

const RESUME_SIGNAL_PATTERN = /(experience|education|skills|work|project|email|phone|summary)/i;
const EMAIL_PATTERN = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g;
const PHONE_PATTERN =
  /(?<![\d.])(?:\+\d{1,3}[\s.-]?)?(?:\(?\d{1,5}\)?[\s.-]?){1,4}\d{3,10}\b/g;

const INDIAN_LOCATION_HINT =
  /\b(india|bharat|bengaluru|bangalore|mumbai|delhi|new delhi|gurgaon|gurugram|noida|hyderabad|chennai|pune|kolkata|ahmedabad|kochi|jaipur|chandigarh|lucknow|indore|surat|nagpur|coimbatore|vadodara|thiruvananthapuram|bhubaneswar|visakhapatnam|karnataka|maharashtra|tamil nadu|telangana|kerala|gujarat|rajasthan|uttar pradesh|west bengal|haryana|punjab)\b/i;

const INTERNATIONAL_LOCATION_HINT =
  /\b(uae|united arab emirates|dubai|abu dhabi|sharjah|saudi arabia|riyadh|jeddah|dammam|qatar|doha|oman|muscat|kuwait|bahrain|singapore|malaysia|kuala lumpur|united kingdom|uk|london|manchester|birmingham|usa|u\.s\.a\.?|united states|new york|san francisco|los angeles|chicago|seattle|austin|boston|texas|california|canada|toronto|vancouver|montreal|australia|sydney|melbourne|brisbane|new zealand|auckland|germany|berlin|munich|frankfurt|france|paris|netherlands|amsterdam|switzerland|zurich|ireland|dublin|japan|tokyo)\b/i;

const EXPLICIT_CITY_COUNTRY_PATTERN =
  /([A-Z][A-Za-z.\s-]{1,28},\s*(?:India|UAE|United Arab Emirates|UK|United Kingdom|USA|United States|Canada|Singapore|Australia|Germany|Saudi Arabia|Qatar|Oman|Kuwait|Bahrain|Ireland|Netherlands|Switzerland|Malaysia|[A-Z]{2}))\b/;

export function isResumeReadable(text: string): boolean {
  const trimmed = text.trim();
  return trimmed.length > 100 && RESUME_SIGNAL_PATTERN.test(trimmed);
}

export function extractEmailFallback(text: string): string | null {
  const matches = text.match(EMAIL_PATTERN);
  return matches?.[0]?.trim() ?? null;
}

export function extractPhoneFallback(text: string): string | null {
  const matches = text.match(PHONE_PATTERN) ?? [];
  for (const raw of matches) {
    const cleaned = raw.trim();
    const digitsOnly = cleaned.replace(/\D/g, '');
    // Reject short codes, pincodes, or year ranges (e.g. 2018-2022 -> 20182022 is 8 digits).
    if (digitsOnly.length < 10 || digitsOnly.length > 15) continue;
    if (/^(?:19|20)\d{2}(?:19|20)\d{2}$/.test(digitsOnly)) continue;
    return cleaned;
  }
  return null;
}

export function extractLocationFallback(text: string): string | null {
  const headerLines = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .slice(0, 25);

  for (const line of headerLines) {
    const labeledMatch = line.match(
      /^(?:location|address|city|based in|current location)\s*[:|-]\s*(.+)$/i
    );
    if (labeledMatch?.[1]) {
      const value = labeledMatch[1].trim().slice(0, 80);
      if (value.length >= 2) return value;
    }
  }

  for (const line of headerLines) {
    const cityCountry = line.match(EXPLICIT_CITY_COUNTRY_PATTERN);
    if (cityCountry?.[1]) {
      return cityCountry[1].trim();
    }
  }

  const headerBlock = headerLines.join(' \n ');
  const intlMatch = headerBlock.match(INTERNATIONAL_LOCATION_HINT);
  if (intlMatch?.[0]) return intlMatch[0].trim();

  const indiaMatch = headerBlock.match(INDIAN_LOCATION_HINT);
  if (indiaMatch?.[0]) return indiaMatch[0].trim();

  return null;
}

export function inferIsInternational(
  location: string | null | undefined,
  phone: string | null | undefined
): boolean {
  const cleanLoc = (location ?? '').trim();
  if (cleanLoc) {
    if (INTERNATIONAL_LOCATION_HINT.test(cleanLoc)) return true;
    if (INDIAN_LOCATION_HINT.test(cleanLoc)) return false;
  }

  const cleanPhone = (phone ?? '').trim();
  if (cleanPhone.startsWith('+')) {
    const digits = cleanPhone.replace(/\D/g, '');
    if (!digits.startsWith('91') && digits.length >= 8) {
      return true;
    }
    if (digits.startsWith('91') && digits.length >= 12) {
      return false;
    }
  }

  return false;
}

export function extractExperienceYearsFallback(text: string): number {
  const patterns: RegExp[] = [
    /(\d{1,2})\s*\+?\s*years?[\s\w]{0,25}experience/gi,
    /experience[\s:\w]{0,25}(\d{1,2})\s*\+?\s*years?/gi
  ];

  let maxYears = 0;
  for (const pattern of patterns) {
    for (const match of text.matchAll(pattern)) {
      const parsed = Number.parseInt(match[1] ?? '', 10);
      if (Number.isFinite(parsed) && parsed > maxYears && parsed < 50) {
        maxYears = parsed;
      }
    }
  }
  return maxYears;
}

export function extractContactFallback(text: string): FallbackContactExtraction {
  const phone = extractPhoneFallback(text);
  const location = extractLocationFallback(text);
  return {
    email: extractEmailFallback(text),
    phone,
    location,
    isInternational: inferIsInternational(location, phone),
    yearsExperience: extractExperienceYearsFallback(text)
  };
}
