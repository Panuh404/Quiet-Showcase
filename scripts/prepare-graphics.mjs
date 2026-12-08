import { copyFile, mkdir } from 'node:fs/promises';

const source = new URL('../node_modules/three/build/', import.meta.url);
const target = new URL('../Quiet.Showcase.Web/wwwroot/vendor/three/', import.meta.url);

await mkdir(target, { recursive: true });

for (const file of ['three.webgpu.js', 'three.core.js', 'three.tsl.js']) 
{
    await copyFile(new URL(file, source), new URL(file, target));
}

await copyFile(new URL('../node_modules/three/LICENSE', import.meta.url), new URL('LICENSE.txt', target));