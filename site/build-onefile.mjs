// Builds the whole nest-pack page into one self-contained .html that works from file://.
//
//   node site/build-onefile.mjs <repo root> <out.html> [--small | --tiny]
//     (the sheet window on: work in progress, not on the public page)
//     --small: leave out the two 1 MB plate demos (demo-160.json, demo-laser.json)
//     --tiny: leave out every demo (the page and the packer only)
//
// How it works, and why:
//   * Every ES module of src/ and site/page.js becomes one lazy factory in a module registry, inside a single classic
//     <script id="nestpacklib">. One copy of the library serves both the page and its workers, so the 1.4 MB of
//     base64 WASM is in the file once. The factories are lazy, so the page itself never decodes the WASM: only the
//     workers, which ask for src/worker.js, do.
//   * The workers are classic Workers made from a Blob of that same script text plus one line that asks the registry
//     for src/worker.js. nest-pack already lets a host pass createWorker; the one change inside src/ is that its
//     default falls back to globalThis.nestPackCreateWorker (see PATCHES below).
//   * The demos are inlined as application/json data blocks (not executed, so no CSP hash needed) and page.js reads
//     them from there instead of fetching.
//   * The CSP meta tag is kept, with sha256 hashes of the two inline scripts and the one inline stylesheet, and
//     blob: for the workers.
import { readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import path from "node:path";

const [root, out] = process.argv.slice(2);
const tiny = process.argv.includes("--tiny");
const small = tiny || process.argv.includes("--small");
if (!root || !out) { console.error("usage: node site/build-onefile.mjs <repo root> <out.html> [--small | --tiny]"); process.exit(2); }
const read = (p) => readFileSync(path.join(root, p), "utf8");
const bytes = (p) => readFileSync(path.join(root, p));
const sha = (text) => "'sha256-" + createHash("sha256").update(text, "utf8").digest("base64") + "'";

// ------------------------------------------------------------------ the module registry

const MODULES = [
  "src/index.js", "src/worker.js", "src/engine.js", "src/run.js", "src/check.js", "src/draw.js", "src/dxf.js",
  "src/format.js", "src/frame.js", "src/holes.js", "src/packer.js", "src/shapes.js", "src/sparrow.js", "src/turn.js", "src/zones.js",
  "src/sparrow/glue.js", "src/sparrow/wasm.js", "src/vendor/clipper.js", "src/vendor/geometryutil.js",
  "src/vendor/placementworker.js", "site/page.js",
];

// The only edits to the sources. Both are things the repo could do itself; see the report.
const PATCHES = {
  // The default worker maker: no import.meta.url (a syntax error in a classic script) and no worker file to fetch.
  "src/index.js": [[
    `const make = createWorker || (() => new Worker(new URL("./worker.js", import.meta.url), { type: "module" }));`,
    `const make = createWorker || globalThis.nestPackCreateWorker;`,
  ]],
  // The demos come from the data blocks in the page, not from a fetch.
  "site/page.js": [[
    `    const response = await fetch(new URL(file, import.meta.url));
    if (!response.ok) throw new Error(response.statusText);
    $("nestin").value = (await response.text()).trim();`,
    `    const block = document.getElementById("demo:" + file);
    if (!block) throw new Error("not in this file");
    $("nestin").value = block.textContent.trim();`,
  ]],
};

/** "src/a.js" + "./vendor/b.js" -> "src/vendor/b.js" */
const resolve = (from, spec) => path.posix.normalize(path.posix.join(path.posix.dirname(from), spec));

function wrap(id) {
  let src = read(id);
  for (const [find, put] of PATCHES[id] || []) {
    if (!src.includes(find)) throw new Error(`${id}: the patch no longer matches:\n${find}`);
    src = src.replace(find, put);
  }
  const exports = [];                       // [exported name, expression giving its value]
  let n = 0;

  // export { a, b as c } from "./p.js"  ->  a re-export of another module's exports
  src = src.replace(/^export\s*\{([^}]*)\}\s*from\s*"([^"]+)";?[ \t]*$/gm, (_, names, spec) => {
    const alias = `__re${n++}`;
    for (const part of names.split(",").map((s) => s.trim()).filter(Boolean)) {
      const [name, as = name] = part.split(/\s+as\s+/);
      exports.push([as, `${alias}.${name}`]);
    }
    return `const ${alias} = __req(${JSON.stringify(resolve(id, spec))});`;
  });
  // import { a, b as c } from "./p.js"
  src = src.replace(/^import\s*\{([^}]*)\}\s*from\s*"([^"]+)";?[ \t]*$/gm, (_, names, spec) => {
    const pairs = names.split(",").map((s) => s.trim()).filter(Boolean).map((part) => {
      const [name, as = name] = part.split(/\s+as\s+/);
      return name === as ? name : `${name}: ${as}`;
    });
    return `const { ${pairs.join(", ")} } = __req(${JSON.stringify(resolve(id, spec))});`;
  });
  // import * as ns from "./p.js"
  src = src.replace(/^import\s*\*\s*as\s*(\w+)\s*from\s*"([^"]+)";?[ \t]*$/gm,
    (_, name, spec) => `const ${name} = __req(${JSON.stringify(resolve(id, spec))});`);
  // export { a, b as default }   (local names)
  src = src.replace(/^export\s*\{([^}]*)\};?[ \t]*$/gm, (_, names) => {
    for (const part of names.split(",").map((s) => s.trim()).filter(Boolean)) {
      const [name, as = name] = part.split(/\s+as\s+/);
      exports.push([as, name]);
    }
    return "";
  });
  // export function f / export async function f / export const x / export let x / export class C
  src = src.replace(/^export\s+(async\s+function|function|const|let|var|class)\s+(\w+)/gm, (_, kind, name) => {
    exports.push([name, name]);
    return `${kind} ${name}`;
  });
  if (/^\s*(import|export)\s/m.test(src)) throw new Error(`${id}: an import or export was left over`);
  // await import("./engine.js"): the registry, still a promise so the caller's await is unchanged
  src = src.replace(/import\(\s*"([^"]+)"\s*\)/g, (_, spec) => `Promise.resolve(__req(${JSON.stringify(resolve(id, spec))}))`);
  // import.meta.url has no meaning in a classic script, and nothing uses it any more
  src = src.replace(/import\.meta\.url/g, `""`);

  const def = exports.length
    ? `\n__def(exports, {${exports.map(([name, value]) => ` ${JSON.stringify(name)}: function () { return ${value}; }`).join(",")} });\n`
    : "";
  return `__mods[${JSON.stringify(id)}] = function (exports, __req) {\n"use strict";\n${src}${def}};\n`;
}

const lib = `
var __mods = {}, __cache = {};
function __def(exports, getters) {
  for (var name in getters) Object.defineProperty(exports, name, { get: getters[name], enumerable: true });
}
function __req(id) {
  if (__cache[id]) return __cache[id].exports;
  var box = __cache[id] = { exports: {} };
  if (!__mods[id]) throw new Error("nest-pack one-file: no module " + id);
  __mods[id](box.exports, __req);
  return box.exports;
}
self.__nestPackReq = __req;
${MODULES.map(wrap).join("")}`;

// ------------------------------------------------------------------ the page

const WORKER_LINE = `self.__nestPackReq('src/worker.js');`;
const boot = `
// One classic Worker per call, from a Blob of the library script above plus the line that starts the worker. The
// library is in the page once, for the page and every worker.
globalThis.nestPackCreateWorker = function () {
  if (!globalThis.__nestPackWorkerUrl) {
    var text = document.getElementById("nestpacklib").textContent + "\\n${WORKER_LINE}\\n";
    globalThis.__nestPackWorkerUrl = URL.createObjectURL(new Blob([text], { type: "text/javascript" }));
  }
  return new Worker(globalThis.__nestPackWorkerUrl);
};
window.nestPack = self.__nestPackReq("src/index.js");     // the package's own exports, for anything that checks
self.__nestPackReq("site/page.js");                       // the page itself: it reads the DOM as it loads
`;

const style = read("site/style.css");
const demos = ["demo.json", "demo-160.json", "demo-laser.json", "demo-6995.json", "demo-texas.json"]
  .filter((file) => !tiny && !(small && /demo-(160|laser)/.test(file)));
const dataUri = (file, type) => `data:${type};base64,${bytes(file).toString("base64")}`;

let html = read("index.html");
// Work in progress switched on: the last sheets searched together (<html data-window>, see site/page.js).
if (!html.includes('<html lang="en">')) throw new Error('index.html: no <html lang="en"> to switch the sheet window on');
html = html.replace('<html lang="en">', '<html lang="en" data-window>');
const csp = [
  "default-src 'none'",
  `script-src ${sha(lib)} ${sha(boot)} 'wasm-unsafe-eval' blob:`,
  "worker-src blob:",
  "connect-src 'none'",
  `style-src ${sha(style)}`,
  "img-src data:",
  "base-uri 'none'",
  "form-action 'none'",
].join("; ");
html = html.replace(/<meta http-equiv="Content-Security-Policy"[\s\S]*?>\n/, `<meta http-equiv="Content-Security-Policy" content="${csp}">\n`);
html = html.replace(`<link rel="icon" href="site/icons/favicon.svg" type="image/svg+xml">`,
  `<link rel="icon" href="${dataUri("site/icons/favicon.svg", "image/svg+xml")}" type="image/svg+xml">`);
html = html.replace(`<link rel="icon" href="site/icons/favicon.ico" sizes="16x16 32x32 48x48">`, "");
html = html.replace(`<link rel="apple-touch-icon" href="site/icons/apple-touch-icon.png">`,
  `<link rel="apple-touch-icon" href="${dataUri("site/icons/apple-touch-icon.png", "image/png")}">`);
html = html.replace(`<link rel="stylesheet" href="site/style.css">`, `<style>${style}</style>`);
html = html.replace(`<script type="module" src="site/page.js"></script>`, "");
// The licences and the notes travel with the file: this one file is a redistribution of all that code, so its
// notices are in it, at the end, and the footer's links are anchors to them.
const escape = (text) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;");
const licences = ["LICENSE", "THIRD-PARTY.md"];
for (const file of licences) {
  html = html.split(`href="${file}"`).join(`href="#lic-${file}"`);
}
if (html.includes('href="site/') || html.includes('href="src/')) throw new Error("a link to a file of the repo is left");
const notices = `<section class="inside licences">\n` + licences.map((file) =>
  `<details id="lic-${file}"><summary>${file}</summary><pre>${escape(read(file).trim())}</pre></details>`).join("\n") +
  `\n</section>\n`;
html = html.replace("</body>", notices + "</body>");

const blocks = demos.map((file) =>
  `<script type="application/json" id="demo:${file}">${read("site/" + file).trim().replace(/<\//g, "<\\/")}</script>`).join("\n");
html = html.replace("</body>", `${blocks}
<script id="nestpacklib">${lib}</script>
<script>${boot}</script>
</body>`);
// --small: the rows of the demos left out are hidden, not taken away. page.js puts a listener on every demo button
// as it loads, so a button that is not there at all would stop it part-way through.
if (small) html = html.replace(/<tr>(\s*<td><button[^>]*id="(?:nest160|nestlaser)")/g, "<tr hidden>$1");
// --tiny: the whole Demos box is hidden (kept, for the same reason), and the line above it no longer offers one
if (tiny) {
  const before = html;
  html = html.replace('<details id="nestdemos" open>', '<details id="nestdemos" hidden>').replace(", or load a demo.", ".");
  if (html === before || html.includes('id="nestdemos" open')) throw new Error("--tiny: the Demos box was not found");
}

writeFileSync(out, html);
console.log(`${out}: ${(Buffer.byteLength(html) / 1e6).toFixed(2)} MB` +
  ` (library ${(Buffer.byteLength(lib) / 1e6).toFixed(2)} MB, demos ${demos.join(", ")})`);
