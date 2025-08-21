const { exec } = require("child_process");
const path = require("path");
const fs = require("fs");

// --- Konfigurasi ---
const opengrepPath = "opengrep"; // Pastikan opengrep ada di PATH atau ganti dengan path lengkap
const targetDir = "badcode"; // Folder yang akan di-scan
const rulesDir = "rules"; // Direktori aturan opengrep
const allowedExtensions = new Set([".py", ".js"]); // Ekstensi file yang akan di-scan

// --- Logika Utama ---
// 1. Baca semua file dalam direktori target
fs.readdir(targetDir, (err, files) => {
  if (err) {
    console.error(`Gagal membaca direktori '${targetDir}': ${err.message}`);
    return;
  }

  console.log(`Ditemukan ${files.length} item di '${targetDir}'. Memulai pemindaian...`);

  // 2. Loop melalui setiap file
  files.forEach((file) => {
    const fileExtension = path.extname(file).toLowerCase();

    // 3. Periksa apakah ekstensinya diizinkan
    if (allowedExtensions.has(fileExtension)) {
      const targetFile = path.join(targetDir, file);
      //console.log(`\n--- Memindai: ${targetFile} ---`);

      // 4. Buat dan jalankan command opengrep untuk file ini
      const command = `${opengrepPath} scan -f "${rulesDir}" "${targetFile}" --json`;
      
      exec(command, (error, stdout, stderr) => {
        if (error) {
          // Hanya menampilkan pesan error, tidak menghentikan script
          console.error(`Error saat memindai ${targetFile}: ${error.message}`);
          return;
        }

        if (stderr) {
          console.warn(`Stderr dari ${targetFile}: ${stderr}`);
          // Lanjutkan proses meskipun ada peringatan
        }

        // Coba parsing output, bahkan jika kosong
        try {
          // Jika stdout kosong, itu berarti tidak ada temuan.
          if (!stdout.trim()) {
            console.log(`Hasil Scan untuk ${targetFile}: Tidak ada kerentanan ditemukan.`);
            return;
          }
          const result = JSON.parse(stdout);
          console.log(`Hasil Scan untuk ${targetFile}:`, JSON.stringify(result, null, 2));
        } catch (e) {
          console.error(`Gagal parsing output JSON dari ${targetFile}:`, e);
          console.log(`Output mentah dari ${targetFile}:`, stdout);
        }
      });
    }
  });
});