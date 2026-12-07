// Asset paths that also work when index.html is opened straight from disk (file:///).
// Browsers refuse fetch() and WebGL textures from file:// pages, so in that case the page loads
// assets/embed/oni-assets.js (every file the 3D scenes need, base64-encoded; made by tools/build.mjs)
// and hands out blob: URLs for it instead. Over http(s) the normal paths are used.

const blobs = new Map();

function embedded(path) {
  return window.__ONI_EMBED?.[path] ?? null;
}

function toBlob(path) {
  if (blobs.has(path)) return blobs.get(path);
  const { type, data } = embedded(path);
  const bin = atob(data);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  const blob = new Blob([bytes], { type });
  blobs.set(path, blob);
  delete window.__ONI_EMBED[path]; // free the base64 copy
  return blob;
}

/** Resolves once the embedded pack (if any) has loaded. */
export const assetsReady = window.__oniEmbed ?? Promise.resolve();

/** A URL that can be fetched and used as a texture. */
export function assetURL(path) {
  if (!embedded(path) && !blobs.has(path)) return path;
  const blob = toBlob(path);
  if (!blob.url) blob.url = URL.createObjectURL(blob);
  return blob.url;
}

/** The file's bytes. */
export async function assetBuffer(path) {
  if (embedded(path) || blobs.has(path)) return toBlob(path).arrayBuffer();
  const r = await fetch(path);
  if (!r.ok) throw new Error(`HTTP ${r.status} for ${path}`);
  return r.arrayBuffer();
}

export const isEmbedded = (path) => Boolean(embedded(path) || blobs.has(path));
