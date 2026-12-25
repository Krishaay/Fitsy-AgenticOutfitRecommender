/**
 * Season derivation config — temperature-range to season mapping.
 * Temperatures are in Celsius.
 * Swap this entire map for region-specific climate profiles without touching any other code.
 */
const SEASON_BANDS = [
  { season: "winter", min: -Infinity, max: 5  },
  { season: "autumn", min: 6,         max: 15 },
  { season: "spring", min: 16,        max: 22 },
  { season: "summer", min: 23,        max: Infinity },
];

/**
 * Derive seasons from an item's wearable temperature range [min, max].
 * Returns every season whose temperature band overlaps the item's range.
 *
 * Examples:
 *   [12, 24]  → ["autumn", "spring", "summer"]
 *   [-5, 10]  → ["winter", "autumn"]
 *   [20, 40]  → ["spring", "summer"]
 *
 * @param {[number, number]} tempRange - [minTemp, maxTemp] in Celsius
 * @returns {string[]}
 */
export function deriveSeasonsFromRange(tempRange) {
  if (!Array.isArray(tempRange) || tempRange.length !== 2) return [];
  const [itemMin, itemMax] = tempRange;
  if (typeof itemMin !== "number" || typeof itemMax !== "number") return [];

  return SEASON_BANDS
    .filter(({ min, max }) => itemMin <= max && itemMax >= min)
    .map(({ season }) => season);
}

export default SEASON_BANDS;
