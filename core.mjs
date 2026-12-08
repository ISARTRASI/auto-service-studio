export const MAX_LOG = 2 * 1024 * 1024;
export const MAX_IMAGE = 64 * 1024 * 1024;
export const SIGNALS = {
  rpm: ["Обороты", "об/мин"],
  coolant_c: ["Охлаждающая жидкость", "°C"],
  voltage_v: ["Напряжение", "В"],
};

export const DEMO_LOG = [
  "time_s,rpm,coolant_c,voltage_v",
  "0,810,68,13.7",
  "2,870,69,13.8",
  "4,1440,70,14.1",
  "6,2220,71,14.0",
  "8,1510,72,13.8",
  "10,830,73,13.9",
].join("\n");

function csvRows(text, sep) {
  const rows = [];
  let row = [], field = "", mode = "plain";
  const endField = () => { row.push(field.trim()); field = ""; mode = "plain"; };
  const endRow = () => {
    endField();
    if (row.some(Boolean)) rows.push(row);
    if (rows.length > 10_001) throw new Error("Слишком много строк: максимум 10 000.");
    row = [];
  };
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (mode === "quoted") {
      if (ch === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (ch === '"') mode = "closed";
      else field += ch;
      continue;
    }
    if (ch === sep) endField();
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      endRow();
    } else if (mode === "closed") {
      if (ch !== " " && ch !== "\t") throw new Error("Неверный CSV после закрывающей кавычки.");
    } else if (ch === '"') {
      if (field.trim()) throw new Error("Неожиданная кавычка в CSV.");
      field = "";
      mode = "quoted";
    } else field += ch;
  }
  if (mode === "quoted") throw new Error("В CSV осталась незакрытая кавычка.");
  if (field || row.length || mode === "closed") endRow();
  return rows;
}

function readNumber(value, sep) {
  const text = sep === ";" ? value.replace(",", ".") : value;
  if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(text)) return null;
  const n = Number(text);
  return Number.isFinite(n) ? n : null;
}

export function parseLog(input) {
  if (typeof input !== "string" || new TextEncoder().encode(input).length > MAX_LOG) {
    throw new Error("Лог должен быть текстом UTF-8 размером до 2 МБ.");
  }
  const text = input.replace(/^\uFEFF/, "").trim();
  if (!text) throw new Error("Файл лога пуст.");
  const sep = text.split(/\r?\n/, 1)[0].includes(";") ? ";" : ",";
  const [header, ...data] = csvRows(text, sep);
  const names = header?.map(s => s.toLowerCase()) ?? [];
  if (new Set(names).size !== names.length) throw new Error("В заголовке повторяются имена колонок.");
  const keys = Object.keys(SIGNALS).filter(key => names.includes(key));
  const timeIndex = names.indexOf("time_s");
  if (timeIndex < 0 || !keys.length) throw new Error("Нужны time_s и хотя бы одна из колонок: rpm, coolant_c, voltage_v.");
  let previousTime = -1;
  const rows = data.map((fields, i) => {
    const line = i + 2;
    if (fields.length !== names.length) throw new Error("Запись " + line + ": неверное число колонок.");
    const time = readNumber(fields[timeIndex], sep);
    if (time === null || time < 0 || time <= previousTime) {
      throw new Error("Запись " + line + ": время должно быть неотрицательным и строго возрастать.");
    }
    previousTime = time;
    const values = {};
    for (const key of keys) {
      const field = fields[names.indexOf(key)];
      values[key] = field ? readNumber(field, sep) : null;
      if (field && values[key] === null) throw new Error("Запись " + line + ": неверное число в " + key + ".");
    }
    return { time, values };
  });
  if (!rows.length) throw new Error("В логе нет записей.");
  const stats = {};
  for (const key of keys) {
    const values = rows.map(row => row.values[key]).filter(n => n !== null);
    if (values.length) stats[key] = {
      min: Math.min(...values), max: Math.max(...values), count: values.length,
      missing: rows.length - values.length,
    };
  }
  if (!Object.keys(stats).length) throw new Error("Все значения сигналов пустые.");
  return {
    rows, stats, count: rows.length,
    fromSeconds: rows[0].time,
    toSeconds: rows[rows.length - 1].time,
  };
}

export function normalizeDigest(value) {
  const hash = value.trim().toLowerCase();
  if (hash && !/^[0-9a-f]{64}$/.test(hash)) throw new Error("Эталон должен содержать ровно 64 символа 0–9 или a–f.");
  return hash;
}

export async function inspectFile(file, expected = "", crypto = globalThis.crypto) {
  if (!file || !Number.isSafeInteger(file.size) || file.size < 1 || file.size > MAX_IMAGE) {
    throw new Error("Выбери непустой файл размером до 64 МБ.");
  }
  const reference = normalizeDigest(expected);
  if (!crypto?.subtle) throw new Error("Для SHA-256 открой студию через http://127.0.0.1.");
  const buffer = await file.arrayBuffer();
  const bytes = new Uint8Array(await crypto.subtle.digest("SHA-256", buffer));
  const sha256 = [...bytes].map(byte => byte.toString(16).padStart(2, "0")).join("");
  return { sha256, size: file.size, result: reference ? (reference === sha256 ? "match" : "mismatch") : "no-reference" };
}
