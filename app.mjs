import { DEMO_LOG, SIGNALS, MAX_LOG, parseLog, inspectFile } from "./core.mjs";

const el = id => document.getElementById(id);
const fmt = new Intl.NumberFormat("ru", { maximumFractionDigits: 3 });
const checks = [...el("checklist").querySelectorAll('input[type="checkbox"]')];
const answers = () => checks.map(box => ({ item: box.parentElement.textContent.trim(), checked: box.checked }));
let currentLog = null;
let firmware = null;
let logRead = 0;
let firmwareRead = 0;

function updateGuide() {
  let hint;
  if (firmware?.result === "mismatch") hint = "Хеши не совпали. Не используй этот файл; сверь источник и версию.";
  else if (!currentLog) hint = "Начни с демо-лога или открой свой CSV в разделе «Логи».";
  else if (!firmware) hint = "Лог разобран. Выбери сигнал для графика или проверь файл, если работаешь с прошивкой.";
  else if (firmware.result === "no-reference") hint = "Хеш рассчитан, но сравнивать его пока не с чем. Нужен эталон из доверенного источника.";
  else if (!checks.every(box => box.checked)) hint = "Хеши совпали. Сверь совместимость и другие пункты по документации производителя.";
  else hint = "Можно сохранить отчёт. Отметки и совпавший хеш не подтверждают готовность машины к записи.";
  el("guide").textContent = hint;
}

function draw() {
  if (!currentLog) return;
  const key = el("signal").value;
  const { rows, stats, fromSeconds, toSeconds } = currentLog;
  const { min, max } = stats[key];
  const chart = el("chart");
  chart.replaceChildren();
  chart.setAttribute("aria-label", SIGNALS[key][0] + ": от " + fmt.format(min) + " до " + fmt.format(max) + " " + SIGNALS[key][1]);
  const svgNode = (tag, attrs) => {
    const node = document.createElementNS("http://www.w3.org/2000/svg", tag);
    for (const [k,v] of Object.entries(attrs)) node.setAttribute(k, v);
    chart.append(node);
  };
  svgNode("path", { d:"M 16 16 V 164 H 624", class:"axis" });
  let path = "", continueLine = false;
  for (const row of rows) {
    const value = row.values[key];
    if (value === null) { continueLine = false; continue; }
    const x = 16 + (toSeconds === fromSeconds ? 0.5 : (row.time-fromSeconds)/(toSeconds-fromSeconds))*608;
    const scale = Math.max(1, Math.abs(min), Math.abs(max));
    const y = 164 - (max === min ? 0.5 : (value/scale-min/scale)/(max/scale-min/scale))*148;
    path += (continueLine ? " L " : " M ") + x.toFixed(2) + " " + y.toFixed(2);
    // Standalone points are rendered as tiny line segments, even across gaps.
    if (!continueLine) path += " l .1 0";
    continueLine = true;
  }
  svgNode("path", { d:path, class:"trace" });
}

function clearLog(message) {
  currentLog = null;
  el("metrics").replaceChildren();
  el("chart-controls").hidden = true;
  el("log-status").textContent = message;
  updateGuide();
}

function showLog(text, label) {
  try {
    currentLog = parseLog(text);
    el("log-status").textContent = label + " · строк: " + currentLog.count +
      " · время: " + fmt.format(currentLog.fromSeconds) + "–" + fmt.format(currentLog.toSeconds) + " с";
    for (const [key, stat] of Object.entries(currentLog.stats)) {
      const block = document.createElement("div");
      block.className = "metric";
      const title = document.createElement("small");
      title.textContent = SIGNALS[key][0];
      const range = document.createElement("strong");
      range.textContent = fmt.format(stat.min) + "–" + fmt.format(stat.max) + " " + SIGNALS[key][1];
      const count = document.createElement("small");
      count.textContent = "Точек: " + stat.count + (stat.missing ? " · пропусков: " + stat.missing : "");
      block.append(title, range, count);
      el("metrics").append(block);
    }
    el("signal").replaceChildren(...Object.keys(currentLog.stats).map(key => new Option(SIGNALS[key][0], key)));
    el("chart-controls").hidden = false;
    draw();
    updateGuide();
  } catch (error) { clearLog(error.message); }
}

el("signal").addEventListener("change", draw);
el("demo").addEventListener("click", () => {
  logRead++;
  el("log-file").value = "";
  clearLog("Открываю демо…");
  showLog(DEMO_LOG, "Демо (вымышленные данные)");
});
el("log-file").addEventListener("change", async () => {
  const ticket = ++logRead;
  const file = el("log-file").files[0];
  clearLog(file ? "Читаю лог…" : "Лог не выбран.");
  if (!file) return;
  if (file.size > MAX_LOG) { clearLog("Лог больше 2 МБ."); return; }
  try {
    const text = new TextDecoder("utf-8", { fatal:true }).decode(await file.arrayBuffer());
    if (ticket === logRead) showLog(text, file.name);
  } catch {
    if (ticket === logRead) clearLog("Не удалось прочитать файл как UTF-8.");
  }
});

function resetFirmware(message) {
  firmware = null;
  el("digest").textContent = "";
  el("digest").hidden = true;
  el("fw-status").textContent = message;
  updateGuide();
}
for (const id of ["fw-file","expected"]) el(id).addEventListener("input", () => {
  firmwareRead++;
  resetFirmware(el("fw-file").files.length ? "Параметры изменились. Рассчитай хеш заново." : "Файл не выбран.");
});
el("check").addEventListener("click", async () => {
  const token = ++firmwareRead;
  el("check").disabled = true;
  resetFirmware("Рассчитываю SHA-256…");
  try {
    const result = await inspectFile(el("fw-file").files[0], el("expected").value);
    if (token !== firmwareRead) return;
    firmware = result;
    el("digest").textContent = result.sha256;
    el("digest").hidden = false;
    el("fw-status").textContent = {
      match: "Хеши совпали. Совместимость с блоком не проверена.",
      mismatch: "Хеши не совпали. Не используй этот файл.",
      "no-reference": "SHA-256 рассчитан. Эталон не указан.",
    }[result.result];
    updateGuide();
  } catch (error) {
    if (token === firmwareRead) resetFirmware(error.message);
  } finally { el("check").disabled = false; }
});
el("checklist").addEventListener("change", () => {
  el("check-progress").textContent = "Отмечено: " + checks.filter(box => box.checked).length + " из " + checks.length + ".";
  updateGuide();
});

el("export").addEventListener("click", () => {
  const report = {
    version: 1, createdAt: new Date().toISOString(),
    log: currentLog ? {
      rows: currentLog.count, fromSeconds: currentLog.fromSeconds, toSeconds: currentLog.toSeconds, stats: currentLog.stats,
    } : null,
    firmware, checklist: answers(), note: el("note").value.trim(),
  };
  const blob = new Blob([JSON.stringify(report, null, 2) + "\n"], { type:"application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "auto-studio-report.json";
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  el("journal-status").textContent = "Отчёт передан браузеру для скачивания.";
});
