import type { ServeStaticOptions } from "serve-static";

export interface Compression {
    /** Name advertised in Accept-Encoding. */
    encodingName: string;
    /** File extension without the leading dot. */
    fileExtension: string;
}

export interface ExpressStaticGzipOptions extends Omit<ServeStaticOptions, "acceptRanges" | "index"> {
    /** Additional pre-compressed formats to serve alongside gzip. */
    customCompressions?: Compression[];
    /** Enable Brotli files with the .br extension. */
    enableBrotli?: boolean;
    /** Directory index filename, or false to disable. Defaults to index.html. */
    index?: boolean | string;
    /** @deprecated Use index instead. */
    indexFromEmptyFile?: boolean | string;
    /** Encodings to prefer in the given order when supported by the client. */
    orderPreference?: string[];
    /** Options passed to serve-static. These take precedence over top-level options. */
    serveStatic?: ServeStaticOptions;
}
