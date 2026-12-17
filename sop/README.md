# 99 SOP Pengurusan Piutang Negara — Indeks & Pratinjau PDF

Aplikasi statis untuk menjelajahi **99 Standar Operasional Prosedur Pengurusan Piutang Negara** dari dokumen sumber `SOP PN KEP 515_2021.pdf`. Identitas di dalam dokumen: **Keputusan Direktur Jenderal Kekayaan Negara Nomor 516/KN/2021** tentang Perubahan Keempat atas Keputusan Direktur Jenderal Kekayaan Negara Nomor 145/KN/2013.

- Halaman awal: 99 judul SOP, pencarian nomor/judul, tautan yang dapat dibagikan (`#/sop/52`).
- Halaman SOP: informasi nomor SOP, judul, rentang halaman sumber, dan pratinjau PDF.js per SOP.
- **Pencarian teks dalam PDF:** tombol **Cari** di bilah alat atau `Ctrl/⌘ + F`. Kata kunci dicari di seluruh halaman (tidak peka huruf besar/kecil dan diakritik), semua kecocokan disorot, hasil aktif disorot lebih tegas, dan pengguna dapat berpindah hasil dengan tombol panah, `Enter`, atau `Shift + Enter`. `Esc` menutup panel pencarian.
- Sumber tunggal: seluruh judul, nomor, rentang halaman, dan isi PDF berasal dari dokumen sumber tersebut.

## Struktur

```
sop/
├── index.html
├── assets/
│   ├── app.js              # router hash, pencarian, tampilan halaman
│   ├── pdf-viewer.js       # penampil PDF.js (navigasi, zoom, status)
│   ├── styles.css
│   ├── favicon.svg
│   └── fonts/              # Petrona & Plus Jakarta Sans (OFL)
├── data/sop.json           # indeks 99 SOP hasil ekstraksi
├── pdf/sop-001.pdf … sop-099.pdf
├── scripts/
│   ├── bangun_data.py      # ekstrak indeks + pecah PDF per SOP
│   └── verifikasi_data.py  # validasi 99 SOP, halaman, dan berkas PDF
└── vendor/pdfjs/           # PDF.js 6.5.438 (Apache-2.0), di-host sendiri
```

## Membangun ulang data

Prasyarat: Python 3 dengan PyMuPDF (`pip install pymupdf`) dan berkas sumber `SOP PN KEP 515_2021.pdf` (573 halaman).

```bash
python3 sop/scripts/bangun_data.py --sumber "/path/ke/SOP PN KEP 515_2021.pdf"
python3 sop/scripts/verifikasi_data.py --sumber "/path/ke/SOP PN KEP 515_2021.pdf"
```

Skrip membangun ulang `data/sop.json` dan 99 PDF di `pdf/`:

- Daftar 99 judul dibaca dari **Lampiran II, hlm. 4–7**.
- Judul utama tiap SOP dibaca dari lembar SOP masing-masing (hlm. 8–573, 566 halaman, 4–8 halaman per SOP).
- **SOP 65** tidak mencantumkan nomor pada lembar SOP; urutannya mengikuti Daftar SOP dan diberi catatan di halaman detail.
- Terdapat **8 SOP** yang judul pada lembar SOP berbeda dari Daftar SOP (nomor 10, 32, 34, 63, 81, 83, 91, 94). Judul lembar SOP dipakai sebagai judul utama; judul Daftar SOP disimpan sebagai `judulDaftar`, ikut dicari, dan ditampilkan sebagai catatan di halaman detail.

## Menjalankan lokal

Aplikasi perlu dilayani lewat HTTP (bukan `file://`) agar modul ES dan PDF.js dapat dimuat.

```bash
# dari root repository
python3 -m http.server 8765
# buka http://127.0.0.1:8765/sop/
```

## Catatan teknis

- Tanpa framework, tanpa build step, tanpa CDN: cocok untuk GitHub Pages.
- PDF.js 6.5.438 (build legacy) beserta `standard_fonts`, `cmaps`, `wasm`, dan `iccs` di-host di `vendor/pdfjs/`.
- Pencarian tidak peka huruf besar/kecil dan tanda baca. Token angka murni (mis. `65` atau `052`) dicocokkan dengan nomor urut SOP; kata kunci lain dicocokkan dengan judul lembar SOP, judul Daftar SOP, dan kode SOP.
- Pencarian di dalam PDF memakai `page.getTextContent()` PDF.js, dengan indeks teks per halaman yang dibangun sekali setelah dokumen dimuat. Sorotan hasil diposisikan dalam persen terhadap halaman sehingga tetap sejajar saat zoom atau ukuran layar berubah, termasuk halaman lanskap.
