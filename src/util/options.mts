import type { ServeStaticOptions } from "serve-static";
import type { ExpressStaticGzipOptions } from "../types.mjs";

const staticOptionKeys = [
    "cacheControl", "dotfiles", "etag", "extensions", "index", "fallthrough",
    "immutable", "lastModified", "maxAge", "redirect", "setHeaders"
] as const;

export function sanitizeOptions(options?: ExpressStaticGzipOptions | null): ExpressStaticGzipOptions {
    const userOptions = options ?? {};
    const sanitizedOptions: ExpressStaticGzipOptions = { index: getIndexValue(userOptions) };

    if (userOptions.enableBrotli !== undefined) {
        sanitizedOptions.enableBrotli = !!userOptions.enableBrotli;
    }
    if (typeof userOptions.customCompressions === "object") {
        sanitizedOptions.customCompressions = userOptions.customCompressions;
    }
    if (typeof userOptions.orderPreference === "object") {
        sanitizedOptions.orderPreference = userOptions.orderPreference;
    }
    if (userOptions.serveStatic !== undefined) {
        sanitizedOptions.serveStatic = userOptions.serveStatic;
    }

    // Older callers may still pass serve-static options at the top level.
    function copyOption<K extends typeof staticOptionKeys[number]>(key: K) {
        const value: ServeStaticOptions[K] = userOptions[key];
        if (value !== undefined && sanitizedOptions.serveStatic?.[key] === undefined) {
            const target = sanitizedOptions.serveStatic ??= {};
            target[key] = value;
        }
    }
    staticOptionKeys.forEach(copyOption);
    return sanitizedOptions;
}

function getIndexValue(options: ExpressStaticGzipOptions) {
    if (options.indexFromEmptyFile === undefined && options.index !== undefined) {
        return options.index;
    } else if (options.index === undefined && options.indexFromEmptyFile !== undefined) {
        return options.indexFromEmptyFile;
    }
    return "index.html";
}
