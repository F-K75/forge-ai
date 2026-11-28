import { afterEach, describe, expect, it, vi } from "vitest"
import { renderHook, waitFor } from "@testing-library/react"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import type { ReactNode } from "react"

const { health } = vi.hoisted(() => ({ health: vi.fn().mockResolvedValue({ providers: [] }) }))

vi.mock("../lib/env", () => ({ LIVE_MODE: true, IS_PUBLIC_DEMO: false, PUBLIC_DEMO_APP_URL: "", OS_SHELL_ENABLED: true }))
vi.mock("../lib/api", () => ({
  llmApi: { health },
  projectsApi: { list: vi.fn().mockResolvedValue([{ id: "p1", name: "P" }]) },
}))
vi.mock("../lib/kernelApi", () => ({ kernelApi: { listRuns: vi.fn().mockResolvedValue({ runs: [] }) } }))
vi.mock("../lib/commandCenterApi", () => ({ commandCenterApi: { summary: vi.fn().mockRejectedValue(new Error("x")) } }))

import { useAuthStore } from "../store/authStore"
import { useFleetOverview } from "./useFleetOverview"

function wrapper({ children }: { children: ReactNode }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>
}

afterEach(() => health.mockClear())

// QA: every page with the fleet summary called the admin-only
// /api/llm/health for every user, logging a 403 each time.
describe("useFleetOverview gateway health", () => {
  it("does not call the admin-only health endpoint for non-admins", async () => {
    useAuthStore.setState({ user: { id: "u", email: "u@x.io", name: "U", is_admin: false } as never })
    const { result } = renderHook(() => useFleetOverview(), { wrapper })
    await waitFor(() => expect(result.current.data).toBeDefined())
    expect(health).not.toHaveBeenCalled()
  })

  it("calls it for admins", async () => {
    useAuthStore.setState({ user: { id: "a", email: "a@x.io", name: "A", is_admin: true } as never })
    const { result } = renderHook(() => useFleetOverview(), { wrapper })
    await waitFor(() => expect(result.current.data).toBeDefined())
    expect(health).toHaveBeenCalledTimes(1)
  })
})
