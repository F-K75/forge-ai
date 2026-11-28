/**
 * An assistant message's text. `format: "markdown"` (text.completed from the
 * kernel) goes through the existing safe markdown renderer: React elements
 * only, raw HTML stays literal, and only http(s)/mailto/relative links become
 * anchors (external ones open with rel="noopener noreferrer"). Plain text keeps
 * its line breaks.
 */
import type { ReactNode } from "react"
import { SafeMarkdown } from "../../components/ui/SafeMarkdown"

export function MessageText({ text, format, children }: { text: string; format: "plain" | "markdown"; children?: ReactNode }) {
  if (format === "markdown") {
    return (
      <div className="min-w-0" data-format="markdown">
        <SafeMarkdown source={text} variant="message" links />
        {children}
      </div>
    )
  }
  return (
    <p className="whitespace-pre-wrap text-body text-ink" data-format="plain">
      {text}
      {children}
    </p>
  )
}
