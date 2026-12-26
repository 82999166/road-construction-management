import { defineConfig } from "vitest/config";
import { loadEnv } from "vite";
import path from "path";

const templateRoot = path.resolve(import.meta.dirname);

export default defineConfig(({ mode }) => {
  // Vitest 不会自动把 .env 注入 process.env，而服务端模块在加载时读取 process.env，
  // 因此在收集测试前先补齐本地环境变量（不覆盖外部已显式传入的值，也不覆盖 NODE_ENV）。
  const fileEnv = loadEnv(mode, templateRoot, "");
  for (const [key, value] of Object.entries(fileEnv)) {
    if (key === "NODE_ENV") continue;
    if (process.env[key] === undefined) process.env[key] = value;
  }

  return {
    root: templateRoot,
    resolve: {
      alias: {
        "@": path.resolve(templateRoot, "client", "src"),
        "@shared": path.resolve(templateRoot, "shared"),
        "@assets": path.resolve(templateRoot, "attached_assets"),
      },
    },
    test: {
      environment: "node",
      include: ["{server,client/src,shared,scripts}/**/*.{test,spec}.{ts,tsx}"],
    },
  };
});
