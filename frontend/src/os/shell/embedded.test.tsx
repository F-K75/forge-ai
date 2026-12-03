import { afterEach, describe, expect, it } from "vitest"
import { cleanup, render, screen } from "@testing-library/react"
import { MemoryRouter, Route } from "react-router-dom"
import { SuiWindowFrame } from "../../components/pm/SuiWindowFrame"
import { useIsEmbedded } from "../capabilities/embedding"
import { LegacyRouteWindow } from "./LegacyRouteWindow"
import { LegacyRoutesProvider } from "./osRoutes"
import { MessageText } from "./MessageText"

afterEach(cleanup)

function Probe() {
  return <p>{useIsEmbedded() ? "embedded" : "page"}</p>
}

// QA: legacy pages in OS windows still rendered full-page chrome.
describe("embedded pages", () => {
  it("SuiWindowFrame keeps its page card and header on a full page", () => {
    render(<SuiWindowFrame title="Forge Workspaces 2026" tagText="Production Software">body</SuiWindowFrame>)
    expect(screen.getByRole("heading", { name: "Forge Workspaces 2026" })).toBeInTheDocument()
    expect(document.querySelector(".min-h-\\[640px\\]")).not.toBeNull()
  })

  it("SuiWindowFrame drops the header, card and 640px minimum inside a window", async () => {
    const { EmbeddedContext } = await import("../capabilities/embedding")
    render(
      <EmbeddedContext.Provider value={true}>
        <SuiWindowFrame title="Forge Workspaces 2026" tagText="Production Software" navItems={[{ id: "a", label: "All" }]}>
          body
        </SuiWindowFrame>
      </EmbeddedContext.Provider>,
    )
    expect(screen.queryByRole("heading", { name: "Forge Workspaces 2026" })).toBeNull()
    expect(document.querySelector(".min-h-\\[640px\\]")).toBeNull()
    expect(screen.getByRole("button", { name: "All" })).toBeInTheDocument()
    expect(screen.getByText("body")).toBeInTheDocument()
  })

  it("LegacyRouteWindow renders its page as embedded", async () => {
    const routes = <Route path="/probe" element={<Probe />} />
    render(
      <MemoryRouter initialEntries={["/os"]}>
        <LegacyRoutesProvider routes={routes}>
          <LegacyRouteWindow route="/probe" history={{ go: () => {}, push: () => {}, canBack: false, canForward: false }} />
        </LegacyRoutesProvider>
      </MemoryRouter>,
    )
    expect(await screen.findByText("embedded")).toBeInTheDocument()
  })
})

// QA S-7: markdown answers rendered as raw pre-wrapped text.
describe("MessageText", () => {
  it("renders markdown answers through the safe markdown path", () => {
    render(
      <MemoryRouter>
        <MessageText
          format="markdown"
          text={"# Title\n\nSome **bold** text and [docs](https://example.com/d).\n\n<img src=x onerror=alert(1)>\n\n[bad](javascript:alert(1))"}
        />
      </MemoryRouter>,
    )
    expect(screen.getByText("bold").tagName).toBe("STRONG")
    const link = screen.getByRole("link", { name: "docs" })
    expect(link).toHaveAttribute("href", "https://example.com/d")
    expect(link).toHaveAttribute("rel", "noopener noreferrer")
    expect(screen.queryByRole("link", { name: "bad" })).toBeNull()
    expect(document.querySelector("img")).toBeNull()
    expect(screen.queryByText(/\*\*bold\*\*/)).toBeNull()
  })

  it("keeps plain text verbatim", () => {
    render(<MessageText format="plain" text={"**not bold**\nline two"} />)
    expect(screen.getByText(/\*\*not bold\*\*/)).toHaveClass("whitespace-pre-wrap")
  })
})
