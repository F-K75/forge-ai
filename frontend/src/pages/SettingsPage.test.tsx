import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { axe } from 'vitest-axe';
import SettingsPage from './SettingsPage';

declare module 'vitest' {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars -- must match vitest's own declaration
  interface Assertion<T> {
    toHaveNoViolations(): void
  }
}

// Mock authStore
vi.mock('../store/authStore', () => ({
  useAuthStore: (selector?: any) => {
    const state = {
      user: {
        id: 'usr_test_123',
        email: 'alex@forge.local',
        name: 'Alex Developer',
        avatar_url: 'https://api.dicebear.com/7.x/bottts/svg?seed=alex',
        role: 'admin',
        credits: 2450,
        mfa_enabled: false,
      },
      fetchMe: vi.fn(),
      setUser: vi.fn(),
    };
    return typeof selector === 'function' ? selector(state) : state;
  },
}));

// Mock toast
vi.mock('react-hot-toast', () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
  },
}));

describe('SettingsPage Redesign', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    cleanup();
  });

  it('renders settings navigation and default profile tab', () => {
    render(
      <MemoryRouter initialEntries={['/settings#profile']}>
        <SettingsPage />
      </MemoryRouter>
    );

    expect(screen.getByRole('heading', { level: 1, name: 'Settings' })).toBeInTheDocument();
    expect(screen.getAllByRole('tab', { name: /Profile/i }).length).toBeGreaterThan(0);
    expect(screen.getAllByRole('tab', { name: /AI Models/i }).length).toBeGreaterThan(0);
    expect(screen.getAllByRole('tab', { name: /API Keys/i }).length).toBeGreaterThan(0);
    expect(screen.getAllByRole('tab', { name: /Security/i }).length).toBeGreaterThan(0);
  });

  it('switches tabs upon clicking navigation buttons', async () => {
    render(
      <MemoryRouter initialEntries={['/settings#profile']}>
        <SettingsPage />
      </MemoryRouter>
    );

    // Switch to API Keys tab
    const apiKeysNavBtns = screen.getAllByRole('tab', { name: /Developer API Keys/i });
    fireEvent.click(apiKeysNavBtns[0]);

    await waitFor(() => {
      expect(screen.getByText(/Generate New Key/i)).toBeInTheDocument();
    });
  });

  it('filters navigation tabs based on search input', () => {
    render(
      <MemoryRouter initialEntries={['/settings']}>
        <SettingsPage />
      </MemoryRouter>
    );

    const searchInputs = screen.getAllByPlaceholderText(/Quick search settings/i);
    fireEvent.change(searchInputs[0], { target: { value: 'webhook' } });

    // Integrations should remain, Appearance should be filtered out
    expect(screen.getAllByRole('tab', { name: /Integrations/i }).length).toBeGreaterThan(0);
    expect(screen.queryByRole('tab', { name: /Appearance/i })).not.toBeInTheDocument();
  });

  it('settings tabs are a WAI-ARIA tablist: one tab stop, arrow keys select, no axe violations', async () => {
    const { container } = render(
      <MemoryRouter initialEntries={['/settings#profile']}>
        <SettingsPage />
      </MemoryRouter>
    );
    const tablist = screen.getByRole('tablist', { name: 'Settings sections' });
    const tabs = screen.getAllByRole('tab');
    expect(tabs.filter((t) => t.tabIndex === 0)).toHaveLength(1);
    expect(tabs[0]).toHaveAttribute('aria-selected', 'true');
    tabs[0].focus();
    fireEvent.keyDown(tablist, { key: 'ArrowRight' });
    await waitFor(() => expect(screen.getAllByRole('tab')[1]).toHaveAttribute('aria-selected', 'true'));
    expect(document.activeElement).toBe(screen.getAllByRole('tab')[1]);
    fireEvent.keyDown(tablist, { key: 'End' });
    const all = screen.getAllByRole('tab');
    await waitFor(() => expect(all[all.length - 1]).toHaveAttribute('aria-selected', 'true'));
    expect(screen.getByRole('tabpanel')).toBeInTheDocument();
    expect(await axe(container, { rules: { 'color-contrast': { enabled: false } } })).toHaveNoViolations();
  });

  it('navigates to security tab and displays session and MFA sections', async () => {
    render(
      <MemoryRouter initialEntries={['/settings#security']}>
        <SettingsPage />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText(/Two-Factor Authentication/i)).toBeInTheDocument();
    });
  });
});
