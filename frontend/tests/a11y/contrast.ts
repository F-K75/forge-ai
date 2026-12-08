import type { Page } from '@playwright/test'

// Pixel-sampled contrast for the nodes axe-core leaves "incomplete" on
// `color-contrast` (text over backdrop-filter glass, gradients, images,
// overlapping fills, translucent text). axe cannot know the colour behind such
// text; the browser's own rendering can.
//
// For each node: read its text colour and size, hide the text of the whole
// page (colour transparent, no transitions), scroll the node into view, take a
// screenshot of the boxes its text actually occupies (Range client rects),
// and compare the text colour, composited over each background pixel, with
// that pixel. The reported contrast is the 2nd percentile of the per-pixel
// ratios: the worst background the text sits on, ignoring a few stray
// anti-aliased pixels. That is the brightest background pixel for light text
// and the darkest for dark text. Thresholds are WCAG 1.4.3: 4.5:1, 3:1 for
// large text (24 px, or 18.66 px bold).
//
// Nodes that are covered by something else at their text (a modal and its
// scrim, a window above them) are skipped: they are not readable content in
// that state. So are disabled controls and inert content (exempt).

export interface IncompleteNode {
  target: string[]
  any?: { id: string; data?: { messageKey?: string } | null }[]
}

export interface PixelContrast {
  target: string
  text: string
  reason: string
  ratio: number
  required: number
  fg: string
  bg: string
}

export interface PixelContrastResult {
  checked: PixelContrast[]
  failures: PixelContrast[]
  skipped: { target: string; why: string }[]
}

const MAX_NODES = 80

interface Prepared {
  id: number
  target: string
  reason: string
  text: string
  fg: [number, number, number, number]
  required: number
}

export async function pixelContrast(page: Page, nodes: IncompleteNode[]): Promise<PixelContrastResult> {
  const result: PixelContrastResult = { checked: [], failures: [], skipped: [] }
  const usable = nodes.filter((n) => n.target.length === 1).slice(0, MAX_NODES)
  for (const n of nodes) if (n.target.length !== 1) result.skipped.push({ target: n.target.join(' >>> '), why: 'frame/shadow' })
  if (!usable.length) return result

  const prepared = (await page.evaluate(
    (list) => {
      const parse = (c: string): [number, number, number, number] => {
        const m = c.match(/rgba?\(([^)]+)\)/)
        if (!m) return [0, 0, 0, 0]
        const p = m[1].split(/[ ,/]+/).filter(Boolean).map(Number)
        return [p[0], p[1], p[2], p.length > 3 ? p[3] : 1]
      }
      const out: unknown[] = []
      list.forEach((n, i) => {
        const el = document.querySelector(n.target[0]) as HTMLElement | null
        if (!el) return out.push({ id: i, target: n.target[0], skip: 'not found' })
        if (el.closest('[disabled],[aria-disabled="true"],[inert]')) return out.push({ id: i, target: n.target[0], skip: 'disabled/inert' })
        const cs = getComputedStyle(el)
        if (/text/.test(cs.getPropertyValue('-webkit-background-clip') || cs.backgroundClip)) return out.push({ id: i, target: n.target[0], skip: 'gradient text (manual)' })
        let opacity = 1
        for (let a: HTMLElement | null = el; a; a = a.parentElement) opacity *= Number(getComputedStyle(a).opacity || 1)
        // SVG text (chart labels) is painted with fill, not color.
        const fg = parse(el instanceof SVGElement ? cs.fill : cs.color)
        fg[3] *= opacity
        const size = parseFloat(cs.fontSize)
        const bold = Number(cs.fontWeight) >= 700
        const text = (el.innerText || (el as HTMLInputElement).value || '').trim().replace(/\s+/g, ' ').slice(0, 60)
        el.setAttribute('data-pixel-contrast', String(i))
        out.push({ id: i, target: n.target[0], text, fg, required: size >= 24 || (bold && size >= 18.66) ? 3 : 4.5, reason: n.any?.[0]?.data?.messageKey ?? '' })
      })
      // Frozen for the whole pass (no colour transitions while text is
      // toggled, instant scrolling); the hide-text sheet is switched with
      // its media attribute so toggling it never touches layout.
      const freeze = document.createElement('style')
      freeze.id = 'pixel-contrast-freeze'
      freeze.textContent = '*,*::before,*::after{transition:none!important;animation-play-state:paused!important;scroll-behavior:auto!important;caret-color:transparent!important}'
      document.head.appendChild(freeze)
      const style = document.createElement('style')
      style.id = 'pixel-contrast-hide-text'
      style.textContent =
        '*,*::before,*::after{color:transparent!important;-webkit-text-fill-color:transparent!important;text-shadow:none!important;text-decoration-color:transparent!important}' +
        '::placeholder{color:transparent!important;-webkit-text-fill-color:transparent!important}' +
        'text,tspan,textPath{fill:transparent!important;stroke:transparent!important}'
      style.media = 'not all'
      document.head.appendChild(style)
      return out
    },
    usable.map((n) => ({ target: n.target, any: n.any })),
  )) as (Prepared & { skip?: string })[]

  try {
    for (const p of prepared) {
      if (p.skip) {
        result.skipped.push({ target: p.target, why: p.skip })
        continue
      }
      const rects = (await page.evaluate((id) => {
        const el = document.querySelector(`[data-pixel-contrast="${id}"]`) as HTMLElement | null
        if (!el) return { why: 'detached' }
        el.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' })
        const vw = window.innerWidth
        const vh = window.innerHeight
        const boxes: { x: number; y: number; w: number; h: number; cols: number; mask: number[] }[] = []
        const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
        const textNodes: Node[] = []
        for (let t = walker.nextNode(); t; t = walker.nextNode()) if (t.textContent?.trim()) textNodes.push(t)
        const rectsOf = (): DOMRect[] => {
          if (!textNodes.length) {
            // Inputs and placeholders: the content box, not the border.
            const b = el.getBoundingClientRect()
            const cs = getComputedStyle(el)
            const px = (v: string) => parseFloat(v) || 0
            const l = px(cs.borderLeftWidth) + px(cs.paddingLeft)
            const t = px(cs.borderTopWidth) + px(cs.paddingTop)
            const r = px(cs.borderRightWidth) + px(cs.paddingRight)
            const btm = px(cs.borderBottomWidth) + px(cs.paddingBottom)
            return [new DOMRect(b.left + l, b.top + t, Math.max(0, b.width - l - r), Math.max(0, b.height - t - btm))]
          }
          const out: DOMRect[] = []
          for (const t of textNodes) {
            const r = document.createRange()
            r.selectNodeContents(t)
            out.push(...Array.from(r.getClientRects()))
          }
          return out
        }
        // Visibility mask on a 2 px grid: only pixels where the node itself is
        // the topmost hit count (a sticky header, a scrim or a window edge
        // over part of the text is not "background").
        const STEP = 2
        const mine = (hit: Element | null) => !!hit && (el.contains(hit) || hit.contains(el))
        let covered = 0
        for (const r of rectsOf()) {
          const x = Math.max(0, Math.floor(r.left))
          const y = Math.max(0, Math.floor(r.top))
          const w = Math.min(vw, Math.ceil(r.right)) - x
          const h = Math.min(vh, Math.ceil(r.bottom)) - y
          if (w < 2 || h < 2) continue
          const cols = Math.ceil(w / STEP)
          const rows = Math.ceil(h / STEP)
          const mask: number[] = []
          let visible = 0
          for (let j = 0; j < rows; j++)
            for (let i = 0; i < cols; i++) {
              const v = mine(document.elementFromPoint(x + Math.min(i * STEP + 1, w - 1), y + Math.min(j * STEP + 1, h - 1))) ? 1 : 0
              mask.push(v)
              visible += v
            }
          if (visible < mask.length * 0.25) {
            covered++
            continue
          }
          boxes.push({ x, y, w, h, cols, mask })
        }
        if (!boxes.length) return { why: covered ? 'covered by another layer' : 'not in viewport' }
        return { boxes }
      }, p.id)) as { why?: string; boxes?: { x: number; y: number; w: number; h: number; cols: number; mask: number[] }[] }
      if (!rects.boxes) {
        result.skipped.push({ target: p.target, why: rects.why ?? '?' })
        continue
      }
      const x0 = Math.min(...rects.boxes.map((b) => b.x))
      const y0 = Math.min(...rects.boxes.map((b) => b.y))
      const x1 = Math.max(...rects.boxes.map((b) => b.x + b.w))
      const y1 = Math.max(...rects.boxes.map((b) => b.y + b.h))
      const clip = { x: x0, y: y0, width: x1 - x0, height: y1 - y0 }
      const shoot = () => page.screenshot({ clip, animations: 'disabled', caret: 'hide', scale: 'css' })
      const hideText = (hide: boolean) =>
        page.evaluate((h) => {
          ;(document.getElementById('pixel-contrast-hide-text') as HTMLStyleElement).media = h ? 'all' : 'not all'
        }, hide)
      const withText = await shoot()
      await hideText(true)
      const png = await shoot()
      await hideText(false)
      const measured = (await page.evaluate(
        async ({ b64, b64Text, boxes, origin, fg }) => {
          const decode = async (src: string) => {
            const img = new Image()
            img.src = `data:image/png;base64,${src}`
            await img.decode()
            const cv = document.createElement('canvas')
            cv.width = img.naturalWidth
            cv.height = img.naturalHeight
            const cx = cv.getContext('2d')!
            cx.drawImage(img, 0, 0)
            return { c: cv, data: cx.getImageData(0, 0, cv.width, cv.height).data }
          }
          const { c, data } = await decode(b64)
          const text = (await decode(b64Text)).data
          // Glyph mask: pixels the text changes, grown by 1 px. Only the
          // background under the glyphs is relevant (not a border or icon
          // elsewhere in the line box). Text that changes nothing (same
          // colour as its background) falls back to the whole box.
          const W = c.width
          const H = c.height
          const glyph = new Uint8Array(W * H)
          let glyphs = 0
          for (let i = 0; i < W * H; i++) {
            const o = i * 4
            if (Math.abs(data[o] - text[o]) + Math.abs(data[o + 1] - text[o + 1]) + Math.abs(data[o + 2] - text[o + 2]) > 24) glyph[i] = 1
          }
          const near = new Uint8Array(W * H)
          for (let y = 0; y < H; y++)
            for (let x = 0; x < W; x++) {
              if (!glyph[y * W + x]) continue
              for (let dy = -1; dy <= 1; dy++)
                for (let dx = -1; dx <= 1; dx++) {
                  const yy = y + dy
                  const xx = x + dx
                  if (yy >= 0 && yy < H && xx >= 0 && xx < W && !near[yy * W + xx]) {
                    near[yy * W + xx] = 1
                    glyphs++
                  }
                }
            }
          const lin = (v: number) => {
            const s = v / 255
            return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
          }
          const lum = (r: number, g: number, b: number) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b)
          const samples: { ratio: number; bg: number[]; fg: number[] }[] = []
          const a = fg[3]
          for (const bx of boxes) {
            for (let y = bx.y - origin.y; y < bx.y - origin.y + bx.h; y++) {
              for (let x = bx.x - origin.x; x < bx.x - origin.x + bx.w; x++) {
                if (!bx.mask[Math.floor((y - bx.y + origin.y) / 2) * bx.cols + Math.floor((x - bx.x + origin.x) / 2)]) continue
                if (glyphs > 8 && !near[y * W + x]) continue
                const o = (y * c.width + x) * 4
                const br = data[o], bg = data[o + 1], bb = data[o + 2]
                const fr = fg[0] * a + br * (1 - a), fgg = fg[1] * a + bg * (1 - a), fb = fg[2] * a + bb * (1 - a)
                const l1 = lum(fr, fgg, fb), l2 = lum(br, bg, bb)
                samples.push({ ratio: (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05), bg: [br, bg, bb], fg: [fr, fgg, fb].map(Math.round) })
              }
            }
          }
          samples.sort((s, t) => s.ratio - t.ratio)
          const pick = samples[Math.floor(samples.length * 0.02)]
          return pick
        },
        { b64: png.toString('base64'), b64Text: withText.toString('base64'), boxes: rects.boxes, origin: { x: x0, y: y0 }, fg: p.fg },
      )) as { ratio: number; bg: number[]; fg: number[] } | undefined
      if (!measured) {
        result.skipped.push({ target: p.target, why: 'no pixels' })
        continue
      }
      const entry: PixelContrast = {
        target: p.target,
        text: p.text,
        reason: p.reason,
        ratio: Math.round(measured.ratio * 100) / 100,
        required: p.required,
        fg: `rgb(${measured.fg.join(',')})`,
        bg: `rgb(${measured.bg.join(',')})`,
      }
      result.checked.push(entry)
      if (entry.ratio < entry.required) result.failures.push(entry)
    }
  } finally {
    await page.evaluate(() => {
      document.getElementById('pixel-contrast-hide-text')?.remove()
      document.getElementById('pixel-contrast-freeze')?.remove()
      document.querySelectorAll('[data-pixel-contrast]').forEach((e) => e.removeAttribute('data-pixel-contrast'))
    })
  }
  return result
}
