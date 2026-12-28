// Clarity 2 sebelum diperbaiki, yaitu versi yang diuji pada data uji tambahan. Diambil dari riwayat git seperti versi1.mjs.
import { execFileSync } from "node:child_process";
import { stripTypeScriptTypes } from "node:module";

function muat(berkas) {
  const kode = stripTypeScriptTypes(execFileSync("git", ["show", `1bc2de0:lib/${berkas}`], { cwd: import.meta.dirname, encoding: "utf8" }));
  return `data:text/javascript,${encodeURIComponent(kode.replace(/from "\.\/(\w+\.ts)"/g, (_, b) => `from "${muat(b)}"`))}`;
}
export const { analyze } = await import(muat("analyze.ts"));
