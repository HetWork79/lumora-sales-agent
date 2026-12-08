// Builds artifact/index.html: inlines the pricing engine from src/catalog.js
// into the self-contained Claude artifact page.
import fs from "node:fs";
const here = new URL(".", import.meta.url);
const catalog = fs.readFileSync(new URL("../src/catalog.js", here), "utf8").replace(/^export /gm, "");
const tpl = fs.readFileSync(new URL("template.html", here), "utf8");
fs.writeFileSync(new URL("index.html", here), tpl.replace("/*__CATALOG__*/", () => catalog));
console.log("Wrote artifact/index.html");
