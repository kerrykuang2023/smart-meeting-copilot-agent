/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** 本地 `vite preview` 等非同源场景下指向 Meeting API 根，如 http://127.0.0.1:3099；Docker/nginx 同源可不设 */
  readonly VITE_API_ORIGIN?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
