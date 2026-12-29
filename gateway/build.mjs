import { execFileSync } from "node:child_process";
import { build } from "esbuild";

const python =
  process.env.PYTHON || (process.platform === "win32" ? "python" : "python3");
const catalog = execFileSync(python, ["-B", "pages/catalog.py"], {
  encoding: "utf8",
});

await build({
  stdin: {
    contents: `import { draftHandler } from "./gateway/draft.mjs";
      import { decoder } from "./pages/ai/decoder.mjs";
      import weights from "./pages/ai/returns.bin";
      const handle = draftHandler(${catalog}, decoder(weights.buffer));
      export default { fetch: handle };`,
    resolveDir: process.cwd(),
  },
  loader: { ".bin": "binary" },
  bundle: true,
  format: "esm",
  platform: "browser",
  target: "es2022",
  outfile: "runtime/gateway/index.mjs",
  legalComments: "none",
  minify: true,
});
