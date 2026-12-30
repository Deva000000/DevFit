// Keep legacy URLs consistent. Wrap the exact existing PNG; do not redraw it.
import { readFileSync, writeFileSync } from 'node:fs';

const asset = (name) => new URL('../' + name, import.meta.url);
const png = readFileSync(asset('app-icon-192.png'));
const size = 192;
if (png.readUInt32BE(16) !== size || png.readUInt32BE(20) !== size) throw new Error('Wrong source icon dimensions');

// ICO directory points to the embedded, unmodified PNG.
const header = Buffer.alloc(22);
header.writeUInt16LE(1, 2); // ICO format
header.writeUInt16LE(1, 4); // one image
header[6] = header[7] = size;
header.writeUInt16LE(1, 10);
header.writeUInt16LE(32, 12);
header.writeUInt32LE(png.length, 14);
header.writeUInt32LE(header.length, 18);
writeFileSync(asset('favicon.ico'), Buffer.concat([header, png]));
writeFileSync(asset('favicon.svg'), `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 192 192"><image width="192" height="192" href="data:image/png;base64,${png.toString('base64')}"/></svg>\n`);
writeFileSync(asset('site.webmanifest'), readFileSync(asset('manifest.json'), 'utf8').replace(/\r\n/g, '\n'));
