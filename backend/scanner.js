const { exec } = require("child_process");
const path = require("path");

const opengrepPath = path.join("opengrep"); // pastikan file executable ada di sini
const targetFile = path.join("testfile.py");
const rulesDir = path.join("rules"); // sesuaikan jika punya aturan khusus

exec(
  `opengrep scan -f "${rulesDir}" "${targetFile}" --json`,
  (error, stdout, stderr) => {
    if (error) {
      console.error(`Error: ${error.message}`);
      return;
    }
    if (stderr) {
      console.error(`Stderr: ${stderr}`);
      // lanjutkan walau ada peringatan
    }

    try {
      const result = JSON.parse(stdout);
      console.log("Hasil Scan:", JSON.stringify(result, null, 2));
    } catch (e) {
      console.error("Gagal parsing output JSON:", e);
      console.log("Output mentah:", stdout);
    }
  }
);
