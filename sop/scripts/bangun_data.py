#!/usr/bin/env python3
"""Bangun indeks 99 SOP dan pecah PDF sumber menjadi satu PDF per SOP.

Sumber tunggal: PDF KEP-516/KN/2021 (berkas "SOP PN KEP 515_2021.pdf").
Tidak ada judul, nomor, atau halaman yang diambil dari luar dokumen.

Pemakaian:
    python3 sop/scripts/bangun_data.py --sumber "/path/SOP PN KEP 515_2021.pdf"
    python3 sop/scripts/bangun_data.py --sumber "/path/..." --keluaran sop
"""

from __future__ import annotations

import argparse
import json
import re
from pathlib import Path

import fitz  # PyMuPDF


NAMA_BERKAS_SUMBER = "SOP PN KEP 515_2021.pdf"
HALAMAN_DAFTAR = (4, 7)  # Lampiran II: Daftar SOP Bidang Piutang Negara
HALAMAN_SOP_PERTAMA = 8
JUMLAH_SOP = 99


def rapikan(teks: str) -> str:
    """Ringkas spasi ganda tanpa mengubah isi kata."""
    return re.sub(r"\s+", " ", teks).strip()


def rapikan_judul_daftar(teks: str) -> str:
    teks = rapikan(teks)
    # Pisahkan spasi di sekitar garis miring akibat pemenggalan baris.
    teks = re.sub(r"\s*/\s*", "/", teks)
    return teks


def normal_banding(teks: str) -> str:
    return re.sub(r"[^a-z0-9]", "", teks.lower())


def baca_daftar_sop(doc: fitz.Document) -> dict[int, str]:
    """Ambil 99 judul dari DAFTAR SOP BIDANG PIUTANG NEGARA (hlm. 4-7)."""
    potongan = []
    for i in range(HALAMAN_DAFTAR[0] - 1, HALAMAN_DAFTAR[1]):
        teks_halaman = rapikan(doc[i].get_text("text"))
        # Buang kepala halaman berjalan ("... INDONESIA 2", dst.) agar tidak
        # menempel pada judul terakhir halaman sebelumnya.
        teks_halaman = re.sub(
            r"^KEMENTERIAN KEUANGAN REPUBLIK INDONESIA\s+\d+\s+", "", teks_halaman, count=1
        )
        potongan.append(teks_halaman)
    teks = " ".join(potongan)

    hasil: dict[int, str] = {}
    posisi = 0
    for nomor in range(1, JUMLAH_SOP + 1):
        pola = re.compile(rf"(?<!\d){nomor}\.\s+")
        cocok = pola.search(teks, posisi)
        if not cocok:
            raise ValueError(f"Nomor {nomor} tidak ditemukan pada Daftar SOP.")
        if nomor < JUMLAH_SOP:
            pola_berikut = re.compile(rf"(?<!\d){nomor + 1}\.\s+")
            berikut = pola_berikut.search(teks, cocok.end())
            if not berikut:
                raise ValueError(f"Batas nomor {nomor + 1} tidak ditemukan pada Daftar SOP.")
            akhir = berikut.start()
        else:
            akhir = teks.find(" DIREKTUR JENDERAL", cocok.end())
            if akhir < 0:
                raise ValueError("Penutup Daftar SOP tidak ditemukan.")
        judul = rapikan_judul_daftar(teks[cocok.end():akhir])
        if not judul:
            raise ValueError(f"Judul Daftar SOP nomor {nomor} kosong.")
        hasil[nomor] = judul
        posisi = cocok.end()

    if len(hasil) != JUMLAH_SOP:
        raise ValueError(f"Daftar SOP harus berisi {JUMLAH_SOP} judul, ditemukan {len(hasil)}.")
    return hasil


def adalah_halaman_awal_sop(teks: str) -> bool:
    awal = teks[:900]
    return (
        "KEMENTERIAN KEUANGAN REPUBLIK INDONESIA" in awal
        and "DIREKTORAT JENDERAL KEKAYAAN NEGARA" in awal
        and "KANTOR PELAYANAN KEKAYAAN NEGARA DAN LELANG" in awal
        and "Standar Operasional Prosedur" in awal
        and "No. SOP" in awal
    )


def baca_judul_lembar(teks: str) -> tuple[str, int | None]:
    """Ambil judul dan nomor SOP dari lembar pertama tiap SOP."""
    baris = [rapikan(b) for b in teks.splitlines() if b.strip()]
    try:
        mulai = baris.index("Standar Operasional Prosedur")
    except ValueError as galat:
        raise ValueError("Frasa 'Standar Operasional Prosedur' tidak ditemukan.") from galat

    akhir = None
    for i in range(mulai + 1, min(len(baris), mulai + 15)):
        if baris[i].startswith("No. SOP"):
            akhir = i
            break
    if akhir is None:
        raise ValueError("Penanda 'No. SOP' tidak ditemukan setelah judul.")

    judul = rapikan(" ".join(baris[mulai + 1 : akhir]))
    if not judul:
        raise ValueError("Judul pada lembar SOP kosong.")

    sekitar = " ".join(baris[akhir : akhir + 3])
    cocok = re.search(r"No\.\s*SOP\s*:?\s*(\d{1,3})\s*-\s*KPKNL\s*-\s*PN", sekitar)
    nomor_kode = int(cocok.group(1)) if cocok else None
    return judul, nomor_kode


def baca_semua_sop(doc: fitz.Document) -> tuple[list[dict], dict[int, str]]:
    daftar = baca_daftar_sop(doc)
    halaman_awal: list[dict] = []

    for indeks in range(doc.page_count):
        teks = doc[indeks].get_text("text")
        if adalah_halaman_awal_sop(teks):
            judul, nomor_kode = baca_judul_lembar(teks)
            halaman_awal.append(
                {"halaman": indeks + 1, "judul": judul, "nomor_kode": nomor_kode}
            )

    if len(halaman_awal) != JUMLAH_SOP:
        raise ValueError(
            f"Jumlah lembar awal SOP terdeteksi {len(halaman_awal)}, seharusnya {JUMLAH_SOP}."
        )

    hasil: list[dict] = []
    for i, awal in enumerate(halaman_awal):
        nomor = i + 1
        if awal["nomor_kode"] is not None and awal["nomor_kode"] != nomor:
            raise ValueError(
                f"Urutan SOP tidak cocok: lembar ke-{nomor} mencantumkan "
                f"{awal['nomor_kode']}-KPKNL-PN."
            )
        halaman_mulai = awal["halaman"]
        halaman_selesai = (
            halaman_awal[i + 1]["halaman"] - 1
            if i + 1 < len(halaman_awal)
            else doc.page_count
        )
        if halaman_selesai < halaman_mulai:
            raise ValueError(f"Rentang halaman SOP {nomor} tidak valid.")

        judul_lembar = awal["judul"]
        judul_daftar = daftar[nomor]
        kode = f"{awal['nomor_kode']}-KPKNL-PN" if awal["nomor_kode"] is not None else None
        hasil.append(
            {
                "nomor": nomor,
                "kode": kode,
                "judul": judul_lembar,
                "judulDaftar": judul_daftar,
                "judulDaftarBerbeda": normal_banding(judul_lembar) != normal_banding(judul_daftar),
                "halamanAwal": halaman_mulai,
                "halamanAkhir": halaman_selesai,
                "jumlahHalaman": halaman_selesai - halaman_mulai + 1,
                "berkas": f"pdf/sop-{nomor:03d}.pdf",
            }
        )

    # Validasi cakupan halaman: 8 s.d. halaman terakhir, tanpa celah/tumpang tindih.
    if hasil[0]["halamanAwal"] != HALAMAN_SOP_PERTAMA:
        raise ValueError(
            f"SOP pertama dimulai pada hlm. {hasil[0]['halamanAwal']}, "
            f"seharusnya {HALAMAN_SOP_PERTAMA}."
        )
    if hasil[-1]["halamanAkhir"] != doc.page_count:
        raise ValueError("SOP terakhir tidak berakhir pada halaman terakhir dokumen.")
    for a, b in zip(hasil, hasil[1:]):
        if a["halamanAkhir"] + 1 != b["halamanAwal"]:
            raise ValueError(f"Ada celah/tumpang tindih antara SOP {a['nomor']} dan {b['nomor']}.")

    return hasil, daftar


def pecah_pdf(doc: fitz.Document, daftar_sop: list[dict], folder_keluaran: Path) -> None:
    folder_pdf = folder_keluaran / "pdf"
    folder_pdf.mkdir(parents=True, exist_ok=True)

    for sop in daftar_sop:
        keluaran = fitz.open()
        keluaran.insert_pdf(
            doc,
            from_page=sop["halamanAwal"] - 1,
            to_page=sop["halamanAkhir"] - 1,
        )
        identitas = f"{sop['kode']}" if sop["kode"] else f"SOP urutan {sop['nomor']} (nomor SOP tidak tercantum)"
        keluaran.set_metadata(
            {
                "title": f"{sop['nomor']}. {sop['judul']}",
                "author": "Kementerian Keuangan Republik Indonesia",
                "subject": (
                    f"{identitas} — kutipan hlm. {sop['halamanAwal']}–{sop['halamanAkhir']} "
                    "dari KEP-516/KN/2021"
                ),
                "keywords": "SOP, Pengurusan Piutang Negara, KPKNL",
                "creator": "Pemecah PDF SOP (sumber tunggal KEP-516/KN/2021)",
                "producer": "PyMuPDF",
            }
        )
        tujuan = folder_keluaran / sop["berkas"]
        keluaran.save(tujuan, garbage=3, deflate=True)
        keluaran.close()


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--sumber", required=True, help="Lokasi PDF SOP PN KEP 515_2021.pdf")
    parser.add_argument(
        "--keluaran",
        default=str(Path(__file__).resolve().parents[1]),
        help="Folder aplikasi (default: folder sop/)",
    )
    args = parser.parse_args()

    sumber = Path(args.sumber).expanduser().resolve()
    keluaran = Path(args.keluaran).expanduser().resolve()
    if not sumber.is_file():
        raise SystemExit(f"PDF sumber tidak ditemukan: {sumber}")

    doc = fitz.open(sumber)
    if doc.page_count != 573:
        raise SystemExit(f"Jumlah halaman PDF sumber {doc.page_count}, seharusnya 573.")

    daftar_sop, daftar = baca_semua_sop(doc)
    pecah_pdf(doc, daftar_sop, keluaran)

    data = {
        "sumber": {
            "nomor": "516/KN/2021",
            "sebutan": "KEP-516/KN/2021",
            "judul": (
                "Perubahan Keempat atas Keputusan Direktur Jenderal Kekayaan Negara "
                "Nomor 145/KN/2013 tentang Standar Prosedur Operasi (Standard Operating "
                "Procedures) Kantor Pelayanan Kekayaan Negara dan Lelang"
            ),
            "berkas": NAMA_BERKAS_SUMBER,
            "jumlahHalaman": doc.page_count,
            "daftarSopHalaman": {"awal": HALAMAN_DAFTAR[0], "akhir": HALAMAN_DAFTAR[1]},
            "halamanSop": {"awal": HALAMAN_SOP_PERTAMA, "akhir": doc.page_count},
        },
        "sop": daftar_sop,
    }

    folder_data = keluaran / "data"
    folder_data.mkdir(parents=True, exist_ok=True)
    berkas_json = folder_data / "sop.json"
    berkas_json.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

    beda = [s["nomor"] for s in daftar_sop if s["judulDaftarBerbeda"]]
    tanpa_kode = [s["nomor"] for s in daftar_sop if not s["kode"]]
    print(f"PDF sumber      : {sumber.name} ({doc.page_count} hlm.)")
    print(f"SOP diekstrak   : {len(daftar_sop)}")
    print(f"Rentang halaman : {daftar_sop[0]['halamanAwal']}–{daftar_sop[-1]['halamanAkhir']}")
    print(f"Judul beda      : {beda}")
    print(f"Tanpa kode SOP  : {tanpa_kode}")
    print(f"Indeks          : {berkas_json}")
    print(f"PDF per SOP     : {keluaran / 'pdf'}")
    doc.close()


if __name__ == "__main__":
    main()
