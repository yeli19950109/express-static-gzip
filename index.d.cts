import type factory from "./dist/index.mjs" with { "resolution-mode": "import" };

declare const middleware: typeof factory;
declare namespace middleware {
  type Compression = factory.Compression;
  type ExpressStaticGzipOptions = factory.ExpressStaticGzipOptions;
}
export = middleware;
