import fs from "node:fs/promises";
import { resolve } from "node:path";
import type { NextFunction, Request, RequestHandler, Response } from "express";
import mime from "mime-types";
import parseUrl from "parseurl";
import serveStatic from "serve-static";
import vary from "vary";
import { findEncoding } from "./util/encoding-selection.mjs";
import { sanitizeOptions } from "./util/options.mjs";
import type { Compression, ExpressStaticGzipOptions } from "./types.mjs";

export type { Compression, ExpressStaticGzipOptions } from "./types.mjs";
export default expressStaticGzipMiddleware;

// Preserve the option types available on the callable CommonJS export.
declare namespace expressStaticGzipMiddleware {
  export type Compression = import("./types.mjs").Compression;
  export type ExpressStaticGzipOptions = import("./types.mjs").ExpressStaticGzipOptions;
}

function sendBadRequest(res: Response, message: string) {
  if (typeof res.status === "function" && typeof res.send === "function") {
    res.status(400).send(message);
    return;
  }

  res.statusCode = 400;

  if (typeof res.setHeader === "function") {
    res.setHeader("Content-Type", "text/plain; charset=utf-8");
  }

  res.end(message);
}

/** Serve pre-compressed files alongside the originals in the given root directory. */
function expressStaticGzipMiddleware(root: string, options?: ExpressStaticGzipOptions): RequestHandler {
  let opts = sanitizeOptions(options);
  let serveStaticMiddleware = serveStatic(root, opts.serveStatic);
  const rootPath = resolve(root);
  const compressions: Compression[] = [];
  const files: Record<string, { compressions: Compression[] }> = {};
  let scanComplete = false;
  let scanError: unknown;

  registerCompressionsFromOptions();
  findCompressedFilesInDirectory(rootPath).then(
    () => { scanComplete = true; },
    error => { scanError = error; }
  );

  return expressStaticGzip;

  function expressStaticGzip(req: Request, res: Response, next: NextFunction) {
    let originalURL = req.url;
    changeUrlFromDirectoryToIndexFile(req);

    let clientsAcceptedEncodings = req.headers["accept-encoding"];

    let path = "";
    try {
      path = decodeURIComponent(req.path);
    } catch (e) {
      sendBadRequest(res, e instanceof Error ? e.message : String(e));
      return;
    }

    if (scanError) {
      req.url = originalURL;
      return next(scanError);
    }

    const fileWithMatchingPath = scanComplete && files[path];
    if (!scanComplete || fileWithMatchingPath) {
      vary(res, "Accept-Encoding");
    }

    if (fileWithMatchingPath) {
      let compression = findEncoding(
        clientsAcceptedEncodings,
        fileWithMatchingPath.compressions,
        opts.orderPreference
      );
      if (compression) {
        convertToCompressedRequest(req, res, compression);
      }
    }

    serveStaticMiddleware(req, res, function (err) {
      req.url = originalURL;
      next(err);
    });
  }

  function registerCompressionsFromOptions() {
    if (opts.customCompressions && opts.customCompressions.length > 0) {
      for (let customCompression of opts.customCompressions) {
        registerCompression(
          customCompression.encodingName,
          customCompression.fileExtension
        );
      }
    }

    if (opts.enableBrotli) {
      registerCompression("br", "br");
    }

    registerCompression("gzip", "gz");
  }

  function convertToCompressedRequest(req: Request, res: Response, compression: Compression) {
    let type = mime.lookup(req.path);
    let charset = type && mime.charsets.lookup(type);
    let search = req.url.split("?").splice(1).join("?");

    if (search !== "") {
      search = "?" + search;
    }

    req.url = req.path + compression.fileExtension + search;
    res.setHeader("Content-Encoding", compression.encodingName);
    res.setHeader(
      "Content-Type",
      type + (charset ? "; charset=" + charset : "")
    );
  }

  function changeUrlFromDirectoryToIndexFile(req: Request) {
    const parts = req.url.split('?');
    if (opts.index && parts[0].endsWith("/") && parseUrl.original(req)?.pathname?.endsWith("/")) {
      parts[0] += opts.index;
      req.url = parts.length > 1 ? parts.join('?') : parts[0];
    }
  }

  async function findCompressedFilesInDirectory(directoryPath: string): Promise<void> {
    let entries;
    try {
      entries = await fs.readdir(directoryPath, { withFileTypes: true });
    } catch (err) {
      if (err instanceof Error && "code" in err && err.code === "ENOENT") return;
      throw err;
    }

    for (const entry of entries) {
      const filePath = directoryPath + "/" + entry.name;
      const stats = entry.isSymbolicLink() ? await fs.stat(filePath) : entry;
      if (stats.isDirectory()) {
        await findCompressedFilesInDirectory(filePath);
      } else {
        addMatchingCompressionsToFile(entry.name, filePath);
      }
    }
  }

  function addMatchingCompressionsToFile(fileName: string, fullFilePath: string) {
    for (let compression of compressions) {
      if (fileName.endsWith(compression.fileExtension)) {
        addCompressionToFile(fullFilePath, compression);
        return;
      }
    }
  }

  function addCompressionToFile(filePath: string, compression: Compression) {
    let srcFilePath = filePath
      .replace(rootPath, "")
      .replace(compression.fileExtension, "");
    let existingFile = files[srcFilePath];
    if (!existingFile) {
      files[srcFilePath] = { compressions: [compression] };
    } else {
      existingFile.compressions.push(compression);
    }
  }

  function registerCompression(encodingName: string, fileExtension: string) {
    if (!compressions.some(compression => compression.encodingName === encodingName)) {
      compressions.push({ encodingName, fileExtension: "." + fileExtension });
    }
  }
}
