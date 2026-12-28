function runRouletteAnimation(el, targetText, prefix = "", suffix = "", duration = 750) {
  if (!el) return;
  el.innerHTML = "";
  if (prefix) {
    const pSpan = document.createElement("span");
    pSpan.textContent = prefix;
    pSpan.style.marginRight = "1px";
    el.appendChild(pSpan);
  }
  const str = String(targetText);
  const chars = [...str].map((char, index) => {
    const span = document.createElement("span");
    const isDigit = /[0-9]/.test(char);
    span.className = isDigit ? "digit rolling" : "digit";
    span.textContent = isDigit ? Math.floor(Math.random() * 10) : char;
    el.appendChild(span);
    return { span, char, index, isDigit };
  });
  if (suffix) {
    const sSpan = document.createElement("span");
    sSpan.textContent = suffix;
    sSpan.style.marginLeft = "2px";
    el.appendChild(sSpan);
  }

  const start = performance.now();
  function step(now) {
    const p = Math.min((now - start) / duration, 1);
    chars.forEach((item, idx) => {
      if (!item.isDigit) return;
      const lockAt = Math.min(0.92, 0.10 + ((idx + 1) / (chars.length + 1)) * 0.82);
      if (p < lockAt) {
        item.span.textContent = Math.floor(Math.random() * 10);
      } else {
        item.span.textContent = item.char;
        item.span.classList.remove("rolling");
        item.span.classList.add("locked");
      }
    });
    if (p < 1) {
      requestAnimationFrame(step);
    } else {
      chars.forEach(item => {
        if (item.isDigit) {
          item.span.textContent = item.char;
          item.span.classList.remove("rolling");
        }
      });
    }
  }
  requestAnimationFrame(step);
}

const DEFAULT_FEES = {
  "-||Retirar": 0.0, "-||Agregar": 0.0,
  "Banco Portugal||Retirar": 0.7, "Banco Portugal||Agregar": 0.8,
  "Banco de Alemania||Retirar": 0.7, "Banco de Alemania||Agregar": 0.8,
  "Banco de España||Retirar": 0.8, "Banco de España||Agregar": 0.8,
  "Bancos Perú||Retirar": 0.25, "Bancos Perú||Agregar": 0.1,
  "Bizum||Retirar": 2.0, "Bizum||Agregar": 1.5,
  "Cuenta de Inversiones||Retirar": 0.0, "Cuenta de Inversiones||Agregar": 0.0,
  "Interbank||Retirar": 0.25, "Interbank||Agregar": 0.1,
  "PayPal (saldo de tarjeta)||Retirar": 0.0, "PayPal (saldo de tarjeta)||Agregar": 0.0,
  "Paypal (Saldo Paypal, Más de $15)||Retirar": 0.0, "Paypal (Saldo Paypal, Más de $15)||Agregar": 0.0,
  "Revolut (EUR)||Retirar": 0.5, "Revolut (EUR)||Agregar": 0.0,
  "SEPA||Retirar": 0.4, "SEPA||Agregar": 0.2,
  "Wise||Retirar": 0.8, "Wise||Agregar": 1.0,
  "Yape||Retirar": 1.25, "Yape||Agregar": 0.4
};

const DEFAULT_HIDDEN = ["-", "Cuenta de Inversiones", "PayPal (saldo de tarjeta)", "Paypal (Saldo Paypal, Más de $15)"];

const MESES = ["", "Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio", "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre"];
const MESES_CORTOS = ["", "Ene", "Feb", "Mar", "Abr", "May", "Jun", "Jul", "Ago", "Sep", "Oct", "Nov", "Dic"];

let rawRecords = [];
let processedOps = [];
let charts = {};
let metricIndex = { completed: [], attempts: [], rate: null, byMonth: new Map(), byQuarter: new Map(), byYear: new Map(), byDay: new Map() };
let dataVersion = 0;
let metricCache = new Map();
let syncInProgress = false;
const DATA_CACHE_KEY = "airtm_dashboard_data_v6";
const DATA_CACHE_VERSION = 6;

let currentGranularity = "Mensual";
let selectedHubYear = null;
let currentTab = "general";
let mainChartCurrency = "USDC";
let donutChartMetric = "OPS";
let euroChartCurrency = "EUR";
let euroChartTimeframe = "Diario";
let solesChartCurrency = "PEN";
let solesChartTimeframe = "Diario";
let timezoneMode = localStorage.getItem("airtm_timezone_mode") || "ESPAÑA";
let onlyAcceptorMode = localStorage.getItem("airtm_acceptor_mode") !== "ALL";
let fiscalSelectedYear = null;
let currentTheme = localStorage.getItem("airtm_theme_mode") || "dark";
let fees = Object.assign(structuredClone(DEFAULT_FEES), JSON.parse(localStorage.getItem("airtm_fixed_fees_v2") || "{}"));
let hiddenMethods = JSON.parse(localStorage.getItem("airtm_hidden_methods") || JSON.stringify(DEFAULT_HIDDEN));
let showHiddenFees = false;

const FOLDER_ID = "16PcRZSyKysY83fTNMk_MQokC8mzQqijS";
const APPS_SCRIPT_URL = "https://script.google.com/macros/s/AKfycbzl7Nx6d-2pienbXOpN5qwlcNjcxAMnXY5ihVdByvR5tuNO2WKUqbOqdMb9qQxCTaW1/exec";

const $ = s => document.querySelector(s);
const $$ = s => document.querySelectorAll(s);

function toast(msg) {
  const t = $("#toast");
  if (!t) return;
  t.textContent = msg;
  t.classList.add("show");
  clearTimeout(t._timer);
  t._timer = setTimeout(() => t.classList.remove("show"), 3400);
}

function applyTheme(theme) {
  document.documentElement.setAttribute("data-theme", theme);
  localStorage.setItem("airtm_theme_mode", theme);
  currentTheme = theme;
  Object.values(charts).forEach(c => {
    if (c && c.options) {
      if (c.options.scales?.x?.grid) c.options.scales.x.grid.color = getComputedStyle(document.documentElement).getPropertyValue("--chart-grid");
      if (c.options.scales?.y?.grid) c.options.scales.y.grid.color = getComputedStyle(document.documentElement).getPropertyValue("--chart-grid");
      c.update("none");
    }
  });
}

$("#themeSwitch").onclick = () => {
  const next = currentTheme === "dark" ? "light" : "dark";
  applyTheme(next);
};

function updateNavIndicator() {
  const activeBtn = $(`#navTabs button[data-tab="${currentTab}"]`);
  const indicator = $("#navIndicator");
  if (activeBtn && indicator && activeBtn.offsetWidth > 0) {
    indicator.style.transform = `translateX(${activeBtn.offsetLeft - 5}px)`;
    indicator.style.width = `${activeBtn.offsetWidth}px`;
  }
  $$("#mobileCapsuleNav button").forEach(b => {
    const active = b.dataset.tab === currentTab;
    b.classList.toggle("active", active);
    if (active) b.setAttribute("aria-current", "page"); else b.removeAttribute("aria-current");
  });
}

function parseStrictUTCDate(val) {
  if (!val && val !== 0) return null;
  if (val instanceof Date && !isNaN(val)) return new Date(val.getTime());
  if (typeof val === "number") {
    const totalSeconds = Math.round((val - 25569) * 86400);
    return new Date(totalSeconds * 1000);
  }
  const s = String(val).trim();
  if (!s) return null;
  if (/^\d{5}(\.\d+)?$/.test(s)) {
    const totalSeconds = Math.round((parseFloat(s) - 25569) * 86400);
    return new Date(totalSeconds * 1000);
  }
  if (/(?:Z|[+-]\d{2}:?\d{2})$/i.test(s) && s.includes("T")) {
    const dIso = new Date(s);
    if (!isNaN(dIso)) return dIso;
  }
  const isoMatch = s.match(/^(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})(?:[T\s]+(\d{1,2}):(\d{1,2})(?::(\d{1,2}))?(?:\.\d+)?\s*(AM|PM)?)?(?:\s*(?:UTC|Z|([+-]\d{2}):?(\d{2})))?$/i);
  if (isoMatch) {
    const year = parseInt(isoMatch[1], 10);
    const month = parseInt(isoMatch[2], 10) - 1;
    const day = parseInt(isoMatch[3], 10);
    let hour = isoMatch[4] ? parseInt(isoMatch[4], 10) : 0;
    const min = isoMatch[5] ? parseInt(isoMatch[5], 10) : 0;
    const sec = isoMatch[6] ? parseInt(isoMatch[6], 10) : 0;
    const ampm = (isoMatch[7] || "").toUpperCase();
    if (ampm === "PM" && hour < 12) hour += 12;
    if (ampm === "AM" && hour === 12) hour = 0;
    let utcMs = Date.UTC(year, month, day, hour, min, sec);
    if (isoMatch[8]) {
      const sign = isoMatch[8].startsWith("-") ? -1 : 1;
      const offH = Math.abs(parseInt(isoMatch[8], 10));
      const offM = parseInt(isoMatch[9] || "0", 10);
      utcMs -= sign * (offH * 3600000 + offM * 60000);
    }
    return new Date(utcMs);
  }
  const esMatch = s.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})(?:[T\s]+(\d{1,2}):(\d{1,2})(?::(\d{1,2}))?\s*(AM|PM)?)?/i);
  if (esMatch) {
    const day = parseInt(esMatch[1], 10);
    const month = parseInt(esMatch[2], 10) - 1;
    const year = parseInt(esMatch[3], 10);
    let hour = esMatch[4] ? parseInt(esMatch[4], 10) : 0;
    const min = esMatch[5] ? parseInt(esMatch[5], 10) : 0;
    const sec = esMatch[6] ? parseInt(esMatch[6], 10) : 0;
    const ampm = (esMatch[7] || "").toUpperCase();
    if (ampm === "PM" && hour < 12) hour += 12;
    if (ampm === "AM" && hour === 12) hour = 0;
    return new Date(Date.UTC(year, month, day, hour, min, sec));
  }
  const parsed = new Date(s);
  return isNaN(parsed) ? null : parsed;
}

// Lector CSV nativo RFC-4180 para preservar las cadenas de fecha y hora ("2026-10-13 12:12:47") sin alteraciones de SheetJS
function parseNativeCSVText(csvText) {
  const rows = [];
  let row = [];
  let cur = "";
  let inQuotes = false;
  const len = csvText.length;

  for (let i = 0; i < len; i++) {
    const ch = csvText[i];
    if (inQuotes) {
      if (ch === '"') {
        if (i + 1 < len && csvText[i + 1] === '"') {
          cur += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        cur += ch;
      }
    } else {
      if (ch === '"') {
        inQuotes = true;
      } else if (ch === ',') {
        row.push(cur);
        cur = "";
      } else if (ch === '\r' || ch === '\n') {
        if (ch === '\r' && i + 1 < len && csvText[i + 1] === '\n') i++;
        row.push(cur);
        cur = "";
        if (row.length > 1 || (row.length === 1 && row[0].trim() !== "")) {
          rows.push(row);
        }
        row = [];
      } else {
        cur += ch;
      }
    }
  }
  if (cur.length > 0 || row.length > 0) {
    row.push(cur);
    if (row.length > 1 || row[0].trim() !== "") rows.push(row);
  }
  if (rows.length < 2) return [];
  const headers = rows[0].map(h => h.replace(/^\uFEFF/, "").trim());
  const result = [];
  for (let r = 1; r < rows.length; r++) {
    const obj = {};
    const vals = rows[r];
    for (let c = 0; c < headers.length; c++) {
      obj[headers[c]] = vals[c] !== undefined ? vals[c] : "";
    }
    result.push(obj);
  }
  return result;
}

function decodeBufferToRows(arrayBuffer, fileName = "") {
  const u8 = new Uint8Array(arrayBuffer);
  // Detectar si es un archivo binario ZIP/XLSX (PK\x03\x04) o BIFF XLS (\xD0\xCF\x11\xE0)
  const isZipOrXls = (u8.length > 4 && u8[0] === 0x50 && u8[1] === 0x4B) || (u8.length > 4 && u8[0] === 0xD0 && u8[1] === 0xCF);
  if (!isZipOrXls || fileName.toLowerCase().endsWith(".csv") || fileName.toLowerCase().endsWith(".txt")) {
    try {
      const text = new TextDecoder("utf-8").decode(u8);
      if (text.includes("Created At") && text.includes(",")) {
        const csvData = parseNativeCSVText(text);
        if (csvData.length > 0) return csvData;
      }
    } catch (e) {
      console.warn("Fallback a XLSX tras intento CSV nativo:", e);
    }
  }
  const wb = XLSX.read(arrayBuffer, { type: "array", cellDates: false, dense: true });
  const ws = wb.Sheets[wb.SheetNames[0]];
  if (!ws) return [];
  return XLSX.utils.sheet_to_json(ws, { defval: "", raw: true });
}

function num(val) {
  if (val === null || val === undefined || val === "") return 0;
  if (typeof val === "number") return isNaN(val) ? 0 : val;
  const s = String(val).replace(/,/g, "").trim();
  const n = parseFloat(s);
  return isNaN(n) ? 0 : n;
}

function canonicalMethod(m) {
  const norm = String(m || "").trim().toLowerCase();
  if (!norm || norm === "-") return "-";
  if (norm.includes("bizum")) return "Bizum";
  if (norm.includes("alemania")) return "Banco de Alemania";
  // Importante: detectar BBVA Continental (Perú) ANTES que BBVA España
  if (norm.includes("bbva continental") || norm.includes("continental")) return "Bancos Perú";
  if (norm.includes("interbank")) return "Interbank";
  if (norm.includes("bancos perú") || norm.includes("bancos peru") || norm.includes("bcp") || norm.includes("credito del peru") || norm.includes("crédito del perú") || norm.includes("soles")) return "Bancos Perú";
  if (norm.includes("españa") || norm.includes("banco españa") || norm.includes("santander") || norm.includes("bbva")) return "Banco de España";
  if (norm.includes("portugal")) return "Banco Portugal";
  if (norm.includes("revolut")) return "Revolut (EUR)";
  if (norm.includes("sepa")) return "SEPA";
  if (norm.includes("yape")) return "Yape";
  if (norm.includes("wise")) return "Wise";
  
  if (norm.includes("inversiones")) return "Cuenta de Inversiones";
  if (norm.includes("saldo de tarjeta")) return "PayPal (saldo de tarjeta)";
  if (norm.includes("saldo paypal") || norm.includes("paypal")) return "Paypal (Saldo Paypal, Más de $15)";
  
  return m ? String(m).trim() : "Otros";
}

function getFixedFee(method, type) {
  const c = canonicalMethod(method);
  return fees[`${c}||${type}`] ?? fees[`${method}||${type}`] ?? 0.0;
}

function getSpainOffsetHoursUTC(utcDate) {
  const y = utcDate.getUTCFullYear();
  const march31Dow = new Date(Date.UTC(y, 2, 31, 1, 0, 0)).getUTCDay();
  const startCEST = Date.UTC(y, 2, 31 - march31Dow, 1, 0, 0);
  const oct31Dow = new Date(Date.UTC(y, 9, 31, 1, 0, 0)).getUTCDay();
  const endCEST = Date.UTC(y, 9, 31 - oct31Dow, 1, 0, 0);
  const t = utcDate.getTime();
  return (t >= startCEST && t < endCEST) ? 2 : 1;
}

function getDateComponentsInTz(d, mode = timezoneMode) {
  if (!d || isNaN(d)) return { year: 2026, month: 1, day: 1, hour: 0, minute: 0, second: 0, weekday: 0 };
  let offsetHours = 0;
  if (mode === "ESPAÑA") {
    offsetHours = getSpainOffsetHoursUTC(d);
  } else if (mode === "PERU") {
    offsetHours = -5;
  }
  const shifted = new Date(d.getTime() + offsetHours * 3600000);
  return {
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth() + 1,
    day: shifted.getUTCDate(),
    hour: shifted.getUTCHours(),
    minute: shifted.getUTCMinutes(),
    second: shifted.getUTCSeconds(),
    weekday: shifted.getUTCDay()
  };
}

window.toggleTimezoneMode = function() {
  const order = ["ESPAÑA", "UTC", "PERU"];
  const nextIdx = (order.indexOf(timezoneMode) + 1) % order.length;
  timezoneMode = order[nextIdx];
  localStorage.setItem("airtm_timezone_mode", timezoneMode);
  rebuildMetricIndex();
  syncPeriodSelectors();
  updateHeaderPill();
  renderActiveTab();
  toast("🕐 Zona horaria cambiada a: " + getTzLabel(timezoneMode));
};

function formatDisplayDate(d, showTime = false) {
  if (!d) return "—";
  const c = getDateComponentsInTz(d, timezoneMode);
  const y = c.year;
  const m = String(c.month).padStart(2, "0");
  const day = String(c.day).padStart(2, "0");
  if (!showTime) return `${day}/${m}/${y}`;
  const h = String(c.hour).padStart(2, "0");
  const min = String(c.minute).padStart(2, "0");
  const s = String(c.second).padStart(2, "0");
  return `${y}-${m}-${day} ${h}:${min}:${s}`;
}

async function fetchWithTimeout(url, options = {}, timeoutMs = 12000) {
  // El temporizador permanece activo también durante res.text(), no solo hasta recibir cabeceras.
  const controller = new AbortController();
  const id = setTimeout(() => controller.abort(new DOMException("Tiempo de espera agotado", "TimeoutError")), timeoutMs);
  try {
    const res = await fetch(url, { ...options, signal: controller.signal });
    // Se limpia tras un margen corto para no dejar temporizadores innecesarios en la página.
    // El límite de aborto sigue cubriendo la lectura del cuerpo de la respuesta.
    res._airtmTimeoutCleanup = () => clearTimeout(id);
    return res;
  } catch (err) {
    clearTimeout(id);
    throw err;
  }
}

async function readResponseText(res) {
  try { return await res.text(); }
  finally { if (res && typeof res._airtmTimeoutCleanup === "function") res._airtmTimeoutCleanup(); }
}

function setSyncUI(state, detail = "") {
  const syncIcon = $("#syncIcon");
  const syncText = $("#syncText");
  const driveText = $("#statDriveText");
  const cacheText = $("#statCacheText");
  const status = $("#syncStatusButton");
  const label = $("#syncStatusLabel");
  const dot = $("#syncDot");
  const pull = $("#pullRefreshIndicator");
  const pullText = $("#pullRefreshText");
  if (status) status.classList.remove("syncing", "error");
  if (state === "syncing" || state === "processing") {
    if (status) status.classList.add("syncing");
    if (label) label.textContent = state === "processing" ? "Procesando…" : "Actualizando…";
    if (driveText) driveText.textContent = state === "processing" ? "Procesando" : "Actualizando";
    if (syncIcon) syncIcon.textContent = "⏳";
    if (syncText) syncText.textContent = "Actualizando";
    if (pull) pull.classList.add("refreshing");
    if (pullText) pullText.textContent = state === "processing" ? "Procesando datos…" : "Actualizando datos…";
  } else if (state === "done") {
    if (label) label.textContent = "Actualizado";
    if (driveText) driveText.textContent = "Actualizado";
    if (syncIcon) syncIcon.textContent = "✓";
    if (syncText) syncText.textContent = "Actualizar";
    if (cacheText) updateCacheStatus();
  } else if (state === "error") {
    if (status) status.classList.add("error");
    const hasUsableData = processedOps.length > 0;
    if (label) label.textContent = hasUsableData ? "Error · datos guardados" : "Sin conexión";
    if (driveText) driveText.textContent = hasUsableData ? "Sin conexión · caché disponible" : "Sin conexión";
    if (syncIcon) syncIcon.textContent = "↻";
    if (syncText) syncText.textContent = "Reintentar";
  }
}

function updateCacheStatus(timestamp = null, label = null) {
  const el = $("#statCacheText");
  if (!el) return;
  if (label) { el.textContent = label; return; }
  if (!timestamp) { el.textContent = "Sin caché"; return; }
  const d = new Date(timestamp);
  if (Number.isNaN(d.getTime())) { el.textContent = "Disponible"; return; }
  el.textContent = `hace ${formatRelativeTime(d)}`;
}

function formatRelativeTime(date) {
  const sec = Math.max(0, Math.floor((Date.now() - date.getTime()) / 1000));
  if (sec < 60) return `${sec}s`;
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  if (h < 24) return `${h} h`;
  return `${Math.floor(h / 24)} d`;
}

function serializeProcessedForCache() {
  return processedOps.map(op => ({
    ...op,
    _created: op._created instanceof Date ? op._created.toISOString() : op._created,
    _updated: op._updated instanceof Date ? op._updated.toISOString() : op._updated
  }));
}

function saveDashboardCache(source = "Drive") {
  if (!processedOps.length) return;
  try {
    const payload = {
      version: DATA_CACHE_VERSION,
      savedAt: Date.now(),
      source,
      rows: serializeProcessedForCache()
    };
    const json = JSON.stringify(payload);
    localStorage.setItem(DATA_CACHE_KEY, json);
    updateCacheStatus(payload.savedAt);
  } catch (err) {
    console.warn("No se pudo guardar la caché local:", err);
    updateCacheStatus(null, "No disponible");
  }
}

function restoreDashboardCache() {
  try {
    const raw = localStorage.getItem(DATA_CACHE_KEY);
    if (!raw) return false;
    const payload = JSON.parse(raw);
    if (!payload || payload.version !== DATA_CACHE_VERSION || !Array.isArray(payload.rows) || !payload.rows.length) return false;

    const rows = payload.rows.map(op => ({
      ...op,
      _created: new Date(op._created),
      _updated: new Date(op._updated)
    })).filter(op => !Number.isNaN(op._created.getTime()));

    if (!rows.length) return false;
    loadParsedObjects(rows, { saveCache: false, fromCache: true });
    updateCacheStatus(payload.savedAt);
    const driveText = $("#statDriveText");
    if (driveText) driveText.textContent = `Caché · ${formatRelativeTime(new Date(payload.savedAt))}`;
    return true;
  } catch (err) {
    console.warn("Caché local inválida:", err);
    try { localStorage.removeItem(DATA_CACHE_KEY); } catch (_) {}
    return false;
  }
}

async function performDriveSync(options = {}) {
  if (syncInProgress) {
    if (!options.silent) toast("La actualización ya está en curso…");
    return false;
  }
  syncInProgress = true;
  const silent = !!options.silent;

  setSyncUI("syncing", "Sincronizando ⏳");
  if (!silent) toast("Actualizando datos desde Drive…");

  try {
    let json = null;
    let directInfo = "";

    // Primero intentamos Apps Script directamente. Usamos texto antes de JSON
    // para poder identificar respuestas HTML, errores HTTP o respuestas truncadas.
    try {
      const res = await fetchWithTimeout(APPS_SCRIPT_URL, { redirect: "follow", cache: "no-store" }, 12000);
      const raw = await readResponseText(res);
      directInfo = `HTTP ${res.status}`;
      if (!res.ok) {
        throw new Error(`Apps Script respondió ${res.status}`);
      }
      try {
        json = JSON.parse(raw);
      } catch (parseErr) {
        const preview = String(raw || "").replace(/\s+/g, " ").slice(0, 140);
        throw new Error(`Respuesta no válida (${directInfo})${preview ? `: ${preview}` : ""}`);
      }
    } catch (directErr) {
      console.warn("Fallo fetch directo a Apps Script, probando respaldo:", directErr);
    }

    // Respaldo por AllOrigins. También validamos el contenido para no convertir
    // un HTML de error en un mensaje genérico poco útil.
    if (!json) {
      setSyncUI("syncing", "Reintentando…");
      const proxyUrl = `https://api.allorigins.win/raw?url=${encodeURIComponent(APPS_SCRIPT_URL)}`;
      let lastProxyError = null;
      for (let attempt = 1; attempt <= 2 && !json; attempt++) {
        try {
          if (attempt > 1) await new Promise(resolve => setTimeout(resolve, 650));
          const pRes = await fetchWithTimeout(proxyUrl, { cache: "no-store" }, 14000);
          const textData = await readResponseText(pRes);
          if (!pRes.ok) throw new Error(`Respaldo HTTP ${pRes.status}`);
          try {
            json = JSON.parse(textData);
          } catch (e) {
            const preview = String(textData || "").replace(/\s+/g, " ").slice(0, 140);
            throw new Error(`El respaldo devolvió una respuesta no válida${preview ? `: ${preview}` : ""}`);
          }
        } catch (proxyErr) {
          lastProxyError = proxyErr;
          console.warn(`Intento de respaldo ${attempt}/2 fallido:`, proxyErr);
        }
      }
      if (!json) throw lastProxyError || new Error("No se pudo conectar con el respaldo de Drive");
    }

    if (!json || typeof json !== "object") throw new Error("Respuesta vacía o inválida del servidor");
    if (json.error) throw new Error(String(json.error));
    if (!json.data || typeof json.data !== "string") {
      throw new Error("Apps Script respondió, pero no envió el archivo (campo data ausente)");
    }

    setSyncUI("processing");
    const cleanBase64 = String(json.data).replace(/^data:[^,]+,/, "").replace(/\s+/g, "");
    if (!cleanBase64 || cleanBase64.length < 100) throw new Error("El archivo recibido está vacío o incompleto");

    let binaryString;
    try {
      binaryString = atob(cleanBase64);
    } catch (e) {
      throw new Error("El archivo recibido desde Drive no tiene un Base64 válido");
    }

    const len = binaryString.length;
    const bytes = new Uint8Array(len);
    for (let i = 0; i < len; i++) bytes[i] = binaryString.charCodeAt(i);

    let sheetData;
    try {
      sheetData = decodeBufferToRows(bytes.buffer, json.fileName || json.name || "");
    } catch (e) {
      throw new Error("Se recibió el archivo, pero no se pudo decodificar su estructura");
    }
    if (!sheetData || !sheetData.length) throw new Error("El archivo en Drive está vacío");
    if (sheetData.length < 1 || !Object.keys(sheetData[0] || {}).length) throw new Error("El archivo no contiene columnas reconocibles");

    loadParsedObjects(sheetData, { saveCache: true, fromCache: false });
    setSyncUI("done");
    if (!silent) toast(`✅ Datos actualizados · ${sheetData.length} operaciones`);
    return true;
  } catch (scriptErr) {
    console.error("Error en sincronización Drive:", scriptErr);
    setSyncUI("error");
    const message = scriptErr?.message || "No se pudo leer el archivo";
    if (!silent) toast(`⚠️ Drive: ${message}`);
    return false;
  } finally {
    syncInProgress = false;
    setTimeout(() => {
      const pull = $("#pullRefreshIndicator");
      if (pull) pull.classList.remove("refreshing", "ready", "visible");
      if ($("#syncIcon")) $("#syncIcon").textContent = "🔄";
      if ($("#syncText")) $("#syncText").textContent = "Sincronizar Drive";
    }, 650);
  }
}

$("#refreshDriveBtn").addEventListener("click", performDriveSync);
$("#syncStatusButton")?.addEventListener("click", () => performDriveSync({ silent: false }));
$("#menuSyncAction")?.addEventListener("click", () => { $("#appMenu")?.classList.remove("open"); performDriveSync({ silent:false }); });
$("#menuLocalAction")?.addEventListener("click", () => { $("#appMenu")?.classList.remove("open"); $("#fileInput")?.click(); });
$("#menuTimezoneAction")?.addEventListener("click", () => { $("#appMenu")?.classList.remove("open"); toggleTimezoneMode(); });
$("#menuAcceptorAction")?.addEventListener("click", () => { $("#appMenu")?.classList.remove("open"); toggleAcceptorMode(); });
$("#appMoreButton")?.addEventListener("click", e => { e.stopPropagation(); $("#appMenu")?.classList.toggle("open"); });
document.addEventListener("click", e => { if (!e.target.closest("#appMenu") && !e.target.closest("#appMoreButton")) $("#appMenu")?.classList.remove("open"); });

$("#fileInput").onchange = async e => {
  const f = e.target.files && e.target.files[0];
  if (!f) return;
  try {
    const buf = await f.arrayBuffer();
    const data = decodeBufferToRows(buf, f.name || "");
    if (!data.length) throw new Error("Archivo vacío.");
    loadParsedObjects(data, { saveCache: true, fromCache: false });
    const driveText = $("#statDriveText");
    if (driveText) driveText.textContent = "Local 📥";
    e.target.value = "";
    toast("Archivo local cargado con éxito");
  } catch (err) {
    console.error(err);
    toast("No se pudo procesar el archivo local.");
  }
};

function rebuildMetricIndex() {
  for (const op of processedOps) {
    const c = getDateComponentsInTz(op._created, timezoneMode);
    const y = c.year;
    const m = c.month;
    const dia = c.day;
    const q = Math.ceil(m / 3);
    op.Año = y;
    op.Mes_Num = m;
    op.Dia = dia;
    op.Hora = c.hour;
    op.Weekday = c.weekday;
    op.Trimestre = `Q${q}`;
    op.Periodo_Key = `${y}-${String(m).padStart(2, "0")}`;
    op.Periodo_Label = `${MESES_LARGOS(m)} ${y}`;
    op.Mes_Eje = `${MESES_CORTOS[m]} ${y}`;
  }

  const isTargetOp = x => (x.Type === "Agregar" || x.Type === "Retirar") && (!onlyAcceptorMode || x.Is_Acceptor_Bool);
  const completed = processedOps.filter(x => x.Status === "Completada" && isTargetOp(x));
  const attempts = processedOps.filter(x => isTargetOp(x));
  const personalClientOps = processedOps.filter(x => x.Status === "Completada" && (x.Type === "Agregar" || x.Type === "Retirar") && !x.Is_Acceptor_Bool);

  // Saldo principal (Main Balance) tomado del último movimiento completado con saldo válido
  const latestWithBalance = processedOps.find(x => x.Status === "Completada" && x.Main_Balance_Num > 0);
  const mainBalance = latestWithBalance ? latestWithBalance.Main_Balance_Num : 0;

  const byMonth = new Map(), byQuarter = new Map(), byYear = new Map(), byDay = new Map();
  const addTo = (map, key, item) => { if (!map.has(key)) map.set(key, []); map.get(key).push(item); };
  completed.forEach(x => {
    addTo(byMonth, x.Periodo_Key, x);
    addTo(byQuarter, `${x.Año}-${x.Trimestre}`, x);
    addTo(byYear, String(x.Año), x);
    addTo(byDay, `${x.Periodo_Key}-${String(x.Dia).padStart(2,"0")}`, x);
  });

  dataVersion++;
  metricCache.clear();
  metricIndex = {
    completed,
    attempts,
    personalClientOps,
    mainBalance,
    rate: calculateContextRates(completed),
    byMonth,
    byQuarter,
    byYear,
    byDay
  };
}

function loadParsedObjects(rows, options = {}) {
  rawRecords = rows;
  const processed = [];

  for (const r of rows) {
    const createdRaw = (options.fromCache && r._created) ? r._created : (r["Created At (UTC)"] || r["Created At"] || r["created_at"] || r._created_raw || r._created);
    const createdDt = parseStrictUTCDate(createdRaw);
    if (!createdDt) continue;

    const updatedRaw = (options.fromCache && r._updated) ? r._updated : (r["Updated At (UTC)"] || r["Updated At"] || r["updated_at"] || r._updated_raw || r._updated);
    const updatedDt = parseStrictUTCDate(updatedRaw) || createdDt;

    const type = String(r.Type || r.type || "").trim();
    const status = String(r.Status || r.status || "").trim();

    const sendAmt = num(r["Funds To Send Amount"] ?? r["Funds To Send"]);
    const sendCur = String(r["Funds To Send Currency"] ?? "").trim().toUpperCase();
    const recAmt = num(r["Funds To Receive Amount"] ?? r["Funds To Receive"]);
    const recCur = String(r["Funds To Receive Currency"] ?? "").trim().toUpperCase();

    let monOp = "USDC";
    if (sendCur && sendCur !== "USDC") monOp = sendCur;
    else if (recCur && recCur !== "USDC") monOp = recCur;

    const peerComm = num(r["Peer Commission"] ?? r["peer_commission"]);
    const serviceFee = num(r["Service Fee"] ?? r["service_fee"]);
    const exchangeRateNum = num(r["Exchange Rate"] ?? r["exchange_rate"]);
    const netExchangeRateNum = num(r["Net Exchange Rate"] ?? r["net_exchange_rate"] ?? r.Net_Exchange_Rate);
    const mainBalanceNum = num(r["Main Balance"] ?? r["main_balance"] ?? r.Main_Balance_Num);

    const rawAcceptor = r["Is Acceptor"] ?? r["is_acceptor"] ?? r.Is_Acceptor_Bool;
    const isAcceptorBool = String(rawAcceptor).trim().toLowerCase() === "true" || rawAcceptor === true || peerComm > 0;

    const rawMethod = String(r["Payment Method Raw"] ?? r["Payment Method"] ?? r["payment_method"] ?? "").trim();
    const method = canonicalMethod(rawMethod);
    // Solo sumar tarifa fija de cajero si realmente operó como Cajero P2P (Is Acceptor)
    const fixedFee = isAcceptorBool ? getFixedFee(method, type) : 0.0;
    const gananciaTotal = peerComm + fixedFee;

    const c = getDateComponentsInTz(createdDt, timezoneMode);
    const y = c.year;
    const m = c.month;
    const dia = c.day;
    const q = Math.ceil(m / 3);

    processed.push({
      ...r,
      _created_raw: typeof createdRaw === "string" ? createdRaw : formatDisplayDate(createdDt, true),
      _updated_raw: typeof updatedRaw === "string" ? updatedRaw : formatDisplayDate(updatedDt, true),
      _created: createdDt,
      _updated: updatedDt,
      Año: y,
      Mes_Num: m,
      Dia: dia,
      Hora: c.hour,
      Weekday: c.weekday,
      Trimestre: `Q${q}`,
      Periodo_Key: `${y}-${String(m).padStart(2, "0")}`,
      Periodo_Label: `${MESES_LARGOS(m)} ${y}`,
      Mes_Eje: `${MESES_CORTOS[m]} ${y}`,
      Type: type,
      Status: status,
      Moneda_Op: monOp,
      Is_Acceptor_Bool: isAcceptorBool,
      Main_Balance_Num: mainBalanceNum,
      "Payment Method": method,
      "Payment Method Raw": rawMethod,
      "Funds To Send Amount": sendAmt,
      "Funds To Send Currency": sendCur,
      "Funds To Receive Amount": recAmt,
      "Funds To Receive Currency": recCur,
      "Peer Commission": peerComm,
      Comision_Fija_USD: fixedFee,
      Ganancia_Total_USDC: gananciaTotal,
      "Service Fee": serviceFee,
      "Exchange Rate": exchangeRateNum,
      "Net Exchange Rate": netExchangeRateNum,
      Net_Exchange_Rate: netExchangeRateNum,
      Duracion_Min: Math.max(0, (updatedDt - createdDt) / 60000)
    });
  }

  processed.sort((a,b) => b._created - a._created);
  processedOps = processed;
  rebuildMetricIndex();

  syncPeriodSelectors();
  renderActiveTab();
  updateHeaderPill();
  if (options.saveCache !== false) saveDashboardCache(options.fromCache ? "Caché" : "Drive");
}

function MESES_LARGOS(m) { return MESES[m] || ""; }

function getTzLabel(mode = timezoneMode) {
  if (mode === "UTC") return "UTC (Exacta CSV)";
  if (mode === "ESPAÑA") return "España (CET/CEST)";
  if (mode === "PERU") return "Perú (UTC-5)";
  return mode;
}

function updateHeaderPill() {
  const comp = metricIndex.completed || [];
  const attempts = metricIndex.attempts || [];
  const personalCount = (metricIndex.personalClientOps || []).length;
  const ops = `${comp.length} P2P${!onlyAcceptorMode && personalCount ? ` (+${personalCount} pers.)` : ""}`;
  const opsEl = $("#statOpsCount");
  if (opsEl) opsEl.textContent = ops;

  const bal = metricIndex.mainBalance || 0;
  const balFormatted = bal > 0 ? `$${bal.toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} USDC` : "— USDC";
  const balEl = $("#statMainBalance");
  if (balEl) balEl.textContent = balFormatted;
  const menuBalEl = $("#statMenuBalance");
  if (menuBalEl) menuBalEl.textContent = balFormatted;

  const convRate = attempts.length > 0 ? ((comp.length / attempts.length) * 100).toFixed(1) + "%" : "—";
  const convEl = $("#statConversionRate");
  if (convEl) convEl.textContent = `${convRate} (${comp.length}/${attempts.length})`;

  const last = comp[0]?._created || processedOps[0]?._created;
  const lastText = last ? formatDisplayDate(last, true) : "—";
  const lastEl = $("#statLastMoveValue");
  if (lastEl) lastEl.textContent = `${timezoneMode} · ${lastText}`;

  const tz = $("#menuTimezoneText");
  if (tz) tz.textContent = `Hora: ${getTzLabel(timezoneMode)}`;

  const accEl = $("#menuAcceptorText");
  if (accEl) accEl.textContent = onlyAcceptorMode ? "Modo: Solo Cajero P2P (Is Acceptor)" : "Modo: Todas (+Personales)";
}



window.toggleAcceptorMode = function() {
  onlyAcceptorMode = !onlyAcceptorMode;
  localStorage.setItem("airtm_acceptor_mode", onlyAcceptorMode ? "ACCEPTOR" : "ALL");
  rebuildMetricIndex();
  syncPeriodSelectors();
  updateHeaderPill();
  renderActiveTab();
  toast(onlyAcceptorMode ? "🛡️ Filtrando solo operaciones de Cajero P2P (Is Acceptor)" : "📋 Mostrando todas las operaciones (incluye personales)");
};

function calculateContextRates(df) {
  const eurOps = df.filter(x => x.Moneda_Op === "EUR");
  const penOps = df.filter(x => x.Moneda_Op === "PEN");

  const calcRate = (arr, opType) => {
    const subset = arr.filter(x => x.Type === opType);
    if (!subset.length) return 0;
    const totalFiat = subset.reduce((sum, x) => sum + (opType === "Agregar" ? num(x["Funds To Send Amount"]) : num(x["Funds To Receive Amount"])), 0);
    const totalUSDC = subset.reduce((sum, x) => sum + (opType === "Agregar" ? num(x["Funds To Receive Amount"]) : num(x["Funds To Send Amount"])), 0);
    return totalUSDC > 0 ? (totalFiat / totalUSDC) : 0;
  };

  const addE = calcRate(eurOps, "Agregar");
  const retE = calcRate(eurOps, "Retirar");
  const addP = calcRate(penOps, "Agregar");
  const retP = calcRate(penOps, "Retirar");

  const addERounded = addE > 0 ? +addE.toFixed(3) : 0.859;
  const retERounded = retE > 0 ? +retE.toFixed(3) : 0.927;
  const eurMean = (addE > 0 && retE > 0) ? +((addERounded + retERounded) / 2).toFixed(3) : (addERounded || retERounded || 0.893);

  const addPRounded = addP > 0 ? +addP.toFixed(3) : 0;
  const retPRounded = retP > 0 ? +retP.toFixed(3) : 3.520;
  const penMean = (addP > 0 && retP > 0) ? +((addPRounded + retPRounded) / 2).toFixed(3) : (retPRounded || addPRounded || 3.520);

  return {
    eur: eurMean,
    pen: penMean,
    addE: addERounded,
    retE: retERounded,
    addP: addPRounded,
    retP: retPRounded
  };
}

function computeMetrics(dfAll) {
  const cacheKey = `${dataVersion}|${timezoneMode}|${onlyAcceptorMode}|${currentGranularity}|${$("#period")?.value || ""}|${$("#day")?.value || ""}|${$("#dateFrom")?.value || ""}|${$("#dateTo")?.value || ""}`;
  if (metricCache.has(cacheKey)) return metricCache.get(cacheKey);

  const completed = metricIndex.completed.length ? metricIndex.completed : dfAll.filter(x => x.Status === "Completada" && (x.Type === "Agregar" || x.Type === "Retirar"));
  const attempts = metricIndex.attempts.length ? metricIndex.attempts : dfAll.filter(x => x.Type === "Agregar" || x.Type === "Retirar");

  if (!completed.length) return { empty: true, completed: [], attempts: [] };

  const rate = metricIndex.rate || calculateContextRates(completed);

  let current = completed;
  const pVal = $("#period").value;
  const dVal = $("#day").value;
  const dFrom = $("#dateFrom").value;
  const dTo = $("#dateTo").value;

  const opIsoDate = x => `${x.Año}-${String(x.Mes_Num).padStart(2, "0")}-${String(x.Dia).padStart(2, "0")}`;

  if (currentGranularity === "Rango" && dFrom && dTo) {
    current = completed.filter(x => {
      const iso = opIsoDate(x);
      return iso >= dFrom && iso <= dTo;
    });
  } else if (currentGranularity === "Mensual" && pVal && pVal !== "all") {
    current = dVal && dVal !== "Todos"
      ? (metricIndex.byDay.get(`${pVal}-${String(parseInt(dVal, 10)).padStart(2,"0")}`) || [])
      : (metricIndex.byMonth.get(pVal) || []);
  } else if (currentGranularity === "Trimestral" && pVal && pVal !== "all") {
    current = metricIndex.byQuarter.get(pVal) || [];
  } else if (currentGranularity === "Anual" && pVal && pVal !== "all") {
    current = metricIndex.byYear.get(pVal) || [];
  }

  const eur = current.filter(x => x.Moneda_Op === "EUR");
  const pen = current.filter(x => x.Moneda_Op === "PEN");

  const ea = eur.filter(x => x.Type === "Agregar");
  const er = eur.filter(x => x.Type === "Retirar");
  const pa = pen.filter(x => x.Type === "Agregar");
  const pr = pen.filter(x => x.Type === "Retirar");

  const eurIn = er.reduce((s, x) => s + num(x["Funds To Receive Amount"]), 0);
  const eurOut = ea.reduce((s, x) => s + num(x["Funds To Send Amount"]), 0);
  const penIn = pr.reduce((s, x) => s + num(x["Funds To Receive Amount"]), 0);
  const penOut = pa.reduce((s, x) => s + num(x["Funds To Send Amount"]), 0);

  const tcAE = ea.reduce((s, x) => s + num(x["Funds To Receive Amount"]), 0) > 0 ? (eurOut / ea.reduce((s, x) => s + num(x["Funds To Receive Amount"]), 0)) : rate.addE;
  const tcRE = er.reduce((s, x) => s + num(x["Funds To Send Amount"]), 0) > 0 ? (eurIn / er.reduce((s, x) => s + num(x["Funds To Send Amount"]), 0)) : rate.retE;
  const tcAP = pa.reduce((s, x) => s + num(x["Funds To Receive Amount"]), 0) > 0 ? (penOut / pa.reduce((s, x) => s + num(x["Funds To Receive Amount"]), 0)) : rate.addP;
  const tcRP = pr.reduce((s, x) => s + num(x["Funds To Send Amount"]), 0) > 0 ? (penIn / pr.reduce((s, x) => s + num(x["Funds To Send Amount"]), 0)) : rate.retP;

  const spreadE = tcAE > 0 && tcRE > 0 ? ((tcRE - tcAE) / tcAE) * 100 : 0;
  const spreadP = tcAP > 0 && tcRP > 0 ? ((tcRP - tcAP) / tcAP) * 100 : 0;

  const totalCommUSDC = current.reduce((s, x) => s + x.Ganancia_Total_USDC, 0);
  const commEUR_USDC = eur.reduce((s, x) => s + x.Ganancia_Total_USDC, 0);
  const commPEN_USDC = pen.reduce((s, x) => s + x.Ganancia_Total_USDC, 0);

  const dayGains = {};
  const monthGains = {};
  completed.forEach(x => {
    const dK = formatDisplayDate(x._created);
    dayGains[dK] = (dayGains[dK] || 0) + x.Ganancia_Total_USDC;
    monthGains[x.Periodo_Key] = (monthGains[x.Periodo_Key] || 0) + x.Ganancia_Total_USDC;
  });

  const bestDay = Object.entries(dayGains).sort((a,b) => b[1] - a[1])[0] || ["—", 0];
  const bestMonth = Object.entries(monthGains).sort((a,b) => b[1] - a[1])[0] || ["—", 0];
  const histDaysCount = Object.keys(dayGains).length || 1;
  const histTotalComm = completed.reduce((s, x) => s + x.Ganancia_Total_USDC, 0);
  const histDailyAvg = histTotalComm / histDaysCount;

  let compGainAnt = 0;
  let compOpsAnt = 0;
  let compLabel = "periodo anterior";

  if (currentGranularity === "Mensual" && pVal && pVal.includes("-")) {
    const [y, mStr] = pVal.split("-");
    const prevDate = new Date(Date.UTC(+y, +mStr - 2, 1));
    const prevKey = `${prevDate.getUTCFullYear()}-${String(prevDate.getUTCMonth() + 1).padStart(2, "0")}`;
    const maxDayInCur = Math.max(...current.map(x => x.Dia), 1);
    const prevOps = completed.filter(x => x.Periodo_Key === prevKey && (dVal !== "Todos" ? x.Dia === +dVal : x.Dia <= maxDayInCur));
    compGainAnt = prevOps.reduce((s, x) => s + x.Ganancia_Total_USDC, 0) * rate.eur;
    compOpsAnt = prevOps.length;
    compLabel = `mes anterior (${prevKey})`;
  } else if (currentGranularity === "Trimestral" && pVal && pVal.includes("-")) {
    const [yStr, qStr] = pVal.split("-");
    const y = parseInt(yStr, 10);
    const qNum = parseInt(qStr.replace("Q", ""), 10);
    const prevQ = qNum === 1 ? 4 : qNum - 1;
    const prevY = qNum === 1 ? y - 1 : y;
    const prevKey = `${prevY}-Q${prevQ}`;
    const prevOps = completed.filter(x => `${x.Año}-${x.Trimestre}` === prevKey);
    compGainAnt = prevOps.reduce((s, x) => s + x.Ganancia_Total_USDC, 0) * rate.eur;
    compOpsAnt = prevOps.length;
    compLabel = `trimestre anterior (${prevKey})`;
  } else if (currentGranularity === "Anual" && pVal && pVal !== "all") {
    const prevYear = parseInt(pVal, 10) - 1;
    const prevOps = completed.filter(x => x.Año === prevYear);
    compGainAnt = prevOps.reduce((s, x) => s + x.Ganancia_Total_USDC, 0) * rate.eur;
    compOpsAnt = prevOps.length;
    compLabel = `año anterior (${prevYear})`;
  } else if (currentGranularity === "Rango" && dFrom && dTo) {
    const fromTime = new Date(`${dFrom}T00:00:00Z`).getTime();
    const toTime = new Date(`${dTo}T00:00:00Z`).getTime();
    const spanDays = Math.max(1, Math.round((toTime - fromTime) / 86400000) + 1);
    const prevToDt = new Date(fromTime - 86400000);
    const prevFromDt = new Date(fromTime - spanDays * 86400000);
    const prevFromIso = prevFromDt.toISOString().slice(0, 10);
    const prevToIso = prevToDt.toISOString().slice(0, 10);
    const prevOps = completed.filter(x => {
      const iso = opIsoDate(x);
      return iso >= prevFromIso && iso <= prevToIso;
    });
    compGainAnt = prevOps.reduce((s, x) => s + x.Ganancia_Total_USDC, 0) * rate.eur;
    compOpsAnt = prevOps.length;
    compLabel = "rango equivalente previo";
  }

  const curGainEUR = totalCommUSDC * rate.eur;
  const diffGainPct = compGainAnt > 0 ? ((curGainEUR - compGainAnt) / compGainAnt) * 100 : (compOpsAnt > 0 ? -100 : 0);
  const diffOpsPct = compOpsAnt > 0 ? ((current.length - compOpsAnt) / compOpsAnt) * 100 : 0;

  const totalDaysInMonth = new Date(Date.UTC(current[0]?.Año || 2026, current[0]?.Mes_Num || 10, 0)).getUTCDate();
  const maxDayTracked = Math.max(...current.map(x => x.Dia), 1);
  const nowParts = getDateComponentsInTz(new Date(), timezoneMode);
  const currentMonthKeyNow = `${nowParts.year}-${String(nowParts.month).padStart(2, "0")}`;
  const monthsInScope = Math.max(new Set(current.map(x => x.Periodo_Key)).size, 1);
  const isFullMonthView = currentGranularity === "Mensual" && (!dVal || dVal === "Todos");
  const isCurrentCalendarMonth = isFullMonthView && pVal === currentMonthKeyNow;

  // Objetivo mensual dinámico basado en el historial (media de hasta los últimos 6 meses cerrados)
  const closedMonthEntries = Object.entries(monthGains)
    .filter(([k, val]) => k !== currentMonthKeyNow && val > 0)
    .sort((a, b) => b[0].localeCompare(a[0]))
    .slice(0, 6);
  const refMonthEntries = closedMonthEntries.length
    ? closedMonthEntries
    : Object.entries(monthGains).filter(([, val]) => val > 0).sort((a, b) => b[0].localeCompare(a[0])).slice(0, 6);
  const histMonthlyAvgEUR = refMonthEntries.length
    ? (refMonthEntries.reduce((s, [, v]) => s + v, 0) / refMonthEntries.length) * rate.eur
    : 366;
  const dynamicMonthlyGoalEUR = Math.max(50, Math.round(histMonthlyAvgEUR / 5) * 5);
  const goalBasisMonths = refMonthEntries.length;

  let projMonthlyEUR = curGainEUR;
  if (isFullMonthView) {
    if (isCurrentCalendarMonth) {
      const elapsedDays = Math.max(nowParts.day, maxDayTracked, 1);
      projMonthlyEUR = (curGainEUR / elapsedDays) * totalDaysInMonth;
    } else {
      projMonthlyEUR = curGainEUR;
    }
  } else {
    projMonthlyEUR = curGainEUR / monthsInScope;
  }
  const totalVolumeMovidoEUR = eurIn + eurOut + (penIn + penOut) / (rate.pen || 3.52) * rate.eur;
  const marginOverVol = totalVolumeMovidoEUR > 0 ? (curGainEUR / totalVolumeMovidoEUR) * 100 : 0;

  const result = {
    empty: false,
    completed,
    attempts,
    current,
    eur, pen,
    ea, er, pa, pr,
    rate,
    eurIn, eurOut,
    penIn, penOut,
    tcAE, tcRE, tcAP, tcRP,
    spreadE, spreadP,
    totalCommUSDC,
    commEUR_USDC,
    commPEN_USDC,
    globalEUR: curGainEUR,
    globalPEN: commPEN_USDC * rate.pen,
    ops: current.length,
    activeDays: Math.max(new Set(current.map(x => `${x.Año}-${x.Mes_Num}-${x.Dia}`)).size, 1),
    diffGainPct,
    diffOpsPct,
    compGainAnt,
    compOpsAnt,
    compLabel,
    bestDay,
    bestMonth,
    histDailyAvg,
    projMonthlyEUR,
    marginOverVol,
    totalDaysInMonth,
    monthsInScope,
    isFullMonthView,
    isCurrentCalendarMonth,
    dynamicMonthlyGoalEUR,
    goalBasisMonths
  };
  metricCache.set(cacheKey, result);
  return result;
}

function formatPeriodHumanLabel(key, granularity = currentGranularity) {
  if (!key || key === "all") return "Histórico Completo";
  if (granularity === "Mensual" && key.includes("-")) {
    const [y, m] = key.split("-");
    return `${MESES_CORTOS[parseInt(m, 10)] || m} ${y}`;
  }
  if (granularity === "Trimestral" && key.includes("-")) {
    const [y, q] = key.split("-");
    const qSub = { Q1: "Ene–Mar", Q2: "Abr–Jun", Q3: "Jul–Sep", Q4: "Oct–Dic" }[q] || "";
    return `${q} ${y}${qSub ? ' · ' + qSub : ''}`;
  }
  if (granularity === "Anual") {
    return `Año ${key}`;
  }
  return key;
}

function syncPeriodSelectors() {
  const pSel = $("#period");
  const dRange = $("#dateRangeBox");
  const vPeriodWrap = $("#visualPeriodWrap");
  const vPeriodRail = $("#visualPeriodRail");
  const vDayWrap = $("#visualDayWrap");
  const stepper = $("#periodStepper");
  const yearSelBox = $("#hubYearSelector");

  if (dRange) dRange.style.display = "none";
  if (vPeriodWrap) vPeriodWrap.style.display = "block";
  if (vDayWrap) vDayWrap.style.display = "none";
  if (stepper) stepper.style.display = "inline-flex";
  if (yearSelBox) yearSelBox.style.display = "none";

  const comp = metricIndex.completed && metricIndex.completed.length
    ? metricIndex.completed
    : processedOps.filter(x => x.Status === "Completada" && (x.Type === "Agregar" || x.Type === "Retirar"));

  if (!comp.length) {
    pSel.innerHTML = '<option value="all">Sin periodos</option>';
    if (vPeriodRail) vPeriodRail.innerHTML = '<div class="visual-chip empty">Sin datos cargados</div>';
    if ($("#stepperCurrentLabel")) $("#stepperCurrentLabel").textContent = "Sin datos";
    return;
  }

  const allYears = [...new Set(comp.map(x => String(x.Año)))].sort().reverse();
  if (!selectedHubYear || !allYears.includes(String(selectedHubYear))) {
    selectedHubYear = allYears[0]; // Por defecto preselecciona este año (ej. 2026)
  }

  const prevVal = pSel.value;
  pSel.innerHTML = "";

  const populateOptions = keys => {
    keys.forEach(k => {
      const opt = document.createElement("option");
      opt.value = k;
      opt.textContent = k;
      pSel.appendChild(opt);
    });
    if (keys.includes(prevVal)) pSel.value = prevVal;
    else if (keys.length) pSel.value = keys[0];
  };

  const renderYearPills = () => {
    if (!yearSelBox || allYears.length <= 1) return;
    yearSelBox.style.display = "inline-flex";
    yearSelBox.innerHTML = allYears.map(yr => `
      <button type="button" class="${String(yr) === String(selectedHubYear) ? 'active' : ''}" onclick="selectHubYear('${yr}')">${yr}</button>
    `).join("");
  };

  if (currentGranularity === "Mensual") {
    if (vDayWrap) vDayWrap.style.display = "block";
    renderYearPills();
    const allKeys = [...new Set(comp.map(x => x.Periodo_Key))].sort().reverse();
    populateOptions(allKeys);
    // Si el valor actual pertenece a otro año distinto al selectedHubYear, sincronizar al primer mes del selectedHubYear
    const currentKeyYear = pSel.value.split("-")[0];
    if (currentKeyYear !== String(selectedHubYear)) {
      const firstOfYear = allKeys.find(k => k.startsWith(`${selectedHubYear}-`));
      if (firstOfYear) pSel.value = firstOfYear;
    }
    const yearKeys = allKeys.filter(k => k.startsWith(`${selectedHubYear}-`));
    renderVisualPeriodRail(yearKeys, comp);
    syncDaySelector();
  } else if (currentGranularity === "Trimestral") {
    renderYearPills();
    const allKeys = [...new Set(comp.map(x => `${x.Año}-${x.Trimestre}`))].sort().reverse();
    populateOptions(allKeys);
    const currentKeyYear = pSel.value.split("-")[0];
    if (currentKeyYear !== String(selectedHubYear)) {
      const firstOfYear = allKeys.find(k => k.startsWith(`${selectedHubYear}-`));
      if (firstOfYear) pSel.value = firstOfYear;
    }
    const yearKeys = allKeys.filter(k => k.startsWith(`${selectedHubYear}-`));
    renderVisualPeriodRail(yearKeys, comp);
  } else if (currentGranularity === "Anual") {
    const keys = allYears;
    populateOptions(keys);
    renderVisualPeriodRail(keys, comp);
  } else if (currentGranularity === "Histórico") {
    pSel.innerHTML = '<option value="all">Histórico Completo</option>';
    if (stepper) stepper.style.display = "none";
    renderVisualPeriodRail(["all"], comp);
  } else if (currentGranularity === "Rango") {
    if (vPeriodWrap) vPeriodWrap.style.display = "none";
    if (stepper) stepper.style.display = "none";
    if (dRange) dRange.style.display = "flex";
    if (!$("#dateFrom").value && !$("#dateTo").value && comp.length) {
      applyQuickDateRange(30, false);
    }
  }
  updateStepperUI();
}

window.selectHubYear = function(yr) {
  selectedHubYear = String(yr);
  const pSel = $("#period");
  if (pSel) {
    const matchingOpt = [...pSel.options].find(o => o.value.startsWith(`${selectedHubYear}-`));
    if (matchingOpt) pSel.value = matchingOpt.value;
  }
  $("#day").value = "Todos";
  syncPeriodSelectors();
  renderActiveTab();
};

function renderVisualPeriodRail(keys, comp) {
  const rail = $("#visualPeriodRail");
  if (!rail) return;
  const activeKey = $("#period")?.value;

  if (currentGranularity === "Histórico") {
    const totGain = comp.reduce((s, x) => s + x.Ganancia_Total_USDC, 0);
    const minDate = formatDisplayDate(comp[comp.length - 1]?._created);
    const maxDate = formatDisplayDate(comp[0]?._created);
    rail.innerHTML = `
      <div class="visual-chip active historic-banner">
        <div class="vchip-main">🌐 Histórico Completo · ${minDate} → ${maxDate}</div>
        <div class="vchip-sub"><b>${comp.length} operaciones P2P</b> · Ganancia acumulada: <span style="color:var(--green);font-weight:800">+$${totGain.toFixed(2)} USDC</span></div>
      </div>
    `;
    return;
  }

  const htmlParts = [];

  keys.forEach(k => {
    let subset = [];
    let title = k;
    let subtitle = "";

    if (currentGranularity === "Mensual") {
      subset = metricIndex.byMonth.get(k) || [];
      const [y, m] = k.split("-");
      title = `${MESES_LARGOS(parseInt(m, 10))}`;
      subtitle = y;
    } else if (currentGranularity === "Trimestral") {
      subset = metricIndex.byQuarter.get(k) || [];
      const [y, q] = k.split("-");
      const qMonths = { Q1: "Ene–Mar", Q2: "Abr–Jun", Q3: "Jul–Sep", Q4: "Oct–Dic" }[q] || "";
      title = `${q} · ${qMonths}`;
      subtitle = y;
    } else if (currentGranularity === "Anual") {
      subset = metricIndex.byYear.get(k) || [];
      title = `Año ${k}`;
      const monthsActive = new Set(subset.map(x => x.Mes_Num)).size;
      subtitle = `${monthsActive} meses act.`;
    }

    const gain = subset.reduce((s, x) => s + x.Ganancia_Total_USDC, 0);
    const isAct = k === activeKey;

    htmlParts.push(`
      <button type="button" class="visual-chip ${isAct ? 'active' : ''}" data-period="${k}" onclick="selectVisualPeriod('${k}')">
        <div class="vchip-top">
          <span class="vchip-title">${title}</span>
          ${subtitle ? `<span class="vchip-year">${subtitle}</span>` : ''}
        </div>
        <div class="vchip-bottom">
          <span class="vchip-gain">+$${gain.toFixed(0)}</span>
          <span class="vchip-ops">${subset.length} ops</span>
        </div>
      </button>
    `);
  });

  rail.innerHTML = htmlParts.join("");
  requestAnimationFrame(() => {
    const activeEl = rail.querySelector(".visual-chip.active");
    if (activeEl) activeEl.scrollIntoView({ behavior: "smooth", inline: "center", block: "nearest" });
  });
}

function syncDaySelector() {
  const dSel = $("#day");
  const pVal = $("#period").value;
  const prevVal = dSel.value;
  const dayRail = $("#visualDayRail");
  dSel.innerHTML = '<option value="Todos">Todos</option>';

  if (currentGranularity !== "Mensual" || !pVal) {
    if (dayRail) dayRail.innerHTML = "";
    return;
  }

  const comp = metricIndex.byMonth.get(pVal) || [];
  const dayStats = {};
  comp.forEach(x => {
    if (!dayStats[x.Dia]) dayStats[x.Dia] = { ops: 0, gain: 0, wk: x.Weekday };
    dayStats[x.Dia].ops += 1;
    dayStats[x.Dia].gain += x.Ganancia_Total_USDC;
  });

  const days = Object.keys(dayStats).map(Number).sort((a, b) => a - b);
  days.forEach(d => {
    const opt = document.createElement("option");
    opt.value = String(d);
    opt.textContent = `Día ${d}`;
    dSel.appendChild(opt);
  });

  const activeDay = days.map(String).includes(prevVal) ? prevVal : "Todos";
  dSel.value = activeDay;

  if (dayRail) {
    const wkShort = ["Dom", "Lun", "Mar", "Mié", "Jue", "Vie", "Sáb"];
    const totalMonthGain = comp.reduce((s, x) => s + x.Ganancia_Total_USDC, 0);
    const allChip = `
      <button type="button" class="day-pill-chip all-days ${activeDay === 'Todos' ? 'active' : ''}" onclick="selectVisualDay('Todos')">
        <span class="dpill-top">TODOS</span>
        <span class="dpill-num">${comp.length} ops</span>
        <span class="dpill-gain">+$${totalMonthGain.toFixed(0)}</span>
      </button>
    `;

    const dayChips = days.map(d => {
      const st = dayStats[d];
      const isAct = String(d) === String(activeDay);
      const dayName = wkShort[st.wk] || "Día";
      return `
        <button type="button" class="day-pill-chip ${isAct ? 'active' : ''}" data-day="${d}" onclick="selectVisualDay('${d}')">
          <span class="dpill-top">${dayName}</span>
          <span class="dpill-num">${String(d).padStart(2, '0')}</span>
          <span class="dpill-gain">+$${st.gain.toFixed(1)}</span>
        </button>
      `;
    }).join("");

    dayRail.innerHTML = allChip + dayChips;
    requestAnimationFrame(() => {
      const actEl = dayRail.querySelector(".day-pill-chip.active");
      if (actEl && activeDay !== "Todos") actEl.scrollIntoView({ behavior: "smooth", inline: "center", block: "nearest" });
    });
  }
}

window.selectVisualPeriod = function(val) {
  const pSel = $("#period");
  if (!pSel) return;
  pSel.value = val;
  $("#day").value = "Todos";
  syncPeriodSelectors();
  renderActiveTab();
};

window.selectVisualDay = function(dayVal) {
  const dSel = $("#day");
  if (!dSel) return;
  // Si el usuario vuelve a tocar el mismo día activo, regresa automáticamente a "Todos"
  if (dayVal !== "Todos" && dSel.value === String(dayVal)) {
    dSel.value = "Todos";
  } else {
    dSel.value = String(dayVal);
  }
  syncDaySelector();
  updateStepperUI();
  renderActiveTab();
};

window.stepPeriod = function(delta) {
  const pSel = $("#period");
  if (!pSel || !pSel.options.length) return;
  const nextIdx = pSel.selectedIndex + delta;
  if (nextIdx >= 0 && nextIdx < pSel.options.length) {
    pSel.selectedIndex = nextIdx;
    const newVal = pSel.value;
    if (newVal && newVal.includes("-")) {
      selectedHubYear = newVal.split("-")[0];
    }
    $("#day").value = "Todos";
    syncPeriodSelectors();
    renderActiveTab();
  }
};

function updateStepperUI() {
  const pSel = $("#period");
  const dSel = $("#day");
  const lbl = $("#stepperCurrentLabel");
  const prevBtn = $("#stepPrevBtn");
  const nextBtn = $("#stepNextBtn");
  if (!pSel || !lbl) return;

  const curVal = pSel.value;
  let text = formatPeriodHumanLabel(curVal, currentGranularity);
  if (currentGranularity === "Mensual" && dSel && dSel.value && dSel.value !== "Todos") {
    text += ` · Día ${dSel.value}`;
  }
  lbl.textContent = text;

  if (prevBtn) prevBtn.disabled = pSel.selectedIndex >= pSel.options.length - 1;
  if (nextBtn) nextBtn.disabled = pSel.selectedIndex <= 0;
}

window.applyQuickDateRange = function(preset, triggerRender = true) {
  const comp = metricIndex.completed || [];
  const latestDt = comp[0]?._created || new Date();
  const toY = latestDt.getUTCFullYear();
  const toM = String(latestDt.getUTCMonth() + 1).padStart(2, "0");
  const toD = String(latestDt.getUTCDate()).padStart(2, "0");
  const toStr = `${toY}-${toM}-${toD}`;

  let fromStr = toStr;
  if (preset === "YTD") {
    fromStr = `${toY}-01-01`;
  } else {
    const daysBack = parseInt(preset, 10) || 30;
    const fromDt = new Date(latestDt.getTime() - (daysBack - 1) * 86400000);
    const fY = fromDt.getUTCFullYear();
    const fM = String(fromDt.getUTCMonth() + 1).padStart(2, "0");
    const fD = String(fromDt.getUTCDate()).padStart(2, "0");
    fromStr = `${fY}-${fM}-${fD}`;
  }

  $("#dateFrom").value = fromStr;
  $("#dateTo").value = toStr;
  $$(".range-preset-chip").forEach(btn => {
    btn.classList.toggle("active", btn.textContent.includes(preset === "YTD" ? "Este Año" : `${preset}d`));
  });
  syncDateRangeUI();
  if (triggerRender) renderActiveTab();
};

function syncDateRangeUI() {
  const dBox = $("#dateRangeBox");
  if (!dBox) return;
  if ($("#dateFrom").value || $("#dateTo").value) {
    dBox.classList.add("active");
  } else {
    dBox.classList.remove("active");
  }
}

function renderGeneralView(m) {
  if (m.empty) {
    $("#view-general").innerHTML = renderEmptyState();
    return;
  }

  const curGainEUR = m.globalEUR;
  const commTotalUSDC = m.totalCommUSDC;
  const commEUR_EUR = m.commEUR_USDC * m.rate.eur;
  const commPEN_PEN = m.globalPEN;
  const totalOps = m.ops;
  const avgOp = totalOps ? (commTotalUSDC / totalOps) : 0;
  const dailyPace = m.activeDays ? (commTotalUSDC / m.activeDays) : 0;

  const pVal = $("#period").value;
  const dVal = $("#day")?.value;
  const latestMonthKey = (m.completed[0] && m.completed[0].Periodo_Key) || "";
  const bizumScopeOps = (currentGranularity === "Mensual" && pVal && pVal !== "all")
    ? (metricIndex.byMonth.get(pVal) || m.current)
    : m.completed.filter(x => x.Periodo_Key === latestMonthKey);
  const bizumOps = bizumScopeOps.filter(x => (x["Payment Method"] || "").toLowerCase().includes("bizum"));
  const bizumRecibidos = bizumOps.filter(x => x.Type === "Retirar").length;
  const bizumEnviosVol = bizumOps.filter(x => x.Type === "Agregar").reduce((s, x) => s + num(x["Funds To Send Amount"]), 0);
  const bizumRecPct = Math.min(100, (bizumRecibidos / 60) * 100);
  const bizumEnvPct = Math.min(100, (bizumEnviosVol / 5000) * 100);
  const bizumRecLeft = Math.max(0, 60 - bizumRecibidos);
  const bizumEnvLeft = Math.max(0, 5000 - bizumEnviosVol);
  const bizumRecClass = bizumRecPct >= 90 ? "red" : (bizumRecPct >= 70 ? "orange" : "green");
  const bizumEnvClass = bizumEnvPct >= 90 ? "red" : (bizumEnvPct >= 70 ? "orange" : "green");
  const bizumRecColor = bizumRecPct >= 90 ? "var(--red)" : (bizumRecPct >= 70 ? "var(--orange)" : "var(--green)");
  const bizumEnvColor = bizumEnvPct >= 90 ? "var(--red)" : (bizumEnvPct >= 70 ? "var(--orange)" : "var(--green)");

  const pctEUR = commTotalUSDC > 0 ? (m.commEUR_USDC / commTotalUSDC) * 100 : 90.8;
  const pctPEN = commTotalUSDC > 0 ? (m.commPEN_USDC / commTotalUSDC) * 100 : 9.2;

  let chartContextTitle = "Rendimiento Diario y Acumulado";
  const isSingleDayView = currentGranularity === "Mensual" && dVal && dVal !== "Todos";
  if (isSingleDayView) {
    chartContextTitle = `⏱️ Cronología Intradía (Orden por Orden) y Acumulado · Día ${dVal} de ${m.current[0]?.Periodo_Label || pVal}`;
  } else if (currentGranularity === "Mensual") {
    chartContextTitle = `Rendimiento Diario y Acumulado · ${m.current[0]?.Periodo_Label || pVal}`;
  } else if (currentGranularity === "Trimestral") {
    chartContextTitle = `Evolución Trimestral · ${pVal}`;
  } else if (currentGranularity === "Anual") {
    chartContextTitle = `Evolución Mensual y Acumulada · Año ${pVal}`;
  } else if (currentGranularity === "Histórico") {
    chartContextTitle = "Evolución Mensual y Acumulada · Histórico Completo";
  } else if (currentGranularity === "Rango") {
    chartContextTitle = "Evolución en Rango Personalizado";
  }

  const deltaGainClass = m.diffGainPct >= 0 ? "pos" : "neg";
  const deltaGainSign = m.diffGainPct >= 0 ? "▲ +" : "▼ ";
  const deltaOpsClass = m.diffOpsPct >= 0 ? "pos" : "neg";
  const deltaOpsSign = m.diffOpsPct >= 0 ? "▲ +" : "▼ ";

  const MONTHLY_GOAL_EUR = m.dynamicMonthlyGoalEUR || 366;
  const goalMultiplier = currentGranularity === "Trimestral" ? 3 : (currentGranularity === "Anual" ? 12 : (currentGranularity === "Mensual" ? 1 : m.monthsInScope));
  const targetGoalEUR = MONTHLY_GOAL_EUR * goalMultiplier;
  const goalBasisNote = m.goalBasisMonths > 0 ? ` · Media ${m.goalBasisMonths}m` : "";
  const goalTitle = (currentGranularity === "Mensual" ? "Objetivo mensual" : (currentGranularity === "Trimestral" ? "Objetivo trimestral" : (currentGranularity === "Anual" ? "Objetivo anual" : `Objetivo (${m.monthsInScope}m)`))) + `<span style="color:var(--muted);font-weight:500;font-size:11px">${goalBasisNote}</span>`;
  const projLabel = m.isFullMonthView ? (m.isCurrentCalendarMonth ? "PROYECCIÓN MES" : "CIERRE MES") : "MEDIA MENSUAL";
  const projSub = m.isFullMonthView ? `${m.activeDays}/${m.totalDaysInMonth} días activos` : `${m.monthsInScope} ${m.monthsInScope === 1 ? 'mes' : 'meses'} · ${m.activeDays} días`;

  $("#view-general").innerHTML = `
    <!-- FILA PRINCIPAL KPI -->
    <div class="kpi-row">
      <div class="apple-kpi-card" style="border-top: 3px solid var(--blue)">
        <div class="kpi-head"><span class="kpi-label">GANANCIA GLOBAL (€)</span></div>
        <div class="kpi-value" id="kpi-global-eur">€${curGainEUR.toLocaleString('es-ES', {minimumFractionDigits: 2, maximumFractionDigits: 2})}</div>
        <div class="kpi-delta ${deltaGainClass}">${m.compGainAnt > 0 ? `${deltaGainSign}${Math.abs(m.diffGainPct).toFixed(1)}% vs ${m.compLabel}` : `Base ${m.compLabel}`}</div>
      </div>
      <div class="apple-kpi-card" style="border-top: 3px solid var(--green)">
        <div class="kpi-head"><span class="kpi-label">COMISIONES TOTALES</span></div>
        <div class="kpi-value" id="kpi-total-comm">$${commTotalUSDC.toLocaleString('es-ES', {minimumFractionDigits: 2, maximumFractionDigits: 2})}</div>
        <div class="kpi-delta ${deltaGainClass}">${m.compGainAnt > 0 ? `${deltaGainSign}${Math.abs(m.diffGainPct).toFixed(1)}% vs ${m.compLabel}` : `Base ${m.compLabel}`}</div>
      </div>
      <div class="apple-kpi-card" style="border-top: 3px solid #0071e3">
        <div class="kpi-head"><span class="kpi-label">SOLO OPS EUR</span></div>
        <div class="kpi-value" id="kpi-eur-gain">€${commEUR_EUR.toLocaleString('es-ES', {minimumFractionDigits: 2, maximumFractionDigits: 2})}</div>
        <div class="kpi-delta">${m.commEUR_USDC.toFixed(2)} USDC</div>
      </div>
      <div class="apple-kpi-card" style="border-top: 3px solid var(--orange)">
        <div class="kpi-head"><span class="kpi-label">SOLO OPS PEN</span></div>
        <div class="kpi-value" id="kpi-pen-gain">S/. ${commPEN_PEN.toLocaleString('es-ES', {minimumFractionDigits: 2, maximumFractionDigits: 2})}</div>
        <div class="kpi-delta">${m.commPEN_USDC.toFixed(2)} USDC</div>
      </div>
      <div class="apple-kpi-card" style="border-top: 3px solid var(--purple)">
        <div class="kpi-head"><span class="kpi-label">OPERACIONES P2P</span></div>
        <div class="kpi-value" id="kpi-total-ops">${totalOps}</div>
        <div class="kpi-delta ${deltaOpsClass}">${m.compOpsAnt > 0 ? `${deltaOpsSign}${Math.abs(m.diffOpsPct).toFixed(1)}% vs ${m.compLabel}` : `${totalOps} operaciones`}</div>
      </div>
    </div>

    <!-- SUB-BARRA OPERATIVA -->
    <div class="subkpi-row">
      <div class="subkpi-card">
        <div class="subkpi-icon">💰</div>
        <div class="subkpi-label">SALDO ACTUAL AIRTM</div>
        <div class="subkpi-val" id="subkpi-comm-total" style="color:var(--green)">$${(metricIndex.mainBalance || 0).toFixed(2)}</div>
        <div class="subkpi-note">Main Balance (${totalOps} ops P2P)</div>
      </div>
      <div class="subkpi-card">
        <div class="subkpi-icon">⚡</div>
        <div class="subkpi-label">GANANCIA / OPERACIÓN</div>
        <div class="subkpi-val" id="subkpi-avg-op">$${avgOp.toFixed(2)}</div>
        <div class="subkpi-note">Media por orden</div>
      </div>
      <div class="subkpi-card">
        <div class="subkpi-icon">⏱️</div>
        <div class="subkpi-label">RITMO DIARIO</div>
        <div class="subkpi-val" id="subkpi-daily-pace">$${dailyPace.toFixed(2)}</div>
        <div class="subkpi-note">${m.activeDays} días activos</div>
      </div>
      <div class="subkpi-card" title="Límite operativo mensual de recepción por Bizum (60 operaciones)">
        <div class="subkpi-icon">📥</div>
        <div class="subkpi-label">BIZUM RECIBIDOS</div>
        <div class="subkpi-val" id="subkpi-bizum-in" style="color:${bizumRecColor}">${bizumRecibidos} / 60 <span style="font-size:10px;font-weight:400">ops</span></div>
        <div class="bizum-mini-bar"><div class="bizum-mini-fill" style="width:${bizumRecPct}%;background:${bizumRecColor}"></div></div>
        <div class="subkpi-note ${bizumRecClass}">Libres: <b>${bizumRecLeft} ops</b> (${bizumRecPct.toFixed(0)}%)</div>
      </div>
      <div class="subkpi-card" title="Cupo operativo mensual de envío por Bizum (€5.000)">
        <div class="subkpi-icon">📤</div>
        <div class="subkpi-label">BIZUM ENVÍOS</div>
        <div class="subkpi-val" id="subkpi-bizum-out" style="color:${bizumEnvColor}">€${bizumEnviosVol.toFixed(0)} / 5k €</div>
        <div class="bizum-mini-bar"><div class="bizum-mini-fill" style="width:${bizumEnvPct}%;background:${bizumEnvColor}"></div></div>
        <div class="subkpi-note ${bizumEnvClass}">Libre: <b>€${bizumEnvLeft.toFixed(0)}</b> (${bizumEnvPct.toFixed(0)}%)</div>
      </div>
    </div>

    <!-- DISTRIBUCIÓN DE CARTERA (ZONA EURO / ZONA SOLES) -->
    <div class="portfolio-bar-wrap">
      <div class="portfolio-labels">
        <span style="color:var(--blue)">Zona Euro · ${pctEUR.toFixed(1)}% ($${m.commEUR_USDC.toFixed(2)} USDC)</span>
        <span style="color:var(--orange)">Zona Soles · ${pctPEN.toFixed(1)}% ($${m.commPEN_USDC.toFixed(2)} USDC)</span>
      </div>
      <div class="portfolio-progress">
        <div class="portfolio-prog-eur" style="width:${pctEUR}%"></div>
        <div class="portfolio-prog-pen" style="width:${pctPEN}%"></div>
      </div>
    </div>

    <!-- RESUMEN COMPACTO: OBJETIVO + PROYECCIÓN + MARGEN + COMPARATIVA (SIN DUPLICADOS) -->
    <div class="record-box general-pulse-card">
      <div class="general-goal-head">
        <span class="general-goal-title">${goalTitle}</span>
        <span class="general-goal-val">€${curGainEUR.toFixed(2)} <span style="color:var(--muted);font-weight:500">/ €${targetGoalEUR.toLocaleString('es-ES')} (${((curGainEUR / targetGoalEUR) * 100).toFixed(0)}%)</span></span>
      </div>
      <div class="portfolio-progress" style="height:7px;margin-top:6px">
        <div class="portfolio-prog-eur" style="width:${Math.min((curGainEUR / targetGoalEUR) * 100, 100)}%"></div>
      </div>
      <div class="general-pulse-grid">
        <div class="general-pulse-item">
          <div class="general-pulse-lbl">${projLabel}</div>
          <div class="general-pulse-val" id="proj-monthly-gain" style="color:var(--blue)">€${m.projMonthlyEUR.toFixed(2)}</div>
          <div class="general-pulse-sub">${projSub}</div>
        </div>
        <div class="general-pulse-item">
          <div class="general-pulse-lbl">MARGEN / VOLUMEN</div>
          <div class="general-pulse-val" id="proj-margin-vol">${m.marginOverVol.toFixed(2)}%</div>
          <div class="general-pulse-sub">${curGainEUR >= targetGoalEUR ? 'Meta alcanzada ✓' : `Faltan €${(targetGoalEUR - curGainEUR).toFixed(2)} meta`}</div>
        </div>
        <div class="general-pulse-item">
          <div class="general-pulse-lbl">VS ${m.compLabel.toUpperCase()}</div>
          <div class="general-pulse-val" style="color:${m.diffGainPct >= 0 ? 'var(--green)' : 'var(--red)'}">${m.compGainAnt > 0 ? `${m.diffGainPct >= 0 ? '+' : ''}${m.diffGainPct.toFixed(1)}%` : '—'}</div>
          <div class="general-pulse-sub">Ant: €${m.compGainAnt.toFixed(2)} · ${m.compOpsAnt} ops</div>
        </div>
      </div>

      <details class="general-records-details">
        <summary class="general-records-summary">
          <span>Récords históricos</span>
          <span class="general-records-hint">Mejor día $${m.bestDay[1].toFixed(2)} · Mejor mes $${m.bestMonth[1].toFixed(2)} ▾</span>
        </summary>
        <div class="record-grid" style="margin:10px 0 2px">
          <div class="record-card"><div class="record-lbl">MEJOR DÍA</div><div class="record-val" id="rec-best-day">${m.bestDay[1].toFixed(2)} USDC</div><div class="record-sub">${m.bestDay[0]}</div></div>
          <div class="record-card"><div class="record-lbl">MEJOR MES</div><div class="record-val" id="rec-best-month">${m.bestMonth[1].toFixed(2)} USDC</div><div class="record-sub">${m.bestMonth[0]}</div></div>
          <div class="record-card"><div class="record-lbl">MAYOR COMISIÓN</div><div class="record-val" id="rec-max-comm">${Math.max(...m.completed.map(x => x.Ganancia_Total_USDC), 0).toFixed(2)} USDC</div><div class="record-sub">operación individual</div></div>
          <div class="record-card"><div class="record-lbl">PROMEDIO HIST.</div><div class="record-val" id="rec-daily-avg">${m.histDailyAvg.toFixed(2)} USDC</div><div class="record-sub">${m.completed.length} ops totales</div></div>
        </div>
      </details>
    </div>

    <!-- GRÁFICO DIARIO Y ACUMULADO -->
    <div class="chart-box-card">
      <div class="chart-header">
        <div class="chart-title">${chartContextTitle}</div>
        <div class="apple-segmented">
          <button class="${mainChartCurrency === 'USDC' ? 'active' : ''}" onclick="switchMainCurrency('USDC')">USDC ($)</button>
          <button class="${mainChartCurrency === 'EUR' ? 'active' : ''}" onclick="switchMainCurrency('EUR')">Euros (€)</button>
        </div>
      </div>
      <div style="display:flex;justify-content:center;align-items:center;gap:18px;margin-bottom:8px;font-size:12px;font-weight:700;flex-wrap:wrap">
        <div style="display:flex;align-items:center;gap:7px">
          <span style="display:inline-block;width:13px;height:13px;border-radius:50%;background:#1d8cf8"></span>
          <span>Ganancia (${mainChartCurrency === 'USDC' ? '$' : '€'})</span>
        </div>
        <div style="display:flex;align-items:center;gap:7px">
          <span style="display:inline-block;width:13px;height:13px;border-radius:50%;border:3px solid #ff9500;background:#ffffff"></span>
          <span style="color:#ff9500">Acumulado (${mainChartCurrency === 'USDC' ? '$' : '€'})</span>
        </div>
      </div>
      <div id="chartTouchInspectBadge" style="display:none;text-align:center;font-size:11px;font-family:var(--font-mono);font-weight:750;margin-bottom:6px;padding:4px 10px;border-radius:999px;background:var(--surface-sub);border:1px solid var(--glass-border);color:var(--text)"></div>
      <div class="chart-canvas-wrap">
        <div class="chart-canvas-inner" id="mainChartInner">
          <canvas id="mainChartCanvas"></canvas>
        </div>
      </div>
    </div>

    <!-- SPLIT: RECIENTES + DISTRIBUCIÓN -->
    <div class="split-grid">
      <div class="chart-box-card" style="margin-bottom:0">
        <div class="chart-header"><div class="chart-title">⚡ Actividad Reciente (5 últimas)</div></div>
        <div class="recent-list" id="recentListGeneral"></div>
      </div>
      <div class="chart-box-card donut-card-v3" style="margin-bottom:0">
        <div class="chart-header" style="margin-bottom:6px">
          <div>
            <div class="chart-title">🍩 Distribución por Método</div>
            <div style="font-size:10px;color:var(--muted);margin-top:2px">Toca un método para filtrar la tabla inferior · ${totalOps} ops ($${commTotalUSDC.toFixed(2)})</div>
          </div>
          <div class="apple-segmented">
            <button type="button" class="${donutChartMetric === 'OPS' ? 'active' : ''}" onclick="switchDonutMetric('OPS')">Por Ops</button>
            <button type="button" class="${donutChartMetric === 'GAIN' ? 'active' : ''}" onclick="switchDonutMetric('GAIN')">Por Ganancia ($)</button>
          </div>
        </div>
        <div class="exec-donut-layout">
          <div class="exec-donut-canvas-box">
            <canvas id="donutChartCanvas"></canvas>
            <div class="exec-donut-center">
              <div class="exec-donut-center-val" id="donutCenterOps">${donutChartMetric === 'OPS' ? totalOps : '$' + commTotalUSDC.toFixed(0)}</div>
              <div class="exec-donut-center-lbl" id="donutCenterLbl">${donutChartMetric === 'OPS' ? 'OPERACIONES' : 'GANANCIA USDC'}</div>
              <div class="exec-donut-center-sub" id="donutCenterGain">${donutChartMetric === 'OPS' ? '+$' + commTotalUSDC.toFixed(2) + ' USDC' : totalOps + ' operaciones'}</div>
            </div>
          </div>
          <div class="exec-donut-legend" id="donutCustomLegend"></div>
        </div>
        <div class="donut-summary-footer" id="donutSummaryFooter"></div>
      </div>
    </div>

    <!-- TABLA CONSOLIDADA -->
    <div class="table-card" style="margin-top:16px">
      <div class="table-header-row">
        <div>
          <div style="font-size:14px;font-weight:750;display:flex;align-items:center;gap:8px">
            <span>📋 Historial Consolidado de Operaciones</span>
            <span id="tableCountBadge" style="font-size:10px;padding:2px 8px;border-radius:999px;background:var(--surface-sub);border:1px solid var(--glass-border);color:var(--blue);font-family:var(--font-mono)">${totalOps} ops</span>
          </div>
          <div style="font-size:10px;color:var(--muted);margin-top:2px">Importes con divisa explícita según sentido de la operación (Agregar: Fiat → USDC | Retirar: USDC → Fiat)</div>
        </div>
        <div class="table-controls-bar">
          <input type="text" id="consolidatedSearchInput" class="table-search-input" placeholder="🔍 Buscar método, monto, divisa o fecha..." oninput="filterConsolidatedTable()">
          <select id="consolidatedTypeFilter" onchange="filterConsolidatedTable()" style="height:32px;padding:0 24px 0 10px;font-size:11px;font-weight:600;border-radius:10px">
            <option value="ALL">Todos los tipos</option>
            <option value="Agregar">↓ Solo Agregar</option>
            <option value="Retirar">↑ Solo Retirar</option>
          </select>
          <button class="apple-btn" onclick="exportCSVReport()">📊 CSV</button>
          <button class="apple-btn" onclick="printReport()">📄 PDF</button>
        </div>
      </div>
      <div class="table-scroll">
        <table class="apple-data-table">
          <thead>
            <tr>
              <th>FECHA Y HORA (${getTzLabel(timezoneMode)})</th>
              <th>ZONA</th>
              <th>OPERACIÓN</th>
              <th>MÉTODO DE PAGO</th>
              <th style="text-align:right">FONDOS ENVIADOS (TÚ ENVÍAS)</th>
              <th style="text-align:right">FONDOS RECIBIDOS (TÚ RECIBES)</th>
              <th style="text-align:right">COMISIÓN VARIABLE</th>
              <th style="text-align:right">TARIFA FIJA</th>
              <th style="text-align:right">GANANCIA NETA</th>
              <th style="text-align:right">TASA / TC</th>
            </tr>
          </thead>
          <tbody id="consolidatedTableBody"></tbody>
        </table>
      </div>
    </div>
  `;

  renderRecentList(m.current.slice(0, 5));
  renderConsolidatedTable(m.current);
  initMainChart(m);
  initDonutChart(m);

  runRouletteAnimation($("#kpi-global-eur"), curGainEUR.toFixed(2), "€");
  runRouletteAnimation($("#kpi-total-comm"), commTotalUSDC.toFixed(2), "$");
  runRouletteAnimation($("#kpi-eur-gain"), commEUR_EUR.toFixed(2), "€");
  runRouletteAnimation($("#kpi-pen-gain"), commPEN_PEN.toFixed(2), "S/. ");
  runRouletteAnimation($("#kpi-total-ops"), String(totalOps));

  runRouletteAnimation($("#subkpi-comm-total"), (metricIndex.mainBalance || 0).toFixed(2), "$");
  runRouletteAnimation($("#subkpi-avg-op"), avgOp.toFixed(2), "$");
  runRouletteAnimation($("#subkpi-daily-pace"), dailyPace.toFixed(2), "$");

  runRouletteAnimation($("#rec-best-day"), m.bestDay[1].toFixed(2), "", " USDC");
  runRouletteAnimation($("#rec-best-month"), m.bestMonth[1].toFixed(2), "", " USDC");
  runRouletteAnimation($("#rec-max-comm"), Math.max(...m.completed.map(x => x.Ganancia_Total_USDC), 0).toFixed(2), "", " USDC");
  runRouletteAnimation($("#rec-daily-avg"), m.histDailyAvg.toFixed(2), "", " USDC");

  runRouletteAnimation($("#proj-monthly-gain"), m.projMonthlyEUR.toFixed(2), "€");
  runRouletteAnimation($("#proj-margin-vol"), m.marginOverVol.toFixed(2), "", "%");
}

function resolveOpCurrencies(op) {
  const isAdd = op.Type === "Agregar";
  const zoneCur = (op.Moneda_Op && op.Moneda_Op !== "USDC") ? op.Moneda_Op : "EUR";
  const rawSendCur = String(op["Funds To Send Currency"] || "").trim().toUpperCase();
  const rawRecCur = String(op["Funds To Receive Currency"] || "").trim().toUpperCase();
  const sendCur = rawSendCur || (isAdd ? zoneCur : "USDC");
  const recCur = rawRecCur || (isAdd ? "USDC" : zoneCur);
  return { isAdd, zoneCur, sendCur, recCur };
}

function formatAmountWithBadge(amount, currency, includeBadge = true) {
  const c = (currency || "USDC").toUpperCase();
  const valStr = num(amount).toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  if (!includeBadge) {
    if (c === "EUR") return `€${valStr} EUR`;
    if (c === "PEN") return `S/. ${valStr} PEN`;
    return `$${valStr} USDC`;
  }
  if (c === "EUR") {
    return `<span class="tbl-amt-cell"><span>€${valStr}</span><span class="tbl-cur-tag eur">EUR</span></span>`;
  }
  if (c === "PEN") {
    return `<span class="tbl-amt-cell"><span>S/. ${valStr}</span><span class="tbl-cur-tag pen">PEN</span></span>`;
  }
  return `<span class="tbl-amt-cell"><span>$${valStr}</span><span class="tbl-cur-tag usdc">${c}</span></span>`;
}

function renderRecentList(ops) {
  const container = $("#recentListGeneral");
  if (!container) return;
  container.innerHTML = "";
  const rateEur = metricIndex.rate?.eur || 0.893;

  ops.forEach(op => {
    const { isAdd, zoneCur, sendCur, recCur } = resolveOpCurrencies(op);
    const sendAmt = num(op["Funds To Send Amount"]);
    const recAmt = num(op["Funds To Receive Amount"]);
    const peerComm = num(op["Peer Commission"]);
    const fixedFee = num(op.Comision_Fija_USD);
    const totalGain = num(op.Ganancia_Total_USDC);
    const gainEur = totalGain * rateEur;
    const tcVal = num(op["Exchange Rate"] || op.Net_Exchange_Rate || (isAdd ? (recAmt > 0 ? sendAmt / recAmt : 0) : (sendAmt > 0 ? recAmt / sendAmt : 0)));

    const fmtPill = (amt, cur) => {
      const c = (cur || "").toUpperCase();
      const v = amt.toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
      const cls = c === "EUR" ? "eur" : (c === "PEN" ? "pen" : "usdc");
      const sym = c === "EUR" ? "€" : (c === "PEN" ? "S/. " : "$");
      return `<span class="rc2-pill-amt ${cls}">${sym}${v} <small style="opacity:0.8">${c}</small></span>`;
    };

    const sendActionLbl = "Env:";
    const recActionLbl = "Rec:";
    const tcUnit = zoneCur === "PEN" ? "S/./$" : "€/$";

    const div = document.createElement("div");
    div.className = "recent-card-v2";
    div.innerHTML = `
      <div class="rc2-top">
        <div class="rc2-identity">
          <div class="rc2-icon ${isAdd ? 'add' : 'ret'}" title="${isAdd ? 'Agregar (Compras USDC enviando Fiat)' : 'Retirar (Vendes USDC recibiendo Fiat)'}">${isAdd ? '↓' : '↑'}</div>
          <div class="rc2-title-wrap">
            <div class="rc2-method-row">
              <span class="rc2-method">${op["Payment Method"]}</span>
              <span class="badge-tag ${isAdd ? 'badge-add' : 'badge-ret'}">${op.Type}</span>
              <span class="tbl-cur-tag ${zoneCur === 'PEN' ? 'pen' : 'eur'}">${zoneCur}</span>
            </div>
            <div class="rc2-time">
              <span>🗓 ${formatDisplayDate(op._created, true)}</span>
              ${op.Duracion_Min > 0 ? `<span>· ⏱ ${op.Duracion_Min.toFixed(0)}m</span>` : ''}
            </div>
          </div>
        </div>
        <div class="rc2-profit-box">
          <div class="rc2-profit-val">+$${totalGain.toFixed(2)} <span style="font-size:10px;font-weight:700">USDC</span></div>
          <div class="rc2-profit-sub">≈ €${gainEur.toFixed(2)} · ($${peerComm.toFixed(2)} + $${fixedFee.toFixed(2)})</div>
        </div>
      </div>
      <div class="rc2-flow-bar">
        <div class="rc2-flow-steps">
          <span style="color:var(--muted);font-size:9.5px">${sendActionLbl}:</span>
          ${fmtPill(sendAmt, sendCur)}
          <span style="color:var(--muted);font-weight:800">→</span>
          <span style="color:var(--muted);font-size:9.5px">${recActionLbl}:</span>
          ${fmtPill(recAmt, recCur)}
        </div>
        ${tcVal > 0 ? `<span class="rc2-rate-tag">TC: <b>${tcVal.toFixed(3)}</b> ${tcUnit}</span>` : ''}
      </div>
    `;
    container.appendChild(div);
  });
}

let currentTableOps = [];

function renderConsolidatedTable(ops) {
  currentTableOps = ops || [];
  filterConsolidatedTable();
}

window.filterConsolidatedTable = function() {
  const tbody = $("#consolidatedTableBody");
  if (!tbody) return;
  const q = ($("#consolidatedSearchInput")?.value || "").trim().toLowerCase();
  const tFilter = $("#consolidatedTypeFilter")?.value || "ALL";

  const filtered = currentTableOps.filter(r => {
    if (tFilter !== "ALL" && r.Type !== tFilter) return false;
    if (!q) return true;
    const { sendCur, recCur, zoneCur } = resolveOpCurrencies(r);
    const dateStr = formatDisplayDate(r._created, true).toLowerCase();
    const methodStr = String(r["Payment Method"] || "").toLowerCase();
    const typeStr = String(r.Type || "").toLowerCase();
    const sendStr = num(r["Funds To Send Amount"]).toFixed(2);
    const recStr = num(r["Funds To Receive Amount"]).toFixed(2);
    const gainStr = num(r.Ganancia_Total_USDC).toFixed(2);
    return (
      dateStr.includes(q) ||
      methodStr.includes(q) ||
      typeStr.includes(q) ||
      zoneCur.toLowerCase().includes(q) ||
      sendCur.toLowerCase().includes(q) ||
      recCur.toLowerCase().includes(q) ||
      sendStr.includes(q) ||
      recStr.includes(q) ||
      gainStr.includes(q)
    );
  });

  const badge = $("#tableCountBadge");
  if (badge) badge.textContent = `${filtered.length} ops`;

  tbody.innerHTML = "";
  if (!filtered.length) {
    tbody.innerHTML = `<tr><td colspan="10" style="text-align:center;padding:24px;color:var(--muted)">No se encontraron operaciones con ese filtro</td></tr>`;
    return;
  }

  filtered.forEach(r => {
    const { isAdd, zoneCur, sendCur, recCur } = resolveOpCurrencies(r);
    const sendAmt = num(r["Funds To Send Amount"]);
    const recAmt = num(r["Funds To Receive Amount"]);
    const tcVal = num(r["Exchange Rate"] || r.Net_Exchange_Rate || (isAdd ? (recAmt > 0 ? sendAmt / recAmt : 0) : (sendAmt > 0 ? recAmt / sendAmt : 0)));
    const tcSuffix = zoneCur === "PEN" ? "S/./$" : "€/$";

    const tr = document.createElement("tr");
    tr.innerHTML = `
      <td>${formatDisplayDate(r._created, true)}</td>
      <td><span class="tbl-cur-tag ${zoneCur === 'PEN' ? 'pen' : 'eur'}">${zoneCur}</span></td>
      <td><span class="badge-tag ${isAdd ? 'badge-add' : 'badge-ret'}">${isAdd ? '↓ ' : '↑ '}${r.Type}</span></td>
      <td><b>${r["Payment Method"]}</b></td>
      <td style="text-align:right">${formatAmountWithBadge(sendAmt, sendCur)}</td>
      <td style="text-align:right">${formatAmountWithBadge(recAmt, recCur)}</td>
      <td style="text-align:right;color:var(--text-secondary)">$${num(r["Peer Commission"]).toFixed(2)} <small style="color:var(--muted)">USDC</small></td>
      <td style="text-align:right;color:var(--text-secondary)">$${num(r.Comision_Fija_USD).toFixed(2)} <small style="color:var(--muted)">USDC</small></td>
      <td style="text-align:right;color:var(--green);font-weight:800">+$${num(r.Ganancia_Total_USDC).toFixed(2)} <small>USDC</small></td>
      <td style="text-align:right;color:var(--muted)">${tcVal > 0 ? `${tcVal.toFixed(3)} <small>${tcSuffix}</small>` : '—'}</td>
    `;
    tbody.appendChild(tr);
  });
};

function initMainChart(m) {
  const canvas = $("#mainChartCanvas");
  if (!canvas) return;
  if (charts.main) charts.main.destroy();

  const isDark = currentTheme === "dark";
  const sym = mainChartCurrency === "USDC" ? "$" : "€";
  const isMobile = window.innerWidth <= 768;

  let labels = [];
  let barData = [];
  let opsCountData = [];

  if (currentGranularity === "Anual") {
    const monthGain = Array(12).fill(0);
    const monthOps = Array(12).fill(0);
    m.current.forEach(x => {
      const idx = x.Mes_Num - 1;
      if (idx >= 0 && idx < 12) {
        monthGain[idx] += (mainChartCurrency === "USDC" ? x.Ganancia_Total_USDC : x.Ganancia_Total_USDC * m.rate.eur);
        monthOps[idx] += 1;
      }
    });
    labels = ["Ene", "Feb", "Mar", "Abr", "May", "Jun", "Jul", "Ago", "Sep", "Oct", "Nov", "Dic"];
    barData = monthGain.map(v => +v.toFixed(2));
    opsCountData = monthOps;
  } else if (currentGranularity === "Trimestral") {
    const qMonths = {};
    m.current.forEach(x => {
      const k = x.Mes_Eje || MESES_CORTOS[x.Mes_Num];
      if (!qMonths[k]) qMonths[k] = { val: 0, ops: 0 };
      qMonths[k].val += (mainChartCurrency === "USDC" ? x.Ganancia_Total_USDC : x.Ganancia_Total_USDC * m.rate.eur);
      qMonths[k].ops += 1;
    });
    labels = Object.keys(qMonths);
    if (!labels.length) labels = ["Mes 1", "Mes 2", "Mes 3"];
    barData = labels.map(k => +(qMonths[k]?.val || 0).toFixed(2));
    opsCountData = labels.map(k => qMonths[k]?.ops || 0);
  } else if (currentGranularity === "Histórico") {
    const histBuckets = {};
    m.current.forEach(x => {
      const k = x.Periodo_Key;
      if (!histBuckets[k]) histBuckets[k] = { label: x.Mes_Eje, val: 0, ops: 0 };
      histBuckets[k].val += (mainChartCurrency === "USDC" ? x.Ganancia_Total_USDC : x.Ganancia_Total_USDC * m.rate.eur);
      histBuckets[k].ops += 1;
    });
    const sortedKeys = Object.keys(histBuckets).sort();
    labels = sortedKeys.map(k => histBuckets[k].label || k);
    barData = sortedKeys.map(k => +histBuckets[k].val.toFixed(2));
    opsCountData = sortedKeys.map(k => histBuckets[k].ops);
  } else if (currentGranularity === "Rango") {
    const dayMap = {};
    m.current.forEach(x => {
      const k = formatDisplayDate(x._created);
      if (!dayMap[k]) dayMap[k] = { val: 0, ops: 0 };
      dayMap[k].val += (mainChartCurrency === "USDC" ? x.Ganancia_Total_USDC : x.Ganancia_Total_USDC * m.rate.eur);
      dayMap[k].ops += 1;
    });
    labels = Object.keys(dayMap);
    barData = labels.map(k => +dayMap[k].val.toFixed(2));
    opsCountData = labels.map(k => dayMap[k].ops);
  } else if (currentGranularity === "Mensual" && $("#day")?.value && $("#day").value !== "Todos") {
    const chronoOps = [...m.current].sort((a, b) => a._created - b._created);
    labels = chronoOps.map((op, i) => {
      const cOp = getDateComponentsInTz(op._created, timezoneMode);
      const hh = String(cOp.hour).padStart(2, "0");
      const mm = String(cOp.minute).padStart(2, "0");
      const shortMet = (op["Payment Method"] || "").split(" ")[0];
      return `${hh}:${mm} · ${shortMet}`;
    });
    barData = chronoOps.map(op => +(mainChartCurrency === "USDC" ? op.Ganancia_Total_USDC : op.Ganancia_Total_USDC * m.rate.eur).toFixed(2));
    opsCountData = chronoOps.map(() => 1);
    canvas._intradayOps = chronoOps;
  } else {
    canvas._intradayOps = null;
    const dayBuckets = {};
    m.current.forEach(x => {
      const d = x.Dia;
      if (!dayBuckets[d]) dayBuckets[d] = { val: 0, ops: 0 };
      dayBuckets[d].val += (mainChartCurrency === "USDC" ? x.Ganancia_Total_USDC : x.Ganancia_Total_USDC * m.rate.eur);
      dayBuckets[d].ops += 1;
    });
    const sortedDays = Object.keys(dayBuckets).map(Number).sort((a,b) => a - b);
    labels = sortedDays.map(d => `D${d}`);
    barData = sortedDays.map(d => +dayBuckets[d].val.toFixed(2));
    opsCountData = sortedDays.map(d => dayBuckets[d].ops);
  }

  let runAcc = 0;
  const lineData = barData.map(v => {
    runAcc += v;
    return +runAcc.toFixed(2);
  });

  const chartInner = $("#mainChartInner");
  if (chartInner) {
    if (isMobile && labels.length > 10) {
      chartInner.style.width = Math.max(window.innerWidth - 32, labels.length * 36) + "px";
    } else {
      chartInner.style.width = "100%";
    }
  }

  const updateMainInspectBanner = (idx) => {
    const badge = $("#chartTouchInspectBadge");
    if (!badge || idx === null || idx === undefined || idx < 0 || idx >= labels.length) return;
    const dLabel = labels[idx];
    const gVal = barData[idx]?.toFixed(2) ?? "0.00";
    const aVal = lineData[idx]?.toFixed(2) ?? "0.00";
    const oCnt = opsCountData[idx] || 0;
    const intra = canvas._intradayOps && canvas._intradayOps[idx];
    badge.className = "chart-inspect-pill";
    badge.style.display = "flex";

    if (intra) {
      const { sendCur, recCur } = resolveOpCurrencies(intra);
      badge.innerHTML = `
        <div class="chart-inspect-metrics">
          <span>⏱️ <b>Orden #${idx + 1}</b> (${formatDisplayDate(intra._created, true)})</span>
          <span>· <b>${intra["Payment Method"]}</b> (${intra.Type})</span>
          <span style="color:#1d8cf8;font-weight:800">Ganancia: ${sym}${gVal}</span>
          <span style="color:#ff9500;font-weight:800">Acum: ${sym}${aVal}</span>
          <span style="color:var(--muted)">(${num(intra["Funds To Send Amount"]).toFixed(2)} ${sendCur} → ${num(intra["Funds To Receive Amount"]).toFixed(2)} ${recCur})</span>
        </div>
        <button type="button" class="chart-inspect-open-btn" onclick="selectVisualDay('Todos')">← Volver al Mes</button>
      `;
    } else {
      const isDayBar = currentGranularity === "Mensual" && /^D\d+$/.test(dLabel);
      const dayNumber = isDayBar ? dLabel.replace("D", "") : null;
      const fullDateLabel = isDayBar ? `Día ${dayNumber}` : dLabel;
      badge.innerHTML = `
        <div class="chart-inspect-metrics">
          <span>📅 <b>${fullDateLabel}</b> <span style="color:var(--muted)">(${oCnt} ${oCnt === 1 ? 'op' : 'ops'})</span></span>
          <span style="color:#1d8cf8;font-weight:800">Gan: ${sym}${gVal}</span>
          <span style="color:#ff9500;font-weight:800">Acum: ${sym}${aVal}</span>
        </div>
        ${isDayBar ? `<button type="button" class="chart-inspect-open-btn" onclick="selectVisualDay('${dayNumber}')">Ver D${dayNumber} →</button>` : ''}
      `;
    }
  };

  const dataLabelsPlugin = {
    id: "barDataLabels",
    afterDatasetsDraw(chart) {
      const { ctx } = chart;
      const metaBars = chart.getDatasetMeta(0);
      const metaLine = chart.getDatasetMeta(1);

      ctx.save();
      metaBars.data.forEach((bar, index) => {
        const val = barData[index];
        if (val > 0) {
          const barHeight = bar.base - bar.y;
          const text = `${sym}${val}`;
          const fontSize = isMobile ? 12 : 13.5;
          ctx.font = `800 ${fontSize}px -apple-system, "SF Pro Text", "SF Mono", Menlo, monospace`;
          const textWidth = ctx.measureText(text).width;

          if (barHeight >= textWidth + 8) {
            const centerY = bar.y + barHeight / 2;
            ctx.save();
            ctx.translate(bar.x, centerY);
            ctx.rotate(-Math.PI / 2);
            ctx.textAlign = "center";
            ctx.textBaseline = "middle";
            ctx.fillStyle = "#ffffff";
            ctx.shadowColor = "rgba(0, 0, 0, 0.65)";
            ctx.shadowBlur = 4;
            ctx.shadowOffsetY = 1;
            ctx.fillText(text, 0, 0);
            ctx.restore();
          } else {
            ctx.textAlign = "center";
            ctx.textBaseline = "bottom";
            ctx.font = `800 ${isMobile ? 9.5 : 10.5}px -apple-system, "SF Mono", monospace`;
            const linePt = metaLine.data[index];
            let labelY = bar.y - 4;
            if (linePt && Math.abs(linePt.y - labelY) < 15) {
              labelY = Math.min(bar.y - 4, linePt.y - 10);
            }
            ctx.fillStyle = isDark ? "#ffffff" : "#1d1d1f";
            ctx.shadowColor = isDark ? "rgba(0,0,0,0.7)" : "rgba(255,255,255,0.9)";
            ctx.shadowBlur = 3;
            ctx.fillText(text, bar.x, Math.max(12, labelY));
          }
        }
      });

      if (metaLine.data.length > 0) {
        const lastPoint = metaLine.data[metaLine.data.length - 1];
        const lastVal = lineData[lineData.length - 1];
        ctx.fillStyle = "#ff9500";
        ctx.textAlign = "right";
        ctx.textBaseline = "bottom";
        ctx.font = `800 ${isMobile ? 11 : 12.5}px -apple-system, 'SF Mono', Menlo, monospace`;
        ctx.fillText(`${sym}${lastVal}`, lastPoint.x + 4, Math.max(16, lastPoint.y - 8));
      }
      ctx.restore();
    }
  };

  charts.main = new Chart(canvas, {
    type: "bar",
    data: {
      labels,
      datasets: [
        {
          label: `Ganancia (${sym})`,
          data: barData,
          backgroundColor: isDark ? "#2997ff" : "#1d8cf8",
          hoverBackgroundColor: "#00c7be",
          borderRadius: 999,
          borderSkipped: false,
          maxBarThickness: isMobile ? 32 : 44,
          barPercentage: 0.88,
          categoryPercentage: 0.90,
          yAxisID: "y"
        },
        {
          type: "line",
          label: `Acumulado (${sym})`,
          data: lineData,
          borderColor: "#ff9500",
          borderWidth: isMobile ? 2.2 : 3.4,
          pointBackgroundColor: "#ffffff",
          pointBorderColor: "#ff9500",
          pointBorderWidth: isMobile ? 1.5 : 3.2,
          pointRadius: isMobile ? 2.5 : 6.5,
          pointHoverRadius: isMobile ? 5.5 : 8.5,
          tension: 0.28,
          yAxisID: "y1"
        }
      ]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      animation: {
        y: {
          from: ctx => ctx.chart.scales.y.getPixelForValue(0),
          duration: 750,
          easing: "easeOutQuart",
          delay: ctx => Math.min(ctx.dataIndex * (isMobile ? 15 : 25), 600)
        }
      },
      interaction: { mode: "index", intersect: false },
      scales: {
        x: {
          grid: { display: false },
          ticks: {
            color: isDark ? "#86868b" : "#6e6e73",
            font: { weight: "600", size: isMobile ? 9 : 10 },
            maxRotation: labels.length > 15 ? 45 : 0
          }
        },
        y: {
          position: "left",
          grid: { color: isDark ? "rgba(255,255,255,0.05)" : "rgba(0,0,0,0.06)" },
          ticks: {
            color: isDark ? "#86868b" : "#6e6e73",
            font: { size: isMobile ? 9 : 11, family: "SF Mono, monospace" }
          },
          grace: "20%"
        },
        y1: {
          position: "right",
          grid: { display: false },
          ticks: {
            color: "#ff9500",
            font: { weight: "750", size: isMobile ? 9 : 11, family: "SF Mono, monospace" },
            padding: isMobile ? 4 : 8
          },
          grace: "20%"
        }
      },
      plugins: {
        legend: { display: false },
        tooltip: {
          enabled: !isMobile,
          backgroundColor: isDark ? "rgba(16, 20, 31, 0.96)" : "rgba(255, 255, 255, 0.98)",
          titleColor: isDark ? "#ffffff" : "#1d1d1f",
          bodyColor: isDark ? "#e5e5ea" : "#1d1d1f",
          borderColor: isDark ? "rgba(41, 151, 255, 0.4)" : "rgba(0, 113, 227, 0.3)",
          borderWidth: 1.2,
          cornerRadius: 12,
          padding: 11,
          callbacks: {
            title: items => {
              if (!items.length) return "";
              const idx = items[0].dataIndex;
              const intra = canvas._intradayOps && canvas._intradayOps[idx];
              if (intra) {
                return `⏱️ Orden #${idx + 1} · ${formatDisplayDate(intra._created, true)} (${getTzLabel(timezoneMode)})`;
              }
              const lbl = items[0].label;
              const cnt = opsCountData[idx] || 0;
              if (currentGranularity === "Mensual" && /^D\d+$/.test(lbl)) {
                return `📅 Día ${lbl.replace("D", "")} · ${m.current[0]?.Periodo_Label || ''} (${cnt} ${cnt === 1 ? 'op' : 'ops'})`;
              }
              return `📅 ${lbl} (${cnt} ${cnt === 1 ? 'operación' : 'operaciones'})`;
            },
            label: c => {
              const idx = c.dataIndex;
              const intra = canvas._intradayOps && canvas._intradayOps[idx];
              if (intra && c.datasetIndex === 0) {
                const { sendCur, recCur } = resolveOpCurrencies(intra);
                return ` ${intra["Payment Method"]} (${intra.Type}): +${sym}${Number(c.raw).toFixed(2)} | ${num(intra["Funds To Send Amount"]).toFixed(2)} ${sendCur} → ${num(intra["Funds To Receive Amount"]).toFixed(2)} ${recCur}`;
              }
              return ` ${c.dataset.label}: ${sym}${Number(c.raw).toFixed(2)}`;
            }
          }
        }
      },
      onClick: (evt, activeElements) => {
        if (!activeElements || !activeElements.length) return;
        const idx = activeElements[0].index;
        const lbl = labels[idx] || "";
        updateMainInspectBanner(idx);

        if (canvas._longPressConsumed) {
          canvas._longPressConsumed = false;
          return;
        }

        const now = performance.now();
        if (currentGranularity === "Mensual" && /^D\d+$/.test(lbl)) {
          if (canvas._lastTapIdx === idx && (now - (canvas._lastTapTime || 0)) < 380) {
            const dayNum = lbl.replace("D", "");
            canvas._lastTapIdx = null;
            selectVisualDay(dayNum);
          } else {
            canvas._lastTapIdx = idx;
            canvas._lastTapTime = now;
          }
        }
      },
      onHover: (evt, activeElements) => {
        if (activeElements && activeElements.length > 0) {
          updateMainInspectBanner(activeElements[0].index);
        }
      }
    },
    plugins: [dataLabelsPlugin]
  });

  if (!canvas._longPressBound) {
    canvas._longPressBound = true;
    let lpTimer = null;
    let startX = 0, startY = 0;

    canvas.addEventListener("touchstart", e => {
      if (currentGranularity !== "Mensual" || ($("#day")?.value && $("#day").value !== "Todos")) return;
      const t = e.touches && e.touches[0];
      if (!t || !charts.main) return;
      startX = t.clientX;
      startY = t.clientY;
      const elements = charts.main.getElementsAtEventForMode(e, "index", { intersect: false }, true);
      if (!elements || !elements.length) return;
      const idx = elements[0].index;
      const lbl = charts.main.data.labels[idx] || "";
      if (!/^D\d+$/.test(lbl)) return;

      updateMainInspectBanner(idx);
      charts.main.setActiveElements([
        { datasetIndex: 0, index: idx },
        { datasetIndex: 1, index: idx }
      ]);
      charts.main.update("none");

      clearTimeout(lpTimer);
      lpTimer = setTimeout(() => {
        canvas._longPressConsumed = true;
        if (navigator.vibrate) navigator.vibrate(18);
        const dayNum = lbl.replace("D", "");
        selectVisualDay(dayNum);
      }, 480);
    }, { passive: true });

    const cancelLp = () => { if (lpTimer) { clearTimeout(lpTimer); lpTimer = null; } };
    canvas.addEventListener("touchmove", e => {
      const t = e.touches && e.touches[0];
      if (!t) return;
      if (Math.abs(t.clientX - startX) > 10 || Math.abs(t.clientY - startY) > 10) cancelLp();
    }, { passive: true });
    canvas.addEventListener("touchend", cancelLp, { passive: true });
    canvas.addEventListener("touchcancel", cancelLp, { passive: true });
  }

  if (labels.length > 0) {
    updateMainInspectBanner(labels.length - 1);
  }
}

const METHOD_COLOR_MAP = {
  "Bizum": "#2997ff",
  "Banco de España": "#30d158",
  "Interbank": "#ff9f0a",
  "Bancos Perú": "#f59e0b",
  "Yape": "#00c7be",
  "Wise": "#bf5af2",
  "Revolut (EUR)": "#5e5ce6",
  "Banco Portugal": "#64d2ff",
  "Banco de Alemania": "#ffd60a",
  "SEPA": "#38bdf8"
};
const FALLBACK_PALETTE = ["#2997ff", "#30d158", "#ff9f0a", "#bf5af2", "#00c7be", "#ffd60a", "#ff375f", "#5e5ce6"];

function initDonutChart(m) {
  const canvas = $("#donutChartCanvas");
  if (!canvas) return;
  if (charts.donut) charts.donut.destroy();

  const statsMap = {};
  m.current.forEach(x => {
    const k = x["Payment Method"] || "Otros";
    if (!statsMap[k]) statsMap[k] = { ops: 0, gain: 0, addOps: 0, retOps: 0 };
    statsMap[k].ops += 1;
    statsMap[k].gain += x.Ganancia_Total_USDC;
    if (x.Type === "Agregar") statsMap[k].addOps += 1;
    else statsMap[k].retOps += 1;
  });

  const isGainMode = donutChartMetric === "GAIN";
  const sortedEntries = Object.entries(statsMap).sort((a, b) =>
    isGainMode ? (b[1].gain - a[1].gain || b[1].ops - a[1].ops) : (b[1].ops - a[1].ops || b[1].gain - a[1].gain)
  );
  const labels = sortedEntries.map(e => e[0]);
  const opsArr = sortedEntries.map(e => e[1].ops);
  const gainsArr = sortedEntries.map(e => +e[1].gain.toFixed(2));
  const data = isGainMode ? gainsArr : opsArr;

  const totalOps = opsArr.reduce((s, v) => s + v, 0) || 1;
  const totalGain = gainsArr.reduce((s, v) => s + v, 0);
  const totalMetric = isGainMode ? (totalGain || 1) : totalOps;

  const colors = labels.map((lbl, idx) => METHOD_COLOR_MAP[lbl] || FALLBACK_PALETTE[idx % FALLBACK_PALETTE.length]);
  const isDark = currentTheme === "dark";

  const centerOpsEl = $("#donutCenterOps");
  const centerLblEl = $("#donutCenterLbl") || canvas.parentElement?.querySelector(".exec-donut-center-lbl");
  const centerGainEl = $("#donutCenterGain");

  const setSliceCenter = (idx) => {
    const legendItems = $$("#donutCustomLegend .exec-legend-item");
    legendItems.forEach((el, i) => {
      el.style.borderColor = (i === idx) ? colors[idx] : "var(--glass-border)";
      el.style.background = (i === idx) ? "var(--surface-hover)" : "var(--surface-sub)";
    });
    if (idx === null || idx === undefined || idx < 0 || idx >= labels.length) {
      if (centerOpsEl) {
        centerOpsEl.textContent = isGainMode ? `$${totalGain.toFixed(0)}` : `${m.current.length}`;
        centerOpsEl.style.color = "var(--text)";
      }
      if (centerLblEl) centerLblEl.textContent = isGainMode ? "GANANCIA TOTAL" : "OPERACIONES";
      if (centerGainEl) centerGainEl.textContent = isGainMode ? `${m.current.length} operaciones` : `+$${totalGain.toFixed(2)} USDC`;
      return;
    }
    const sharePct = ((data[idx] / totalMetric) * 100).toFixed(1);
    const avgPerOp = opsArr[idx] > 0 ? (gainsArr[idx] / opsArr[idx]) : 0;
    if (centerOpsEl) {
      centerOpsEl.textContent = isGainMode ? `+$${gainsArr[idx].toFixed(2)}` : `${opsArr[idx]} ops`;
      centerOpsEl.style.color = colors[idx];
    }
    if (centerLblEl) centerLblEl.textContent = `${labels[idx]} (${sharePct}%)`;
    if (centerGainEl) centerGainEl.textContent = isGainMode
      ? `${opsArr[idx]} ops · $${avgPerOp.toFixed(2)}/op`
      : `+$${gainsArr[idx].toFixed(2)} · ($${avgPerOp.toFixed(2)}/op)`;
  };

  charts.donut = new Chart(canvas, {
    type: "doughnut",
    data: {
      labels,
      datasets: [{
        data,
        backgroundColor: colors,
        borderColor: isDark ? "rgba(16, 20, 31, 0.9)" : "rgba(255, 255, 255, 0.95)",
        borderWidth: 2.5,
        borderRadius: 6,
        spacing: 2,
        hoverOffset: 7
      }]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      cutout: "74%",
      plugins: {
        legend: { display: false },
        tooltip: { enabled: false }
      },
      onClick: (evt, activeEls) => {
        if (activeEls && activeEls.length) {
          const idx = activeEls[0].index;
          setSliceCenter(idx);
          filterTableByMethodFromDonut(labels[idx]);
        } else {
          setSliceCenter(null);
        }
      },
      onHover: (evt, activeEls) => {
        setSliceCenter(activeEls && activeEls.length ? activeEls[0].index : null);
      }
    }
  });

  canvas._setSliceCenter = setSliceCenter;

  const legendBox = $("#donutCustomLegend");
  if (legendBox) {
    legendBox.innerHTML = sortedEntries.map(([name, st], idx) => {
      const valMetric = isGainMode ? st.gain : st.ops;
      const pct = ((valMetric / totalMetric) * 100).toFixed(1);
      const avgOp = st.ops > 0 ? (st.gain / st.ops) : 0;
      const col = colors[idx];
      return `
        <div class="exec-legend-item" onclick="highlightDonutSlice(${idx}, '${name.replace(/'/g, "\'")}')" onmouseenter="highlightDonutSlice(${idx})" onmouseleave="clearDonutSlice()" title="Haz clic para filtrar ${name} en la tabla">
          <div class="exec-legend-top">
            <div class="exec-legend-name">
              <span class="exec-legend-dot" style="background:${col};box-shadow:0 0 8px ${col}66"></span>
              <span class="exec-legend-title">${name}</span>
            </div>
            <span class="exec-legend-gain">+$${st.gain.toFixed(2)}</span>
          </div>
          <div class="exec-legend-bar-bg">
            <div class="exec-legend-bar-fill" style="width:${pct}%;background:${col}"></div>
          </div>
          <div class="exec-legend-meta">
            <span><b>${st.ops}</b> ${st.ops === 1 ? 'op' : 'ops'} · Media: <b>$${avgOp.toFixed(2)}/op</b></span>
            <b>${pct}%</b>
          </div>
          <div class="exec-legend-subrow">
            <span>↓ Agr: <b>${st.addOps}</b> · ↑ Ret: <b>${st.retOps}</b></span>
            <span>≈ €${(st.gain * m.rate.eur).toFixed(2)}</span>
          </div>
        </div>
      `;
    }).join("");
  }

  // Pie de resumen ejecutivo inferior para nivelar la tarjeta con Actividad Reciente
  const footerEl = $("#donutSummaryFooter");
  if (footerEl && sortedEntries.length > 0) {
    const topByOps = [...sortedEntries].sort((a,b) => b[1].ops - a[1].ops)[0];
    const topByGain = [...sortedEntries].sort((a,b) => b[1].gain - a[1].gain)[0];
    const bestAvgEntry = [...sortedEntries]
      .filter(e => e[1].ops >= 1)
      .sort((a,b) => (b[1].gain / b[1].ops) - (a[1].gain / a[1].ops))[0];
    const bestAvgVal = bestAvgEntry ? (bestAvgEntry[1].gain / bestAvgEntry[1].ops) : 0;

    footerEl.innerHTML = `
      <div class="donut-summary-pill">
        <div class="dsp-lbl">🏆 LÍDER EN VOLUMEN</div>
        <div class="dsp-val" style="color:var(--blue)">${topByOps[0]}</div>
        <div class="dsp-sub">${topByOps[1].ops} ops (${((topByOps[1].ops / totalOps)*100).toFixed(0)}% del total)</div>
      </div>
      <div class="donut-summary-pill">
        <div class="dsp-lbl">💎 MÁS RENTABLE / OP</div>
        <div class="dsp-val" style="color:var(--green)">$${bestAvgVal.toFixed(2)} / op</div>
        <div class="dsp-sub">${bestAvgEntry ? bestAvgEntry[0] : '—'}</div>
      </div>
      <div class="donut-summary-pill">
        <div class="dsp-lbl">⚡ DIVERSIFICACIÓN</div>
        <div class="dsp-val" style="color:var(--purple)">${sortedEntries.length} ${sortedEntries.length === 1 ? 'método' : 'métodos'}</div>
        <div class="dsp-sub">Mayor fuente: +$${topByGain[1].gain.toFixed(2)}</div>
      </div>
    `;
  }
}

window.switchDonutMetric = function(metric) {
  donutChartMetric = metric;
  const m = computeMetrics(processedOps);
  renderGeneralView(m);
};

window.filterTableByMethodFromDonut = function(methodName) {
  const input = $("#consolidatedSearchInput");
  if (!input) return;
  if (input.value.trim().toLowerCase() === methodName.toLowerCase()) {
    input.value = "";
    toast("📋 Mostrando todos los métodos en la tabla");
  } else {
    input.value = methodName;
    toast(`🔍 Tabla filtrada por: ${methodName} (toca otra vez para quitar filtro)`);
  }
  filterConsolidatedTable();
};

window.highlightDonutSlice = function(idx, methodName = null) {
  if (!charts.donut) return;
  charts.donut.setActiveElements([{ datasetIndex: 0, index: idx }]);
  charts.donut.update("none");
  const canvas = $("#donutChartCanvas");
  if (canvas && canvas._setSliceCenter) canvas._setSliceCenter(idx);
  if (methodName) filterTableByMethodFromDonut(methodName);
};

window.clearDonutSlice = function() {
  if (!charts.donut) return;
  charts.donut.setActiveElements([]);
  charts.donut.update("none");
  const canvas = $("#donutChartCanvas");
  if (canvas && canvas._setSliceCenter) canvas._setSliceCenter(null);
};

window.switchMainCurrency = c => {
  mainChartCurrency = c;
  const m = computeMetrics(processedOps);
  initMainChart(m);
  $$(".chart-header .apple-segmented button").forEach(b => {
    b.classList.toggle("active", b.textContent.includes(c === "USDC" ? "USDC" : "Euros"));
  });
};

function renderEuroView(m) {
  if (m.empty) {
    $("#view-euro").innerHTML = renderEmptyState();
    return;
  }

  const volTotal = m.eurIn + m.eurOut;
  const netBalance = m.eurIn - m.eurOut;
  const gainRetEUR = m.er.reduce((s, x) => s + x.Ganancia_Total_USDC, 0) * m.rate.eur;
  const gainAddEUR = m.ea.reduce((s, x) => s + x.Ganancia_Total_USDC, 0) * m.rate.eur;
  const gainTotalEUR = gainRetEUR + gainAddEUR;
  const pctRet = gainTotalEUR > 0 ? (gainRetEUR / gainTotalEUR) * 100 : 0;
  const pctAdd = gainTotalEUR > 0 ? (gainAddEUR / gainTotalEUR) * 100 : 0;

  $("#view-euro").innerHTML = `
    <div style="font-size:16px;font-weight:800;margin-bottom:12px">💶 Rentabilidad, Márgenes y Bancos (€)</div>
    
    <div class="kpi-row">
      <div class="apple-kpi-card" style="border-top:3px solid var(--blue)">
        <div class="kpi-head"><span class="kpi-label">GANANCIA NETA</span></div>
        <div class="kpi-value" id="kpi-eur-gain-net">€${gainTotalEUR.toFixed(2)}</div>
        <div class="kpi-delta">${m.commEUR_USDC.toFixed(2)} USDC</div>
      </div>
      <div class="apple-kpi-card" style="border-top:3px solid var(--green)">
        <div class="kpi-head"><span class="kpi-label">COMISIONES USDC</span></div>
        <div class="kpi-value" id="kpi-eur-comm-usdc">$${m.commEUR_USDC.toFixed(2)}</div>
        <div class="kpi-delta">${m.eur.length} operaciones</div>
      </div>
      <div class="apple-kpi-card" style="border-top:3px solid var(--purple)">
        <div class="kpi-head"><span class="kpi-label">TC RETIRAR (VENTA)</span></div>
        <div class="kpi-value" id="kpi-eur-tc-ret">${m.tcRE.toFixed(3)}</div>
        <div class="kpi-delta">Ponderado zona</div>
      </div>
      <div class="apple-kpi-card" style="border-top:3px solid #ff375f">
        <div class="kpi-head"><span class="kpi-label">TC AGREGAR (COMPRA)</span></div>
        <div class="kpi-value" id="kpi-eur-tc-add">${m.tcAE.toFixed(3)}</div>
        <div class="kpi-delta">Ponderado zona</div>
      </div>
      <div class="apple-kpi-card" style="border-top:3px solid var(--orange)">
        <div class="kpi-head"><span class="kpi-label">MARGEN SPREAD</span></div>
        <div class="kpi-value" id="kpi-eur-spread">${m.spreadE.toFixed(2)}%</div>
        <div class="kpi-delta">Diferencial operativo</div>
      </div>
    </div>

    <div class="record-box" style="margin-top:14px">
      <div style="font-size:12px;font-weight:750">💳 Movimiento Bancario · EUR</div>
      <div class="record-grid" style="grid-template-columns:repeat(3, 1fr)">
        <div class="record-card"><div class="record-lbl">🟢 ENTRADAS (RETIRAR)</div><div class="record-val" id="rec-eur-in" style="color:var(--green)">€${m.eurIn.toFixed(2)}</div><div class="record-sub">Fondos recibidos en tu banco</div></div>
        <div class="record-card"><div class="record-lbl">🔴 SALIDAS (AGREGAR)</div><div class="record-val" id="rec-eur-out" style="color:var(--red)">€${m.eurOut.toFixed(2)}</div><div class="record-sub">Fondos enviados de tu banco</div></div>
        <div class="record-card"><div class="record-lbl">⚖ VOLUMEN TOTAL</div><div class="record-val" id="rec-eur-vol" style="color:var(--blue)">€${volTotal.toFixed(2)}</div><div class="record-sub">Balance neto: €${netBalance.toFixed(2)}</div></div>
      </div>
    </div>

    <div class="record-box">
      <div style="display:flex;justify-content:space-between;align-items:center">
        <div style="font-size:12px;font-weight:750">📊 Rentabilidad por Operación · Zona Euro</div>
        <div class="apple-segmented">
          <button class="${euroChartCurrency === 'EUR' ? 'active' : ''}" onclick="switchEuroCurrency('EUR')">Euros (€)</button>
          <button class="${euroChartCurrency === 'USDC' ? 'active' : ''}" onclick="switchEuroCurrency('USDC')">USDC ($)</button>
        </div>
      </div>
      <div class="record-grid" style="grid-template-columns:repeat(3, 1fr);margin-top:10px">
        <div class="record-card"><div class="record-lbl">GANADO RETIRANDO</div><div class="record-val" id="rec-eur-gain-ret" style="color:var(--blue)">€${gainRetEUR.toFixed(2)}</div><div class="record-sub">${pctRet.toFixed(1)}% de la zona</div></div>
        <div class="record-card"><div class="record-lbl">GANADO AGREGANDO</div><div class="record-val" id="rec-eur-gain-add" style="color:var(--purple)">€${gainAddEUR.toFixed(2)}</div><div class="record-sub">${pctAdd.toFixed(1)}% de la zona</div></div>
        <div class="record-card"><div class="record-lbl">GANANCIA TOTAL</div><div class="record-val" id="rec-eur-gain-tot" style="color:var(--yellow)">€${gainTotalEUR.toFixed(2)}</div><div class="record-sub">100% rentabilidad EUR</div></div>
      </div>
    </div>

    <div class="chart-box-card">
      <div class="chart-header">
        <div class="chart-title">Evolución de la Rentabilidad · Zona Euro</div>
        <div class="apple-segmented">
          <button class="${euroChartTimeframe === 'Diario' ? 'active' : ''}" onclick="switchEuroTimeframe('Diario')">Diario</button>
          <button class="${euroChartTimeframe === 'Semanal' ? 'active' : ''}" onclick="switchEuroTimeframe('Semanal')">Semanal</button>
        </div>
      </div>
      <div style="display:flex;justify-content:center;align-items:center;gap:18px;margin-bottom:8px;font-size:12px;font-weight:700;flex-wrap:wrap">
        <div style="display:flex;align-items:center;gap:7px">
          <span style="display:inline-block;width:13px;height:13px;border-radius:50%;background:#0284c7"></span>
          <span>Retirar (${euroChartCurrency === 'EUR' ? '€' : '$'})</span>
        </div>
        <div style="display:flex;align-items:center;gap:7px">
          <span style="display:inline-block;width:13px;height:13px;border-radius:50%;background:#a855f7"></span>
          <span>Agregar (${euroChartCurrency === 'EUR' ? '€' : '$'})</span>
        </div>
        <div style="display:flex;align-items:center;gap:7px">
          <span style="display:inline-block;width:13px;height:13px;border-radius:50%;border:3px solid #ff9500;background:#ffffff"></span>
          <span style="color:#ff9500">Acumulado (${euroChartCurrency === 'EUR' ? '€' : '$'})</span>
        </div>
      </div>
      <div id="euroTouchInspectBadge" style="display:none;text-align:center;font-size:11px;font-family:var(--font-mono);font-weight:750;margin-bottom:6px;padding:4px 10px;border-radius:999px;background:var(--surface-sub);border:1px solid var(--glass-border);color:var(--text)"></div>
      <div class="chart-canvas-wrap">
        <div class="chart-canvas-inner" id="euroChartInner">
          <canvas id="euroDualChartCanvas"></canvas>
        </div>
      </div>
    </div>
  `;

  initEuroDualChart(m);
  runRouletteAnimation($("#kpi-eur-gain-net"), gainTotalEUR.toFixed(2), "€");
  runRouletteAnimation($("#kpi-eur-comm-usdc"), m.commEUR_USDC.toFixed(2), "$");
  runRouletteAnimation($("#kpi-eur-tc-ret"), m.tcRE.toFixed(3));
  runRouletteAnimation($("#kpi-eur-tc-add"), m.tcAE.toFixed(3));
  runRouletteAnimation($("#kpi-eur-spread"), m.spreadE.toFixed(2), "", "%");
}

function initEuroDualChart(m) {
  const canvas = $("#euroDualChartCanvas");
  if (!canvas) return;
  if (charts.euroDual) charts.euroDual.destroy();

  const grouped = {};
  // Ordenamos cronológicamente de más antiguo a más reciente para que el eje X vaya de D1 a D14 (y no al revés)
  const chronoEur = [...m.eur].sort((a, b) => a._created - b._created);

  if (currentGranularity === "Anual") {
    for (let i = 1; i <= 12; i++) {
      grouped[MESES_CORTOS[i]] = { ret: 0, add: 0, ops: 0 };
    }
    chronoEur.forEach(x => {
      const k = MESES_CORTOS[x.Mes_Num];
      if (grouped[k]) {
        grouped[k].ops += 1;
        if (x.Type === "Retirar") grouped[k].ret += x.Ganancia_Total_USDC * (euroChartCurrency === "EUR" ? m.rate.eur : 1);
        else grouped[k].add += x.Ganancia_Total_USDC * (euroChartCurrency === "EUR" ? m.rate.eur : 1);
      }
    });
  } else if (currentGranularity === "Trimestral" || currentGranularity === "Histórico") {
    chronoEur.forEach(x => {
      const k = x.Mes_Eje || x.Periodo_Key;
      if (!grouped[k]) grouped[k] = { ret: 0, add: 0, ops: 0 };
      grouped[k].ops += 1;
      if (x.Type === "Retirar") grouped[k].ret += x.Ganancia_Total_USDC * (euroChartCurrency === "EUR" ? m.rate.eur : 1);
      else grouped[k].add += x.Ganancia_Total_USDC * (euroChartCurrency === "EUR" ? m.rate.eur : 1);
    });
  } else if (currentGranularity === "Mensual" && $("#day")?.value && $("#day").value !== "Todos") {
    chronoEur.forEach((x, idx) => {
      const cOp = getDateComponentsInTz(x._created, timezoneMode);
      const hh = String(cOp.hour).padStart(2, "0");
      const mm = String(cOp.minute).padStart(2, "0");
      const key = `${hh}:${mm} (#${idx + 1})`;
      if (!grouped[key]) grouped[key] = { ret: 0, add: 0, ops: 0 };
      grouped[key].ops += 1;
      if (x.Type === "Retirar") grouped[key].ret += x.Ganancia_Total_USDC * (euroChartCurrency === "EUR" ? m.rate.eur : 1);
      else grouped[key].add += x.Ganancia_Total_USDC * (euroChartCurrency === "EUR" ? m.rate.eur : 1);
    });
  } else {
    chronoEur.forEach(x => {
      const key = euroChartTimeframe === "Diario" ? `D${x.Dia}` : `Sem ${Math.ceil(x.Dia / 7)}`;
      if (!grouped[key]) grouped[key] = { ret: 0, add: 0, ops: 0 };
      grouped[key].ops += 1;
      if (x.Type === "Retirar") grouped[key].ret += x.Ganancia_Total_USDC * (euroChartCurrency === "EUR" ? m.rate.eur : 1);
      else grouped[key].add += x.Ganancia_Total_USDC * (euroChartCurrency === "EUR" ? m.rate.eur : 1);
    });
  }

  const labels = Object.keys(grouped);
  const retData = labels.map(k => +grouped[k].ret.toFixed(2));
  const addData = labels.map(k => +grouped[k].add.toFixed(2));

  let runAcc = 0;
  const lineData = labels.map(k => {
    runAcc += (grouped[k].ret + grouped[k].add);
    return +runAcc.toFixed(2);
  });

  const isDark = currentTheme === "dark";
  const sym = euroChartCurrency === "EUR" ? "€" : "$";
  const isMobile = window.innerWidth <= 768;

  const chartInner = $("#euroChartInner");
  if (chartInner) {
    if (isMobile && labels.length > 7) {
      chartInner.style.width = Math.max(window.innerWidth - 32, labels.length * 52) + "px";
    } else {
      chartInner.style.width = "100%";
    }
  }

  const updateEuroInspect = (idx) => {
    const badge = $("#euroTouchInspectBadge");
    if (!badge || idx === null || idx === undefined || idx < 0 || idx >= labels.length) return;
    const dLabel = labels[idx];
    const rVal = retData[idx]?.toFixed(2) ?? "0.00";
    const aVal = addData[idx]?.toFixed(2) ?? "0.00";
    const tVal = lineData[idx]?.toFixed(2) ?? "0.00";
    const isDayBar = currentGranularity === "Mensual" && /^D\d+$/.test(dLabel);
    const dayNum = isDayBar ? dLabel.replace("D", "") : null;
    badge.className = "chart-inspect-pill";
    badge.style.display = "flex";
    badge.innerHTML = `
      <div class="chart-inspect-metrics">
        <span>📅 <b>${isDayBar ? 'Día ' + dayNum : dLabel}</b></span>
        <span style="color:#0284c7;font-weight:800">Ret: ${sym}${rVal}</span>
        <span style="color:#a855f7;font-weight:800">Agr: ${sym}${aVal}</span>
        <span style="color:#ff9500;font-weight:800">Acum: ${sym}${tVal}</span>
      </div>
      ${isDayBar ? `<button type="button" class="chart-inspect-open-btn" onclick="selectVisualDay('${dayNum}')">Ver D${dayNum} →</button>` : ''}
    `;
  };

  const euroDataLabelsPlugin = {
    id: "euroBarDataLabels",
    afterDatasetsDraw(chart) {
      const { ctx } = chart;
      const metaRet = chart.getDatasetMeta(0);
      const metaAdd = chart.getDatasetMeta(1);
      const metaLine = chart.getDatasetMeta(2);
      const fontSize = isMobile ? 10.5 : 12.5;

      ctx.save();
      [metaRet, metaAdd].forEach((meta, dsIndex) => {
        const datasetData = dsIndex === 0 ? retData : addData;
        meta.data.forEach((bar, index) => {
          const val = datasetData[index];
          if (val > 0) {
            const barHeight = bar.base - bar.y;
            const text = `${sym}${val}`;
            ctx.font = `800 ${fontSize}px -apple-system, "SF Pro Text", "SF Mono", Menlo, monospace`;
            const textWidth = ctx.measureText(text).width;

            if (barHeight >= textWidth + 6 && bar.width >= 14) {
              const centerY = bar.y + barHeight / 2;
              ctx.save();
              ctx.translate(bar.x, centerY);
              ctx.rotate(-Math.PI / 2);
              ctx.textAlign = "center";
              ctx.textBaseline = "middle";
              ctx.fillStyle = "#ffffff";
              ctx.shadowColor = "rgba(0, 0, 0, 0.65)";
              ctx.shadowBlur = 4;
              ctx.shadowOffsetY = 1;
              ctx.fillText(text, 0, 0);
              ctx.restore();
            } else if (barHeight >= 6) {
              ctx.textAlign = "center";
              ctx.textBaseline = "bottom";
              ctx.font = `800 ${isMobile ? 8.5 : 10}px -apple-system, "SF Mono", monospace`;
              ctx.fillStyle = dsIndex === 0 ? "#0284c7" : "#a855f7";
              ctx.shadowColor = isDark ? "rgba(0,0,0,0.75)" : "rgba(255,255,255,0.9)";
              ctx.shadowBlur = 3;
              const yOffset = dsIndex === 1 ? 11 : 2;
              ctx.fillText(text, bar.x, Math.max(12, bar.y - yOffset));
            }
          }
        });
      });

      if (metaLine.data.length > 0) {
        const lastPoint = metaLine.data[metaLine.data.length - 1];
        const lastVal = lineData[lineData.length - 1];
        ctx.fillStyle = "#ff9500";
        ctx.textAlign = "right";
        ctx.textBaseline = "bottom";
        ctx.font = `800 ${isMobile ? 11 : 12.5}px -apple-system, 'SF Mono', Menlo, monospace`;
        ctx.fillText(`${sym}${lastVal}`, lastPoint.x + 4, Math.max(16, lastPoint.y - 8));
      }
      ctx.restore();
    }
  };

  charts.euroDual = new Chart(canvas, {
    type: "bar",
    data: {
      labels,
      datasets: [
        {
          label: `Ganado retirando (${sym})`,
          data: retData,
          backgroundColor: "#0284c7",
          borderRadius: 999,
          borderSkipped: false,
          maxBarThickness: isMobile ? 22 : 34,
          barPercentage: 0.86,
          categoryPercentage: 0.84,
          yAxisID: "y"
        },
        {
          label: `Ganado agregando (${sym})`,
          data: addData,
          backgroundColor: "#a855f7",
          borderRadius: 999,
          borderSkipped: false,
          maxBarThickness: isMobile ? 22 : 34,
          barPercentage: 0.86,
          categoryPercentage: 0.84,
          yAxisID: "y"
        },
        {
          type: "line",
          label: `Acumulado (${sym})`,
          data: lineData,
          borderColor: "#ff9500",
          borderWidth: isMobile ? 2.2 : 3.4,
          pointBackgroundColor: "#ffffff",
          pointBorderColor: "#ff9500",
          pointBorderWidth: isMobile ? 1.5 : 3.2,
          pointRadius: isMobile ? 2.5 : 6.0,
          pointHoverRadius: isMobile ? 5.0 : 8.0,
          tension: 0.28,
          yAxisID: "y1"
        }
      ]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      animation: {
        y: {
          from: ctx => ctx.chart.scales.y.getPixelForValue(0),
          duration: 750,
          easing: "easeOutQuart"
        }
      },
      interaction: { mode: "index", intersect: false },
      scales: {
        x: { grid: { display: false }, ticks: { color: isDark ? "#86868b" : "#6e6e73", font: { weight: "600", size: isMobile ? 9 : 10 } } },
        y: {
          grid: { color: isDark ? "rgba(255,255,255,0.05)" : "rgba(0,0,0,0.06)" },
          ticks: { color: isDark ? "#86868b" : "#6e6e73", font: { size: isMobile ? 9 : 11, family: "SF Mono, monospace" } },
          grace: "22%"
        },
        y1: {
          position: "right",
          grid: { display: false },
          ticks: { color: "#ff9500", font: { weight: "750", size: isMobile ? 9 : 11, family: "SF Mono, monospace" } },
          grace: "22%"
        }
      },
      plugins: {
        legend: { display: false },
        tooltip: { enabled: !isMobile }
      },
      onClick: (evt, activeElements) => {
        if (!activeElements || !activeElements.length) return;
        const idx = activeElements[0].index;
        updateEuroInspect(idx);
        const lbl = labels[idx] || "";
        const now = performance.now();
        if (currentGranularity === "Mensual" && /^D\d+$/.test(lbl)) {
          if (canvas._lastTapIdx === idx && (now - (canvas._lastTapTime || 0)) < 380) {
            canvas._lastTapIdx = null;
            selectVisualDay(lbl.replace("D", ""));
          } else {
            canvas._lastTapIdx = idx;
            canvas._lastTapTime = now;
          }
        }
      },
      onHover: (evt, activeElements) => {
        if (activeElements && activeElements.length > 0) {
          updateEuroInspect(activeElements[0].index);
        }
      }
    },
    plugins: [euroDataLabelsPlugin]
  });

  if (labels.length > 0) updateEuroInspect(labels.length - 1);
}

window.switchEuroCurrency = c => { euroChartCurrency = c; renderEuroView(computeMetrics(processedOps)); };
window.switchEuroTimeframe = t => { euroChartTimeframe = t; renderEuroView(computeMetrics(processedOps)); };

function renderSolesView(m) {
  if (m.empty) {
    $("#view-soles").innerHTML = renderEmptyState();
    return;
  }

  const volTotal = m.penIn + m.penOut;
  const netBalance = m.penIn - m.penOut;
  const gainRetPEN = m.pr.reduce((s, x) => s + x.Ganancia_Total_USDC, 0) * m.rate.pen;
  const gainAddPEN = m.pa.reduce((s, x) => s + x.Ganancia_Total_USDC, 0) * m.rate.pen;
  const gainTotalPEN = gainRetPEN + gainAddPEN;
  const pctRet = gainTotalPEN > 0 ? (gainRetPEN / gainTotalPEN) * 100 : 0;
  const pctAdd = gainTotalPEN > 0 ? (gainAddPEN / gainTotalPEN) * 100 : 0;

  $("#view-soles").innerHTML = `
    <div style="font-size:16px;font-weight:800;margin-bottom:12px">💰 Rendimiento de la Zona Soles (S/.)</div>
    
    <div class="kpi-row">
      <div class="apple-kpi-card" style="border-top:3px solid var(--orange)">
        <div class="kpi-head"><span class="kpi-label">GANANCIA NETA</span></div>
        <div class="kpi-value" id="kpi-pen-gain-net">S/. ${gainTotalPEN.toFixed(2)}</div>
        <div class="kpi-delta">${m.commPEN_USDC.toFixed(2)} USDC</div>
      </div>
      <div class="apple-kpi-card" style="border-top:3px solid var(--green)">
        <div class="kpi-head"><span class="kpi-label">COMISIONES USDC</span></div>
        <div class="kpi-value" id="kpi-pen-comm-usdc">$${m.commPEN_USDC.toFixed(2)}</div>
        <div class="kpi-delta">${m.pen.length} operaciones</div>
      </div>
      <div class="apple-kpi-card" style="border-top:3px solid var(--purple)">
        <div class="kpi-head"><span class="kpi-label">TC RETIRAR (VENTA)</span></div>
        <div class="kpi-value" id="kpi-pen-tc-ret">${m.tcRP.toFixed(3)}</div>
        <div class="kpi-delta">Ponderado zona</div>
      </div>
      <div class="apple-kpi-card" style="border-top:3px solid #ff375f">
        <div class="kpi-head"><span class="kpi-label">TC AGREGAR (COMPRA)</span></div>
        <div class="kpi-value" id="kpi-pen-tc-add">${m.tcAP.toFixed(3)}</div>
        <div class="kpi-delta">Ponderado zona</div>
      </div>
      <div class="apple-kpi-card" style="border-top:3px solid var(--cyan)">
        <div class="kpi-head"><span class="kpi-label">MARGEN SPREAD</span></div>
        <div class="kpi-value" id="kpi-pen-spread">${m.spreadP.toFixed(2)}%</div>
        <div class="kpi-delta">Diferencial operativo</div>
      </div>
    </div>

    <div class="record-box" style="margin-top:14px">
      <div style="font-size:12px;font-weight:750">🏦 Movimiento Bancario · PEN</div>
      <div class="record-grid" style="grid-template-columns:repeat(3, 1fr)">
        <div class="record-card"><div class="record-lbl">🟢 ENTRADAS (RETIRAR)</div><div class="record-val" id="rec-pen-in" style="color:var(--green)">S/. ${m.penIn.toFixed(2)}</div><div class="record-sub">Fondos recibidos en tus bancos</div></div>
        <div class="record-card"><div class="record-lbl">🔴 SALIDAS (AGREGAR)</div><div class="record-val" id="rec-pen-out" style="color:var(--red)">S/. ${m.penOut.toFixed(2)}</div><div class="record-sub">Fondos enviados de tus bancos</div></div>
        <div class="record-card"><div class="record-lbl">⚖️ VOLUMEN TOTAL</div><div class="record-val" id="rec-pen-vol" style="color:var(--orange)">S/. ${volTotal.toFixed(2)}</div><div class="record-sub">Balance neto: S/. ${netBalance.toFixed(2)}</div></div>
      </div>
    </div>

    <div class="record-box">
      <div style="display:flex;justify-content:space-between;align-items:center">
        <div style="font-size:12px;font-weight:750">📊 Rentabilidad por Operación · Zona Soles</div>
        <div class="apple-segmented">
          <button class="${solesChartCurrency === 'PEN' ? 'active' : ''}" onclick="switchSolesCurrency('PEN')">Soles (S/.)</button>
          <button class="${solesChartCurrency === 'USDC' ? 'active' : ''}" onclick="switchSolesCurrency('USDC')">USDC ($)</button>
        </div>
      </div>
      <div class="record-grid" style="grid-template-columns:repeat(3, 1fr);margin-top:10px">
        <div class="record-card"><div class="record-lbl">GANADO RETIRANDO</div><div class="record-val" id="rec-pen-gain-ret" style="color:var(--orange)">S/. ${gainRetPEN.toFixed(2)}</div><div class="record-sub">${pctRet.toFixed(1)}% de la zona</div></div>
        <div class="record-card"><div class="record-lbl">GANADO AGREGANDO</div><div class="record-val" id="rec-pen-gain-add" style="color:var(--purple)">S/. ${gainAddPEN.toFixed(2)}</div><div class="record-sub">${pctAdd.toFixed(1)}% de la zona</div></div>
        <div class="record-card"><div class="record-lbl">GANANCIA TOTAL</div><div class="record-val" id="rec-pen-gain-tot" style="color:var(--yellow)">S/. ${gainTotalPEN.toFixed(2)}</div><div class="record-sub">100% rentabilidad PEN</div></div>
      </div>
    </div>

    <div class="chart-box-card">
      <div class="chart-header">
        <div class="chart-title">Evolución de la Rentabilidad · Zona Soles</div>
        <div class="apple-segmented">
          <button class="${solesChartTimeframe === 'Diario' ? 'active' : ''}" onclick="switchSolesTimeframe('Diario')">Diario</button>
          <button class="${solesChartTimeframe === 'Semanal' ? 'active' : ''}" onclick="switchSolesTimeframe('Semanal')">Semanal</button>
        </div>
      </div>
      <div style="display:flex;justify-content:center;align-items:center;gap:18px;margin-bottom:8px;font-size:12px;font-weight:700;flex-wrap:wrap">
        <div style="display:flex;align-items:center;gap:7px">
          <span style="display:inline-block;width:13px;height:13px;border-radius:50%;background:#f59e0b"></span>
          <span>Retirar (${solesChartCurrency === 'PEN' ? 'S/.' : '$'})</span>
        </div>
        <div style="display:flex;align-items:center;gap:7px">
          <span style="display:inline-block;width:13px;height:13px;border-radius:50%;background:#8b5cf6"></span>
          <span>Agregar (${solesChartCurrency === 'PEN' ? 'S/.' : '$'})</span>
        </div>
        <div style="display:flex;align-items:center;gap:7px">
          <span style="display:inline-block;width:13px;height:13px;border-radius:50%;border:3px solid #00c7be;background:#ffffff"></span>
          <span style="color:#00c7be">Acumulado (${solesChartCurrency === 'PEN' ? 'S/.' : '$'})</span>
        </div>
      </div>
      <div id="solesTouchInspectBadge" style="display:none;text-align:center;font-size:11px;font-family:var(--font-mono);font-weight:750;margin-bottom:6px;padding:4px 10px;border-radius:999px;background:var(--surface-sub);border:1px solid var(--glass-border);color:var(--text)"></div>
      <div class="chart-canvas-wrap">
        <div class="chart-canvas-inner" id="solesChartInner">
          <canvas id="solesDualChartCanvas"></canvas>
        </div>
      </div>
    </div>
  `;

  initSolesDualChart(m);
  runRouletteAnimation($("#kpi-pen-gain-net"), gainTotalPEN.toFixed(2), "S/. ");
  runRouletteAnimation($("#kpi-pen-comm-usdc"), m.commPEN_USDC.toFixed(2), "$");
  runRouletteAnimation($("#kpi-pen-tc-ret"), m.tcRP.toFixed(3));
  runRouletteAnimation($("#kpi-pen-tc-add"), m.tcAP.toFixed(3));
  runRouletteAnimation($("#kpi-pen-spread"), m.spreadP.toFixed(2), "", "%");
}

function initSolesDualChart(m) {
  const canvas = $("#solesDualChartCanvas");
  if (!canvas) return;
  if (charts.solesDual) charts.solesDual.destroy();

  const grouped = {};
  // Ordenamos cronológicamente de más antiguo a más reciente para que el eje X vaya de D2 -> D14 (y no al revés)
  const chronoPen = [...m.pen].sort((a, b) => a._created - b._created);

  if (currentGranularity === "Anual") {
    for (let i = 1; i <= 12; i++) {
      grouped[MESES_CORTOS[i]] = { ret: 0, add: 0, ops: 0 };
    }
    chronoPen.forEach(x => {
      const k = MESES_CORTOS[x.Mes_Num];
      if (grouped[k]) {
        grouped[k].ops += 1;
        if (x.Type === "Retirar") grouped[k].ret += x.Ganancia_Total_USDC * (solesChartCurrency === "PEN" ? m.rate.pen : 1);
        else grouped[k].add += x.Ganancia_Total_USDC * (solesChartCurrency === "PEN" ? m.rate.pen : 1);
      }
    });
  } else if (currentGranularity === "Trimestral" || currentGranularity === "Histórico") {
    chronoPen.forEach(x => {
      const k = x.Mes_Eje || x.Periodo_Key;
      if (!grouped[k]) grouped[k] = { ret: 0, add: 0, ops: 0 };
      grouped[k].ops += 1;
      if (x.Type === "Retirar") grouped[k].ret += x.Ganancia_Total_USDC * (solesChartCurrency === "PEN" ? m.rate.pen : 1);
      else grouped[k].add += x.Ganancia_Total_USDC * (solesChartCurrency === "PEN" ? m.rate.pen : 1);
    });
  } else if (currentGranularity === "Mensual" && $("#day")?.value && $("#day").value !== "Todos") {
    chronoPen.forEach((x, idx) => {
      const cOp = getDateComponentsInTz(x._created, timezoneMode);
      const hh = String(cOp.hour).padStart(2, "0");
      const mm = String(cOp.minute).padStart(2, "0");
      const key = `${hh}:${mm} (#${idx + 1})`;
      if (!grouped[key]) grouped[key] = { ret: 0, add: 0, ops: 0 };
      grouped[key].ops += 1;
      if (x.Type === "Retirar") grouped[key].ret += x.Ganancia_Total_USDC * (solesChartCurrency === "PEN" ? m.rate.pen : 1);
      else grouped[key].add += x.Ganancia_Total_USDC * (solesChartCurrency === "PEN" ? m.rate.pen : 1);
    });
  } else {
    chronoPen.forEach(x => {
      const key = solesChartTimeframe === "Diario" ? `D${x.Dia}` : `Sem ${Math.ceil(x.Dia / 7)}`;
      if (!grouped[key]) grouped[key] = { ret: 0, add: 0, ops: 0 };
      grouped[key].ops += 1;
      if (x.Type === "Retirar") grouped[key].ret += x.Ganancia_Total_USDC * (solesChartCurrency === "PEN" ? m.rate.pen : 1);
      else grouped[key].add += x.Ganancia_Total_USDC * (solesChartCurrency === "PEN" ? m.rate.pen : 1);
    });
  }

  const labels = Object.keys(grouped);
  const retData = labels.map(k => +grouped[k].ret.toFixed(2));
  const addData = labels.map(k => +grouped[k].add.toFixed(2));

  let runAcc = 0;
  const lineData = labels.map(k => {
    runAcc += (grouped[k].ret + grouped[k].add);
    return +runAcc.toFixed(2);
  });

  const isDark = currentTheme === "dark";
  const sym = solesChartCurrency === "PEN" ? "S/." : "$";
  const isMobile = window.innerWidth <= 768;

  const chartInner = $("#solesChartInner");
  if (chartInner) {
    if (isMobile && labels.length > 7) {
      chartInner.style.width = Math.max(window.innerWidth - 32, labels.length * 52) + "px";
    } else {
      chartInner.style.width = "100%";
    }
  }

  const updateSolesInspect = (idx) => {
    const badge = $("#solesTouchInspectBadge");
    if (!badge || idx === null || idx === undefined || idx < 0 || idx >= labels.length) return;
    const dLabel = labels[idx];
    const rVal = retData[idx]?.toFixed(2) ?? "0.00";
    const aVal = addData[idx]?.toFixed(2) ?? "0.00";
    const tVal = lineData[idx]?.toFixed(2) ?? "0.00";
    const isDayBar = currentGranularity === "Mensual" && /^D\d+$/.test(dLabel);
    const dayNum = isDayBar ? dLabel.replace("D", "") : null;
    badge.className = "chart-inspect-pill";
    badge.style.display = "flex";
    badge.innerHTML = `
      <div class="chart-inspect-metrics">
        <span>📅 <b>${isDayBar ? 'Día ' + dayNum : dLabel}</b></span>
        <span style="color:#f59e0b;font-weight:800">Ret: ${sym}${rVal}</span>
        <span style="color:#8b5cf6;font-weight:800">Agr: ${sym}${aVal}</span>
        <span style="color:#00c7be;font-weight:800">Acum: ${sym}${tVal}</span>
      </div>
      ${isDayBar ? `<button type="button" class="chart-inspect-open-btn" onclick="selectVisualDay('${dayNum}')">Ver D${dayNum} →</button>` : ''}
    `;
  };

  const solesDataLabelsPlugin = {
    id: "solesBarDataLabels",
    afterDatasetsDraw(chart) {
      const { ctx } = chart;
      const metaRet = chart.getDatasetMeta(0);
      const metaAdd = chart.getDatasetMeta(1);
      const metaLine = chart.getDatasetMeta(2);
      const fontSize = isMobile ? 10.5 : 12.5;

      ctx.save();
      [metaRet, metaAdd].forEach((meta, dsIndex) => {
        const datasetData = dsIndex === 0 ? retData : addData;
        meta.data.forEach((bar, index) => {
          const val = datasetData[index];
          if (val > 0) {
            const barHeight = bar.base - bar.y;
            const text = `${sym}${val}`;
            ctx.font = `800 ${fontSize}px -apple-system, "SF Pro Text", "SF Mono", Menlo, monospace`;
            const textWidth = ctx.measureText(text).width;

            if (barHeight >= textWidth + 6 && bar.width >= 14) {
              const centerY = bar.y + barHeight / 2;
              ctx.save();
              ctx.translate(bar.x, centerY);
              ctx.rotate(-Math.PI / 2);
              ctx.textAlign = "center";
              ctx.textBaseline = "middle";
              ctx.fillStyle = "#ffffff";
              ctx.shadowColor = "rgba(0, 0, 0, 0.65)";
              ctx.shadowBlur = 4;
              ctx.shadowOffsetY = 1;
              ctx.fillText(text, 0, 0);
              ctx.restore();
            } else if (barHeight >= 6) {
              ctx.textAlign = "center";
              ctx.textBaseline = "bottom";
              ctx.font = `800 ${isMobile ? 8.5 : 10}px -apple-system, "SF Mono", monospace`;
              ctx.fillStyle = dsIndex === 0 ? "#f59e0b" : "#8b5cf6";
              ctx.shadowColor = isDark ? "rgba(0,0,0,0.75)" : "rgba(255,255,255,0.9)";
              ctx.shadowBlur = 3;
              const yOffset = dsIndex === 1 ? 11 : 2;
              ctx.fillText(text, bar.x, Math.max(12, bar.y - yOffset));
            }
          }
        });
      });

      if (metaLine.data.length > 0) {
        const lastPoint = metaLine.data[metaLine.data.length - 1];
        const lastVal = lineData[lineData.length - 1];
        ctx.fillStyle = "#00c7be";
        ctx.textAlign = "right";
        ctx.textBaseline = "bottom";
        ctx.font = `800 ${isMobile ? 11 : 12.5}px -apple-system, 'SF Mono', Menlo, monospace`;
        ctx.fillText(`${sym}${lastVal}`, lastPoint.x + 4, Math.max(16, lastPoint.y - 8));
      }
      ctx.restore();
    }
  };

  charts.solesDual = new Chart(canvas, {
    type: "bar",
    data: {
      labels,
      datasets: [
        {
          label: `Ganado retirando (${sym})`,
          data: retData,
          backgroundColor: "#f59e0b",
          borderRadius: 999,
          borderSkipped: false,
          maxBarThickness: isMobile ? 22 : 34,
          barPercentage: 0.86,
          categoryPercentage: 0.84,
          yAxisID: "y"
        },
        {
          label: `Ganado agregando (${sym})`,
          data: addData,
          backgroundColor: "#8b5cf6",
          borderRadius: 999,
          borderSkipped: false,
          maxBarThickness: isMobile ? 22 : 34,
          barPercentage: 0.86,
          categoryPercentage: 0.84,
          yAxisID: "y"
        },
        {
          type: "line",
          label: `Acumulado (${sym})`,
          data: lineData,
          borderColor: "#00c7be",
          borderWidth: isMobile ? 2.2 : 3.4,
          pointBackgroundColor: "#ffffff",
          pointBorderColor: "#00c7be",
          pointBorderWidth: isMobile ? 1.5 : 3.2,
          pointRadius: isMobile ? 2.5 : 6.0,
          pointHoverRadius: isMobile ? 5.0 : 8.0,
          tension: 0.28,
          yAxisID: "y1"
        }
      ]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      animation: {
        y: {
          from: ctx => ctx.chart.scales.y.getPixelForValue(0),
          duration: 750,
          easing: "easeOutQuart"
        }
      },
      interaction: { mode: "index", intersect: false },
      scales: {
        x: { grid: { display: false }, ticks: { color: isDark ? "#86868b" : "#6e6e73", font: { weight: "600", size: isMobile ? 9 : 10 } } },
        y: {
          grid: { color: isDark ? "rgba(255,255,255,0.05)" : "rgba(0,0,0,0.06)" },
          ticks: { color: isDark ? "#86868b" : "#6e6e73", font: { size: isMobile ? 9 : 11, family: "SF Mono, monospace" } },
          grace: "22%"
        },
        y1: {
          position: "right",
          grid: { display: false },
          ticks: { color: "#00c7be", font: { weight: "750", size: isMobile ? 9 : 11, family: "SF Mono, monospace" } },
          grace: "22%"
        }
      },
      plugins: {
        legend: { display: false },
        tooltip: { enabled: !isMobile }
      },
      onClick: (evt, activeElements) => {
        if (!activeElements || !activeElements.length) return;
        const idx = activeElements[0].index;
        updateSolesInspect(idx);
        const lbl = labels[idx] || "";
        const now = performance.now();
        if (currentGranularity === "Mensual" && /^D\d+$/.test(lbl)) {
          if (canvas._lastTapIdx === idx && (now - (canvas._lastTapTime || 0)) < 380) {
            canvas._lastTapIdx = null;
            selectVisualDay(lbl.replace("D", ""));
          } else {
            canvas._lastTapIdx = idx;
            canvas._lastTapTime = now;
          }
        }
      },
      onHover: (evt, activeElements) => {
        if (activeElements && activeElements.length > 0) {
          updateSolesInspect(activeElements[0].index);
        }
      }
    },
    plugins: [solesDataLabelsPlugin]
  });

  if (labels.length > 0) updateSolesInspect(labels.length - 1);
}

window.switchSolesCurrency = c => { solesChartCurrency = c; renderSolesView(computeMetrics(processedOps)); };
window.switchSolesTimeframe = t => { solesChartTimeframe = t; renderSolesView(computeMetrics(processedOps)); };

function renderPersonalView(m) {
  if (m.empty) {
    $("#view-personal").innerHTML = renderEmptyState();
    return;
  }

  const avgDur = m.current.reduce((s, x) => s + x.Duracion_Min, 0) / (m.current.length || 1);
  const sortedDur = [...m.current.map(x => x.Duracion_Min)].sort((a,b) => a - b);
  const medDur = sortedDur.length ? sortedDur[Math.floor(sortedDur.length / 2)] : 0;
  const fastestDur = sortedDur.length ? sortedDur[0] : 0;

  const microOps = m.current.filter(x => num(x["Funds To Send Amount"]) < 50 || num(x["Funds To Receive Amount"]) < 50).length;
  const macroOps = m.current.length - microOps;

  const totalVolumeUSD = m.current.reduce((s, x) => s + (num(x["Funds To Send Amount"]) + num(x["Funds To Receive Amount"])) / 2, 0);
  const avgTicketUSD = m.current.length ? totalVolumeUSD / m.current.length : 0;

  // Filtrar intentos del mismo periodo para calcular Efectividad de Cierre / Cancelaciones
  const pVal = $("#period")?.value;
  const dVal = $("#day")?.value;
  const dFrom = $("#dateFrom")?.value;
  const dTo = $("#dateTo")?.value;
  let periodAttempts = m.attempts || [];
  if (currentGranularity === "Rango" && dFrom && dTo) {
    const fromTime = new Date(`${dFrom}T00:00:00Z`).getTime();
    const toTime = new Date(`${dTo}T23:59:59Z`).getTime();
    periodAttempts = periodAttempts.filter(x => x._created.getTime() >= fromTime && x._created.getTime() <= toTime);
  } else if (currentGranularity === "Mensual" && pVal && pVal !== "all") {
    periodAttempts = periodAttempts.filter(x => x.Periodo_Key === pVal && (dVal === "Todos" || !dVal || x.Dia === parseInt(dVal, 10)));
  } else if (currentGranularity === "Trimestral" && pVal && pVal !== "all") {
    periodAttempts = periodAttempts.filter(x => `${x.Año}-${x.Trimestre}` === pVal);
  } else if (currentGranularity === "Anual" && pVal && pVal !== "all") {
    periodAttempts = periodAttempts.filter(x => String(x.Año) === pVal);
  }
  const canceledOpsCount = periodAttempts.filter(x => x.Status !== "Completada").length;
  const conversionRatePct = periodAttempts.length > 0 ? (m.current.length / periodAttempts.length) * 100 : 100;

  const methodStats = {};
  m.current.forEach(x => {
    const met = x["Payment Method"] || "Otros";
    if (!methodStats[met]) {
      methodStats[met] = { ops: 0, canceled: 0, gain: 0, totalDur: 0, volume: 0 };
    }
    methodStats[met].ops++;
    methodStats[met].gain += x.Ganancia_Total_USDC;
    methodStats[met].totalDur += x.Duracion_Min;
    methodStats[met].volume += (num(x["Funds To Send Amount"]) + num(x["Funds To Receive Amount"])) / 2;
  });
  periodAttempts.filter(x => x.Status !== "Completada").forEach(x => {
    const met = x["Payment Method"] || "Otros";
    if (!methodStats[met]) {
      methodStats[met] = { ops: 0, canceled: 0, gain: 0, totalDur: 0, volume: 0 };
    }
    methodStats[met].canceled++;
  });

  const diasSemana = ["Domingo", "Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado"];
  const dowCounts = Array(7).fill(0);
  const dowGains = Array(7).fill(0);
  m.current.forEach(x => {
    const d = x.Weekday ?? getDateComponentsInTz(x._created, timezoneMode).weekday;
    dowCounts[d]++;
    dowGains[d] += x.Ganancia_Total_USDC;
  });
  const bestDowIndex = dowGains.indexOf(Math.max(...dowGains));

  // --- ANÁLISIS DE TICKETS (MICRO, MEDIANO, MACRO) ---
  const ticketBuckets = {
    micro: { label: "Micro (< $50)", ops: 0, comm: 0, vol: 0 },
    mediano: { label: "Mediano ($50 – $250)", ops: 0, comm: 0, vol: 0 },
    macro: { label: "Macro (> $250)", ops: 0, comm: 0, vol: 0 }
  };

  m.current.forEach(x => {
    const vol = (num(x["Funds To Send Amount"]) + num(x["Funds To Receive Amount"])) / 2;
    const gain = x.Ganancia_Total_USDC;
    if (vol < 50) {
      ticketBuckets.micro.ops++;
      ticketBuckets.micro.comm += gain;
      ticketBuckets.micro.vol += vol;
    } else if (vol <= 250) {
      ticketBuckets.mediano.ops++;
      ticketBuckets.mediano.comm += gain;
      ticketBuckets.mediano.vol += vol;
    } else {
      ticketBuckets.macro.ops++;
      ticketBuckets.macro.comm += gain;
      ticketBuckets.macro.vol += vol;
    }
  });

  // --- ANÁLISIS DE CLIENTES TOP (PEER RANKING) ---
  const peerStats = {};
  m.current.forEach(x => {
    let peer = String(x["Peer Username"] || x["Peer"] || x["Client"] || x["Peer User"] || x["Counterpart"] || "").trim();
    if (!peer || peer === "-" || peer.toLowerCase() === "undefined") {
      peer = "Usuario P2P";
    }
    if (!peerStats[peer]) peerStats[peer] = { ops: 0, gain: 0 };
    peerStats[peer].ops++;
    peerStats[peer].gain += x.Ganancia_Total_USDC;
  });

  const sortedPeers = Object.entries(peerStats)
    .sort((a,b) => b[1].gain - a[1].gain)
    .slice(0, 10);

  $("#view-personal").innerHTML = `
    <div style="font-size:16px;font-weight:800;margin-bottom:12px">👤 Rendimiento Operativo y Métricas Personales</div>

    <div class="kpi-row">
      <div class="apple-kpi-card" style="border-top:3px solid var(--blue)">
        <div class="kpi-head"><span class="kpi-label">MEDIANA CIERRE</span></div>
        <div class="kpi-value" id="kpi-med-time">${medDur.toFixed(1)} min</div>
        <div class="kpi-delta">Tiempo típico de orden</div>
      </div>
      <div class="apple-kpi-card" style="border-top:3px solid var(--purple)">
        <div class="kpi-head"><span class="kpi-label">TIEMPO MEDIO</span></div>
        <div class="kpi-value" id="kpi-avg-time">${avgDur.toFixed(1)} min</div>
        <div class="kpi-delta">Récord rápido: <b>${fastestDur.toFixed(1)} min</b></div>
      </div>
      <div class="apple-kpi-card" style="border-top:3px solid var(--green)">
        <div class="kpi-head"><span class="kpi-label">TICKET PROMEDIO</span></div>
        <div class="kpi-value" id="kpi-avg-ticket">$${avgTicketUSD.toFixed(1)}</div>
        <div class="kpi-delta">Volumen medio x orden</div>
      </div>
      <div class="apple-kpi-card" style="border-top:3px solid var(--orange)">
        <div class="kpi-head"><span class="kpi-label">DISTRIBUCIÓN TICKET</span></div>
        <div class="kpi-value" style="font-size:18px;margin-top:4px"><span style="color:var(--cyan)">${ticketBuckets.micro.ops} Micro</span> / <span style="color:var(--blue)">${ticketBuckets.macro.ops} Macro</span></div>
        <div class="kpi-delta">${((ticketBuckets.macro.ops / (m.current.length || 1)) * 100).toFixed(0)}% tickets > $250</div>
      </div>
      <div class="apple-kpi-card" style="border-top:3px solid var(--cyan)">
        <div class="kpi-head"><span class="kpi-label">DÍA MÁS PRODUCTIVO</span></div>
        <div class="kpi-value" style="font-size:18px;margin-top:4px">${diasSemana[bestDowIndex]}</div>
        <div class="kpi-delta" style="color:var(--green)">+$${dowGains[bestDowIndex].toFixed(2)} (${dowCounts[bestDowIndex]} ops)</div>
      </div>
    </div>

    <!-- MÓDULO MICRO VS MACRO TICKETS INTEGRADO -->
    <div class="record-box" style="margin-bottom:16px;padding:18px">
      <div style="font-size:14px;font-weight:750;margin-bottom:14px;display:flex;align-items:center;gap:8px">
        <span>🎯</span> Desglose de Rentabilidad: Micro vs. Macro Tickets
      </div>

      <div class="split-grid" style="align-items:center;margin-bottom:16px">
        <!-- TABLA DESGLOSE RANGO TICKETS -->
        <div class="table-card" style="margin-bottom:0;padding:10px;background:var(--surface-sub)">
          <div class="table-scroll">
            <table class="apple-data-table ticket-breakdown-table">
              <thead>
                <tr>
                  <th>RANGO TICKET</th>
                  <th style="text-align:right">OPS</th>
                  <th style="text-align:right">COMISIÓN</th>
                  <th style="text-align:right">MEDIA/OP</th>
                  <th style="text-align:right">VOLUMEN</th>
                </tr>
              </thead>
              <tbody>
                ${Object.values(ticketBuckets).map(b => `
                  <tr>
                    <td><b>${b.label}</b></td>
                    <td style="text-align:right">${b.ops}</td>
                    <td style="text-align:right;color:var(--green);font-weight:750">$${b.comm.toFixed(2)}</td>
                    <td style="text-align:right">$${(b.ops ? b.comm / b.ops : 0).toFixed(2)}</td>
                    <td style="text-align:right">$${b.vol.toLocaleString('es-ES', {minimumFractionDigits: 0, maximumFractionDigits: 0})}</td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        </div>

        <!-- DONUT EJECUTIVO DISTRIBUCIÓN DE OPS POR TICKET -->
        <div style="display:flex;flex-direction:column;gap:8px">
          <div style="font-size:10.5px;font-weight:750;color:var(--muted);text-transform:uppercase;letter-spacing:0.5px;text-align:center">Distribución de Ops por Ticket</div>
          <div class="exec-donut-layout" style="min-height:195px">
            <div class="exec-donut-canvas-box" style="width:170px;height:170px">
              <canvas id="ticketDonutCanvas"></canvas>
              <div class="exec-donut-center">
                <div class="exec-donut-center-val" id="ticketDonutCenterOps">${m.current.length}</div>
                <div class="exec-donut-center-lbl">OPERACIONES</div>
                <div class="exec-donut-center-sub" id="ticketDonutCenterSub">+$${m.totalCommUSDC.toFixed(2)}</div>
              </div>
            </div>
            <div class="exec-donut-legend" id="ticketDonutCustomLegend"></div>
          </div>
        </div>
      </div>

      <!-- BARRAS COMPARATIVAS CON DOBLE EJE: COMISIONES TOTALES VS MEDIA POR OPERACIÓN -->
      <div style="margin-top:12px;padding-top:14px;border-top:1px solid var(--glass-border)">
        <div style="font-size:12.5px;font-weight:750;margin-bottom:8px;text-align:center">Comisiones Totales vs Media por Operación</div>
        <div style="display:flex;justify-content:center;align-items:center;gap:16px;margin-bottom:8px;font-size:11px;font-weight:700;flex-wrap:wrap">
          <div style="display:flex;align-items:center;gap:6px">
            <span style="display:inline-block;width:11px;height:11px;border-radius:50%;background:#0284c7"></span>
            <span>Ganancia Total ($ USDC)</span>
          </div>
          <div style="display:flex;align-items:center;gap:6px">
            <span style="display:inline-block;width:11px;height:11px;border-radius:50%;background:#818cf8"></span>
            <span style="color:#818cf8">Media por Op ($ / orden)</span>
          </div>
        </div>
        <div class="chart-canvas-wrap" style="height:245px">
          <div class="chart-canvas-inner">
            <canvas id="ticketBarChartCanvas"></canvas>
          </div>
        </div>
      </div>
    </div>

    <!-- MÓDULO RANKING DE CLIENTES TOP -->
    <div class="record-box" style="margin-bottom:16px;padding:18px">
      <div style="font-size:14px;font-weight:750;margin-bottom:12px;display:flex;align-items:center;gap:8px">
        <span>🏆</span> Ranking de Clientes Top
      </div>

      <div class="split-grid personal-peers-grid">
        <!-- TABLA TOP CLIENTES -->
        <div class="table-card" style="margin-bottom:0;padding:12px;background:var(--surface-sub)">
          <div class="table-header-row">
            <div class="table-title" style="font-size:12px">Detalle por Cliente</div>
          </div>
          <div class="table-scroll">
            <table class="apple-data-table">
              <thead>
                <tr>
                  <th>CLIENTE / PEER</th>
                  <th style="text-align:right">OPS</th>
                  <th style="text-align:right">GANANCIA ($ USDC)</th>
                </tr>
              </thead>
              <tbody>
                ${sortedPeers.map(([peer, s]) => `
                  <tr>
                    <td><b>${peer}</b></td>
                    <td style="text-align:right">${s.ops}</td>
                    <td style="text-align:right;color:var(--green);font-weight:750">$${s.gain.toFixed(2)}</td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        </div>

        <!-- GRÁFICO HORIZONTAL TOP CLIENTES -->
        <div style="display:flex;flex-direction:column;justify-content:center;min-width:0">
          <div style="font-size:11.5px;font-weight:750;margin-bottom:8px;text-align:center">Top Clientes ($ USDC)</div>
          <div class="chart-canvas-wrap" style="height:${Math.max(260, sortedPeers.length * 36)}px">
            <div class="chart-canvas-inner">
              <canvas id="peersBarChartCanvas"></canvas>
            </div>
          </div>
        </div>
      </div>
    </div>

    <!-- RESUMEN DE EFECTIVIDAD DE CIERRE Y CANCELACIONES -->
    <div class="comp-bar" style="margin-bottom:14px">
      <div class="comp-metric"><span>🎯 <b>Efectividad de Cierre P2P:</b> <b style="color:var(--green)">${conversionRatePct.toFixed(1)}%</b></span></div>
      <div class="comp-metric"><span>Completadas: <b>${m.current.length} ops</b></span></div>
      <div class="comp-metric"><span>Canceladas / Fallidas: <b style="color:var(--red)">${canceledOpsCount} ops</b></span></div>
      <div class="comp-metric"><span>Intentos Totales: <b>${periodAttempts.length}</b></span></div>
      <div class="comp-metric"><span>Operaciones Cliente (No-Cajero excluidas): <b>${(metricIndex.personalClientOps || []).length} históricas</b></span></div>
    </div>

    <!-- TABLA DE EFICIENCIA POR MÉTODO DE PAGO -->
    <div class="table-card" style="margin-bottom:14px">
      <div class="table-header-row">
        <div class="table-title">⚡ Desglose de Eficiencia, Efectividad y Velocidad por Método</div>
      </div>
      <div class="table-scroll">
        <table class="apple-data-table">
          <thead>
            <tr>
              <th>MÉTODO</th>
              <th>COMPLETADAS</th>
              <th>CANCELADAS</th>
              <th>ÉXITO (%)</th>
              <th>GANANCIA GENERADA</th>
              <th>VELOCIDAD PROMEDIO</th>
              <th>TICKET MEDIO</th>
              <th>% VOLUMEN</th>
            </tr>
          </thead>
          <tbody>
            ${Object.entries(methodStats).filter(([_, st]) => st.ops > 0 || st.canceled > 0).sort((a,b) => b[1].gain - a[1].gain).map(([name, stat]) => {
              const tot = stat.ops + stat.canceled;
              const rateEx = tot > 0 ? ((stat.ops / tot) * 100).toFixed(1) : "100.0";
              return `
              <tr>
                <td><b>${name}</b></td>
                <td>${stat.ops} ops</td>
                <td style="color:${stat.canceled > 0 ? 'var(--red)' : 'var(--muted)'}">${stat.canceled}</td>
                <td><b>${rateEx}%</b></td>
                <td style="color:var(--green);font-weight:750">+$${stat.gain.toFixed(2)}</td>
                <td>${stat.ops ? (stat.totalDur / stat.ops).toFixed(1) : '0.0'} min</td>
                <td>$${stat.ops ? (stat.volume / stat.ops).toFixed(1) : '0.0'}</td>
                <td>${((stat.volume / (totalVolumeUSD || 1)) * 100).toFixed(1)}%</td>
              </tr>
            `}).join('')}
          </tbody>
        </table>
      </div>
    </div>

    <!-- DISTRIBUCIÓN HORARIA Y DÍAS DE LA SEMANA -->
    <div class="split-grid">
      <div class="chart-box-card" style="margin-bottom:0">
        <div class="chart-header">
          <div class="chart-title">Distribución Horaria (Horas más activas)</div>
        </div>
        <div class="chart-canvas-wrap compact">
          <div class="chart-canvas-inner" id="hoursChartInner">
            <canvas id="hoursChartCanvas"></canvas>
          </div>
        </div>
      </div>
      <div class="chart-box-card" style="margin-bottom:0">
        <div class="chart-header">
          <div class="chart-title">Rendimiento por Día de la Semana</div>
        </div>
        <div class="chart-canvas-wrap compact">
          <div class="chart-canvas-inner" id="dowChartInner">
            <canvas id="dowChartCanvas"></canvas>
          </div>
        </div>
      </div>
    </div>
  `;

  initTicketCharts(ticketBuckets);
  initPeersChart(sortedPeers);
  initHoursChart(m);
  initDowChart(dowCounts, dowGains);
  runRouletteAnimation($("#kpi-med-time"), medDur.toFixed(1), "", " min");
  runRouletteAnimation($("#kpi-avg-time"), avgDur.toFixed(1), "", " min");
  runRouletteAnimation($("#kpi-avg-ticket"), avgTicketUSD.toFixed(1), "$");
}

function initTicketCharts(buckets) {
  const donutCanvas = $("#ticketDonutCanvas");
  const isDark = currentTheme === "dark";
  const isMobile = window.innerWidth <= 768;

  const items = [
    { key: "mediano", name: "Mediano ($50–$250)", short: "Mediano", ops: buckets.mediano.ops, comm: buckets.mediano.comm, color: "#8b5cf6" },
    { key: "macro", name: "Macro (> $250)", short: "Macro", ops: buckets.macro.ops, comm: buckets.macro.comm, color: "#2997ff" },
    { key: "micro", name: "Micro (< $50)", short: "Micro", ops: buckets.micro.ops, comm: buckets.micro.comm, color: "#00c7be" }
  ];
  const totalOps = items.reduce((s, x) => s + x.ops, 0) || 1;
  const totalComm = items.reduce((s, x) => s + x.comm, 0);

  if (donutCanvas) {
    if (charts.ticketDonut) charts.ticketDonut.destroy();
    const cOpsEl = $("#ticketDonutCenterOps");
    const cLblEl = donutCanvas.parentElement?.querySelector(".exec-donut-center-lbl");
    const cSubEl = $("#ticketDonutCenterSub");

    const setTicketCenter = (idx) => {
      if (idx === null || idx === undefined || !items[idx]) {
        if (cOpsEl) { cOpsEl.textContent = `${items.reduce((s, x) => s + x.ops, 0)}`; cOpsEl.style.color = "var(--text)"; }
        if (cLblEl) cLblEl.textContent = "OPERACIONES";
        if (cSubEl) cSubEl.textContent = `+$${totalComm.toFixed(2)}`;
        return;
      }
      const it = items[idx];
      const pct = ((it.ops / totalOps) * 100).toFixed(1);
      if (cOpsEl) { cOpsEl.textContent = `${it.ops} ops`; cOpsEl.style.color = it.color; }
      if (cLblEl) cLblEl.textContent = `${it.short} (${pct}%)`;
      if (cSubEl) cSubEl.textContent = `+$${it.comm.toFixed(2)} USDC`;
    };

    charts.ticketDonut = new Chart(donutCanvas, {
      type: "doughnut",
      data: {
        labels: items.map(x => x.name),
        datasets: [{
          data: items.map(x => x.ops),
          backgroundColor: items.map(x => x.color),
          borderColor: isDark ? "rgba(16, 20, 31, 0.9)" : "rgba(255, 255, 255, 0.95)",
          borderWidth: 2.5,
          borderRadius: 6,
          spacing: 2,
          hoverOffset: 6
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        cutout: "74%",
        plugins: {
          legend: { display: false },
          tooltip: { enabled: false }
        },
        onClick: (evt, activeEls) => {
          setTicketCenter(activeEls && activeEls.length ? activeEls[0].index : null);
        },
        onHover: (evt, activeEls) => {
          setTicketCenter(activeEls && activeEls.length ? activeEls[0].index : null);
        }
      }
    });

    const legendEl = $("#ticketDonutCustomLegend");
    if (legendEl) {
      legendEl.innerHTML = items.map(it => {
        const pct = ((it.ops / totalOps) * 100).toFixed(1);
        return `
          <div class="exec-legend-item">
            <div class="exec-legend-top">
              <div class="exec-legend-name">
                <span class="exec-legend-dot" style="background:${it.color};box-shadow:0 0 8px ${it.color}66"></span>
                <span class="exec-legend-title">${it.name}</span>
              </div>
              <span class="exec-legend-gain">+$${it.comm.toFixed(2)}</span>
            </div>
            <div class="exec-legend-bar-bg">
              <div class="exec-legend-bar-fill" style="width:${pct}%;background:${it.color}"></div>
            </div>
            <div class="exec-legend-meta">
              <span>${it.ops} ${it.ops === 1 ? 'orden' : 'órdenes'}</span>
              <b>${pct}%</b>
            </div>
          </div>
        `;
      }).join("");
    }
  }

  const barCanvas = $("#ticketBarChartCanvas");
  if (barCanvas) {
    if (charts.ticketBar) charts.ticketBar.destroy();

    const labels = ["Micro (< $50)", "Mediano ($50–$250)", "Macro (> $250)"];
    const totalComms = [buckets.micro.comm, buckets.mediano.comm, buckets.macro.comm].map(v => +v.toFixed(2));
    const avgComms = [
      buckets.micro.ops ? buckets.micro.comm / buckets.micro.ops : 0,
      buckets.mediano.ops ? buckets.mediano.comm / buckets.mediano.ops : 0,
      buckets.macro.ops ? buckets.macro.comm / buckets.macro.ops : 0
    ].map(v => +v.toFixed(2));

    const ticketLabelsPlugin = {
      id: "ticketBarLabels",
      afterDatasetsDraw(chart) {
        const { ctx } = chart;
        const currentIsDark = currentTheme === "dark";
        const currentIsMobile = window.innerWidth <= 768;
        const fontSize = currentIsMobile ? 11 : 12.5;

        ctx.save();
        chart.data.datasets.forEach((dataset, dsIndex) => {
          const meta = chart.getDatasetMeta(dsIndex);
          meta.data.forEach((bar, index) => {
            const val = dataset.data[index];
            if (val > 0) {
              const text = `$${val.toFixed(2)}`;
              const barHeight = bar.base - bar.y;
              ctx.font = `800 ${fontSize}px -apple-system, "SF Pro Text", "SF Mono", Menlo, monospace`;
              const textWidth = ctx.measureText(text).width;

              if (barHeight >= textWidth + 10 && bar.width >= 18) {
                const centerY = bar.y + barHeight / 2;
                ctx.save();
                ctx.translate(bar.x, centerY);
                ctx.rotate(-Math.PI / 2);
                ctx.textAlign = "center";
                ctx.textBaseline = "middle";
                ctx.fillStyle = "#ffffff";
                ctx.shadowColor = "rgba(0, 0, 0, 0.65)";
                ctx.shadowBlur = 4;
                ctx.shadowOffsetY = 1;
                ctx.fillText(text, 0, 0);
                ctx.restore();
              } else {
                ctx.textAlign = "center";
                ctx.textBaseline = "bottom";
                ctx.shadowColor = "transparent";
                ctx.fillStyle = dsIndex === 1 ? "#818cf8" : (currentIsDark ? "#ffffff" : "#1d1d1f");
                ctx.fillText(text, bar.x, Math.max(14, bar.y - 4));
              }
            }
          });
        });
        ctx.restore();
      }
    };

    charts.ticketBar = new Chart(barCanvas, {
      type: "bar",
      data: {
        labels,
        datasets: [
          {
            label: "Ganancia Total ($ USDC)",
            data: totalComms,
            backgroundColor: "#0284c7",
            borderRadius: 999,
            borderSkipped: false,
            maxBarThickness: isMobile ? 30 : 38,
            barPercentage: 0.82,
            categoryPercentage: 0.72,
            yAxisID: "y"
          },
          {
            label: "Media por Op ($ USDC)",
            data: avgComms,
            backgroundColor: "#818cf8",
            borderRadius: 999,
            borderSkipped: false,
            maxBarThickness: isMobile ? 30 : 38,
            barPercentage: 0.82,
            categoryPercentage: 0.72,
            yAxisID: "y1"
          }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        scales: {
          x: {
            grid: { display: false },
            ticks: {
              color: isDark ? "#86868b" : "#6e6e73",
              font: { size: isMobile ? 9.5 : 11, weight: "700" },
              maxRotation: 0,
              minRotation: 0
            }
          },
          y: {
            position: "left",
            title: { display: !isMobile, text: "Total ($)", color: "#0284c7", font: { size: 10, weight: "700" } },
            grid: { color: isDark ? "rgba(255,255,255,0.05)" : "rgba(0,0,0,0.06)" },
            ticks: { color: "#0284c7", font: { size: 9, weight: "700", family: "SF Mono, monospace" } },
            grace: "22%"
          },
          y1: {
            position: "right",
            title: { display: !isMobile, text: "Media/Op ($)", color: "#818cf8", font: { size: 10, weight: "700" } },
            grid: { display: false },
            ticks: { color: "#818cf8", font: { size: 9, weight: "700", family: "SF Mono, monospace" } },
            grace: "25%"
          }
        },
        plugins: {
          legend: { display: false }
        }
      },
      plugins: [ticketLabelsPlugin]
    });
  }
}

function initPeersChart(sortedPeers) {
  const canvas = $("#peersBarChartCanvas");
  if (!canvas || !sortedPeers.length) return;
  if (charts.peers) charts.peers.destroy();

  const isDark = currentTheme === "dark";
  const isMobile = window.innerWidth <= 768;
  const labels = sortedPeers.map(p => {
    const raw = String(p[0] || "");
    const maxLen = isMobile ? 12 : 18;
    return raw.length > maxLen ? `${raw.slice(0, maxLen - 1)}…` : raw;
  });
  const fullLabels = sortedPeers.map(p => String(p[0] || ""));
  const data = sortedPeers.map(p => +p[1].gain.toFixed(2));
  const opsArr = sortedPeers.map(p => p[1].ops || 0);

  const peerLabelsPlugin = {
    id: "peerHBarLabels",
    afterDatasetsDraw(chart) {
      const { ctx } = chart;
      const meta = chart.getDatasetMeta(0);
      const currentIsDark = currentTheme === "dark";
      ctx.save();
      meta.data.forEach((bar, idx) => {
        const val = data[idx];
        if (val > 0) {
          const text = `$${val.toFixed(2)}`;
          ctx.font = `800 ${isMobile ? 10 : 11}px -apple-system, 'SF Pro Text', 'SF Mono', monospace`;
          ctx.textBaseline = "middle";
          const textW = ctx.measureText(text).width;
          const barWidth = bar.x - bar.base;

          if (barWidth >= textW + 16) {
            ctx.textAlign = "center";
            ctx.fillStyle = "#ffffff";
            ctx.shadowColor = "rgba(0, 0, 0, 0.65)";
            ctx.shadowBlur = 3;
            ctx.fillText(text, bar.base + barWidth / 2, bar.y);
          } else {
            ctx.textAlign = "left";
            ctx.fillStyle = currentIsDark ? "#ffffff" : "#1d1d1f";
            ctx.shadowColor = "transparent";
            ctx.fillText(text, bar.x + 6, bar.y);
          }
        }
      });
      ctx.restore();
    }
  };

  charts.peers = new Chart(canvas, {
    type: "bar",
    data: {
      labels,
      datasets: [{
        data,
        backgroundColor: isDark ? "#2997ff" : "#1d8cf8",
        hoverBackgroundColor: "#00c7be",
        borderRadius: 999,
        borderSkipped: false,
        maxBarThickness: 22,
        barPercentage: 0.78
      }]
    },
    options: {
      indexAxis: "y",
      responsive: true,
      maintainAspectRatio: false,
      scales: {
        x: {
          grid: { color: isDark ? "rgba(255,255,255,0.05)" : "rgba(0,0,0,0.06)" },
          ticks: {
            color: "#86868b",
            font: { size: 9.5, family: "SF Mono, monospace" },
            callback: v => `$${v}`
          },
          grace: "22%"
        },
        y: {
          grid: { display: false },
          ticks: { color: isDark ? "#f5f5f7" : "#1d1d1f", font: { size: isMobile ? 9.5 : 10.5, weight: "600" } }
        }
      },
      plugins: {
        legend: { display: false },
        tooltip: {
          callbacks: {
            title: items => fullLabels[items[0]?.dataIndex] || "",
            label: c => ` Ganancia: $${c.raw.toFixed(2)} USDC (${opsArr[c.dataIndex]} ops)`
          }
        }
      }
    },
    plugins: [peerLabelsPlugin]
  });
}

function initHoursChart(m) {
  const canvas = $("#hoursChartCanvas");
  if (!canvas) return;
  if (charts.hours) charts.hours.destroy();

  const isDark = currentTheme === "dark";
  const isMobile = window.innerWidth <= 768;
  const hoursCount = Array(24).fill(0);
  const hoursGain = Array(24).fill(0);

  m.current.forEach(x => {
    const h = x.Hora ?? getDateComponentsInTz(x._created, timezoneMode).hour;
    if (h >= 0 && h < 24) {
      hoursCount[h]++;
      hoursGain[h] += x.Ganancia_Total_USDC;
    }
  });

  const labels = Array.from({ length: 24 }, (_, i) => `${String(i).padStart(2, "0")}h`);
  const data = hoursGain.map(v => +v.toFixed(2));

  const hoursInner = $("#hoursChartInner");
  if (hoursInner) {
    if (isMobile) {
      hoursInner.style.width = Math.max(window.innerWidth - 36, 24 * 34) + "px";
    } else {
      hoursInner.style.width = "100%";
    }
  }

  const hoursLabelsPlugin = {
    id: "hoursBarLabels",
    afterDatasetsDraw(chart) {
      const { ctx } = chart;
      const meta = chart.getDatasetMeta(0);
      const currentIsDark = currentTheme === "dark";
      ctx.save();
      meta.data.forEach((bar, idx) => {
        const val = data[idx];
        if (val > 0) {
          const text = `$${Math.round(val)}`;
          ctx.font = `800 ${isMobile ? 9.5 : 9.5}px -apple-system, 'SF Mono', monospace`;
          ctx.textAlign = "center";
          const barHeight = bar.base - bar.y;
          const textW = ctx.measureText(text).width;

          if (barHeight >= textW + 10 && bar.width >= 14) {
            ctx.save();
            ctx.translate(bar.x, bar.y + barHeight / 2);
            ctx.rotate(-Math.PI / 2);
            ctx.textBaseline = "middle";
            ctx.fillStyle = "#ffffff";
            ctx.shadowColor = "rgba(0, 0, 0, 0.65)";
            ctx.shadowBlur = 3;
            ctx.fillText(text, 0, 0);
            ctx.restore();
          } else {
            ctx.textBaseline = "bottom";
            ctx.fillStyle = currentIsDark ? "#e5e7eb" : "#1d1d1f";
            ctx.fillText(text, bar.x, Math.max(12, bar.y - 3));
          }
        }
      });
      ctx.restore();
    }
  };

  charts.hours = new Chart(canvas, {
    type: "bar",
    data: {
      labels,
      datasets: [{
        label: "Ganancia ($)",
        data,
        backgroundColor: isDark ? "#2997ff" : "#1d8cf8",
        hoverBackgroundColor: "#00c7be",
        borderRadius: 999,
        borderSkipped: false,
        maxBarThickness: isMobile ? 22 : 20,
        barPercentage: 0.78
      }]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      scales: {
        x: {
          grid: { display: false },
          ticks: {
            color: "#86868b",
            font: { size: isMobile ? 9.5 : 9, weight: "600" },
            maxRotation: 0,
            autoSkip: !isMobile
          }
        },
        y: {
          grid: { color: isDark ? "rgba(255,255,255,0.05)" : "rgba(0,0,0,0.06)" },
          ticks: { color: "#86868b", font: { size: 9, family: "SF Mono, monospace" }, callback: v => `$${v}` },
          grace: "20%"
        }
      },
      plugins: {
        legend: { display: false },
        tooltip: {
          callbacks: {
            label: c => ` Ganancia: $${c.raw.toFixed(2)} USDC (${hoursCount[c.dataIndex]} ops)`
          }
        }
      }
    },
    plugins: [hoursLabelsPlugin]
  });
}

function initDowChart(counts, gains) {
  const canvas = $("#dowChartCanvas");
  if (!canvas) return;
  if (charts.dow) charts.dow.destroy();

  const isDark = currentTheme === "dark";
  const isMobile = window.innerWidth <= 768;
  const labels = ["Dom", "Lun", "Mar", "Mié", "Jue", "Vie", "Sáb"];
  const data = gains.map(g => +g.toFixed(2));

  const dowInner = $("#dowChartInner");
  if (dowInner) {
    dowInner.style.width = "100%";
  }

  const dowLabelsPlugin = {
    id: "dowBarLabels",
    afterDatasetsDraw(chart) {
      const { ctx } = chart;
      const meta = chart.getDatasetMeta(0);
      const currentIsDark = currentTheme === "dark";
      ctx.save();
      meta.data.forEach((bar, idx) => {
        const val = data[idx];
        if (val > 0) {
          const text = `$${val.toFixed(0)}`;
          ctx.font = `800 ${isMobile ? 10.5 : 11.5}px -apple-system, 'SF Pro Text', 'SF Mono', monospace`;
          ctx.textAlign = "center";
          const barHeight = bar.base - bar.y;
          const textW = ctx.measureText(text).width;

          if (barHeight >= textW + 12 && bar.width >= 20) {
            ctx.save();
            ctx.translate(bar.x, bar.y + barHeight / 2);
            ctx.rotate(-Math.PI / 2);
            ctx.textBaseline = "middle";
            ctx.fillStyle = "#ffffff";
            ctx.shadowColor = "rgba(0, 0, 0, 0.65)";
            ctx.shadowBlur = 3;
            ctx.fillText(text, 0, 0);
            ctx.restore();
          } else {
            ctx.textBaseline = "bottom";
            ctx.fillStyle = currentIsDark ? "#f5f5f7" : "#1d1d1f";
            ctx.fillText(text, bar.x, Math.max(14, bar.y - 4));
          }
        }
      });
      ctx.restore();
    }
  };

  charts.dow = new Chart(canvas, {
    type: "bar",
    data: {
      labels,
      datasets: [{
        label: "Ganancia ($)",
        data,
        backgroundColor: "#30d158",
        hoverBackgroundColor: "#34d968",
        borderRadius: 999,
        borderSkipped: false,
        maxBarThickness: isMobile ? 28 : 34,
        barPercentage: 0.72,
        categoryPercentage: 0.78
      }]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      scales: {
        x: {
          grid: { display: false },
          ticks: {
            color: isDark ? "#a1a8b8" : "#4b5563",
            font: { size: isMobile ? 10 : 11, weight: "700" },
            maxRotation: 0
          }
        },
        y: {
          grid: { color: isDark ? "rgba(255,255,255,0.05)" : "rgba(0,0,0,0.06)" },
          ticks: {
            color: "#86868b",
            font: { size: 9.5, family: "SF Mono, monospace" },
            callback: v => `$${v}`
          },
          grace: "22%"
        }
      },
      plugins: {
        legend: { display: false },
        tooltip: {
          callbacks: {
            label: c => ` Ganancia: $${c.raw.toFixed(2)} USDC (${counts[c.dataIndex] || 0} ops)`
          }
        }
      }
    },
    plugins: [dowLabelsPlugin]
  });
}

function calcularIRPFAirTM(baseImponible) {
  // Referencia mínima: 5.550 estatal / 5.790 Andalucía
  const UMBRAL_EXENTO = 5550;
  if (baseImponible <= UMBRAL_EXENTO) {
    return { cuota: 0, efectivo: 0, superado: false };
  }
  const baseGravable = baseImponible - UMBRAL_EXENTO;
  // Escala ahorro sobre el excedente
  let cuota = 0;
  if (baseGravable <= 6000) {
    cuota = baseGravable * 0.19;
  } else if (baseGravable <= 50000) {
    cuota = 6000 * 0.19 + (baseGravable - 6000) * 0.21;
  } else {
    cuota = 6000 * 0.19 + 44000 * 0.21 + (baseGravable - 50000) * 0.23;
  }
  const efectivo = (cuota / baseImponible) * 100;
  return { cuota, efectivo, superado: true };
}

function renderFiscalView(m) {
  if (m.empty) {
    $("#view-fiscal").innerHTML = renderEmptyState();
    return;
  }

  const availableYears = [...new Set(m.completed.map(x => x.Año))].sort().reverse();
  if (!fiscalSelectedYear || !availableYears.includes(fiscalSelectedYear)) {
    fiscalSelectedYear = availableYears[0] || 2026;
  }

  const opsYear = m.completed.filter(x => x.Año === fiscalSelectedYear);
  const totalCommYearUSDC = opsYear.reduce((s, x) => s + x.Ganancia_Total_USDC, 0);
  const totalGainEUR = totalCommYearUSDC * m.rate.eur;

  const fiscalResult = calcularIRPFAirTM(totalGainEUR);
  const cuotaFinal = fiscalResult.cuota;
  const tipoEfectivo = fiscalResult.efectivo;

  // Comparativa con año previo
  const prevYearOps = m.completed.filter(x => x.Año === fiscalSelectedYear - 1);
  const prevYearGainEUR = prevYearOps.reduce((s, x) => s + x.Ganancia_Total_USDC, 0) * m.rate.eur;
  const diffYearPct = prevYearGainEUR > 0 ? ((totalGainEUR - prevYearGainEUR) / prevYearGainEUR) * 100 : 0;
  const diffSign = diffYearPct >= 0 ? "+" : "";

  // Desglose trimestral Q1-Q4 (reparto proporcional de la cuota anual estimada)
  const quarters = [1, 2, 3, 4].map(q => {
    const qOps = opsYear.filter(x => x.Trimestre === `Q${q}`);
    const qGainEUR = qOps.reduce((s, x) => s + x.Ganancia_Total_USDC, 0) * m.rate.eur;
    return {
      name: `Q${q}`,
      ops: qOps.length,
      gain: qGainEUR,
      irpf: totalGainEUR > 0 ? (qGainEUR / totalGainEUR) * cuotaFinal : 0
    };
  });

  // Comparativo histórico anual
  const annualHistory = availableYears.map(yr => {
    const yOps = m.completed.filter(x => x.Año === yr);
    const yGain = yOps.reduce((s, x) => s + x.Ganancia_Total_USDC, 0) * m.rate.eur;
    const yFiscal = calcularIRPFAirTM(yGain);
    return {
      year: yr,
      ops: yOps.length,
      gain: yGain,
      irpf: yFiscal.cuota
    };
  });

  // Barra de referencia visual (5.550 estatal / 5.790 Andalucía)
  const UMBRAL_ANDALUCIA = 5790;
  const pctBarra = Math.min((totalGainEUR / UMBRAL_ANDALUCIA) * 100, 100);
  const bajoReferencia = totalGainEUR <= UMBRAL_ANDALUCIA;

  // Etiqueta coherente con el ejercicio fiscal seleccionado
  const pLabel = `Ejercicio ${fiscalSelectedYear}`;

  $("#view-fiscal").innerHTML = `
    <div class="fiscal-top-strip">
      <div class="fiscal-top-title">Control Fiscal <span class="fiscal-top-period">· ${pLabel}</span></div>
      <select id="fiscalYearSelect" class="fiscal-year-select" onchange="switchFiscalYear(this.value)" aria-label="Ejercicio fiscal">
        ${availableYears.map(y => `<option value="${y}" ${y === fiscalSelectedYear ? 'selected' : ''}>Ejercicio ${y}</option>`).join('')}
      </select>
    </div>

    <!-- 3 TARJETAS SUPERIORES -->
    <div class="kpi-row fiscal-kpi-row">
      <div class="apple-kpi-card" style="border-top:3px solid var(--blue)">
        <div class="kpi-head"><span class="kpi-label">GANANCIA AIRTM ${fiscalSelectedYear}</span></div>
        <div class="kpi-value" id="kpi-fiscal-base">€${totalGainEUR.toLocaleString('es-ES', {minimumFractionDigits: 2, maximumFractionDigits: 2})}</div>
        <div class="kpi-delta ${diffYearPct >= 0 ? 'pos' : 'neg'}">${prevYearGainEUR > 0 ? `${diffSign}${diffYearPct.toFixed(1)}% vs ${fiscalSelectedYear - 1}` : `Ejercicio ${fiscalSelectedYear}`}</div>
      </div>
      <div class="apple-kpi-card" style="border-top:3px solid var(--green)">
        <div class="kpi-head"><span class="kpi-label">IRPF ESTIMADO</span></div>
        <div class="kpi-value" id="kpi-fiscal-cuota" style="color:${cuotaFinal > 0 ? 'var(--red)' : 'var(--text)'}">€${cuotaFinal.toLocaleString('es-ES', {minimumFractionDigits: 2, maximumFractionDigits: 2})}</div>
        <div class="kpi-delta">Escala estatal + aut.</div>
      </div>
      <div class="apple-kpi-card fiscal-kpi-span-mobile" style="border-top:3px solid var(--purple)">
        <div class="kpi-head"><span class="kpi-label">TIPO EFECTIVO</span></div>
        <div class="kpi-value" id="kpi-fiscal-rate">${tipoEfectivo.toFixed(2)}%</div>
        <div class="kpi-delta">${opsYear.length} ops · ${fiscalSelectedYear}</div>
      </div>
    </div>

    <!-- BARRA DE REFERENCIA VISUAL ESTATAL / ANDALUCÍA -->
    <div class="record-box fiscal-ref-box">
      <div class="fiscal-ref-head">
        <div class="fiscal-ref-title">Referencia anual: 5.550 € estatal · 5.790 € Andalucía</div>
        <span class="fiscal-status-pill ${bajoReferencia ? 'is-ok' : 'is-warn'}">
          <span class="fiscal-status-dot"></span>
          ${bajoReferencia ? 'Bajo referencia' : 'Supera referencia'}
        </span>
      </div>
      <div class="portfolio-progress fiscal-progress-track">
        <div class="fiscal-progress-fill ${bajoReferencia ? '' : 'is-warn'}" style="width:${pctBarra}%"></div>
      </div>
      <div class="fiscal-ref-scale">
        <span>0 €</span>
        <span class="fiscal-ref-current">Ganancia: €${totalGainEUR.toLocaleString('es-ES', {minimumFractionDigits: 2, maximumFractionDigits: 2})}</span>
        <span>5.790 €</span>
      </div>
    </div>

    <!-- GRID SPLIT: TABLAS A LA IZQUIERDA Y GRÁFICO MENSUAL A LA DERECHA -->
    <div class="split-grid fiscal-split-grid">
      <div class="fiscal-tables-col">
        <div class="table-card">
          <div class="table-header-row">
            <div class="table-title">Desglose Trimestral (${fiscalSelectedYear})</div>
          </div>
          <div class="table-scroll">
            <table class="apple-data-table">
              <thead>
                <tr>
                  <th>PERIODO</th>
                  <th style="text-align:right">OPS</th>
                  <th style="text-align:right">GANANCIA (€)</th>
                  <th style="text-align:right">IRPF EST. (€)</th>
                </tr>
              </thead>
              <tbody>
                ${quarters.map(q => `
                  <tr>
                    <td><b>${q.name}</b></td>
                    <td style="text-align:right">${q.ops}</td>
                    <td style="text-align:right;font-weight:700">€${q.gain.toLocaleString('es-ES', {minimumFractionDigits: 2, maximumFractionDigits: 2})}</td>
                    <td style="text-align:right;color:var(--muted)">€${q.irpf.toFixed(2)}</td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        </div>

        <div class="table-card">
          <div class="table-header-row">
            <div class="table-title">Comparativo Anual — Airtm</div>
          </div>
          <div class="table-scroll">
            <table class="apple-data-table">
              <thead>
                <tr>
                  <th>AÑO</th>
                  <th style="text-align:right">OPS</th>
                  <th style="text-align:right">GANANCIA (€)</th>
                  <th style="text-align:right">IRPF EST. (€)</th>
                </tr>
              </thead>
              <tbody>
                ${annualHistory.map(a => `
                  <tr>
                    <td><b>${a.year}</b></td>
                    <td style="text-align:right">${a.ops}</td>
                    <td style="text-align:right;font-weight:700">€${a.gain.toLocaleString('es-ES', {minimumFractionDigits: 2, maximumFractionDigits: 2})}</td>
                    <td style="text-align:right;color:var(--muted)">€${a.irpf.toFixed(2)}</td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      <div class="chart-box-card fiscal-chart-card">
        <div class="chart-header">
          <div class="chart-title">Ganancia Airtm por mes (${fiscalSelectedYear})</div>
        </div>
        <div class="chart-canvas-wrap">
          <div class="chart-canvas-inner" id="fiscalChartInner">
            <canvas id="fiscalMonthlyChartCanvas"></canvas>
          </div>
        </div>
      </div>
    </div>

    <div class="fiscal-disclaimer">
      Estimación orientativa basada únicamente en la ganancia de Airtm disponible en los datos. No incorpora otros ingresos ni deducciones personales.
    </div>
  `;

  initFiscalMonthlyChart(opsYear, m.rate.eur);
  runRouletteAnimation($("#kpi-fiscal-base"), totalGainEUR.toFixed(2), "€");
  runRouletteAnimation($("#kpi-fiscal-cuota"), cuotaFinal.toFixed(2), "€");
  runRouletteAnimation($("#kpi-fiscal-rate"), tipoEfectivo.toFixed(2), "", "%");
}

function initFiscalMonthlyChart(opsYear, eurRate) {
  const canvas = $("#fiscalMonthlyChartCanvas");
  if (!canvas) return;
  if (charts.fiscalMonthly) charts.fiscalMonthly.destroy();

  const monthGains = Array(12).fill(0);
  opsYear.forEach(x => {
    const idx = x.Mes_Num - 1;
    if (idx >= 0 && idx < 12) {
      monthGains[idx] += x.Ganancia_Total_USDC * eurRate;
    }
  });

  const isMobile = window.innerWidth <= 768;
  const labels = ["Ene", "Feb", "Mar", "Abr", "May", "Jun", "Jul", "Ago", "Sep", "Oct", "Nov", "Dic"];
  const data = monthGains.map(v => +v.toFixed(2));
  let acc = 0;
  const lineData = data.map(v => {
    acc += v;
    return +acc.toFixed(2);
  });
  const isDark = currentTheme === "dark";

  const fiscalInner = $("#fiscalChartInner");
  if (fiscalInner) {
    if (isMobile) {
      fiscalInner.style.width = Math.max(window.innerWidth - 36, labels.length * 46) + "px";
    } else {
      fiscalInner.style.width = "100%";
    }
  }

  const fiscalLabelsPlugin = {
    id: "fiscalBarLabels",
    afterDatasetsDraw(chart) {
      const { ctx } = chart;
      const meta = chart.getDatasetMeta(0);
      ctx.save();
      meta.data.forEach((bar, idx) => {
        const val = data[idx];
        if (val > 0) {
          const text = `€${val.toFixed(2)}`;
          const fontSize = isMobile ? 10.5 : 11.5;
          ctx.font = `800 ${fontSize}px -apple-system, 'SF Pro Text', 'SF Mono', Menlo, monospace`;
          ctx.textAlign = "center";
          const barHeight = bar.base - bar.y;

          if (barHeight >= 44) {
            ctx.save();
            ctx.translate(bar.x, bar.y + barHeight / 2);
            ctx.rotate(-Math.PI / 2);
            ctx.textBaseline = "middle";
            ctx.fillStyle = "#ffffff";
            ctx.shadowColor = "rgba(0, 0, 0, 0.65)";
            ctx.shadowBlur = 4;
            ctx.fillText(text, 0, 0);
            ctx.restore();
          } else {
            ctx.fillStyle = isDark ? "#ffffff" : "#1d1d1f";
            ctx.textBaseline = "bottom";
            ctx.shadowColor = isDark ? "rgba(0,0,0,0.7)" : "rgba(255,255,255,0.9)";
            ctx.shadowBlur = 3;
            ctx.fillText(text, bar.x, Math.max(14, bar.y - 4));
          }
        }
      });
      ctx.restore();
    }
  };

  charts.fiscalMonthly = new Chart(canvas, {
    type: "bar",
    data: {
      labels,
      datasets: [
        {
          label: "Ganancia mes (€)",
          data,
          backgroundColor: isDark ? "#2997ff" : "#1d8cf8",
          hoverBackgroundColor: "#00c7be",
          borderRadius: 999,
          borderSkipped: false,
          maxBarThickness: isMobile ? 28 : 34,
          barPercentage: 0.78
        }
      ]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      scales: {
        x: {
          grid: { display: false },
          ticks: {
            color: isDark ? "#a1a8b8" : "#4b5563",
            font: { size: isMobile ? 10 : 10.5, weight: "600" },
            maxRotation: 0
          }
        },
        y: {
          grid: { color: isDark ? "rgba(255,255,255,0.05)" : "rgba(0,0,0,0.06)" },
          ticks: {
            color: "#86868b",
            font: { size: 9.5, family: "SF Mono, monospace" },
            callback: v => `€${v}`
          },
          grace: "22%"
        }
      },
      plugins: {
        legend: { display: false },
        tooltip: {
          callbacks: {
            label: c => ` Ganancia: €${Number(c.raw || 0).toFixed(2)}`
          }
        }
      }
    },
    plugins: [fiscalLabelsPlugin]
  });
}

window.switchFiscalYear = y => {
  fiscalSelectedYear = parseInt(y, 10);
  renderFiscalView(computeMetrics(processedOps));
};

function renderTarifasView() {
  const discoveredMethods = new Set();
  processedOps.forEach(x => {
    if (x["Payment Method"]) discoveredMethods.add(x["Payment Method"]);
  });

  discoveredMethods.forEach(met => {
    const kRet = `${met}||Retirar`;
    const kAdd = `${met}||Agregar`;
    if (fees[kRet] === undefined) fees[kRet] = 0.0;
    if (fees[kAdd] === undefined) fees[kAdd] = 0.0;
  });

  const allMethods = [...new Set([...discoveredMethods, ...Object.keys(fees).map(k => k.split("||")[0])])].sort();
  const visibleMethods = allMethods.filter(m => showHiddenFees || !hiddenMethods.includes(m));

  $("#view-tarifas").innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:14px;flex-wrap:wrap;gap:10px">
      <div>
        <div style="font-size:18px;font-weight:800">⚙️ Gestión de Comisiones Fijas por Método</div>
        <div style="font-size:11px;color:var(--muted);margin-top:2px">
          Comisiones complementarias por orden. Se detectan automáticamente desde tus operaciones y se guardan localmente.
        </div>
      </div>
      <div style="display:flex;gap:8px;align-items:center">
        <button class="apple-btn ${showHiddenFees ? 'apple-btn-sync' : ''}" onclick="toggleShowHiddenFees()">
          ${showHiddenFees ? '👁️ Ocultar deshabilitados' : `👁 Ver ocultos (${hiddenMethods.length})`}
        </button>
        <button class="apple-btn apple-btn-sync" onclick="openAddMethodModal()">+ Agregar Método</button>
      </div>
    </div>

    <!-- TARJETAS MODERNAS DE MÉTODOS DE PAGO (SIN CAJA ESTRECHA) -->
    <div style="display:grid;grid-template-columns:repeat(auto-fill, minmax(320px, 1fr));gap:14px;margin-bottom:20px">
      ${visibleMethods.map(method => {
        const isHidden = hiddenMethods.includes(method);
        const kRet = `${method}||Retirar`;
        const kAdd = `${method}||Agregar`;
        const feeRet = fees[kRet] ?? 0;
        const feeAdd = fees[kAdd] ?? 0;
        const hasZero = (feeRet === 0 && feeAdd === 0);

        return `
          <div class="record-box" style="margin-bottom:0;padding:16px;border-left:4px solid ${hasZero ? 'var(--orange)' : 'var(--blue)'};opacity:${isHidden ? '0.6' : '1'}">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px">
              <div style="display:flex;align-items:center;gap:8px">
                <span style="font-size:14px;font-weight:750">${method}</span>
                ${hasZero ? `<span class="badge-tag" style="background:rgba(255,159,10,0.18);color:var(--orange)">⚠️ Sin tarifa</span>` : ''}
                ${isHidden ? `<span class="badge-tag" style="background:rgba(128,128,128,0.2);color:var(--muted)">Oculto</span>` : ''}
              </div>
              <button class="apple-btn" onclick="toggleHideMethod('${method}')" style="padding:3px 8px;font-size:9.5px" title="${isHidden ? 'Restablecer a la vista' : 'Ocultar método no usado'}">
                ${isHidden ? 'Mostrar' : 'Ocultar'}
              </button>
            </div>

            <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px">
              <div style="background:var(--surface-sub);border:1px solid var(--glass-border);padding:10px;border-radius:12px">
                <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px">
                  <span class="badge-tag badge-ret">Retirar</span>
                  <span style="font-size:9px;color:var(--muted)">Fija USD</span>
                </div>
                <div style="display:flex;align-items:center;gap:6px">
                  <span style="font-family:var(--font-mono);font-size:12px;color:var(--muted)">$</span>
                  <input type="number" step="0.05" min="0" value="${feeRet}" onchange="updateSingleFee('${kRet}', this.value)" style="width:100%;height:30px;padding:0 8px;font-weight:750;font-size:12px">
                </div>
              </div>

              <div style="background:var(--surface-sub);border:1px solid var(--glass-border);padding:10px;border-radius:12px">
                <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px">
                  <span class="badge-tag badge-add">Agregar</span>
                  <span style="font-size:9px;color:var(--muted)">Fija USD</span>
                </div>
                <div style="display:flex;align-items:center;gap:6px">
                  <span style="font-family:var(--font-mono);font-size:12px;color:var(--muted)">$</span>
                  <input type="number" step="0.05" min="0" value="${feeAdd}" onchange="updateSingleFee('${kAdd}', this.value)" style="width:100%;height:30px;padding:0 8px;font-weight:750;font-size:12px">
                </div>
              </div>
            </div>
          </div>
        `;
      }).join('')}
    </div>

    <div style="display:flex;justify-content:flex-end;gap:10px;margin-top:10px;flex-wrap:wrap">
      <button class="apple-btn" onclick="exportFeesConfig()">📤 Exportar JSON</button>
      <label class="apple-btn" style="cursor:pointer;display:inline-flex;align-items:center;gap:5px">
        📥 Importar JSON
        <input type="file" accept=".json,application/json" style="display:none" onchange="importFeesConfig(this)">
      </label>
      <button class="apple-btn" onclick="resetAllFees()">↩️ Restaurar tarifas predeterminadas</button>
    </div>
  `;
}

window.toggleHideMethod = method => {
  if (hiddenMethods.includes(method)) {
    hiddenMethods = hiddenMethods.filter(m => m !== method);
  } else {
    hiddenMethods.push(method);
  }
  localStorage.setItem("airtm_hidden_methods", JSON.stringify(hiddenMethods));
  toast(`Método ${method} actualizado`);
  renderTarifasView();
};

window.toggleShowHiddenFees = () => {
  showHiddenFees = !showHiddenFees;
  renderTarifasView();
};

window.openAddMethodModal = () => {
  const name = prompt("Introduce el nombre del nuevo método de pago:");
  if (!name || !name.trim()) return;
  const clean = canonicalMethod(name.trim());
  fees[`${clean}||Retirar`] = 0.0;
  fees[`${clean}||Agregar`] = 0.0;
  localStorage.setItem("airtm_fixed_fees_v2", JSON.stringify(fees));
  toast(`Método ${clean} creado exitosamente`);
  renderTarifasView();
};

window.updateSingleFee = (k, v) => {
  fees[k] = parseFloat(v) || 0;
  localStorage.setItem("airtm_fixed_fees_v2", JSON.stringify(fees));
  
  if (processedOps && processedOps.length) {
    processedOps.forEach(op => {
      const fixedFee = op.Is_Acceptor_Bool ? getFixedFee(op["Payment Method"], op.Type) : 0.0;
      op.Comision_Fija_USD = fixedFee;
      op.Ganancia_Total_USDC = (op["Peer Commission"] || 0) + fixedFee;
    });
    rebuildMetricIndex();
  }
  
  metricCache.clear();
  toast("Tarifa fija actualizada y recalculada en todo el sistema");
  if (currentTab === "tarifas") {
    renderTarifasView();
  } else {
    renderActiveTab();
  }
};

window.exportFeesConfig = () => {
  const payload = {
    version: 2,
    exportedAt: new Date().toISOString(),
    fees,
    hiddenMethods
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `AirTM_Tarifas_Config_${new Date().toISOString().slice(0, 10)}.json`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
  toast("📤 Configuración de tarifas exportada");
};

window.importFeesConfig = input => {
  const file = input?.files?.[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = e => {
    try {
      const parsed = JSON.parse(String(e.target?.result || "{}"));
      if (!parsed || typeof parsed.fees !== "object") throw new Error("Formato inválido");
      fees = Object.assign(structuredClone(DEFAULT_FEES), parsed.fees);
      if (Array.isArray(parsed.hiddenMethods)) hiddenMethods = parsed.hiddenMethods;
      localStorage.setItem("airtm_fixed_fees_v2", JSON.stringify(fees));
      localStorage.setItem("airtm_hidden_methods", JSON.stringify(hiddenMethods));
      if (processedOps && processedOps.length) {
        processedOps.forEach(op => {
          const fixedFee = op.Is_Acceptor_Bool ? getFixedFee(op["Payment Method"], op.Type) : 0.0;
          op.Comision_Fija_USD = fixedFee;
          op.Ganancia_Total_USDC = (op["Peer Commission"] || 0) + fixedFee;
        });
        rebuildMetricIndex();
      }
      metricCache.clear();
      toast("📥 Tarifas importadas y recalculadas");
      renderTarifasView();
    } catch (err) {
      console.warn("Error importando tarifas:", err);
      toast("Archivo JSON de tarifas no válido");
    } finally {
      if (input) input.value = "";
    }
  };
  reader.readAsText(file);
};

window.resetAllFees = () => {
  fees = structuredClone(DEFAULT_FEES);
  hiddenMethods = [...DEFAULT_HIDDEN];
  localStorage.removeItem("airtm_fixed_fees_v2");
  localStorage.removeItem("airtm_hidden_methods");
  metricCache.clear();
  toast("Todas las tarifas y métodos restablecidos");
  
  if (processedOps && processedOps.length) {
    processedOps.forEach(op => {
      const fixedFee = op.Is_Acceptor_Bool ? getFixedFee(op["Payment Method"], op.Type) : 0.0;
      op.Comision_Fija_USD = fixedFee;
      op.Ganancia_Total_USDC = (op["Peer Commission"] || 0) + fixedFee;
    });
    rebuildMetricIndex();
  }
  
  renderTarifasView();
  if (currentTab !== "tarifas") renderActiveTab();
};

function renderEmptyState() {
  return `
    <div class="empty-hero">
      <div class="empty-hero-icon" style="display:flex;justify-content:center;margin-bottom:14px">
        <svg width="56" height="56" viewBox="0 0 100 100" fill="none" xmlns="http://www.w3.org/2000/svg">
          <rect width="100" height="100" rx="24" fill="rgba(41, 151, 255, 0.12)" stroke="rgba(41, 151, 255, 0.3)" stroke-width="2"/>
          <rect x="22" y="56" width="12" height="28" rx="4" fill="rgba(41, 151, 255, 0.4)"/>
          <rect x="44" y="42" width="12" height="42" rx="4" fill="rgba(41, 151, 255, 0.5)"/>
          <rect x="66" y="26" width="12" height="58" rx="4" fill="rgba(41, 151, 255, 0.65)"/>
          <path d="M18 64 C32 60, 42 46, 52 43 C64 40, 70 28, 80 24" stroke="#2997ff" stroke-width="5" stroke-linecap="round"/>
          <circle cx="80" cy="24" r="4" fill="#30d158"/>
        </svg>
      </div>
      <div class="empty-hero-title">No hay transacciones cargadas</div>
      <div class="empty-hero-sub">
        Haz clic en <b>🔄 Sincronizar Drive</b> para conectar directamente con tu Google Drive, o carga un archivo local.
      </div>
      <button class="apple-btn apple-btn-sync" onclick="performDriveSync()">🔄 Sincronizar Ahora</button>
    </div>
  `;
}

function renderActiveTab() {
  const m = computeMetrics(processedOps);
  $$(".page-view").forEach(v => v.classList.remove("active"));
  const activeView = $(`#view-${currentTab}`);
  if (activeView) activeView.classList.add("active");

  $$("#navTabs button[data-tab]").forEach(b => {
    const active = b.dataset.tab === currentTab;
    b.classList.toggle("active", active);
    if (active) b.setAttribute("aria-current", "page"); else b.removeAttribute("aria-current");
  });
  $$("#mobileCapsuleNav button").forEach(b => {
    const active = b.dataset.tab === currentTab;
    b.classList.toggle("active", active);
    if (active) b.setAttribute("aria-current", "page"); else b.removeAttribute("aria-current");
  });
  updateNavIndicator();

  if (currentTab === "general") renderGeneralView(m);
  else if (currentTab === "euro") renderEuroView(m);
  else if (currentTab === "soles") renderSolesView(m);
  else if (currentTab === "personal") renderPersonalView(m);
  else if (currentTab === "fiscal") renderFiscalView(m);
  else if (currentTab === "tarifas") renderTarifasView();
}

$$("#navTabs button").forEach(btn => {
  btn.onclick = () => {
    currentTab = btn.dataset.tab;
    renderActiveTab();
  };
});

$$("#mobileCapsuleNav button").forEach(btn => {
  btn.onclick = () => {
    currentTab = btn.dataset.tab;
    renderActiveTab();
    window.scrollTo({ top: 0, behavior: "smooth" });
  };
});

$$('#granularity button').forEach(b => {
  b.onclick = () => {
    currentGranularity = b.dataset.v;
    $$('#granularity button').forEach(x => x.classList.toggle("active", x === b));
    if (currentGranularity !== "Rango") {
      $("#dateFrom").value = "";
      $("#dateTo").value = "";
    }
    syncPeriodSelectors();
    renderActiveTab();
  };
});

$("#period").onchange = () => { syncDaySelector(); syncDateRangeUI(); renderActiveTab(); };
$("#day").onchange = () => { syncDateRangeUI(); renderActiveTab(); };
$("#dateFrom").onchange = () => { syncDateRangeUI(); renderActiveTab(); };
$("#dateTo").onchange = () => { syncDateRangeUI(); renderActiveTab(); };
$("#clearDates").onclick = () => {
  $("#dateFrom").value = "";
  $("#dateTo").value = "";
  syncDateRangeUI();
  renderActiveTab();
};

window.exportCSVReport = function() {
  const m = computeMetrics(processedOps);
  if (m.empty || !m.current.length) return toast("No hay operaciones para exportar");
  const headers = [`FECHA Y HORA (${getTzLabel(timezoneMode)})`,"ZONA","OPERACION","METODO DE PAGO","FONDOS ENVIADOS","DIVISA ENVIADA","FONDOS RECIBIDOS","DIVISA RECIBIDA","PEER COMMISSION (USDC)","TARIFA FIJA (USDC)","GANANCIA TOTAL (USDC)","SERVICE FEE","EXCHANGE RATE"];
  const rows = m.current.map(r => {
    const { zoneCur, sendCur, recCur } = resolveOpCurrencies(r);
    return [
      `"${formatDisplayDate(r._created, true)}"`,
      `"${zoneCur}"`,
      `"${r.Type}"`,
      `"${r["Payment Method"]}"`,
      r["Funds To Send Amount"],
      `"${sendCur}"`,
      r["Funds To Receive Amount"],
      `"${recCur}"`,
      r["Peer Commission"],
      r.Comision_Fija_USD,
      r.Ganancia_Total_USDC,
      r["Service Fee"],
      r["Exchange Rate"] || m.rate.eur
    ];
  });
  const csvContent = "data:text/csv;charset=utf-8," + [headers.join(","), ...rows.map(e => e.join(","))].join("\n");
  const link = document.createElement("a");
  link.setAttribute("href", encodeURI(csvContent));
  link.setAttribute("download", `AirTM_Historial_Consolidado_${new Date().toISOString().slice(0,10)}.csv`);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  toast("CSV descargado con éxito");
};

window.printReport = function() {
  const m = computeMetrics(processedOps);
  if (m.empty || !m.current.length) return toast("No hay operaciones para exportar");

  try {
    if (!window.jspdf || !window.jspdf.jsPDF) throw new Error("Librería jsPDF no disponible");
    const { jsPDF } = window.jspdf;
    const doc = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4" });

    doc.setFont("helvetica", "bold");
    doc.setFontSize(16);
    doc.setTextColor(2, 132, 199);
    doc.text("Reporte Consolidado P2P (Auditoría de Comisiones) — AirTM Pro Analytics", 14, 15);

    doc.setFont("helvetica", "normal");
    doc.setFontSize(9.5);
    doc.setTextColor(100, 116, 139);
    const pLabel = m.current[0]?.Periodo_Label || $("#period").value || "Periodo Actual";
    doc.text(
      `Periodo: ${pLabel}  |  Zona Horaria: ${getTzLabel(timezoneMode)}  |  Operaciones: ${m.ops}  |  Comisiones USDC: $${m.totalCommUSDC.toFixed(2)}  |  Ganancia Global: €${m.globalEUR.toFixed(2)}`,
      14,
      22
    );

    const headers = [
      [
        `FECHA (${timezoneMode})`,
        "ZONA",
        "TIPO",
        "MÉTODO DE PAGO",
        "FONDOS ENVIADOS",
        "FONDOS RECIBIDOS",
        "PEER COMM ($)",
        "FIJA ($)",
        "GANANCIA ($)",
        "TC RATE"
      ]
    ];

    const rows = m.current.map(r => {
      const { zoneCur, sendCur, recCur } = resolveOpCurrencies(r);
      return [
        formatDisplayDate(r._created, true),
        zoneCur,
        r.Type,
        r["Payment Method"],
        formatAmountWithBadge(r["Funds To Send Amount"], sendCur, false),
        formatAmountWithBadge(r["Funds To Receive Amount"], recCur, false),
        `$${num(r["Peer Commission"]).toFixed(2)}`,
        `$${num(r.Comision_Fija_USD).toFixed(2)}`,
        `+$${num(r.Ganancia_Total_USDC).toFixed(2)}`,
        num(r["Exchange Rate"] || r.Net_Exchange_Rate || m.rate.eur).toFixed(3)
      ];
    });

    doc.autoTable({
      head: headers,
      body: rows,
      startY: 27,
      theme: "grid",
      styles: { fontSize: 7.5, cellPadding: 2, font: "helvetica", textColor: [30, 41, 59] },
      headStyles: { fillColor: [15, 23, 42], textColor: [255, 255, 255], fontStyle: "bold", fontSize: 7.5 },
      alternateRowStyles: { fillColor: [248, 250, 252] },
      columnStyles: { 8: { fontStyle: "bold", textColor: [16, 185, 129] } }
    });

    const fileName = `AirTM_Reporte_Consolidado_${pLabel.replace(/\s+/g, "_")}.pdf`;
    doc.save(fileName);
    toast("¡PDF generado y descargado correctamente!");
  } catch (err) {
    console.warn("Fallo exportación jsPDF:", err);
    toast("Error generando PDF");
  }
};

// Pull-to-refresh móvil: comportamiento tipo Chrome/Safari, sin botón permanente.
(function initPullToRefresh() {
  let startY = 0;
  let pullDistance = 0;
  let tracking = false;
  let triggered = false;
  const threshold = 72;
  const maxPull = 118;
  const indicator = () => $("#pullRefreshIndicator");
  const label = () => $("#pullRefreshText");

  document.addEventListener("touchstart", e => {
    if (window.innerWidth > 768 || syncInProgress || window.scrollY > 2) return;
    const t = e.touches && e.touches[0];
    if (!t) return;
    startY = t.clientY;
    pullDistance = 0;
    tracking = true;
    triggered = false;
  }, { passive: true });

  document.addEventListener("touchmove", e => {
    if (!tracking || syncInProgress || window.innerWidth > 768) return;
    const t = e.touches && e.touches[0];
    if (!t) return;
    const dy = t.clientY - startY;
    if (dy <= 0 || window.scrollY > 2) { tracking = false; return; }
    pullDistance = Math.min(maxPull, dy * 0.55);
    const el = indicator();
    if (!el) return;
    el.classList.add("visible");
    el.style.transform = `translate(-50%, ${Math.max(-10, pullDistance - 48)}px) scale(${0.92 + Math.min(pullDistance / maxPull, 1) * 0.08})`;
    if (pullDistance >= threshold) {
      el.classList.add("ready");
      if (label()) label().textContent = "Suelta para actualizar";
      triggered = true;
    } else {
      el.classList.remove("ready");
      if (label()) label().textContent = "Desliza para actualizar";
    }
    // Evita que el navegador dispare su propio pull-to-refresh mientras hacemos el gesto.
    if (dy > 12) e.preventDefault();
  }, { passive: false });

  document.addEventListener("touchend", () => {
    if (!tracking) return;
    tracking = false;
    const el = indicator();
    if (triggered && !syncInProgress) {
      if (el) {
        el.classList.add("visible", "ready", "refreshing");
        el.style.transform = "translate(-50%, 0) scale(1)";
      }
      performDriveSync({ silent: false });
    } else if (el) {
      el.classList.remove("visible", "ready");
      el.style.transform = "";
    }
    pullDistance = 0;
  }, { passive: true });
})();

window.addEventListener("DOMContentLoaded", () => {
  const bootAirtmPro = () => {
    applyTheme(currentTheme);
    syncPeriodSelectors();
    renderActiveTab();
    updateCacheStatus();
    restoreDashboardCache();
    setTimeout(updateNavIndicator, 150);
    initSilkyMobileCapsuleDock();
    initCollapsibleTableCards();

    // El dashboard aparece inmediatamente con la última copia válida; Drive se actualiza en segundo plano.
    setTimeout(() => {
      performDriveSync({ silent: !!processedOps.length });
    }, processedOps.length ? 250 : 350);
  };

  if (typeof window.runAirtmAuthGate === "function") {
    window.runAirtmAuthGate("AirTM Pro Analytics", bootAirtmPro);
  } else {
    document.documentElement.classList.remove("auth-gate-pending");
    bootAirtmPro();
  }
});

/* ============================================================================
 * Silky iOS Spring Mobile Dock + Auto-Collapsible Table Cards
 * ============================================================================ */
function updateMobileCapsuleIndicator() {
  const nav = document.getElementById("mobileCapsuleNav");
  const indicator = document.getElementById("mobileCapsuleIndicator");
  if (!nav || !indicator || nav.classList.contains("is-scrubbing")) return;
  const buttons = Array.from(nav.querySelectorAll(".capsule-btn[data-tab]"));
  const idx = Math.max(0, buttons.findIndex(b => b.dataset.tab === currentTab || b.classList.contains("active")));
  indicator.style.transform = `translate3d(${idx * 100}%, 0, 0)`;
}

function initSilkyMobileCapsuleDock() {
  const nav = document.getElementById("mobileCapsuleNav");
  const indicator = document.getElementById("mobileCapsuleIndicator");
  if (!nav || !indicator || nav.dataset.silkyBound === "1") return;
  nav.dataset.silkyBound = "1";

  const buttons = Array.from(nav.querySelectorAll(".capsule-btn[data-tab]"));
  if (!buttons.length) return;

  let pointerDown = false;
  let isDragging = false;
  let pointerId = null;
  let startX = 0;
  let lastX = 0;
  let lastTime = 0;
  let hoveredIndex = 0;
  let suppressClickUntil = 0;
  let trackLeft = 0;
  let slotW = 1;
  let rafId = 0;
  let currentPos = 0;
  let targetPos = 0;
  let targetVx = 0;
  const DRAG_THRESHOLD_PX = 6;

  const cacheMetrics = () => {
    const rect = nav.getBoundingClientRect();
    const pad = 4;
    trackLeft = rect.left + pad;
    slotW = Math.max(1, (rect.width - pad * 2) / buttons.length);
  };

  const setHover = (idx) => {
    if (idx === hoveredIndex) return;
    hoveredIndex = idx;
    buttons.forEach((b, i) => b.classList.toggle("is-scrub-hover", i === idx));
  };

  const tickLens = () => {
    rafId = 0;
    if (!isDragging) return;
    const diff = targetPos - currentPos;
    currentPos += diff * 0.34;
    const stretch = Math.min(Math.abs(targetVx) * 0.005, 0.10);
    const sx = (1.05 + stretch).toFixed(3);
    const sy = (1.10 - stretch * 0.35).toFixed(3);
    indicator.style.transform = `translate3d(${(currentPos * 100).toFixed(2)}%, 0, 0) scale(${sx}, ${sy})`;
    if (Math.abs(diff) > 0.002 || Math.abs(targetVx) > 0.05) {
      targetVx *= 0.85;
      rafId = requestAnimationFrame(tickLens);
    }
  };

  nav.addEventListener("pointerdown", (ev) => {
    if (ev.pointerType === "mouse" && ev.button !== 0) return;
    const btn = ev.target.closest(".capsule-btn[data-tab]");
    if (!btn) return;
    pointerDown = true;
    isDragging = false;
    pointerId = ev.pointerId;
    startX = lastX = ev.clientX;
    lastTime = performance.now();
    cacheMetrics();
    const activeIdx = Math.max(0, buttons.findIndex(b => b.classList.contains("active")));
    currentPos = activeIdx;
    targetPos = activeIdx;
    targetVx = 0;
    hoveredIndex = Math.max(0, buttons.indexOf(btn));
  });

  nav.addEventListener("pointermove", (ev) => {
    if (!pointerDown || ev.pointerId !== pointerId) return;
    const now = performance.now();
    const dt = Math.max(6, now - lastTime);
    if (!isDragging) {
      if (Math.abs(ev.clientX - startX) < DRAG_THRESHOLD_PX) return;
      isDragging = true;
      nav.classList.add("is-scrubbing");
      try { nav.setPointerCapture(ev.pointerId); } catch (_) {}
      setHover(hoveredIndex);
    }
    targetVx = ((ev.clientX - lastX) / dt) * 16;
    lastX = ev.clientX;
    lastTime = now;

    const rawPos = (ev.clientX - trackLeft) / slotW - 0.5;
    if (rawPos < 0) targetPos = rawPos * 0.22;
    else if (rawPos > buttons.length - 1) targetPos = (buttons.length - 1) + (rawPos - (buttons.length - 1)) * 0.22;
    else targetPos = rawPos;

    setHover(Math.max(0, Math.min(buttons.length - 1, Math.round(rawPos))));
    if (!rafId) rafId = requestAnimationFrame(tickLens);
  });

  const finish = (ev) => {
    if (!pointerDown || (ev && ev.pointerId !== undefined && ev.pointerId !== pointerId)) return;
    pointerDown = false;
    isDragging = false;
    if (rafId) { cancelAnimationFrame(rafId); rafId = 0; }
    try { if (pointerId !== null) nav.releasePointerCapture(pointerId); } catch (_) {}
    pointerId = null;

    const finalIdx = Math.max(0, Math.min(buttons.length - 1, hoveredIndex));
    const targetTab = buttons[finalIdx]?.dataset?.tab;
    nav.classList.remove("is-scrubbing");
    buttons.forEach(b => b.classList.remove("is-scrub-hover"));
    indicator.style.transform = `translate3d(${finalIdx * 100}%, 0, 0)`;

    if (targetTab && targetTab !== currentTab) {
      requestAnimationFrame(() => {
        currentTab = targetTab;
        renderActiveTab();
        window.scrollTo({ top: 0, behavior: "smooth" });
      });
    }
    suppressClickUntil = performance.now() + 280;
  };

  nav.addEventListener("pointerup", finish);
  nav.addEventListener("pointercancel", finish);
  nav.addEventListener("click", (ev) => {
    if (performance.now() < suppressClickUntil) {
      ev.preventDefault();
      ev.stopPropagation();
    }
  }, true);

  // Scroll-reactive floating Liquid Glass header bubbles + subtle bottom dock compaction
  const header = document.querySelector(".apple-header.app-topbar");
  let lastScrollY = window.scrollY || 0;
  let scrollRaf = false;

  const onScrollFrame = () => {
    scrollRaf = false;
    if (window.innerWidth > 768) {
      header?.classList.remove("header-floating-bubbles");
      nav.classList.remove("is-scroll-compact");
      return;
    }
    const y = Math.max(0, window.scrollY || document.documentElement.scrollTop || 0);
    const dy = y - lastScrollY;

    if (header) {
      header.classList.toggle("header-floating-bubbles", y > 14);
    }

    if (!nav.classList.contains("is-scrubbing")) {
      if (y <= 20) {
        nav.classList.remove("is-scroll-compact");
      } else if (dy > 3 && y > 36) {
        nav.classList.add("is-scroll-compact");
      } else if (dy < -3) {
        nav.classList.remove("is-scroll-compact");
      }
    }
    lastScrollY = y;
  };

  window.addEventListener("scroll", () => {
    if (!scrollRaf) {
      scrollRaf = true;
      requestAnimationFrame(onScrollFrame);
    }
  }, { passive: true });

  window.addEventListener("resize", () => {
    if (window.innerWidth > 768) {
      header?.classList.remove("header-floating-bubbles");
      nav.classList.remove("is-scroll-compact");
    }
  }, { passive: true });

  updateMobileCapsuleIndicator();
}

function enhanceCollapsibleTables() {
  const isMobile = window.innerWidth < 680;
  document.querySelectorAll(".table-card").forEach((card) => {
    if (card.dataset.collapsibleEnhanced === "1") return;
    const table = card.querySelector("table");
    if (!table) return;
    card.dataset.collapsibleEnhanced = "1";

    const rowsCount = table.querySelectorAll("tbody tr").length;
    const headerRow = card.querySelector(".table-header-row");
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "table-collapse-toggle";
    btn.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"></polyline></svg><span>${rowsCount > 0 ? rowsCount + " filas" : "Tabla"}</span>`;
    btn.addEventListener("click", () => {
      card.classList.toggle("is-table-collapsed");
    });

    if (headerRow) {
      headerRow.appendChild(btn);
    } else {
      const bar = document.createElement("div");
      bar.className = "table-collapse-bar";
      const titleEl = card.querySelector("h3, h4, .section-title");
      if (titleEl) bar.appendChild(titleEl);
      bar.appendChild(btn);
      card.insertBefore(bar, card.firstChild);
    }

    if (isMobile && rowsCount >= 4) {
      card.classList.add("is-table-collapsed");
    }
  });
}

function initCollapsibleTableCards() {
  const origRender = typeof renderActiveTab === "function" ? renderActiveTab : null;
  if (origRender && !window.__wrappedAirTmRenderActiveTab) {
    window.__wrappedAirTmRenderActiveTab = true;
    window.renderActiveTab = function wrappedRenderActiveTab() {
      const res = origRender.apply(this, arguments);
      updateMobileCapsuleIndicator();
      requestAnimationFrame(enhanceCollapsibleTables);
      return res;
    };
  }
  const observer = new MutationObserver(() => {
    enhanceCollapsibleTables();
  });
  document.querySelectorAll(".page-view").forEach((v) => {
    observer.observe(v, { childList: true, subtree: true });
  });
  enhanceCollapsibleTables();
}

