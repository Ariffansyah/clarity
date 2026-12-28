// Pakai: node --test scripts/uji.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { latih, lipatan, lipatanMirip } from "./bayes.mjs";
import { latihBobot } from "./clarity2.mjs";
import { bacaCSV, bacaKedua, bandingkan, kappa, mcnemar, selisihF1, ukur, wilson } from "./uji.mjs";

const dekat = (a, b, toleransi = 5e-5) => assert.ok(Math.abs(a - b) < toleransi, `${a} bukan ${b}`);

test("CSV dengan koma, kutip ganda, dan baris baru di dalam pesan", () => {
  assert.deepEqual(bacaCSV('Teks,label\r\n"a, ""b""\nc",1\r\nhalo, 2 ya,0\r\nakhir,2'), [
    { teks: 'a, "b"\nc', label: 1 },
    { teks: "halo, 2 ya", label: 0 },
    { teks: "akhir", label: 2 },
  ]);
});

test("data kedua dengan dua penilai, dan baris cacat ditolak", () => {
  const judul = "teks,penilai1,penilai2,label\r\n";
  assert.deepEqual(bacaKedua(`${judul}"a, ""b""\nc",1,0,1\r\nhalo,0,0,0\r\n`), [
    { teks: 'a, "b"\nc', penilai: [1, 0], label: 1 },
    { teks: "halo", penilai: [0, 0], label: 0 },
  ]);
  assert.equal(bacaKedua(`${judul}promo,2,2,2\n`)[0].label, 2);
  assert.throws(() => bacaKedua(`${judul}halo,0,0,0\nlabel kosong,1,,1\n`), /label kosong/);
});

test("kappa Cohen dari tabel 20/5/10/15", () => {
  const ulang = (n, p) => Array.from({ length: n }, () => p);
  dekat(kappa([...ulang(20, [1, 1]), ...ulang(5, [1, 0]), ...ulang(10, [0, 1]), ...ulang(15, [0, 0])]), 0.4, 1e-12);
  assert.equal(kappa([[1, 1], [0, 0]]), 1);
  // Tiga label: sama 3/4, kebetulan (2*1 + 1*1 + 1*2)/16.
  dekat(kappa([[0, 0], [0, 2], [1, 1], [2, 2]]), (3 / 4 - 5 / 16) / (1 - 5 / 16), 1e-12);
});

test("Wilson cocok dengan contoh 81/263 dari Newcombe (1998)", () => {
  const [bawah, atas] = wilson(81, 263);
  dekat(bawah, 0.2553);
  dekat(atas, 0.3662);
});

test("McNemar eksak dua sisi", () => {
  dekat(mcnemar(2, 10), (2 * 79) / 4096, 1e-12);
  assert.equal(mcnemar(5, 5), 1);
  assert.equal(mcnemar(0, 0), 1);
  assert.ok(mcnemar(0, 1143) >= 0 && mcnemar(0, 1143) < 1e-300);
});

test("promosi yang ditandai dihitung sebagai salah tanda", () => {
  const label = [1, 1, 0, 2, 2];
  const a = [true, false, false, true, false];
  const u = ukur(a, label);
  assert.deepEqual([u.TP, u.FP, u.FPpromo, u.FN, u.TN], [1, 1, 1, 1, 2]);
  assert.equal(u.F1, 0.5);
  assert.deepEqual(bandingkan(a, [true, true, true, true, false], label), { hanyaA: 1, hanyaB: 1, p: 1 });
});

test("selisih F1 berpasangan", () => {
  const label = Array.from({ length: 200 }, (_, i) => (i < 100 ? 1 : 0));
  const sempurna = label.map((l) => l === 1);
  const separuh = label.map((_, i) => i < 50);
  assert.deepEqual(selisihF1(separuh, separuh, label, 200), [0, 0, 0]);
  const [beda, bawah, atas] = selisihF1(separuh, sempurna, label, 2000);
  dekat(beda, 1 - 100 / 150);
  assert.ok(bawah > 0.2 && bawah < beda && beda < atas && atas < 0.5);
  assert.deepEqual(selisihF1(separuh, sempurna, label, 2000), [beda, bawah, atas]);
});

test("Naive Bayes cocok dengan contoh Manning dkk. (2008), bab 13", () => {
  const nilai = latih([
    { teks: "Chinese Beijing Chinese", penipuan: true },
    { teks: "Chinese Chinese Shanghai", penipuan: true },
    { teks: "Chinese Macao", penipuan: true },
    { teks: "Tokyo Japan Chinese", penipuan: false },
  ]);
  const [bukan, penipuan] = nilai("Chinese Chinese Chinese Tokyo Japan");
  dekat(Math.exp(penipuan), (3 / 4) * (3 / 7) ** 3 * (1 / 14) ** 2, 1e-12);
  dekat(Math.exp(bukan), (1 / 4) * (2 / 9) ** 5, 1e-12);
});

test("lipatan berimbang menurut label", () => {
  const label = [...Array(569).fill(0), ...Array(335).fill(1), ...Array(239).fill(2)];
  const l = lipatan(label);
  for (const kelas of [0, 1, 2]) {
    const isi = Array.from({ length: 10 }, (_, f) => l.filter((x, i) => x === f && label[i] === kelas).length);
    assert.ok(Math.max(...isi) - Math.min(...isi) <= 1);
  }
});

test("pesan mirip masuk ke lipatan yang sama", () => {
  const l = lipatanMirip(["selamat anda menang mobil", "besok rapat jam sembilan", "selamat anda menang motor", "hore anda menang motor"], 2);
  assert.equal(l[0], l[2]);
  assert.equal(l[2], l[3]);
  assert.notEqual(l[0], l[1]);
});

test("bobot Clarity 2 hanya memuat kata yang ada di minimal dua pesan", () => {
  const { prior, words } = latihBobot([
    { teks: "hadiah mobil", penipuan: true },
    { teks: "hadiah 0812345678", penipuan: true },
    { teks: "rapat besok", penipuan: false },
    { teks: "rapat sari", penipuan: false },
  ]);
  assert.deepEqual(Object.keys(words), ["hadiah", "rapat"]);
  assert.equal(prior, 0);
  // hadiah: (2+1)/(2+2) lawan (0+1)/(2+2), jadi ln 3.
  assert.equal(words.hadiah, 1.1);
  assert.equal(words.rapat, -1.1);
});
