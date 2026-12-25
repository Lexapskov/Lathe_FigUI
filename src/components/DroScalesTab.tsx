import { useState, useEffect } from "react";
import { RefreshCw, Save, Play, Ruler } from "lucide-react";
import { sendCommand, fetchFileContent, replaceFileContent } from "../lib/http";
import type { FluidNCSetting } from "../types";
import { activeConfigFile } from "./SettingsPanel";
import { useMachineStore } from "../store";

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
  following_error_mm: string;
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
  const [calibrating, setCalibrating] = useState(false);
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

  const [blX, setBlX] = useState<string>(() => {
    try {
      const raw = localStorage.getItem("lathe.backlash");
      if (raw) return Number(JSON.parse(raw).x ?? 0).toFixed(3);
    } catch {}
    return "0.000";
  });
  const [blZ, setBlZ] = useState<string>(() => {
    try {
      const raw = localStorage.getItem("lathe.backlash");
      if (raw) return Number(JSON.parse(raw).z ?? 0).toFixed(3);
    } catch {}
    return "0.000";
  });

  async function saveBacklashManual() {
    setMsg("");
    setErr("");
    const xVal = Math.max(0, Math.min(5, Number.parseFloat(blX) || 0));
    const zVal = Math.max(0, Math.min(5, Number.parseFloat(blZ) || 0));
    setBlX(xVal.toFixed(3));
    setBlZ(zVal.toFixed(3));
    localStorage.setItem("lathe.backlash", JSON.stringify({ x: xVal, z: zVal }));
    try {
      await sendCommand("$" + `DRO/SetBacklash=${xVal.toFixed(3)},${zVal.toFixed(3)}`);
      setMsg(`Люфты сохранены в ESP32 -> X: ${xVal.toFixed(3)} мм, Z: ${zVal.toFixed(3)} мм`);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Ошибка сохранения люфтов");
    }
  }
  async function runBacklashTest() {
    if (!confirm("Запустить пошаговый 3-кратный автотест люфта (±2 мм по Z и X с выборкой +1 мм)? Убедитесь, что резец в безопасной зоне.")) return;
    setCalibrating(true);
    setMsg("Подготовка к тесту...");
    setErr("");
    await sendCommand("" + "$DRO/Calibrating=1").catch(() => {});

    
    await sendCommand("$DRO/Calibrating=1").catch(() => {});
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

    const getDroPos = async (): Promise<{ state: string; x: number; z: number }> => {
      const st = useMachineStore.getState().status;
      return {
        state: st.state || "Unknown",
        x: st.mpos?.x ?? 0,
        z: st.mpos?.z ?? 0,
      };
    };

    const moveAndWait = async (axis: "X" | "Z", distMm: number) => {
      await sendCommand(`G91 G1 ${axis}${distMm.toFixed(3)} F180`);
      await sleep(200);
      const t0 = Date.now();
      while (Date.now() - t0 < 10000) {
        const st = await getDroPos();
        if (st.state === "Idle") break;
        await sleep(150);
      }
      await sleep(300);
      return await getDroPos();
    };

    try {
      const initSt = await getDroPos();
      if (initSt.state !== "Idle") {
        throw new Error(`Станок не в Idle (текущий статус: ${initSt.state})`);
      }

      const measureAxis = async (axis: "X" | "Z"): Promise<number> => {
        setMsg(`Ось ${axis}: предварительная выборка зазора (+1.0 мм)...`);
        await moveAndWait(axis, 1.0);

        let sumBl = 0;
        let samples = 0;
        const stroke = 2.0;

        for (let i = 1; i <= 3; i++) {
          setMsg(`Ось ${axis}: цикл ${i}/3 (ход -2.0 мм)...`);
          const p0 = await getDroPos();
          const p1 = await moveAndWait(axis, -stroke);
          const blNeg = stroke - Math.abs((axis === "X" ? p1.x - p0.x : p1.z - p0.z));
          if (blNeg >= 0 && blNeg < 1.5) {
            sumBl += blNeg;
            samples++;
          }

          setMsg(`Ось ${axis}: цикл ${i}/3 (ход +2.0 мм)...`);
          const p2 = await moveAndWait(axis, stroke);
          const blPos = stroke - Math.abs((axis === "X" ? p2.x - p1.x : p2.z - p1.z));
          if (blPos >= 0 && blPos < 1.5) {
            sumBl += blPos;
            samples++;
          }
        }

        setMsg(`Ось ${axis}: возврат в исходную точку (-1.0 мм)...`);
        await moveAndWait(axis, -1.0);
        return samples > 0 ? sumBl / samples : 0;
      };

      const blZ = await measureAxis("Z");
      const blX = await measureAxis("X");
      await sendCommand("G90");

      localStorage.setItem("lathe.backlash", JSON.stringify({ x: blX, z: blZ }));
      setBlX(blX.toFixed(3));
      setBlZ(blZ.toFixed(3));
      await sendCommand("$" + `DRO/SetBacklash=${blX.toFixed(3)},${blZ.toFixed(3)}`);
      setMsg(`Замер завершён (среднее за 3 цикла) -> X: ${blX.toFixed(3)} мм, Z: ${blZ.toFixed(3)} мм`);
    } catch (e) {
      await sendCommand("G90").catch(() => {});
      setErr(e instanceof Error ? e.message : "Ошибка автотеста люфта");
    } finally {
      await sendCommand("$DRO/Calibrating=0").catch(() => {});
      setCalibrating(false);
    }
  }

  async function checkStatus() {
    setMsg("");
    setErr("");
    try {
      const reply = await sendCommand("$DRO/Status");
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
        <div className="text-xs font-bold uppercase tracking-wider text-accent py-2">Ось X (Поперечная)</div>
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
        <div className="text-xs font-bold uppercase tracking-wider text-accent py-2">Ось Z (Продольная)</div>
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
        <div className="text-xs font-bold uppercase tracking-wider text-accent py-2">Компенсация люфта (Backlash)</div>
        <div className="flex items-center justify-between py-2 border-b border-border">
          <span className="text-sm text-text-primary">Люфт оси X (мм)</span>
          <input
            type="number"
            step="0.001"
            min="0"
            max="5"
            value={blX}
            onChange={(e) => setBlX(e.target.value)}
            className="input-field py-1 text-sm w-32 font-mono"
          />
        </div>
        <div className="flex items-center justify-between py-2 border-b border-border">
          <span className="text-sm text-text-primary">Люфт оси Z (мм)</span>
          <input
            type="number"
            step="0.001"
            min="0"
            max="5"
            value={blZ}
            onChange={(e) => setBlZ(e.target.value)}
            className="input-field py-1 text-sm w-32 font-mono"
          />
        </div>
        <div className="py-2 flex justify-end">
          <button onClick={saveBacklashManual} className="px-3 py-1.5 rounded text-xs font-medium border border-border bg-surface hover:bg-elevated text-text-primary">
            Применить люфты в ESP32
          </button>
        </div>
      </div>

      <div className="flex flex-wrap gap-2 pt-1">
        <button onClick={saveConfig} disabled={saving} className="btn btn-primary flex-1 py-2 text-sm">
          <Save size={14} /> Сохранить в config.yaml
        </button>
        <button onClick={runBacklashTest} disabled={calibrating} className="flex items-center justify-center gap-1.5 px-3 py-2 rounded text-sm font-medium border border-accent/50 bg-accent/10 text-accent hover:bg-accent/20">
          <Play size={14} /> Автотест люфта
        </button>
        <button onClick={checkStatus} className="flex items-center justify-center gap-1.5 px-3 py-2 rounded text-sm border border-border bg-surface hover:bg-elevated text-text-primary">
          <Ruler size={14} /> Статус DRO
        </button>
      </div>
    </div>
  );
}

