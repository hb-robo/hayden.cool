// Dates are logged in local time, so a late game isn't filed under tomorrow.
export const TIME_ZONE = "America/New_York";

export function today() {
  // en-CA formats as YYYY-MM-DD.
  return new Intl.DateTimeFormat("en-CA", { timeZone: TIME_ZONE }).format(new Date());
}
