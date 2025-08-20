// scanner.js
import fs from "fs";
import path from "path";

const RULES = {
  id: "insecure-deserialization",
  message:
    "Insecure deserialization library detected. Avoid using pickle, dill, shelve, or yaml.load with untrusted data.",
  severity: "ERROR",
  patterns: [
    /\b(pickle|_pickle|cPickle|dill|shelve)\.(load|loads|dump|dumps)\s*\(/,
    /\byaml\.load\s*\(/
  ]
};

// Rekursif ambil semua file python
function getPythonFiles(dir) {
  let results = [];
  const list = fs.readdirSync(dir);

  list.forEach((file) => {
    const filePath = path.join(dir, file);
    const stat = fs.statSync(filePath);

    if (stat && stat.isDirectory()) {
      results = results.concat(getPythonFiles(filePath));
    } else if (file.endsWith(".py")) {
      results.push(filePath);
    }
  });

  return results;
}

// Scan isi file berdasarkan RULES
function scanFile(filePath) {
  const content = fs.readFileSync(filePath, "utf-8").split("\n");
  const findings = [];

  let insideFlaskRoute = false;

  content.forEach((line, idx) => {
    // Cek apakah masuk ke route Flask
    if (line.trim().startsWith("@app.route")) {
      insideFlaskRoute = true;
    }

    // Jika ada def baru, keluar dari route context
    if (line.trim().startsWith("def ") && !line.includes("@app.route")) {
      insideFlaskRoute = false;
    }

    // Cari pola insecure
    for (const regex of RULES.patterns) {
      if (regex.test(line)) {
        findings.push({
          file: filePath,
          line: idx + 1,
          ruleId: RULES.id,
          message: RULES.message,
          severity: RULES.severity,
          code: line.trim(),
          inFlaskRoute: insideFlaskRoute
        });
      }
    }
  });

  return findings;
}


// Main
function main() {
  const targetPath = process.argv[2] || ".";
  const stat = fs.statSync(targetPath);

  let files = [];

  if (stat.isDirectory()) {
    files = getPythonFiles(targetPath);
  } else if (stat.isFile() && targetPath.endsWith(".py")) {
    files = [targetPath];
  } else {
    console.error("❌ Path bukan direktori atau file Python.");
    process.exit(1);
  }

  let allFindings = [];

  files.forEach((file) => {
    const findings = scanFile(file);
    allFindings = allFindings.concat(findings);
  });

  if (allFindings.length === 0) {
    console.log("✅ Tidak ada masalah ditemukan.");
  } else {
    console.log("🚨 Masalah ditemukan:");
    allFindings.forEach((f) => {
      console.log(
        `\nFile: ${f.file}\nLine: ${f.line}\nRule: ${f.ruleId}\nSeverity: ${f.severity}\nMessage: ${f.message}\nCode: ${f.code}\nDalam Flask Route: ${f.inFlaskRoute}`
      );
    });
  }
}

main();
