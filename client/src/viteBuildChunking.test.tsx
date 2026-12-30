import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

describe("生产构建分包策略", () => {
  it("将框架、数据、UI 和图表依赖拆为可缓存的独立包，不合并业务页面源码", () => {
    const source = readFileSync(new URL("../../vite.config.ts", import.meta.url), "utf8");
    expect(source).toContain('return "framework-react"');
    expect(source).toContain('return "framework-data"');
    expect(source).toContain('return "framework-ui"');
    expect(source).toContain('return "framework-charts"');
    expect(source).toContain("output: { manualChunks }");
  });

  it("将 commonjsHelpers 固定在 framework-react、clsx 固定在 framework-ui，防止图表包反向形成循环依赖", () => {
    const source = readFileSync(new URL("../../vite.config.ts", import.meta.url), "utf8");
    expect(source).toContain('includes("commonjsHelpers")) return "framework-react"');
    expect(source).toContain('includes("/clsx/")');

    const assetsDir = path.resolve(import.meta.dirname, "../../dist/public/assets");
    if (!existsSync(assetsDir)) return;
    const jsFiles = readdirSync(assetsDir).filter(file => file.endsWith(".js"));
    const graph = new Map<string, string[]>();
    for (const file of jsFiles) {
      const code = readFileSync(path.join(assetsDir, file), "utf8");
      const deps = Array.from(code.matchAll(/from\s*["']\.\/([^"']+)["']/g)).map(match => match[1]);
      graph.set(file, deps);
    }
    const reactChunk = jsFiles.find(file => file.startsWith("framework-react-"));
    if (reactChunk) {
      expect(graph.get(reactChunk)).toEqual([]);
    }
    const visited = new Set<string>();
    const active = new Set<string>();
    const cycles: string[] = [];
    const dfs = (node: string, chain: string[]) => {
      visited.add(node);
      active.add(node);
      for (const next of graph.get(node) ?? []) {
        if (!visited.has(next)) dfs(next, [...chain, next]);
        else if (active.has(next)) cycles.push([...chain, next].join(" -> "));
      }
      active.delete(node);
    };
    for (const file of jsFiles) {
      if (!visited.has(file)) dfs(file, [file]);
    }
    expect(cycles).toEqual([]);
  });
});
