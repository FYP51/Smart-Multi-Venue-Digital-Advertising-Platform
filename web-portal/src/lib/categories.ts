// One list of ad categories for the whole portal: the policy screen (M7) bans
// from it and the ad library (M8) tags with it, so the spellings always match
// (venue_policy.category = ad.category, docs/contracts.md section 3).

export const AD_CATEGORIES = [
  { value: "toys", label: "Toys" },
  { value: "beverages", label: "Beverages" },
  { value: "fast_food", label: "Fast food" },
  { value: "energy_drink", label: "Energy drinks" },
  { value: "gaming", label: "Gaming" },
  { value: "fashion", label: "Fashion" },
  { value: "banking", label: "Banking & finance" },
  { value: "entertainment", label: "Entertainment" },
  { value: "education", label: "Education" },
  { value: "health", label: "Health" },
  { value: "electronics", label: "Electronics" },
  { value: "automotive", label: "Automotive" },
  { value: "travel", label: "Travel" },
  { value: "other", label: "Other" },
] as const;

export const CATEGORY_VALUES: string[] = AD_CATEGORIES.map((c) => c.value);

export function categoryLabel(value: string): string {
  return AD_CATEGORIES.find((c) => c.value === value)?.label ?? value;
}

export const VENUE_TYPES = [
  { value: "mall", label: "Mall" },
  { value: "food_court", label: "Food court" },
  { value: "hospital", label: "Hospital" },
  { value: "airport", label: "Airport" },
  { value: "university", label: "University" },
  { value: "cinema", label: "Cinema" },
  { value: "other", label: "Other" },
] as const;

export const VENUE_TYPE_VALUES: string[] = VENUE_TYPES.map((t) => t.value);

export const TARGET_TAGS = ["CHILD", "TEEN", "ADULT", "FAMILY"] as const;
