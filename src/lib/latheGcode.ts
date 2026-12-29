function scaleXAndI(codePart: string): string {
  return codePart.replace(/([XI])\s*([+-]?(?:\d+\.?\d*|\.\d+))/gi, (_, letter: string, numStr: string) => {
    const val = Number.parseFloat(numStr)
    if (!Number.isFinite(val)) return `${letter}${numStr}`
    const scaled = (val / 2).toFixed(6).replace(/\.?0+$/, '') || '0'
    return `${letter.toUpperCase()}${scaled}`
  })
}

function splitComment(line: string): [string, string] {
  const semi = line.indexOf(';')
  const paren = line.indexOf('(')
  let cut = -1
  if (semi >= 0 && paren >= 0) cut = Math.min(semi, paren)
  else if (semi >= 0) cut = semi
  else if (paren >= 0) cut = paren
  if (cut < 0) return [line, '']
  return [line.slice(0, cut), line.slice(cut)]
}

/** Converts G7 (diameter mode) sections of a G-code program into radius mode for FluidNC. */
export function convertLatheProgramText(text: string): string {
  let diameterMode = false
  return text
    .split(/\r?\n/)
    .map(rawLine => {
      const [code] = splitComment(rawLine)
      if (!code.trim()) return rawLine

      let updated = code
      if (/\bG0*7\b/i.test(updated)) {
        diameterMode = true
        updated = updated.replace(/\bG0*7\b\s*/gi, '')
      }
      if (/\bG0*8\b/i.test(updated)) {
        diameterMode = false
        updated = updated.replace(/\bG0*8\b\s*/gi, '')
      }

      if (diameterMode) {
        updated = scaleXAndI(updated)
      }
      const safeLine = updated.trim();
      return safeLine
    })
    .join('\n')
}

/** Converts manual terminal/macro motion commands when UI X: Ø toggle is active. */
export function convertManualCommandForLathe(cmd: string): string {
  const trimmed = cmd.trim()
  if (!trimmed || trimmed.startsWith('$')) return cmd
  if (localStorage.getItem('lathe.xDiameterMode') !== 'true') return cmd

  const [code, comment] = splitComment(cmd)
  // Skip G10 (already handled by DRO axis editor) and non-axis lines
  if (/\bG10\b/i.test(code)) return cmd
  if (!/[XI]\s*[+-]?(?:\d|\.)/i.test(code)) return cmd

  return scaleXAndI(code) + comment
}

export function convertRadiusToDiameterText(text: string): string {
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  let hasG7 = false;
  let firstExecIdx = -1;

  const converted = lines.map((ln, idx) => {
    if (/^;\s*NCEDIT:\s*\{/.test(ln)) return ln;
    const semiIdx = ln.indexOf(";");
    const rawCode = semiIdx === -1 ? ln : ln.slice(0, semiIdx);
    const comment = semiIdx === -1 ? "" : ln.slice(semiIdx);

    const strippedForCheck = rawCode.replace(/\([^)]*\)/g, "").trim();
    if (!strippedForCheck) return ln;

    if (firstExecIdx === -1 && /[GMXYZ]/i.test(strippedForCheck)) {
      firstExecIdx = idx;
    }

    let code = rawCode.replace(/\bG0*8\b/gi, "").replace(/\s{2,}/g, " ").trim();
    const codeNoParens = code.replace(/\([^)]*\)/g, "");
    if (/\bG0*7\b/i.test(codeNoParens)) hasG7 = true;

    const parts = code.split(/(\([^)]*\))/g);
    code = parts
      .map((part) => {
        if (part.startsWith("(")) return part;
        return part.replace(/\b([XI])\s*([+-]?(?:\d+(?:\.\d*)?|\.\d+))/gi, (_m, axis: string, numStr: string) => {
          const val = Number(numStr);
          if (!Number.isFinite(val)) return `${axis}${numStr}`;
          const doubled = +(val * 2).toFixed(4);
          return `${axis.toUpperCase()}${doubled}`;
        });
      })
      .join("");

    return comment ? `${code} ${comment.trim()}` : code;
  });

  if (!hasG7) {
    if (firstExecIdx >= 0) {
      const ln = converted[firstExecIdx];
      const semiIdx = ln.indexOf(";");
      const c = (semiIdx === -1 ? ln : ln.slice(0, semiIdx)).trim();
      const cmt = semiIdx === -1 ? "" : ln.slice(semiIdx).trim();
      converted[firstExecIdx] = cmt ? `G7 ${c} ${cmt}` : `G7 ${c}`;
    } else {
      converted.unshift("G7 G18 G90 ; diam, XZ, abs");
    }
  }

  return converted.join("\n");
}
