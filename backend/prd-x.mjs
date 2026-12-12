import { extract } from "./src/acquire/extract.ts";
import fs from "node:fs";
const r = await extract(fs.readFileSync(process.argv[2]), "application/pdf", "prd.pdf");
fs.writeFileSync(process.argv[3], r.pages.map((p,i)=>`=== PAGE ${i+1} ===\n${p}`).join("\n"));
console.log(r.pages.length);
