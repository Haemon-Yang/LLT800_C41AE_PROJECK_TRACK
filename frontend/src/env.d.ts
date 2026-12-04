interface ImportMetaEnv {
  /** 由 vite.config.ts 從 SUPABASE_URL 注入（公開值）。 */
  readonly VITE_SUPABASE_URL: string | undefined;
  /** 由 vite.config.ts 從 SUPABASE_PUBLISHABLE_KEY 注入（公開值）。 */
  readonly VITE_SUPABASE_PUBLISHABLE_KEY: string | undefined;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
