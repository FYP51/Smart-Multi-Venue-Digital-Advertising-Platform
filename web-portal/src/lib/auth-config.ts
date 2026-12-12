// Security settings for M6. Each can be changed in .env without touching code
// (SRDS: "proposed, configurable").

function numberFromEnv(name: string, fallback: number): number {
  const value = Number(process.env[name]);
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

/** FR-1.4 / SEC-3: log out after this many minutes without activity. */
export const SESSION_TIMEOUT_MINUTES = numberFromEnv("SESSION_TIMEOUT_MINUTES", 15);

/** SEC-11: lock the account after this many wrong passwords in a row ... */
export const LOGIN_MAX_ATTEMPTS = numberFromEnv("LOGIN_MAX_ATTEMPTS", 5);

/** ... for this many minutes. */
export const LOGIN_LOCK_MINUTES = numberFromEnv("LOGIN_LOCK_MINUTES", 15);

export const SESSION_COOKIE = "session";

/** Minimum password length for new or reset passwords. */
export const MIN_PASSWORD_LENGTH = 8;
