// app.js
const express = require("express");
const path = require("path");
const fs = require("fs");
const { exec } = require("child_process");
const os = require("os");

const app = express();
app.use(express.json({ limit: "5mb" }));

/**
 * Konfigurasi default
 * - Ubah sesuai environment kamu.
 */
const DEFAULT_RULES_DIR = path.resolve(__dirname, "rules");   // folder rules default
const OPENGREP_BIN = process.env.OPENGREP_BIN || "opengrep";  // pastikan opengrep ada di PATH

/**
 * Util: Jalankan opengrep untuk satu file dan parse hasil JSON.
 */
function scanWithOpenGrep({ filePath, rulesDir }) {
  return new Promise((resolve) => {
    const cmd = `${OPENGREP_BIN} scan -f "${rulesDir}" "${filePath}" --json`;
    exec(cmd, { maxBuffer: 1024 * 1024 * 50 }, (error, stdout, stderr) => {
      // Kita tidak fail-fast: kumpulkan error per-file agar file lain tetap jalan
      if (error) {
        return resolve({
          ok: false,
          filePath,
          error: `exec error: ${error.message}`,
          stderr: stderr || "",
        });
      }
      try {
        const json = JSON.parse(stdout);
        resolve({ ok: true, filePath, json, stderr: stderr || "" });
      } catch (e) {
        resolve({
          ok: false,
          filePath,
          error: `JSON parse error: ${e.message}`,
          stdout: stdout.slice(0, 2000), // batasi untuk keamanan/log
          stderr: stderr || "",
        });
      }
    });
  });
}

/**
 * Util: Dapatkan list file rekursif (dengan filter ekstensi opsional).
 */
async function listFilesRecursive(root, { exts = null, followSymlinks = false } = {}) {
  const results = [];
  async function walk(current) {
    let stat;
    try {
      stat = await fs.promises.lstat(current);
    } catch {
      return;
    }
    if (!followSymlinks && stat.isSymbolicLink()) return;

    if (stat.isDirectory()) {
      const entries = await fs.promises.readdir(current);
      await Promise.all(entries.map((name) => walk(path.join(current, name))));
    } else if (stat.isFile()) {
      if (!exts) {
        results.push(current);
      } else {
        const ext = path.extname(current).toLowerCase();
        if (exts.includes(ext)) results.push(current);
      }
    }
  }
  await walk(root);
  return results;
}

/**
 * Util: Pool sederhana untuk batasi paralelisme proses opengrep.
 */
async function runWithConcurrency(items, workerFn, concurrency = 4) {
  const queue = [...items];
  const running = new Set();
  const results = [];

  async function spawn() {
    while (queue.length > 0 && running.size < concurrency) {
      const item = queue.shift();
      const p = Promise.resolve().then(() => workerFn(item));
      running.add(p);
      p.then((res) => {
        running.delete(p);
        results.push(res);
      }).catch((err) => {
        running.delete(p);
        results.push({ ok: false, error: err?.message || String(err) });
      });
    }
    if (queue.length === 0 && running.size === 0) {
      return results;
    }
    // tunggu salah satu selesai lalu lanjut
    await Promise.race(Array.from(running));
    return spawn();
  }

  return spawn();
}

/**
 * POST /scan
 * Body JSON:
 * {
 *   "targetPath": "C:/project" | "/home/user/file.py",
 *   "rulesDir": "/path/ke/rules" (opsional, default DEFAULT_RULES_DIR),
 *   "extensions": [".py",".js",".ts", ...] (opsional),
 *   "maxParallel": 4 (opsional)
 * }
 */
app.post("/scan", async (req, res) => {
  try {
    const {
      targetPath,
      rulesDir = DEFAULT_RULES_DIR,
      extensions,
      maxParallel = Math.max(2, Math.min(os.cpus().length, 6)),
    } = req.body || {};

    if (!targetPath || typeof targetPath !== "string") {
      return res.status(400).json({
        error: "targetPath harus diisi (string absolute/relative path).",
      });
    }

    const resolvedTarget = path.resolve(targetPath);
    const resolvedRules = path.resolve(rulesDir);

    // Validasi rulesDir
    const rulesStat = await fs.promises.stat(resolvedRules).catch(() => null);
    if (!rulesStat || !rulesStat.isDirectory()) {
      return res.status(400).json({
        error: `rulesDir tidak valid atau tidak ditemukan: ${resolvedRules}`,
      });
    }

    // Cek target: file atau folder
    const st = await fs.promises.stat(resolvedTarget).catch(() => null);
    if (!st) {
      return res.status(404).json({ error: `Path tidak ditemukan: ${resolvedTarget}` });
    }

    let filesToScan = [];
    if (st.isDirectory()) {
      // Folder → kumpulkan file rekursif
      // Jika extensions tidak diberikan, gunakan default code-ext umum
      const defaultExts = [
        ".js", ".jsx", ".ts", ".tsx",
        ".py", ".rb", ".php",
        ".java", ".kt", ".go",
        ".c", ".cpp", ".h", ".hpp",
        ".cs", ".rs",
        ".yml", ".yaml", ".json"
      ];
      const exts = Array.isArray(extensions) && extensions.length > 0
        ? extensions.map((e) => e.toLowerCase())
        : defaultExts;

      filesToScan = await listFilesRecursive(resolvedTarget, { exts });
    } else if (st.isFile()) {
      filesToScan = [resolvedTarget];
    } else {
      return res.status(400).json({ error: "Path bukan file atau folder." });
    }

    if (filesToScan.length === 0) {
      return res.status(200).json({
        version: "aggregate",
        results: [],
        errors: [],
        paths: { scanned: [], skipped_rules: [] },
        note: "Tidak ada file yang cocok dengan filter ekstensi.",
      });
    }

    // Jalankan opengrep dengan batas paralel
    const scanResults = await runWithConcurrency(
      filesToScan,
      (file) => scanWithOpenGrep({ filePath: file, rulesDir: resolvedRules }),
      maxParallel
    );

    // Gabungkan output seperti contoh_output.json
    // (versi diambil dari hasil pertama yang sukses; jika tidak ada, pakai 'aggregate')
    const firstOk = scanResults.find((r) => r.ok && r.json?.version);
    const version = firstOk?.json?.version || "aggregate";

    const aggregated = {
      version,
      results: [],
      errors: [],
      paths: { scanned: [], skipped_rules: [] },
      interfile_languages_used: [],
    };

    for (const r of scanResults) {
      if (r.ok) {
        const j = r.json;
        if (Array.isArray(j.results)) aggregated.results.push(...j.results);
        if (j.errors && Array.isArray(j.errors)) aggregated.errors.push(...j.errors);
        if (j.paths?.scanned && Array.isArray(j.paths.scanned))
          aggregated.paths.scanned.push(...j.paths.scanned);
        else
          aggregated.paths.scanned.push(path.relative(process.cwd(), r.filePath));
        // optional fields
        if (Array.isArray(j.interfile_languages_used)) {
          aggregated.interfile_languages_used.push(...j.interfile_languages_used);
        }
        if (Array.isArray(j.skipped_rules)) {
          aggregated.skipped_rules = (aggregated.skipped_rules || []).concat(j.skipped_rules);
        }
      } else {
        aggregated.errors.push({
          path: path.relative(process.cwd(), r.filePath),
          message: r.error || "Unknown scan error",
          stderr: r.stderr || undefined,
        });
        aggregated.paths.scanned.push(path.relative(process.cwd(), r.filePath));
      }
    }

    // De-duplicate beberapa array
    aggregated.paths.scanned = Array.from(new Set(aggregated.paths.scanned));
    aggregated.interfile_languages_used = Array.from(new Set(aggregated.interfile_languages_used));

    return res.status(200).json(aggregated);
  } catch (e) {
    return res.status(500).json({ error: e?.message || "Internal Server Error" });
  }
});

/**
 * Healthcheck sederhana
 */
app.get("/health", (_req, res) => {
  res.json({ status: "ok" });
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`OpenGrep Scanner API listening on http://localhost:${PORT}`);
});
