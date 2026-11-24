interface ImportMetaEnv {
  /** The page API's base URL (see .env.example). */
  readonly VITE_API_URL: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
