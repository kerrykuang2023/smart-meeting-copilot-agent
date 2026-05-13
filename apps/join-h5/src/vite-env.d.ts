/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** 非同源部署（如本地 vite preview）时指向 Meeting API 根，例如 http://127.0.0.1:3099；Docker/nginx 同源反代 /api 时可不设置 */
  readonly VITE_API_ORIGIN?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
