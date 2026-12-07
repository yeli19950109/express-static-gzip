import express from "express";
import serveStaticGzip, { type Compression, type ExpressStaticGzipOptions } from "express-static-gzip";

const compression: Compression = { encodingName: "zstd", fileExtension: "zst" };
const options: ExpressStaticGzipOptions = { customCompressions: [compression] };
express().use(serveStaticGzip("public", options));
