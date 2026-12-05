/* Meridian · © 2026 Silverlight DevTech. All rights reserved. */
// @ts-check
// Built-in list of common IANA zones. Used only when the browser can't list
// its own zones (Intl.supportedValuesOf is missing or empty).

/** @type {readonly string[]} */
export const FALLBACK_ZONES = [
  "Pacific/Honolulu", "America/Anchorage", "America/Los_Angeles", "America/Vancouver", "America/Denver",
  "America/Phoenix", "America/Chicago", "America/Mexico_City", "America/New_York", "America/Toronto",
  "America/Halifax", "America/St_Johns", "America/Sao_Paulo", "America/Argentina/Buenos_Aires",
  "America/Bogota", "America/Lima", "America/Santiago", "America/Caracas", "Atlantic/Azores",
  "UTC", "Europe/London", "Europe/Dublin", "Europe/Lisbon", "Europe/Paris", "Europe/Berlin",
  "Europe/Madrid", "Europe/Rome", "Europe/Amsterdam", "Europe/Brussels", "Europe/Vienna",
  "Europe/Zurich", "Europe/Stockholm", "Europe/Oslo", "Europe/Copenhagen", "Europe/Warsaw",
  "Europe/Prague", "Europe/Budapest", "Europe/Athens", "Europe/Helsinki", "Europe/Bucharest",
  "Europe/Istanbul", "Europe/Kyiv", "Europe/Moscow", "Africa/Casablanca", "Africa/Lagos",
  "Africa/Cairo", "Africa/Johannesburg", "Africa/Nairobi", "Asia/Jerusalem", "Asia/Riyadh",
  "Asia/Dubai", "Asia/Tehran", "Asia/Karachi", "Asia/Kolkata", "Asia/Kathmandu", "Asia/Dhaka",
  "Asia/Bangkok", "Asia/Jakarta", "Asia/Shanghai", "Asia/Hong_Kong", "Asia/Singapore",
  "Asia/Manila", "Asia/Taipei", "Asia/Seoul", "Asia/Tokyo", "Asia/Vladivostok", "Australia/Perth",
  "Australia/Adelaide", "Australia/Darwin", "Australia/Brisbane", "Australia/Sydney",
  "Australia/Melbourne", "Australia/Lord_Howe", "Pacific/Auckland", "Pacific/Chatham",
  "Pacific/Fiji", "Pacific/Tongatapu", "Pacific/Kiritimati",
];
