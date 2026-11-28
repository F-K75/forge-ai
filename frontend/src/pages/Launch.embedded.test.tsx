import { afterEach, describe, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom"

vi.mock("../lib/env", () => ({ LIVE_MODE: true, IS_PUBLIC_DEMO: false, PUBLIC_DEMO_APP_URL: "", OS_SHELL_ENABLED: true }))
vi.mock("../components/three/ForgeScene3D", () => ({ ForgeScene3D: () => null }))

import Launch from "./Launch"

afterEach(cleanup)

function Where() {
  const loc = useLocation()
  return <p data-testid="where">{loc.pathname + loc.search}</p>
}

function renderLaunch(embedded: boolean) {
  return render(
    <MemoryRouter initialEntries={["/launch"]}>
      <Routes>
        <Route path="/launch" element={<Launch embedded={embedded} />} />
        <Route path="*" element={<Where />} />
      </Routes>
    </MemoryRouter>,
  )
}

// QA: "Build me a site for my bakery" opened New build with the public
// marketing nav (Sign in, Overview…) inside the window, and submitting went
// to the mock-only /build/demo-project in live mode.
describe("Launch (build.new)", () => {
  it("drops the public navigation bar inside a window", () => {
    renderLaunch(true)
    expect(screen.queryByRole("navigation", { name: "Primary navigation" })).toBeNull()
    expect(screen.queryByRole("link", { name: "Sign in" })).toBeNull()
  })

  it("keeps it on the full page", () => {
    renderLaunch(false)
    expect(screen.getByRole("navigation", { name: "Primary navigation" })).toBeInTheDocument()
  })

  it("starts a real project from the prompt in live mode", () => {
    renderLaunch(true)
    fireEvent.change(screen.getByPlaceholderText(/Describe your application requirement/), { target: { value: "A bakery site" } })
    fireEvent.submit(screen.getByPlaceholderText(/Describe your application requirement/).closest("form")!)
    expect(screen.getByTestId("where")).toHaveTextContent("/p/new/workspace?prompt=A%20bakery%20site")
  })
})
