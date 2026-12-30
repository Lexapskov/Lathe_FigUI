// Renders NCeditor with a sample turning program and saves docs/screenshots/ncedit.png
import { spawn } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { chromium } from 'playwright'

const program = [
  'G7 G18 G90 ; diam, XZ, abs',
  'M3 S1200',
  'G0 X28 Z2',
  'G0 X10',
  'G1 Z0 F100',
  'G1 X12',
  'G1 X14 Z-1 ; chamfer 1x45',
  'G1 Z-10',
  'G1 X11 Z-11.5 ; undercut',
  'G1 Z-13.5',
  'G1 X14 Z-15',
  'G1 Z-18',
  'G2 X18 Z-20 R2 ; inner fillet',
  'G1 X22',
  'G3 X26 Z-22 R2 ; outer round',
  'G1 Z-30',
  'G0 X30',
  'G0 Z2',
  'M5',
  'M30',
].join('\n')

const server = spawn('npx', ['vite', 'preview', '--mode', 'demo', '--port', '4173', '--strictPort', '--host', '127.0.0.1'], { stdio: 'ignore', detached: true })
let browser
try {
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined })
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1.5 })
  const url = 'http://127.0.0.1:4173/FigUI/'
  for (let i = 0; ; i++) {
    try { await page.goto(url, { waitUntil: 'networkidle' }); break }
    catch (error) { if (i > 20) throw error; await page.waitForTimeout(500) }
  }
  await page.waitForTimeout(1500)
  await page.keyboard.press('Escape')
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('ncedit:open', { detail: { filename: 'sample.nc', content: '' } })))
  const editor = page.locator('textarea').first()
  await editor.waitFor({ timeout: 15000 })
  await editor.fill(program)
  // Fit the whole profile above the keypad: smaller scale, then drag the drawing
  await page.locator('input[type=range]').first().fill('22')
  await page.mouse.move(600, 150)
  await page.mouse.down()
  await page.mouse.move(734, 33, { steps: 8 })
  await page.mouse.up()
  await page.waitForTimeout(800)
  mkdirSync('docs/screenshots', { recursive: true })
  await page.screenshot({ path: 'docs/screenshots/ncedit.png' })
} finally {
  await browser?.close()
  process.kill(-server.pid)
}
