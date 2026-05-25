require("dotenv").config({ path: require("path").join(__dirname, ".env") });
const express = require("express");
const { Pool } = require("pg");
const multer = require("multer");
const fs = require("fs");
const path = require("path");
const { parse } = require("csv-parse/sync");
const { stringify } = require("csv-stringify/sync");

const app = express();
const PORT = process.env.PORT || 3000;

// DB connection
const pool = new Pool({
  host: process.env.DB_HOST,
  port: parseInt(process.env.DB_PORT) || 5432,
  database: process.env.DB_NAME,
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
});

// Data mode: 'db' or 'csv'
let dataMode = "db";

// CSV data cache
let csvData = [];

// Multer for CSV upload
const upload = multer({ dest: path.join(__dirname, "uploads/") });

// Ensure data directory exists
const dataDir = path.join(__dirname, "data");
if (!fs.existsSync(dataDir)) fs.mkdirSync(dataDir, { recursive: true });

// Serve static files
app.use(express.static(path.join(__dirname, "public")));
app.use(express.json());

// Load CSV data from file
function loadCsvData() {
  const csvPath = path.join(dataDir, "campaign_data.csv");
  if (fs.existsSync(csvPath)) {
    const content = fs.readFileSync(csvPath, "utf-8");
    csvData = parse(content, { columns: true, skip_empty_lines: true });
    // Convert numeric fields
    csvData = csvData.map((row) => ({
      ...row,
      total_cashier: parseInt(row.total_cashier) || 0,
      target_campaign: parseInt(row.target_campaign) || 0,
      regist_campaign: parseInt(row.regist_campaign) || 0,
      sv: parseFloat(row.sv) || 0,
    }));
    return true;
  }
  return false;
}

// ============ HELPER: Query based on mode ============

async function queryData(sql, params) {
  if (dataMode === "csv") {
    return csvData;
  }
  const result = await pool.query(sql, params);
  return result.rows;
}

// ============ API ENDPOINTS ============

// Get current data mode
app.get("/api/data-mode", (req, res) => {
  res.json({ mode: dataMode });
});

// Switch data mode
app.post("/api/switch-mode", (req, res) => {
  const { mode } = req.body;
  if (mode === "csv") {
    if (loadCsvData()) {
      dataMode = "csv";
      res.json({ mode: "csv", records: csvData.length });
    } else {
      res
        .status(400)
        .json({ error: "No CSV data found. Upload or download CSV first." });
    }
  } else if (mode === "db") {
    dataMode = "db";
    csvData = [];
    res.json({ mode: "db" });
  } else {
    res.status(400).json({ error: 'Invalid mode. Use "db" or "csv".' });
  }
});

// Get available months
app.get("/api/months", async (req, res) => {
  try {
    let rows;
    if (dataMode === "csv") {
      const months = [...new Set(csvData.map((r) => r.month_id))].sort();
      rows = months.map((m) => ({ month_id: m }));
    } else {
      const result = await pool.query(
        "SELECT DISTINCT month_id FROM s_testing.dm_campaign_cashier_loyalty ORDER BY month_id DESC",
      );
      rows = result.rows;
    }
    res.json(rows.map((r) => r.month_id));
  } catch (err) {
    console.error("Error in /api/months:", err);
    res.status(500).json({ error: err.message });
  }
});

// Health check
app.get("/api/health", async (req, res) => {
  try {
    const result = await pool.query("SELECT 1 as ok");
    res.json({ status: "ok", db: result.rows[0] });
  } catch (err) {
    console.error("Health check failed:", err);
    res.status(500).json({ status: "error", error: err.message });
  }
});

// Get summary for a month
app.get("/api/summary", async (req, res) => {
  const { month_id } = req.query;
  if (!month_id) return res.status(400).json({ error: "month_id required" });

  try {
    if (dataMode === "csv") {
      const filtered = csvData.filter((r) => r.month_id === month_id);
      const total_target = filtered.filter(
        (r) => r.target_campaign === 1,
      ).length;
      const total_registered = filtered.filter(
        (r) => r.regist_campaign === 1,
      ).length;
      const total_unregistered = filtered.filter(
        (r) => r.regist_campaign === 0 && r.target_campaign === 1,
      ).length;
      const sv_above_1m = filtered.filter(
        (r) => r.regist_campaign === 1 && r.sv > 1000000,
      ).length;
      const sv_below_1m = filtered.filter(
        (r) => r.regist_campaign === 1 && r.sv <= 1000000,
      ).length;
      const totalSvReg = sv_above_1m + sv_below_1m;
      const summary = {
        total_target,
        total_registered,
        total_unregistered,
        sv_above_1m,
        sv_below_1m,
        reg_rate:
          total_target > 0 ? (total_registered / total_target) * 100 : 0,
        sv_rate: totalSvReg > 0 ? (sv_above_1m / totalSvReg) * 100 : 0,
      };
      return res.json(summary);
    }

    const result = await pool.query(
      `
      SELECT
        COUNT(CASE WHEN target_campaign = 1 THEN 1 END)::int as total_target,
        COUNT(CASE WHEN regist_campaign = 1 THEN 1 END)::int as total_registered,
        COUNT(CASE WHEN regist_campaign = 0 AND target_campaign = 1 THEN 1 END)::int as total_unregistered,
        COUNT(CASE WHEN regist_campaign = 1 AND sv > 1000000 THEN 1 END)::int as sv_above_1m,
        COUNT(CASE WHEN regist_campaign = 1 AND sv <= 1000000 THEN 1 END)::int as sv_below_1m
      FROM s_testing.dm_campaign_cashier_loyalty
      WHERE month_id = $1
    `,
      [month_id],
    );
    const row = result.rows[0];
    row.reg_rate =
      row.total_target > 0
        ? (row.total_registered / row.total_target) * 100
        : 0;
    const totalSvReg = row.sv_above_1m + row.sv_below_1m;
    row.sv_rate = totalSvReg > 0 ? (row.sv_above_1m / totalSvReg) * 100 : 0;
    res.json(row);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Get per-RO summary
app.get("/api/ro-summary", async (req, res) => {
  const { month_id } = req.query;
  if (!month_id) return res.status(400).json({ error: "month_id required" });

  try {
    if (dataMode === "csv") {
      const filtered = csvData.filter((r) => r.month_id === month_id);
      const roMap = {};
      filtered.forEach((r) => {
        if (!roMap[r.regional_office]) {
          roMap[r.regional_office] = {
            regional_office: r.regional_office,
            total_target: 0,
            registered: 0,
            unregistered: 0,
          };
        }
        if (r.target_campaign === 1) roMap[r.regional_office].total_target++;
        if (r.regist_campaign === 1) roMap[r.regional_office].registered++;
        if (r.regist_campaign === 0 && r.target_campaign === 1)
          roMap[r.regional_office].unregistered++;
      });
      const rows = Object.values(roMap)
        .map((r) => ({
          ...r,
          reg_rate:
            r.total_target > 0 ? (r.registered / r.total_target) * 100 : 0,
        }))
        .sort((a, b) => b.total_target - a.total_target);
      return res.json(rows);
    }

    const result = await pool.query(
      `
      SELECT
        regional_office,
        COUNT(CASE WHEN target_campaign = 1 THEN 1 END)::int as total_target,
        COUNT(CASE WHEN regist_campaign = 1 THEN 1 END)::int as registered,
        COUNT(CASE WHEN regist_campaign = 0 AND target_campaign = 1 THEN 1 END)::int as unregistered
      FROM s_testing.dm_campaign_cashier_loyalty
      WHERE month_id = $1
      GROUP BY regional_office
      ORDER BY total_target DESC
    `,
      [month_id],
    );
    const rows = result.rows.map((r) => ({
      ...r,
      reg_rate: r.total_target > 0 ? (r.registered / r.total_target) * 100 : 0,
    }));
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Get TID detail (both registered and unregistered in one call)
app.get("/api/tid-detail", async (req, res) => {
  const { month_id, ro } = req.query;
  if (!month_id) return res.status(400).json({ error: "month_id required" });

  try {
    if (dataMode === "csv") {
      let filtered = csvData.filter((r) => r.month_id === month_id);
      if (ro) filtered = filtered.filter((r) => r.regional_office === ro);

      const registered = filtered
        .filter((r) => r.regist_campaign === 1)
        .map((r) => ({
          tid: r.tid,
          regional_office: r.regional_office,
          total_cashier: r.total_cashier,
          sales_volume: r.sv,
        }));
      const unregistered = filtered
        .filter((r) => r.regist_campaign === 0 && r.target_campaign === 1)
        .map((r) => ({
          tid: r.tid,
          regional_office: r.regional_office,
          total_cashier: r.total_cashier,
          sales_volume: r.sv,
        }));
      return res.json({ registered, unregistered });
    }

    const roFilter = ro ? "AND regional_office = $2" : "";
    const params = ro ? [month_id, ro] : [month_id];

    const regSql = `SELECT tid, regional_office, total_cashier, sv as sales_volume
            FROM s_testing.dm_campaign_cashier_loyalty
            WHERE month_id = $1 AND regist_campaign = 1 ${roFilter}
            ORDER BY regional_office, tid`;
    const unregSql = `SELECT tid, regional_office, total_cashier, sv as sales_volume
            FROM s_testing.dm_campaign_cashier_loyalty
            WHERE month_id = $1 AND regist_campaign = 0 AND target_campaign = 1 ${roFilter}
            ORDER BY regional_office, tid`;

    const [regResult, unregResult] = await Promise.all([
      pool.query(regSql, params),
      pool.query(unregSql, params),
    ]);
    res.json({ registered: regResult.rows, unregistered: unregResult.rows });
  } catch (err) {
    console.error("Error in /api/tid-detail:", err);
    res.status(500).json({ error: err.message });
  }
});

// Get SV growth data
app.get("/api/sv-growth", async (req, res) => {
  const { month_id, ro } = req.query;
  if (!month_id) return res.status(400).json({ error: "month_id required" });

  try {
    if (dataMode === "csv") {
      let filtered = csvData.filter(
        (r) => r.month_id === month_id && r.regist_campaign === 1,
      );
      if (ro) filtered = filtered.filter((r) => r.regional_office === ro);
      const rows = filtered
        .map((r) => ({
          tid: r.tid,
          regional_office: r.regional_office,
          sales_volume: r.sv,
          sv_above_1m: r.sv > 1000000 ? 1 : 0,
        }))
        .sort((a, b) => (b.sales_volume || 0) - (a.sales_volume || 0));
      return res.json({ rows });
    }

    const roFilter = ro ? "AND regional_office = $2" : "";
    const params = ro ? [month_id, ro] : [month_id];

    const result = await pool.query(
      `SELECT
        tid, regional_office, sv as sales_volume,
        CASE WHEN sv > 1000000 THEN 1 ELSE 0 END as sv_above_1m
      FROM s_testing.dm_campaign_cashier_loyalty
      WHERE month_id = $1 AND regist_campaign = 1 ${roFilter}
      ORDER BY sv DESC`,
      params,
    );
    res.json({ rows: result.rows });
  } catch (err) {
    console.error("Error in /api/sv-growth:", err);
    res.status(500).json({ error: err.message });
  }
});

// Download CSV
app.get("/api/download-csv", async (req, res) => {
  const { month_id } = req.query;

  try {
    let rows;
    if (dataMode === "csv") {
      rows = month_id
        ? csvData.filter((r) => r.month_id === month_id)
        : csvData;
    } else {
      let sql, params;
      if (month_id) {
        sql =
          "SELECT * FROM s_testing.dm_campaign_cashier_loyalty WHERE month_id = $1 ORDER BY regional_office, tid";
        params = [month_id];
      } else {
        sql =
          "SELECT * FROM s_testing.dm_campaign_cashier_loyalty ORDER BY month_id, regional_office, tid";
        params = [];
      }
      const result = await pool.query(sql, params);
      rows = result.rows;
    }

    if (!rows.length) return res.status(404).json({ error: "No data found" });

    const csv = stringify(rows, { header: true });

    // Also save to data directory
    fs.writeFileSync(path.join(dataDir, "campaign_data.csv"), csv, "utf-8");

    res.setHeader("Content-Type", "text/csv");
    res.setHeader(
      "Content-Disposition",
      `attachment; filename=campaign_data${month_id ? "_" + month_id : ""}.csv`,
    );
    res.send(csv);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Upload CSV
app.post("/api/upload-csv", upload.single("csvfile"), (req, res) => {
  if (!req.file) return res.status(400).json({ error: "No file uploaded" });

  try {
    const content = fs.readFileSync(req.file.path, "utf-8");
    const records = parse(content, { columns: true, skip_empty_lines: true });

    // Validate columns
    const requiredCols = [
      "month_id",
      "regional_office",
      "tid",
      "total_cashier",
      "target_campaign",
      "regist_campaign",
      "sv",
    ];
    const cols = Object.keys(records[0] || {});
    const missing = requiredCols.filter((c) => !cols.includes(c));
    if (missing.length) {
      fs.unlinkSync(req.file.path);
      return res
        .status(400)
        .json({ error: `Missing columns: ${missing.join(", ")}` });
    }

    // Save to data directory
    fs.copyFileSync(req.file.path, path.join(dataDir, "campaign_data.csv"));
    fs.unlinkSync(req.file.path);

    // Load and switch mode
    loadCsvData();
    dataMode = "csv";

    res.json({
      mode: "csv",
      records: csvData.length,
      message: "CSV uploaded and activated",
    });
  } catch (err) {
    if (req.file && fs.existsSync(req.file.path)) fs.unlinkSync(req.file.path);
    res.status(500).json({ error: err.message });
  }
});

// ============ START SERVER ============

// Try loading existing CSV on startup
loadCsvData();

app.listen(PORT, () => {
  console.log(`Dashboard running at http://localhost:${PORT}`);
  console.log(`Data mode: ${dataMode}`);
  if (dataMode === "csv") console.log(`CSV records loaded: ${csvData.length}`);
});
