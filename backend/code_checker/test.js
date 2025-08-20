const { runCheck } = require('./check.js');

// Buat file dummy untuk dites
const fs = require('fs');
const path = require('path');
const projectRoot = path.join(__dirname, '..', '..');
fs.writeFileSync(path.join(projectRoot, 'test-file.js'), 'console.log("hello"); fmt.Println("bad");');

console.log("Menjalankan tes untuk code checker...");

// Simulasikan 'git add'
const { execSync } = require('child_process');
try {
    execSync('git add test-file.js');

    runCheck().then(result => {
        console.log("\n--- Hasil Tes ---");
        console.log("Sukses:", result.success);
        console.log("Jumlah Isu:", result.issues.length);
        console.log("-----------------");

        // Cleanup
        execSync('git reset test-file.js');
        fs.unlinkSync(path.join(projectRoot, 'test-file.js'));
    });

} catch(e) {
    console.error("Pastikan Anda sudah membuat file .secdev.yml di root proyek dan repositori Git sudah diinisialisasi.");
    console.error(e);
}