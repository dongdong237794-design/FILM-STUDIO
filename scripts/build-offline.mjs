// Offline build: esbuild + Tailwind v4 compiler, no Vite needed.
// Used when npm install is unavailable. Normal workflow: `npm run build` (Vite).
// Lucide icons come from react-icons/lu (the same Lucide icon set) via a generated shim.
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const root = path.resolve(import.meta.dirname, "..");
const out = path.join(root, "dist");
const TOOLS = process.env.TOOLS_DIR || "/opt/npm-tools/node_modules";
const ICONS = process.env.ICONS_DIR || "/home/claude/.npm-global/lib/node_modules/react-icons";
const require = createRequire(path.join(TOOLS, "x.js"));
const { build } = require("esbuild");
const { compile } = require("tailwindcss");

fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(path.join(out, "assets"), { recursive: true });

const walk = (d) =>
  fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
const sources = walk(path.join(root, "src")).filter((f) => /\.(tsx?|css)$/.test(f));

// 1. lucide-react shim
const names = new Set();
for (const f of sources) {
  const txt = fs.readFileSync(f, "utf8");
  for (const m of txt.matchAll(/import\s*\{([^}]+)\}\s*from\s*"lucide-react"/g)) m[1].split(",").map((s) => s.trim()).filter(Boolean).forEach((n) => names.add(n));
}
const shimDir = path.join(root, ".build");
fs.mkdirSync(shimDir, { recursive: true });
const shim = path.join(shimDir, "lucide-shim.js");
fs.writeFileSync(shim, [...names].map((n) => `export { Lu${n} as ${n} } from "${ICONS}/lu/index.mjs";`).join("\n") + "\n");

// 2. JS bundle
const alias = {
  "lucide-react": shim,
  react: path.join(TOOLS, "react"),
  "react-dom": path.join(TOOLS, "react-dom"),
};
await build({
  entryPoints: [path.join(root, "src/main.tsx")],
  bundle: true,
  minify: true,
  format: "esm",
  target: "es2020",
  jsx: "automatic",
  outfile: path.join(out, "assets/app.js"),
  alias,
  nodePaths: [TOOLS],
  define: { "process.env.NODE_ENV": '"production"' },
  loader: { ".css": "empty" },
  logLevel: "warning",
});

// 3. Tailwind CSS: scan sources for candidate class names
const candidates = new Set();
for (const f of [...sources, path.join(root, "index.html")]) {
  const txt = fs.readFileSync(f, "utf8");
  for (const m of txt.matchAll(/[^\s"'`<>]+/g)) candidates.add(m[0]);
}
const twDir = path.join(TOOLS, "tailwindcss");
const css = fs.readFileSync(path.join(root, "src/index.css"), "utf8");
const compiler = await compile(css, {
  base: root,
  loadStylesheet: async (id, base) => {
    let file;
    if (id === "tailwindcss") file = path.join(twDir, "index.css");
    else if (id.startsWith("tailwindcss/")) file = path.join(twDir, id.slice("tailwindcss/".length) + (id.endsWith(".css") ? "" : ".css"));
    else file = path.resolve(base, id);
    return { path: file, base: path.dirname(file), content: fs.readFileSync(file, "utf8") };
  },
});
fs.writeFileSync(path.join(out, "assets/app.css"), compiler.build([...candidates]));

// 4. index.html
let html = fs.readFileSync(path.join(root, "index.html"), "utf8");
html = html
  .replace('<script type="module" src="/src/main.tsx"></script>', '<script type="module" src="./assets/app.js"></script>')
  .replace("</head>", '    <link rel="stylesheet" href="./assets/app.css" />\n  </head>');
fs.writeFileSync(path.join(out, "index.html"), html);
if (fs.existsSync(path.join(root, "public/icon.svg"))) fs.copyFileSync(path.join(root, "public/icon.svg"), path.join(out, "icon.svg"));
console.log("built dist/", fs.statSync(path.join(out, "assets/app.js")).size, "bytes js,", fs.statSync(path.join(out, "assets/app.css")).size, "bytes css");
