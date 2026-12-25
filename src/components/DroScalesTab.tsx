import { useState, useEffect } from "react";
import { RefreshCw, Save, Ruler, RotateCcw } from "lucide-react";
import { sendCommand, fetchFileContent, replaceFileContent } from "../lib/http";
import type { FluidNCSetting } from "../types";
import { activeConfigFile } from "./SettingsPanel";


const GPIO_OPTIONS = [
  "NO_PIN",
  "gpio.1", "gpio.2", "gpio.4", "gpio.5", "gpio.6", "gpio.7",
  "gpio.8", "gpio.9", "gpio.10", "gpio.11", "gpio.12", "gpio.13",
  "gpio.14", "gpio.15", "gpio.16", "gpio.17", "gpio.18", "gpio.21",
  "gpio.38", "gpio.39", "gpio.40", "gpio.41", "gpio.42",
];

interface DroConfig {
  x_a_pin: string;
  x_b_pin: string;
  x_resolution: string;
  x_invert: boolean;
  z_a_pin: string;
  z_b_pin: string;
  z_resolution: string;
  z_invert: boolean;
  approach_feed: string;
}

const DEFAULT_DRO: DroConfig = {
  x_a_pin: "gpio.41",
  x_b_pin: "gpio.40",
  x_resolution: "0.005",
  x_invert: false,
  z_a_pin: "gpio.39",
  z_b_pin: "gpio.38",
  z_resolution: "0.005",
  z_invert: false,
  following_error_mm: "0.25",
  approach_feed: "50",
};
function parseDroSection(yaml: string): DroConfig {
  const res: DroConfig = { ...DEFAULT_DRO };
  const lines = yaml.split("\n");
  let inDro = false;
  for (const raw of lines) {
    const trimmed = raw.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const indent = raw.length - raw.trimStart().length;
    if (indent === 0) {
      inDro = trimmed.startsWith("dro_scales:");
      continue;
    }
    if (inDro && trimmed.includes(":")) {
      const [k, ...rest] = trimmed.split(":");
      const key = k.trim();
      const val = rest.join(":").split("#")[0].trim();
      if (key === "x_a_pin") res.x_a_pin = val;
      if (key === "x_b_pin") res.x_b_pin = val;
      if (key === "x_resolution") res.x_resolution = val;
      if (key === "x_invert") res.x_invert = val === "true";
      if (key === "z_a_pin") res.z_a_pin = val;
      if (key === "z_b_pin") res.z_b_pin = val;
      if (key === "z_resolution") res.z_resolution = val;
      if (key === "z_invert") res.z_invert = val === "true";
      if (key === "following_error_mm") res.following_error_mm = val;
      if (key === "approach_feed") res.approach_feed = val;
      if (key === "approach_feed") res.approach_feed = val;
    }
  }
  return res;
}

function upsertDroSection(yaml: string, cfg: DroConfig): string {
  const block = [
    "dro_scales:",
    `  x_a_pin: ${cfg.x_a_pin}`,
    `  x_b_pin: ${cfg.x_b_pin}`,
    `  x_resolution: ${cfg.x_resolution}`,
    `  x_invert: ${cfg.x_invert}`,
    `  z_a_pin: ${cfg.z_a_pin}`,
    `  z_b_pin: ${cfg.z_b_pin}`,
    `  z_resolution: ${cfg.z_resolution}`,
    `  z_invert: ${cfg.z_invert}`,
    `  following_error_mm: ${cfg.following_error_mm}`,
    `  approach_feed: ${cfg.approach_feed || "50"}`,
  ];
  const lines = yaml.split("\n");
  const start = lines.findIndex((l) => l.trim().startsWith("dro_scales:"));
  if (start === -1) {
    return `${yaml.trimEnd()}\n\n${block.join("\n")}\n`;
  }
  let end = start + 1;
  while (end < lines.length) {
    const t = lines[end].trim();
    if (t !== "" && !t.startsWith("#") && lines[end].length - lines[end].trimStart().length === 0) break;
    end++;
  }
  lines.splice(start, end - start, ...block);
  return lines.join("\n");
}
export function DroScalesTab({
  settings,
  onReload,
}: {
  settings: FluidNCSetting[];
  onReload: () => void;
}) {
  const [cfg, setCfg] = useState<DroConfig>(DEFAULT_DRO); const [trimX, setTrimX] = useState("0.000 / 0.000"); const [trimZ, setTrimZ] = useState("0.000 / 0.000");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");

  useEffect(() => {
    const file = activeConfigFile(settings);
    setLoading(true);
    fetchFileContent(`${file.dir}${file.name}`, file.fs)
      .then((text) => setCfg(parseDroSection(text)))
      .catch((e) => setErr(e instanceof Error ? e.message : "Ошибка чтения config.yaml"))
      .finally(() => setLoading(false));
  }, [settings]);

  async function saveConfig() {
    const file = activeConfigFile(settings);
    setSaving(true);
    setMsg("");
    setErr("");
    
    await sendCommand("$DRO/Calibrating=1").catch(() => {});
try {
      const text = await fetchFileContent(`${file.dir}${file.name}`, file.fs);
      await replaceFileContent(file.dir, file.name, upsertDroSection(text, cfg), file.fs);
      setMsg("Сохранено в " + file.name + ". Перезагрузите контроллер для применения пинов.");
      onReload();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Ошибка сохранения");
    } finally {
      setSaving(false);
    }
  }

  async function checkStatus() {
    setMsg("");
    setErr("");
    try {
      const reply = await sendCommand("$DRO/Status"); const m = reply.match(/DRO X=[^\s]+\s*\(([^)]+)\)\s*Z=[^\s]+\s*\(([^)]+)\)/); if (m) { setTrimX(m[1]); setTrimZ(m[2]); }
      setMsg(reply.trim());
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Ошибка запроса статуса");
    }
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center h-32 gap-2 text-text-muted text-sm">
        <RefreshCw size={14} className="animate-spin" />
        Загрузка конфигурации линеек…
      </div>
    );
  }
  const renderPinSelect = (label: string, key: "x_a_pin" | "x_b_pin" | "z_a_pin" | "z_b_pin") => (
    <div className="flex items-center justify-between py-2 border-b border-border">
      <span className="text-sm text-text-primary">{label}</span>
      <select
        value={cfg[key]}
        onChange={(e) => setCfg({ ...cfg, [key]: e.target.value })}
        className="input-field py-1 text-sm w-32 font-mono"
      >
        {GPIO_OPTIONS.map((p) => (
          <option key={p} value={p}>{p}</option>
        ))}
      </select>
    </div>
  );

  return (
    <div className="flex flex-col gap-4 p-5 max-w-lg">
      {err && <div className="p-3 rounded bg-danger/10 border border-danger/30 text-danger text-sm">{err}</div>}
      {msg && <div className="p-3 rounded bg-ok/10 border border-ok/30 text-ok text-sm font-mono">{msg}</div>}
      <div className="rounded border border-border bg-elevated/30 px-4 py-2">
        <div className="flex items-center justify-between py-2"><span className="text-xs font-bold uppercase tracking-wider text-accent">Ось X (Поперечная)</span><span className="text-xs font-mono text-text-muted">Доводчик: <b className="text-text-primary">{trimX}</b> мм</span></div>
        {renderPinSelect("Фаза XA → GPIO", "x_a_pin")}
        {renderPinSelect("Фаза XB → GPIO", "x_b_pin")}
        <div className="flex items-center justify-between py-2 border-b border-border">
          <span className="text-sm text-text-primary">Разрешение (мм/имп)</span>
          <input value={cfg.x_resolution} onChange={(e) => setCfg({ ...cfg, x_resolution: e.target.value })} className="input-field py-1 text-sm w-32 font-mono" />
        </div>
        <label className="flex items-center justify-between py-2.5 cursor-pointer">
          <span className="text-sm text-text-primary">Реверс направления X</span>
          <input type="checkbox" checked={cfg.x_invert} onChange={(e) => setCfg({ ...cfg, x_invert: e.target.checked })} className="accent-[var(--accent)]" />
        </label>
      </div>
            <div className="rounded border border-border bg-elevated/30 px-4 py-2">
        <div className="flex items-center justify-between py-2"><span className="text-xs font-bold uppercase tracking-wider text-accent">Ось Z (Продольная)</span><span className="text-xs font-mono text-text-muted">Доводчик: <b className="text-text-primary">{trimZ}</b> мм</span></div>
        {renderPinSelect("Фаза ZA → GPIO", "z_a_pin")}
        {renderPinSelect("Фаза ZB → GPIO", "z_b_pin")}
        <div className="flex items-center justify-between py-2 border-b border-border">
          <span className="text-sm text-text-primary">Разрешение (мм/имп)</span>
          <input value={cfg.z_resolution} onChange={(e) => setCfg({ ...cfg, z_resolution: e.target.value })} className="input-field py-1 text-sm w-32 font-mono" />
        </div>
        <label className="flex items-center justify-between py-2.5 cursor-pointer">
          <span className="text-sm text-text-primary">Реверс направления Z</span>
          <input type="checkbox" checked={cfg.z_invert} onChange={(e) => setCfg({ ...cfg, z_invert: e.target.checked })} className="accent-[var(--accent)]" />
        </label>
      </div>

      <div className="rounded border border-border bg-elevated/30 px-4 py-2">
        <div className="text-xs font-bold uppercase tracking-wider text-accent py-2">Доводчик по линейкам</div>
        <div className="flex items-center justify-between py-2">
          <span className="text-sm text-text-primary">Скорость докатки (мм/мин)</span>
          <input value={cfg.approach_feed} onChange={(e) => setCfg({ ...cfg, approach_feed: e.target.value })} className="input-field py-1 text-sm w-32 font-mono" />
        </div>
      </div>

      <div className="rounded border border-border bg-elevated/30 px-4 py-2">
        <div className="text-xs font-bold uppercase tracking-wider text-accent py-2">Доводчик по линейкам</div>
        <div className="flex items-center justify-between py-2">
          <span className="text-sm text-text-primary">Скорость докатки (мм/мин)</span>
          <input value={cfg.approach_feed} onChange={(e) => setCfg({ ...cfg, approach_feed: e.target.value })} className="input-field py-1 text-sm w-32 font-mono" />
        </div>
      </div>

      <div className="flex flex-wrap gap-2 pt-1">
        <button onClick={saveConfig} disabled={saving} className="btn btn-primary flex-1 py-2 text-sm">
          <Save size={14} /> Сохранить в config.yaml
        </button>
        <button onClick={checkStatus} className="flex items-center justify-center gap-1.5 px-3 py-2 rounded text-sm border border-border bg-surface hover:bg-elevated text-text-primary">
          <Ruler size={14} /> Статус
        </button>
      </div>
    </div>
  );
}

