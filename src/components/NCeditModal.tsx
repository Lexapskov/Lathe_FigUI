import React, { useEffect, useRef, useState, useCallback } from "react";
import { Maximize, Minimize } from "lucide-react";
import { uiText as __uiText, formatUi } from "../lib/i18n";
import { parseSketchGcode, CamSegment } from "../lib/sketchCamParser";
import { convertLatheProgramText } from "../lib/latheGcode";
import { saveFileContent, deleteFile } from "../lib/http";
import { useGCodeStore } from "../store/gcode";

interface NCeditModalProps {
  initialFilename: string;
  initialContent: string;
  onSaveToController: (targetFilename: string, content: string) => Promise<void>;
  onClose: () => void;
}

function hasG7Header(text: string): boolean {
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  for (const ln of lines) {
    if (/^;\s*NCEDIT:\s*\{/.test(ln)) continue;
    const code = (ln.indexOf(";") === -1 ? ln : ln.slice(0, ln.indexOf(";"))).toUpperCase();
    if (!code.trim()) continue;
    if (/\bG0*8\b/.test(code)) return false;
    if (/\bG0*7\b/.test(code)) return true;
  }
  return false;
}
const DEFAULT_TEMPLATE = `G7 G18 G90 ; diam, XZ, abs
`;

interface NcEditMeta {
  zx: number;
  zy: number;
  pxMm: number;
  op: number;
  vx: number;
  vy: number;
  vz: number;
  imgId?: string;
}

function updateModalFeedComments(text: string): string {
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  let activeFeed: string | null = null;
  let feedPerRev = false; // G94 = false (per min), G95 = true (per rev)
  let inchMode = false;   // G21 = false (mm), G20 = true (in)
  let activeMotion: "G0" | "G1" | "G2" | "G3" | null = null;

  const out = lines.map((ln) => {
    if (/^;\s*NCEDIT:\s*\{/.test(ln)) return ln;
    const semiIdx = ln.indexOf(";");
    const rawCode = semiIdx === -1 ? ln : ln.substring(0, semiIdx);
    const code = semiIdx !== -1 && rawCode.endsWith(" ") ? rawCode.slice(0, -1) : rawCode;
    const rawCmt = semiIdx === -1 ? "" : ln.substring(semiIdx + 1);
    const upper = code.toUpperCase();

    if (/\bG0*20\b/.test(upper)) inchMode = true;
    if (/\bG0*21\b/.test(upper)) inchMode = false;
    if (/\bG0*95\b/.test(upper)) feedPerRev = true;
    if (/\bG0*94\b/.test(upper)) feedPerRev = false;

    const mMatches = [...upper.matchAll(/\bG0*([0-3])\b/g)];
    let lineMotion: "G0" | "G1" | "G2" | "G3" | null = null;
    if (mMatches.length > 0) {
      const last = mMatches[mMatches.length - 1][1];
      activeMotion = (`G${last}`) as "G0" | "G1" | "G2" | "G3";
      lineMotion = activeMotion;
    }

    const fMatches = [...upper.matchAll(/\bF\s*([+-]?(?:\d+(?:\.\d*)?|\.\d+))/g)];
    const hasFeedWord = fMatches.length > 0;
    if (hasFeedWord) {
      activeFeed = fMatches[fMatches.length - 1][1];
    }

    const hasAxisMove = /\b[XZIKR]\s*[+-]?(?:\d|\.)/.test(upper);
    const isFeedMove =
      (lineMotion === "G1" || lineMotion === "G2" || lineMotion === "G3") ||
      (lineMotion === null && hasAxisMove && (activeMotion === "G1" || activeMotion === "G2" || activeMotion === "G3"));

    if (!isFeedMove && !hasFeedWord) return ln;

    const parts = rawCmt
      .split(",")
      .map((s) => s.trim())
      .filter((s) => s.length > 0 && !/^F?\s*[+-]?(?:\d+(?:\.\d*)?|\.\d+)\s*(?:mm|in)\/(?:min|rev)\b/i.test(s));

    if (activeFeed !== null && (isFeedMove || hasFeedWord)) {
      const unit = `${inchMode ? "in" : "mm"}/${feedPerRev ? "rev" : "min"}`;
      parts.push(`${activeFeed} ${unit}`);
    }

    if (parts.length === 0) return code;
    return `${code} ; ${parts.join(", ")}`;
  });

  return out.join("\n");
}

interface GcodeCheckError {
  lineIdx: number;
  message: string;
}

function validateGcodeForController(text: string, isDiam: boolean): GcodeCheckError | null {
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  let activeMotion: "G0" | "G1" | "G2" | "G3" | null = null;
  let activeFeed = 0;
  let curX = 0;
  let curZ = 0;
  let incremental = false;
  let diamMode = isDiam;

  for (let idx = 0; idx < lines.length; idx++) {
    const rawLine = lines[idx];
    if (/^;\s*NCEDIT:\s*\{/.test(rawLine)) continue;
    if (rawLine.length > 70) {
      return {
        lineIdx: idx,
        message: formatUi(__uiText("components.NCeditModal.line_too_long.1", "Line {line}: exceeds 70-character controller limit ({len} chars)."), { line: idx + 1, len: rawLine.length }),
      };
    }

    const semi = rawLine.indexOf(";");
    const codePart = (semi === -1 ? rawLine : rawLine.slice(0, semi)).replace(/\([^)]*\)/g, "").trim();
    if (!codePart) continue;

    const compact = codePart.toUpperCase().replace(/\s+/g, "");
    let pos = 0;
    const words: Array<{ letter: string; val: number }> = [];

    while (pos < compact.length) {
      const ch = compact[pos];
      if (!/[GMXYZIJKRFSPTLNQ]/.test(ch)) {
        return {
          lineIdx: idx,
          message: formatUi(__uiText("components.NCeditModal.bad_word.1", "Line {line}: invalid character or G-code word \"{ch}\"."), { line: idx + 1, ch: ch }),
        };
      }
      pos++;
      const numMatch = compact.slice(pos).match(/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)/);
      if (!numMatch) {
        return {
          lineIdx: idx,
          message: formatUi(__uiText("components.NCeditModal.no_value.1", "Line {line}: missing numeric value after \"{ch}\"."), { line: idx + 1, ch: ch }),
        };
      }
      const val = Number(numMatch[0]);
      if (!Number.isFinite(val)) {
        return {
          lineIdx: idx,
          message: formatUi(__uiText("components.NCeditModal.bad_number.1", "Line {line}: invalid number \"{num}\" after \"{ch}\"."), { line: idx + 1, num: numMatch[0], ch: ch }),
        };
      }
      words.push({ letter: ch, val });
      pos += numMatch[0].length;
    }

    let lineMotion: "G0" | "G1" | "G2" | "G3" | null = null;
    let motionCount = 0;
    let xWord: number | null = null;
    let zWord: number | null = null;
    let iWord: number | null = null;
    let kWord: number | null = null;
    let rWord: number | null = null;

    for (const w of words) {
      if (w.letter === "G") {
        if (w.val === 0 || w.val === 1 || w.val === 2 || w.val === 3) {
          motionCount++;
          lineMotion = (`G${w.val}`) as "G0" | "G1" | "G2" | "G3";
          activeMotion = lineMotion;
        } else if (w.val === 7) diamMode = true;
        else if (w.val === 8) diamMode = false;
        else if (w.val === 90) incremental = false;
        else if (w.val === 91) incremental = true;
      } else if (w.letter === "F") {
        if (w.val <= 0) {
          return {
            lineIdx: idx,
            message: formatUi(__uiText("components.NCeditModal.feed_zero.1", "Line {line}: feed rate F must be > 0."), { line: idx + 1 }),
          };
        }
        activeFeed = w.val;
      } else if (w.letter === "X") xWord = w.val;
      else if (w.letter === "Z") zWord = w.val;
      else if (w.letter === "I") iWord = w.val;
      else if (w.letter === "K") kWord = w.val;
      else if (w.letter === "R") rWord = w.val;
    }

    if (motionCount > 1) {
      return {
        lineIdx: idx,
        message: formatUi(__uiText("components.NCeditModal.two_motions.1", "Line {line}: multiple G0–G3 motion commands on one line."), { line: idx + 1 }),
      };
    }

    const hasTarget = xWord !== null || zWord !== null || iWord !== null || kWord !== null || rWord !== null;
    if (hasTarget && activeMotion === null) {
      return {
        lineIdx: idx,
        message: formatUi(__uiText("components.NCeditModal.no_motion.1", "Line {line}: coordinates specified before motion command (G0–G3)."), { line: idx + 1 }),
      };
    }

    if ((activeMotion === "G1" || activeMotion === "G2" || activeMotion === "G3") && (hasTarget || lineMotion !== null) && activeFeed <= 0) {
      return {
        lineIdx: idx,
        message: formatUi(__uiText("components.NCeditModal.no_feed.1", "Line {line}: feed rate F > 0 not set for {motion} (error:22)."), { line: idx + 1, motion: activeMotion ?? '' }),
      };
    }

    const nextX = xWord === null ? curX : incremental ? curX + (diamMode ? xWord / 2 : xWord) : (diamMode ? xWord / 2 : xWord);
    const nextZ = zWord === null ? curZ : incremental ? curZ + zWord : zWord;

    if (activeMotion === "G2" || activeMotion === "G3") {
      const hasIK = iWord !== null || kWord !== null;
      const hasR = rWord !== null;
      if (!hasIK && !hasR) {
        return {
          lineIdx: idx,
          message: formatUi(__uiText("components.NCeditModal.arc_no_r.1", "Line {line}: arc {motion} requires R or I/K."), { line: idx + 1, motion: activeMotion ?? '' }),
        };
      }
      if (hasIK && hasR) {
        return {
          lineIdx: idx,
          message: formatUi(__uiText("components.NCeditModal.arc_both.1", "Line {line}: cannot combine R and I/K in {motion}."), { line: idx + 1, motion: activeMotion ?? '' }),
        };
      }
      if (hasR) {
        const rad = Math.abs(rWord!);
        const chord = Math.hypot(nextX - curX, nextZ - curZ);
        if (rad <= 0 || chord === 0 || rad + 1e-4 < chord / 2) {
          return {
            lineIdx: idx,
            message: formatUi(__uiText("components.NCeditModal.arc_radius.1", "Line {line}: invalid arc radius R{r} for {motion} (error:33)."), { line: idx + 1, r: rWord, motion: activeMotion ?? '' }),
          };
        }
      }
    }

    curX = nextX;
    curZ = nextZ;
  }

  return null;
}

function syncAllLineComments(text: string): string {
  const autoTokens = new Set([
    "diam", "diameter", "rad", "radius", "xz", "abs", "inc",
    "rapid", "linear", "arc cw", "arc ccw",
    "spindle cw", "spindle ccw", "spindle stop", "pause", "opt stop", "end prog",
  ]);
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  let activeFeed: string | null = null;
  let feedPerRev = false;
  let inchMode = false;
  let activeMotion: "G0" | "G1" | "G2" | "G3" | null = null;

  const out = lines.map((ln) => {
    if (/^;\s*NCEDIT:\s*\{/.test(ln)) return ln;
    const semiIdx = ln.indexOf(";");
    const rawCode = semiIdx === -1 ? ln : ln.substring(0, semiIdx);
    const code = rawCode.replace(/\s+$/, "");
    const rawCmt = semiIdx === -1 ? "" : ln.substring(semiIdx + 1);
    const upper = code.toUpperCase();

    if (!code.trim()) {
      return rawCmt.trim().length > 0 ? `; ${rawCmt.trim()}` : "";
    }

    if (/\bG0*20\b/.test(upper)) inchMode = true;
    if (/\bG0*21\b/.test(upper)) inchMode = false;
    if (/\bG0*95\b/.test(upper)) feedPerRev = true;
    if (/\bG0*94\b/.test(upper)) feedPerRev = false;

    const fMatches = [...upper.matchAll(/\bF\s*([+-]?(?:\d+(?:\.\d*)?|\.\d+))/g)];
    const hasFeedWord = fMatches.length > 0;
    if (hasFeedWord) activeFeed = fMatches[fMatches.length - 1][1];

    const mMatches = [...upper.matchAll(/\bG0*([0-3])\b/g)];
    let lineMotion: "G0" | "G1" | "G2" | "G3" | null = null;
    if (mMatches.length > 0) {
      const last = mMatches[mMatches.length - 1][1];
      activeMotion = (`G${last}`) as "G0" | "G1" | "G2" | "G3";
      lineMotion = activeMotion;
    }

    const expected: string[] = [];
    if (/\bG0*7\b/.test(upper)) expected.push("diam");
    if (/\bG0*8\b/.test(upper)) expected.push("rad");
    if (/\bG0*18\b/.test(upper)) expected.push("XZ");
    if (/\bG0*90\b/.test(upper)) expected.push("abs");
    if (/\bG0*91\b/.test(upper)) expected.push("inc");
    if (/\bG0*0\b/.test(upper)) expected.push("rapid");
    if (/\bG0*2\b/.test(upper)) expected.push("arc CW");
    if (/\bG0*3\b/.test(upper)) expected.push("arc CCW");
    if (/\bM0*3\b/.test(upper)) expected.push("spindle CW");
    if (/\bM0*4\b/.test(upper)) expected.push("spindle CCW");
    if (/\bM0*5\b/.test(upper)) expected.push("spindle stop");
    if (/\bM0*0\b/.test(upper)) expected.push("pause");
    if (/\bM0*1\b/.test(upper)) expected.push("opt stop");
    if (/\bM0*(?:30|2)\b/.test(upper)) expected.push("end prog");

    const hasAxisMove = /\b[XZIKR]\s*[+-]?(?:\d|\.)/.test(upper);
    const isFeedMove =
      (lineMotion === "G1" || lineMotion === "G2" || lineMotion === "G3") ||
      (lineMotion === null && hasAxisMove && (activeMotion === "G1" || activeMotion === "G2" || activeMotion === "G3"));

    if (activeFeed !== null && (isFeedMove || hasFeedWord)) {
      const unit = `${inchMode ? "in" : "mm"}/${feedPerRev ? "rev" : "min"}`;
      expected.push(`${activeFeed} ${unit}`);
    }

    const customParts = rawCmt
      .split(",")
      .map((s) => s.trim())
      .filter((s) =>
        s.length > 0 &&
        !autoTokens.has(s.toLowerCase()) &&
        !/^F?\s*[+-]?(?:\d+(?:\.\d*)?|\.\d+)\s*(?:mm|in)\/(?:min|rev)\b/i.test(s)
      );

    const finalParts = [...expected, ...customParts];
    return finalParts.length > 0 ? `${code} ; ${finalParts.join(", ")}` : code;
  });

  return out.join("\n");
}

function parseNcEditMeta(text: string): { cleanText: string; meta: NcEditMeta | null } {
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  let meta: NcEditMeta | null = null;
  const kept: string[] = [];
  for (const ln of lines) {
    const m = ln.match(/^;\s*NCEDIT:\s*(\{.*\})\s*$/);
    if (m) {
      try { meta = JSON.parse(m[1]) as NcEditMeta; } catch { /* ignore */ }
    } else {
      kept.push(ln);
    }
  }
  while (kept.length > 1 && kept[kept.length - 1] === "" && kept[kept.length - 2] === "") kept.pop();
  return { cleanText: kept.join("\n"), meta };
}

function openNcPhotoDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open("lathe_ncedit_photos", 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains("photos")) req.result.createObjectStore("photos");
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function savePhotoToIdb(key: string, dataUrl: string): Promise<void> {
  try {
    const db = await openNcPhotoDb();
    await new Promise<void>((res, rej) => {
      const tx = db.transaction("photos", "readwrite");
      tx.objectStore("photos").put(dataUrl, key);
      tx.oncomplete = () => res();
      tx.onerror = () => rej(tx.error);
    });
    db.close();
  } catch { /* ignore */ }
}

async function loadPhotoFromIdb(key: string): Promise<string | null> {
  try {
    const db = await openNcPhotoDb();
    const val = await new Promise<string | null>((res, rej) => {
      const tx = db.transaction("photos", "readonly");
      const req = tx.objectStore("photos").get(key);
      req.onsuccess = () => res((req.result as string) || null);
      req.onerror = () => rej(req.error);
    });
    db.close();
    return val;
  } catch {
    return null;
  }
}

function compressImageToDataUrl(img: HTMLImageElement): string {
  const maxSide = 1280;
  let w = img.naturalWidth || img.width;
  let h = img.naturalHeight || img.height;
  if (w > maxSide || h > maxSide) {
    const k = maxSide / Math.max(w, h);
    w = Math.round(w * k);
    h = Math.round(h * k);
  }
  const cv = document.createElement("canvas");
  cv.width = w;
  cv.height = h;
  const ctx = cv.getContext("2d");
  if (!ctx) return img.src;
  ctx.drawImage(img, 0, 0, w, h);
  return cv.toDataURL("image/jpeg", 0.82);
}

export function NCeditModal({
  initialFilename,
  initialContent,
  onSaveToController,
  onClose,
}: NCeditModalProps) {
  const cvRef = useRef<HTMLCanvasElement | null>(null);
  const edRef = useRef<HTMLTextAreaElement | null>(null);

  const cleanBase = initialFilename
    .replace(/\.(nc|gcode|txt)$/i, "")
    .replace(/^(G7_|G8_)/i, "") || "part";

  const [baseName, setBaseName] = useState(cleanBase);
  const initParsed = useRef(parseNcEditMeta(initialContent));
  const [code, setCode] = useState(() =>
    initParsed.current.cleanText.trim() ? initParsed.current.cleanText : DEFAULT_TEMPLATE
  );
  const [isDiamMode, setIsDiamMode] = useState(() => { const clean = initParsed.current.cleanText.trim(); return clean ? hasG7Header(clean) : true; });
  const [mode, setMode] = useState<"zero" | "pan">("pan");
  const [pxMm, setPxMm] = useState(() => initParsed.current.meta?.pxMm ?? 25);
  const [opacity, setOpacity] = useState(() => initParsed.current.meta?.op ?? 0.65);
  const [sysKbd, setSysKbd] = useState(false);
  const [lineLen, setLineLen] = useState(0);
  const [activeLine, setActiveLine] = useState(0);
  const bgRef = useRef<HTMLDivElement | null>(null);
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [isFs, setIsFs] = useState(() => !!document.fullscreenElement);
  const wasFsRef = useRef(false);

  useEffect(() => {
    const onFs = () => setIsFs(!!document.fullscreenElement);
    document.addEventListener("fullscreenchange", onFs);
    return () => document.removeEventListener("fullscreenchange", onFs);
  }, []);

  const toggleFs = () => {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen?.().catch(() => {});
    } else {
      document.exitFullscreen?.().catch(() => {});
    }
  };

  const imgRef = useRef<HTMLImageElement | null>(null);
  const imgIdRef = useRef<string | undefined>(initParsed.current.meta?.imgId);
  const hasMetaRef = useRef<boolean>(!!initParsed.current.meta);
  const viewRef = useRef({ x: initParsed.current.meta?.vx ?? 0, y: initParsed.current.meta?.vy ?? 0, z: initParsed.current.meta?.vz ?? 1 });
  const zeroRef = useRef({ x: initParsed.current.meta?.zx ?? 350, y: initParsed.current.meta?.zy ?? 200 });
  const dragRef = useRef(false);
  const dStartRef = useRef({ x: 0, y: 0 });
  const pinchRef = useRef({ dist: 0, mid: { x: 0, y: 0 } });

  const getCurLineIdx = useCallback(() => {
    const ed = edRef.current;
    if (!ed) return 0;
    const ln = ed.value.substring(0, ed.selectionStart).split("\n").length - 1; setActiveLine(ln); return ln;
  }, []);

  const drawSegPath = (ctx: CanvasRenderingContext2D, s: CamSegment) => {
    const z = zeroRef.current;
    const x1 = z.x + s.z1 * pxMm;
    const y1 = z.y + s.x1 * pxMm;
    const x2 = z.x + s.z2 * pxMm;
    const y2 = z.y + s.x2 * pxMm;
    ctx.beginPath();
    if (s.arc) {
      const acx = z.x + s.arc.cz * pxMm;
      const acy = z.y + s.arc.cx * pxMm;
      const arad = s.arc.rad * pxMm;
      ctx.arc(acx, acy, arad, s.arc.a1, s.arc.a2, s.arc.ccw);
    } else {
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
    }
    ctx.stroke();
  };

  const draw = useCallback(() => {
    const cv = cvRef.current;
    if (!cv) return;
    const ctx = cv.getContext("2d");
    if (!ctx) return;

    const v = viewRef.current;
    const z = zeroRef.current;

    ctx.clearRect(0, 0, cv.width, cv.height);
    ctx.save();
    ctx.translate(v.x, v.y);
    ctx.scale(v.z, v.z);

    if (imgRef.current) {
      ctx.globalAlpha = opacity;
      ctx.drawImage(imgRef.current, 0, 0);
      ctx.globalAlpha = 1;
    }

    const L = 4000;
    ctx.lineWidth = 1.5 / v.z;
    const isLightTheme = document.documentElement.dataset.theme === "light"; ctx.strokeStyle = isLightTheme ? "rgba(0,0,0,0.35)" : "rgba(255,255,255,0.45)";
    ctx.setLineDash([8 / v.z, 4 / v.z]);
    ctx.beginPath();
    ctx.moveTo(z.x - L, z.y);
    ctx.lineTo(z.x + L, z.y);
    ctx.moveTo(z.x, z.y - L);
    ctx.lineTo(z.x, z.y + L);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.fillStyle = isLightTheme ? "#15803d" : "#98c379";
    ctx.font = `bold ${14 / v.z}px sans-serif`;
    ctx.fillText("Z0 X0", z.x + 6 / v.z, z.y - 6 / v.z);
    ctx.fillText("+X", z.x + 6 / v.z, z.y + 60 / v.z);
    ctx.fillText("-Z", z.x - 60 / v.z, z.y - 6 / v.z);

    const curLine = getCurLineIdx();
    const segs = parseSketchGcode(code, isDiamMode);
    let activeSeg: CamSegment | null = null;

    ctx.lineWidth = 2.5 / v.z;
    for (const s of segs) {
      if (s.line === curLine) activeSeg = s;
      const x2 = z.x + s.z2 * pxMm;
      const y2 = z.y + s.x2 * pxMm;
      if (s.rap) {
        ctx.strokeStyle = "#ff4d4d";
        ctx.setLineDash([7 / v.z, 5 / v.z]);
      } else {
        ctx.strokeStyle = "#3399ff";
        ctx.setLineDash([]);
      }
      drawSegPath(ctx, s);
      ctx.fillStyle = s.rap ? "#ff4d4d" : "#66b3ff";
      ctx.beginPath();
      ctx.arc(x2, y2, 3 / v.z, 0, Math.PI * 2);
      ctx.fill();
    }

    if (activeSeg) {
      const x2 = z.x + activeSeg.z2 * pxMm;
      const y2 = z.y + activeSeg.x2 * pxMm;
      ctx.lineWidth = 5 / v.z;
      ctx.strokeStyle = "#ffd700";
      ctx.setLineDash(activeSeg.rap ? [8 / v.z, 5 / v.z] : []);
      drawSegPath(ctx, activeSeg);
      ctx.setLineDash([]);

      ctx.fillStyle = "#ffd700";
      ctx.beginPath();
      ctx.arc(x2, y2, 5 / v.z, 0, Math.PI * 2);
      ctx.fill();

      const dispX = +(activeSeg.diam ? activeSeg.x2 * 2 : activeSeg.x2).toFixed(3);
      const dispZ = +activeSeg.z2.toFixed(3);
      const prefixX = activeSeg.diam ? "Ø" : "R";
      const label = `${prefixX}${dispX}  Z${dispZ}`;

      const fontSize = 11 / v.z;
      const padX = 5 / v.z;
      const padY = 3 / v.z;
      const offX = 8 / v.z;
      const offY = -8 / v.z;

      ctx.font = `${fontSize}px Consolas, monospace`;
      const tw = ctx.measureText(label).width;
      const boxW = tw + padX * 2;
      const boxH = fontSize + padY * 2;

      ctx.fillStyle = "rgba(20, 22, 26, 0.85)";
      ctx.fillRect(x2 + offX, y2 + offY - boxH + padY, boxW, boxH);
      ctx.strokeStyle = "rgba(255, 215, 0, 0.5)";
      ctx.lineWidth = 1 / v.z;
      ctx.strokeRect(x2 + offX, y2 + offY - boxH + padY, boxW, boxH);

      ctx.fillStyle = "#ffd700";
      ctx.fillText(label, x2 + offX + padX, y2 + offY);
    }

    ctx.restore();
  }, [code, isDiamMode, opacity, pxMm, getCurLineIdx]);

  const fitImage = useCallback(() => {
    const cv = cvRef.current;
    const im = imgRef.current;
    if (!cv || !im) return;
    const s = Math.min(cv.width / im.width, cv.height / im.height) * 0.92;
    viewRef.current = {
      z: s,
      x: (cv.width - im.width * s) / 2,
      y: (cv.height - im.height * s) / 2,
    };
  }, []);

  useEffect(() => {
    const resize = () => {
      const cv = cvRef.current;
      if (!cv || !cv.parentElement) return;
      const r = cv.parentElement.getBoundingClientRect();
      cv.width = r.width;
      cv.height = r.height;
      if (!hasMetaRef.current) {
        if (imgRef.current) fitImage();
        else zeroRef.current = { x: r.width * 0.7, y: r.height * 0.5 };
      }
      draw();
    };
    resize();
    window.addEventListener("resize", resize);
    return () => window.removeEventListener("resize", resize);
  }, [fitImage, draw]);

  useEffect(() => {
    draw();
  }, [draw]);

  useEffect(() => {
    const key = imgIdRef.current || `part:${cleanBase}`;
    void loadPhotoFromIdb(key).then((dataUrl) => {
      if (!dataUrl) return;
      const im = new Image();
      im.onload = () => {
        imgRef.current = im;
        if (!hasMetaRef.current) {
          fitImage();
          zeroRef.current = { x: im.width * 0.75, y: im.height * 0.5 };
        }
        draw();
      };
      im.src = dataUrl;
    });
  }, [cleanBase, fitImage, draw]);

  const handleImgUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (!f) return;
    const rd = new FileReader();
    rd.onload = (ev) => {
      const im = new Image();
      im.onload = () => {
        imgRef.current = im;
        imgIdRef.current = `img_${Date.now()}`;
        hasMetaRef.current = false;
        fitImage();
        zeroRef.current = { x: im.width * 0.75, y: im.height * 0.5 };
        setMode("zero");
        draw();
        if (wasFsRef.current && !document.fullscreenElement) {
          document.documentElement.requestFullscreen?.().catch(() => {});
        }
      };
      im.src = String(ev.target?.result || "");
    };
    rd.readAsDataURL(f);
    e.target.value = "";
  };

  const getLnInfo = () => {
    const ed = edRef.current;
    const t = ed ? ed.value : code;
    const p = ed ? ed.selectionStart : t.length;
    const s = t.lastIndexOf("\n", p - 1) + 1;
    let e = t.indexOf("\n", p);
    if (e === -1) e = t.length;
    const ln = t.substring(s, e);
    const idx = ln.indexOf(";");
    let cPart = idx === -1 ? ln : ln.substring(0, idx);
    if (idx !== -1 && cPart.endsWith(" ")) cPart = cPart.slice(0, -1);
    return { t, s, e, code: cPart, cmt: idx === -1 ? "" : ln.substring(idx + 1) };
  };

  const applyUpdatedCode = (rawNext: string, nextCursor: number) => {
    const updated = updateModalFeedComments(rawNext);
    setCode(updated);
    setDirty(true);
    requestAnimationFrame(() => {
      const ed = edRef.current;
      if (ed) {
        const clamped = Math.min(nextCursor, updated.length);
        ed.setSelectionRange(clamped, clamped);
        ed.focus();
      }
      syncFromText(updated);
      draw();
    });
  };

  const insCmd = (c: string, d: string) => {
    const i = getLnInfo();
    if ((/^G0?[0-3]$/i.test(c) && /\bG0?[0-3]\b/i.test(i.code)) || (/^M0?([0-9]|[12][0-9]|30)$/i.test(c) && i.code.trim().length > 0)) {
      const newCode = `${c} `;
      const res = d ? `${newCode} ; ${d}` : newCode;
      const nextText = `${i.t.substring(0, i.e)}\n${res}${i.t.substring(i.e)}`;
      applyUpdatedCode(nextText, i.e + 1 + newCode.length);
      return;
    }
    const ed = edRef.current;
    const codeEnd = i.s + i.code.length;
    const rawStart = ed ? ed.selectionStart : codeEnd;
    const rawEnd = ed ? ed.selectionEnd : codeEnd;
    const curStart = Math.max(i.s, Math.min(rawStart, codeEnd));
    const curEnd = Math.max(curStart, Math.min(rawEnd, codeEnd));

    const before = i.t.substring(i.s, curStart);
    const after = i.t.substring(curEnd, codeEnd);
    const pre = before.length > 0 && !before.endsWith(" ") ? " " : "";
    const hasTrailingSpace = after.startsWith(" ");
    const post = hasTrailingSpace ? "" : " ";
    const newCode = `${before}${pre}${c}${post}${after}`;
    const cmt = d ? (i.cmt.trim() ? `${i.cmt.trim()}, ${d}` : d) : i.cmt;
    const res = cmt.trim().length > 0 ? `${newCode} ; ${cmt.trim()}` : newCode;
    const nextText = i.t.substring(0, i.s) + res + i.t.substring(i.e);
    const nextCursor = i.s + before.length + pre.length + c.length + 1;
    applyUpdatedCode(nextText, nextCursor);
  };

  const insAtCursor = (str: string, padSpace = false) => {
    const ed = edRef.current;
    const t = ed ? ed.value : code;
    const start = ed ? ed.selectionStart : t.length;
    const end = ed ? ed.selectionEnd : t.length;
    const before = t.substring(0, start);
    const needSpace = padSpace && before.length > 0 && !before.endsWith(" ") && !before.endsWith("\n");
    const ins = (needSpace ? " " : "") + str;
    applyUpdatedCode(before + ins + t.substring(end), start + ins.length);
  };

  const insAx = (a: string) => insAtCursor(a, true);

  const insRaw = (ch: string) => insAtCursor(ch, false);

  const bsCode = () => {
    const ed = edRef.current;
    const t = ed ? ed.value : code;
    const start = ed ? ed.selectionStart : t.length;
    const end = ed ? ed.selectionEnd : t.length;
    if (start === 0 && end === 0) return;
    const delStart = start !== end ? start : start - 1;
    let nextText = t.substring(0, delStart) + t.substring(end);
    let nextPos = delStart;
    const lineStart = nextText.lastIndexOf("\n", nextPos - 1) + 1;
    let lineEnd = nextText.indexOf("\n", nextPos);
    if (lineEnd === -1) lineEnd = nextText.length;
    const line = nextText.substring(lineStart, lineEnd);
    const semiIdx = line.indexOf(";");
    if (semiIdx !== -1 && line.substring(0, semiIdx).trim().length === 0) {
      nextText = nextText.substring(0, lineStart) + nextText.substring(lineEnd);
      nextPos = lineStart;
    }
    applyUpdatedCode(nextText, nextPos);
  };

  const newLn = () => {
    const ed = edRef.current;
    const t = (ed ? ed.value : code).replace(/\r\n/g, "\n");
    const pos = Math.max(0, Math.min(ed ? ed.selectionStart : t.length, t.length));
    const lines = t.split("\n");
    let offset = 0;
    let lineIdx = 0;
    for (let i = 0; i < lines.length; i++) {
      const end = offset + lines[i].length;
      if (pos <= end || i === lines.length - 1) {
        lineIdx = i;
        break;
      }
      offset = end + 1;
    }
    const line = lines[lineIdx] ?? "";
    const col = Math.max(0, Math.min(pos - offset, line.length));
    const semiIdx = line.indexOf(";");

    if (semiIdx !== -1 && col >= semiIdx) {
      lines.splice(lineIdx + 1, 0, "");
      const nextText = lines.join("\n");
      const nextCursor = offset + line.length + 1;
      applyUpdatedCode(nextText, nextCursor);
      return;
    }

    const codeBefore = line.slice(0, col).replace(/\s+$/, "");
    const codeAfter = (semiIdx === -1 ? line.slice(col) : line.slice(col, semiIdx)).trim();
    const cmtPart = semiIdx === -1 ? "" : line.slice(semiIdx).trim();

    let firstLine = codeBefore;
    let secondLine = codeAfter;
    if (cmtPart) {
      if (codeBefore.length > 0) firstLine = `${codeBefore} ${cmtPart}`;
      else secondLine = codeAfter.length > 0 ? `${codeAfter} ${cmtPart}` : cmtPart;
    }

    lines.splice(lineIdx, 1, firstLine, secondLine);
    const nextText = lines.join("\n");
    const nextCursor = offset + firstLine.length + 1 + codeAfter.length;
    applyUpdatedCode(nextText, nextCursor);
  };

  const toggleXMode = () => {
    const nextMode = !isDiamMode;
    setIsDiamMode(nextMode);
    const lines = code.split("\n");
    let first = lines[0] || "";
    if (nextMode) {
      if (/\bG8\b/i.test(first)) first = first.replace(/\bG8\b/i, "G7").replace(/radius/i, "diameter");
      else first = "G7 G18 G90 ; diam, XZ, abs";
    } else {
      if (/\bG7\b/i.test(first)) first = first.replace(/\bG7\b/i, "G8").replace(/diameter/i, "radius");
      else first = "G8 G18 G90 ; rad, XZ, abs";
    }
    lines[0] = first;
    setCode(lines.join("\n"));
    setDirty(true);
  };

  const syncFromText = (val: string) => {
    const clean = val.split(";")[0].toUpperCase();
    const m7 = clean.lastIndexOf("G7");
    const m8 = clean.lastIndexOf("G8");
    if (m8 > m7) setIsDiamMode(false);
    else if (m7 > m8) setIsDiamMode(true);
    const i = getLnInfo();
    setLineLen(val.substring(i.s, i.e).length);
    getCurLineIdx();
  };

  const buildOutputWithMeta = async (partName: string): Promise<string> => {
    let imgId = imgIdRef.current;
    if (imgRef.current) {
      if (!imgId) {
        imgId = `part:${partName}`;
        imgIdRef.current = imgId;
      }
      const compressed = compressImageToDataUrl(imgRef.current);
      await savePhotoToIdb(imgId, compressed);
      await savePhotoToIdb(`part:${partName}`, compressed);
    }
    const meta: NcEditMeta = {
      zx: +zeroRef.current.x.toFixed(2),
      zy: +zeroRef.current.y.toFixed(2),
      pxMm: +pxMm.toFixed(2),
      op: +opacity.toFixed(2),
      vx: +viewRef.current.x.toFixed(2),
      vy: +viewRef.current.y.toFixed(2),
      vz: +viewRef.current.z.toFixed(4),
      ...(imgId ? { imgId } : {}),
    };
    const syncedCode = syncAllLineComments(code);
    const body = parseNcEditMeta(syncedCode).cleanText.replace(/\s+$/, "");
    const payload = `${body}\n; NCEDIT: ${JSON.stringify(meta)}\n`;
    setCode(payload);
    return payload;
  };

  const checkBeforeExport = (): boolean => {
    const err = validateGcodeForController(code, isDiamMode);
    if (!err) return true;
    const lines = code.split("\n");
    let pos = 0;
    for (let i = 0; i < err.lineIdx && i < lines.length; i++) pos += lines[i].length + 1;
    const endPos = pos + (lines[err.lineIdx]?.length ?? 0);
    setActiveLine(err.lineIdx);
    setLineLen(lines[err.lineIdx]?.length ?? 0);
    requestAnimationFrame(() => {
      const ed = edRef.current;
      if (ed) {
        ed.focus();
        ed.setSelectionRange(endPos, endPos);
      }
      draw();
    });
    alert(err.message);
    return false;
  };

  const saveCurrentFile = async (alwaysPrompt: boolean): Promise<{ clean: string; payload: string } | null> => {
    if (!checkBeforeExport()) return null;
    let clean = baseName;
    if (alwaysPrompt || dirty || !hasMetaRef.current) {
      const raw = window.prompt(__uiText("components.NCeditModal.prompt_save.1", "Save to controller (.nc will be added):"), baseName);
      if (raw === null) return null;
      clean = raw.trim().replace(/\.(nc|gcode|txt)$/i, "").replace(/^(G7_|G8_)/i, "") || "part";
      setBaseName(clean);
    }
    setSaving(true);
    try {
      const payload = await buildOutputWithMeta(clean);
      if (alwaysPrompt || dirty || !hasMetaRef.current) {
        await onSaveToController(`${clean}.nc`, payload);
        if (/\.(gcode|txt)$/i.test(initialFilename) && initialFilename.toLowerCase() !== `${clean}.nc`.toLowerCase()) {
          await deleteFile(`/${initialFilename}`, "local").catch(() => {});
        }
        hasMetaRef.current = true;
        setDirty(false);
      }
      return { clean, payload };
    } catch (e) {
      alert(e instanceof Error ? e.message : __uiText("components.NCeditModal.save_failed.1", "Failed to save file"));
      return null;
    } finally {
      setSaving(false);
    }
  };

  const handleSaveCtrl = async () => {
    await saveCurrentFile(true);
  };

  const handleG7ToViewer = async () => {
    const saved = await saveCurrentFile(false);
    if (!saved) return;
    setSaving(true);
    try {
      const isG7 = hasG7Header(saved.payload);
      const viewerText = isG7 ? convertLatheProgramText(saved.payload) : saved.payload;
      const viewerFileName = isG7 ? `G8_${saved.clean}.nc` : `${saved.clean}.nc`;
      if (isG7) {
        await saveFileContent("/", viewerFileName, viewerText, "local");
        window.dispatchEvent(new Event("files:refresh-local"));
      }
      const targetPath = `/littlefs/${viewerFileName}`;
      onClose();
      window.dispatchEvent(new CustomEvent("gcode:load", { detail: targetPath }));
      await useGCodeStore.getState().loadFile(targetPath);
    } catch (e) {
      alert(e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  };
  const handleDownloadLocal = async () => {
    if (!checkBeforeExport()) return;
    const targetName = `${baseName}.nc`;
    const payload = await buildOutputWithMeta(baseName);
    const b = new Blob([payload], { type: "text/plain;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(b);
    a.download = targetName;
    a.click();
    URL.revokeObjectURL(a.href);
  };
  const handleRequestClose = () => {
    if (dirty && !window.confirm(__uiText("components.NCeditModal.discard_confirm.1", "Discard unsaved changes in NCedit?"))) return;
    onClose();
  };

  const getPt = (clientX: number, clientY: number) => {
    const r = cvRef.current!.getBoundingClientRect();
    return { x: clientX - r.left, y: clientY - r.top };
  };

  const selectSegmentAt = (clientX: number, clientY: number) => {
    const p = getPt(clientX, clientY);
    const v = viewRef.current;
    const z = zeroRef.current;
    const wx = (p.x - v.x) / v.z;
    const wy = (p.y - v.y) / v.z;
    const segs = parseSketchGcode(code, isDiamMode);
    let bestLine = -1;
    let bestDist = 14 / v.z;
    for (const s of segs) {
      const x1 = z.x + s.z1 * pxMm, y1 = z.y + s.x1 * pxMm;
      const x2 = z.x + s.z2 * pxMm, y2 = z.y + s.x2 * pxMm;
      const steps = s.arc ? 16 : 1;
      let px = x1, py = y1;
      for (let k = 1; k <= steps; k++) {
        let nx = x2, ny = y2;
        if (s.arc) {
          const t = k / steps;
          let da = s.arc.a2 - s.arc.a1;
          if (s.arc.ccw && da > 0) da -= Math.PI * 2;
          if (!s.arc.ccw && da < 0) da += Math.PI * 2;
          const ang = s.arc.a1 + da * t;
          nx = z.x + (s.arc.cz + s.arc.rad * Math.cos(ang)) * pxMm;
          ny = z.y + (s.arc.cx + s.arc.rad * Math.sin(ang)) * pxMm;
        }
        const dx = nx - px, dy = ny - py;
        const l2 = dx * dx + dy * dy;
        const u = l2 > 0 ? Math.max(0, Math.min(1, ((wx - px) * dx + (wy - py) * dy) / l2)) : 0;
        const dist = Math.hypot(wx - (px + u * dx), wy - (py + u * dy));
        if (dist < bestDist) { bestDist = dist; bestLine = s.line; }
        px = nx; py = ny;
      }
    }
    if (bestLine >= 0 && edRef.current) {
      const lines = code.split("\n");
      let pos = 0;
      for (let i = 0; i < bestLine && i < lines.length; i++) pos += lines[i].length + 1;
      const endPos = pos + (lines[bestLine]?.length ?? 0);
      edRef.current.focus();
      edRef.current.setSelectionRange(endPos, endPos);
      setActiveLine(bestLine);
      setLineLen(lines[bestLine]?.length ?? 0);
      draw();
    }
  };

  const onMouseDown = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const p = getPt(e.clientX, e.clientY);
    const v = viewRef.current;
    if (mode === "zero") {
      zeroRef.current = { x: (p.x - v.x) / v.z, y: (p.y - v.y) / v.z };
      draw();
    } else {
      dragRef.current = true;
      dStartRef.current = { x: p.x - v.x, y: p.y - v.y };
      selectSegmentAt(e.clientX, e.clientY);
    }
  };

  const onMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (!dragRef.current || mode !== "pan") return;
    const p = getPt(e.clientX, e.clientY);
    viewRef.current.x = p.x - dStartRef.current.x;
    viewRef.current.y = p.y - dStartRef.current.y;
    draw();
  };

  const onWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    const p = getPt(e.clientX, e.clientY);
    const f = e.deltaY < 0 ? 1.1 : 0.9;
    const v = viewRef.current;
    v.x = p.x - (p.x - v.x) * f;
    v.y = p.y - (p.y - v.y) * f;
    v.z *= f;
    draw();
  };

  const onTouchStart = (e: React.TouchEvent<HTMLCanvasElement>) => {
    const touches = e.touches;
    const p1 = getPt(touches[0].clientX, touches[0].clientY);
    if (touches.length === 2) {
      dragRef.current = false;
      const p2 = getPt(touches[1].clientX, touches[1].clientY);
      pinchRef.current = {
        dist: Math.hypot(p2.x - p1.x, p2.y - p1.y),
        mid: { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 },
      };
    } else if (touches.length === 1) {
      const v = viewRef.current;
      if (mode === "zero") {
        zeroRef.current = { x: (p1.x - v.x) / v.z, y: (p1.y - v.y) / v.z };
        draw();
      } else {
        dragRef.current = true;
        dStartRef.current = { x: p1.x - v.x, y: p1.y - v.y };
        selectSegmentAt(touches[0].clientX, touches[0].clientY);
      }
    }
  };

  const onTouchMove = (e: React.TouchEvent<HTMLCanvasElement>) => {
    const touches = e.touches;
    const p1 = getPt(touches[0].clientX, touches[0].clientY);
    const v = viewRef.current;
    if (touches.length === 2 && pinchRef.current.dist > 0) {
      const p2 = getPt(touches[1].clientX, touches[1].clientY);
      const dist = Math.hypot(p2.x - p1.x, p2.y - p1.y);
      const mid = { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 };
      const f = dist / pinchRef.current.dist;
      v.x = mid.x - (pinchRef.current.mid.x - v.x) * f;
      v.y = mid.y - (pinchRef.current.mid.y - v.y) * f;
      v.z *= f;
      pinchRef.current = { dist, mid };
      draw();
    } else if (touches.length === 1 && dragRef.current && mode === "pan") {
      v.x = p1.x - dStartRef.current.x;
      v.y = p1.y - dStartRef.current.y;
      draw();
    }
  };

  const onTouchEnd = (e: React.TouchEvent<HTMLCanvasElement>) => {
    if (e.touches.length < 2) pinchRef.current.dist = 0;
    if (e.touches.length === 0) dragRef.current = false;
  };

  const cmdKeys = [
    { label: "M3", sub: __uiText("components.NCeditModal.key_sp_on.1", "sp. on"), act: () => insCmd("M3", "spindle CW"), cls: "bg-elevated border-border text-text-primary hover:border-accent/50" },
    { label: "G90", sub: __uiText("components.NCeditModal.key_abs.1", "abs"), act: () => insCmd("G90", "abs"), cls: "bg-elevated border-border text-text-primary hover:border-accent/50" },
    { label: "G0", sub: __uiText("components.NCeditModal.key_rapid.1", "rapid"), act: () => insCmd("G0", "rapid"), cls: "bg-elevated border-border text-text-primary hover:border-accent/50" },
    { label: "G1", sub: __uiText("components.NCeditModal.key_linear.1", "feed"), act: () => insCmd("G1", ""), cls: "bg-elevated border-border text-text-primary hover:border-accent/50" },
    { label: "M5", sub: __uiText("components.NCeditModal.key_sp_off.1", "sp. off"), act: () => insCmd("M5", "spindle stop"), cls: "bg-elevated border-border text-text-primary hover:border-accent/50" },
    { label: "G91", sub: __uiText("components.NCeditModal.key_inc.1", "inc"), act: () => insCmd("G91", "inc"), cls: "bg-elevated border-border text-text-primary hover:border-accent/50" },
    { label: "I", sub: __uiText("components.NCeditModal.key_arc_x.1", "arc X"), act: () => insAx("I"), cls: "bg-accent/10 border-accent/35 text-accent hover:bg-accent/20" },
    { label: "X", sub: isDiamMode ? __uiText("components.NCeditModal.key_diam.1", "diam") : __uiText("components.NCeditModal.key_rad.1", "rad"), act: () => insAx("X"), cls: "bg-accent/10 border-accent/35 text-accent hover:bg-accent/20" },
    { label: "M30", sub: __uiText("components.NCeditModal.key_end.1", "end"), act: () => insCmd("M30", "end prog"), cls: "bg-elevated border-border text-text-primary hover:border-accent/50" },
    { label: "G2", sub: __uiText("components.NCeditModal.key_arc_cw.1", "arc CW"), act: () => insCmd("G2", "arc CW"), cls: "bg-elevated border-border text-text-primary hover:border-accent/50" },
    { label: "K", sub: __uiText("components.NCeditModal.key_arc_z.1", "arc Z"), act: () => insAx("K"), cls: "bg-accent/10 border-accent/35 text-accent hover:bg-accent/20" },
    { label: "Z", sub: __uiText("components.NCeditModal.key_length.1", "length"), act: () => insAx("Z"), cls: "bg-accent/10 border-accent/35 text-accent hover:bg-accent/20" },
    { label: "M0", sub: __uiText("components.NCeditModal.key_pause.1", "pause"), act: () => insCmd("M0", "pause"), cls: "bg-elevated border-border text-text-primary hover:border-accent/50" },
    { label: "G3", sub: __uiText("components.NCeditModal.key_arc_ccw.1", "arc CCW"), act: () => insCmd("G3", "arc CCW"), cls: "bg-elevated border-border text-text-primary hover:border-accent/50" },
    { label: "F", sub: __uiText("components.NCeditModal.key_feed.1", "feed"), act: () => insAx("F"), cls: "bg-accent/10 border-accent/35 text-accent hover:bg-accent/20" },
    { label: "R", sub: __uiText("components.NCeditModal.key_radius.1", "radius"), act: () => insAx("R"), cls: "bg-accent/10 border-accent/35 text-accent hover:bg-accent/20" },
  ];

  return (
    <div style={{ backgroundColor: "var(--bg)" }} className="fixed inset-0 z-50 flex flex-col bg-surface text-text-primary h-[100dvh] max-h-[100dvh] overflow-hidden select-none">
      <div className="flex flex-wrap items-center gap-1.5 px-2 py-1.5 bg-surface border-b border-border text-xs shrink-0">
        <label className="px-2 py-1 rounded bg-elevated text-text-primary border border-border cursor-pointer hover:border-border-strong">
          {__uiText("components.NCeditModal.btn_photo.1", "[+] Photo")}
          <input type="file" accept="image/*" className="hidden" onClick={() => { wasFsRef.current = !!document.fullscreenElement; }} onChange={handleImgUpload} />
        </label>
        <button
          onClick={() => setMode("zero")}
          className={`px-2 py-1 rounded border border-border ${mode === "zero" ? "bg-accent text-white font-bold border-accent" : "bg-elevated text-text-primary hover:border-border-strong"}`}
        >
          {__uiText("components.NCeditModal.btn_zero.1", "Set Z0X")}
        </button>
        <button
          onClick={() => setMode("pan")}
          className={`px-2 py-1 rounded border border-border ${mode === "pan" ? "bg-accent text-white font-bold border-accent" : "bg-elevated text-text-primary hover:border-border-strong"}`}
        >
          {__uiText("components.NCeditModal.btn_pan.1", "Pan")}
        </button>
        <div className="flex items-center gap-1 bg-surface px-1.5 py-0.5 rounded border border-border">
          <span>{__uiText("components.NCeditModal.lbl_scale.1", "Scale:")}</span>
          <input type="range" min="1" max="200" step="0.5" value={pxMm} onChange={(e) => setPxMm(parseFloat(e.target.value))} className="w-28 sm:w-44 accent-accent" />
          <span className="w-8 text-right font-mono">{pxMm.toFixed(1)}</span>
        </div>
        <div className="flex items-center gap-1 bg-surface px-1.5 py-0.5 rounded border border-border">
          <span>{__uiText("components.NCeditModal.lbl_photo.1", "Photo:")}</span>
          <input type="range" min="0.1" max="1" step="0.05" value={opacity} onChange={(e) => setOpacity(parseFloat(e.target.value))} className="w-16 sm:w-24 accent-accent" />
        </div>
        <div className="ml-auto flex items-center gap-1.5">
          <label className="px-2 py-1 rounded bg-elevated text-text-primary border border-border cursor-pointer hover:border-border-strong">
            {__uiText("components.NCeditModal.btn_open.1", "Open .NC")}
            <input
              type="file"
              accept=".nc,.gcode,.txt"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (!f) return;
                const clean = f.name.replace(/\.(nc|gcode|txt)$/i, "").replace(/^(G7_|G8_)/i, "") || "part";
                setBaseName(clean);
                const rd = new FileReader();
                rd.onload = (ev) => {
                  const parsed = parseNcEditMeta(String(ev.target?.result || ""));
                  if (parsed.meta) {
                    hasMetaRef.current = true;
                    imgIdRef.current = parsed.meta.imgId;
                    setPxMm(parsed.meta.pxMm);
                    setOpacity(parsed.meta.op);
                    zeroRef.current = { x: parsed.meta.zx, y: parsed.meta.zy };
                    viewRef.current = { x: parsed.meta.vx, y: parsed.meta.vy, z: parsed.meta.vz };
                  } else {
                    hasMetaRef.current = false;
                  }
                  setCode(parsed.cleanText);
                  setDirty(false);
                  syncFromText(parsed.cleanText);
                  const photoKey = parsed.meta?.imgId || `part:${clean}`;
                  void loadPhotoFromIdb(photoKey).then((dUrl) => {
                    if (!dUrl) return;
                    const im = new Image();
                    im.onload = () => { imgRef.current = im; draw(); };
                    im.src = dUrl;
                  });
                };
                rd.readAsText(f);
                e.target.value = "";
              }}
            />
          </label>
          <button onClick={handleDownloadLocal} className="px-2 py-1 rounded bg-elevated text-text-primary border border-border hover:border-border-strong">{__uiText("components.NCeditModal.btn_unload.1", "Unld .NC")}</button>
          <button onClick={handleSaveCtrl} disabled={saving} className="px-2.5 py-1 rounded bg-ok/20 text-ok font-semibold border border-ok/40 hover:bg-ok/30">
            {saving ? __uiText("components.NCeditModal.btn_saving.1", "Saving...") : __uiText("components.NCeditModal.btn_save.1", "Save .NC")}
          </button>
          <button
            onClick={handleG7ToViewer}
            disabled={saving}
            className={`px-2.5 py-1 rounded font-bold border transition-colors ${isDiamMode ? "bg-warn/20 text-warn border-warn/60 hover:bg-warn/30" : "bg-accent/20 text-accent border-accent/50 hover:bg-accent/30"}`}
          >
            {isDiamMode ? "G7toViewer" : "toViewer"}
          </button>
          <button
            onClick={toggleFs}
            className="p-1.5 rounded border border-border flex items-center justify-center bg-elevated text-text-primary hover:border-border-strong"
            title={isFs ? __uiText("components.NCeditModal.tip_exit_fs.1", "Exit fullscreen") : __uiText("components.NCeditModal.tip_enter_fs.1", "Enter fullscreen")}
          >
            {isFs ? <Minimize size={14} /> : <Maximize size={14} />}
          </button>
          <button onClick={handleRequestClose} className="px-2.5 py-1 rounded bg-danger/20 text-danger font-semibold border border-danger/40 hover:bg-danger/30" title={__uiText("components.NCeditModal.tip_close.1", "Close")}>X</button>
        </div>
      </div>

      <div className="flex-1 flex flex-col md:grid md:grid-cols-[0.85fr_1.15fr] md:grid-rows-[1fr_1fr] min-h-0 overflow-hidden">
        <div style={{ backgroundColor: "var(--bg)" }} className="flex-1 md:flex-none min-h-0 relative bg-surface border-b md:border-border overflow-hidden touch-none md:col-start-2 md:row-start-1">
          <canvas ref={cvRef} className="w-full h-full block cursor-crosshair" onMouseDown={onMouseDown} onMouseMove={onMouseMove} onMouseUp={() => (dragRef.current = false)} onMouseLeave={() => (dragRef.current = false)} onWheel={onWheel} onTouchStart={onTouchStart} onTouchMove={onTouchMove} onTouchEnd={onTouchEnd} />
        </div>

        <div className="flex-[0_0_32%] md:flex-none min-h-0 flex flex-col bg-surface p-1.5 gap-1.5 border-b md:border-b-0 md:border-r border-border md:col-start-1 md:row-start-1 md:row-span-2">
          <div className="flex justify-between items-center text-xs text-text-muted shrink-0">
            <div className="flex items-center gap-1.5">
              <button onClick={toggleXMode} className={`px-2 py-0.5 rounded border border-border font-bold text-xs ${isDiamMode ? "bg-accent text-white border-accent" : "bg-elevated text-text-primary"}`}>
                {isDiamMode ? "X Ø" : "X R"}
              </button>
              <span>{__uiText("components.NCeditModal.lbl_mode.1", "Mode:")} <b className="text-text-primary">{isDiamMode ? __uiText("components.NCeditModal.mode_g7.1", "G7 (Diameter)") : __uiText("components.NCeditModal.mode_g8.1", "G8 (Radius)")}</b></span>
              <button onClick={() => { const next = !sysKbd; setSysKbd(next); if (next) edRef.current?.focus(); }} className={`px-1.5 py-0.5 rounded border border-border text-[11px] ${sysKbd ? "bg-accent text-white font-bold border-accent" : "bg-elevated text-text-muted"}`}>{__uiText("components.NCeditModal.btn_kbd.1", "Keyboard")}</button>
            </div>
            <span className={lineLen > 70 ? "text-danger font-bold" : ""}>{__uiText("components.NCeditModal.lbl_line.1", "Line:")} {lineLen} / 70</span>
          </div>

          <div style={{ backgroundColor: "var(--bg)" }} className="relative w-full flex-1 min-h-[75px] border border-border rounded overflow-hidden">
            <div ref={bgRef} aria-hidden="true" className="absolute inset-0 py-1.5 font-mono text-sm leading-snug pointer-events-none overflow-hidden">
              {code.split("\n").map((lnText, idx) => {
                const semi = lnText.indexOf(";");
                const codePart = semi === -1 ? lnText : lnText.slice(0, semi);
                const cmtPart = semi === -1 ? "" : lnText.slice(semi);
                return (
                  <div key={idx} className={`px-2 whitespace-pre ${idx === activeLine ? "bg-accent/20 border-l-2 border-accent" : ""}`}>
                    <span className="text-text-primary">{codePart || (!cmtPart ? " " : "")}</span>
                    {cmtPart && <span className="text-text-dim opacity-55">{cmtPart}</span>}
                  </div>
                );
              })}
            </div>
            <textarea ref={edRef} inputMode={sysKbd ? "text" : "none"} spellCheck={false} value={code} style={{ color: "transparent", caretColor: "var(--text-primary)" }} onScroll={(e) => { if (bgRef.current) { bgRef.current.scrollTop = e.currentTarget.scrollTop; bgRef.current.scrollLeft = e.currentTarget.scrollLeft; } }} onChange={(e) => { const pos = e.target.selectionStart; const upd = updateModalFeedComments(e.target.value); setCode(upd); setDirty(true); syncFromText(upd); requestAnimationFrame(() => edRef.current?.setSelectionRange(Math.min(pos, upd.length), Math.min(pos, upd.length))); }} onClick={() => { syncFromText(code); draw(); }} onKeyUp={() => { syncFromText(code); draw(); }} className="relative z-10 w-full h-full bg-transparent selection:bg-accent/30 px-2 py-1.5 font-mono text-sm leading-snug resize-none outline-none whitespace-pre overflow-auto" />
          </div>
        </div>

        <div className="flex-1 md:flex-none min-h-0 flex flex-col bg-surface p-1.5 overflow-hidden md:col-start-2 md:row-start-2">
          <div className="grid grid-cols-[1.45fr_1fr] gap-1.5 flex-1 min-h-0">
            <div className="grid grid-cols-4 grid-rows-4 gap-1 h-full">
              {cmdKeys.map((k) => (
                <button key={k.label} onClick={k.act} className={`rounded border flex flex-col items-center justify-center p-0.5 font-semibold text-[19px] leading-tight active:scale-95 ${k.cls}`}>
                  <span>{k.label}</span>
                  <span className="text-[9px] font-normal text-text-muted leading-none mt-0.5">{k.sub}</span>
                </button>
              ))}
            </div>
            <div className="grid grid-cols-3 grid-rows-5 gap-1 h-full">
              {["7", "8", "9", "4", "5", "6", "1", "2", "3", "-", "0", "."].map((ch) => (
                <button key={ch} onClick={() => insRaw(ch)} className="rounded border border-border bg-elevated text-text-primary hover:border-border-strong font-semibold text-3xl leading-none flex items-center justify-center active:scale-95">{ch}</button>
              ))}
              <button onClick={() => insRaw(" ")} className="rounded border border-border bg-elevated text-text-primary hover:border-border-strong font-semibold text-xs flex items-center justify-center active:scale-95">{__uiText("components.NCeditModal.key_space.1", "Space")}</button>
              <button onClick={bsCode} className="rounded border border-danger/40 bg-danger/20 text-danger hover:bg-danger/30 font-semibold text-xs flex items-center justify-center active:scale-95">DEL</button>
              <button onClick={newLn} className="rounded border border-ok/40 bg-ok/20 text-ok hover:bg-ok/30 font-semibold text-xs flex items-center justify-center active:scale-95">ENT</button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}