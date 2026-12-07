import { DEFAULT_CALIBRATION } from "@sapa/shared";
import type { DrizzleD1Database } from "drizzle-orm/d1";
import * as schema from "./schema";

export const DEMO_DEFAULT_PIN = "123456";

/**
 * Computes a deterministic SHA-256 hex digest using Web Crypto for Cloudflare Workers compatibility.
 */
export async function hashPin(pin: string): Promise<string> {
  const bytes = new TextEncoder().encode(pin);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

/**
 * Verifies a plaintext PIN against a stored SHA-256 hex digest.
 */
export async function verifyPin(pin: string, expectedHash: string): Promise<boolean> {
  const actual = await hashPin(pin);
  if (actual.length !== expectedHash.length) {
    return false;
  }
  let diff = 0;
  for (let i = 0; i < actual.length; i += 1) {
    diff |= actual.charCodeAt(i) ^ expectedHash.charCodeAt(i);
  }
  return diff === 0;
}

/**
 * Resets all SAPA tables and seeds clean v1.0 prototype data idempotently.
 */
export async function seedDemoDatabase(db: DrizzleD1Database<typeof schema>): Promise<void> {
  const now = new Date();
  const nowIso = now.toISOString();
  const todayDate = nowIso.slice(0, 10);
  const tomorrowDate = new Date(now.getTime() + 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const thirtyDaysAgoIso = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000).toISOString();
  const defaultPinHash = await hashPin(DEMO_DEFAULT_PIN);

  // Clear child tables before parents to satisfy SQLite/D1 foreign key constraints, atomically.
  await db.batch([
    db.delete(schema.appeals),
    db.delete(schema.sanctions),
    db.delete(schema.pointLedger),
    db.delete(schema.stopWorkEvents),
    db.delete(schema.reports),
    db.delete(schema.zonePresence),
    db.delete(schema.inductionSessions),
    db.delete(schema.ppeChecks),
    db.delete(schema.incidents90d),
    db.delete(schema.weatherNotes),
    db.delete(schema.weatherSnapshots),
    db.delete(schema.inductionModules),
    db.delete(schema.zones),
    db.delete(schema.calibrationConfig),
    db.delete(schema.users),
    db.delete(schema.companies),

    db.insert(schema.companies).values([
      { id: "comp-pbm-a", name: "PBM A", type: "PBM", workerCount: 62 },
      { id: "comp-tkbm-1", name: "Koperasi TKBM 1", type: "koperasi_tkbm", workerCount: 148 },
      { id: "comp-angkutan-b", name: "Angkutan B", type: "angkutan", workerCount: 40 },
      { id: "comp-pbm-b", name: "PBM B", type: "PBM", workerCount: 35 },
      { id: "comp-vendor-c", name: "Vendor las C", type: "vendor", workerCount: 12 },
    ]),

    db.insert(schema.users).values([
      {
        id: "user-joko",
        myhsseId: "MH-27-04812",
        name: "Joko S.",
        role: "worker",
        workerType: "TKBM",
        companyId: "comp-tkbm-1",
        pinHash: defaultPinHash,
        photoUrl: null,
        uuPdpConsentAt: null,
        faceVerifiedAt: null,
        faceFailCount: 0,
        accessStatus: "unverified",
      },
      {
        id: "user-budi",
        myhsseId: "MH-27-05104",
        name: "Budi Santoso",
        role: "worker",
        workerType: "PBM",
        companyId: "comp-pbm-a",
        pinHash: defaultPinHash,
        photoUrl: null,
        uuPdpConsentAt: nowIso,
        faceVerifiedAt: nowIso,
        faceFailCount: 0,
        accessStatus: "inactive",
      },
      {
        id: "user-andi",
        myhsseId: "MH-27-06219",
        name: "Andi Wijaya",
        role: "worker",
        workerType: "Sopir Truk",
        companyId: "comp-angkutan-b",
        pinHash: defaultPinHash,
        photoUrl: null,
        uuPdpConsentAt: nowIso,
        faceVerifiedAt: nowIso,
        faceFailCount: 0,
        accessStatus: "blocked",
      },
      {
        id: "user-gate-01",
        myhsseId: "GATE-01",
        name: "Petugas Gate 1",
        role: "gate",
        workerType: "Petugas Gate",
        companyId: null,
        pinHash: defaultPinHash,
        photoUrl: null,
        uuPdpConsentAt: nowIso,
        faceVerifiedAt: nowIso,
        faceFailCount: 0,
        accessStatus: "active",
      },
      {
        id: "user-hsse-01",
        myhsseId: "HSSE-01",
        name: "Tim HSSE Terminal",
        role: "hsse",
        workerType: "HSSE",
        companyId: null,
        pinHash: defaultPinHash,
        photoUrl: null,
        uuPdpConsentAt: nowIso,
        faceVerifiedAt: nowIso,
        faceFailCount: 0,
        accessStatus: "active",
      },
      {
        id: "user-sc-01",
        myhsseId: "SC-01",
        name: "Safety Committee CSMS",
        role: "safety_committee",
        workerType: "Safety Committee",
        companyId: null,
        pinHash: defaultPinHash,
        photoUrl: null,
        uuPdpConsentAt: nowIso,
        faceVerifiedAt: nowIso,
        faceFailCount: 0,
        accessStatus: "active",
      },
    ]),

    db.insert(schema.calibrationConfig).values({
      key: "default",
      valueJson: JSON.stringify(DEFAULT_CALIBRATION),
      updatedBy: "user-hsse-01",
      updatedAt: nowIso,
    }),

    db.insert(schema.zones).values([
      { id: "zone-dermaga-a", code: "DRM-A", name: "Dermaga A", isToolZone: true },
      { id: "zone-dermaga-b", code: "DRM-B", name: "Dermaga B", isToolZone: true },
      { id: "zone-dermaga-c", code: "DRM-C", name: "Dermaga C", isToolZone: true },
      { id: "zone-gate-1", code: "GATE-1", name: "Gate 1", isToolZone: false },
      { id: "zone-gate-2", code: "GATE-2", name: "Gate 2", isToolZone: false },
      { id: "zone-lapangan-a", code: "LAP-A", name: "Lapangan A", isToolZone: true },
      { id: "zone-lapangan-b", code: "LAP-B", name: "Lapangan B", isToolZone: true },
      { id: "zone-lapangan-c", code: "LAP-C", name: "Lapangan C", isToolZone: true },
      { id: "zone-blok-c1", code: "BLOK-C1", name: "Blok C1", isToolZone: true },
      { id: "zone-blok-c2", code: "BLOK-C2", name: "Blok C2", isToolZone: true },
      { id: "zone-blok-c3", code: "BLOK-C3", name: "Blok C3", isToolZone: true },
      { id: "zone-istirahat", code: "REST-01", name: "Area istirahat", isToolZone: false },
    ]),

    db.insert(schema.inductionModules).values([
      {
        id: "mod-active-01",
        title: "Keselamatan Area Alat Berat & Titik Buta RTG",
        videoUrl: "https://www.youtube.com/watch?v=YEbokogcmRw",
        durationSec: 150,
        status: "active",
        sourceClusterNote: "Kluster laporan area Lapangan C & Blok C3",
        scheduledForDate: todayDate,
        quizJson: JSON.stringify([
          {
            id: "q-rtg-1",
            question: "Apa yang wajib dilakukan sebelum melewati jalur alat berat RTG atau reach stacker?",
            options: [
              "Berjalan cepat sambil memeriksa HP",
              "Gunakan jalur pejalan kaki dan pastikan kontak mata dengan operator",
              "Menyeberang langsung di belakang alat yang sedang mundur",
            ],
            correctIndex: 1,
            explanation:
              "Pekerja wajib memakai jalur pejalan kaki dan memastikan operator melihat posisi Anda sebelum melintas.",
          },
          {
            id: "q-rtg-2",
            question: "Kapan pekerja diperbolehkan membuka aplikasi SAPA atau memakai headset?",
            options: [
              "Saat berada di zona operasi alat berat selama tidak ada kontainer",
              "Hanya sebelum masuk gate, setelah keluar gate, atau di area istirahat aman",
              "Saat berjalan di sisi dermaga menuju pos kerja",
            ],
            correctIndex: 1,
            explanation:
              "HP dan headset tidak boleh digunakan di zona operasi; gunakan SAPA hanya di tempat aman.",
          },
          {
            id: "q-rtg-3",
            question: "Jika melihat beban kontainer tidak stabil dan mengancam jiwa, tindakan pertama adalah:",
            options: [
              "Mengaktifkan Stop Work Authority dan menghentikan pekerjaan di zona tersebut",
              "Menunggu shift selesai baru membuat catatan",
              "Mendekat ke bawah beban untuk memotret lebih jelas",
            ],
            correctIndex: 0,
            explanation:
              "Setiap pekerja dilindungi untuk memicu Stop Work Authority saat melihat bahaya yang mengancam jiwa.",
          },
        ]),
      },
      {
        id: "mod-draft-01",
        title: "Kepatuhan Rompi Reflektif & Helm di Blok C3",
        videoUrl: "https://www.youtube.com/watch?v=YEbokogcmRw",
        durationSec: 120,
        status: "draft",
        sourceClusterNote: "9 laporan APD tervalidasi minggu ini di Blok C3",
        scheduledForDate: tomorrowDate,
        quizJson: JSON.stringify([
          {
            id: "q-apd-1",
            question: "Mengapa rompi reflektif wajib terpasang rapi di Blok C3?",
            options: [
              "Agar mudah terlihat operator alat berat terutama saat jarak pandang menurun",
              "Hanya sebagai syarat formalitas foto di gate",
              "Boleh dilepas setelah melewati Gate 2",
            ],
            correctIndex: 0,
            explanation:
              "Rompi reflektif meningkatkan visibilitas pekerja di depan operator truk dan alat berat.",
          },
        ]),
      },
    ]),

    db.insert(schema.weatherSnapshots).values({
      id: "weather-snap-01",
      source: "bmkg",
      windKnots: 18,
      gustKnots: 35,
      windDir: "Barat",
      condition: "Hujan ringan",
      waveMeters: 1.2,
      visibilityKm: 4.0,
      fetchedAt: nowIso,
    }),

    db.insert(schema.weatherNotes).values([
      {
        id: "wnote-general-fallback",
        templateKey: "general_fallback",
        meaningText:
          "Kondisi cuaca pelabuhan dalam batas normal. Tetap patuhi prosedur keselamatan kerja standar dan ikuti arahan pengawas terminal.",
        precautionsJson: JSON.stringify([
          "Gunakan APD lengkap (helm, rompi reflektif, sepatu safety) selama di area kerja.",
          "Perhatikan pergerakan alat berat dan ikuti jalur pejalan kaki.",
          "Segera laporkan kondisi tidak aman melalui menu Tegur / lapor atau Stop Work.",
        ]),
        quizQuestionJson: null,
        isDraft: false,
        publishedBy: "user-hsse-01",
        publishedAt: nowIso,
      },
      {
        id: "wnote-strong-wind",
        templateKey: "strong_wind",
        meaningText:
          "Hembusan angin kencang mencapai 35 knot dari arah Barat disertai hujan ringan dan jarak pandang 4 km. Operasi pengangkatan dan tumpukan kontainer memerlukan kewaspadaan ekstra.",
        precautionsJson: JSON.stringify([
          "Hindari berada di dekat tumpukan kontainer >= 4 tingkat.",
          "Jaga jarak aman dari beban yang sedang diangkat crane atau RTG.",
          "Waspadai permukaan lantai licin dan keterbatasan jarak pandang.",
          "Ikuti instruksi pengawas terminal dan gunakan Stop Work bila kondisi membahayakan.",
        ]),
        quizQuestionJson: JSON.stringify({
          id: "q-weather-wind",
          question:
            "Apa yang harus dilakukan pekerja saat hembusan angin kencang >= 25 knot di area tumpukan kontainer?",
          options: [
            "Berteduh di samping tumpukan kontainer >= 4 tingkat",
            "Menjauhi tumpukan kontainer >= 4 tingkat dan beban yang diangkat, serta mengikuti arahan pengawas",
            "Menggunakan headset agar suara radio lebih terdengar",
          ],
          correctIndex: 1,
          explanation:
            "Saat angin kencang, hindari tumpukan kontainer tinggi dan beban yang diangkat, serta ikuti arahan pengawas terminal.",
        }),
        isDraft: false,
        publishedBy: "user-hsse-01",
        publishedAt: nowIso,
      },
    ]),

    db.insert(schema.incidents90d).values({
      id: "inc-90d-01",
      zoneId: "zone-lapangan-c",
      occurredAt: thirtyDaysAgoIso,
      summary: "Near-miss kontak jalur forklift & pejalan kaki di Lapangan C",
      chronology:
        "Pekerja melintas di luar jalur hijau saat manuver reach stacker; pengawas menghentikan operasi dan melakukan briefing ulang zona aman.",
    }),
  ]);
}
