/// <reference types="vite/client" />
declare module '*.vue' {
  import type { DefineComponent } from 'vue'
  const component: DefineComponent<{}, {}, any>
  export default component
}

/** Build id embedded by vite.config.ts from <repo root>/version.json; 'dev' when there is none. */
declare const __APP_BUILD__: string
