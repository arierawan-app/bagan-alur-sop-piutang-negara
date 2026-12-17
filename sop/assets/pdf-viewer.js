import * as pdfjsLib from "../vendor/pdfjs/pdf.mjs";

const { getDocument, GlobalWorkerOptions } = pdfjsLib;

const DASAR_PDFJS = new URL("../vendor/pdfjs/", import.meta.url).href;
GlobalWorkerOptions.workerSrc = new URL("../vendor/pdfjs/pdf.worker.mjs", import.meta.url).href;

const TINGKAT_ZOOM = [0.75, 0.85, 1, 1.15, 1.3, 1.5, 1.75];
const INDEKS_PAS_LEBAR = TINGKAT_ZOOM.indexOf(1);
const MAKS_PIKSEL_KANVAS = 4_500_000;

function normalCari(teks) {
  return String(teks)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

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
    this.teksSiap = false;
    this.indeksTeks = null;
    this.janjiTeks = null;
    this.kataKunci = "";
    this.hasilCari = [];
    this.hasilAktif = -1;
    this.tokenCari = 0;
    this.panelCariTerbuka = false;
    this.sedangMenyiapkanTeks = false;
    this.galatTeks = false;

    this.panggung = root.querySelector('[data-peran="panggung"]');
    this.tumpukan = root.querySelector('[data-peran="tumpukan"]');
    this.status = root.querySelector('[data-peran="status"]');
    this.gagal = root.querySelector('[data-peran="gagal"]');
    this.gagalPesan = root.querySelector('[data-peran="gagal-pesan"]');
    this.pengumuman = root.querySelector('[data-peran="pengumuman"]');
    this.indikatorHalaman = root.querySelector('[data-peran="indikator-halaman"]');
    this.indikatorZoom = root.querySelector('[data-peran="indikator-zoom"]');
    this.panelCari = root.querySelector('[data-peran="panel-cari"]');
    this.masukanCari = root.querySelector('[data-peran="masukan-cari"]');
    this.statusCari = root.querySelector('[data-peran="status-cari"]');
    this.tombolCari = root.querySelector('[data-aksi="buka-cari"]');
    this.tombolHapusCari = root.querySelector('[data-aksi="hapus-cari"]');
    this.tombolHasilSebelumnya = root.querySelector('[data-aksi="hasil-sebelumnya"]');
    this.tombolHasilBerikutnya = root.querySelector('[data-aksi="hasil-berikutnya"]');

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
    this._onInputCari = this._onInputCari.bind(this);
    this._onKeydownCari = this._onKeydownCari.bind(this);
    this._onKeydownGlobal = this._onKeydownGlobal.bind(this);

    root.addEventListener("click", this._onKlik);
    this.masukanCari?.addEventListener("input", this._onInputCari);
    this.masukanCari?.addEventListener("keydown", this._onKeydownCari);
    window.addEventListener("keydown", this._onKeydownGlobal);
    this._perbaruiStatusCari();
    this._perbaruiKontrol();
  }

  mulai() {
    return this._muat();
  }

  hancurkan() {
    this.aktif = false;
    this._bersihkan();
    this.root.removeEventListener("click", this._onKlik);
    this.masukanCari?.removeEventListener("input", this._onInputCari);
    this.masukanCari?.removeEventListener("keydown", this._onKeydownCari);
    window.removeEventListener("keydown", this._onKeydownGlobal);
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
      if (sesi !== this.sesi || !this.aktif) return;
      this._pastikanIndeksTeks().catch(() => {});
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
    this.tokenCari += 1;
    this._lepasPemantau();
    this._batalkanTugasRender();

    this.teksSiap = false;
    this.indeksTeks = null;
    this.janjiTeks = null;
    this.kataKunci = "";
    this.hasilCari = [];
    this.hasilAktif = -1;
    this.panelCariTerbuka = false;
    this.sedangMenyiapkanTeks = false;
    this.galatTeks = false;
    if (this.panelCari) this.panelCari.hidden = true;
    if (this.masukanCari) this.masukanCari.value = "";
    this.root.classList.remove("reader--mencari");
    this.root.style.setProperty("--tinggi-cari", "0px");
    if (this.tombolCari) {
      this.tombolCari.classList.remove("alat__tombol--aktif");
      this.tombolCari.setAttribute("aria-expanded", "false");
    }
    this._perbaruiStatusCari();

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

      const lapisan = document.createElement("div");
      lapisan.className = "lapisan-cari";
      lapisan.setAttribute("aria-hidden", "true");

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

      kertas.append(kanvas, lapisan, memuat);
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

    if (this.tombolCari) this.tombolCari.disabled = !siap;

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
      case "buka-cari":
        if (this.panelCariTerbuka) this._tutupPanelCari();
        else this._bukaPanelCari();
        break;
      case "tutup-cari":
        this._tutupPanelCari();
        break;
      case "hapus-cari":
        this._hapusKataKunci();
        break;
      case "hasil-sebelumnya":
        this._langkahHasil(-1);
        break;
      case "hasil-berikutnya":
        this._langkahHasil(1);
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

  /* ------------------------------------------------------------------ cari */

  _pastikanIndeksTeks() {
    if (this.teksSiap) return Promise.resolve();
    if (this.janjiTeks) return this.janjiTeks;

    const sesi = this.sesi;
    this.janjiTeks = (async () => {
      const indeks = [];
      for (let i = 0; i < this.halaman.length; i++) {
        if (sesi !== this.sesi || !this.aktif) return;
        const konten = await this.halaman[i].getTextContent();
        if (sesi !== this.sesi || !this.aktif) return;
        indeks.push(this._buatIndeksHalaman(konten, i + 1));
      }
      if (sesi !== this.sesi || !this.aktif) return;
      this.indeksTeks = indeks;
      this.teksSiap = true;
      if (this.kataKunci.trim() && this.panelCariTerbuka && !this.sedangMenyiapkanTeks) {
        this._jalankanPencarian().catch(() => {});
      }
    })();
    return this.janjiTeks;
  }

  _buatIndeksHalaman(konten, nomor) {
    const proksi = this.halaman[nomor - 1];
    const viewport = proksi.getViewport({ scale: 1 });
    const lebarHalaman = viewport.width || 1;
    const tinggiHalaman = viewport.height || 1;
    const items = [];
    const peta = [];
    let teks = "";

    for (const item of konten.items || []) {
      if (typeof item?.str !== "string" || item.str.length === 0) continue;
      const str = item.str;
      const indeksItem = items.length;

      let kotak = { kiri: 0, atas: 0, lebar: 0, tinggi: 0, miring: true };
      try {
        const tx = pdfjsLib.Util.transform(viewport.transform, item.transform);
        const tinggiFont = Math.hypot(tx[2], tx[3]);
        if (tinggiFont > 0 && item.width > 0) {
          const ax = tx[0] / tinggiFont;
          const ay = tx[1] / tinggiFont;
          const x0 = tx[4];
          const y0 = tx[5];
          const x1 = x0 + ax * item.width;
          const y1 = y0 + ay * item.width;
          const bx = tx[2];
          const by = tx[3];
          const minX = Math.min(x0, x1, x0 + bx, x1 + bx);
          const maxX = Math.max(x0, x1, x0 + bx, x1 + bx);
          const minY = Math.min(y0, y1, y0 + by, y1 + by);
          const maxY = Math.max(y0, y1, y0 + by, y1 + by);
          kotak = {
            kiri: minX / lebarHalaman,
            atas: minY / tinggiHalaman,
            lebar: (maxX - minX) / lebarHalaman,
            tinggi: (maxY - minY) / tinggiHalaman,
            miring:
              Math.abs(ay) > 0.01 ||
              Math.abs(ax - 1) > 0.01 ||
              Math.abs(bx) > 0.01,
          };
        }
      } catch {
        /* kotak tidak valid: teks tetap dicari, sorotan dilewati */
      }
      items.push({ panjang: str.length, ...kotak });

      for (let pos = 0; pos < str.length; pos++) {
        const asli = str[pos];
        if (/\s/.test(asli)) {
          if (teks.length > 0 && !teks.endsWith(" ")) {
            teks += " ";
            peta.push({ item: -1, pos: 0 });
          }
          continue;
        }
        const normal = asli
          .normalize("NFD")
          .replace(/[\u0300-\u036f]/g, "")
          .toLowerCase();
        for (let k = 0; k < normal.length; k++) {
          const huruf = normal[k];
          if (/\s/.test(huruf)) {
            if (teks.length > 0 && !teks.endsWith(" ")) {
              teks += " ";
              peta.push({ item: -1, pos: 0 });
            }
          } else {
            teks += huruf;
            peta.push({ item: indeksItem, pos });
          }
        }
      }

      if (item.hasEOL && teks.length > 0 && !teks.endsWith(" ")) {
        teks += " ";
        peta.push({ item: -1, pos: 0 });
      }
    }

    while (teks.endsWith(" ")) {
      teks = teks.slice(0, -1);
      peta.pop();
    }
    return { nomor, teks, peta, items };
  }

  _cariKata(kunci) {
    const hasil = [];
    if (!this.indeksTeks || !kunci) return hasil;
    for (const halaman of this.indeksTeks) {
      let dari = 0;
      while (dari <= halaman.teks.length - kunci.length) {
        const posisi = halaman.teks.indexOf(kunci, dari);
        if (posisi < 0) break;
        hasil.push({
          halaman: halaman.nomor,
          awal: posisi,
          akhir: posisi + kunci.length,
        });
        dari = posisi + Math.max(1, kunci.length);
      }
    }
    return hasil;
  }

  async _jalankanPencarian() {
    const token = ++this.tokenCari;
    const kunci = normalCari(this.kataKunci);
    this._bersihkanSorotanCari();
    this.hasilCari = [];
    this.hasilAktif = -1;
    this.galatTeks = false;

    if (!kunci) {
      this.sedangMenyiapkanTeks = false;
      this._perbaruiStatusCari();
      return;
    }

    if (!this.teksSiap) {
      this.sedangMenyiapkanTeks = true;
      this._perbaruiStatusCari();
      try {
        await this._pastikanIndeksTeks();
      } catch {
        if (token === this.tokenCari) {
          this.sedangMenyiapkanTeks = false;
          this.galatTeks = true;
          this._perbaruiStatusCari();
        }
        return;
      }
      if (token !== this.tokenCari || !this.aktif) return;
      this.sedangMenyiapkanTeks = false;
    }

    if (!this.teksSiap) {
      this._perbaruiStatusCari();
      return;
    }

    const hasil = this._cariKata(kunci);
    if (token !== this.tokenCari || !this.aktif) return;
    this.hasilCari = hasil;
    if (!hasil.length) {
      this._perbaruiStatusCari();
      return;
    }

    this._bangunSorotanCari();
    const halamanSekarang = Math.min(Math.max(this.halamanAktif, 1), this.jumlah);
    let indeksAwal = hasil.findIndex((h) => h.halaman >= halamanSekarang);
    if (indeksAwal < 0) indeksAwal = 0;
    this._pilihHasilCari(indeksAwal, { gulir: true, umumkan: false });
  }

  _kotakHasil(halaman, awal, akhir) {
    const perItem = new Map();
    for (let k = awal; k < akhir; k++) {
      const p = halaman.peta[k];
      if (!p || p.item < 0) continue;
      const ada = perItem.get(p.item);
      if (!ada) perItem.set(p.item, { awal: p.pos, akhir: p.pos + 1 });
      else {
        ada.awal = Math.min(ada.awal, p.pos);
        ada.akhir = Math.max(ada.akhir, p.pos + 1);
      }
    }

    const kotak = [];
    for (const [indeks, rentang] of perItem) {
      const item = halaman.items[indeks];
      if (!item || item.lebar <= 0 || item.tinggi <= 0) continue;
      let kiri = item.kiri;
      let lebar = item.lebar;
      if (!item.miring && item.panjang > 0) {
        const a = Math.max(0, rentang.awal) / item.panjang;
        const b = Math.min(item.panjang, rentang.akhir) / item.panjang;
        kiri = item.kiri + item.lebar * a;
        lebar = item.lebar * Math.max(0.001, b - a);
      }
      kotak.push({
        kiri,
        atas: item.atas,
        lebar: Math.max(lebar, 0.002),
        tinggi: item.tinggi,
      });
    }
    return kotak;
  }

  _bersihkanSorotanCari() {
    if (!this.elemen?.length) return;
    for (const fig of this.elemen) {
      fig.querySelector(".lapisan-cari")?.replaceChildren();
    }
  }

  _bangunSorotanCari() {
    this._bersihkanSorotanCari();
    for (let i = 0; i < this.hasilCari.length; i++) {
      const hasil = this.hasilCari[i];
      const halaman = this.indeksTeks?.[hasil.halaman - 1];
      const lapisan = this.elemen[hasil.halaman - 1]?.querySelector(".lapisan-cari");
      if (!halaman || !lapisan) continue;
      for (const kotak of this._kotakHasil(halaman, hasil.awal, hasil.akhir)) {
        const sorot = document.createElement("span");
        sorot.className = "sorot-cari";
        sorot.dataset.hasil = String(i);
        const pad = kotak.tinggi * 0.08;
        sorot.style.left = `${(kotak.kiri * 100).toFixed(3)}%`;
        sorot.style.top = `${((kotak.atas - pad) * 100).toFixed(3)}%`;
        sorot.style.width = `${(kotak.lebar * 100).toFixed(3)}%`;
        sorot.style.height = `${((kotak.tinggi + pad * 2) * 100).toFixed(3)}%`;
        lapisan.appendChild(sorot);
      }
    }
  }

  _pilihHasilCari(indeks, { gulir = true, umumkan = true } = {}) {
    const total = this.hasilCari.length;
    if (!total) {
      this.hasilAktif = -1;
      this._perbaruiStatusCari();
      return;
    }

    const i = ((indeks % total) + total) % total;
    if (this.hasilAktif >= 0) {
      for (const el of this.root.querySelectorAll(
        `.sorot-cari[data-hasil="${this.hasilAktif}"]`
      )) {
        el.classList.remove("sorot-cari--aktif");
      }
    }
    this.hasilAktif = i;
    const aktif = this.root.querySelectorAll(`.sorot-cari[data-hasil="${i}"]`);
    for (const el of aktif) el.classList.add("sorot-cari--aktif");

    const halaman = this.hasilCari[i].halaman;
    if (gulir && aktif[0]) {
      this.halamanAktif = Math.min(Math.max(halaman, 1), this.jumlah);
      this._perbaruiKontrol();
      aktif[0].scrollIntoView({ behavior: "auto", block: "center", inline: "nearest" });
    }
    this._perbaruiStatusCari();
    if (umumkan && this.pengumuman) {
      this.pengumuman.textContent = `Hasil ${i + 1} dari ${total}, halaman ${halaman}`;
    }
  }

  _langkahHasil(arah) {
    if (!this.hasilCari.length) return;
    const dasar = this.hasilAktif < 0 ? 0 : this.hasilAktif + arah;
    this._pilihHasilCari(dasar, { gulir: true, umumkan: true });
  }

  _perbaruiStatusCari() {
    const total = this.hasilCari.length;
    let teks = "Cari di seluruh halaman PDF";
    let status = "idle";

    if (this.kataKunci.trim()) {
      if (this.galatTeks) {
        teks = "Teks PDF tidak dapat dibaca";
        status = "tidak";
      } else if (this.sedangMenyiapkanTeks) {
        teks = "Menyiapkan indeks teks…";
        status = "menunggu";
      } else if (!total) {
        teks = "Tidak ditemukan";
        status = "tidak";
      } else {
        teks = `${this.hasilAktif + 1} dari ${total} hasil`;
        status = "ada";
      }
    }

    if (this.statusCari) {
      this.statusCari.textContent = teks;
      this.statusCari.dataset.status = status;
    }
    const banyak = total > 1;
    if (this.tombolHasilSebelumnya) this.tombolHasilSebelumnya.disabled = !banyak;
    if (this.tombolHasilBerikutnya) this.tombolHasilBerikutnya.disabled = !banyak;
    if (this.tombolHapusCari) this.tombolHapusCari.hidden = this.kataKunci.length === 0;
  }

  _perbaruiTinggiPanelCari() {
    const tinggi =
      this.panelCari && !this.panelCari.hidden
        ? Math.round(this.panelCari.getBoundingClientRect().height)
        : 0;
    this.root.style.setProperty("--tinggi-cari", `${tinggi}px`);
    return tinggi;
  }

  _bukaPanelCari() {
    if (!this.siap || !this.panelCari) return;
    const alat = this.root.querySelector(".alat");
    const gayaAkar = window.getComputedStyle(document.documentElement);
    const tinggiAtas = parseFloat(gayaAkar.getPropertyValue("--tinggi-atas")) || 0;
    const lengket = alat ? alat.getBoundingClientRect().top <= tinggiAtas + 24 : false;

    this.panelCari.hidden = false;
    this.panelCariTerbuka = true;
    this.root.classList.add("reader--mencari");
    if (this.tombolCari) {
      this.tombolCari.classList.add("alat__tombol--aktif");
      this.tombolCari.setAttribute("aria-expanded", "true");
    }
    this._perbaruiStatusCari();
    const tinggi = this._perbaruiTinggiPanelCari();
    if (lengket && tinggi > 0) window.scrollBy(0, tinggi);
    this.masukanCari?.focus({ preventScroll: true });
    this.masukanCari?.select();
  }

  _tutupPanelCari({ fokus = true } = {}) {
    if (!this.panelCari) return;
    const alat = this.root.querySelector(".alat");
    const gayaAkar = window.getComputedStyle(document.documentElement);
    const tinggiAtas = parseFloat(gayaAkar.getPropertyValue("--tinggi-atas")) || 0;
    const lengket = alat ? alat.getBoundingClientRect().top <= tinggiAtas + 24 : false;
    const tinggiLama = this._perbaruiTinggiPanelCari();

    this.panelCari.hidden = true;
    this.panelCariTerbuka = false;
    this.root.classList.remove("reader--mencari");
    this.root.style.setProperty("--tinggi-cari", "0px");
    this.tokenCari += 1;
    this.kataKunci = "";
    if (this.masukanCari) this.masukanCari.value = "";
    this.hasilCari = [];
    this.hasilAktif = -1;
    this.sedangMenyiapkanTeks = false;
    this.galatTeks = false;
    this._bersihkanSorotanCari();
    if (this.tombolCari) {
      this.tombolCari.classList.remove("alat__tombol--aktif");
      this.tombolCari.setAttribute("aria-expanded", "false");
    }
    this._perbaruiStatusCari();
    if (lengket && tinggiLama > 0) window.scrollBy(0, -tinggiLama);
    if (fokus) this.tombolCari?.focus({ preventScroll: true });
  }

  _hapusKataKunci() {
    if (this.masukanCari) {
      this.masukanCari.value = "";
      this.masukanCari.focus({ preventScroll: true });
    }
    this.kataKunci = "";
    this._jalankanPencarian().catch((galat) =>
      console.error("Gagal mencari teks PDF:", galat)
    );
  }

  _onInputCari() {
    if (!this.panelCariTerbuka || !this.masukanCari) return;
    this.kataKunci = this.masukanCari.value;
    this._jalankanPencarian().catch((galat) =>
      console.error("Gagal mencari teks PDF:", galat)
    );
  }

  _onKeydownCari(event) {
    if (event.key === "Enter") {
      event.preventDefault();
      if (!this.hasilCari.length) return;
      this._langkahHasil(event.shiftKey ? -1 : 1);
    } else if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      this._tutupPanelCari();
    }
  }

  _onKeydownGlobal(event) {
    if (!this.aktif || !this.siap || event.defaultPrevented) return;
    if (
      (event.ctrlKey || event.metaKey) &&
      !event.altKey &&
      event.key.toLowerCase() === "f"
    ) {
      event.preventDefault();
      if (!this.panelCariTerbuka) this._bukaPanelCari();
      else {
        this.masukanCari?.focus({ preventScroll: true });
        this.masukanCari?.select();
      }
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

    const tinggiPanelCari =
      this.panelCari && !this.panelCari.hidden ? this.panelCari.offsetHeight : 0;
    const batasAtas = Math.max(rectAlat.bottom, tinggiAtas + 40) + tinggiPanelCari;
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
    if (this.panelCariTerbuka) this._perbaruiTinggiPanelCari();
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
