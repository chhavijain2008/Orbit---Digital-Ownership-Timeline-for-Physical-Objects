// Off-chain storage: one JSON database plus a private folder for documents (atomic writes, single process).
import fs from 'node:fs';
import path from 'node:path';

export function createStore(dir) {
  const dbFile = path.join(dir, 'passports.json');
  const fileDir = path.join(dir, 'files');
  fs.mkdirSync(fileDir, { recursive: true, mode: 0o700 });
  // A corrupt database must stop the server, never be silently replaced with an empty one.
  const db = fs.existsSync(dbFile) ? JSON.parse(fs.readFileSync(dbFile, 'utf8')) : { passports: {} };
  return {
    db,
    save() {
      fs.writeFileSync(`${dbFile}.tmp`, JSON.stringify(db, null, 2), { mode: 0o600 });
      fs.renameSync(`${dbFile}.tmp`, dbFile);
    },
    filePath: (fileId) => path.join(fileDir, path.basename(fileId)),
    readFile(fileId) {
      try { return fs.readFileSync(this.filePath(fileId)); } catch { return null; }
    },
    writeFile(fileId, buf) { fs.writeFileSync(this.filePath(fileId), buf, { mode: 0o600 }); },
  };
}
