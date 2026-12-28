// Run: pnpm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { analyze, checkLink } from "./analyze.ts";
import { classify, tokens } from "./bayes.ts";
import { WORDS } from "./weights.ts";

const ids = (text: string, ctx: string[] = []) => analyze(text, ctx).flags.map((f) => f.id);

test("phishing SMS lands in the top level", () => {
  const r = analyze("Nasabah Yth, akun Anda akan diblokir dalam 24 jam. Segera konfirmasi di bank-nusantara-tarif.top/login");
  assert.equal(r.level, 3);
  assert.ok(ids("akun Anda akan diblokir").includes("ancam"));
  assert.ok(r.flags.some((f) => f.id === "tautan"));
});

test("a real OTP warning is not read as a request", () => {
  const r = analyze("482913 adalah kode masuk DompetKu kamu. Kode ini rahasia, jangan berikan ke siapa pun.");
  assert.equal(r.level, 0);
  assert.ok(!ids("Bank tidak pernah meminta kode OTP").includes("kode"));
  assert.ok(ids("Tolong kirimkan kode OTP yang masuk ya").includes("kode"));
});

test("service messages are not read as requests or threats", () => {
  for (const [text, id] of [
    ["Terima kasih, kode voucher kamu sudah dipakai", "kode"],
    ["Kami TIDAK AKAN meminta kode verifikasi kamu", "kode"],
    ["Abaikan jika kamu tidak meminta kode ini", "kode"],
    ["RAHASIAKAN token kamu", "rahasia"],
    ["Penarikan dana kamu akan diproses oleh bank", "ancam"],
    ["Isi saldo tanpa biaya admin", "bayar"],
  ]) assert.ok(!ids(text).includes(id), text);
  for (const [text, id] of [
    ["Kasih kode yang masuk ke HP kamu ya", "kode"],
    ["Rahasiakan ini dari keluargamu", "rahasia"],
    ["Kasus kamu akan diproses hukum", "ancam"],
    ["Bayar biaya admin dulu supaya cair", "bayar"],
    ["Kalau tidak kirim kode OTP sekarang, akun kamu hangus", "kode"],
    ["Kami tidak meminta PIN, tapi kirim kode yang masuk ke HP kamu", "kode"],
    ["Kalau kamu tidak transfer dulu, paket dikembalikan", "bayar"],
    ["Tanpa bayar pajak hadiah tidak cair", "bayar"],
    ["Untuk perpanjangan kirim kode OTP ke kami", "kode"],
    ["Untuk cairkan tunjangan transfer dulu", "bayar"],
  ]) assert.ok(ids(text).includes(id), text);
  assert.equal(checkLink("http://bit.ly/abc").weight, 2);
});

test("context chips count without text, and never twice", () => {
  assert.equal(analyze("", ["kode"]).score, 3);
  assert.equal(analyze("kirim kode OTP-nya", ["kode"]).score, 3);
});

test("link checks", () => {
  assert.equal(checkLink("https://www.bca.co.id/promo").report.issues.length, 0);
  assert.ok(checkLink("bca-verifikasi.xyz").report.issues.some((i) => i.includes("BCA")));
  assert.ok(checkLink("bit.ly/abc").report.issues.length > 0);
  assert.equal(checkLink("danamon.co.id").report.issues.length, 0);
  assert.ok(checkLink("http://192.168.1.4/login").weight > 0);
  assert.ok(checkLink("kirimcepat.com/Foto_Paket.apk").report.issues.some((i) => i.includes(".apk")));
});

test("job and loan scams", () => {
  assert.ok(ids("Tugasnya like dan follow, gaji Rp150.000 per tugas").includes("kerja"));
  assert.ok(ids("Pinjaman cepat cair dalam 10 menit tanpa BI checking").includes("pinjol"));
  assert.ok(ids("Hai, ini aku. HP lamaku rusak. Bisa pinjam Rp500.000 dulu?").includes("kenalan"));
});

test("newer scams: screen sharing, mistaken transfer, QR to receive, family emergency", () => {
  assert.ok(ids("Silakan install AnyDesk lalu kirim 9 angkanya").includes("layar"));
  assert.ok(ids("Nyalakan berbagi layar supaya kami bantu").includes("layar"));
  assert.ok(ids("Maaf kak saya salah transfer ke rekening kakak").includes("salah"));
  assert.ok(ids("Scan QRIS ini untuk menerima dana refund").includes("qris"));
  assert.ok(ids("Masukkan PIN kamu untuk mencairkan hadiah").includes("qris"));
  assert.ok(ids("Bu, anak ibu kecelakaan, butuh biaya operasi").includes("darurat"));
  assert.ok(ids("Ma, aku ditahan polisi").includes("darurat"));
  // Paying by QR is normal, and "terima kasih" is not receiving.
  assert.ok(!ids("Scan QRIS di kasir untuk bayar ya, terima kasih").includes("qris"));
  assert.ok(!ids("Jangan salah transfer ya, cek nomornya dulu").includes("salah"));
});

test("redaction masks contact data but keeps rupiah amounts", async () => {
  const { redact } = await import("./ai.ts");
  const r = redact("Hubungi +62 812-3456-7890 atau rina@contoh.id, kode 482913, gaji Rp150.000");
  assert.equal(r.text, "Hubungi [ANGKA] atau [EMAIL], kode [ANGKA], gaji Rp150.000");
  assert.equal(r.count, 3);
});

test("disguised spelling is read, and marks still point at the original text", () => {
  const text = "Slmt! No anda M-dptkan hadiah, hub admin";
  const r = analyze(text);
  assert.ok(r.flags.some((f) => f.id === "hadiah"));
  assert.ok(r.spans.some((s) => s.rule === "hadiah" && text.slice(s.start, s.end) === "dptkan hadiah"));
  assert.ok(r.spans.some((s) => s.rule === "pindah" && text.slice(s.start, s.end) === "hub admin"));
  assert.ok(!ids("Bank tdk pernah minta kode OTP").includes("kode"));
});

test("account numbers, phone credit, gambling, free-host sites", () => {
  assert.ok(ids("Uangnya krm ke rek BRI 0021 0102 3456 509 an Budi").includes("rekening"));
  assert.ok(ids("Tolong belikan mama pulsa 50 ribu").includes("pulsa"));
  assert.ok(!ids("Isi ulang pulsa kamu sekarang di aplikasi").includes("pulsa"));
  assert.ok(ids("Situs gacor, pasti maxwin").includes("judi"));
  assert.ok(checkLink("www.info-hadiah.blogspot.com").weight > 0);
  assert.equal(checkLink("blogspot.com").weight, 0);
});

test("scams that slipped past Clarity 2.1", () => {
  for (const t of [
    "Bonus saldo Rp2.750.000 telah dikirim ke akun kamu. Mulai bermain sekarang di ln.run/abc12",
    "Kerja paruh waktu, cukup menyelesaikan misi ringan, penghasilan Rp300.000 sehari",
    "Ada perubahan tarif transfer menjadi Rp150.000 per bulan. Perubahan tarif transaksi berlaku malam ini, segera isi formulir",
    "Kak, paketnya hilang di gudang. Kami beri ganti rugi, hubungi admin ya",
    "Cek status bansos di kemensos-bantuan.com",
    "Hari ini kami putuskan aliran listrik rumah Anda. Segera hubungi petugas",
  ]) assert.ok(analyze(t).level >= 2, t);
  assert.equal(checkLink("https://www.posindonesia.co.id/id/tracking").weight, 0);
});

test("digits and apostrophes inside a word do not hide it", () => {
  const text = "Sela'mat Anda dapat H4diah";
  const r = analyze(text);
  assert.deepEqual(r.spans.filter((s) => s.rule === "hadiah").map((s) => text.slice(s.start, s.end)), ["Sela'mat Anda", "dapat H4diah"]);
  assert.ok(!ids("Jum'at jam 10 di gedung A3").length);
});

test("a repeated phrase counts once, two different phrases count for one more", () => {
  const weight = (t: string) => analyze(t).flags.find((f) => f.id === "judi")?.weight;
  assert.equal(weight("saldo gratis, SALDO GRATIS"), 2);
  assert.equal(weight("saldo gratis, situs gacor"), 3);
});

test("the word classifier needs no numbers, ignores links, and survives odd words", () => {
  assert.ok(!Object.keys(WORDS).some((w) => /\d/.test(w)));
  assert.deepEqual(tokens("cek www.pemenang.com 08123456789 ya").map((t) => t.word), ["cek", "ya"]);
  assert.equal(classify("constructor toString __proto__", { prior: -1, words: { hadiah: 3 } }).score, -1);
  assert.equal(classify("dapat HADIAH", { prior: -1, words: { hadiah: 3 } }).score, 2);
});

test("ordinary messages stay below the warning level", () => {
  for (const t of [
    "Besok rapat jam 9 di ruang 3, jangan lupa bawa laptop",
    "Kak, total belanjanya Rp85.000 ya. Bisa transfer ke BCA 1234567890 a.n. Toko Sari",
    "Selamat pagi Bapak/Ibu, undangan rapat wali murid hari Sabtu pukul 08.00 di aula sekolah. Terima kasih",
    "Pendaftaran lomba dibuka sampai 15 Februari. Info lengkap hubungi panitia di 081234567890",
    "Info: mulai 1 Januari terdapat penyesuaian tarif transfer antarbank menjadi Rp2.500. Info lengkap di aplikasi",
    "Halo, kurir akan segera mengirimkan paket Anda. Lacak di https://bit.ly/abc",
    "Maaf kak barangnya retur aja kalau kekecilan, nanti aku kirim yang baru",
    "Poin membership kamu akan hangus 31 Desember, tukar di kasir ya",
    "Dokumen laporan sudah di drive, mohon diunduh sebelum rapat",
    "Kami putuskan rapatnya pindah ke hari Kamis",
  ]) assert.ok(analyze(t).level < 2, t);
});
