// Produce CommonJS entry points from the same JavaScript that ESM consumers use.
export default {
  input: "dist/index.mjs",
  external: [/^node:/, "mime-types", "parseurl", "serve-static", "vary"],
  output: {
    dir: "dist",
    format: "cjs",
    preserveModules: true,
    entryFileNames: "[name].cjs",
    exports: "auto",
    interop: "auto"
  }
};
