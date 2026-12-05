/* Meridian · © 2026 Silverlight DevTech. All rights reserved. */
// @ts-check
// The searchable list of IANA time zones.

import { FALLBACK_ZONES } from "../data/zones.js";
import { cityName } from "./format.js";

/**
 * The browser's own list when it has a usable one, else the built-in list.
 * @param {readonly string[] | null | undefined} supported  Intl.supportedValuesOf("timeZone")
 */
export function zoneList(supported) {
  const list = supported && supported.length > 20 ? supported : FALLBACK_ZONES;
  return [...new Set([...list, "UTC"])].sort((a, b) => a.localeCompare(b));
}

/**
 * Case-insensitive search. Every word typed must appear in the zone name,
 * with spaces matching underscores and slashes. Zones whose city starts with
 * the first word come first.
 * @param {readonly string[]} list
 * @param {string} query
 * @param {number} [limit]
 * @returns {string[]}
 */
export function searchZones(list, query, limit = 12) {
  const words = query.toLowerCase().replace(/[_/]/g, " ").split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const hits = list.filter((z) => {
    const text = z.toLowerCase().replace(/[_/]/g, " ");
    return words.every((w) => text.includes(w));
  });
  const first = words[0];
  hits.sort((a, b) => {
    const sa = cityName(a).toLowerCase().startsWith(first) ? 0 : 1;
    const sb = cityName(b).toLowerCase().startsWith(first) ? 0 : 1;
    return sa - sb || a.localeCompare(b);
  });
  return hits.slice(0, limit);
}
