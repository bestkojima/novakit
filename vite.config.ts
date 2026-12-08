import { fileURLToPath, URL } from "node:url"
import react from "@vitejs/plugin-react"
import { defineConfig } from "vite"

// 本地联调默认关闭；凭据仅为 FastAPI 确定性演示的两个测试身份。
const demoPort = process.env.NOVAKIT_DEV_AGUI_PORT
const workbenchPort = process.env.NOVAKIT_WORKBENCH_PORT
if (workbenchPort && (!/^\d{2,5}$/.test(workbenchPort) || Number(workbenchPort) > 65535 || Number(workbenchPort) < 1)) {
  throw new Error("NOVAKIT_WORKBENCH_PORT must be a local TCP port")
}
const demoAccount = process.env.NOVAKIT_LOCAL_DEMO_ACCOUNT
if (demoPort && (!/^\d{2,5}$/.test(demoPort) || Number(demoPort) > 65535)) {
  throw new Error("NOVAKIT_DEV_AGUI_PORT must be a local TCP port")
}
if (demoAccount && (!demoPort || !["alice", "bob"].includes(demoAccount))) {
  throw new Error("Use alice/bob with a configured local NovaKit backend")
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
      "@openuidev/devtools": fileURLToPath(new URL("./src/lib/openui-devtools-disabled.tsx", import.meta.url)),
    },
  },
  build: {
    rolldownOptions: {
      input: {
        main: fileURLToPath(new URL("./index.html", import.meta.url)),
        workbench: fileURLToPath(new URL("./workbench/index.html", import.meta.url)),
        components: fileURLToPath(new URL("./components/index.html", import.meta.url)),
      },
    },
  },
  optimizeDeps: { exclude: ["@openuidev/react-lang"] },
  server: {
    proxy: {
      ...(workbenchPort ? {
        "/workbench-api": {
          target: `http://127.0.0.1:${workbenchPort}`,
          changeOrigin: true,
        },
      } : {}),
      // 浏览器直连本地模型服务会被 CORS 拦住（预检 OPTIONS 返回 405）。
      // 这里让 dev server 代理一层：同源请求 → Vite → 后端，浏览器就看不到跨域了。
      "/llm": {
        target: "http://127.0.0.1:8788",
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/llm/, ""),
      },
      // AG-UI 后端：POST /agui/agent → SSE 流。
      // 关键是不能缓冲 —— 攒满才吐等于没做流式，所以显式关掉压缩与缓存。
      "/agui": {
        target: `http://127.0.0.1:${demoPort ?? "8789"}`,
        changeOrigin: true,
        rewrite: demoPort ? undefined : (path) => path.replace(/^\/agui/, ""),
        configure: (proxy) => {
          if (demoAccount) {
            proxy.on("proxyReq", (proxyReq) => {
              proxyReq.setHeader("authorization", `Bearer novakit-local-${demoAccount}`)
            })
          }
          proxy.on("proxyRes", (proxyRes) => {
            proxyRes.headers["cache-control"] = "no-cache, no-transform"
            proxyRes.headers["x-accel-buffering"] = "no"
          })
        },
      },
    },
  },
})
