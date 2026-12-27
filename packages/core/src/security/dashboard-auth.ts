export const defaultSessionMinutes = 480;

export interface DashboardAuthStatus {
  mode: "local" | "remote";
  enabled: boolean;
  hasPassword: boolean;
  authenticated: boolean;
  setupRequired: boolean;
  sessionMinutes: number;
  expiresAt?: number;
}

export function validDashboardSecret(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length > 0 &&
    value.length <= 256 &&
    [...value].length <= 128 &&
    !/[\p{Cc}\p{Cs}]/u.test(value)
  );
}

export function dashboardPasswordError(value: unknown): string | undefined {
  if (!validDashboardSecret(value) || [...value.trim()].length < 15)
    return "Use a password of 15–128 characters without control characters.";
}

export function validSessionMinutes(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    value >= 5 &&
    value <= 1440
  );
}
