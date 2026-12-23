// Builds web/ from web-src/. The CA strip is filled in by the server, so the ticker must never be in the built files.
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), ".."), SRC = path.join(ROOT, "web-src"), OUT = path.join(ROOT, "web");
const brand = JSON.parse(fs.readFileSync(path.join(ROOT, "brand.json"), "utf8"));
const read = (...p) => fs.readFileSync(path.join(SRC, ...p), "utf8");
fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(path.join(OUT, "fonts"), { recursive: true });
const css = read("css", "site.css");
for (const f of fs.readdirSync(path.join(SRC, "pages"))) {
  const src = read("pages", f), m = src.match(/^<!--meta\s+([\s\S]*?)-->\s*/), meta = JSON.parse(m[1]);
  let html = read("partials", "shell.html").replace("{{css}}", () => css).replace("{{main}}", () => src.slice(m[0].length))
    .replaceAll("{{title}}", meta.title).replaceAll("{{desc}}", meta.desc).replaceAll("{{path}}", meta.path).replaceAll("{{page}}", meta.js).replaceAll("{{domain}}", brand.domain);
  html = html.replace(`<a href="${meta.path}"`, `<a aria-current="page" href="${meta.path}"`);
  if (brand.ticker && html.includes("$" + brand.ticker)) throw new Error(`${f}: ticker leaked before launch`);
  if (/\{\{\w+\}\}/.test(html)) throw new Error(`${f}: unfilled placeholder ${html.match(/\{\{\w+\}\}/)[0]}`);
  if (/[\u2013\u2014]/.test(html)) throw new Error(`${f}: em or en dash in the page`);
  fs.writeFileSync(path.join(OUT, f), html);
}
for (const [pkg, f, as] of [["@fontsource/gloock", "gloock-latin-400-normal.woff2", "serif"], ["@fontsource-variable/hanken-grotesk", "hanken-grotesk-latin-wght-normal.woff2", "sans"], ["@fontsource/ibm-plex-mono", "ibm-plex-mono-latin-400-normal.woff2", "mono"]]) fs.copyFileSync(path.join(ROOT, "node_modules", pkg, "files", f), path.join(OUT, "fonts", as + ".woff2"));
if (fs.existsSync(path.join(SRC, "assets"))) fs.cpSync(path.join(SRC, "assets"), path.join(OUT, "assets"), { recursive: true });
fs.writeFileSync(path.join(OUT, "robots.txt"), "User-agent: *\nDisallow: /api/\nDisallow: /admin\n");
const r = await build({ entryPoints: fs.readdirSync(path.join(SRC, "js")).filter((f) => f.startsWith("page-")).map((f) => path.join(SRC, "js", f)), bundle: true, splitting: true, format: "esm", minify: true, target: "es2022", outdir: path.join(OUT, "js"), entryNames: "[name]", chunkNames: "c-[name]-[hash]", metafile: true, legalComments: "none" });
console.log(Object.entries(r.metafile.outputs).filter(([f]) => f.endsWith(".js")).map(([f, o]) => `${path.basename(f)} ${(o.bytes / 1024) | 0}k`).join(", "));
/** Pictures are cached for a year, so every /assets/ address gets ?v=<content hash>: a changed picture shows at once. */
function stampAssets(file) {
  const text = fs.readFileSync(file, "utf8");
  fs.writeFileSync(file, text.replace(/\/assets\/[\w/.-]+\.(?:webp|jpg|png|svg)(?!\?v=)/g, (url) => {
    const f = path.join(OUT, url);
    return fs.existsSync(f) ? url + "?v=" + crypto.createHash("sha256").update(fs.readFileSync(f)).digest("hex").slice(0, 8) : url;
  }));
}
for (const f of fs.readdirSync(OUT)) if (f.endsWith(".html")) stampAssets(path.join(OUT, f));
for (const f of fs.readdirSync(path.join(OUT, "js"))) if (f.endsWith(".js")) stampAssets(path.join(OUT, "js", f));
