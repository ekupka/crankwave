import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {extname, join, sep} from 'node:path';
import {fileURLToPath} from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const host = process.env.HOST || '127.0.0.1';
const port = Number(process.env.PORT || 8766);
const types = {'.html':'text/html; charset=utf-8', '.js':'text/javascript', '.css':'text/css',
    '.svg':'image/svg+xml', '.wasm':'application/wasm', '.csv':'text/csv', '.json':'application/json'};

createServer(async (request, response) => {
    // Isolation enables finer browser timers for the profiler.
    response.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
    response.setHeader('Cross-Origin-Embedder-Policy', 'require-corp');
    response.setHeader('Cache-Control', 'no-cache');
    try {
        const path = decodeURIComponent(new URL(request.url, 'http://localhost').pathname);
        if (path === '/') return response.writeHead(302, {Location: '/demo/drive.html'}).end();
        const file = join(root, path.endsWith('/') ? path + 'index.html' : path);
        if (!file.startsWith(root) || file.slice(root.length).split(sep).some(part => part.startsWith('.')))
            return response.writeHead(403).end();
        const body = await readFile(file);
        response.setHeader('Content-Type', types[extname(file)] ?? 'application/octet-stream');
        response.end(body);
    } catch { response.writeHead(404).end('Not found'); }
}).listen(port, host, () => {
    const url = 'http://' + host + ':' + port + '/demo/';
    console.log('Crankwave Drive   ' + url + 'drive.html');
    console.log('Crankwave Studio  ' + url);
    console.log('Crankwave Garage  ' + url + 'garage.html');
    console.log('Crankwave Lab     ' + url + 'performance.html');
});
