/**
 * Input components: DatePicker, Slider, RadioGroup, MultiSelect, TagInput,
 * FileDropzone, Rating. Like ./input.tsx they are controlled by the surface
 * data model through their `value` DataBinding and write back with ctx.write.
 * Values read from the data model are re-checked (type, bounds) before use.
 */
import { useId, useRef, useState, type DragEvent, type KeyboardEvent } from "react"
import clsx from "clsx"
import { Star, Upload, X } from "lucide-react"
import type { AttachmentRef } from "../../contracts"
import { useGenUI } from "../context"
import type { CoreComponentProps } from "./types"
import { FIELD, FOCUS, LABEL } from "./styles"
import { formatNumber } from "./format"
import { txt } from "./helpers"

const DATE_RE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/

// --------------------------------------------------------------------------- DatePicker

export function DatePicker({ node, ctx }: CoreComponentProps) {
  const id = useId()
  const raw = ctx.read(node.value)
  const value = typeof raw === "string" && DATE_RE.test(raw) ? raw : ""
  const bound = (v: unknown) => (typeof v === "string" && DATE_RE.test(v) ? v : undefined)
  return (
    <div className="flex flex-col gap-1" data-a2ui="DatePicker">
      <label htmlFor={id} className={LABEL}>
        {ctx.str(node.label)}
      </label>
      <input
        id={id}
        type="date"
        value={value}
        min={bound(node.min)}
        max={bound(node.max)}
        onChange={(e) => ctx.write(node.value, DATE_RE.test(e.target.value) ? e.target.value : "")}
        className={clsx(FIELD, "w-fit [color-scheme:dark]")}
      />
    </div>
  )
}

// --------------------------------------------------------------------------- Slider

export function Slider({ node, ctx }: CoreComponentProps) {
  const id = useId()
  const min = typeof node.min === "number" ? node.min : 0
  const max = typeof node.max === "number" && node.max > min ? node.max : min + 100
  const step = typeof node.step === "number" && node.step > 0 ? node.step : 1
  const raw = ctx.read(node.value)
  const value = typeof raw === "number" && Number.isFinite(raw) ? Math.min(max, Math.max(min, raw)) : min
  const unit = txt(node.unit, 16)
  const shown = `${formatNumber(value)}${unit ? ` ${unit}` : ""}`
  return (
    <div className="flex flex-col gap-1" data-a2ui="Slider">
      <div className="flex items-baseline justify-between gap-3">
        <label htmlFor={id} className={LABEL}>
          {ctx.str(node.label)}
        </label>
        <output htmlFor={id} className="font-mono text-xs tabular-nums text-ink">
          {shown}
        </output>
      </div>
      <input
        id={id}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        aria-valuetext={shown}
        onChange={(e) => {
          const n = Number(e.target.value)
          if (Number.isFinite(n)) ctx.write(node.value, n)
        }}
        className={clsx("w-full accent-accent", FOCUS)}
      />
    </div>
  )
}

// --------------------------------------------------------------------------- RadioGroup

interface OptionSpec {
  value: string
  label: string
  description?: string
}

const options = (v: unknown): OptionSpec[] =>
  (Array.isArray(v) ? v : []).filter(
    (o): o is OptionSpec => typeof o === "object" && o !== null && typeof o.value === "string" && typeof o.label === "string"
  )

export function RadioGroup({ node, ctx }: CoreComponentProps) {
  const name = useId()
  const opts = options(node.options)
  const raw = ctx.read(node.value)
  const value = typeof raw === "string" ? raw : null
  return (
    <fieldset className="flex flex-col gap-1.5" data-a2ui="RadioGroup">
      <legend className={clsx(LABEL, "mb-1")}>{ctx.str(node.label)}</legend>
      <div className={clsx("flex gap-2", node.orientation === "horizontal" ? "flex-row flex-wrap" : "flex-col")}>
        {opts.map((o, i) => {
          const id = `${name}-${i}`
          const description = txt(o.description)
          return (
            <div key={i} className="flex items-start gap-2">
              <input
                id={id}
                type="radio"
                name={name}
                value={o.value}
                checked={value === o.value}
                onChange={() => ctx.write(node.value, o.value)}
                aria-describedby={description ? `${id}-d` : undefined}
                className={clsx("mt-1 accent-accent", FOCUS)}
              />
              <label htmlFor={id} className="text-body text-ink">
                {o.label}
                {description && (
                  <span id={`${id}-d`} className="block text-caption text-muted">
                    {description}
                  </span>
                )}
              </label>
            </div>
          )
        })}
      </div>
    </fieldset>
  )
}

// --------------------------------------------------------------------------- MultiSelect

const stringList = (v: unknown, cap: number): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === "string").slice(0, cap) : []

export function MultiSelect({ node, ctx }: CoreComponentProps) {
  const name = useId()
  const opts = options(node.options)
  const selected = new Set(stringList(ctx.read(node.value), 100))
  const maxSelected = typeof node.maxSelected === "number" ? node.maxSelected : opts.length
  const full = selected.size >= maxSelected
  const toggle = (v: string) => {
    const next = new Set(selected)
    if (next.has(v)) next.delete(v)
    else if (!full) next.add(v)
    // Option order, so the written array is stable.
    ctx.write(node.value, opts.map((o) => o.value).filter((x) => next.has(x)))
  }
  return (
    <fieldset className="flex flex-col gap-1.5" data-a2ui="MultiSelect">
      <legend className={clsx(LABEL, "mb-1")}>
        {ctx.str(node.label)}
        {node.maxSelected !== undefined && <span className="ml-1 text-faint">(up to {maxSelected})</span>}
      </legend>
      <div className="flex max-h-60 flex-col gap-1.5 overflow-y-auto">
        {opts.map((o, i) => {
          const id = `${name}-${i}`
          const on = selected.has(o.value)
          return (
            <div key={i} className="flex items-center gap-2">
              <input
                id={id}
                type="checkbox"
                checked={on}
                disabled={!on && full}
                onChange={() => toggle(o.value)}
                className={clsx("accent-accent", FOCUS)}
              />
              <label htmlFor={id} className={clsx("text-body", !on && full ? "text-muted" : "text-ink")}>
                {o.label}
              </label>
            </div>
          )
        })}
      </div>
    </fieldset>
  )
}

// --------------------------------------------------------------------------- TagInput

export function TagInput({ node, ctx }: CoreComponentProps) {
  const id = useId()
  const [draft, setDraft] = useState("")
  const maxTags = typeof node.maxTags === "number" ? node.maxTags : 20
  const maxLen = typeof node.maxTagLength === "number" ? node.maxTagLength : 40
  const tags = stringList(ctx.read(node.value), maxTags)
  const suggestions = stringList(node.suggestions, 50)
  const label = ctx.str(node.label)
  const add = (raw: string) => {
    const tag = raw.trim().slice(0, maxLen)
    setDraft("")
    if (!tag || tags.includes(tag) || tags.length >= maxTags) return
    ctx.write(node.value, [...tags, tag])
  }
  const remove = (i: number) => ctx.write(node.value, tags.filter((_, j) => j !== i))
  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter" || e.key === ",") {
      e.preventDefault()
      add(draft)
    } else if (e.key === "Backspace" && !draft && tags.length) {
      remove(tags.length - 1)
    }
  }
  return (
    <div className="flex flex-col gap-1" data-a2ui="TagInput">
      <label htmlFor={id} className={LABEL}>
        {label}
      </label>
      <div className={clsx(FIELD, "flex flex-wrap items-center gap-1.5 focus-within:ring-2 focus-within:ring-accent")}>
        {tags.length > 0 && (
          <ul className="contents" aria-label={`${label} tags`}>
            {tags.map((t, i) => (
              <li key={t} className="inline-flex items-center gap-1 rounded-pill bg-ink/[0.08] py-0.5 pl-2 pr-1 text-caption text-ink">
                {t}
                <button
                  type="button"
                  aria-label={`Remove ${t}`}
                  onClick={() => remove(i)}
                  className={clsx("rounded-full p-0.5 text-muted hover:text-ink", FOCUS)}
                >
                  <X aria-hidden="true" className="h-3 w-3" />
                </button>
              </li>
            ))}
          </ul>
        )}
        <input
          id={id}
          type="text"
          value={draft}
          maxLength={maxLen}
          autoComplete="off"
          list={suggestions.length ? `${id}-s` : undefined}
          placeholder={tags.length >= maxTags ? undefined : txt(node.placeholder, 200) || "Add a tag…"}
          disabled={tags.length >= maxTags}
          onChange={(e) => {
            const v = e.target.value
            if (v.endsWith(",")) add(v.slice(0, -1))
            else setDraft(v)
          }}
          onKeyDown={onKeyDown}
          onBlur={() => draft && add(draft)}
          className="min-w-24 flex-1 bg-transparent text-body text-ink outline-none placeholder:text-faint"
        />
        {suggestions.length > 0 && (
          <datalist id={`${id}-s`}>
            {suggestions.map((s) => (
              <option key={s} value={s} />
            ))}
          </datalist>
        )}
      </div>
      <p className="text-xs text-faint">
        {tags.length}/{maxTags} · Enter or comma to add
      </p>
    </div>
  )
}

// --------------------------------------------------------------------------- FileDropzone

/** Extensions per attachment kind (mirrors backend core/os/attachments.py ALLOWED_TYPES). */
const KIND_EXTENSIONS: Record<string, string[]> = {
  dataset: ["csv", "tsv", "json"],
  file: ["txt", "md", "pdf"],
  image: ["png", "jpg", "jpeg", "gif", "webp"],
  audio: ["mp3", "wav", "webm", "ogg", "m4a"],
}
const KINDS = ["file", "image", "audio", "dataset", "url"]

function asAttachment(v: unknown): AttachmentRef | null {
  if (typeof v !== "object" || v === null) return null
  const o = v as Record<string, unknown>
  if (typeof o.id !== "string" || typeof o.name !== "string") return null
  return {
    id: o.id,
    name: o.name.slice(0, 255),
    mime_type: typeof o.mime_type === "string" ? o.mime_type : "",
    size_bytes: typeof o.size_bytes === "number" ? o.size_bytes : 0,
    kind: (KINDS.includes(String(o.kind)) ? o.kind : "file") as AttachmentRef["kind"],
  }
}

function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`
  if (n < 1024 * 1024) return `${formatNumber(Math.round(n / 102.4) / 10)} KB`
  return `${formatNumber(Math.round(n / (1024 * 102.4)) / 10)} MB`
}

const defaultUpload = async (file: File): Promise<AttachmentRef> => {
  // Loaded on first use: the shell's backend (live API or demo fake) imports genui itself.
  const { osBackend } = await import("../../shell/adapters")
  return osBackend.uploadAttachment(file)
}

export function FileDropzone({ node, ctx }: CoreComponentProps) {
  const id = useId()
  const { uploadAttachment } = useGenUI()
  const upload = uploadAttachment ?? defaultUpload
  const inputRef = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(0)
  const [over, setOver] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const maxFiles = typeof node.maxFiles === "number" ? node.maxFiles : 5
  const kinds = stringList(node.accept, 4).filter((k) => k in KIND_EXTENSIONS)
  const exts = (kinds.length ? kinds : Object.keys(KIND_EXTENSIONS)).flatMap((k) => KIND_EXTENSIONS[k])
  const files = (Array.isArray(ctx.read(node.value)) ? (ctx.read(node.value) as unknown[]) : [])
    .map(asAttachment)
    .filter((a): a is AttachmentRef => a !== null)
    .slice(0, maxFiles)
  // Latest list across concurrent uploads (each write starts from it).
  const latest = useRef(files)
  latest.current = files
  const label = ctx.str(node.label)
  const description = txt(node.description)

  const handle = async (list: FileList | null) => {
    if (!list?.length) return
    setError(null)
    const picked = Array.from(list)
    const room = maxFiles - latest.current.length
    if (picked.length > room) setError(`You can attach up to ${maxFiles} file${maxFiles > 1 ? "s" : ""}.`)
    for (const file of picked.slice(0, Math.max(0, room))) {
      const ext = file.name.split(".").pop()?.toLowerCase() ?? ""
      if (!exts.includes(ext)) {
        setError(`${file.name}: this file type isn't accepted here.`)
        continue
      }
      setBusy((b) => b + 1)
      try {
        const ref = asAttachment(await upload(file))
        if (ref) {
          latest.current = [...latest.current, ref].slice(0, maxFiles)
          ctx.write(node.value, latest.current)
        }
      } catch {
        setError(`${file.name} couldn't be uploaded. Try again.`)
      } finally {
        setBusy((b) => b - 1)
      }
    }
    if (inputRef.current) inputRef.current.value = ""
  }

  const onDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault()
    setOver(false)
    void handle(e.dataTransfer.files)
  }

  return (
    <div className="flex flex-col gap-1.5" data-a2ui="FileDropzone">
      <label htmlFor={id} className={LABEL}>
        {label}
      </label>
      <div
        onDragOver={(e) => {
          e.preventDefault()
          setOver(true)
        }}
        onDragLeave={() => setOver(false)}
        onDrop={onDrop}
        className={clsx(
          "flex flex-col items-center gap-2 rounded-xl border border-dashed px-4 py-6 text-center transition-colors",
          over ? "border-accent bg-accent/10" : "border-border bg-panel-alt"
        )}
      >
        <Upload aria-hidden="true" className="h-5 w-5 text-faint" />
        <p className="text-caption text-muted">Drop files here or</p>
        <input
          ref={inputRef}
          id={id}
          type="file"
          multiple={maxFiles > 1}
          accept={exts.map((e) => `.${e}`).join(",")}
          aria-describedby={`${id}-hint`}
          disabled={files.length >= maxFiles}
          onChange={(e) => void handle(e.target.files)}
          className={clsx(
            "max-w-full text-caption text-muted file:mr-2 file:rounded-pill file:border-0 file:bg-ink file:px-3 file:py-1 file:text-xs file:font-medium file:text-on-ink",
            FOCUS
          )}
        />
        <p id={`${id}-hint`} className="text-xs text-faint">
          {description ? `${description} · ` : ""}
          {exts.map((e) => e.toUpperCase()).join(", ")} · up to {maxFiles}
        </p>
      </div>
      <p role="status" className="sr-only">
        {busy > 0 ? "Uploading…" : `${files.length} file${files.length === 1 ? "" : "s"} attached`}
      </p>
      {busy > 0 && (
        <p aria-hidden="true" className="text-xs text-muted">
          Uploading…
        </p>
      )}
      {error && (
        <p role="alert" className="text-xs text-error">
          {error}
        </p>
      )}
      {files.length > 0 && (
        <ul className="flex flex-col gap-1" aria-label="Attached files">
          {files.map((f, i) => (
            <li key={f.id} className="flex items-center justify-between gap-2 rounded-lg border border-border px-3 py-1.5">
              <span className="min-w-0 truncate text-caption text-ink">{f.name}</span>
              <span className="flex shrink-0 items-center gap-2">
                <span className="font-mono text-xs text-muted">{formatBytes(f.size_bytes)}</span>
                <button
                  type="button"
                  aria-label={`Remove ${f.name}`}
                  onClick={() => ctx.write(node.value, files.filter((_, j) => j !== i))}
                  className={clsx("rounded-full p-0.5 text-muted hover:text-ink", FOCUS)}
                >
                  <X aria-hidden="true" className="h-3.5 w-3.5" />
                </button>
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

// --------------------------------------------------------------------------- Rating

export function Rating({ node, ctx }: CoreComponentProps) {
  const name = useId()
  const max = typeof node.max === "number" ? Math.min(10, Math.max(3, Math.round(node.max))) : 5
  const raw = ctx.read(node.value)
  const value = typeof raw === "number" && Number.isFinite(raw) ? Math.min(max, Math.max(0, Math.round(raw))) : 0
  const label = ctx.str(node.label)
  if (node.readOnly === true) {
    return (
      <div className="flex flex-col gap-1" data-a2ui="Rating">
        <span className={LABEL}>{label}</span>
        <div role="img" aria-label={`${value} out of ${max}`} className="flex gap-0.5">
          {Array.from({ length: max }, (_, i) => (
            <Star key={i} aria-hidden="true" className={clsx("h-4 w-4", i < value ? "fill-accent text-accent" : "text-faint")} />
          ))}
        </div>
      </div>
    )
  }
  return (
    <fieldset className="flex flex-col gap-1" data-a2ui="Rating">
      <legend className={LABEL}>{label}</legend>
      <div className="flex gap-0.5">
        {Array.from({ length: max }, (_, i) => {
          const n = i + 1
          const id = `${name}-${n}`
          return (
            <span key={n} className="relative">
              <input
                id={id}
                type="radio"
                name={name}
                value={n}
                checked={value === n}
                onChange={() => ctx.write(node.value, n)}
                className="peer sr-only"
              />
              <label
                htmlFor={id}
                className="block cursor-pointer rounded-sm peer-focus-visible:ring-2 peer-focus-visible:ring-accent"
              >
                <Star aria-hidden="true" className={clsx("h-5 w-5", n <= value ? "fill-accent text-accent" : "text-faint")} />
                <span className="sr-only">
                  {n} star{n > 1 ? "s" : ""}
                </span>
              </label>
            </span>
          )
        })}
      </div>
    </fieldset>
  )
}
