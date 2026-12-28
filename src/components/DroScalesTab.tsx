import { uiText as __uiText, formatUi } from "../lib/i18n";
import { sendRaw } from "../lib/ws";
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
  x_approach_feed: string; z_approach_feed: string;
  preload_factor: string;
  preload_feed: string;
  settle_iters: string;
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
  x_approach_feed: "30", z_approach_feed: "30",
  preload_factor: "0.75",
  preload_feed: "150",
  settle_iters: "3",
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
      if (key === "approach_feed") { res.x_approach_feed = val; res.z_approach_feed = val; } if (key === "x_approach_feed") res.x_approach_feed = val; if (key === "z_approach_feed") res.z_approach_feed = val; if (key === "preload_factor") res.preload_factor = val; if (key === "preload_feed") res.preload_feed = val; if (key === "settle_iters") res.settle_iters = val;
      if (key === "approach_feed") { res.x_approach_feed = val; res.z_approach_feed = val; } if (key === "x_approach_feed") res.x_approach_feed = val; if (key === "z_approach_feed") res.z_approach_feed = val; if (key === "preload_factor") res.preload_factor = val; if (key === "preload_feed") res.preload_feed = val; if (key === "settle_iters") res.settle_iters = val;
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
    `  x_approach_feed: ${cfg.x_approach_feed || "30"}`, `  z_approach_feed: ${cfg.z_approach_feed || "30"}`, `  preload_factor: ${cfg.preload_factor || "0.75"}`, `  preload_feed: ${cfg.preload_feed || "150"}`, `  settle_iters: ${cfg.settle_iters || "3"}`,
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
  const [cfg, setCfg] = useState<DroConfig>(DEFAULT_DRO);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");

  useEffect(() => {
    const file = activeConfigFile(settings);
    setLoading(true);
    fetchFileContent(`${file.dir}${file.name}`, file.fs)
      .then((text) => setCfg(parseDroSection(text)))
      .catch((e) => setErr(e instanceof Error ? e.message : __uiText("components.DroScalesTab.read_err.1", "Failed to read config.yaml")))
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
      setMsg(formatUi(__uiText("components.DroScalesTab.saved_msg.1", "Saved to {file}. Restart controller to apply pin changes."), { file: file.name }));
      onReload();
    } catch (e) {
      setErr(e instanceof Error ? e.message : __uiText("components.DroScalesTab.save_err.1", "Failed to save"));
    } finally {
      setSaving(false);
    }
  }

  async function resetTrim() {
    setMsg(""); setErr("");
    try {
      const reply = await sendCommand("$DRO/ResetTrim");
      setMsg(reply.trim() || __uiText("components.DroScalesTab.reset_ok.1", "Learned backlash cache reset"));
    } catch (e) {
      setErr(e instanceof Error ? e.message : __uiText("components.DroScalesTab.reset_err.1", "Failed to reset backlash cache"));
    }
  }

  async function checkStatus() {
    setMsg("");
    setErr("");
    try {
      const reply = await sendCommand("$DRO/Status");
      setMsg(reply.trim());
    } catch (e) {
      setErr(e instanceof Error ? e.message : __uiText("components.DroScalesTab.status_err.1", "Failed to query DRO status"));
    }
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center h-32 gap-2 text-text-muted text-sm">
        <RefreshCw size={14} className="animate-spin" />
        {__uiText("components.DroScalesTab.loading.1", "Loading DRO scales configuration…")}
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
        <div className="text-xs font-bold uppercase tracking-wider text-accent py-2">{__uiText("components.DroScalesTab.axis_x_title.1", "Axis X (Cross)")}</div>
        {renderPinSelect(__uiText("components.DroScalesTab.phase_xa.1", "Phase XA → GPIO"), "x_a_pin")}
        {renderPinSelect(__uiText("components.DroScalesTab.phase_xb.1", "Phase XB → GPIO"), "x_b_pin")}
        <div className="flex items-center justify-between py-2 border-b border-border">
          <span className="text-sm text-text-primary">{__uiText("components.DroScalesTab.resolution.1", "Resolution (mm/pulse)")}</span>
          <input value={cfg.x_resolution} onChange={(e) => setCfg({ ...cfg, x_resolution: e.target.value })} className="input-field py-1 text-sm w-32 font-mono" />
        </div>
        <div className="flex items-center justify-between py-2 border-b border-border"><span className="text-sm text-text-primary">{__uiText("components.DroScalesTab.approach_feed.1", "Settling feed (mm/min)")}</span><input value={cfg.x_approach_feed} onChange={(e) => setCfg({ ...cfg, x_approach_feed: e.target.value })} className="input-field py-1 text-sm w-32 font-mono" /></div>
        <label className="flex items-center justify-between py-2.5 cursor-pointer">
          <span className="text-sm text-text-primary">{__uiText("components.DroScalesTab.invert_x.1", "Invert X direction")}</span>
          <input type="checkbox" checked={cfg.x_invert} onChange={(e) => setCfg({ ...cfg, x_invert: e.target.checked })} className="accent-[var(--accent)]" />
        </label>
      </div>
            <div className="rounded border border-border bg-elevated/30 px-4 py-2">
        <div className="text-xs font-bold uppercase tracking-wider text-accent py-2">{__uiText("components.DroScalesTab.axis_z_title.1", "Axis Z (Longitudinal)")}</div>
        {renderPinSelect(__uiText("components.DroScalesTab.phase_za.1", "Phase ZA → GPIO"), "z_a_pin")}
        {renderPinSelect(__uiText("components.DroScalesTab.phase_zb.1", "Phase ZB → GPIO"), "z_b_pin")}
        <div className="flex items-center justify-between py-2 border-b border-border">
          <span className="text-sm text-text-primary">{__uiText("components.DroScalesTab.resolution_z.1", "Resolution (mm/pulse)")}</span>
          <input value={cfg.z_resolution} onChange={(e) => setCfg({ ...cfg, z_resolution: e.target.value })} className="input-field py-1 text-sm w-32 font-mono" />
        </div>
        <div className="flex items-center justify-between py-2 border-b border-border"><span className="text-sm text-text-primary">{__uiText("components.DroScalesTab.approach_feed_z.1", "Settling feed (mm/min)")}</span><input value={cfg.z_approach_feed} onChange={(e) => setCfg({ ...cfg, z_approach_feed: e.target.value })} className="input-field py-1 text-sm w-32 font-mono" /></div>
        <label className="flex items-center justify-between py-2.5 cursor-pointer">
          <span className="text-sm text-text-primary">{__uiText("components.DroScalesTab.invert_z.1", "Invert Z direction")}</span>
          <input type="checkbox" checked={cfg.z_invert} onChange={(e) => setCfg({ ...cfg, z_invert: e.target.checked })} className="accent-[var(--accent)]" />
        </label>
      </div>

      <div className="rounded border border-border bg-elevated/30 px-4 py-2">
        <div className="flex items-center justify-between py-2 gap-3">
          <div className="flex flex-col">
            <span className="text-sm text-text-primary">{__uiText("components.DroScalesTab.preload_factor_title.1", "Reversal backlash compensation (0.60 – 1.00)")}</span>
            <span className="text-xs text-text-muted">{__uiText("components.DroScalesTab.preload_factor_desc.1", "Fraction of learned backlash taken up at move start on reversal ($DRO/Preload)")}</span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <input
              type="range"
              min="0.60"
              max="1.00"
              step="0.05"
              value={cfg.preload_factor || "0.75"}
              onChange={(e) => {
                const v = Number(e.target.value).toFixed(2);
                setCfg({ ...cfg, preload_factor: v });
              }}
              onPointerUp={(e) => {
                const v = Number((e.target as HTMLInputElement).value).toFixed(2);
                sendRaw(`$DRO/Preload=${v}`);
              }}
              onKeyUp={(e) => {
                const v = Number((e.target as HTMLInputElement).value).toFixed(2);
                sendRaw(`$DRO/Preload=${v}`);
              }}
              className="w-28 accent-[var(--accent)]"
            />
            <input
              type="number"
              min="0.60"
              max="1.00"
              step="0.05"
              value={cfg.preload_factor || "0.75"}
              onChange={(e) => {
                const v = e.target.value;
                setCfg({ ...cfg, preload_factor: v });
                const n = Number(v);
                if (Number.isFinite(n) && n >= 0.6 && n <= 1.0) {
                  sendRaw(`$DRO/Preload=${n.toFixed(2)}`);
                }
              }}
              className="input-field py-1 text-sm w-20 font-mono text-right"
            />
          </div>
        </div>
        <div className="flex items-center justify-between py-2 border-t border-border/50 gap-3">
          <div className="flex flex-col">
            <span className="text-sm text-text-primary">{__uiText("components.DroScalesTab.preload_feed_title.1", "Initial backlash take-up feed (mm/min)")}</span>
            <span className="text-xs text-text-muted">{__uiText("components.DroScalesTab.preload_feed_desc.1", "Preload feed rate at move start on reversal ($DRO/PreloadFeed)")}</span>
          </div>
          <input
            type="number"
            min="10"
            max="2000"
            step="10"
            value={cfg.preload_feed || "150"}
            onChange={(e) => {
              const v = e.target.value;
              setCfg({ ...cfg, preload_feed: v });
              const n = Number(v);
              if (Number.isFinite(n) && n >= 10 && n <= 2000) {
                sendRaw(`$DRO/PreloadFeed=${n.toFixed(0)}`);
              }
            }}
            className="input-field py-1 text-sm w-24 font-mono text-right"
          />
        </div>
        <div className="flex items-center justify-between py-2 border-t border-border/50 gap-3">
          <div className="flex flex-col">
            <span className="text-sm text-text-primary">{__uiText("components.DroScalesTab.settle_iters_title.1", "Max settling iterations at move end (1 – 5)")}</span>
            <span className="text-xs text-text-muted">{__uiText("components.DroScalesTab.settle_iters_desc.1", "Fine micro-step iterations to reach target scale position ($DRO/SettleIters)")}</span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <input
              type="range"
              min="1"
              max="5"
              step="1"
              value={cfg.settle_iters || "3"}
              onChange={(e) => {
                setCfg({ ...cfg, settle_iters: e.target.value });
              }}
              onPointerUp={(e) => {
                sendRaw(`$DRO/SettleIters=${(e.target as HTMLInputElement).value}`);
              }}
              onKeyUp={(e) => {
                sendRaw(`$DRO/SettleIters=${(e.target as HTMLInputElement).value}`);
              }}
              className="w-28 accent-[var(--accent)]"
            />
            <input
              type="number"
              min="1"
              max="5"
              step="1"
              value={cfg.settle_iters || "3"}
              onChange={(e) => {
                const v = e.target.value;
                setCfg({ ...cfg, settle_iters: v });
                const n = Math.round(Number(v));
                if (Number.isFinite(n) && n >= 1 && n <= 5) {
                  sendRaw(`$DRO/SettleIters=${n}`);
                }
              }}
              className="input-field py-1 text-sm w-20 font-mono text-right"
            />
          </div>
        </div>
      </div>

      <div className="flex flex-wrap gap-2 pt-1">
        <button onClick={saveConfig} disabled={saving} className="btn btn-primary flex-1 py-2 text-sm">
          <Save size={14} /> {__uiText("components.DroScalesTab.btn_save.1", "Save to config.yaml")}
        </button>
        <button onClick={checkStatus} className="flex items-center justify-center gap-1.5 px-3 py-2 rounded text-sm border border-border bg-surface hover:bg-elevated text-text-primary">
          <Ruler size={14} /> {__uiText("components.DroScalesTab.btn_status.1", "DRO Status")}
        </button>
        <button onClick={resetTrim} title={__uiText("components.DroScalesTab.btn_reset_tip.1", "Reset learned backlash values in NVS ($DRO/ResetTrim)")} className="flex items-center justify-center gap-1.5 px-3 py-2 rounded text-sm border border-border bg-surface hover:bg-elevated text-text-primary">
          <RotateCcw size={14} /> {__uiText("components.DroScalesTab.btn_reset.1", "Reset Backlash")}
        </button>
      </div>
    </div>
  );
}

