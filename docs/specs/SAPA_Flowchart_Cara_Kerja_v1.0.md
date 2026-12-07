---
title: "SAPA (Saling Peduli, Aman!) — Flowchart dan Cara Kerja Aplikasi"
version: "1.0"
date: "2026-12-07"
authors: "Kelompok 36 ALP, SBM ITB × Pelindo"
source_file: "C:/GitHub/MyHSSE-SAPA/SAPA_Flowchart_Cara_Kerja_v1.0.docx"
prototype_url: "https://claude.ai/artifact/RtFG47YACDipS1ynitdME1"
prototype_version: "v0.9 (interactive) / v1.0 (dashboard screenshot)"
scope: "Alur dan cara kerja SAPA saja. Latar belakang, metrik, roadmap CSMS, dan sumber ada di PRD SAPA v1.0."
calibration_status: "Semua angka poin, ambang tier, dan durasi sanksi adalah usulan kelompok untuk dikalibrasi HSSE; prototipe memakai data contoh."
---

# SAPA (Saling Peduli, Aman!) — System & Flow Specification

## 1. Overview & System Boundaries

SAPA adalah modul gamifikasi K3 di dalam aplikasi **MyHSSE Pelindo** untuk pekerja (terutama pekerja eksternal: **TKBM**, sopir truk, pekerja **PBM**, dan vendor).

### Core Components

| Component | Actors | Primary Functions |
| :--- | :--- | :--- |
| **Aplikasi HP** (modul SAPA di MyHSSE) | Pekerja | Registrasi, cek APD, briefing cuaca, induksi, poin & tier, Info K3, tegur/lapor, Stop Work, peringkat, banding |
| **Modul SAPA di server MyHSSE** | Sistem | Verifikasi wajah & APD, mesin poin & tier, validasi, sanksi, heat map, peringkat, data cuaca BMKG, zona rawan |
| **Dashboard K3** | HSSE & petugas gate | Antrean validasi laporan, cek APD yang ragu, banding; KPI; catatan cuaca K3; zona rawan; heat map; leaderboard perusahaan; editor induksi |

### Global System Invariants (Berlaku di Semua Alur)

1. **No phone in operating zone:** HP tidak dipakai di zona operasi. Semua interaksi dilakukan sebelum masuk, setelah keluar, atau di tempat aman. SAPA terkunci otomatis saat pengguna berjalan atau berkendara.
2. **Human validation gate for points/sanctions:** Poin dan sanksi hanya berubah setelah validasi HSSE, **kecuali** poin otomatis dari induksi (`+10`) dan Misi Fokus (`+5`).
3. **Mandatory appeal right:** Selalu ada hak banding untuk sanksi apa pun (batas `3×24 jam`).
4. **Human-in-the-loop for low-confidence AI:** Hasil AI yang meragukan diputus manusia. Deteksi APD dan verifikasi wajah tidak menolak pekerja secara otomatis bila keyakinannya rendah.
5. **Zero new hardware:** Memakai HP pekerja, kiosk di pos gate, data gate, ID card MyHSSE tahap 2, dan data BMKG.
6. **Weather is advisory only:** Cuaca hanya data untuk kesadaran. SAPA tidak memberi status operasi; keputusan operasi mengikuti instruksi pengawas terminal.

---

## 2. System Architecture & Data Pipeline

SAPA mengolah data eksisting/terencana Pelindo menjadi status akses, poin, dan informasi operasional HSSE.

```mermaid
flowchart TB
  subgraph S1["1. Sumber Data (Eksisting / Terencana Pelindo)"]
    D1["ID card MyHSSE tahap 2 & transaksi gate"]
    D2["HP pekerja: selfie, foto APD, GPS zona, deteksi gerak, status headset"]
    D3["Laporan lapangan: tegur/lapor, Stop Work, patroli"]
    D4["Konten HSSE: video, kuis, catatan cuaca K3"]
    D5["BMKG: prakiraan cuaca pelabuhan; data insiden HSSE"]
  end

  subgraph S2["2. Modul SAPA di MyHSSE (Perangkat Lunak)"]
    M1["Induksi & verifikasi: wajah, APD, video, kuis"]
    M2["Mesin poin & tier (rolling 90 hari)"]
    M3["Validasi laporan, Stop Work, sanksi & banding"]
    M4["Heat map zona; peringkat individu & perusahaan"]
    M5["Info K3: cuaca + catatan K3, pelanggaran terbaru, zona rawan"]
  end

  subgraph S3["3. Keluaran"]
    O1["Aplikasi HP: akses, misi, poin, tier, Info K3, lapor, Stop Work"]
    O2["Dashboard K3: antrean, catatan cuaca, zona rawan, heat map, editor induksi"]
    O3["Status akses ke ID card dan gate"]
    O4["Skor vendor untuk evaluasi CSMS"]
  end

  S1 --> S2 --> S3
```

### Flowchart Legend (Visual Source Convention)

| Visual Shape/Color in Source | Semantic Meaning |
| :--- | :--- |
| Kotak sudut bulat, hijau | Mulai atau selesai (Terminal) |
| Kotak putih, tepi biru | Tindakan pekerja |
| Kotak biru muda | Proses otomatis oleh sistem |
| Kotak oranye muda | Tindakan HSSE, petugas gate, pengawas, atau Safety Committee |
| Belah ketupat kuning | Keputusan (`ya/tidak` atau beberapa pilihan) |
| Kotak merah muda | Akses ditahan, peringatan, sanksi, atau pengurangan poin |

---

## 3. Application Flows (`F1`–`F9`)

### F1. Registrasi dan Verifikasi Wajah

**Trigger:** Pekerja baru pertama kali membuka SAPA di MyHSSE (sekali seumur akun).

```mermaid
flowchart TD
  F1_Start(["Mulai: pekerja baru membuka SAPA di MyHSSE"]) --> F1_1["[Pekerja] Masukkan nomor ID card MyHSSE"]
  F1_1 --> F1_2["[Sistem] Ambil data pekerja & perusahaan (PBM, vendor, koperasi TKBM) dari MyHSSE"]
  F1_2 --> F1_D1{"Setuju data wajah diproses (UU PDP)?"}
  F1_D1 -- "Ya" --> F1_3["[Pekerja] Selfie dengan liveness: kedip, lalu toleh"]
  F1_D1 -- "Tidak" --> F1_Gate["[Petugas gate] Memverifikasi identitas secara langsung"]
  F1_3 --> F1_4["[Sistem] Cocokkan wajah ke foto ID card MyHSSE (bukan KTP)"]
  F1_4 --> F1_D2{"Wajah cocok?"}
  F1_D2 -- "Ya" --> F1_5["[Sistem] Akun terverifikasi; satu akun untuk satu wajah"]
  F1_D2 -- "Tidak" --> F1_D3{"Sudah gagal 2 kali?"}
  F1_D3 -- "Belum" --> F1_3
  F1_D3 -- "Ya" --> F1_Gate
  F1_Gate --> F1_5
  F1_5 --> F1_End(["Selesai: lanjut ke induksi harian (F2)"])
```

| No | Actor | Step | Outcome / Rule |
| :--- | :--- | :--- | :--- |
| 1 | Pekerja | Membuka SAPA di MyHSSE dan memasukkan nomor ID card MyHSSE | Data pekerja & perusahaan terisi otomatis dari MyHSSE |
| 2 | Pekerja | Membaca & menyetujui pemrosesan data wajah (UU PDP) | Bila menolak, diarahkan ke verifikasi manual di pos gate |
| 3 | Pekerja | Selfie dengan liveness: kedip, lalu toleh | Mencegah pemakaian foto dari foto |
| 4 | Sistem | Mencocokkan wajah ke foto ID card MyHSSE (bukan KTP) | Cocok: akun terverifikasi. Gagal 2×: diteruskan ke petugas gate |
| 5 | Petugas gate | Memverifikasi identitas secara langsung bila diperlukan | Akun terverifikasi |
| 6 | Sistem | Mengunci satu akun untuk satu wajah | Akun tidak bisa dipinjam; lanjut ke induksi harian (`F2a`) |

---

### F2a. Induksi Harian — Langkah 1: Cek APD

**Trigger:** Setiap hari sebelum masuk area kerja, di pos gate atau area antre (bukan zona operasi).

```mermaid
flowchart TD
  F2a_Start(["Mulai: pekerja tiba di pos gate atau area antre (bukan zona operasi)"]) --> F2a_D1{"Sudah induksi hari ini dan belum keluar gate?"}
  F2a_D1 -- "Ya" --> F2a_Keep(["Akses tetap aktif (maks. 24 jam)"])
  F2a_D1 -- "Belum" --> F2a_1a["[Pekerja] 1a. Selfie setengah badan lewat kamera langsung: wajah, helm, rompi terlihat"]
  F2a_1a --> F2a_S1["[Sistem] Cocokkan wajah ke ID card; deteksi helm & rompi dari foto yang sama"]
  F2a_S1 --> F2a_1b["[Pekerja] 1b. Foto sepatu safety (sesi yang sama, kamera langsung)"]
  F2a_1b --> F2a_S2["[Sistem] Deteksi sepatu safety; beri cap waktu & zona gate"]
  F2a_S2 --> F2a_1c["[Pekerja] 1c. Centang checklist helm, rompi, sepatu + pernyataan"]
  F2a_1c --> F2a_D2{"Hasil cek wajah dan APD?"}
  F2a_D2 -- "Lolos" --> F2a_End(["Cek APD lolos: lanjut ke F2b (briefing cuaca, video, kuis)"])
  F2a_D2 -- "Ragu" --> F2a_Q["[Petugas gate] Antrean 'Cek APD perlu ditinjau'; cek langsung (target <= 5 menit)"]
  F2a_D2 -- "Jelas tidak lengkap" --> F2a_Hold["[Ditahan] Akses belum aktif; pakai APD (pinjaman di pos gate)"]
  F2a_Q --> F2a_D3{"Petugas: APD lengkap dan wajah sesuai?"}
  F2a_D3 -- "Ya" --> F2a_End
  F2a_D3 -- "Tidak" --> F2a_Hold
  F2a_Hold -- "Foto ulang" --> F2a_1a
```

| No | Actor | Step | Outcome / Rule |
| :--- | :--- | :--- | :--- |
| 1 | Sistem | Cek apakah pekerja sudah induksi hari ini & belum keluar gate | Sudah: akses tetap aktif (maks. 24 jam). Belum: mulai cek APD |
| 2 | Pekerja | Selfie setengah badan lewat kamera langsung (tidak bisa dari galeri) | Satu foto berisi wajah, helm, dan rompi |
| 3 | Sistem | Mencocokkan wajah ke ID card & mendeteksi helm + rompi dari foto yang sama | Nilai keyakinan per APD; mencegah foto APD orang lain |
| 4 | Pekerja | Memfoto sepatu safety dalam sesi yang sama (kamera langsung) | Foto bercap waktu dan zona gate |
| 5 | Sistem | Mendeteksi sepatu safety | Nilai keyakinan sepatu |
| 6 | Pekerja | Mencentang checklist helm, rompi, sepatu + pernyataan `"APD sedang saya pakai"` | Checklist terbukti tidak benar = pelanggaran ringan (`−10`) |
| 7 | Sistem | Menggabungkan hasil: `lolos`, `ragu`, atau `jelas tidak lengkap` | Menentukan jalur berikutnya |
| 8 | Petugas gate | Bila `ragu`: cek langsung dari antrean `"Cek APD perlu ditinjau"` (target `≤ 5 menit`) | Aktifkan akses atau minta foto ulang |
| 9 | Pekerja | Bila tidak lengkap: memakai APD (tersedia pinjaman di pos gate) lalu foto ulang | Kembali ke langkah 2 (`1a`) |

---

### F2b. Induksi Harian — Briefing Cuaca, Video, dan Kuis

**Trigger:** Lanjutan `F2a` setelah cek APD lolos. (3 langkah bila cuaca tenang; 4 langkah bila cuaca tidak tenang.)

```mermaid
flowchart TD
  F2b_Start(["Mulai: cek APD lolos (F2a)"]) --> F2b_D1{"Cuaca tidak tenang hari ini?"}
  F2b_D1 -- "Ya" --> F2b_2["[Pekerja] 2. Baca briefing cuaca: data BMKG, arti, dan kewaspadaan dari tim K3 (F9)"]
  F2b_2 --> F2b_3["[Pekerja] 3. Tonton video modul pilihan HSSE sampai selesai (2-3 menit, unskippable)"]
  F2b_D1 -- "Tidak (tenang)" --> F2b_3
  F2b_3 --> F2b_4["[Pekerja] 4. Jawab 3 soal kuis (1 soal cuaca di hari berangin)"]
  F2b_4 --> F2b_D2{"Semua jawaban benar?"}
  F2b_D2 -- "Tidak" --> F2b_Retry["[Sistem] Tampilkan penjelasan; soal diulang"]
  F2b_Retry --> F2b_4
  F2b_D2 -- "Ya" --> F2b_Pass["[Sistem] +10 poin; status akses aktif di aplikasi & ID card MyHSSE"]
  F2b_Pass --> F2b_End(["Selesai: boleh masuk area kerja (berlaku sampai keluar gate, maks. 24 jam)"])
```

| No | Actor | Step | Outcome / Rule |
| :--- | :--- | :--- | :--- |
| 1 | Sistem | Cek apakah cuaca hari ini tidak tenang (ada catatan cuaca K3 selain catatan umum) | Tidak tenang: tampilkan briefing. Tenang: langsung ke video |
| 2 | Pekerja | Membaca briefing cuaca: data BMKG, arti data, butir kewaspadaan tim K3 | Menambah `≤ 30 detik` |
| 3 | Pekerja | Menonton video modul pilihan HSSE sampai selesai (`2–3 menit`) | Video tidak bisa dilewati |
| 4 | Pekerja | Menjawab 3 soal pilihan ganda (di hari berangin, 1 soal tentang catatan cuaca) | Jawaban salah diberi penjelasan & soal diulang |
| 5 | Sistem | Semua benar: memberi `+10 poin` & mengaktifkan akses di aplikasi + ID card MyHSSE | Pekerja boleh masuk area kerja; berlaku sampai keluar gate (maks. `24 jam`) |

---

### F3. Saat Bekerja di Zona Operasi

**Trigger:** Berjalan otomatis selama pekerja berada di dalam area operasi hingga keluar gate.

```mermaid
flowchart TD
  F3_Start(["Mulai: pekerja masuk zona operasi"]) --> F3_1["[Sistem] Catat posisi tingkat zona untuk heat map (agregat, hanya di dalam area)"]
  F3_1 --> F3_D1{"HP mendeteksi berjalan atau berkendara?"}
  F3_D1 -- "Ya" --> F3_Lock["[Sistem] SAPA terkunci: 'Anda sedang berjalan'"]
  F3_Lock --> F3_D2{"Headset tersambung di zona alat? (perlu uji teknis)"}
  F3_D1 -- "Tidak" --> F3_D2
  F3_D2 -- "Ya" --> F3_Headset["[Peringatan] HP bergetar & beri peringatan sampai headset dilepas; Misi Fokus gagal"]
  F3_Headset --> F3_D3{"Melihat bahaya yang mengancam jiwa?"}
  F3_D2 -- "Tidak" --> F3_D3
  F3_D3 -- "Ya" --> F3_SWA["[Pekerja] Stop Work Authority (F5)"]
  F3_SWA --> F3_D4{"Melihat pelanggaran atau near miss?"}
  F3_D3 -- "Tidak" --> F3_D4
  F3_D4 -- "Ya" --> F3_Note["[Pekerja] Ingat jam kejadian; lapor nanti di tempat aman (F4)"]
  F3_Note --> F3_D5{"Shift selesai?"}
  F3_D4 -- "Tidak" --> F3_D5
  F3_D5 -- "Belum" --> F3_1
  F3_D5 -- "Ya" --> F3_D6{"SAPA tidak dibuka di zona operasi dan tanpa peringatan headset?"}
  F3_D6 -- "Ya" --> F3_Fokus["[Sistem] +5 poin Misi Fokus"]
  F3_Fokus --> F3_Exit["[Sistem] Keluar gate: pencatatan zona berhenti; induksi berakhir"]
  F3_D6 -- "Tidak" --> F3_Exit
  F3_Exit --> F3_End(["Selesai"])
```

| No | Actor | Step | Outcome / Rule |
| :--- | :--- | :--- | :--- |
| 1 | Sistem | Mencatat posisi tingkat zona selama pekerja di dalam area | Heat map agregat; tidak menampilkan individu |
| 2 | Sistem | Mendeteksi pengguna berjalan atau berkendara | SAPA terkunci dengan layar `"Anda sedang berjalan"` |
| 3 | Sistem | Mendeteksi headset tersambung saat berada di zona alat *(perlu uji teknis)* | HP bergetar & beri peringatan sampai headset dilepas; Misi Fokus gagal |
| 4 | Pekerja | Bila melihat bahaya yang mengancam jiwa | Menjalankan Stop Work (`F5`) |
| 5 | Pekerja | Bila melihat pelanggaran atau near miss | Mengingat jam kejadian; melapor nanti di tempat aman (`F4`) |
| 6 | Sistem | Di akhir shift, mengecek syarat Misi Fokus | SAPA tidak dibuka di zona operasi & tanpa peringatan headset: `+5 poin` |
| 7 | Sistem | Mencatat transaksi keluar gate | Pencatatan zona berhenti; induksi hari itu berakhir |

---

### F4. Tegur dan Lapor

**Trigger:** Pekerja melihat pelanggaran atau near miss, lalu melapor setelah berada di tempat aman.

```mermaid
flowchart TD
  F4_Start(["Mulai: pekerja melihat pelanggaran atau near miss"]) --> F4_1["[Pekerja] Ingat jam kejadian; jangan buka HP di zona operasi"]
  F4_1 --> F4_2["[Pekerja] Di tempat aman: buka SAPA > Tegur / lapor"]
  F4_2 --> F4_3["[Pekerja] Isi jam, zona (daftar atau peta), kategori, keterangan, foto opsional"]
  F4_3 --> F4_D1{"Kategori near miss?"}
  F4_D1 -- "Ya" --> F4_Anon["[Pekerja] Boleh kirim tanpa nama; pelapor near miss tidak dikenai sanksi"]
  F4_Anon --> F4_Send["[Sistem] Kirim (disimpan dulu bila tanpa sinyal); laporan serupa digabung otomatis"]
  F4_D1 -- "Tidak" --> F4_Send
  F4_Send --> F4_Q["[HSSE] Antrean validasi di dashboard K3"]
  F4_Q --> F4_D2{"Keputusan HSSE?"}
  F4_D2 -- "Valid" --> F4_V1["[Sistem] Pelapor +15 poin (x50% bila dikirim > 1 shift setelah kejadian)"]
  F4_V1 --> F4_V2["[Sistem] Pelanggar: poin dikurangi dan masuk tangga sanksi (F6)"]
  F4_V2 --> F4_Feed["[Sistem] Data masuk heat map dan usulan modul induksi besok"]
  F4_D2 -- "Tidak valid" --> F4_NV["[Sistem] Tanpa perubahan poin; pelapor diberi tahu"]
  F4_NV --> F4_Feed
  F4_D2 -- "Palsu" --> F4_Fake["[Sanksi] Pelapor -20 poin (laporan palsu)"]
  F4_Fake --> F4_Feed
  F4_Feed --> F4_End(["Selesai"])
```

| No | Actor | Step | Outcome / Rule |
| :--- | :--- | :--- | :--- |
| 1 | Pekerja | Melihat pelanggaran/near miss, ingat jam kejadian, tidak membuka HP di zona operasi | – |
| 2 | Pekerja | Di tempat aman, membuka menu `Tegur / lapor` | – |
| 3 | Pekerja | Mengisi jam (pilihan cepat/manual), zona (daftar/peta), kategori, keterangan, foto opsional | Kategori: `APD tidak lengkap`, `Berjalan di lajur alat`, `HP/headset di zona alat`, `Near miss / kondisi tidak aman` |
| 4 | Pekerja | Untuk `near miss`, boleh mengirim tanpa nama | Pelapor near miss tidak dikenai sanksi |
| 5 | Sistem | Menyimpan lokal bila tanpa sinyal lalu mengirim; menggabungkan laporan serupa otomatis | Masuk antrean validasi; **tanpa batas laporan harian** |
| 6 | HSSE | Memutuskan `Valid`, `Tidak valid`, atau `Palsu` | – |
| 7 | Sistem | Mengubah poin sesuai keputusan | Valid: pelapor `+15` (`×50%` jika `> 1 shift`), pelanggar masuk `F6`. Tidak valid: `0`. Palsu: pelapor `−20` |
| 8 | Sistem | Memasukkan laporan tervalidasi ke heat map & usulan modul induksi | Bahan modul induksi esok hari |

---

### F5. Stop Work Authority

**Trigger:** Siapa pun melihat bahaya yang mengancam jiwa.

```mermaid
flowchart TD
  F5_Start(["Mulai: pekerja melihat bahaya yang mengancam jiwa"]) --> F5_D1{"Aman membuka HP saat itu?"}
  F5_D1 -- "Tidak" --> F5_Radio["[Pekerja] Hentikan lewat radio atau isyarat ke pengawas; kirim Stop Work setelah aman"]
  F5_Radio --> F5_2["[Pekerja] Buka Stop Work; pilih jenis bahaya"]
  F5_D1 -- "Ya" --> F5_2
  F5_2 --> F5_3["[Sistem] Kirim zona lokasi; beri tahu pengawas & HSSE; banner 'Stop Work aktif' di dashboard"]
  F5_3 --> F5_4["[Pengawas] Menuju lokasi; pekerjaan di zona itu dihentikan"]
  F5_4 --> F5_D2{"Kondisi sudah aman?"}
  F5_D2 -- "Belum" --> F5_Fix["[Pengawas] Tindakan perbaikan di lokasi"]
  F5_Fix --> F5_D2
  F5_D2 -- "Ya" --> F5_5["[HSSE] 'Konfirmasi aman, lanjut kerja' (banner hilang)"]
  F5_5 --> F5_D3{"Stop Work tervalidasi?"}
  F5_D3 -- "Ya" --> F5_P["[Sistem] +25 poin untuk pelapor"]
  F5_D3 -- "Tidak" --> F5_NP["[Sistem] Tanpa poin dan tanpa sanksi (pelapor dilindungi)"]
  F5_P --> F5_End(["Selesai"])
  F5_NP --> F5_End
```

| No | Actor | Step | Outcome / Rule |
| :--- | :--- | :--- | :--- |
| 1 | Pekerja | Melihat bahaya yang mengancam jiwa | – |
| 2 | Pekerja | Bila tidak aman buka HP: hentikan via radio/isyarat ke pengawas | Stop Work dikirim di aplikasi setelah aman |
| 3 | Pekerja | Buka Stop Work & pilih jenis bahaya | Pilihan: `Orang berada di titik buta alat yang bergerak`, `Beban atau tumpukan kontainer tidak stabil`, `Angin kencang atau hujan lebat saat pengangkatan`, `Bahaya lain yang mengancam jiwa` |
| 4 | Sistem | Mengirim zona lokasi & memberi tahu pengawas serta HSSE | Banner `"Stop Work aktif"` di dashboard |
| 5 | Pengawas | Menuju lokasi, menghentikan pekerjaan di zona itu, & melakukan perbaikan | – |
| 6 | HSSE | Mengonfirmasi kondisi aman & pekerjaan dilanjutkan | Banner hilang dari dashboard |
| 7 | HSSE / Sistem | Memvalidasi Stop Work | Tervalidasi: `+25 poin`. Tidak tervalidasi: `0 poin`, **tanpa sanksi** (pelapor dilindungi) |

---

### F6. Sanksi Bertingkat dan Banding

**Trigger:** Berlaku setelah pelanggaran divalidasi HSSE.

```mermaid
flowchart TD
  F6_Start(["Mulai: pelanggaran divalidasi HSSE"]) --> F6_1["[Sistem] Kurangi poin: ringan -10, sedang -25, berat -50"]
  F6_1 --> F6_D1{"Tingkat dan riwayat pelanggaran?"}
  F6_D1 -- "Ringan" --> F6_T1["[HSSE] 1. Teguran + ulang modul induksi terkait"]
  F6_D1 -- "Sedang atau berulang" --> F6_T2["[HSSE] 2. Pembinaan HSSE"]
  F6_D1 -- "Berat atau berulang" --> F6_T3["[Sanksi] 3. Blokir akses sementara (usulan 3-7 hari); status di ID card MyHSSE"]
  F6_T1 --> F6_D2{"Ajukan banding dalam 3x24 jam?"}
  F6_T2 --> F6_D2
  F6_T3 --> F6_D2
  F6_D2 -- "Tidak" --> F6_Apply["[Sistem] Sanksi berlaku"]
  F6_D2 -- "Ya" --> F6_B["[Pekerja] Isi alasan; lampirkan foto atau saksi (opsional)"]
  F6_B --> F6_D3{"Keputusan HSSE?"}
  F6_D3 -- "Tolak" --> F6_Apply
  F6_D3 -- "Terima" --> F6_Revoke["[Sistem] Banding diterima: sanksi dicabut, poin dipulihkan"]
  F6_D3 -- "Teruskan" --> F6_SC["[Safety Committee CSMS] Keputusan akhir"]
  F6_SC -- "Tolak" --> F6_Apply
  F6_SC -- "Terima" --> F6_Revoke
  F6_Apply --> F6_End(["Selesai"])
  F6_Revoke --> F6_End
```

| No | Actor | Step | Outcome / Rule |
| :--- | :--- | :--- | :--- |
| 1 | Sistem | Mengurangi poin sesuai berat pelanggaran | Ringan `−10`, sedang `−25`, berat `−50` |
| 2 | HSSE | Menentukan tingkat sanksi dari berat & riwayat pelanggaran | `1` teguran + ulang modul; `2` pembinaan HSSE; `3` blokir akses sementara (usulan `3–7 hari`, status di ID card MyHSSE) |
| 3 | Pekerja | Mengajukan banding maks. `3×24 jam` dengan alasan & bukti opsional | Bila tidak banding, sanksi berlaku |
| 4 | HSSE | `Terima`, `Tolak`, atau `Teruskan` banding | Diterima: sanksi dicabut, poin dipulihkan |
| 5 | Safety Committee CSMS | Memberi keputusan akhir atas banding yang diteruskan | `Terima` atau `Tolak`; tidak ada banding lanjutan di SAPA |

---

### F7. Perhitungan Poin dan Tier

**Trigger:** Kejadian poin (`induksi`, `Misi Fokus`, `laporan`, `Stop Work`, `pelanggaran`).

```mermaid
flowchart TD
  F7_Start(["Mulai: ada kejadian poin (induksi, Misi Fokus, laporan, Stop Work, pelanggaran)"]) --> F7_D1{"Perlu validasi HSSE?"}
  F7_D1 -- "Ya: laporan, Stop Work, pelanggaran" --> F7_Wait["[HSSE] Tunggu keputusan HSSE"]
  F7_Wait --> F7_D2{"Tervalidasi?"}
  F7_D2 -- "Tidak" --> F7_NoChg["[Sistem] Tidak ada perubahan poin"]
  F7_NoChg --> F7_End(["Selesai"])
  F7_D2 -- "Ya" --> F7_Log["[Sistem] Catat poin beserta tanggalnya"]
  F7_D1 -- "Tidak: induksi, Misi Fokus" --> F7_Log
  F7_Log --> F7_Sum["[Sistem] Hitung total poin 90 hari terakhir"]
  F7_Sum --> F7_D3{"Total poin?"}
  F7_D3 -- "0-199" --> F7_B["[Sistem] Bronze · badge"]
  F7_D3 -- "200-499" --> F7_S["[Sistem] Silver · badge"]
  F7_D3 -- "500-999" --> F7_G["[Sistem] Gold · rompi khusus"]
  F7_D3 -- ">= 1.000" --> F7_P["[Sistem] Platinum · Safety Ambassador"]
  F7_B --> F7_Rank["[Sistem] Perbarui peringkat individu"]
  F7_S --> F7_Rank
  F7_G --> F7_Rank
  F7_P --> F7_Rank
  F7_Rank --> F7_Co["[Sistem] Skor perusahaan = rata-rata poin pekerjanya (PBM, vendor, koperasi TKBM)"]
  F7_Co --> F7_CSMS["[HSSE / CSMS] Leaderboard perusahaan menjadi masukan evaluasi CSMS"]
  F7_CSMS --> F7_End
```

| No | Actor | Step | Outcome / Rule |
| :--- | :--- | :--- | :--- |
| 1 | Sistem | Mencatat langsung poin otomatis: induksi (`+10`) & Misi Fokus (`+5`) | – |
| 2 | HSSE | Memvalidasi kejadian lain: laporan, Stop Work, pelanggaran | Tidak tervalidasi: poin tidak berubah |
| 3 | Sistem | Mencatat poin beserta tanggal & menghitung total **90 hari terakhir** | Peringkat tidak membeku; pekerja baru bisa mengejar |
| 4 | Sistem | Menentukan tier dari total poin | Bronze `0–199`, Silver `200–499`, Gold `500–999`, Platinum `≥ 1.000` |
| 5 | Sistem | Memperbarui peringkat individu & skor perusahaan (`rata-rata poin pekerja`) | Leaderboard individu & perusahaan |
| 6 | HSSE / CSMS | Memakai leaderboard perusahaan sebagai masukan evaluasi CSMS | Bukan satu-satunya dasar keputusan |

---

### F8. Kerja Harian Tim HSSE di Dashboard

**Trigger:** Awal/selama shift tim HSSE dan petugas gate.

```mermaid
flowchart TD
  F8_Start(["Mulai: shift tim HSSE"]) --> F8_1["[HSSE] Lihat KPI: pekerja di area, lolos cek APD, lulus induksi, laporan, banding, blokir"]
  F8_1 --> F8_D1{"Ada Stop Work aktif?"}
  F8_D1 -- "Ya" --> F8_SWA["[HSSE] Tangani dulu (F5)"]
  F8_SWA --> F8_3["[HSSE] Terbitkan/perbarui catatan cuaca K3 dari templat yang disarankan (F9)"]
  F8_D1 -- "Tidak" --> F8_3
  F8_3 --> F8_4["[Petugas gate] Pantau antrean cek APD ragu (diputus <= 5 menit)"]
  F8_4 --> F8_5["[HSSE] Validasi antrean laporan: valid, tidak valid, atau palsu (F4)"]
  F8_5 --> F8_6["[HSSE] Putuskan antrean banding sebelum batas 3x24 jam (F6)"]
  F8_6 --> F8_7["[HSSE] Tinjau zona rawan, heat map, dan leaderboard perusahaan"]
  F8_7 --> F8_D2{"Ada perusahaan dengan induksi < 70%?"}
  F8_D2 -- "Ya" --> F8_CSMS["[HSSE] Tandai untuk pembinaan CSMS"]
  F8_CSMS --> F8_8["[HSSE] Editor induksi: setujui modul besok (draf dari laporan tervalidasi)"]
  F8_D2 -- "Tidak" --> F8_8
  F8_8 --> F8_End(["Selesai"])
```

| No | Actor | Step | Outcome / Rule |
| :--- | :--- | :--- | :--- |
| 1 | HSSE | Melihat KPI: pekerja di area, lolos cek APD, lulus induksi, laporan menunggu, Stop Work aktif, banding terbuka, akses diblokir | Gambaran kondisi shift |
| 2 | HSSE | Menangani Stop Work aktif lebih dulu | Lihat `F5` |
| 3 | HSSE | Menerbitkan/memperbarui catatan cuaca K3 dari templat yang disarankan | Lihat `F9` |
| 4 | Petugas gate | Memutus antrean cek APD yang ragu (target `≤ 5 menit`) | Akses diaktifkan atau foto ulang |
| 5 | HSSE | Memvalidasi antrean laporan | Lihat `F4` |
| 6 | HSSE | Memutus banding sebelum batas `3×24 jam` | Lihat `F6` |
| 7 | HSSE | Meninjau zona rawan, heat map, leaderboard perusahaan; menandai perusahaan dengan induksi `< 70%` | Daftar pembinaan CSMS |
| 8 | HSSE | Menyetujui modul induksi besok dari draf usulan sistem | Modul terbit untuk induksi esok hari |

---

### F9. Info K3 dan Catatan Cuaca

**Trigger:** Pembaruan prakiraan cuaca pelabuhan BMKG dan pembaruan data pelanggaran/insiden.

```mermaid
flowchart TD
  F9_Start(["Mulai: BMKG memperbarui prakiraan cuaca pelabuhan"]) --> F9_1["[Sistem] Tampilkan angin, hembusan, cuaca, gelombang, jarak pandang di kartu cuaca"]
  F9_1 --> F9_2["[Sistem] Sarankan templat catatan sesuai data (tenang, sedang, kencang, hujan, jarak pandang rendah)"]
  F9_2 --> F9_D1{"Tim K3 menerbitkan catatan baru?"}
  F9_D1 -- "Ya" --> F9_Edit["[HSSE] Edit arti dan kewaspadaan; opsional tambah 1 soal kuis cuaca"]
  F9_Edit --> F9_Pub["[Sistem] Catatan tampil di kartu cuaca & briefing induksi (bila cuaca tidak tenang)"]
  F9_D1 -- "Belum" --> F9_Def["[Sistem] Tampilkan catatan umum yang sudah disetujui HSSE"]
  F9_Def --> F9_Pub
  F9_Pub --> F9_5["[Sistem] Pelanggaran tervalidasi (F4) masuk daftar 7 hari, tanpa nama, dengan 'cara aman'"]
  F9_5 --> F9_6["[Sistem] Hitung zona rawan: pelanggaran & near miss 30 hari, kecelakaan 90 hari (data insiden HSSE)"]
  F9_6 --> F9_7["[Pekerja] Membuka Info K3 sebelum shift atau di tempat aman"]
  F9_7 --> F9_D2{"Catatan cuaca diperbarui di tengah hari?"}
  F9_D2 -- "Ya" --> F9_Notif["[Sistem] Kirim notifikasi biasa (tanpa getar khusus)"]
  F9_Notif --> F9_End(["Selesai"])
  F9_D2 -- "Tidak" --> F9_End
```

| No | Actor | Step | Outcome / Rule |
| :--- | :--- | :--- | :--- |
| 1 | Sistem | Mengambil prakiraan cuaca pelabuhan BMKG & tampil di kartu cuaca | Angin, hembusan (`knot`), cuaca, gelombang, jarak pandang, jam pembaruan |
| 2 | Sistem | Menyarankan templat catatan sesuai data (`tenang`, `sedang`, `kencang`, `hujan`, `jarak pandang rendah`) | Ambang saran diatur HSSE (contoh prototipe: `hembusan ≥ 25 knot` → `Angin kencang`); **tidak ada yang terbit otomatis** |
| 3 | HSSE | Mengedit arti data & butir kewaspadaan, opsional tambah `1 soal kuis`, lalu menerbitkan | Tampil di kartu cuaca & briefing induksi bila cuaca tidak tenang |
| 4 | Sistem | Bila belum ada catatan baru hari itu, menampilkan catatan umum yang sudah disetujui HSSE | Pekerja tidak pernah melihat kartu cuaca tanpa catatan |
| 5 | Sistem | Memasukkan pelanggaran tervalidasi (`F4`) ke daftar `7 hari`, tanpa nama, dengan satu kalimat `"cara aman"` | Daftar pelanggaran terbaru; filter `"Semua"` / `"Zona saya"` |
| 6 | Sistem | Menghitung zona rawan: pelanggaran & near miss `30 hari`, kecelakaan `90 hari` dari catatan insiden HSSE | Pekerja melihat jumlah; kronologi kecelakaan hanya di dashboard |
| 7 | Pekerja | Membuka Info K3 sebelum shift atau di tempat aman | Tahu cuaca, pelanggaran terbaru, & kerawanan zona |
| 8 | Sistem | Bila catatan cuaca diperbarui di tengah hari, mengirim notifikasi biasa | Dibaca di tempat aman; tanpa getar khusus |

---

## 4. Rule Engine & Scoring Summary

*(Usulan kelompok; dikalibrasi HSSE setelah uji coba.)*

### Points Schedule

| Event / Action | Points | Validation Required | Notes |
| :--- | :---: | :---: | :--- |
| Induksi harian (cek APD lolos + lulus kuis) | `+10` | Otomatis | Berlaku maks. `24 jam` / hingga keluar gate |
| Misi Fokus (shift tanpa buka SAPA di zona operasi & tanpa peringatan headset) | `+5` | Otomatis | Dievaluasi saat shift selesai |
| Laporan pelanggaran atau near miss | `+15` | Ya (HSSE) | `×50%` (`+7.5` / dibulatkan) jika dikirim `> 1 shift` setelah kejadian |
| Stop Work Authority | `+25` | Ya (HSSE) | Jika tidak tervalidasi: `0 poin`, tanpa sanksi |
| Pelanggaran: Ringan / Sedang / Berat | `−10` / `−25` / `−50` | Ya (HSSE) | Memicu tangga sanksi `F6` |
| Checklist APD terbukti tidak benar (pelanggaran ringan) | `−10` | Ya (HSSE) | Terkait pernyataan `F2a` |
| Laporan palsu | `−20` | Ya (HSSE) | Dikenakan ke pelapor |

### Tiers (Rolling `90 hari terakhir`)

| Tier | Point Threshold | Reward / Recognition |
| :--- | :--- | :--- |
| **Bronze** | `0–199` | Badge |
| **Silver** | `200–499` | Badge |
| **Gold** | `500–999` | Rompi khusus |
| **Platinum** | `≥ 1.000` | Predikat Safety Ambassador |

### Sanctions & Appeals (`F6`)

| Level | Trigger | Action / Consequence |
| :--- | :--- | :--- |
| **1. Teguran** | Pelanggaran ringan | Notifikasi + ulang modul induksi terkait |
| **2. Pembinaan** | Pelanggaran sedang atau berulang | Pembinaan oleh HSSE |
| **3. Blokir sementara** | Pelanggaran berat atau berulang | Akses diblokir (usulan `3–7 hari`); status di ID card MyHSSE |
| **4. Banding** | Pengajuan maks. `3×24 jam` setelah sanksi | Diputus HSSE (`Terima` / `Tolak` / `Teruskan`); keputusan akhir oleh Safety Committee CSMS |

### Reporting Rules

- Tanpa batas laporan harian.
- `Near miss` boleh dikirim anonim (tanpa nama) dan pelapornya tidak dikenai sanksi.
- Laporan palsu dikurangi `−20 poin`.
- Laporan serupa digabung otomatis.
- Offline queue: laporan disimpan lokal bila tanpa sinyal lalu dikirim saat tersambung.
- Semua perubahan poin dari laporan menunggu validasi HSSE.

---

## 5. UI Specification (Extracted from Prototype Screenshots)

*(Data berikut diekstrak langsung dari 4 gambar tangkapan layar prototipe di Section 5 dokumen sumber, memakai data contoh.)*

### 5.1 Mobile App (`Aplikasi HP`) — 15 Screens

**Persistent Navigation & Header:**
- Header: Logo `SAPA` + status pill (`Belum terverifikasi`, `Akses belum aktif`, `Akses aktif`, `Sedang berjalan`, `Akses diblokir`).
- Bottom nav (post-induction): `Beranda` · `Info K3` · `Lapor` · `Peringkat` · `Stop Work`.

| # | Screen Name | Context / State | Key UI Elements & Prototype Data |
| :- | :--- | :--- | :--- |
| 1 | **Registrasi & wajah** | `REGISTRASI SEKALI · VERIFIKASI WAJAH` (`Belum terverifikasi`) | Card `ID CARD MYHSSE` (`Joko S. · TKBM · Koperasi TKBM [contoh] · MH-27-04812`). Liveness viewfinder (`Selesai · gerakan terdeteksi`, `Wajah cocok dengan foto ID card · skor 0,97`). Consent checkbox UU PDP (`Saya setuju data wajah diproses hanya untuk verifikasi identitas (UU PDP)`). CTA: `Lanjut ke induksi`. |
| 2 | **Cek APD** | `INDUKSI HARIAN · LANGKAH 1 DARI 4 · CEK APD` (`Akses belum aktif`) | Camera bounding-box overlay (`Helm 0,96`, `Rompi 0,91`). Status cards: `1 Selfie setengah badan` (`Wajah cocok · helm 0,96 · rompi 0,91`), `2 Foto sepatu safety` (`Sepatu safety terdeteksi · 0,88`). Checklist checkboxes: `Helm`, `Rompi`, `Sepatu` + disclaimer pelanggaran ringan `−10`. CTA: `Lanjut ke briefing cuaca`. |
| 3 | **APD belum lengkap** | `INDUKSI HARIAN · LANGKAH 1 DARI 3 · CEK APD` (`Akses belum aktif`) | Bounding-box alert (`Helm 0,96`, merah `Rompi tidak terdeteksi`). Red alert box: pinjaman di pos gate + foto ulang. `2 Foto sepatu safety` (`Belum diambil`). CTA: `Sudah pakai rompi, foto ulang`. |
| 4 | **Briefing cuaca K3** | `INDUKSI HARIAN · LANGKAH 2 DARI 4 · CUACA` (`Akses belum aktif`) | Dark weather card (`35 knot hembusan · angin 18 kn dari Barat · Hujan ringan · gelombang 1,2 m · jarak pandang 4 km`, `Prakiraan BMKG · Stamar Tanjung Priok · pembaruan 13.00`). Amber card `CATATAN CUACA K3 · ANGIN KENCANG`: `Artinya:` + `Yang perlu Anda waspadai:` (4 bullets: tumpukan ≥4 tingkat, beban diangkat, lantai licin/jarak pandang, ikuti pengawas/Stop Work) + timestamp `Diterbitkan HSSE Terminal · 12.45`. Disclaimer BMKG vs pengawas terminal. CTA: `Saya mengerti, lanjut ke video`. |
| 5 | **Beranda** | `Akses aktif` | Tier card (`GOLD · Joko S. · TKBM · 640`, `360 poin lagi menuju Platinum · akses aktif, induksi 07.12`). Weather summary (`Angin 18 kn · hembusan 35 kn · hujan ringan` + `Catatan K3`). Zone alert (`ZONA ANDA HARI INI · LAPANGAN C · Zona rawan #1: 23 pelanggaran, 4 near miss (30 hari), 1 kecelakaan (90 hari)`). `MISI HARI INI`: Induksi harian (`+10`), Misi Fokus (`+5` pending/active), Laporan LP-1207 (`(+15)` menunggu validasi HSSE). Dual CTAs: `Tegur / lapor`, `Stop Work`. |
| 6 | **Info K3: cuaca** | `INFO K3 · TERMINAL PETIKEMAS` (`Akses aktif`) | Sub-tabs: `Cuaca` (active), `Pelanggaran`, `Zona rawan`. Hourly forecast strip (`14.00–17.00`: angin & hembusan) + `CATATAN CUACA K3 · ANGIN KENCANG`. |
| 7 | **Info K3: pelanggaran** | `Tervalidasi · 7 hari` (`Akses aktif`) | Filter chips: `Semua` / `Zona saya`. Feed cards (tanpa nama pelanggar/pelapor): judul pelanggaran, zona (`tag zona Anda`), sanksi yang diberikan, timestamp, dan `Cara aman: ...`. |
| 8 | **Info K3: zona rawan** | `Pelanggaran dan near miss 30 hari · kecelakaan kerja 90 hari` | Ranked list `#1 Lapangan C` (`zona Anda hari ini`), `#2 Blok C3`, `#3 Dermaga B`, `#4 Gate 2`, `#5 Dermaga A` dengan bar visual & hitungan (`pelanggaran`, `near miss`, `kecelakaan`). |
| 9 | **Tegur / lapor** | `TEGUR / LAPOR · ISI DI TEMPAT AMAN` | Fields: `Jam kejadian` (`±15 menit lalu (13.40)`, `±1 jam lalu`, `Pilih jam`); `Zona kejadian` (`Dermaga B`, `Lapangan C`, `Blok C3`, `Gate 2`); `Kategori` (`APD tidak lengkap`, `Berjalan di lajur alat`, `HP/headset di zona alat`, `Near miss / kondisi tidak aman`); `Keterangan singkat`; checkbox `Kirim tanpa nama (khusus near miss)`. Footer info: `+15 poin setelah divalidasi HSSE · laporan palsu −20 · laporan >1 shift dihitung 50%`. CTA: `Kirim laporan`. |
| 10 | **Stop Work** | `STOP WORK AUTHORITY` | Red banner: `Hentikan pekerjaan bila ada bahaya yang mengancam jiwa`. Radio/option list `Bahaya yang Anda lihat`: 4 pilihan standar (`F5`). Auto-detected location note (`Lokasi: Blok C3 (dari GPS) · pengawas lapangan dan HSSE langsung diberi tahu`). CTA: `Kirim Stop Work`. |
| 11 | **Peringkat perusahaan** | `PERINGKAT · 90 HARI TERAKHIR` | Toggle tabs: `Individu` / `Perusahaan`. Ranked table (`1 PBM A · 62 pekerja · induksi 97% · GOLD · 712`, `2 Koperasi TKBM 1 · 148 pekerja · induksi 93% · GOLD · 655`, `3 Angkutan B · 40 sopir · induksi 88% · SILVER · 431`, `4 PBM B · 35 pekerja · induksi 81% · SILVER · 368`, `5 Vendor las C · 12 pekerja · induksi 64% · BRONZE · 152`). Footnote CSMS. |
| 12 | **Deteksi gerak** | `Sedang berjalan` (Lock screen) | Fullscreen lock overlay: `Anda sedang berjalan` · `"SAPA bisa dibuka lagi setelah Anda berhenti di tempat aman. Ingat jam kejadian bila ingin melapor."` · `"Keadaan darurat: gunakan radio atau hubungi pos K3."` |
| 13 | **Peringkat / Peringatan headset** | `Akses aktif` + Red Alert Banner | Red banner: `Lepas headset sekarang — Alat berat beroperasi di Lapangan C. HP bergetar sampai headset dilepas.` (Catatan: pada mock ini card poin sudah `655`, Laporan LP-1207 `Divalidasi HSSE +15`). |
| 14 | **Blokir & banding** | `Akses diblokir` | Red box: `AKSES DIBLOKIR SEMENTARA` + detail pelanggaran berat + durasi (`Berlaku 7 hari atau sampai banding diputuskan`). Inputs: `Alasan banding`, `Lampirkan foto atau saksi (opsional)`. Note `3×24 jam` & `Safety Committee CSMS`. CTAs: `Ajukan banding`, `Ikuti modul pembinaan dulu`. |
| 15 | **Cuaca tenang** | `INFO K3 · TERMINAL PETIKEMAS` (`Cuaca`) | Cuaca `6 knot · Utara`, hembusan `10 knot`, gelombang `0,4 m`, `Cerah berawan · jarak pandang 10 km`. Fallback card: `CATATAN UMUM · TEMPLAT STANDAR HSSE` (`Catatan umum tampil otomatis karena belum ada catatan cuaca baru hari ini`). |

### 5.2 Dashboard K3 (`SAPA · Dashboard K3`)

Header: `SAPA · Dashboard K3 | Terminal Petikemas (prototipe v1.0) · Kamis 13.58 · data contoh` + tombol `Sembunyikan Stop Work`.

Panel order (top to bottom, left to right):

1. **Banner Stop Work Aktif** (top red alert bar): Timestamp, pelapor, zona, detail bahaya, status pengawas, dan tombol `Konfirmasi aman, lanjut kerja`.
2. **KPI Strip (7 cards):**
   - `Pekerja di area` (`312`, dari transaksi gate)
   - `Lolos cek APD` (`93%`, `290 dari 312 · 2 ditinjau gate`)
   - `Induksi hari ini` (`91%`, `284 dari 312 lulus kuis`)
   - `Laporan menunggu` (`3`, validasi HSSE)
   - `Stop Work aktif` (`1`, `Blok C3`)
   - `Banding terbuka` (`2`, batas `3×24 jam`)
   - `Akses diblokir` (`3`, pelanggaran berat)
3. **Cuaca & catatan cuaca K3:** Data BMKG (`Angin`, `Hembusan`, `Cuaca`, `Gelombang`, `Jarak pandang`). Pilihan templat: `Tenang`, `Angin sedang`, `Angin kencang` *(disarankan sistem saat hembusan `≥ 25 knot`)*, `Hujan lebat`, `Jarak pandang rendah`. Editor teks `Artinya:` + bullets kewaspadaan, checkbox `Tambah 1 soal kuis cuaca`, badge `Draf`, CTA `Terbitkan ke aplikasi & induksi`.
4. **Zona rawan:** Tabel `pelanggaran & near miss 30 hari · kecelakaan 90 hari` dengan kolom `#`, `ZONA`, `PELANGGARAN`, `NEAR MISS`, `KECELAKAAN`, `TREN` (`↑ naik`, `→ tetap`, `↓ turun`). Sub-panel `Kecelakaan 90 hari (kronologi hanya di dashboard)`.
5. **Heat map zona:** Mode toggle `Kepadatan orang` | `Laporan 7 hari` | `Kecelakaan 90 hari`. 12 zona: `Dermaga A`, `Dermaga B`, `Dermaga C`, `Gate 1`, `Lapangan A`, `Lapangan B`, `Lapangan C`, `Gate 2`, `Blok C1`, `Blok C2`, `Blok C3`, `Area istirahat` (agregat GPS per zona; tidak menampilkan individu).
6. **Cek APD perlu ditinjau** *(model ragu · diputus petugas gate)*: Menampilkan foto/timestamp/skor keyakinan (contoh `0,52`, `0,47`) + checklist pekerja; aksi `APD lengkap · aktifkan akses` | `Belum lengkap · minta foto ulang`.
7. **Antrean validasi laporan** *(laporan serupa digabung otomatis)*: Menampilkan ID (`LP-xxxx`), kategori, zona, waktu, pelapor (atau `anonim (near miss)`), keterangan, badge status (`Menunggu` / `Valid`), aksi `Valid · pelapor +15` | `Tidak valid` | `Laporan palsu · −20`.
8. **Leaderboard perusahaan** *(masukan evaluasi CSMS · 90 hari)*: Kolom `#`, `PERUSAHAAN`, `JENIS`, `PEKERJA`, `INDUKSI`, `LAPORAN VALID`, `SKOR`, `TIER`. Perusahaan dengan induksi `< 70%` ditandai merah untuk pembinaan CSMS.
9. **Antrean banding** *(batas keputusan `3×24 jam`)*: ID (`BD-xxxx`), pekerja, detail sanksi, alasan banding, sisa waktu SLA, aksi `Terima · buka blokir` | `Tolak` | `Teruskan ke Safety Committee`.
10. **Editor induksi besok** *(Draf · dari laporan minggu ini)*: Usulan video + kuis berdasarkan kluster laporan tervalidasi (contoh: `9 laporan APD tervalidasi minggu ini di Blok C3`), CTA `Kirim ke HSSE untuk disetujui`.

---

## 6. Skeptical Review (Risks, Gaps & Calibration Needs)

1. **Akurasi deteksi APD belum terbukti di pelabuhan:** Literatur 2025–2026 berasal dari proyek konstruksi; satu studi deteksi helm, rompi, masker, dan sepatu safety dengan YOLOv8 melaporkan `mAP 67,3%` (*Jurnal Teknologi UTM*, 2026). Jalur `"ragu → petugas gate"` di `F2a` wajib ada sampai uji teknis selesai.
2. **Foto hanya membuktikan APD dipakai saat masuk:** `F3` tidak memeriksa APD sepanjang shift; patroli dan `tegur/lapor` (`F4`) tetap menjadi pengendali.
3. **Potensi antrean pagi dari induksi harian:** Induksi bisa memakan `4–5 menit` (cek APD + video `2–3 menit` + kuis). Perlu diuji; video bisa dibuat bergilir atau hanya diputar bila modulnya berubah.
4. **Keterbatasan deteksi headset (`F3`):** Bergantung pada kemampuan HP. Sistem hanya tahu headset tersambung, bukan sedang dipakai di telinga, dan **earpiece radio tidak terdeteksi**.
5. **Risiko penyalahgunaan Tegur/lapor (`F4`):** Bisa dipakai untuk balas dendam atau kolusi. Pengamannya: validasi HSSE, `laporan palsu −20`, penggabungan laporan serupa, dan audit pola laporan per perusahaan.
6. **Dampak sosial-ekonomi blokir akses (`F6`):** Blokir akses menyentuh mata pencaharian TKBM. Durasi dan pemicunya harus diselaraskan dengan CSMS, koperasi TKBM, dan dinas tenaga kerja sebelum diterapkan.
7. **Kesenjangan prakiraan BMKG vs kondisi aktual:** Hembusan angin bisa datang tiba-tiba; karena itu data diberi label `"prakiraan"` dan keterangan tetap bahwa keputusan operasi mengikuti pengawas terminal (`F9`).
8. **Ketergantungan pada disiplin tim K3:** Tanpa PIC penerbit catatan cuaca per shift, catatan bisa basi (catatan umum hanya cadangan). Isi templat perlu disusun bersama bagian operasi terminal agar selaras dengan SOP.
9. **Angka aturan main belum dikalibrasi:** Poin, ambang tier, durasi blokir, dan ambang deteksi masih usulan. Dengan poin harian saat ini (`+10` induksi + `+5` Misi Fokus = `15/hari`), sebagian besar pekerja aktif bisa mencapai `Gold` (`500–999` dalam 90 hari) tanpa melapor, sehingga ambang tier perlu ditinjau.
10. **Biaya sengaja tidak diangkakan:** Kriteria kelayakan: biaya masuk pos MyHSSE fase 2 dan sarpras K3 yang sudah ada (*Laporan Tahunan Pelindo 2025* hlm. 764–765), dan biaya per pekerja aktif dihitung Pelindo dari uji coba. Lingkup MyHSSE fase 2 perlu dikonfirmasi.
