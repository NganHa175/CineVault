// One-time helper script: migrates existing files from UPLOAD_DIR/{images,videos} into S3 bucket
// Run with: npx tsx src/scripts/migrateLocalToS3.ts [--delete-local]
import fsp from "node:fs/promises";
import path from "node:path";
import { IMAGES_DIR, UPLOADS_ROOT, VIDEOS_DIR } from "../middlewares/upload";
import { StorageService } from "../services/StorageService";

const deleteLocal = process.argv.includes("--delete-local");

async function migrateFolder(localDir: string, s3Prefix: string) {
  let entries: string[];
  try {
    entries = await fsp.readdir(localDir);
  } catch {
    return;
  }

  for (const name of entries) {
    const fullPath = path.join(localDir, name);
    const stat = await fsp.stat(fullPath);
    if (!stat.isFile()) continue;

    const key = `${s3Prefix}/${name}`;
    const alreadyExists = await StorageService.objectExists(key);
    if (!alreadyExists) {
      const sizeMB = (stat.size / (1024 * 1024)).toFixed(2);
      console.log(`Uploading ${key} (${sizeMB} MB) to S3...`);
      const t0 = Date.now();
      await StorageService.uploadFile(fullPath, key);
      const sec = ((Date.now() - t0) / 1000).toFixed(1);
      console.log(`  Uploaded ${key} in ${sec}s`);
    } else {
      console.log(`Skipping ${key} (already in S3)`);
    }

    if (deleteLocal) {
      await fsp.rm(fullPath, { force: true });
      console.log(`  Removed local duplicate: ${fullPath}`);
    }
  }
}

async function main() {
  if (!StorageService.isS3Enabled()) {
    throw new Error('Set STORAGE_DRIVER="s3" in backend/.env before migrating.');
  }
  await StorageService.ensureBucket();
  await migrateFolder(IMAGES_DIR, "images");
  await migrateFolder(VIDEOS_DIR, "videos");

  const tmpDir = path.join(UPLOADS_ROOT, "tmp");
  await fsp.rm(tmpDir, { recursive: true, force: true }).catch(() => undefined);
  await fsp.mkdir(tmpDir, { recursive: true });
  console.log("Migration complete!");
}

main().catch((err) => {
  console.error("Migration failed:", err);
  process.exit(1);
});
