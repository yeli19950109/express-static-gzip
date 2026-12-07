import { createRequire } from 'node:module';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs/promises';
import chai from 'chai';
import express from 'express';
import requestClient from 'request';
import serveStaticGzip from 'express-static-gzip';

const { expect } = chai;
const __dirname = dirname(fileURLToPath(import.meta.url));
const request = requestClient.defaults({ followRedirect: false });

describe('End to end', function () {
    let server;

    afterEach(function () {
        server.close();
    });

    it('should serve gzip through the CommonJS package entry', async function () {
        const require = createRequire(import.meta.url);
        const app = express();
        app.use(require('express-static-gzip')(__dirname + '/wwwroot'));
        server = app.listen(8181);

        const resp = await waitForResponse('/index.html', { 'accept-encoding': 'gzip' },
            response => response.headers['content-encoding'] === 'gzip');
        expect(resp.body).to.equal('index.html.gz');
    });

    it('should serve originals until the entire compression index is ready', async function () {
        const readdir = fs.readdir;
        let releaseScan;
        const gate = new Promise(resolve => { releaseScan = resolve; });
        let markPaused;
        const paused = new Promise(resolve => { markPaused = resolve; });
        fs.readdir = async function (path, options) {
            const entries = await readdir(path, options);
            if (path === __dirname) {
                // Visit wwwroot before pausing at its sibling.
                return entries.sort((a, b) => a.name.localeCompare(b.name));
            }
            if (path === __dirname + '/wwwroot.gzipped') {
                markPaused();
                await gate;
            }
            return entries;
        };

        try {
            const app = express();
            app.use((req, res, next) => {
                res.vary('Origin');
                next();
            });
            app.use(serveStaticGzip(__dirname));
            server = app.listen(8181);
            await paused;

            const gzip = { 'accept-encoding': 'gzip' };
            const index = '/wwwroot/?v=1';
            const gzipOnly = '/wwwroot/filename%20with%20spaces.txt';
            const original = await requestFile(index, gzip);
            expect(original.statusCode).to.equal(200);
            expect(original.body).to.equal('index.html');
            expect(original.headers['content-encoding']).to.be.undefined;
            expect(original.headers.vary).to.equal('Origin, Accept-Encoding');
            expect((await requestFile(gzipOnly, gzip)).statusCode).to.equal(404);

            releaseScan();
            const compressed = await waitForResponse(index, gzip, resp => resp.headers['content-encoding'] === 'gzip');
            expect(compressed.body).to.equal('index.html.gz');
            expect((await requestFile(gzipOnly, gzip)).body).to.equal('"filename with spaces.txt.gz"');
        } finally {
            fs.readdir = readdir;
            releaseScan();
        }
    });

    it('should forward a startup scan error to Express', async function () {
        const app = express();
        app.use(serveStaticGzip(__dirname + '/wwwroot/index.html'));
        app.use((err, req, res, next) => res.status(500).send(err.code));
        server = app.listen(8181);

        const resp = await waitForResponse('/', {}, resp => resp.statusCode === 500);
        expect(resp.statusCode).to.equal(500);
        expect(resp.body).to.equal('ENOTDIR');
    });

    it('should contain right headers', async function () {
        await setupServer();

        return requestFile('/', { 'accept-encoding': 'gzip' }).then(resp => {
            expect(resp.statusCode).to.equal(200);
            expect(resp.headers['vary']).to.equal('Accept-Encoding');
            expect(resp.headers['content-encoding']).to.equal('gzip');
            expect(resp.headers['content-type']).to.equal('text/html; charset=UTF-8');
        });
    });

    it('should return file not found', async function () {
        await setupServer();

        return requestFile('/notFound.html').then(resp => {
            expect(resp.statusCode).to.equal(404);
        });
    });

    it('should handle index option false', async function () {
        await setupServer({ index: false });

        return requestFile('/').then(resp => {
            expect(resp.statusCode).to.equal(404);
        });
    });

    it('should handle index option false, serveStatic.index overwritten', async function () {
        await setupServer({ index: false, serveStatic: { index: "index.html" } });

        return requestFile('/').then(resp => {
            expect(resp.statusCode).to.equal(200);
            expect(resp.body).to.equal("index.html")
        });
    });

    it('should handle index option default', async function () {
        await setupServer();

        return requestFile('/', { 'accept-encoding': 'gzip' }).then(resp => {
            expect(resp.statusCode).to.equal(200);
            expect(resp.body).to.equal('index.html.gz');
        });
    });

    it('should handle index option default with queryargs', async function () {
        await setupServer();

        return requestFile('/?foo=bar', { 'accept-encoding': 'gzip' }).then(resp => {
            expect(resp.statusCode).to.equal(200);
            expect(resp.body).to.equal('index.html.gz');
        });
    });

    it('should handle index option set', async function () {
        await setupServer({ index: 'main.js', enableBrotli: true });

        return requestFile('/', { 'accept-encoding': 'br' }).then(resp => {
            expect(resp.statusCode).to.equal(200);
            expect(resp.body).to.equal('main.js.br');
        });
    });

    it('should redirect to a directory with trailing slash with non-root mount', async function () {
        await setupServer(null, null, '/custom');
        return requestFile('/custom', { 'accept-encoding': 'br' }).then(resp => {
            expect(resp.statusCode).to.equal(301);
            expect(resp.headers['location']).to.equal('/custom/');
        });
    });

    it('should serve compressed index with non-root mount', async function () {
        await setupServer(null, null, '/custom');
        return requestFile('/custom/', { 'accept-encoding': 'gzip' }).then(resp => {
            expect(resp.statusCode).to.equal(200);
            expect(resp.body).to.equal('index.html.gz');
        });
    });

    it('should serve compressed file with non-root mount', async function () {
        await setupServer({ enableBrotli: true }, null, '/custom');
        return requestFile('/custom/main.js', { 'accept-encoding': 'br ' }).then(resp => {
            expect(resp.statusCode).to.equal(200);
            expect(resp.body).to.equal('main.js.br');
        });
    });

    it('should not serve brotli if not enabled', async function () {
        await setupServer();

        return requestFile('/', { 'accept-encoding': 'br' }).then(resp => {
            expect(resp.statusCode).to.equal(200);
            expect(resp.body).to.equal('index.html');
        });
    });

    it('should not serve brotli, but gzip', async function () {
        await setupServer();

        return requestFile('/', { 'accept-encoding': 'br,gzip' }).then(resp => {
            expect(resp.statusCode).to.equal(200);
            expect(resp.body).to.equal('index.html.gz');
        });
    });

    it('should serve brotli', async function () {
        await setupServer({ enableBrotli: true });

        return requestFile('/', { 'accept-encoding': 'br' }).then(resp => {
            expect(resp.statusCode).to.equal(200);
            expect(resp.body).to.equal('index.html.br');
        });
    });

    it('should serve custom compression', async function () {
        await setupServer({ customCompressions: [{ encodingName: 'test', fileExtension: 'tst' }] });

        return requestFile('/main.js', { 'accept-encoding': 'test' }).then(resp => {
            expect(resp.statusCode).to.equal(200);
            expect(resp.body).to.equal('main.js.tst');
        });
    });

    it('should fallback to no compression', async function () {
        await setupServer({ customCompressions: [{ encodingName: 'test', fileExtension: 'tst' }] });

        return requestFile('/main.js', { 'accept-encoding': 'gzip,br' }).then(resp => {
            expect(resp.statusCode).to.equal(200);
            expect(resp.body).to.equal('main.js');
        });
    });

    it('should use first match from accept-encoding', async function () {
        await setupServer({ customCompressions: [{ encodingName: 'test', fileExtension: 'tst' }], enableBrotli: true });

        return requestFile('/main.js', { 'accept-encoding': 'gzip,br,test' }).then(resp => {
            expect(resp.statusCode).to.equal(200);
            expect(resp.body).to.equal('main.js.br');
        }).then(() => {
            return requestFile('/main.js', { 'accept-encoding': 'gzip,test,br' }).then(resp => {
                expect(resp.statusCode).to.equal(200);
                expect(resp.body).to.equal('main.js.tst');
            });
        });
    });

    it('should select based on quality', async function () {
        await setupServer({ customCompressions: [{ encodingName: 'test', fileExtension: 'tst' }], enableBrotli: true });

        return requestFile('/main.js', { 'accept-encoding': 'gzip;q=1.0,br;q=0.4,test;q=0.5' }).then(resp => {
            expect(resp.statusCode).to.equal(200);
            expect(resp.body).to.equal('main.js.tst');
        });
    });

    it('should serve in alphabetical order on wildcard', async function () {
        await setupServer({ customCompressions: [{ encodingName: 'test', fileExtension: 'tst' }], enableBrotli: true });

        return requestFile('/index.html', { 'accept-encoding': '*' }).then(resp => {
            expect(resp.statusCode).to.equal(200);
            expect(resp.body).to.equal('index.html.br');
        });
    });

    it('should use server\'s prefered encoding', async function () {
        await setupServer({
            customCompressions: [{ encodingName: 'deflate', fileExtension: 'zz' }],
            enableBrotli: true,
            orderPreference: ['br']
        });

        return requestFile('/index.html', { 'accept-encoding': 'gzip, deflate, br' }).then(resp => {
            expect(resp.statusCode).to.equal(200);
            expect(resp.body).to.equal('index.html.br');
        });
    });

    it('should use client\'s prefered encoding, when server\'s not available', async function () {
        await setupServer({
            customCompressions: [{ encodingName: 'deflate', fileExtension: 'zz' }],
            enableBrotli: true,
            orderPreference: ['br']
        });

        return requestFile('/index.html', { 'accept-encoding': 'gzip, deflate' }).then(resp => {
            expect(resp.statusCode).to.equal(200);
            expect(resp.body).to.equal('index.html.gz');
        });
    });

    it('should handle foldername with dot', async function () {
        await setupServer(null, 'wwwroot.gzipped');

        return requestFile("/index.html", { 'accept-encoding': 'gzip' }).then(resp => {
            expect(resp.statusCode).to.equal(200);
            expect(resp.body).to.equal('index.html.gz');
        });
    });

    it('should handle subfolders', async function () {
        await setupServer(null, 'wwwroot.gzipped');

        return requestFile("/css/style.css", { 'accept-encoding': 'gzip' }).then(resp => {
            expect(resp.statusCode).to.equal(200);
            expect(resp.body).to.equal('style.css.gz');
        });
    });

    it('should handle url encoded path', async function () {
        await setupServer();

        return requestFile("/filename with spaces.txt", { 'accept-encoding': 'gzip' }).then(resp => {
            expect(resp.statusCode).to.equal(200);
            expect(resp.body).to.equal('"filename with spaces.txt.gz"');
        });
    });

    it('should use serveStatic options', async function () {
        await setupServer({ serveStatic: { setHeaders: (res) => { res.setHeader('Test-X', 'Value-Y') } } });

        return requestFile('/index.html').then(resp => {
            expect(resp.statusCode).to.equal(200);
            expect(resp.headers['test-x']).to.equal('Value-Y');
            expect(resp.headers['test-y']).to.be.undefined;
        });
    });

    it('should use serveStatic options set in root options', async function () {
        await setupServer({ setHeaders: (res) => { res.setHeader('Test-X', 'Value-Y') } });

        return requestFile('/index.html').then(resp => {
            expect(resp.statusCode).to.equal(200);
            expect(resp.headers['test-x']).to.equal('Value-Y');
            expect(resp.headers['test-y']).to.be.undefined;
        });
    });

    it('should handle malformed uri', async function () {
      await setupServer({ index: 'main.js', enableBrotli: true });
  
      return requestFile('/%c0').then((resp) => {
        expect(resp.statusCode).to.equal(400);
        expect(resp.body).to.equal("URI malformed");
      });
    });

    it('should handle malformed uri with plain node response object', function () {
        const middleware = serveStaticGzip(__dirname + '/wwwroot');
        const req = {headers: {}, path: '/%c0', url: '/%c0'};
        const res = {
            statusCode: 200,
            headers: {},
            setHeader(name, value) {
                this.headers[name] = value;
            },
            end(body) {
                this.body = body;
                this.ended = true;
            }
        };

        middleware(req, res, () => {
            throw new Error('next should not be called');
        });

        expect(res.statusCode).to.equal(400);
        expect(res.headers['Content-Type']).to.equal('text/plain; charset=utf-8');
        expect(res.body).to.equal('URI malformed');
        expect(res.ended).to.equal(true);
    });

    it('should not corrupt req.url', function () {
        const app = express();
        app.use(serveStaticGzip(__dirname + '/wwwroot', { index: 'notfound.html' }));
        app.use(serveStaticGzip(__dirname + '/wwwroot'));
        server = app.listen(8181);

        return requestFile('/').then((resp) => {
            expect(resp.statusCode).to.equal(200);
            expect(resp.body).to.equal('index.html');
        });
    });

    /**
     * 
     * @param {string} fileName 
     * @param {request.Headers} headers 
     * @returns {Promise<request.Response>}
     */
    function requestFile(fileName, headers) {
        return new Promise((resolve, reject) => {
            request('http://localhost:8181' + fileName, headers ? { headers } : null,
                function (err, resp, body) {
                    if (err) {
                        reject(err);
                    } else {
                        resp.body = body;
                        resolve(resp);
                    }
                });
        });
    }

    async function waitForResponse(path, headers, matches) {
        const deadline = Date.now() + 1500;
        do {
            const resp = await requestFile(path, headers);
            if (matches(resp)) return resp;
        } while (Date.now() < deadline);
        throw new Error('Startup scan did not reach the expected state for ' + path);
    }

    /**
     * Start a server with the fixture compression index ready for negotiation tests.
     * @param {expressStaticGzip.ExpressStaticGzipOptions} options
     */
    async function setupServer(options, dir, mount) {
        dir = dir || 'wwwroot';
        mount = mount || '/';
        const app = express();
        app.use(mount, serveStaticGzip(__dirname + '/' + dir, options));
        server = app.listen(8181);
        const index = (mount === '/' ? '' : mount) + '/index.html';
        await waitForResponse(index, { 'accept-encoding': 'gzip' }, resp => resp.headers['content-encoding'] === 'gzip');
    }
});
