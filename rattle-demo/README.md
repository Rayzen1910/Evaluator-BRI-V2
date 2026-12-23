# Rattle demo — `add_bounded`

Demonstrasi kecil yang mengikuti Agent Skills `rattle` dan `antt` di
`.agents/skills/`. **Belum terverifikasi compiler**: di mesin ini `rattle`,
`antt`, `bazel`, dan `cargo` tidak tersedia di PATH, jadi tidak ada klaim
bahwa bukti di bawah ini lulus `bazel build`. Nama goal hasil generate
sengaja tidak ditebak (skill `rattle`: nama goal disalin dari output
`.dev`, jangan mengarang).

## Isi folder

| File | Fungsi |
|---|---|
| `BUILD.bazel` | Mendeklarasikan crate `demo` sebagai `rattle_library` dengan dependensi `@rattle//library/std` (pola persis dari skill `rattle`, bagian "A whole crate"). |
| `MODULE.bazel` | Menghubungkan modul `@rattle//` ke clone lokal repository Rattle lewat `local_path_override`, mengikuti `rattle/tests/outside/MODULE.bazel` resmi. Path di dalamnya harus disesuaikan ke lokasi clone Rattle di mesin yang build; file ini **belum** membuat demo bisa di-build apa adanya. |
| `.bazelversion` | Versi Bazel `9.3.1`, disalin dari contoh resmi `tests/outside` sesuai REFERENCE resmi ("Copy `.bazelversion` there"). |
| `src/lib.rt` | Kode Rattle + kontrak. `add_bounded(a, b)` menjumlahkan dua `u32` di bawah. |
| `specs/Lib.antt` | Spesifikasi formal AnTT: `add_bounded_spec`, plus **lemma AnTT independen** `add_bounded_spec_ge_left` — bukan proof obligation Rattle dan tidak dirujuk oleh klausa maupun ruleset mana pun. |
| `proofs/Lib.antt` | Header modul proofs dan baris tactic default `pub ruleset default_tactic = (auto)` (skill: ruleset berisi hanya `auto` sama dengan `pub from .. use auto as default_tactic`). |
| `README.md` | Penjelasan ini. |

Tidak ada file `proofs/Invariants.antt` karena demo ini tidak memiliki
loop; skill hanya mensyaratkan invariant untuk loop.

## Kontrak fungsi

Di `src/lib.rt`:

- **Precondition** — `requires { a + b < 2 ^ 32 }`: jumlah kedua argumen
  muat dalam `u32`. Bentuk `requires { ... }` mengikuti contoh di
  `references/errors.md` skill `rattle`. Di klausa, `u32` terlihat sebagai
  `ℕ` (tabel "How clauses see values" di skill `rattle`), jadi `a + b`
  dan `2 ^ 32` adalah operasi `ℕ` dengan spasi di sekeliling operator.
- **Postcondition** — `ensures { result ≡ specs.add_bounded_spec a b }`:
  hasil sama dengan spesifikasi AnTT. Pola `specs.<nama>` mengikuti
  contoh `small`/`specs.below` di skill `rattle`.
- **`#[total]`** dan baris `#![targets("x86_64-linux")]` mengikuti contoh
  crate utuh di skill `rattle`. Operator `+` pada badan fungsi adalah
  goal pembuktian (tidak diperiksa saat runtime). Precondition di atas
  membuat goal overflow-nya benar secara logika (jumlahnya di bawah
  `2 ^ 32`, batas atas `u32`), tetapi **belum diketahui** apakah tactic
  default `auto` benar-benar menutup goal itu — GUIDE dan REFERENCE resmi
  menyatakan operator `+` selalu menimbulkan proof obligation, dan
  REFERENCE juga menyatakan clause boleh dalam urutan apa pun
  ("in any order"), yang mendukung urutan `requires` lalu `ensures` di
  sini, tetapi dukungan sintaks bukan bukti bahwa taktiknya lulus.

## Kontrak formal (AnTT) dan lemma independen

Di `specs/Lib.antt`:

- Blok impor disalin persis dari skill `rattle` ("paste this whole block
  into each file"), karena file AnTT tidak mengimpor apa pun secara
  default — bahkan `ℕ` dan `≡`.
- `abbrev pub add_bounded_spec : ℕ → ℕ → ℕ` dengan badan
  `add_bounded_spec a b = a + b`. Skill `rattle` mensyaratkan `abbrev pub`
  agar klausa dapat menamainya dan taktik dapat melihat isinya.
- **Lemma independen**: `add_bounded_spec_ge_left` menyatakan
  `a ≤ add_bounded_spec a b` dan dibuktikan dengan taktik `omega` sebagai
  term (`omega` adalah term bukti di posisi bukti, bukan skrip taktik —
  skill `antt`). Lemma ini hanya contoh bukti AnTT tentang spesifikasi;
  ia **bukan** proof obligation yang di-generate Rattle, tidak dipakai
  klausa `add_bounded`, dan tidak terdaftar di `default_tactic`. Karena
  `add_bounded_spec` adalah `abbrev`, ia terbuka di mana-mana menurut
  skill `antt`, sehingga secara pola `omega` melihat jumlah `ℕ` native —
  tetapi ini pun belum dijalankan di compiler mana pun.

Proof obligation utama crate (mis. badan `a + b` memenuhi `ensures` di
bawah `requires`) adalah goal yang di-generate Rattle; ia baru dapat
dijawab setelah menjalankan `.dev` dan menyalin nama goal dari outputnya,
sesuai langkah 2–5 pada skill `rattle`. Di folder ini jawaban per-goal
sengaja tidak ditulis karena nama goal yang di-generate belum diketahui.

## Status dan cara menjalankan kelak (belum siap dijalankan)

Demo ini **belum siap di-build** di mesin ini, dan tidak ada perintah
build yang siap dijalankan pada tahap ini. Prasyarat yang belum
terpenuhi:

1. `bazel` dan toolchain Rattle/AnTT belum terpasang di PATH mesin ini.
2. `MODULE.bazel` sudah dibuat mengikuti contoh resmi
   `rattle/tests/outside/MODULE.bazel` (`bazel_dep(name = "rattle")`
   tanpa versi, lalu `local_path_override`), tetapi nilai `path` di
   dalamnya adalah asumsi layout sibling (`../rattle`) yang harus
   diarahkan ulang ke folder `rattle/` dari clone lokal repository
   Rattle sebelum build apa pun masuk akal.
3. `.bazelversion` (`9.3.1`) disalin dari contoh resmi yang sama,
   sesuai REFERENCE resmi.

Setelah prasyarat itu terpenuhi oleh orang yang memasang compiler,
perintah iterasi menurut GUIDE/REFERENCE resmi adalah menjalankan
target `.dev` crate ini untuk melihat open goal, dan build normal
sebagai verdict (exit 0). Perintah itu sengaja tidak dituliskan
sebagai langkah siap-jalan di sini karena target pastinya dan
keberhasilan taktik `auto` baru diketahui dari output build yang
sebenarnya. `.dev` tidak memberi verdict; verdict ada pada build
normal.
