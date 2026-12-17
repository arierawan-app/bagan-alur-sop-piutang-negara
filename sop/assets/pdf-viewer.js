import * as pdfjsLib from "../vendor/pdfjs/pdf.mjs";

const { getDocument, GlobalWorkerOptions } = pdfjsLib;

const DASAR_PDFJS = new URL("../vendor/pdfjs/", import.meta.url).href;
GlobalWorkerOptions.workerSrc = new URL("../vendor/pdfjs/pdf.worker.mjs", import.meta.url).href;

const TINGKAT_ZOOM = [0.75, 0.85, 1, 1.15, 1.3, 1.5, 1.75];
const INDEKS_PAS_LEBAR = TINGKAT_ZOOM.indexOf(1);
const MAKS_PIKSEL_KANVAS = 4_500_000;

/**
 * Penampil PDF satu SOP berbasis PDF.js.
 * Semua elemen kontrol dibaca dari dalam `root` (section.reader).
 */
export class PenampilPdf {
  constructor(root, sop) {
    this.root = root;
    this.sop = sop;

    this.aktif = true;
    this.sesi = 0;
    this.tokenRender = 0;
    this.tugasMuat = null;
    this.dokumen = null;
    this.halaman = [];
    this.elemen = [];
    this.jumlah = sop.jumlahHalaman;
    this.indeksZoom = INDEKS_PAS_LEBAR;
    this.lebarPas = 0;
    this.halamanAktif = 1;
    this.siap = false;
    this.tugasAktif = null;
    this.timerUbahUkuran = null;
    this.rafScroll = null;

    this.panggung = root.querySelector('[data-peran="panggung"]');
    this.tumpukan = root.querySelector('[data-peran="tumpukan"]');
    this.status = root.querySelector('[data-peran="status"]');
    this.gagal = root.querySelector('[data-peran="gagal"]');
    this.gagalPesan = root.querySelector('[data-peran="gagal-pesan"]');
    this.pengumuman = root.querySelector('[data-peran="pengumuman"]');
    this.indikatorHalaman = root.querySelector('[data-peran="indikator-halaman"]');
    this.indikatorZoom = root.querySelector('[data-peran="indikator-zoom"]');

    this.tombol = {
      sebelumnya: root.querySelector('[data-aksi="hal-sebelumnya"]'),
      berikutnya: root.querySelector('[data-aksi="hal-berikutnya"]'),
      perkecil: root.querySelector('[data-aksi="zoom-keluar"]'),
      perbesar: root.querySelector('[data-aksi="zoom-masuk"]'),
      pasLebar: root.querySelector('[data-aksi="pas-lebar"]'),
    };

    this._onKlik = this._onKlik.bind(this);
    this._onScroll = this._onScroll.bind(this);
    this._onResize = this._onResize.bind(this);

    root.addEventListener("click", this._onKlik);
    this._perbaruiKontrol();
  }

  mulai() {
    return this._muat();
  }

  hancurkan() {
    this.aktif = false;
    this._bersihkan();
    this.root.removeEventListener("click", this._onKlik);
  }

  /* ------------------------------------------------------------------ muat */

  async _muat() {
    this._bersihkan();

    const sesi = ++this.sesi;
    this.siap = false;
    this.indeksZoom = INDEKS_PAS_LEBAR;
    this.halamanAktif = 1;
    this.jumlah = this.sop.jumlahHalaman;

    this.tumpukan.hidden = true;
    this.gagal.hidden = true;
    this.status.hidden = false;
    this._perbaruiKontrol();

    const url = new URL(this.sop.berkas, document.baseURI).href;

    try {
      const tugas = getDocument({
        url,
        cMapUrl: DASAR_PDFJS + "cmaps/",
        cMapPacked: true,
        standardFontDataUrl: DASAR_PDFJS + "standard_fonts/",
        wasmUrl: DASAR_PDFJS + "wasm/",
        iccUrl: DASAR_PDFJS + "iccs/",
      });
      this.tugasMuat = tugas;

      const dokumen = await tugas.promise;
      if (sesi !== this.sesi || !this.aktif) return;

      this.dokumen = dokumen;
      this.jumlah = dokumen.numPages;
      const halaman = await Promise.all(
        Array.from({ length: this.jumlah }, (_, i) => dokumen.getPage(i + 1))
      );
      if (sesi !== this.sesi || !this.aktif) return;

      this.halaman = halaman;
      this._ukurLebarPas();
      this._bangunHalaman();
      await this._renderUlang({ awal: true });
    } catch (galat) {
      if (sesi !== this.sesi || !this.aktif) return;
      if (
        galat?.name === "AbortException" ||
        galat?.name === "RenderingCancelledException"
      ) {
        return;
      }
      console.error("Gagal memuat PDF:", galat);
      this._tampilkanGagal();
    }
  }

  _bersihkan() {
    this.sesi += 1;
    this.tokenRender += 1;
    this._lepasPemantau();
    this._batalkanTugasRender();

    if (this.timerUbahUkuran) {
      clearTimeout(this.timerUbahUkuran);
      this.timerUbahUkuran = null;
    }
    if (this.rafScroll) {
      cancelAnimationFrame(this.rafScroll);
      this.rafScroll = null;
    }

    const tugas = this.tugasMuat;
    this.tugasMuat = null;
    this.dokumen = null;
    if (tugas) {
      try {
        const hasil = tugas.destroy();
        if (hasil && typeof hasil.catch === "function") hasil.catch(() => {});
      } catch {
        /* sudah dihancurkan */
      }
    }

    this.halaman = [];
    this.elemen = [];
    this.siap = false;
    this.tugasAktif = null;
    if (this.tumpukan) this.tumpukan.replaceChildren();
  }

  _tampilkanGagal() {
    this.siap = false;
    this.tumpukan.hidden = true;
    this.status.hidden = true;
    this.gagal.hidden = false;
    if (this.gagalPesan) {
      this.gagalPesan.textContent =
        "Periksa koneksi lalu coba muat ulang. Jika masih gagal, buka berkas PDF langsung di tab baru.";
    }
    this._perbaruiKontrol();
  }

  /* -------------------------------------------------------------- bangun UI */

  _ukurLebarPas() {
    const gaya = window.getComputedStyle(this.panggung);
    const kiri = parseFloat(gaya.paddingLeft) || 0;
    const kanan = parseFloat(gaya.paddingRight) || 0;
    const lebar = this.panggung.clientWidth - kiri - kanan;
    this.lebarPas = Math.max(240, Math.min(900, Math.floor(lebar || 320)));
  }

  _bangunHalaman() {
    this.tumpukan.replaceChildren();
    this.elemen = this.halaman.map((_, i) => {
      const fig = document.createElement("figure");
      fig.className = "halaman";
      fig.dataset.halaman = String(i + 1);
      fig.dataset.status = "memuat";

      const kapsi = document.createElement("figcaption");
      kapsi.className = "halaman__kapsi";
      const kiri = document.createElement("span");
      kiri.textContent = `Lembar ${i + 1} dari ${this.jumlah}`;
      const kanan = document.createElement("span");
      kanan.textContent = `Dokumen sumber hlm. ${this.sop.halamanAwal + i}`;
      kapsi.append(kiri, kanan);

      const kertas = document.createElement("div");
      kertas.className = "halaman__kertas";

      const kanvas = document.createElement("canvas");
      kanvas.setAttribute("role", "img");
      kanvas.setAttribute(
        "aria-label",
        `Halaman ${i + 1} dari ${this.jumlah} — ${this.sop.judul}`
      );

      const memuat = document.createElement("div");
      memuat.className = "halaman__memuat";
      const spinner = document.createElement("span");
      spinner.className = "pemuat pemuat--kecil";
      spinner.setAttribute("aria-hidden", "true");
      const teks = document.createElement("span");
      teks.textContent = `Memuat halaman ${i + 1}…`;
      memuat.append(spinner, teks);

      kertas.append(kanvas, memuat);
      fig.append(kapsi, kertas);
      this.tumpukan.appendChild(fig);
      return fig;
    });

    this._aturUkuranHalaman();
  }

  _aturUkuranHalaman() {
    if (!this.halaman.length) return;
    const lebar = Math.round(this.lebarPas * TINGKAT_ZOOM[this.indeksZoom]);
    for (let i = 0; i < this.halaman.length; i++) {
      const dasar = this.halaman[i].getViewport({ scale: 1 });
      const fig = this.elemen[i];
      if (!fig) continue;
      fig.style.width = `${lebar}px`;
      const kertas = fig.querySelector(".halaman__kertas");
      if (kertas) kertas.style.aspectRatio = `${dasar.width} / ${dasar.height}`;
    }
  }

  /* --------------------------------------------------------------- render */

  _batalkanTugasRender() {
    if (this.tugasAktif) {
      try {
        this.tugasAktif.cancel();
      } catch {
        /* abaikan */
      }
      this.tugasAktif = null;
    }
  }

  async _renderUlang({ awal = false } = {}) {
    if (!this.halaman.length) return;

    const token = ++this.tokenRender;
    this._batalkanTugasRender();
    this._aturUkuranHalaman();

    const urutan = Array.from({ length: this.jumlah }, (_, i) => i);
    const indeksAktif = Math.min(Math.max(this.halamanAktif, 1), this.jumlah) - 1;
    if (!awal && indeksAktif > 0) {
      urutan.splice(urutan.indexOf(indeksAktif), 1);
      urutan.unshift(indeksAktif);
    }

    for (const i of urutan) {
      if (token !== this.tokenRender || !this.aktif) return;
      await this._renderHalaman(i, token);
      if (token !== this.tokenRender || !this.aktif) return;

      if (awal && i === 0) {
        this.siap = true;
        this.tumpukan.hidden = false;
        this.status.hidden = true;
        this._pasangPemantau();
        this._perbaruiKontrol();
      }
    }
  }

  async _renderHalaman(i, token) {
    const fig = this.elemen[i];
    if (!fig) return false;

    const kanvas = fig.querySelector("canvas");
    const teksMemuat = fig.querySelector(".halaman__memuat span:last-child");
    fig.dataset.status = "memuat";
    if (teksMemuat) teksMemuat.textContent = `Memuat halaman ${i + 1}…`;

    const konteks = kanvas.getContext("2d", { alpha: false });
    if (!konteks) {
      fig.dataset.status = "gagal";
      if (teksMemuat) teksMemuat.textContent = `Halaman ${i + 1} gagal dimuat.`;
      return false;
    }

    const proksi = this.halaman[i];
    const dasar = proksi.getViewport({ scale: 1 });
    const lebarCss = this.lebarPas * TINGKAT_ZOOM[this.indeksZoom];
    const viewport = proksi.getViewport({ scale: lebarCss / dasar.width });

    let rasio = Math.min(window.devicePixelRatio || 1, 2);
    rasio = Math.min(
      rasio,
      Math.sqrt(MAKS_PIKSEL_KANVAS / (viewport.width * viewport.height))
    );
    rasio = Math.max(rasio, 0.5);

    kanvas.width = Math.max(1, Math.floor(viewport.width * rasio));
    kanvas.height = Math.max(1, Math.floor(viewport.height * rasio));

    konteks.fillStyle = "#ffffff";
    konteks.fillRect(0, 0, kanvas.width, kanvas.height);

    const tugas = proksi.render({
      canvasContext: konteks,
      viewport,
      transform: rasio !== 1 ? [rasio, 0, 0, rasio, 0, 0] : null,
      background: "#ffffff",
    });
    this.tugasAktif = tugas;

    try {
      await tugas.promise;
      if (this.tugasAktif === tugas) this.tugasAktif = null;
      if (token !== this.tokenRender || !this.aktif) return false;
      fig.dataset.status = "selesai";
      return true;
    } catch (galat) {
      if (this.tugasAktif === tugas) this.tugasAktif = null;
      if (token !== this.tokenRender || !this.aktif) return false;
      if (galat?.name === "RenderingCancelledException") return false;
      console.error(`Gagal merender halaman ${i + 1}:`, galat);
      fig.dataset.status = "gagal";
      if (teksMemuat) teksMemuat.textContent = `Halaman ${i + 1} gagal dimuat.`;
      return false;
    }
  }

  /* -------------------------------------------------------------- kontrol */

  _perbaruiKontrol() {
    const siap = this.siap;
    const jumlah = this.jumlah || this.sop.jumlahHalaman;

    if (this.indikatorHalaman) {
      this.indikatorHalaman.textContent = `Hal. ${this.halamanAktif} / ${jumlah}`;
    }
    if (this.indikatorZoom) {
      this.indikatorZoom.textContent = `${Math.round(
        TINGKAT_ZOOM[this.indeksZoom] * 100
      )}%`;
    }

    const { sebelumnya, berikutnya, perkecil, perbesar, pasLebar } = this.tombol;
    if (sebelumnya) sebelumnya.disabled = !siap || this.halamanAktif <= 1;
    if (berikutnya) berikutnya.disabled = !siap || this.halamanAktif >= jumlah;
    if (perkecil) perkecil.disabled = !siap || this.indeksZoom <= 0;
    if (perbesar) perbesar.disabled = !siap || this.indeksZoom >= TINGKAT_ZOOM.length - 1;

    if (pasLebar) {
      const aktif = this.indeksZoom === INDEKS_PAS_LEBAR;
      pasLebar.disabled = !siap || aktif;
      pasLebar.classList.toggle("alat__tombol--aktif", aktif);
      pasLebar.setAttribute("aria-pressed", String(aktif));
    }
  }

  _onKlik(event) {
    const tombol = event.target.closest("[data-aksi]");
    if (!tombol || !this.root.contains(tombol)) return;

    const aksi = tombol.dataset.aksi;
    if (aksi === "ulangi") {
      this.mulai();
      return;
    }
    if (!this.siap) return;

    switch (aksi) {
      case "hal-sebelumnya":
        this._pindahHalaman(this.halamanAktif - 1, true);
        break;
      case "hal-berikutnya":
        this._pindahHalaman(this.halamanAktif + 1, true);
        break;
      case "zoom-keluar":
        this._ubahZoom(-1);
        break;
      case "zoom-masuk":
        this._ubahZoom(1);
        break;
      case "pas-lebar":
        this._ubahZoom(INDEKS_PAS_LEBAR - this.indeksZoom);
        break;
      default:
        break;
    }
  }

  _ubahZoom(langkah) {
    if (!this.siap || !langkah) return;
    const baru = Math.min(
      TINGKAT_ZOOM.length - 1,
      Math.max(0, this.indeksZoom + langkah)
    );
    if (baru === this.indeksZoom) return;
    this.indeksZoom = baru;
    this._perbaruiKontrol();
    this._renderUlang().catch((galat) => console.error("Gagal mengubah zoom:", galat));
  }

  _pindahHalaman(target, umumkan = false) {
    if (!this.siap) return;
    const nomor = Math.min(this.jumlah, Math.max(1, target));
    if (nomor === this.halamanAktif) return;

    this.halamanAktif = nomor;
    this._perbaruiKontrol();

    const fig = this.elemen[nomor - 1];
    if (fig) {
      fig.scrollIntoView({ behavior: "auto", block: "start" });
    }
    if (umumkan && this.pengumuman) {
      this.pengumuman.textContent = `Halaman ${nomor} dari ${this.jumlah}`;
    }
  }

  /* ----------------------------------------------------------- scroll/resize */

  _pasangPemantau() {
    this._lepasPemantau();
    window.addEventListener("scroll", this._onScroll, { passive: true });
    window.addEventListener("resize", this._onResize, { passive: true });
    this._hitungHalamanAktif();
  }

  _lepasPemantau() {
    window.removeEventListener("scroll", this._onScroll);
    window.removeEventListener("resize", this._onResize);
    if (this.rafScroll) {
      cancelAnimationFrame(this.rafScroll);
      this.rafScroll = null;
    }
  }

  _onScroll() {
    if (!this.siap || this.rafScroll) return;
    this.rafScroll = requestAnimationFrame(() => {
      this.rafScroll = null;
      if (this.aktif && this.siap) this._hitungHalamanAktif();
    });
  }

  _hitungHalamanAktif() {
    if (!this.siap || !this.elemen.length) return;
    const alat = this.root.querySelector(".alat");
    if (!alat) return;

    const gayaAkar = window.getComputedStyle(document.documentElement);
    const tinggiAtas = parseFloat(gayaAkar.getPropertyValue("--tinggi-atas")) || 0;
    const rectAlat = alat.getBoundingClientRect();

    // Di layar kecil, pembaca PDF berada di bawah dossier. Saat bilah alat
    // belum lengket di atas (pengguna masih di dossier atau baru kembali dari
    // bawah), kembalikan penanda ke halaman pertama agar tombol tidak terkunci.
    if (rectAlat.top > tinggiAtas + 24) {
      if (this.halamanAktif !== 1) {
        this.halamanAktif = 1;
        this._perbaruiKontrol();
      }
      return;
    }

    const batasAtas = Math.max(rectAlat.bottom, tinggiAtas + 40);
    const acuan = batasAtas + Math.max(60, (window.innerHeight - batasAtas) * 0.32);

    let aktif = 1;
    for (let i = 0; i < this.elemen.length; i++) {
      const rect = this.elemen[i].getBoundingClientRect();
      if (rect.top <= acuan) aktif = i + 1;
      else break;
    }

    if (aktif !== this.halamanAktif) {
      this.halamanAktif = aktif;
      this._perbaruiKontrol();
    }
  }

  _onResize() {
    if (!this.siap) return;
    if (this.timerUbahUkuran) clearTimeout(this.timerUbahUkuran);
    this.timerUbahUkuran = setTimeout(() => {
      this.timerUbahUkuran = null;
      if (!this.aktif || !this.siap) return;
      const lama = this.lebarPas;
      this._ukurLebarPas();
      if (Math.abs(lama - this.lebarPas) < 2) return;
      this._renderUlang().catch((galat) =>
        console.error("Gagal menyesuaikan ukuran PDF:", galat)
      );
    }, 180);
  }
}
