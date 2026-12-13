#!/usr/bin/env node
/**
 * Lock or unlock a database backup with your backup passphrase.
 *
 *   BACKUP_PASSPHRASE=... node scripts/backup-crypt.mjs lock   aceit.dump aceit.dump.enc
 *   BACKUP_PASSPHRASE=... node scripts/backup-crypt.mjs unlock aceit.dump.enc aceit.dump
 *
 * AES-256-GCM with a key from scrypt(passphrase, random salt). File layout:
 * "ACEITBK1" | salt (16) | iv (12) | ciphertext | tag (16). Without the
 * passphrase the file is unreadable, and any change to it is detected.
 */
import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from "node:crypto";
import {
  closeSync,
  createReadStream,
  createWriteStream,
  openSync,
  readSync,
  rmSync,
  statSync,
} from "node:fs";
import { pipeline } from "node:stream/promises";

const MAGIC = Buffer.from("ACEITBK1");
const [mode, input, output] = process.argv.slice(2);
const pass = process.env.BACKUP_PASSPHRASE ?? "";
if (!["lock", "unlock"].includes(mode) || !input || !output) {
  console.error("Use: node scripts/backup-crypt.mjs lock|unlock <input> <output>");
  process.exit(2);
}
if (pass.length < 12) {
  console.error("Set BACKUP_PASSPHRASE (at least 12 characters).");
  process.exit(2);
}
const keyOf = (salt) => scryptSync(pass, salt, 32, { N: 1 << 15, r: 8, p: 1, maxmem: 64 << 20 });

if (mode === "lock") {
  const salt = randomBytes(16);
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", keyOf(salt), iv);
  const out = createWriteStream(output);
  out.write(Buffer.concat([MAGIC, salt, iv]));
  await pipeline(createReadStream(input), cipher, out, { end: false });
  out.end(cipher.getAuthTag());
  await new Promise((r) => out.on("finish", r));
} else {
  const size = statSync(input).size;
  const head = Buffer.alloc(36);
  const tag = Buffer.alloc(16);
  const fd = openSync(input, "r");
  readSync(fd, head, 0, 36, 0);
  readSync(fd, tag, 0, 16, size - 16);
  closeSync(fd);
  if (!head.subarray(0, 8).equals(MAGIC)) {
    console.error("This is not an AceIt backup file.");
    process.exit(1);
  }
  const decipher = createDecipheriv("aes-256-gcm", keyOf(head.subarray(8, 24)), head.subarray(24, 36));
  decipher.setAuthTag(tag);
  try {
    await pipeline(createReadStream(input, { start: 36, end: size - 17 }), decipher, createWriteStream(output));
  } catch {
    rmSync(output, { force: true });
    console.error("Wrong passphrase, or the file was changed.");
    process.exit(1);
  }
}
console.log(`${mode === "lock" ? "Locked" : "Unlocked"}: ${output}`);
