// Aturan Clarity versi 1, yaitu versi yang diuji di naskah. Diambil dari riwayat git supaya tidak ikut berubah bersama lib/analyze.ts.
import { execFileSync } from "node:child_process";
import { stripTypeScriptTypes } from "node:module";

const kode = execFileSync("git", ["show", "f7db791:lib/analyze.ts"], { cwd: import.meta.dirname, encoding: "utf8" });
export const { analyze } = await import(`data:text/javascript,${encodeURIComponent(stripTypeScriptTypes(kode))}`);
