import express = require("express");
import serveStaticGzip = require("express-static-gzip");

const options: serveStaticGzip.ExpressStaticGzipOptions = { enableBrotli: true };
express().use(serveStaticGzip("public", options));
