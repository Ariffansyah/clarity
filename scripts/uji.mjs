// Pakai: node --no-warnings --experimental-transform-types scripts/uji.mjs <dataset_sms_spam_v1.csv atau data kedua>
// Data kedua berupa CSV dengan judul kolom teks,penilai1,penilai2,label. Nilainya 0 untuk normal, 1 untuk penipuan, dan 2 untuk promosi.
// Memakai GROQ_API_KEY di .env.local.
// Jalankan ulang untuk melanjutkan. Jawaban disimpan di sebelah berkas data, di hasil-model.jsonl atau hasil-model-kedua.jsonl.
import { createHash } from "node:crypto";
import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { analyze as analyze21 } from "../lib/analyze.ts";
import { analyze } from "./versi1.mjs";
import { analyze as analyzeLama2 } from "./versi2.mjs";

const Z = 1.959964;
// Disisakan untuk aplikasi yang sedang tayang, karena kuncinya sama.
const SISA_KUOTA = 20;
// Batasnya 10 permintaan dan 8.000 token per menit, sekitar 830 token per pesan.
const JEDA_MS = 7000;

export function bacaCSV(teks) {
  const baris = /^(?:"((?:[^"]|"")*)"|([^"\r\n][^\r\n]*)),([012])\r?$/gm;
  return [...teks.matchAll(baris)].map((m) => ({ teks: m[1]?.replaceAll('""', '"') ?? m[2], label: Number(m[3]) }));
}

export function bacaKedua(teks) {
  const baris = /^(?:"((?:[^"]|"")*)"|([^",\r\n]+)),([012]),([012]),([012])\r?$/gm;
  const isi = teks.replace(/^\uFEFF?teks,penilai1,penilai2,label\r?\n/, "");
  // Baris yang labelnya kosong atau salah tulis tidak boleh hilang diam-diam.
  const sisa = isi.replace(baris, "").trim();
  if (sisa) throw new Error(`Ada baris yang tidak terbaca: ${sisa.slice(0, 200)}`);
  return [...isi.matchAll(baris)].map((m) => ({
    teks: m[1]?.replaceAll('""', '"') ?? m[2], penilai: [Number(m[3]), Number(m[4])], label: Number(m[5]),
  }));
}

// Kappa Cohen untuk dua penilai.
export function kappa(pasangan) {
  const n = pasangan.length;
  const sama = pasangan.filter(([a, b]) => a === b).length / n;
  const bagian = (penilai, label) => pasangan.filter((p) => p[penilai] === label).length / n;
  const kebetulan = [0, 1, 2].reduce((s, l) => s + bagian(0, l) * bagian(1, l), 0);
  return (sama - kebetulan) / (1 - kebetulan);
}

export function wilson(k, n) {
  const p = k / n;
  const d = 1 + Z ** 2 / n;
  const tengah = (p + Z ** 2 / (2 * n)) / d;
  const lebar = (Z / d) * Math.sqrt((p * (1 - p)) / n + Z ** 2 / (4 * n ** 2));
  return [tengah - lebar, tengah + lebar];
}

// Uji eksak dua sisi. Dijumlahkan lewat logaritma supaya 0,5^n tidak menjadi nol.
export function mcnemar(b, c) {
  const n = b + c;
  let logSuku = n * Math.log(0.5);
  let jumlah = 0;
  for (let i = 0; i <= Math.min(b, c); i++) {
    jumlah += Math.exp(logSuku);
    logSuku += Math.log((n - i) / (i + 1));
  }
  return Math.min(1, 2 * jumlah);
}

export function ukur(tanda, label) {
  const hitung = (t, ...kelas) => label.filter((l, i) => tanda[i] === t && kelas.includes(l)).length;
  const [TP, FPnormal, FPpromo, FN, TN] = [hitung(true, 1), hitung(true, 0), hitung(true, 2), hitung(false, 1), hitung(false, 0, 2)];
  const FP = FPnormal + FPpromo;
  return {
    TP, FP, FPnormal, FPpromo, FN, TN,
    presisi: [TP / (TP + FP), ...wilson(TP, TP + FP)],
    recall: [TP / (TP + FN), ...wilson(TP, TP + FN)],
    akurasi: [(TP + TN) / label.length, ...wilson(TP + TN, label.length)],
    F1: (2 * TP) / (2 * TP + FP + FN),
  };
}

export function bandingkan(a, b, label) {
  const benar = (tanda, i) => tanda[i] === (label[i] === 1);
  const hanyaA = label.filter((_, i) => benar(a, i) && !benar(b, i)).length;
  const hanyaB = label.filter((_, i) => !benar(a, i) && benar(b, i)).length;
  return { hanyaA, hanyaB, p: mcnemar(hanyaA, hanyaB) };
}

// Bootstrap berpasangan: pesan yang sama diambil ulang untuk kedua pendekatan. Benihnya tetap supaya angkanya bisa diulang.
export function selisihF1(a, b, label, ulangan = 10000) {
  const n = label.length;
  const f1 = (tanda, indeks) => {
    let TP = 0;
    let jumlah = 0;
    for (const i of indeks) {
      const penipuan = label[i] === 1;
      if (tanda[i] && penipuan) TP++;
      jumlah += Number(tanda[i]) + Number(penipuan);
    }
    return jumlah ? (2 * TP) / jumlah : 0;
  };
  let benih = 1;
  const acak = () => (benih = (benih * 48271) % 2147483647) / 2147483647;
  const selisih = Array.from({ length: ulangan }, () => {
    const indeks = Array.from({ length: n }, () => Math.floor(acak() * n));
    return f1(b, indeks) - f1(a, indeks);
  }).sort((x, y) => x - y);
  const semua = label.map((_, i) => i);
  return [f1(b, semua) - f1(a, semua), selisih[Math.floor(0.025 * ulangan)], selisih[Math.ceil(0.975 * ulangan) - 1]];
}

export function cetak(nama, u) {
  const persen = (x) => (100 * x).toFixed(1).replace(".", ",");
  const sk = ([x, bawah, atas]) => `${persen(x)}% (SK 95% ${persen(bawah)}-${persen(atas)})`;
  console.log(`\n${nama}\n  TP ${u.TP}  FP ${u.FP} (${u.FPnormal} normal, ${u.FPpromo} promosi)  FN ${u.FN}  TN ${u.TN}`);
  console.log(`  presisi ${sk(u.presisi)}\n  recall  ${sk(u.recall)}\n  akurasi ${sk(u.akurasi)}\n  F1      ${u.F1.toFixed(3).replace(".", ",")}`);
}

export function cetakBanding(pasangan, label) {
  const angka = (x) => x.toFixed(3).replace(".", ",");
  for (const [namaA, a, namaB, b] of pasangan) {
    const { hanyaA, hanyaB, p } = bandingkan(a, b, label);
    const [beda, bawah, atas] = selisihF1(a, b, label);
    console.log(`\n${namaA} lawan ${namaB}\n  McNemar: hanya ${namaA} benar ${hanyaA}, hanya ${namaB} benar ${hanyaB}, p ${p < 0.001 ? "< 0,001" : `= ${angka(p)}`}`);
    console.log(`  selisih F1 ${angka(beda)} (SK 95% ${angka(bawah)} sampai ${angka(atas)})`);
  }
}

const sandi = (teks) => createHash("sha256").update(teks).digest("hex");

async function tanyaModel(data, berkasHasil, sudah) {
  const akar = new URL("../", import.meta.url);
  registerHooks({ resolve: (s, ctx, lanjut) => lanjut(s.startsWith("@/") ? new URL(`${s.slice(2)}.ts`, akar).href : s, ctx) });
  process.loadEnvFile(new URL(".env.local", akar));

  let info = {};
  let sisa = Infinity;
  let gagal = 0;
  const fetchAsli = globalThis.fetch;
  globalThis.fetch = async (...arg) => {
    const res = await fetchAsli(...arg);
    const isi = await res.clone().json().catch(() => ({}));
    info = { model: isi.model, sidik: isi.system_fingerprint, token: isi.usage?.total_tokens, mentah: isi.choices?.[0]?.message?.content };
    sisa = Number(res.headers.get("x-ratelimit-remaining-requests") ?? sisa);
    return res;
  };
  const { POST } = await import(new URL("app/api/periksa/route.ts", akar).href);

  // Berkas data urut per kelas. Diacak tetap supaya perubahan model antarhari tidak menimpa satu kelas saja.
  const acak = (i) => sandi(String(i));
  const antrean = data.map((_, i) => i).filter((i) => !sudah.has(i)).sort((a, b) => (acak(a) < acak(b) ? -1 : 1));

  for (const i of antrean) {
    if (sisa <= SISA_KUOTA || gagal >= 3) break;
    const mulai = Date.now();
    info = {};
    const res = await POST(new Request("http://lokal/", {
      method: "POST",
      body: JSON.stringify({ text: data[i].teks }),
    }));
    const jawaban = await res.json();
    appendFileSync(berkasHasil, JSON.stringify({ i, sandi: sandi(data[i].teks), waktu: new Date().toISOString(), status: res.status, ...info, ...jawaban }) + "\n");
    if (res.ok) sudah.set(i, jawaban.level);
    gagal = res.ok ? 0 : gagal + 1;
    await new Promise((r) => setTimeout(r, Math.max(0, mulai + JEDA_MS - Date.now())));
  }
  console.log(`Sisa kuota ${sisa}${gagal ? `, ${gagal} kegagalan terakhir berturut-turut` : ""}`);
}

async function utama(berkasData) {
  const isi = readFileSync(berkasData, "utf8");
  const kedua = /^\uFEFF?teks,penilai1,penilai2,label\r?\n/.test(isi);
  const data = kedua ? bacaKedua(isi) : bacaCSV(isi);
  const label = data.map((d) => d.label);
  const perKelas = [0, 1, 2].map((k) => label.filter((l) => l === k).length).join("/");
  if (kedua) {
    const pasangan = data.map((d) => d.penilai);
    console.log(`Data kedua: ${data.length} pesan (normal/penipuan/promosi ${perKelas})`);
    console.log(`Kappa Cohen ${kappa(pasangan).toFixed(3).replace(".", ",")}, ${pasangan.filter(([a, b]) => a !== b).length} label berbeda`);
  } else if (perKelas !== "569/335/239") throw new Error(`Jumlah normal/penipuan/promosi ${perKelas}, seharusnya 569/335/239.`);

  const tingkat = data.map((d) => analyze(d.teks).level);
  const aturan = tingkat.map((t) => t >= 1);
  const uAturan = ukur(aturan, label);
  cetak("Aturan", uAturan);
  if (!kedua && [uAturan.TP, uAturan.FP, uAturan.FN, uAturan.TN].join("/") !== "138/80/197/728") throw new Error("Hasil aturan berbeda dari naskah. Apakah scripts/versi1.mjs berubah?");

  // Clarity 2.1 disusun dari data pertama dan data uji tambahan, jadi hanya data kedua yang bisa menguji ketepatannya.
  // Ditetapkan 28 Desember 2026, sebelum data kedua dikumpulkan lengkap: ambang utamanya tingkat 2.
  const tingkat2 = kedua ? data.map((d) => analyze21(d.teks).level) : [];
  const clarity2 = tingkat2.map((t) => t >= 2);
  if (kedua) {
    const u = ukur(clarity2, label);
    cetak("Clarity 2.1 (tingkat 2+)", u);
    // Target disetujui 28 Desember 2026, sebelum data kedua dikumpulkan lengkap. Promosi dilaporkan terpisah.
    for (const [nama, k, kelas, tercapai] of [
      ["penipuan tertangkap, target minimal 80%", u.TP, 1, (p) => p >= 0.8],
      ["normal salah ditandai, target maksimal 5%", u.FPnormal, 0, (p) => p <= 0.05],
      ["promosi salah ditandai, tanpa target", u.FPpromo, 2],
    ]) {
      const n = label.filter((l) => l === kelas).length;
      if (!n) continue;
      const [bawah, atas] = wilson(k, n).map((p) => (100 * p).toFixed(1).replace(".", ","));
      const putusan = tercapai ? (tercapai(k / n) ? ": TERCAPAI" : ": TIDAK TERCAPAI") : "";
      console.log(`  ${nama}${putusan} (${k} dari ${n}, ${((100 * k) / n).toFixed(1).replace(".", ",")}%, SK 95% ${bawah}-${atas})`);
    }
    cetak("Clarity 2.1 pembanding (tingkat 1+)", ukur(tingkat2.map((t) => t >= 1), label));
    const sebelum = data.map((d) => analyzeLama2(d.teks).level >= 2);
    cetak("Clarity 2 sebelum diperbaiki (tingkat 2+)", ukur(sebelum, label));
    cetakBanding([["aturan", aturan, "Clarity 2.1", clarity2], ["Clarity 2", sebelum, "Clarity 2.1", clarity2]], label);
  }

  const berkasHasil = join(dirname(berkasData), kedua ? "hasil-model-kedua.jsonl" : "hasil-model.jsonl");
  const catatan = () => (existsSync(berkasHasil) ? readFileSync(berkasHasil, "utf8").trim().split("\n").filter(Boolean).map((b) => JSON.parse(b)) : []);
  // Jawaban dicocokkan lewat nomor baris, jadi urutan data tidak boleh berubah di antara dua kali jalan.
  if (catatan().some((c) => c.sandi && c.sandi !== sandi(data[c.i]?.teks ?? ""))) throw new Error(`Isi atau urutan data berubah sejak ${berkasHasil} dibuat.`);
  const sudah = new Map(catatan().filter((c) => c.status === 200).map((c) => [c.i, c.level]));
  if (sudah.size < data.length) await tanyaModel(data, berkasHasil, sudah);

  const semua = catatan();
  const berhasil = semua.filter((c) => c.status === 200);
  console.log(`\nModel: ${sudah.size} dari ${data.length} pesan terjawab, ${semua.length - berhasil.length} permintaan gagal.`);
  // Hasil sementara sengaja tidak dihitung, supaya tidak ada keputusan yang diambil dari data setengah jalan.
  if (sudah.size < data.length) return console.log("Belum lengkap. Jalankan lagi besok untuk melanjutkan.");

  // Ditetapkan 28 Desember 2026, sebelum data kedua dikumpulkan lengkap dan diuji: ambang utama model pada data kedua adalah 3.
  // Pada data pertama ambang itu hanya eksploratif, jadi di sana ambang utamanya tetap 1.
  const ambangModel = kedua ? 3 : 1;
  const model = data.map((_, i) => sudah.get(i) >= ambangModel);
  // Ditetapkan 27 Desember 2026, sebelum hasil model dihitung: gabungan utama memakai ambang 2, ambang 1 sebagai pembanding.
  const [gabungan2, gabungan1] = [2, 1].map((ambang) => tingkat.map((t, i) => t >= ambang || model[i]));
  cetak(`Model bahasa (tingkat ${ambangModel}+)`, ukur(model, label));
  if (kedua) cetak("Model bahasa pembanding (tingkat 1+)", ukur(data.map((_, i) => sudah.get(i) >= 1), label));
  cetak("Gabungan utama (tingkat 2+)", ukur(gabungan2, label));
  cetak("Gabungan pembanding (tingkat 1+)", ukur(gabungan1, label));
  cetakBanding([
    ["aturan", aturan, "model", model],
    ["aturan", aturan, "gabungan 2+", gabungan2],
    ["model", model, "gabungan 2+", gabungan2],
    ["aturan", aturan, "gabungan 1+", gabungan1],
    ["model", model, "gabungan 1+", gabungan1],
    ...(kedua ? [["model", model, "Clarity 2.1", clarity2]] : []),
  ], label);
  const tanggal = (c) => new Date(c.waktu).toLocaleDateString("id-ID", { dateStyle: "long", timeZone: "Asia/Jakarta" });
  console.log(`\nTanggal pengujian: ${tanggal(berhasil[0])} sampai ${tanggal(berhasil.at(-1))}`);
  console.log(`Model: ${[...new Set(berhasil.map((c) => c.model))].join(", ")}`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await utama(process.argv[2]);
