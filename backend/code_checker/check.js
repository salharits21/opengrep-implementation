const { execSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const os = require('os');
const yaml = require('js-yaml');

// Peta untuk memberi bobot pada severity
const SEVERITY_ORDER = { "INFO": 1, "WARNING": 2, "ERROR": 3 };
const CONFIG_FILE_NAME = '.secdev.yml'; // Nanti akan dicari di root proyek

/**
 * Membaca file .secdev.yml dari direktori root proyek.
 */
function loadConfig() {
    // Asumsi skrip ini ada di 'backend/code_checker', jadi root proyek adalah dua tingkat di atas
    const configPath = path.join(__dirname, CONFIG_FILE_NAME);
    const defaultConfig = {
        rules_repo: "",
        rules_path: "p/default",
        min_severity: "INFO",
        exclude: [],
    };

    if (fs.existsSync(configPath)) {
        try {
            const userConfig = yaml.load(fs.readFileSync(configPath, 'utf8'));
            // Gabungkan default config dengan user config
            return { ...defaultConfig, ...userConfig };
        } catch (e) {
            console.error(`❌ Error mem-parsing ${CONFIG_FILE_NAME}:`, e);
            process.exit(1);
        }
    } else {
        console.log(`ℹ️ File ${CONFIG_FILE_NAME} tidak ditemukan, menggunakan konfigurasi default.`);
        return defaultConfig;
    }
}

/**
 * Mengelola cache lokal dari repositori aturan (clone atau pull).
 * @param {string} repoUrl URL repositori Git.
 * @returns {string} Path ke direktori cache lokal.
 */
function syncRulesRepo(repoUrl) {
    try {
        const homeDir = os.homedir();
        const repoName = path.basename(repoUrl, '.git');
        const cachePath = path.join(homeDir, ".secdev", "rules", repoName);

        if (!fs.existsSync(cachePath)) {
            console.log(`📥 Mengunduh aturan dari ${repoUrl}...`);
            fs.mkdirSync(path.dirname(cachePath), { recursive: true });
            execSync(`git clone --depth 1 ${repoUrl} "${cachePath}"`, { stdio: 'pipe' });
        } else {
            console.log("🔄 Memperbarui aturan dari repositori remote...");
            execSync(`git -C "${cachePath}" pull`, { stdio: 'pipe' });
        }
        return cachePath;
    } catch (error) {
        console.error(`❌ Gagal menyinkronkan repo:`, error.stderr.toString());
        process.exit(1);
    }
}

/**
 * Mendapatkan daftar file yang ada di staging area Git.
 * @returns {string[]} Array dari path file.
 */
function getStagedFiles() {
    try {
        const output = execSync('git diff --cached --name-only --diff-filter=ACM', { encoding: 'utf8' });
        return output.trim().split('\n').filter(Boolean); // filter(Boolean) untuk menghapus baris kosong
    } catch (error) {
        console.error("❌ Gagal mendapatkan staged files. Apakah Anda berada di dalam repositori Git?", error.stderr);
        return [];
    }
}

/**
 * Mencetak laporan isu yang ditemukan dengan format rapi.
 * @param {object[]} results Array dari isu yang ditemukan.
 */
function printResults(results) {
    console.log("\n------------------------------------------------------");
    console.log(`🛑 DITEMUKAN ${results.length} MASALAH YANG MEMBLOKIR.`);
    console.log("------------------------------------------------------");
    results.forEach((r, i) => {
        const { extra, path: filePath, start } = r;
        console.log(`\n# Isu ${i + 1}: [${extra.severity}] ${extra.message}`);
        console.log(`  -> File: ${filePath}:${start.line}`);
    });
    console.log("\n------------------------------------------------------");
}

/**
 * Fungsi utama yang diekspor untuk menjalankan seluruh alur kerja pengecekan.
 * @returns {Promise<{success: boolean, issues: object[]}>} Hasil pengecekan.
 */
async function runCheck() {
    const config = loadConfig();
    let finalRulesPath = config.rules_path;

    if (config.rules_repo) {
        finalRulesPath = syncRulesRepo(config.rules_repo);
    }
    
    console.log(`🚀 Memulai pemeriksaan kode (Aturan dari: ${finalRulesPath}, Min Severity: ${config.min_severity})`);

    // NOTE: Karena ini akan dipanggil dari backend, mungkin Anda tidak memeriksa "staged files",
    // tapi direktori tertentu. Untuk saat ini, kita tetap gunakan staged files.
    const filesToScan = getStagedFiles();
    if (filesToScan.length === 0) {
        console.log("✅ Tidak ada file yang perlu diperiksa.");
        return { success: true, issues: [] };
    }

    const command = [
        "semgrep",
        `--config="${finalRulesPath}"`,
        "--error",
        "--json",
        ...config.exclude.map(p => `--exclude="${p}"`),
        ...filesToScan
    ].join(' ');

    let issues = [];
    try {
        // Jika tidak ada temuan, execSync akan berhasil dan tidak melempar error.
        execSync(command, { encoding: 'utf8' });
    } catch (error) {
        // Semgrep melempar error (exit code != 0) jika menemukan isu.
        // Output JSON ada di stdout dari error tersebut.
        try {
            const outputData = JSON.parse(error.stdout);
            issues = outputData.results || [];
        } catch (jsonError) {
            console.error("❌ Gagal mem-parsing output JSON dari Semgrep. Ini adalah pesan error sebenarnya:");
            console.error("================== Pesan Error Mentah dari Semgrep ==================");
            console.error(error.stdout); // Output mentah
            console.error(error.stderr); // Error dari Semgrep
            console.error("=====================================================================");
            return { success: false, issues: [] };
        }
    }

    const minSeverityLevel = SEVERITY_ORDER[config.min_severity.toUpperCase()] || 0;
    const blockableIssues = issues.filter(
        issue => (SEVERITY_ORDER[issue.extra.severity] || 0) >= minSeverityLevel
    );

    if (blockableIssues.length > 0) {
        printResults(blockableIssues);
        return { success: false, issues: blockableIssues };
    }

    console.log("✅ Pemeriksaan selesai. Tidak ada masalah yang memblokir ditemukan.");
    return { success: true, issues: [] };
}

// Ekspor fungsi utama agar bisa di-require() dari file lain (misal: route Express)
module.exports = { runCheck };