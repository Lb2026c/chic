import { defineConfig, loadEnv } from "vite";
import uniModule from "@dcloudio/vite-plugin-uni";

const uni = (uniModule as unknown as { default?: typeof uniModule }).default ?? uniModule;

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "");
  const target = env.VITE_BACKEND_TARGET || "http://localhost:3000";
  return {
    plugins: [uni()],
    define: { "import.meta.env.VITE_API_BASE": JSON.stringify(env.VITE_API_BASE || "") },
    server: {
      port: 5173,
      strictPort: true,
      proxy: {
        "/api": { target, changeOrigin: true },
      },
    },
  };
});
