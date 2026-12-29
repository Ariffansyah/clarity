// Pakai: node --no-warnings --experimental-transform-types scripts/bayes.mjs <dataset_sms_spam_v1.csv>
// Pengaturan ditetapkan 28 Desember 2026, sebelum dijalankan, dan tidak disetel setelah hasilnya terlihat:
// Naive Bayes multinomial, frekuensi kata tunggal minimal dua karakter, huruf kecil, penghalusan Laplace 1,
// peluang awal dari data latih, penipuan lawan bukan penipuan, 10 lipatan berimbang menurut tiga label asli.
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { bacaCSV, cetak, cetakBanding, ukur } from "./uji.mjs";
import { analyze } from "./versi1.mjs";

const kata = (teks) => teks.toLowerCase().match(/[\p{L}\p{N}_]{2,}/gu) ?? [];

// Mengembalikan fungsi yang memberi [log P(bukan, pesan), log P(penipuan, pesan)].
export function latih(contoh) {
  const jumlah = [new Map(), new Map()];
  const total = [0, 0];
  const pesan = [0, 0];
  const kosakata = new Set();
  for (const { teks, penipuan } of contoh) {
    const k = Number(penipuan);
    pesan[k]++;
    for (const w of kata(teks)) {
      jumlah[k].set(w, (jumlah[k].get(w) ?? 0) + 1);
      total[k]++;
      kosakata.add(w);
    }
  }
  return (teks) => {
    const dikenal = kata(teks).filter((w) => kosakata.has(w));
    return [0, 1].map((k) => dikenal.reduce(
      (s, w) => s + Math.log(((jumlah[k].get(w) ?? 0) + 1) / (total[k] + kosakata.size)),
      Math.log(pesan[k] / contoh.length),
    ));
  };
}

const acak = (i) => createHash("sha256").update(`lipatan-${i}`).digest("hex");

export function lipatan(label, n = 10) {
  const hasil = Array(label.length);
  let urutan = 0;
  for (const kelas of new Set(label)) {
    const anggota = label.map((_, i) => i).filter((i) => label[i] === kelas).sort((a, b) => (acak(a) < acak(b) ? -1 : 1));
    for (const i of anggota) hasil[i] = urutan++ % n;
  }
  return hasil;
}

// Pesan yang berbagi minimal separuh katanya (Jaccard), langsung atau berantai, masuk ke lipatan yang sama.
export function lipatanMirip(teks, n = 10, batas = 0.5) {
  const himpunan = teks.map((t) => new Set(kata(t)));
  const kelompok = teks.map((_, i) => [i]);
  for (let i = 0; i < teks.length; i++) {
    for (let j = 0; j < i; j++) {
      if (kelompok[i] === kelompok[j]) continue;
      const sama = [...himpunan[i]].filter((w) => himpunan[j].has(w)).length;
      if (!sama || sama / (himpunan[i].size + himpunan[j].size - sama) < batas) continue;
      const gabung = kelompok[j].concat(kelompok[i]);
      for (const k of gabung) kelompok[k] = gabung;
    }
  }
  const isi = Array(n).fill(0);
  const hasil = Array(teks.length);
  const urut = [...new Set(kelompok)].sort((a, b) => b.length - a.length || (acak(a[0]) < acak(b[0]) ? -1 : 1));
  for (const anggota of urut) {
    const l = isi.indexOf(Math.min(...isi));
    for (const i of anggota) hasil[i] = l;
    isi[l] += anggota.length;
  }
  return hasil;
}

function validasiSilang(contoh, lipat) {
  const nilai = [...Array(Math.max(...lipat) + 1).keys()].map((l) => latih(contoh.filter((_, i) => lipat[i] !== l)));
  return contoh.map((c, i) => {
    const [bukan, penipuan] = nilai[lipat[i]](c.teks);
    return penipuan > bukan;
  });
}

function utama(berkasData) {
  const data = bacaCSV(readFileSync(berkasData, "utf8"));
  const label = data.map((d) => d.label);
  if (label.length !== 1143) throw new Error(`Ada ${label.length} pesan, seharusnya 1.143.`);
  const contoh = data.map((d) => ({ teks: d.teks, penipuan: d.label === 1 }));
  const bayes = validasiSilang(contoh, lipatan(label));
  cetak("Naive Bayes (validasi silang 10 lipatan)", ukur(bayes, label));
  // Ditambahkan setelah hasil utama terlihat, untuk memeriksa apakah pesan yang hampir sama menaikkan angkanya.
  cetak("Naive Bayes, pesan mirip selalu selipatan", ukur(validasiSilang(contoh, lipatanMirip(data.map((d) => d.teks))), label));

  const berkasModel = join(dirname(berkasData), "hasil-model.jsonl");
  if (!existsSync(berkasModel)) return;
  const tingkatModel = new Map(readFileSync(berkasModel, "utf8").trim().split("\n").map((b) => JSON.parse(b)).filter((c) => c.status === 200).map((c) => [c.i, c.level]));
  if (tingkatModel.size !== data.length) throw new Error("Hasil model belum lengkap.");
  const tingkat = data.map((d) => analyze(d.teks).level);
  const model = data.map((_, i) => tingkatModel.get(i) >= 1);
  cetakBanding([
    ["aturan", tingkat.map((t) => t >= 1), "Naive Bayes", bayes],
    ["model", model, "Naive Bayes", bayes],
    ["gabungan 2+", tingkat.map((t, i) => t >= 2 || model[i]), "Naive Bayes", bayes],
  ], label);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) utama(process.argv[2]);
