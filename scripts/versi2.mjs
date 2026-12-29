// Versi lama yang angkanya dipakai di naskah, diambil dari riwayat git seperti versi1.mjs:
// Clarity 2 diuji pada data uji tambahan, Clarity 2.1 diuji satu kali pada data kedua.
import { execFileSync } from "node:child_process";
import { stripTypeScriptTypes } from "node:module";

function muat(komit, berkas) {
  const kode = stripTypeScriptTypes(execFileSync("git", ["show", `${komit}:lib/${berkas}`], { cwd: import.meta.dirname, encoding: "utf8" }));
  return `data:text/javascript,${encodeURIComponent(kode.replace(/from "\.\/(\w+\.ts)"/g, (_, b) => `from "${muat(komit, b)}"`))}`;
}
export const { analyze } = await import(muat("1bc2de0", "analyze.ts"));
export const { analyze: analyze21 } = await import(muat("f966131", "analyze.ts"));
