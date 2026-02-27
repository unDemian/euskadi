import { defineConfig } from "tsup";

export default defineConfig({
  entry: {
    "main/index": "src/main/index.ts",
    "preload/index": "src/preload/index.ts"
  },
  format: ["cjs"],
  sourcemap: true,
  clean: process.env.TSUP_NO_CLEAN !== "1",
  dts: false,
  target: "node20",
  outDir: "dist",
  splitting: false,
  shims: false,
  external: ["electron"]
});
