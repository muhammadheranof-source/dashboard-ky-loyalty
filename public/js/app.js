// ===== STATE =====
let currentMonth = "";
let currentTab = "registered";
let currentROFilter = "";
let dataMode = "db";

// Pagination state
const PAGE_SIZE = 10;
const pagination = {
  ro: { page: 1, data: [] },
  registered: { page: 1, data: [] },
  unregistered: { page: 1, data: [] },
  svgrowth: { page: 1, data: [] },
};

// Sort state per table
const sortState = {
  ro: [],
  registered: [],
  unregistered: [],
  svgrowth: [],
};

// Chart instances
let chartRegStatus = null;
let chartTopRO = null;
let chartSV = null;

// Chart colors — refined indigo/violet palette
const COLORS = {
  primary: "#4f46e5",
  primaryMid: "#6366f1",
  primaryLight: "#818cf8",
  primaryPale: "#c7d2fe",
  accent: "#0ea5e9",
  success: "#34d399",
  successMid: "#10b981",
  danger: "#f87171",
  dangerMid: "#ef4444",
  warning: "#fbbf24",
  purple: "#8b5cf6",
  slate: "#94a3b8",
  muted: "#cbd5e1",
  // Gradasi indigo for grouped bar chart
  barGradasi: [
    "#4f46e5", // indigo-600
    "#6366f1", // indigo-500
    "#818cf8", // indigo-400
    "#a5b4fc", // indigo-300
    "#c7d2fe", // indigo-200
    "#8b5cf6", // violet-500
    "#a78bfa", // violet-400
    "#c4b5fd", // violet-300
    "#7c3aed", // violet-600
    "#6d28d9", // violet-700
  ],
  palette: [
    "#4f46e5",
    "#0ea5e9",
    "#10b981",
    "#f59e0b",
    "#ef4444",
    "#7c3aed",
    "#ec4899",
    "#14b8a6",
    "#f97316",
    "#6366f1",
    "#84cc16",
    "#64748b",
  ],
};

// Month names in Indonesian
const MONTH_NAMES = {
  "01": "Januari",
  "02": "Februari",
  "03": "Maret",
  "04": "April",
  "05": "Mei",
  "06": "Juni",
  "07": "Juli",
  "08": "Agustus",
  "09": "September",
  10: "Oktober",
  11: "November",
  12: "Desember",
};

function formatMonthId(monthId) {
  if (!monthId) return "";
  const cleaned = String(monthId).replace(/-/g, "");
  if (cleaned.length >= 6) {
    const year = cleaned.substring(0, 4);
    const month = cleaned.substring(4, 6);
    const name = MONTH_NAMES[month] || month;
    return name + " " + year;
  }
  return monthId;
}

// ===== TITLE CASE HELPER =====
function toTitleCase(str) {
  if (!str) return "";
  return String(str)
    .toLowerCase()
    .split(/\s+/)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ");
}

// ===== DOM REFS =====
const monthSelect = document.getElementById("monthSelect");
const modeBadge = document.getElementById("modeBadge");
const roFilter = document.getElementById("roFilter");
const btnDownloadCsv = document.getElementById("btnDownloadCsv");
const btnSwitchMode = document.getElementById("btnSwitchMode");
const csvUpload = document.getElementById("csvUpload");

// Summary
const valTarget = document.getElementById("valTarget");
const valRegistered = document.getElementById("valRegistered");
const valUnregistered = document.getElementById("valUnregistered");
const valRegRate = document.getElementById("valRegRate");
const barRegRate = document.getElementById("barRegRate");
const valSvAbove = document.getElementById("valSvAbove");
const valSvSub = document.getElementById("valSvSub");

// Tables
const tableROBody = document.querySelector("#tableRO tbody");
const tableRegisteredBody = document.querySelector("#tableRegistered tbody");
const tableUnregisteredBody = document.querySelector(
  "#tableUnregistered tbody",
);
const tableSvgrowthBody = document.querySelector("#tableSvgrowth tbody");

// ===== FORMATTERS =====
function fmtNum(n) {
  if (n == null) return "-";
  return Number(n).toLocaleString("id-ID");
}

function fmtCurrency(n) {
  if (n == null) return "-";
  return "Rp " + Number(n).toLocaleString("id-ID");
}

function fmtPct(n) {
  if (n == null) return "-";
  return Number(n).toFixed(1) + "%";
}

function fmtK(n) {
  if (n == null) return "";
  const num = Number(n);
  if (num >= 1000000) return (num / 1000000).toFixed(1) + "M";
  if (num >= 1000) {
    const k = num / 1000;
    return k % 1 === 0 ? k.toFixed(0) + "K" : k.toFixed(1) + "K";
  }
  return num.toString();
}

function loadingRow(colspan, tableBody) {
  tableBody.innerHTML =
    '<tr class="loading-row"><td colspan="' +
    colspan +
    '">Loading...</td></tr>';
}

function esc(str) {
  const div = document.createElement("div");
  div.textContent = str;
  return div.innerHTML;
}

// ===== SORTING =====
function getSortValue(item, col) {
  if (col === "sv_status") {
    const sv = Number(item.sales_volume) || 0;
    return sv > 1000000 ? 1 : 0;
  }
  const val = item[col];
  if (val == null) return "";
  return val;
}

function sortData(data, sortArr) {
  if (sortArr.length === 0) return data;
  return [...data].sort((a, b) => {
    for (const { col, dir, type } of sortArr) {
      let va = getSortValue(a, col);
      let vb = getSortValue(b, col);
      if (type === "number") {
        va = Number(va) || 0;
        vb = Number(vb) || 0;
      } else {
        va = String(va).toLowerCase();
        vb = String(vb).toLowerCase();
      }
      if (va < vb) return dir === "asc" ? -1 : 1;
      if (va > vb) return dir === "asc" ? 1 : -1;
    }
    return 0;
  });
}

function initSortableHeaders() {
  document.querySelectorAll("thead th.sortable").forEach((th) => {
    th.addEventListener("click", (e) => {
      const table = th.closest("table");
      const tableId = table.id;
      let stateKey;
      if (tableId === "tableRO") stateKey = "ro";
      else if (tableId === "tableRegistered") stateKey = "registered";
      else if (tableId === "tableUnregistered") stateKey = "unregistered";
      else if (tableId === "tableSvgrowth") stateKey = "svgrowth";
      else return;

      const col = th.dataset.col;
      const type = th.dataset.type;
      const sortArr = sortState[stateKey];
      const existing = sortArr.findIndex((s) => s.col === col);

      if (e.shiftKey) {
        // Multi-column sort
        if (existing >= 0) {
          if (sortArr[existing].dir === "asc") {
            sortArr[existing].dir = "desc";
          } else {
            sortArr.splice(existing, 1);
          }
        } else {
          sortArr.push({ col, dir: "asc", type });
        }
      } else {
        // Single column sort
        if (existing >= 0 && sortArr.length === 1) {
          if (sortArr[0].dir === "asc") {
            sortArr[0].dir = "desc";
          } else {
            sortArr.splice(0, 1);
          }
        } else {
          sortArr.splice(0, sortArr.length);
          sortArr.push({ col, dir: "asc", type });
        }
      }

      // Update header classes
      const headers = table.querySelectorAll("thead th.sortable");
      headers.forEach((h) => {
        h.classList.remove("sort-asc", "sort-desc");
        const s = sortArr.find((x) => x.col === h.dataset.col);
        if (s) h.classList.add(s.dir === "asc" ? "sort-asc" : "sort-desc");
      });

      // Re-sort and render
      const pagState = pagination[stateKey];
      pagState.data = sortData(pagState.data, sortArr);
      pagState.page = 1;

      const renderMap = {
        ro: renderROPage,
        registered: renderRegisteredPage,
        unregistered: renderUnregisteredPage,
        svgrowth: renderSvgrowthPage,
      };
      renderPagination(
        "pag" + stateKey.charAt(0).toUpperCase() + stateKey.slice(1),
        pagState,
        renderMap[stateKey],
      );
    });
  });
}

// ===== PAGINATION WITH ELLIPSIS =====
function renderPagination(containerId, state, renderFn) {
  const container = document.getElementById(containerId);
  if (!container) return;

  const total = state.data.length;
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  if (state.page > totalPages) state.page = totalPages;

  const start = (state.page - 1) * PAGE_SIZE;
  const end = Math.min(start + PAGE_SIZE, total);
  const pageData = state.data.slice(start, end);

  renderFn(pageData);

  if (total === 0) {
    container.innerHTML = '<span class="pagination-info">No data</span>';
    return;
  }

  let html =
    '<span class="pagination-info">' +
    (start + 1) +
    "-" +
    end +
    " of " +
    total +
    "</span>";
  html += '<div class="pagination-controls">';

  // Prev
  html +=
    "<button " +
    (state.page <= 1 ? "disabled" : "") +
    ' data-page="' +
    (state.page - 1) +
    '">&laquo;</button>';

  if (totalPages <= 7) {
    for (let p = 1; p <= totalPages; p++) {
      html +=
        '<button class="' +
        (p === state.page ? "active" : "") +
        '" data-page="' +
        p +
        '">' +
        p +
        "</button>";
    }
  } else {
    // Ellipsis pagination
    const pages = new Set();
    pages.add(1);
    pages.add(totalPages);

    for (let p = state.page - 1; p <= state.page + 1; p++) {
      if (p > 1 && p < totalPages) pages.add(p);
    }

    if (state.page <= 3) {
      pages.add(2);
      pages.add(3);
      pages.add(4);
    }
    if (state.page >= totalPages - 2) {
      pages.add(totalPages - 1);
      pages.add(totalPages - 2);
      pages.add(totalPages - 3);
    }

    const sorted = [...pages].sort((a, b) => a - b);
    let prev = 0;
    for (const p of sorted) {
      if (p - prev > 1) {
        html += '<button class="ellipsis" disabled>...</button>';
      }
      html +=
        '<button class="' +
        (p === state.page ? "active" : "") +
        '" data-page="' +
        p +
        '">' +
        p +
        "</button>";
      prev = p;
    }
  }

  // Next
  html +=
    "<button " +
    (state.page >= totalPages ? "disabled" : "") +
    ' data-page="' +
    (state.page + 1) +
    '">&raquo;</button>';

  html += "</div>";
  container.innerHTML = html;

  container.querySelectorAll("button[data-page]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.page = parseInt(btn.dataset.page);
      renderPagination(containerId, state, renderFn);
    });
  });
}

// ===== API HELPERS =====
async function api(endpoint, params) {
  const qs = params
    ? "?" +
      Object.entries(params)
        .filter(([, v]) => v !== "" && v != null)
        .map(([k, v]) => k + "=" + encodeURIComponent(v))
        .join("&")
    : "";
  const res = await fetch("/api/" + endpoint + qs);
  if (!res.ok) throw new Error("API error: " + res.status);
  return res.json();
}

async function apiPost(endpoint, body) {
  const res = await fetch("/api/" + endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  return res.json();
}

// ===== LOAD MONTHS =====
async function loadMonths() {
  try {
    const months = await api("months");
    monthSelect.innerHTML = "";
    months.forEach((m) => {
      const opt = document.createElement("option");
      opt.value = m;
      opt.textContent = formatMonthId(m);
      monthSelect.appendChild(opt);
    });
    if (months.length > 0) {
      currentMonth = months[0];
      loadAll();
    }
  } catch (err) {
    console.error("Failed to load months:", err);
    monthSelect.innerHTML = "<option>Error loading</option>";
  }
}

// ===== LOAD ALL DATA =====
async function loadAll() {
  if (!currentMonth) return;
  await Promise.all([
    loadSummary(),
    loadROSummary(),
    loadTIDDetail(),
    loadSvgrowth(),
  ]);
}

// ===== SUMMARY =====
async function loadSummary() {
  try {
    const d = await api("summary", { month_id: currentMonth });

    valTarget.textContent = fmtNum(d.total_target);
    valRegistered.textContent = fmtNum(d.total_registered);
    valUnregistered.textContent = fmtNum(d.total_unregistered);

    const regRate = d.reg_rate || 0;
    valRegRate.textContent = fmtPct(regRate);
    barRegRate.style.width = regRate + "%";

    const svRate = d.sv_rate || 0;
    valSvAbove.textContent = fmtNum(d.sv_above_1m);
    // Sub-text: percentage of total registered
    if (valSvSub) {
      valSvSub.textContent = svRate.toFixed(1) + "% dari total registered";
    }

    updateRegStatusChart(d);
    updateSVChart(d);
  } catch (err) {
    console.error("Failed to load summary:", err);
  }
}

// ===== RO SUMMARY =====
async function loadROSummary() {
  try {
    const rows = await api("ro-summary", { month_id: currentMonth });
    pagination.ro.data = rows;
    pagination.ro.page = 1;
    renderPagination("pagRO", pagination.ro, renderROPage);

    // Update RO filter dropdown
    roFilter.innerHTML = '<option value="">All</option>';
    rows.forEach((r) => {
      const opt = document.createElement("option");
      opt.value = r.regional_office;
      opt.textContent = r.regional_office;
      roFilter.appendChild(opt);
    });

    updateTopROChart(rows);
  } catch (err) {
    console.error("Failed to load RO summary:", err);
  }
}

function getProgressClass(rate) {
  if (rate >= 70) return "high";
  if (rate >= 40) return "mid";
  return "low";
}

function renderROPage(pageData) {
  if (pageData.length === 0) {
    tableROBody.innerHTML =
      '<tr class="loading-row"><td colspan="6">No data</td></tr>';
    return;
  }

  tableROBody.innerHTML = pageData
    .map((r) => {
      const rate = r.reg_rate || 0;
      const progressClass = getProgressClass(rate);
      return (
        "<tr>" +
        "<td>" +
        esc(r.regional_office) +
        "</td>" +
        '<td class="num">' +
        fmtNum(r.total_target) +
        "</td>" +
        '<td class="num">' +
        fmtNum(r.registered) +
        "</td>" +
        '<td class="num">' +
        fmtNum(r.unregistered) +
        "</td>" +
        '<td class="num">' +
        fmtPct(rate) +
        "</td>" +
        "<td><div class='table-progress'>" +
        '<div class="table-progress-bar"><div class="table-progress-fill ' +
        progressClass +
        '" style="width:' +
        rate +
        '%"></div></div>' +
        '<span class="table-progress-label">' +
        fmtPct(rate) +
        "</span>" +
        "</div></td></tr>"
      );
    })
    .join("");
}

// ===== TID DETAIL =====
async function loadTIDDetail() {
  try {
    const d = await api("tid-detail", {
      month_id: currentMonth,
      ro: currentROFilter,
    });

    // Add sv_status helper field — softer labels
    const addStatus = (arr) =>
      arr.map((r) => ({
        ...r,
        sv_status:
          Number(r.sales_volume) > 1000000 ? "Diatas 1 Juta" : "Dibawah 1 Juta",
      }));

    pagination.registered.data = addStatus(d.registered || []);
    pagination.registered.page = 1;
    sortDataByKey("registered");
    renderPagination(
      "pagRegistered",
      pagination.registered,
      renderRegisteredPage,
    );

    pagination.unregistered.data = d.unregistered || [];
    pagination.unregistered.page = 1;
    sortDataByKey("unregistered");
    renderPagination(
      "pagUnregistered",
      pagination.unregistered,
      renderUnregisteredPage,
    );
  } catch (err) {
    console.error("Failed to load TID detail:", err);
  }
}

function sortDataByKey(key) {
  if (sortState[key].length > 0) {
    pagination[key].data = sortData(pagination[key].data, sortState[key]);
  }
}

function renderRegisteredPage(pageData) {
  if (pageData.length === 0) {
    tableRegisteredBody.innerHTML =
      '<tr class="loading-row"><td colspan="5">No data</td></tr>';
    return;
  }

  tableRegisteredBody.innerHTML = pageData
    .map((r) => {
      const sv = Number(r.sales_volume) || 0;
      const svClass = sv > 1000000 ? "status-success" : "status-fail";
      const svLabel = sv > 1000000 ? "Diatas 1 Juta" : "Dibawah 1 Juta";
      return (
        "<tr>" +
        "<td>" +
        esc(r.tid) +
        "</td>" +
        "<td>" +
        esc(r.regional_office) +
        "</td>" +
        '<td class="num">' +
        fmtNum(r.total_cashier) +
        "</td>" +
        '<td class="num">' +
        fmtCurrency(r.sales_volume) +
        "</td>" +
        '<td><span class="status-badge ' +
        svClass +
        '">' +
        svLabel +
        "</span></td>" +
        "</tr>"
      );
    })
    .join("");
}

function renderUnregisteredPage(pageData) {
  if (pageData.length === 0) {
    tableUnregisteredBody.innerHTML =
      '<tr class="loading-row"><td colspan="4">No data</td></tr>';
    return;
  }

  tableUnregisteredBody.innerHTML = pageData
    .map(
      (r) =>
        "<tr>" +
        "<td>" +
        esc(r.tid) +
        "</td>" +
        "<td>" +
        esc(r.regional_office) +
        "</td>" +
        '<td class="num">' +
        fmtNum(r.total_cashier) +
        "</td>" +
        '<td class="num">' +
        fmtCurrency(r.sales_volume) +
        "</td>" +
        "</tr>",
    )
    .join("");
}

// ===== SV GROWTH =====
async function loadSvgrowth() {
  try {
    const d = await api("sv-growth", {
      month_id: currentMonth,
      ro: currentROFilter,
    });

    const addStatus = (arr) =>
      arr.map((r) => ({
        ...r,
        sales_volume: r.sales_volume != null ? r.sales_volume : r.sv,
        sv_status:
          Number(r.sales_volume || r.sv) > 1000000
            ? "Diatas 1 Juta"
            : "Dibawah 1 Juta",
      }));

    pagination.svgrowth.data = addStatus(d.rows || []);
    pagination.svgrowth.page = 1;
    sortDataByKey("svgrowth");
    renderPagination("pagSvgrowth", pagination.svgrowth, renderSvgrowthPage);
  } catch (err) {
    console.error("Failed to load SV growth:", err);
  }
}

function renderSvgrowthPage(pageData) {
  if (pageData.length === 0) {
    tableSvgrowthBody.innerHTML =
      '<tr class="loading-row"><td colspan="4">No data</td></tr>';
    return;
  }

  tableSvgrowthBody.innerHTML = pageData
    .map((r) => {
      const sv = Number(r.sales_volume) || 0;
      const svClass = sv > 1000000 ? "status-success" : "status-fail";
      const svLabel = sv > 1000000 ? "Diatas 1 Juta" : "Dibawah 1 Juta";
      return (
        "<tr>" +
        "<td>" +
        esc(r.tid) +
        "</td>" +
        "<td>" +
        esc(r.regional_office) +
        "</td>" +
        '<td class="num">' +
        fmtCurrency(r.sales_volume) +
        "</td>" +
        '<td><span class="status-badge ' +
        svClass +
        '">' +
        svLabel +
        "</span></td>" +
        "</tr>"
      );
    })
    .join("");
}

// ===== CHART PLUGINS =====

const centerTextPlugin = {
  id: "centerText",
  afterDraw(chart) {
    if (chart.config.type !== "doughnut") return;
    const { ctx, chartArea } = chart;
    const meta = chart.getDatasetMeta(0);
    if (!meta || !meta.total) return;

    const centerX = (chartArea.left + chartArea.right) / 2;
    const centerY = (chartArea.top + chartArea.bottom) / 2;

    ctx.save();
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";

    ctx.font = "600 20px 'JetBrains Mono', monospace";
    ctx.fillStyle = "#0f172a";
    ctx.fillText(fmtNum(meta.total), centerX, centerY - 7);

    ctx.font = "500 10px 'Inter', sans-serif";
    ctx.fillStyle = "#94a3b8";
    ctx.fillText("Total", centerX, centerY + 12);

    ctx.restore();
  },
};

const doughnutLabelPlugin = {
  id: "doughnutLabels",
  afterDraw(chart) {
    if (chart.config.type !== "doughnut") return;
    const { ctx } = chart;
    const meta = chart.getDatasetMeta(0);
    if (!meta || !meta.data || !meta.total) return;

    ctx.save();
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.font = "600 10px 'JetBrains Mono', monospace";

    meta.data.forEach((arc, i) => {
      const value = chart.data.datasets[0].data[i];
      if (!value) return;
      const pct = ((value / meta.total) * 100).toFixed(1) + "%";

      const angle = (arc.startAngle + arc.endAngle) / 2;
      const radius = (arc.innerRadius + arc.outerRadius) / 2;
      const x = arc.x + Math.cos(angle) * radius;
      const y = arc.y + Math.sin(angle) * radius;

      ctx.fillStyle = "#0f172a";
      ctx.fillText(pct, x, y);
    });

    ctx.restore();
  },
};

const barLabelPlugin = {
  id: "barLabels",
  afterDatasetsDraw(chart) {
    if (chart.config.type !== "bar") return;
    const { ctx } = chart;

    ctx.save();
    ctx.textAlign = "center";
    ctx.textBaseline = "bottom";
    ctx.font = "600 9px 'JetBrains Mono', monospace";

    chart.data.datasets.forEach((dataset, di) => {
      const meta = chart.getDatasetMeta(di);
      meta.data.forEach((bar, i) => {
        const value = dataset.data[i];
        if (value == null || value === 0) return;

        ctx.fillStyle = dataset.backgroundColor;
        ctx.fillText(fmtK(value), bar.x, bar.y - 4);
      });
    });

    ctx.restore();
  },
};

Chart.register(centerTextPlugin, doughnutLabelPlugin, barLabelPlugin);

// ===== CHART DEFAULTS =====
function getChartDefaults() {
  return {
    responsive: true,
    maintainAspectRatio: false,
    plugins: {
      legend: {
        labels: {
          font: { family: "'Inter', sans-serif", size: 10, weight: "500" },
          color: "#64748b",
          padding: 12,
          usePointStyle: true,
          pointStyle: "circle",
          pointStyleWidth: 10,
        },
      },
      tooltip: {
        backgroundColor: "#1e293b",
        titleFont: { family: "'Inter', sans-serif", size: 11 },
        bodyFont: { family: "'JetBrains Mono', monospace", size: 10 },
        padding: 8,
        cornerRadius: 6,
        displayColors: true,
      },
    },
  };
}

// ===== CHART RENDERERS =====

// Donut charts: Thinner ring (cutout: 72%), consistent legend bottom
function updateRegStatusChart(data) {
  const ctx = document.getElementById("chartRegStatus");
  if (!ctx) return;
  if (chartRegStatus) chartRegStatus.destroy();

  chartRegStatus = new Chart(ctx, {
    type: "doughnut",
    data: {
      labels: ["Registered", "Unregistered"],
      datasets: [
        {
          data: [data.total_registered || 0, data.total_unregistered || 0],
          backgroundColor: [COLORS.successMid, COLORS.danger],
          borderWidth: 0,
          hoverOffset: 6,
        },
      ],
    },
    options: {
      ...getChartDefaults(),
      cutout: "72%", // Thinner ring — modern sleek look
      plugins: {
        ...getChartDefaults().plugins,
        legend: {
          ...getChartDefaults().plugins.legend,
          position: "bottom",
        },
      },
    },
  });
}

// Bar chart: Gradasi indigo colors, no Y-axis grid, Title Case labels
function updateTopROChart(rows) {
  const ctx = document.getElementById("chartTopRO");
  if (!ctx) return;
  if (chartTopRO) chartTopRO.destroy();

  const top10 = rows.slice(0, 10);

  // 3 distinct colors that work well on white background
  const barColors = {
    target: COLORS.primary, // Indigo-600
    registered: COLORS.accent, // Sky-500
    unregistered: COLORS.dangerMid, // Red
  };

  chartTopRO = new Chart(ctx, {
    type: "bar",
    data: {
      labels: top10.map((r) => r.regional_office),
      datasets: [
        {
          label: "Target",
          data: top10.map((r) => r.total_target),
          backgroundColor: barColors.target,
          borderRadius: 4,
          borderSkipped: false,
        },
        {
          label: "Registered",
          data: top10.map((r) => r.registered),
          backgroundColor: barColors.registered,
          borderRadius: 4,
          borderSkipped: false,
        },
        {
          label: "Unregistered",
          data: top10.map((r) => r.unregistered),
          backgroundColor: barColors.unregistered,
          borderRadius: 4,
          borderSkipped: false,
        },
      ],
    },
    options: {
      ...getChartDefaults(),
      scales: {
        x: {
          grid: { display: false },
          ticks: {
            font: { family: "'Inter', sans-serif", size: 9, weight: "500" },
            color: "#64748b",
            maxRotation: 45,
            minRotation: 0,
          },
        },
        y: {
          // Remove Y-axis grid and labels — let bar-top labels do the work
          display: false,
          grid: { display: false },
          beginAtZero: true,
        },
      },
      plugins: {
        ...getChartDefaults().plugins,
        legend: {
          ...getChartDefaults().plugins.legend,
          position: "top",
        },
      },
    },
  });
}

// SV Distribution donut: Thinner ring, consistent bottom legend
function updateSVChart(data) {
  const ctx = document.getElementById("chartSV");
  if (!ctx) return;
  if (chartSV) chartSV.destroy();

  chartSV = new Chart(ctx, {
    type: "doughnut",
    data: {
      labels: ["SV > 1jt", "SV \u2264 1jt"],
      datasets: [
        {
          data: [data.sv_above_1m || 0, data.sv_below_1m || 0],
          backgroundColor: [COLORS.accent, COLORS.warning],
          borderWidth: 0,
          hoverOffset: 6,
        },
      ],
    },
    options: {
      ...getChartDefaults(),
      cutout: "72%", // Thinner ring
      plugins: {
        ...getChartDefaults().plugins,
        legend: {
          ...getChartDefaults().plugins.legend,
          position: "bottom",
        },
      },
    },
  });
}

// ===== MODE =====
async function loadMode() {
  try {
    const d = await api("data-mode");
    dataMode = d.mode;
    updateModeUI();
  } catch (err) {
    console.error("Failed to load mode:", err);
  }
}

function updateModeUI() {
  if (dataMode === "csv") {
    modeBadge.textContent = "CSV";
    modeBadge.className = "mode-badge csv";
    btnSwitchMode.textContent = "Switch to DB";
  } else {
    modeBadge.textContent = "DB";
    modeBadge.className = "mode-badge";
    btnSwitchMode.textContent = "Switch to CSV";
  }
}

// ===== EVENT LISTENERS =====

monthSelect.addEventListener("change", () => {
  currentMonth = monthSelect.value;
  loadAll();
});

document.querySelectorAll(".tab").forEach((tab) => {
  tab.addEventListener("click", () => {
    document
      .querySelectorAll(".tab")
      .forEach((t) => t.classList.remove("active"));
    tab.classList.add("active");

    document
      .querySelectorAll(".tab-content")
      .forEach((tc) => tc.classList.remove("active"));

    currentTab = tab.dataset.tab;
    if (currentTab === "registered") {
      document.getElementById("tabRegistered").classList.add("active");
    } else if (currentTab === "unregistered") {
      document.getElementById("tabUnregistered").classList.add("active");
    } else if (currentTab === "svgrowth") {
      document.getElementById("tabSvgrowth").classList.add("active");
    }

    loadTIDDetail();
    if (currentTab === "svgrowth") loadSvgrowth();
  });
});

roFilter.addEventListener("change", () => {
  currentROFilter = roFilter.value;
  loadTIDDetail();
  if (currentTab === "svgrowth") loadSvgrowth();
});

btnDownloadCsv.addEventListener("click", () => {
  const qs = currentMonth
    ? "?month_id=" + encodeURIComponent(currentMonth)
    : "";
  window.location.href = "/api/download-csv" + qs;
});

csvUpload.addEventListener("change", async (e) => {
  const file = e.target.files[0];
  if (!file) return;

  const formData = new FormData();
  formData.append("csvfile", file);

  try {
    const res = await fetch("/api/upload-csv", {
      method: "POST",
      body: formData,
    });
    const data = await res.json();
    if (res.ok) {
      alert("CSV uploaded. " + data.records + " records loaded.");
      dataMode = "csv";
      updateModeUI();
      await loadMonths();
    } else {
      alert("Error: " + data.error);
    }
  } catch (err) {
    alert("Upload failed: " + err.message);
  }

  csvUpload.value = "";
});

btnSwitchMode.addEventListener("click", async () => {
  const newMode = dataMode === "db" ? "csv" : "db";
  try {
    const data = await apiPost("switch-mode", { mode: newMode });
    if (data.error) {
      alert("Error: " + data.error);
      return;
    }
    dataMode = data.mode;
    updateModeUI();
    await loadMonths();
  } catch (err) {
    alert("Switch mode failed: " + err.message);
  }
});

// ===== INIT =====
(async function init() {
  await loadMode();
  await loadMonths();
  initSortableHeaders();
})();
