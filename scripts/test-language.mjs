import assert from 'node:assert/strict'
import { build } from 'esbuild'

for (const locale of ['en', 'ru']) {
  const result = await build({
    entryPoints: ['src/lib/language.ts'], bundle: true, write: false,
    platform: 'node', format: 'esm', define: { 'import.meta.env.VITE_FIGUI_LOCALE': JSON.stringify(locale) },
  })
  const module = await import(`data:text/javascript;base64,${Buffer.from(result.outputFiles[0].text).toString('base64')}`)
  assert.equal(module.UI_LANGUAGE, locale)
  assert.equal(module.firmwareUrl('1.2.3', locale), `https://lexapskov.github.io/Lathe_FigUI/index${locale === 'ru' ? '.ru' : ''}.html.gz?v=1.2.3`)
  for (const invalid of ['../1.2.3', '1.2.3/../../other', 'v1.2.3', '1.2.3?x=1']) {
    assert.throws(() => module.firmwareUrl(invalid, locale))
  }
}
console.log('Language and versioned download checks passed')

// Unregistered or path-like locale values must never reach the download URL.
const bundled = await build({
  entryPoints: ['src/lib/language.ts'], bundle: true, write: false,
  platform: 'node', format: 'esm', define: { 'import.meta.env.VITE_FIGUI_LOCALE': '"fr"' },
})
const fallback = await import(`data:text/javascript;base64,${Buffer.from(bundled.outputFiles[0].text).toString('base64')}`)
assert.equal(fallback.UI_LANGUAGE, 'en')
assert.throws(() => fallback.firmwareUrl('1.2.3', '../ru'))
assert.throws(() => fallback.firmwareUrl('1.2.3', 'fr'))
