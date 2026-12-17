// Source-level legacy fixtures keep the historical profile. Production builds
// activate both flags in build.mjs; TEMPVS_HISTORICAL_BUILD=1 is test-only.
export const PILOT_PROFILE = false;
export const DAILY_AUTHORITY = false;
