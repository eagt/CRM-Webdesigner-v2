/** Password limits. They match `minimum_password_length` in `supabase/config.toml` (the hosted project's setting must be the same). */
export const MIN_PASSWORD_LENGTH = 10;
/** bcrypt ignores everything after 72 bytes, so a longer password would silently be a shorter one. */
export const MAX_PASSWORD_LENGTH = 72;
