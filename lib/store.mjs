// Append-only event log (one JSON object per line) plus atomic JSON files for finished minutes.
// A crash can only cut the last line short; that line is dropped on load and reported, nothing before it is lost.
import fs from "node:fs";
import path from "node:path";

export function createLog(file) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const events = [];
  let dropped = 0;
  if (fs.existsSync(file)) {
    const raw = fs.readFileSync(file, "utf8"), lines = raw.split("\n");
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (!line.trim()) continue;
      try { events.push(JSON.parse(line)); } catch { dropped++; }
    }
    // a torn tail (no newline after it) is cut off so the next append starts on a clean line
    if (raw.length && !raw.endsWith("\n")) {
      fs.truncateSync(file, Buffer.byteLength(raw.slice(0, raw.lastIndexOf("\n") + 1)));
    }
  }
  const fd = fs.openSync(file, "a");
  function append(ev) {
    const line = JSON.stringify(ev) + "\n";
    fs.writeSync(fd, line); fs.fsyncSync(fd);
    events.push(ev);
    return ev;
  }
  return { events, append, dropped, close: () => fs.closeSync(fd), file };
}

export function writeJsonAtomic(file, obj) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  const fd = fs.openSync(tmp, "w");
  fs.writeSync(fd, JSON.stringify(obj, null, 1)); fs.fsyncSync(fd); fs.closeSync(fd);
  fs.renameSync(tmp, file);
}
export function readJson(file, fallback = null) {
  try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch { return fallback; }
}
