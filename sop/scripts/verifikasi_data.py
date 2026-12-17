#!/usr/bin/env python3
"""Verifikasi indeks dan 99 PDF per SOP terhadap dokumen sumber.

Pemakaian:
    python3 sop/scripts/verifikasi_data.py
    python3 sop/scripts/verifikasi_data.py --sumber "/path/SOP PN KEP 515_2021.pdf"
"""

from __future__ import annotations

import argparse
import json
import re
from pathlib import Path

import fitz


def normal(teks: str) -> str:
    return re.sub(r"[^a-z0-9]", "", teks.lower())


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--sumber", help="Opsional: PDF sumber asli untuk verifikasi silang")
    args = parser.parse_args()

    app_dir = Path(__file__).resolve().parents[1]
    data = json.loads((app_dir / "data" / "sop.json").read_text(encoding="utf-8"))
    sop = data["sop"]
    sumber = data["sumber"]
    galat: list[str] = []

    if len(sop) != 99:
        galat.append(f"Jumlah SOP {len(sop)}, seharusnya 99.")
    if [s["nomor"] for s in sop] != list(range(1, 100)):
        galat.append("Nomor urut SOP tidak berurutan 1–99.")
    if sumber["jumlahHalaman"] != 573:
        galat.append("Jumlah halaman sumber bukan 573.")
    if (sop[0]["halamanAwal"], sop[-1]["halamanAkhir"]) != (8, 573):
        galat.append("Rentang halaman SOP bukan 8–573.")

    total_halaman = 0
    halaman_terpakai: list[int] = []
    for s in sop:
        awal, akhir = s["halamanAwal"], s["halamanAkhir"]
        harapan = akhir - awal + 1
        halaman_terpakai.extend(range(awal, akhir + 1))
        if s["jumlahHalaman"] != harapan:
            galat.append(f"SOP {s['nomor']}: jumlahHalaman tidak cocok.")
        if not s["judul"] or not s["judulDaftar"]:
            galat.append(f"SOP {s['nomor']}: judul kosong.")
        if s["kode"] is not None and s["kode"] != f"{s['nomor']}-KPKNL-PN":
            galat.append(f"SOP {s['nomor']}: kode tidak cocok ({s['kode']}).")

        berkas = app_dir / s["berkas"]
        if not berkas.is_file():
            galat.append(f"SOP {s['nomor']}: berkas {s['berkas']} tidak ada.")
            continue
        pdf = fitz.open(berkas)
        total_halaman += pdf.page_count
        if pdf.page_count != s["jumlahHalaman"]:
            galat.append(
                f"SOP {s['nomor']}: PDF {pdf.page_count} hlm., metadata {s['jumlahHalaman']} hlm."
            )
        teks_awal = re.sub(r"\s+", " ", pdf[0].get_text("text"))
        if "Standar Operasional Prosedur" not in teks_awal or "No. SOP" not in teks_awal:
            galat.append(f"SOP {s['nomor']}: halaman pertama PDF bukan lembar awal SOP.")
        # Cocokkan awal judul (20 karakter alfanumerik pertama) dengan isi PDF.
        awal_judul = normal(s["judul"])[:24]
        if awal_judul and awal_judul not in normal(teks_awal):
            galat.append(f"SOP {s['nomor']}: judul tidak cocok dengan isi halaman pertama PDF.")
        if args.sumber:
            asli = fitz.open(args.sumber)
            if awal >= 1 and akhir <= asli.page_count:
                teks_asli = re.sub(r"\s+", " ", asli[awal - 1].get_text("text"))
                if normal(s["judul"])[:24] not in normal(teks_asli):
                    galat.append(f"SOP {s['nomor']}: judul tidak cocok dengan PDF sumber hlm. {awal}.")
        pdf.close()

    if halaman_terpakai != list(range(8, 574)):
        galat.append("Halaman 8–573 tidak terpakai tepat sekali.")
    if total_halaman != 566:
        galat.append(f"Total halaman PDF per SOP {total_halaman}, seharusnya 566.")

    kosong = [s["nomor"] for s in sop if s["kode"] is None]
    beda = [s["nomor"] for s in sop if s["judulDaftarBerbeda"]]
    print(f"SOP             : {len(sop)}")
    print(f"Total halaman   : {total_halaman} (hlm. 8–573)")
    print(f"Kode kosong     : {kosong}")
    print(f"Judul berbeda   : {beda}")

    if galat:
        print("\nGAGAL:")
        for g in galat:
            print(" -", g)
        raise SystemExit(1)
    print("\nOK: indeks, rentang halaman, dan 99 PDF per SOP konsisten.")


if __name__ == "__main__":
    main()
