export interface ArcGeom {
  cx: number;
  cz: number;
  rad: number;
  a1: number;
  a2: number;
  ccw: boolean;
}

export interface CamSegment {
  x1: number;
  z1: number;
  x2: number;
  z2: number;
  rap: boolean;
  arc: ArcGeom | null;
  diam: boolean;
  line: number;
}

export function calcArc(
  x1: number,
  z1: number,
  x2: number,
  z2: number,
  rVal: number | null,
  iVal: number | null,
  kVal: number | null,
  isCW: boolean
): ArcGeom | null {
  let cx = 0;
  let cz = 0;
  let rad = 0;

  if (iVal !== null || kVal !== null) {
    cx = x1 + (iVal || 0);
    cz = z1 + (kVal || 0);
    rad = Math.hypot(x1 - cx, z1 - cz);
  } else if (rVal !== null && rVal !== 0) {
    rad = Math.abs(rVal);
    const dx = x2 - x1;
    const dz = z2 - z1;
    const d = Math.hypot(dx, dz);
    if (d === 0 || d > rad * 2 + 1e-6) return null;
    const h = Math.sqrt(Math.max(0, rad * rad - (d / 2) * (d / 2)));
    const mx = (x1 + x2) / 2;
    const mz = (z1 + z2) / 2;
    const nx = -dz / d;
    const nz = dx / d;
    const sign = (isCW ? 1 : -1) * (rVal > 0 ? 1 : -1);
    cx = mx + sign * h * nx;
    cz = mz + sign * h * nz;
  } else {
    return null;
  }

  if (!rad || rad < 1e-6) return null;
  const a1 = Math.atan2(x1 - cx, z1 - cz);
  const a2 = Math.atan2(x2 - cx, z2 - cz);
  return { cx, cz, rad, a1, a2, ccw: isCW };
}

export function parseSketchGcode(txt: string, defaultDiam: boolean): CamSegment[] {
  let cx = 0;
  let cz = 0;
  let m = "G0";
  let diam = defaultDiam;
  let abs = true;
  let f = 0;
  const segs: CamSegment[] = [];
  const lines = txt.split("\n");

  for (let idx = 0; idx < lines.length; idx++) {
    const cl = lines[idx].split(";")[0].replace(/\(.*?\)/g, "").trim().toUpperCase();
    if (!cl) continue;
    const toks = cl.match(/[A-Z][+-]?\d*\.?\d+/g);
    if (!toks) continue;

    for (const tk of toks) {
      const l = tk[0];
      const v = parseFloat(tk.slice(1));
      if (isNaN(v)) continue;
      if (l === "G") {
        if (v === 0) m = "G0";
        else if (v >= 1 && v <= 3) m = "G" + v;
        else if (v === 7) diam = true;
        else if (v === 8) diam = false;
        else if (v === 90) abs = true;
        else if (v === 91) abs = false;
      } else if (l === "F") {
        f = v;
      }
    }

    let tx = cx;
    let tz = cz;
    let mv = false;
    let rVal: number | null = null;
    let iVal: number | null = null;
    let kVal: number | null = null;

    for (const tk of toks) {
      const l = tk[0];
      const v = parseFloat(tk.slice(1));
      if (isNaN(v)) continue;
      if (l === "X") {
        const r = diam ? v / 2 : v;
        tx = abs ? r : cx + r;
        mv = true;
      } else if (l === "Z") {
        tz = abs ? v : cz + v;
        mv = true;
      } else if (l === "R") {
        rVal = v;
      } else if (l === "I") {
        iVal = v;
      } else if (l === "K") {
        kVal = v;
      }
    }

    if (mv || ((m === "G2" || m === "G3") && (iVal !== null || kVal !== null))) {
      const arc = m === "G2" || m === "G3" ? calcArc(cx, cz, tx, tz, rVal, iVal, kVal, m === "G2") : null;
      segs.push({
        x1: cx,
        z1: cz,
        x2: tx,
        z2: tz,
        rap: m === "G0" || f >= 500,
        arc,
        diam,
        line: idx,
      });
      cx = tx;
      cz = tz;
    }
  }
  return segs;
}
