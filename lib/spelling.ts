// Short forms and disguised spellings common in Indonesian messages, collected from the 2016 public SMS set.
const FORMS: Record<string, string> = Object.fromEntries(
  `selamat: slmt slamat selmt slamt
  mendapat: mendpt mndpt mndapat
  mendapatkan: mendptkan mendptkn mendpatkn mendpatkan mdptkan mndptkan medptkan
  dapatkan: dptkan dptkn
  dapat: dpt
  meraih: mraih
  tanpa: tnpa
  pemenang: pmenang pemenag pmng
  hadiah: hdiah hadia hdh
  nomor: no nmr nmor nomer
  nomor rekening: norek
  rekening: rek
  rekeningnya: reknya
  transfer: tf trf trnsfer transper tranfer transfr
  hubungi: hub hubngi hbg
  kirim: krm kirm
  bayar: byr
  pinjam: pnjm pnjam
  pulsa: pls
  segera: sgr sgra
  sekarang: skrg skrang
  telepon: tlp telp tlpn tlf
  yang: yg
  dengan: dgn dg
  untuk: utk untk
  tidak: tdk
  sudah: sdh udh udah
  belum: blm
  karena: krn
  jangan: jgn
  bapak: bpk
  saya: sy
  kamu: kmu
  dari: dr dri
  pada: pd
  kalau: klo kalo
  bisa: bs
  harga: hrg
  informasi: info
  tanggal: tgl`
    .split("\n")
    .flatMap((line) => {
      const [full, short] = line.split(":");
      return short.trim().split(" ").map((s) => [s, full.trim()]);
    }),
);

// Words scammers disguise with digits ("p1njaman") or apostrophes ("sela'mat") to get past filters.
const DISGUISED = new Set("selamat hadiah pinjaman dana tanpa saldo bonus slot gacor judi undian pemenang menang rekening transfer pulsa klik mendapatkan dapatkan".split(" "));
const DIGITS: Record<string, string> = { "0": "o", "1": "i", "3": "e", "4": "a", "5": "s" };

function plain(word: string): string | undefined {
  if (Object.hasOwn(FORMS, word)) return FORMS[word];
  const bare = word.replace(/['’`]/g, "").replace(/[01345]/g, (d) => DIGITS[d]);
  return bare !== word && DISGUISED.has(bare) ? bare : undefined;
}

/** Spells short forms out. `origin(start, end)` maps a range of the new text back to the original. */
export function normalize(text: string) {
  let out = "";
  const from: number[] = [];
  const to: number[] = [];
  let pos = 0;
  const keep = (end: number) => {
    for (; pos < end; pos++) {
      out += text[pos];
      from.push(pos);
      to.push(pos + 1);
    }
  };
  for (const m of text.matchAll(/[\p{L}\p{N}_]+(?:['’`][\p{L}\p{N}_]+)*/gu)) {
    const word = plain(m[0].toLowerCase());
    if (!word) continue;
    keep(m.index);
    const end = m.index + m[0].length;
    for (const c of word) {
      out += c;
      from.push(m.index);
      to.push(end);
    }
    pos = end;
  }
  keep(text.length);
  return { text: out, origin: (start: number, end: number) => ({ start: from[start], end: to[end - 1] }) };
}
