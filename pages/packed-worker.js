"use strict";

self.packageRoot = "file:///python/";
const originalImport = self.importScripts.bind(self);

function asset(url) {
  const key = new URL(url, "file:///").pathname.slice(1);
  if (!Object.hasOwn(payload, key)) throw new Error("Missing file " + key);
  return Uint8Array.from(atob(payload[key]), (c) => c.charCodeAt(0));
}

self.fetch = async (url) => {
  const name = url instanceof Request ? url.url : String(url);
  const mime = name.endsWith(".wasm")
    ? "application/wasm"
    : "application/octet-stream";
  return new Response(asset(name), { headers: { "Content-Type": mime } });
};

self.importScripts = (...names) => {
  for (const name of names) {
    const url = URL.createObjectURL(
      new Blob([asset(name)], { type: "text/javascript" }),
    );
    try {
      originalImport(url);
    } finally {
      URL.revokeObjectURL(url);
    }
  }
};
