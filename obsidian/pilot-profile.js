// Ordinary source and builds keep the historical profile. The beta
// bundler replaces this module, never a setting persisted in the vault.
export const PILOT_PROFILE = false;

// Beta.4 only: the current daily is authoritative, never a shadow plan.
export const DAILY_AUTHORITY = false;
