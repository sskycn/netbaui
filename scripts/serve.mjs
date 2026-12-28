import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname } from 'node:path';

const port = Number(process.env.PORT || 4173);
const types = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript' };

createServer(async (request, response) => {
  let path = new URL(request.url, 'http://localhost').pathname;
  if (path === '/') {
    response.writeHead(302, { Location: '/examples/showcase/' }).end();
    return;
  }
  if (path.endsWith('/')) path += 'index.html';
  const type = types[extname(path)];
  if (type && /^\/(examples|dist|src)\/[\w./-]+$/.test(path)) {
    try {
      const data = await readFile('.' + path);
      response.writeHead(200, { 'Content-Type': type + '; charset=utf-8', 'Cache-Control': 'no-store' }).end(data);
      return;
    } catch (error) {
      if (error.code !== 'ENOENT') console.error(error);
    }
  }
  response.writeHead(404).end('Not found');
}).listen(port, '127.0.0.1', () => console.log('http://127.0.0.1:' + port + '/examples/showcase/'));
