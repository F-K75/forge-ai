import { afterEach, beforeAll, describe, expect, it } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { axe } from 'vitest-axe'
import { toast } from 'react-hot-toast'
import { AppToaster } from './AppToaster'

declare module 'vitest' {
  interface Assertion<T> {
    toHaveNoViolations(): void
  }
}

beforeAll(() => {
  // jsdom has no matchMedia; react-hot-toast asks it for reduced motion.
  window.matchMedia ??= ((query: string) =>
    ({ matches: false, media: query, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, onchange: null, dispatchEvent: () => false }) as MediaQueryList)
})

afterEach(() => {
  act(() => toast.remove())
  cleanup()
})

describe('AppToaster', () => {
  it('announces success politely and errors assertively, without taking focus', async () => {
    const { container } = render(
      <>
        <button type="button">Save</button>
        <AppToaster />
      </>,
    )
    const save = screen.getByRole('button', { name: 'Save' })
    save.focus()
    act(() => {
      toast.success('Saved')
      toast.error('Could not save')
    })
    const status = (await screen.findAllByRole('status')).find((el) => el.textContent?.includes('Saved'))!
    expect(status).toBeTruthy()
    expect(status).toHaveAttribute('aria-live', 'polite')
    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('Could not save')
    expect(alert).toHaveAttribute('aria-live', 'assertive')
    expect(document.activeElement).toBe(save)
    expect(await axe(container)).toHaveNoViolations()
  })

  it('every finished toast has a Dismiss button that works from the keyboard', async () => {
    render(<AppToaster />)
    act(() => {
      toast.success('Plan changed')
    })
    const dismiss = await screen.findByRole('button', { name: 'Dismiss notification' })
    dismiss.focus()
    fireEvent.keyDown(dismiss, { key: 'Escape' })
    await waitFor(() => expect(screen.queryByText('Plan changed')).toBeNull(), { timeout: 3000 })
  })

  it('a pending loading toast has no Dismiss button', async () => {
    render(<AppToaster />)
    act(() => {
      toast.loading('Opening portal')
    })
    await screen.findByText('Opening portal')
    expect(screen.queryByRole('button', { name: 'Dismiss notification' })).toBeNull()
  })
})
