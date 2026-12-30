// A last-mile write-ahead copy for renderer changes made while the local HTTP service is unavailable.
const fs = require("node:fs");
const path = require("node:path");
const allowed = (key) => key.startsWith("freehand.") || ["folded", "next", "noside"].includes(key);
const object = (value) => value && typeof value === "object" && !Array.isArray(value);
function read(file) {
  try { const data = JSON.parse(fs.readFileSync(file, "utf8")); return object(data) ? data : {}; } catch { return {}; }
}
function write(file, data) {
  const encoded = JSON.stringify(data);
  if (Buffer.byteLength(encoded) > 96_000_000) throw new Error("Draft recovery storage exceeds 96 MB");
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file + ".tmp", encoded, { mode: 0o600 });
  fs.renameSync(file + ".tmp", file);
}
function save(file, changes) {
  const data = read(file);
  for (const [key, value] of Object.entries(changes)) {
    if (!allowed(key) || key.length > 200) throw new Error("Invalid UI preference key");
    data[key] = object(value) ? { ...(object(data[key]) ? data[key] : {}), ...value } : value;
  }
  write(file, data);
}
function ack(file, changes) {
  const data = read(file);
  for (const [key, value] of Object.entries(changes)) {
    if (object(value) && object(data[key])) {
      for (const [part, entry] of Object.entries(value)) {
        if (JSON.stringify(data[key][part]) === JSON.stringify(entry)) delete data[key][part];
      }
      if (!Object.keys(data[key]).length) delete data[key];
    } else if (data[key] === value) delete data[key];
  }
  write(file, data);
}
// Older versions wrote preview URLs alongside the image bytes. Keep the original patch for ack().
function forService(changes) {
  const images = changes["freehand.draftImages"];
  if (!object(images)) return changes;
  const drafts = { ...images };
  for (const [key, list] of Object.entries(images)) {
    if (!Array.isArray(list)) continue;                 // null deletes a draft
    drafts[key] = list.map(image => {
      if (!image?.data || !image.url) return image;
      const { url, ...stored } = image;
      return stored;
    });
  }
  return { ...changes, "freehand.draftImages": drafts };
}
function preserve(file, changes) {
  const backup = path.join(path.dirname(file), `draft-recovery-${Date.now()}.json`);
  fs.writeFileSync(backup, JSON.stringify(changes), { flag: "wx", mode: 0o600 });
  return backup;
}
module.exports = { read, save, ack, forService, preserve };
