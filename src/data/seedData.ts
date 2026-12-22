import { AppSettings, EvaluationSession, ScriptFile } from "../types";

export const DEFAULT_SETTINGS: AppSettings = {
  fastModeAudioOnly: false,
  keepScreenAwake: true,
  unitName: "Unit Sukorame",
  slaLimit: "02:00",
  includeTimestampsInWa: true,
};

export const INITIAL_SCRIPTS: ScriptFile[] = [
  {
    id: "script-1",
    name: "Panduan_Roleplay_BRI_2026.pdf",
    sizeLabel: "1.2 MB",
    active: true,
    uploadedAt: Date.now() - 86400000 * 3,
    content: `PANDUAN ROLEPLAY STANDAR LAYANAN BRI 2026

1. Salam Pembuka (Maksimal 5 detik setelah nasabah tiba)
- Senyum, kontak mata, sikap tangan terbuka di dada.
- "Selamat pagi/siang/sore Bapak/Ibu, selamat datang di BRI [Nama Unit]. Ada yang bisa saya bantu?"

2. Verifikasi & Identifikasi Kebutuhan
- Konfirmasi identitas nasabah (KTP / buku tabungan / kartu).
- Dengarkan aktif tanpa memotong pembicaraan nasabah.

3. Standar Waktu Layanan (SLA)
- Tarik tunai / setor tunai: maksimal 01:30.
- Penjelasan produk deposito / simpanan: maksimal 02:00.
- Penanganan keluhan awal / CS: maksimal 03:00.

4. Konfirmasi & Akurasi
- Sebutkan ulang nominal transaksi, tenor, dan nama produk sebelum cetak bukti/bilyet.
- Tawarkan bantuan tambahan sebelum menutup sesi.

5. Salam Penutup
- "Ada lagi yang bisa saya bantu, Bapak/Ibu?"
- "Terima kasih atas kepercayaan Bapak/Ibu bertransaksi di BRI. Selamat pagi/siang/sore, hati-hati di jalan."`,
  },
  {
    id: "script-2",
    name: "Skrip_Satpam_dan_Teller.pdf",
    sizeLabel: "640 KB",
    active: true,
    uploadedAt: Date.now() - 86400000 * 2,
    content: `SKRIP KHUSUS SATPAM & TELLER BRI

A. Standar Satpam
- Membukakan pintu sambil tersenyum dan mengucapkan salam.
- Menanyakan keperluan transaksi secara ramah dan mengarahkan ke mesin antrean/CS/Teller.
- Memastikan area banking hall aman dan rapi.
- Mengucapkan terima kasih dan salam saat nasabah keluar.

B. Standar Teller
- Menyapa dengan nama nasabah (bila sudah terlihat pada buku tabungan).
- Menghitung uang di depan nasabah dengan mesin/manual yang terlihat jelas.
- Menyebutkan nominal dalam bahasa Indonesia yang jelas.
- Tidak melewatkan tawaran bantuan tambahan dan ucapan terima kasih kepada BRI di akhir layanan.`,
  },
  {
    id: "script-3",
    name: "Checklist_CS_UB.txt",
    sizeLabel: "48 KB",
    active: true,
    uploadedAt: Date.now() - 86400000,
    content: `CHECKLIST CUSTOMER SERVICE & UNIT BRI

[ ] Salam pembuka sesuai waktu dan menyebut nama unit BRI
[ ] Mempersilakan duduk dengan gestur tangan terbuka
[ ] Memperkenalkan diri dan menanyakan nama nasabah
[ ] Menggali kebutuhan nasabah dengan pertanyaan terbuka
[ ] Verifikasi dokumen asli (e-KTP, buku tabungan, NPWP jika perlu)
[ ] Menjelaskan manfaat, biaya, dan risiko produk secara transparan
[ ] Menjaga intonasi suara tenang dan ramah
[ ] Konfirmasi ulang pemahaman nasabah
[ ] Penawaran bantuan lain / cross-selling ringan sesuai kebutuhan
[ ] Salam penutup lengkap BRI dan ucapan terima kasih`,
  },
];

export const INITIAL_SESSIONS: EvaluationSession[] = [
  {
    id: "sess-sinta-teller",
    group: "Hari Ini",
    sidebarLabel: "Video roleplay Teller",
    headerTitle: "Video roleplay Teller",
    createdAt: Date.now() - 1000 * 60 * 35,
    attachmentName: "roleplay_sinta_teller.mp4",
    attachmentDuration: "03:51",
    attachmentKind: "video",
    selectedRole: "Teller",
    userNote: "Tolong cek SLA & salam pembuka",
    evaluation: {
      staffName: "Sinta",
      role: "Teller",
      unitName: "Unit Sukorame",
      duration: "03:51",
      overallStatus: "Perlu Perbaikan",
      summary:
        "Salam pembuka dan layanan tarik tunai sudah sesuai standar BRI dengan durasi 01:02. Namun, penjelasan produk deposito melewati SLA (02:10) serta salam penutup masih terpotong sebelum ucapan terima kasih lengkap.",
      kpis: [
        { label: "SLA Tarik Tunai", value: "01:02", status: "ok" },
        { label: "SLA Deposito", value: "02:10", status: "warning" },
        { label: "Poin Checklist", value: "14/16", status: "neutral" },
      ],
      transcript: [
        {
          timestamp: "00:08",
          speaker: "Sinta (Teller)",
          text: "Selamat pagi Bapak/Ibu, selamat datang di BRI Unit Sukorame. Ada yang bisa saya bantu?",
        },
        {
          timestamp: "00:24",
          speaker: "Nasabah",
          text: "Pagi Mbak, saya mau tarik tunai dua juta lima ratus dan sekalian tanya deposito.",
        },
        {
          timestamp: "00:32",
          speaker: "Sinta (Teller)",
          text: "Baik Pak, boleh saya pinjam buku tabungan, e-KTP asli, dan slip penarikannya?",
        },
        {
          timestamp: "01:12",
          speaker: "Sinta (Teller)",
          text: "Baik, transaksi tarik tunai Rp2.500.000 sudah selesai. Untuk deposito tenor 3 bulan...",
        },
        {
          timestamp: "02:45",
          speaker: "Nasabah",
          text: "Oh begitu ya, kalau pencairan sebelum jatuh tempo kena penalti tidak?",
        },
        {
          timestamp: "02:51",
          speaker: "Sinta (Teller)",
          text: "Betul Pak, ada ketentuan biaya penalti dan penyesuaian bunga sesuai tenor berjalan.",
        },
        {
          timestamp: "03:13",
          speaker: "Sinta (Teller)",
          text: "Silakan ditunggu ya, Pak. Terima kasih.",
          flagged: true,
        },
      ],
      checklist: [
        {
          item: "Salam pembuka sesuai waktu dan menyebut nama unit BRI",
          passed: true,
          timestamp: "00:08",
        },
        {
          item: "Kontak mata, senyum, dan sikap tangan terbuka",
          passed: true,
          timestamp: "00:08",
        },
        {
          item: "Verifikasi buku tabungan dan e-KTP asli nasabah",
          passed: true,
          timestamp: "00:32",
        },
        {
          item: "Menyebutkan nominal tarik tunai dengan jelas",
          passed: true,
          timestamp: "01:12",
        },
        {
          item: "Durasi tarik tunai di bawah SLA 01:30",
          passed: true,
          timestamp: "01:12",
        },
        {
          item: "Konfirmasi ulang nominal & jangka waktu deposito sebelum cetak bilyet",
          passed: false,
          timestamp: "02:51",
          note: "Perlu ringkasan nominal dan tenor agar nasabah yakin sebelum proses.",
        },
        {
          item: "Salam penutup lengkap & penawaran bantuan tambahan",
          passed: false,
          timestamp: "03:13",
          note: "Langsung menutup sesi tanpa menanyakan bantuan lain dan ucapan terima kasih atas kepercayaan ke BRI.",
        },
      ],
      visualNotes:
        "Kontak mata, senyum, dan posisi tangan terbuka saat menerima buku tabungan terjaga baik sepanjang sesi. Sikap duduk tegak dan rapi sesuai standar seragam layanan BRI.",
      fullExplanation:
        "Secara keseluruhan performa Sinta sudah baik pada tahap pembukaan dan verifikasi identitas. Perbaikan difokuskan pada ringkasan informasi suku bunga deposito agar tetap di bawah 02:00 serta penutupan layanan yang lebih terstruktur dengan menanyakan kebutuhan tambahan sebelum mengucapkan terima kasih lengkap BRI.",
    },
    followUps: [
      {
        id: "fu-1",
        sender: "user",
        text: "Di menit berapa salam penutupnya kurang?",
        createdAt: Date.now() - 1000 * 60 * 30,
      },
      {
        id: "fu-2",
        sender: "assistant",
        text: "Pada menit [03:13], Sinta langsung menutup percakapan setelah menyerahkan bukti transaksi tanpa menanyakan apakah ada bantuan lain yang dibutuhkan serta tidak mengucapkan terima kasih atas kepercayaan nasabah kepada BRI.",
        createdAt: Date.now() - 1000 * 60 * 29,
      },
    ],
  },
  {
    id: "sess-raka-cs",
    group: "Hari Ini",
    sidebarLabel: "Video roleplay CS",
    headerTitle: "Video roleplay CS",
    createdAt: Date.now() - 1000 * 60 * 120,
    attachmentName: "roleplay_raka_cs.mp4",
    attachmentDuration: "04:18",
    attachmentKind: "video",
    selectedRole: "CS",
    userNote: "Cek alur edukasi produk BRImo dan verifikasi e-KTP",
    evaluation: {
      staffName: "Raka",
      role: "CS",
      unitName: "Unit Kota",
      duration: "04:18",
      overallStatus: "Sesuai Standar",
      summary:
        "Raka menjalankan alur pelayanan Customer Service dengan runtut dan ramah. Verifikasi identitas, edukasi fitur BRImo, dan konfirmasi pemahaman nasabah diselesaikan dalam waktu yang ideal.",
      kpis: [
        { label: "SLA Layanan CS", value: "02:44", status: "ok" },
        { label: "Salam & Gestur", value: "Lengkap", status: "ok" },
        { label: "Poin Checklist", value: "10/10", status: "ok" },
      ],
      transcript: [
        {
          timestamp: "00:06",
          speaker: "Raka (CS)",
          text: "Selamat siang Bapak, selamat datang di BRI Unit Kota. Silakan duduk, saya Raka. Ada yang bisa saya bantu?",
        },
        {
          timestamp: "01:05",
          speaker: "Raka (CS)",
          text: "Terima kasih atas e-KTP-nya Pak. Untuk aktivasi BRImo, saya pastikan nomor handphone dan email yang terdaftar masih aktif.",
        },
        {
          timestamp: "03:58",
          speaker: "Raka (CS)",
          text: "Apakah masih ada hal lain yang bisa saya bantu Pak? Terima kasih atas kepercayaan Bapak kepada BRI.",
        },
      ],
      checklist: [
        { item: "Salam pembuka sesuai waktu dan memperkenalkan diri", passed: true, timestamp: "00:06" },
        { item: "Mempersilakan duduk dengan gestur tangan terbuka", passed: true, timestamp: "00:06" },
        { item: "Verifikasi dokumen asli nasabah", passed: true, timestamp: "01:05" },
        { item: "Menjelaskan fitur dan keamanan BRImo dengan jelas", passed: true, timestamp: "02:12" },
        { item: "Salam penutup lengkap & penawaran bantuan tambahan", passed: true, timestamp: "03:58" },
      ],
      visualNotes:
        "Gestur menyambut hangat, ekspresi tenang saat nasabah bertanya soal OTP, dan postur tetap menghadap nasabah saat melakukan pencatatan di layar.",
      fullExplanation:
        "Performa Raka sudah memenuhi standar layanan CS BRI dan dapat dijadikan contoh praktik baik bagi staf baru di unit kerja. Pertahankan kejelasan intonasi saat menjelaskan keamanan akun digital.",
    },
    followUps: [],
  },
  {
    id: "sess-dewi-mantri",
    group: "Hari Ini",
    sidebarLabel: "Video roleplay Mantri",
    headerTitle: "Video roleplay Mantri",
    createdAt: Date.now() - 1000 * 60 * 240,
    attachmentName: "roleplay_dewi_mantri.m4a",
    attachmentDuration: "05:06",
    attachmentKind: "audio",
    selectedRole: "Mantri",
    userNote: "Evaluasi penggalian profil usaha KUR mikro",
    evaluation: {
      staffName: "Dewi",
      role: "Mantri",
      unitName: "Unit Mijen",
      duration: "05:06",
      overallStatus: "Sesuai Standar",
      summary:
        "Penggalian profil usaha, arus kas bulanan, dan penjelasan simulasi angsuran KUR mikro disampaikan secara transparan dan mudah dipahami nasabah.",
      kpis: [
        { label: "SLA Konsultasi", value: "01:55", status: "ok" },
        { label: "Edukasi Risiko", value: "Sesuai", status: "ok" },
        { label: "Poin Checklist", value: "9/10", status: "neutral" },
      ],
      transcript: [
        {
          timestamp: "00:10",
          speaker: "Dewi (Mantri)",
          text: "Selamat pagi Ibu, terima kasih sudah meluangkan waktu berdiskusi terkait pengembangan usaha warungnya.",
        },
        {
          timestamp: "02:30",
          speaker: "Dewi (Mantri)",
          text: "Berdasarkan omzet harian yang Ibu sebutkan, kita bisa simulasikan angsuran yang nyaman di bawah kemampuan bayar bulanan.",
        },
      ],
      checklist: [
        { item: "Salam pembuka hangat dan membangun kedekatan usaha", passed: true, timestamp: "00:10" },
        { item: "Pertanyaan terbuka terkait arus kas & siklus stok", passed: true, timestamp: "01:18" },
        { item: "Transparansi suku bunga, tenor, dan simulasi angsuran", passed: true, timestamp: "02:30" },
        { item: "Menyebutkan jadwal kunjungan survei secara pasti", passed: false, timestamp: "04:40", note: "Sebaiknya langsung sepakati rentang jam kunjungan survei." },
      ],
      visualNotes:
        "Penilaian visual & gestur dilewati karena evaluasi dilakukan menggunakan rekaman audio (Mode Cepat).",
      fullExplanation:
        "Dewi menunjukkan empati dan penguasaan produk KUR yang kuat. Untuk penyempurnaan, akhiri sesi konsultasi dengan kesepakatan waktu survei yang spesifik agar tindak lanjut lebih terukur.",
    },
    followUps: [],
  },
  {
    id: "sess-bagus-teller",
    group: "Kemarin",
    sidebarLabel: "Video roleplay Teller",
    headerTitle: "Video roleplay Teller",
    createdAt: Date.now() - 86400000 - 1000 * 60 * 40,
    attachmentName: "roleplay_bagus_tugu.mp4",
    attachmentDuration: "03:12",
    attachmentKind: "video",
    selectedRole: "Teller",
    userNote: "Cek ketepatan penyebutan nominal setor tunai",
    evaluation: {
      staffName: "Bagus",
      role: "Teller",
      unitName: "Unit Tugu",
      duration: "03:12",
      overallStatus: "Perlu Perbaikan",
      summary:
        "Penghitungan uang di depan nasabah sudah akurat dan cepat, namun Bagus sempat melewatkan konfirmasi nama pemilik rekening sebelum validasi slip setoran.",
      kpis: [
        { label: "SLA Setor Tunai", value: "01:28", status: "ok" },
        { label: "Konfirmasi Nama", value: "Terlewat", status: "warning" },
        { label: "Poin Checklist", value: "12/15", status: "neutral" },
      ],
      transcript: [
        {
          timestamp: "00:11",
          speaker: "Bagus (Teller)",
          text: "Selamat pagi Pak, silakan slip setorannya. Saya hitung dulu uangnya di mesin ya.",
        },
        {
          timestamp: "01:40",
          speaker: "Bagus (Teller)",
          text: "Totalnya lima juta rupiah pas. Sudah saya validasi ya Pak.",
          flagged: true,
        },
      ],
      checklist: [
        { item: "Menghitung uang di depan nasabah dengan terlihat jelas", passed: true, timestamp: "00:25" },
        { item: "Menyebutkan nominal dalam bahasa jelas", passed: true, timestamp: "01:40" },
        { item: "Konfirmasi ulang nama pemilik rekening tujuan", passed: false, timestamp: "01:40", note: "Harus dibacakan sebelum tombol validasi ditekan." },
      ],
      visualNotes:
        "Kerapian meja dan arah pandang saat menghitung uang sudah baik. Senyum di awal layanan perlu dipertahankan hingga akhir transaksi.",
      fullExplanation:
        "Kecepatan transaksi sudah sesuai SLA. Fokus perbaikan ada pada disiplin membacakan nama penerima di rekening tujuan untuk mencegah risiko salah setor.",
    },
    followUps: [],
  },
  {
    id: "sess-hendra-satpam",
    group: "Kemarin",
    sidebarLabel: "Video roleplay Satpam CS",
    headerTitle: "Video roleplay Satpam CS",
    createdAt: Date.now() - 86400000 - 1000 * 60 * 180,
    attachmentName: "roleplay_hendra_satpam.mp4",
    attachmentDuration: "02:05",
    attachmentKind: "video",
    selectedRole: "Satpam",
    userNote: "Evaluasi greeting pintu masuk & arah antrean",
    evaluation: {
      staffName: "Hendra",
      role: "Satpam",
      unitName: "Unit Sukorame",
      duration: "02:05",
      overallStatus: "Sesuai Standar",
      summary:
        "Hendra sigap membukakan pintu, menyambut dengan salam ramah, dan membantu nasabah lansia mengambil nomor antrean tanpa kebingungan.",
      kpis: [
        { label: "Respon Salam", value: "00:03", status: "ok" },
        { label: "Arah Antrean", value: "Jelas", status: "ok" },
        { label: "Poin Checklist", value: "8/8", status: "ok" },
      ],
      transcript: [
        {
          timestamp: "00:03",
          speaker: "Hendra (Satpam)",
          text: "Selamat pagi Ibu, selamat datang di BRI Unit Sukorame. Ada keperluan ke CS atau Teller, Bu?",
        },
        {
          timestamp: "01:55",
          speaker: "Hendra (Satpam)",
          text: "Terima kasih atas kunjungan Ibu di BRI. Hati-hati di jalan ya, Bu.",
        },
      ],
      checklist: [
        { item: "Membukakan pintu dan mengucapkan salam maksimal 5 detik", passed: true, timestamp: "00:03" },
        { item: "Mengarahkan ke antrean sesuai kebutuhan nasabah", passed: true, timestamp: "00:18" },
        { item: "Salam penutup ramah saat nasabah meninggalkan banking hall", passed: true, timestamp: "01:55" },
      ],
      visualNotes:
        "Sikap siap siaga namun tetap hangat, seragam rapi, dan gestur membimbing nasabah ke kursi tunggu sangat sopan.",
      fullExplanation:
        "Layanan garda depan oleh Hendra sudah sangat baik dan mencerminkan keramahan standar BRI.",
    },
    followUps: [],
  },
];
