import test from "node:test";
import assert from "node:assert/strict";
import { webcrypto } from "node:crypto";
import { Blob } from "node:buffer";
import { DEMO_LOG, parseLog, normalizeDigest, inspectFile, MAX_IMAGE, MAX_LOG } from "../core.mjs";

test("demo CSV covers three signals and known range", () => {
  const log = parseLog(DEMO_LOG);
  assert.equal(log.count, 6);
  assert.equal(log.toSeconds, 10);
  assert.deepEqual(log.stats.rpm, { min: 810, max: 2220, count: 6, missing: 0 });
  assert.equal(log.stats.voltage_v.min, 13.7);
});
test("handles BOM, CRLF, semicolons, decimal comma and quoted values", () => {
  const log = parseLog('\uFEFF"time_s";"voltage_v";label\r\n0;"13,7";"a;b"\r\n2;14,1;test');
  assert.equal(log.stats.voltage_v.min, 13.7);
  assert.equal(log.stats.voltage_v.max, 14.1);
});
test("missing signal values stay missing rather than zero", () => {
  const log = parseLog("time_s,rpm,coolant_c\n0,,88\n1,2000,89");
  assert.deepEqual(log.stats.rpm, { min: 2000, max: 2000, count: 1, missing: 1 });
});
test("rejects empty logs, malformed CSV, missing columns and repeated timestamps", () => {
  for (const log of ["", "time_s,rpm", "time_s,rpm\n0,\"123", "timestamp,rpm\n1,500",
    "time_s,rpm\n1,500\n1,600", "time_s,rpm\n1,NaN", "time_s,rpm,rpm\n1,1,1",
    "time_s,rpm\n1,", "time_s,rpm\n1,hi", "time_s,rpm\n1,100,extra"]) {
    assert.throws(() => parseLog(log));
  }
});
test("rejects oversized logs", () => assert.throws(() => parseLog("x".repeat(MAX_LOG + 1)), /2 МБ/));
const abcHash = "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad";
test("SHA-256 matches known vector and normalizes uppercase", async () => {
  assert.deepEqual(await inspectFile(new Blob(["abc"]), " " + abcHash.toUpperCase(), webcrypto),
    { sha256: abcHash, size: 3, result: "match" });
});
test("reports mismatches and absence of an expected hash distinctly", async () => {
  const file = new Blob(["abc"]);
  assert.equal((await inspectFile(file, "0".repeat(64), webcrypto)).result, "mismatch");
  assert.equal((await inspectFile(file, "", webcrypto)).result, "no-reference");
});
test("rejects invalid hashes and bounds file reading", async () => {
  assert.throws(() => normalizeDigest("c".repeat(63)), /64/);
  let read = false;
  await assert.rejects(inspectFile({ size: MAX_IMAGE + 1, arrayBuffer() { read = true; } }, "", webcrypto), /64 МБ/);
  await assert.rejects(inspectFile(new Blob([]), "", webcrypto));
  assert.equal(read, false);
});
