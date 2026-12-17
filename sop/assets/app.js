import { PenampilPdf } from "./pdf-viewer.js";

const URL_DATA = new URL("../data/sop.json", import.meta.url);

const IKON = {
  cari: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.8-3.8"/>',
  tutup: '<path d="M6 6l12 12M18 6 6 18"/>',
  panahKanan: '<path d="M5 12h14M13 6l6 6-6 6"/>',
  panahKiri: '<path d="M19 12H5M11 6l-6 6 6 6"/>',
  chevronKiri: '<path d="m15 18-6-6 6-6"/>',
  chevronKanan: '<path d="m9 18 6-6-6-6"/>',
  kurang: '<path d="M5 12h14"/>',
  tambah: '<path d="M12 5v14M5 12h14"/>',
  pasLebar: '<path d="M3 12h18M7 8l-4 4 4 4M17 8l4 4-4 4"/>',
  eksternal:
    '<path d="M14 4h6v6M20 4l-9 9M18 13v5a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h5"/>',
  unduh: '<path d="M12 4v11M7 11l5 5 5-5M5 20h14"/>',
  peringatan: '<path d="M12 4 3 20h18L12 4zM12 10v4M12 17.2v.1"/>',
};

const state = {
  data: null,
  query: "",
  view: null,
  homeScrollY: 0,
  viewer: null,
};

const app = document.getElementById("aplikasi");

function ikon(nama, ukuran = 18) {
  return `<svg viewBox="0 0 24 24" width="${ukuran}" height="${ukuran}" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${IKON[nama] || ""}</svg>`;
}

function esc(nilai) {
  return String(nilai ?? "").replace(/[&<>"']/g, (huruf) => {
    switch (huruf) {
      case "&":
        return "&amp;";
      case "<":
        return "&lt;";
      case ">":
        return "&gt;";
      case '"':
        return "&quot;";
      case "'":
        return "&#39;";
      default:
        return huruf;
    }
  });
}

function pad(nomor) {
  return String(nomor).padStart(2, "0");
}

function normal(teks) {
  return String(teks)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/* -------------------------------------------------------------------------- */
/* Inisialisasi                                                               */
/* -------------------------------------------------------------------------- */

async function mulai() {
  pasangPintasanGlobal();

  try {
    const respons = await fetch(URL_DATA);
    if (!respons.ok) throw new Error(`HTTP ${respons.status}`);
    const data = await respons.json();
    if (!data || !Array.isArray(data.sop) || data.sop.length !== 99) {
      throw new Error("Indeks SOP tidak lengkap.");
    }

    for (const sop of data.sop) {
      sop._cari = normal(
        [
          sop.judul,
          sop.judulDaftar,
          sop.kode || "",
          `sop ${sop.nomor}`,
          pad(sop.nomor),
          String(sop.nomor).padStart(3, "0"),
          `halaman ${sop.halamanAwal} ${sop.halamanAkhir}`,
          `hlm ${sop.halamanAwal} ${sop.halamanAkhir}`,
        ].join(" ")
      );
    }

    state.data = data;
    if ("scrollRestoration" in history) history.scrollRestoration = "manual";

    window.addEventListener("hashchange", tanganiRute);
    tanganiRute();
  } catch (galat) {
    console.error("Gagal memuat indeks:", galat);
    tampilkanGalatMuat();
  }
}

function pasangPintasanGlobal() {
  document.addEventListener("keydown", (event) => {
    if (state.view !== "home") return;
    const target = event.target;
    const sedangMengetik =
      target instanceof HTMLElement &&
      (target.tagName === "INPUT" ||
        target.tagName === "TEXTAREA" ||
        target.isContentEditable);

    if (
      event.key === "/" &&
      !sedangMengetik &&
      !event.metaKey &&
      !event.ctrlKey &&
      !event.altKey
    ) {
      const input = document.getElementById("cari-sop");
      if (input) {
        event.preventDefault();
        input.focus();
        input.select();
      }
      return;
    }

    if (event.key === "Escape" && target instanceof HTMLElement && target.id === "cari-sop") {
      if (state.query) {
        event.preventDefault();
        ubahPencarian("", { fokus: true });
      }
    }
  });
}

/* -------------------------------------------------------------------------- */
/* Rute                                                                       */
/* -------------------------------------------------------------------------- */

function bacaRute() {
  const mentah = window.location.hash.replace(/^#\/?/, "").trim();
  if (!mentah) return { view: "home" };

  const cocok = mentah.match(/^sop\/(\d{1,3})\/?$/);
  if (cocok) {
    const nomor = Number(cocok[1]);
    if (nomor >= 1 && nomor <= state.data.sop.length) {
      return { view: "detail", nomor };
    }
  }
  return { view: "tidak-ditemukan" };
}

function tanganiRute() {
  if (!state.data) return;

  const rute = bacaRute();
  const ruteSebelumnya = state.view;

  if (state.view === "home" && rute.view !== "home") {
    state.homeScrollY = window.scrollY;
  }

  if (state.viewer) {
    state.viewer.hancurkan();
    state.viewer = null;
  }

  if (rute.view === "detail") {
    const sop = state.data.sop[rute.nomor - 1];
    renderDetail(sop);
    state.view = "detail";
    window.scrollTo(0, 0);
    const judul = document.getElementById("judul-sop");
    if (judul) judul.focus({ preventScroll: true });
    return;
  }

  if (rute.view === "home") {
    renderHome();
    state.view = "home";
    const tujuanY = state.homeScrollY || 0;
    requestAnimationFrame(() => {
      window.scrollTo(0, tujuanY);
      // Pada pemuatan pertama, biarkan fokus tetap di awal dokumen agar
      // tautan "Lewati ke konten" menjadi perhentian Tab pertama. Saat kembali
      // dari halaman lain, pindahkan fokus ke konten utama.
      if (ruteSebelumnya && ruteSebelumnya !== "home") {
        const utama = document.getElementById("konten");
        if (utama) utama.focus({ preventScroll: true });
      }
    });
    return;
  }

  renderTidakDitemukan();
  state.view = "tidak-ditemukan";
  window.scrollTo(0, 0);
}

/* -------------------------------------------------------------------------- */
/* Halaman awal                                                               */
/* -------------------------------------------------------------------------- */

function htmlBaris(sop) {
  return `
    <li>
      <a class="baris" href="#/sop/${sop.nomor}" data-nomor="${sop.nomor}">
        <span class="baris__no" aria-hidden="true">${pad(sop.nomor)}</span>
        <span class="baris__judul">${esc(sop.judul)}</span>
        <span class="baris__hal">
          <span>hlm. ${sop.halamanAwal}–${sop.halamanAkhir}</span>
          <small>${sop.jumlahHalaman} halaman</small>
        </span>
        <span class="baris__panah" aria-hidden="true">${ikon("panahKanan", 20)}</span>
      </a>
    </li>`;
}

function renderHome() {
  const { sumber, sop } = state.data;
  const total = sop.length;

  document.title = "SOP Pengurusan Piutang Negara";
  document.body.dataset.tampilan = "home";

  app.innerHTML = `
    <main id="konten" tabindex="-1">
      <section class="hero" aria-labelledby="judul-utama">
        <div class="wadah hero__grid">
          <div class="hero__utama">
            <p class="hero__atas">Indeks berkas <span aria-hidden="true">/</span> Daftar SOP Bidang Piutang Negara</p>
            <h1 id="judul-utama">
              <span>SOP</span>
              <span>Pengurusan</span>
              <span>Piutang Negara</span>
            </h1>
          </div>
          <div class="hero__samping">
            <p class="hero__sumber">Keputusan Direktur Jenderal Kekayaan Negara Nomor ${esc(sumber.nomor)} tentang Perubahan Keempat atas Keputusan Direktur Jenderal Kekayaan Negara Nomor 145/KN/2013.</p>
          </div>
        </div>
      </section>

      <section class="katalog" aria-labelledby="judul-katalog">
        <div class="wadah katalog__kepala">
          <h2 id="judul-katalog">Daftar SOP</h2>
          <p>Pilih judul untuk membuka pratinjau PDF sesuai halaman dokumen sumber.</p>
        </div>

        <div class="cari-wadah">
          <div class="wadah cari-baris">
            <form class="cari" role="search" id="form-cari">
              <label class="sr-only" for="cari-sop">Cari nomor atau judul SOP</label>
              <span class="cari__ikon" aria-hidden="true">${ikon("cari", 19)}</span>
              <input class="cari__input" id="cari-sop" name="q" type="search" placeholder="Cari nomor atau judul SOP…" autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="search" aria-controls="daftar-sop" value="${esc(state.query)}">
              <button class="cari__hapus" id="hapus-cari" type="button" aria-label="Hapus pencarian" hidden>${ikon("tutup", 16)}</button>
              <kbd class="cari__kbd" aria-hidden="true">/</kbd>
            </form>
            <p class="cari__info" id="info-hasil" role="status" aria-live="polite"></p>
          </div>
        </div>

        <div class="wadah">
          <ol class="daftar" id="daftar-sop" aria-label="Daftar 99 SOP Pengurusan Piutang Negara"></ol>
          <div class="kosong" id="kondisi-kosong" hidden>
            <p class="kosong__judul">Tidak ada SOP yang cocok</p>
            <p class="kosong__teks">Tidak ditemukan nomor atau judul yang memuat <strong id="kosong-kata"></strong>. Coba kata kunci lain atau tampilkan seluruh daftar.</p>
            <button class="tombol" id="kosong-reset" type="button">Tampilkan semua ${total} SOP</button>
          </div>
        </div>
      </section>
    </main>`;

  pasangPeristiwaHome();
  ubahPencarian(state.query);
}

function pasangPeristiwaHome() {
  const form = document.getElementById("form-cari");
  const input = document.getElementById("cari-sop");
  const hapus = document.getElementById("hapus-cari");
  const daftar = document.getElementById("daftar-sop");
  const reset = document.getElementById("kosong-reset");

  form?.addEventListener("submit", (event) => event.preventDefault());
  input?.addEventListener("input", () => ubahPencarian(input.value));
  hapus?.addEventListener("click", () => ubahPencarian("", { fokus: true }));
  reset?.addEventListener("click", () => ubahPencarian("", { fokus: true }));

  daftar?.addEventListener("click", (event) => {
    const tautan = event.target instanceof Element ? event.target.closest("a.baris") : null;
    if (tautan) state.homeScrollY = window.scrollY;
  });
}

function ubahPencarian(nilai, { fokus = false } = {}) {
  state.query = nilai;

  const input = document.getElementById("cari-sop");
  const daftar = document.getElementById("daftar-sop");
  const kosong = document.getElementById("kondisi-kosong");
  const info = document.getElementById("info-hasil");
  const hapus = document.getElementById("hapus-cari");
  if (!daftar) return;

  if (input && input.value !== nilai) input.value = nilai;

  const bersih = normal(nilai);
  const token = bersih ? bersih.split(" ").filter(Boolean) : [];
  const semua = state.data.sop;
  const hasil = token.length
    ? semua.filter((sop) =>
        token.every((kata) =>
          /^\d+$/.test(kata) ? Number(kata) === sop.nomor : sop._cari.includes(kata)
        )
      )
    : semua;

  daftar.innerHTML = hasil.map(htmlBaris).join("");
  daftar.hidden = hasil.length === 0;
  kosong.hidden = hasil.length !== 0;
  if (hapus) hapus.hidden = nilai.length === 0;

  if (info) {
    info.textContent = token.length
      ? `${hasil.length} dari ${semua.length} SOP`
      : `${semua.length} SOP`;
  }

  if (!hasil.length) {
    const kata = document.getElementById("kosong-kata");
    if (kata) kata.textContent = `“${nilai.trim()}”`;
  }

  if (fokus && input) {
    input.focus();
    const panjang = input.value.length;
    try {
      input.setSelectionRange(panjang, panjang);
    } catch {
      /* abaikan */
    }
  }
}

/* -------------------------------------------------------------------------- */
/* Halaman detail                                                             */
/* -------------------------------------------------------------------------- */

function htmlCatatan(sop) {
  const bagian = [];

  if (!sop.kode) {
    bagian.push(`
      <div class="catatan">
        <p class="catatan__label">Nomor SOP</p>
        <p>Lembar SOP ini tidak mencantumkan nomor. Urutan <strong>${sop.nomor}</strong> mengikuti Daftar SOP Bidang Piutang Negara pada Lampiran II.</p>
      </div>`);
  }

  if (sop.judulDaftarBerbeda) {
    bagian.push(`
      <div class="catatan">
        <p class="catatan__label">Judul pada Daftar SOP</p>
        <p>Lembar SOP memakai judul di atas. Daftar SOP (Lampiran II) menuliskannya sebagai <strong>${esc(sop.judulDaftar)}</strong>.</p>
      </div>`);
  }

  return bagian.join("");
}

function htmlUrutan(sop) {
  const daftar = state.data.sop;
  const sebelum = sop.nomor > 1 ? daftar[sop.nomor - 2] : null;
  const berikut = sop.nomor < daftar.length ? daftar[sop.nomor] : null;

  const kiri = sebelum
    ? `<a class="urutan__tautan" href="#/sop/${sebelum.nomor}">
         <span class="urutan__label">← SOP sebelumnya</span>
         <span class="urutan__no">SOP ${pad(sebelum.nomor)}</span>
         <span class="urutan__judul">${esc(sebelum.judul)}</span>
       </a>`
    : `<a class="urutan__tautan" href="#/">
         <span class="urutan__label">← Kembali ke daftar</span>
         <span class="urutan__judul">99 SOP Pengurusan Piutang Negara</span>
       </a>`;

  const kanan = berikut
    ? `<a class="urutan__tautan urutan__tautan--berikut" href="#/sop/${berikut.nomor}">
         <span class="urutan__label">SOP berikutnya →</span>
         <span class="urutan__no">SOP ${pad(berikut.nomor)}</span>
         <span class="urutan__judul">${esc(berikut.judul)}</span>
       </a>`
    : `<a class="urutan__tautan urutan__tautan--berikut" href="#/">
         <span class="urutan__label">Kembali ke daftar →</span>
         <span class="urutan__judul">99 SOP Pengurusan Piutang Negara</span>
       </a>`;

  return `<nav class="urutan" aria-label="Navigasi antar-SOP">${kiri}${kanan}</nav>`;
}

function renderDetail(sop) {
  const { sumber, sop: daftar } = state.data;
  const nomorFile = String(sop.nomor).padStart(3, "0");

  document.title = `SOP ${sop.nomor}: ${sop.judul} — SOP Pengurusan Piutang Negara`;
  document.body.dataset.tampilan = "detail";

  app.innerHTML = `
    <header class="topbar topbar--rekat">
      <div class="topbar__isi topbar__isi--detail">
        <a class="kembali" href="#/">
          ${ikon("panahKiri", 17)}
          <span>Daftar SOP</span>
        </a>
        <span class="topbar__konteks">SOP ${sop.nomor} dari ${daftar.length}</span>
        <span class="topbar__dok">${esc(sumber.sebutan)}</span>
      </div>
    </header>

    <main id="konten">
      <div class="detail">
        <aside class="dossier" aria-label="Informasi SOP">
          <div class="dossier__inner">
            <p class="dossier__label">Nomor urut dalam daftar</p>
            <div class="dossier__nomor">
              <span class="dossier__angka">${pad(sop.nomor)}</span>
              <span class="dossier__dari">dari ${daftar.length} SOP</span>
            </div>
            <h1 class="dossier__judul" id="judul-sop" tabindex="-1">${esc(sop.judul)}</h1>

            <dl class="meta">
              <div>
                <dt>Nomor SOP</dt>
                <dd>${sop.kode ? esc(sop.kode) : 'Tidak dicantumkan pada lembar SOP'}</dd>
              </div>
              <div>
                <dt>Letak di dokumen sumber</dt>
                <dd>Halaman ${sop.halamanAwal}–${sop.halamanAkhir} <span>(${sop.jumlahHalaman} halaman)</span></dd>
              </div>
              <div>
                <dt>Berkas pratinjau</dt>
                <dd>sop-${nomorFile}.pdf</dd>
              </div>
            </dl>

            ${htmlCatatan(sop)}

            <div class="dossier__sumber">
              <p><strong>Sumber</strong>Keputusan Direktur Jenderal Kekayaan Negara Nomor ${esc(sumber.nomor)} tentang Perubahan Keempat atas Keputusan Direktur Jenderal Kekayaan Negara Nomor 145/KN/2013.</p>
            </div>
          </div>
        </aside>

        <section class="reader" id="reader" aria-label="Pratinjau PDF SOP ${sop.nomor}">
          <div class="alat" role="group" aria-label="Alat pratinjau PDF">
            <div class="alat__kelompok" role="group" aria-label="Navigasi halaman">
              <button type="button" class="alat__tombol" data-aksi="hal-sebelumnya" aria-label="Halaman sebelumnya" disabled>${ikon("chevronKiri", 17)}</button>
              <span class="alat__indikator" data-peran="indikator-halaman">Hal. 1 / ${sop.jumlahHalaman}</span>
              <button type="button" class="alat__tombol" data-aksi="hal-berikutnya" aria-label="Halaman berikutnya" disabled>${ikon("chevronKanan", 17)}</button>
            </div>

            <span class="alat__pemisah" aria-hidden="true"></span>

            <div class="alat__kelompok" role="group" aria-label="Ukuran tampilan">
              <button type="button" class="alat__tombol" data-aksi="zoom-keluar" aria-label="Perkecil tampilan" disabled>${ikon("kurang", 17)}</button>
              <span class="alat__indikator alat__indikator--zoom" data-peran="indikator-zoom">100%</span>
              <button type="button" class="alat__tombol" data-aksi="zoom-masuk" aria-label="Perbesar tampilan" disabled>${ikon("tambah", 17)}</button>
              <button type="button" class="alat__tombol alat__tombol--aktif" data-aksi="pas-lebar" aria-label="Pas lebar" aria-pressed="true" title="Sesuaikan dengan lebar layar" disabled>${ikon("pasLebar", 17)}<span class="alat__teks">Pas lebar</span></button>
            </div>

            <div class="alat__kelompok alat__kelompok--kanan">
              <button type="button" class="alat__tombol" data-aksi="buka-cari" aria-label="Cari teks dalam PDF" aria-expanded="false" aria-controls="panel-cari-pdf" title="Cari dalam PDF (Ctrl/⌘ + F)" disabled>${ikon("cari", 17)}<span class="alat__teks">Cari</span></button>
              <a class="alat__tautan" href="${esc(sop.berkas)}" target="_blank" rel="noopener" aria-label="Buka PDF di tab baru">${ikon("eksternal", 17)}<span class="alat__teks">Tab baru</span></a>
              <a class="alat__tautan" href="${esc(sop.berkas)}" download="sop-${nomorFile}.pdf" aria-label="Unduh PDF SOP ${sop.nomor}">${ikon("unduh", 17)}<span class="alat__teks">Unduh</span></a>
            </div>
          </div>

          <div class="pencarian" id="panel-cari-pdf" data-peran="panel-cari" role="search" aria-label="Cari teks dalam PDF" hidden>
            <div class="pencarian__isi">
              <div class="pencarian__kotak">
                <span class="pencarian__ikon" aria-hidden="true">${ikon("cari", 17)}</span>
                <label class="sr-only" for="cari-dalam-pdf">Cari kata dalam PDF</label>
                <input class="pencarian__input" id="cari-dalam-pdf" data-peran="masukan-cari" type="search" placeholder="Cari kata dalam PDF…" autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="search">
                <button type="button" class="pencarian__hapus" data-aksi="hapus-cari" aria-label="Bersihkan kata kunci" hidden>${ikon("tutup", 15)}</button>
              </div>
              <p class="pencarian__status" data-peran="status-cari" role="status" aria-live="polite">Cari di seluruh halaman PDF</p>
              <div class="pencarian__navigasi" role="group" aria-label="Navigasi hasil pencarian">
                <button type="button" class="pencarian__tombol" data-aksi="hasil-sebelumnya" aria-label="Hasil sebelumnya" title="Hasil sebelumnya (Shift+Enter)" disabled>${ikon("chevronKiri", 17)}</button>
                <button type="button" class="pencarian__tombol" data-aksi="hasil-berikutnya" aria-label="Hasil berikutnya" title="Hasil berikutnya (Enter)" disabled>${ikon("chevronKanan", 17)}</button>
                <button type="button" class="pencarian__tutup" data-aksi="tutup-cari" aria-label="Tutup pencarian" title="Tutup pencarian (Esc)">${ikon("tutup", 17)}</button>
              </div>
            </div>
          </div>

          <div class="panggung" id="panggung-pdf" data-peran="panggung">
            <div class="pemuat-pdf" data-peran="status" role="status" aria-live="polite">
              <span class="pemuat pemuat--terang" aria-hidden="true"></span>
              <p>Memuat dokumen SOP…</p>
              <small>SOP ${sop.nomor} · ${sop.jumlahHalaman} halaman</small>
            </div>

            <div class="tumpukan" data-peran="tumpukan" hidden></div>

            <div class="gagal-pdf" data-peran="gagal" role="alert" hidden>
              ${ikon("peringatan", 30)}
              <h2>PDF tidak dapat dimuat</h2>
              <p data-peran="gagal-pesan">Periksa koneksi lalu coba muat ulang.</p>
              <div class="gagal-pdf__aksi">
                <button type="button" class="tombol tombol--terang" data-aksi="ulangi">Coba muat ulang</button>
                <a class="tombol tombol--hantu" href="${esc(sop.berkas)}" target="_blank" rel="noopener">Buka PDF di tab baru</a>
              </div>
            </div>
          </div>

          ${htmlUrutan(sop)}

          <p class="sumber-pdf"><strong>Sumber:</strong> ${esc(sumber.sebutan)} — Keputusan Direktur Jenderal Kekayaan Negara Nomor ${esc(sumber.nomor)}. Kutipan halaman ${sop.halamanAwal}–${sop.halamanAkhir} dari dokumen sumber (${sumber.jumlahHalaman} halaman).</p>

          <p class="sr-only" data-peran="pengumuman" aria-live="polite"></p>
        </section>
      </div>
    </main>`;

  state.viewer = new PenampilPdf(document.getElementById("reader"), sop);
  state.viewer.mulai();
}

/* -------------------------------------------------------------------------- */
/* Keadaan gagal                                                              */
/* -------------------------------------------------------------------------- */

function renderTidakDitemukan() {
  document.title = "SOP tidak ditemukan — SOP Pengurusan Piutang Negara";
  document.body.dataset.tampilan = "home";

  app.innerHTML = `
    <main id="konten" tabindex="-1">
      <section class="tidak-ditemukan">
        <div class="wadah">
          <div class="tidak-ditemukan__kotak">
            <p class="tidak-ditemukan__kode">Tautan tidak dikenali</p>
            <h1>SOP tidak ditemukan</h1>
            <p>Alamat ini tidak memuat nomor SOP 1–99. Kembali ke daftar untuk memilih SOP berdasarkan nomor atau judul.</p>
            <a class="tombol" href="#/">Lihat 99 SOP</a>
          </div>
        </div>
      </section>
    </main>`;
}

function tampilkanGalatMuat() {
  document.body.dataset.tampilan = "home";
  app.innerHTML = `
    <div class="galat-muat" role="alert">
      <h1>Indeks SOP gagal dimuat</h1>
      <p>Berkas data SOP tidak dapat dibaca. Periksa koneksi internet Anda, lalu muat ulang halaman.</p>
      <button type="button" class="tombol" id="muat-ulang-galat">Muat ulang</button>
    </div>`;
  document.getElementById("muat-ulang-galat")?.addEventListener("click", () => {
    window.location.reload();
  });
}

mulai();
