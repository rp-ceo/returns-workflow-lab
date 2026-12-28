"use strict";

window.offlineDesk = (() => {
  const files = JSON.parse(
    document.getElementById("embedded-files").textContent,
  );
  const read = async (name) => {
    if (!Object.hasOwn(files, name)) throw new Error("Missing file " + name);
    return new Response(
      Uint8Array.from(atob(files[name]), (c) => c.charCodeAt(0)),
    );
  };

  const worker = () => {
    function unpack() {
      self.onmessage = async ({ data }) => {
        try {
          const stream = data
            .stream()
            .pipeThrough(new DecompressionStream("gzip"));
          const script = new Blob([await new Response(stream).arrayBuffer()], {
            type: "text/javascript",
          });
          const link = URL.createObjectURL(script);
          try {
            importScripts(link);
          } finally {
            URL.revokeObjectURL(link);
          }
        } catch (error) {
          console.error(error);
          self.postMessage({ failed: true });
        }
      };
    }
    const url = URL.createObjectURL(
      new Blob(["(" + unpack.toString() + ")()"], { type: "text/javascript" }),
    );
    const instance = new Worker(url);
    URL.revokeObjectURL(url);
    const data = atob(files.worker);
    const buffer = new Uint8Array(data.length);
    for (let n = 0; n < buffer.length; n++) buffer[n] = data.charCodeAt(n);
    instance.postMessage(new Blob([buffer]));
    return instance;
  };
  return { read, worker };
})();
