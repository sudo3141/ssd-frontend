// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '../../services/api-client'
import WorkspaceAuthOverlay from './WorkspaceAuthOverlay'

const login = vi.fn()
const register = vi.fn()

vi.mock('../../auth/AuthProvider', () => ({
  useAuth: () => ({ login, register }),
}))

const user = {
  id: '00000000-0000-0000-0000-000000000001',
  email: 'ana@example.com',
  displayName: 'Ana',
  avatarUrl: null,
  roles: [],
}

beforeEach(() => {
  login.mockReset()
  register.mockReset()
})

afterEach(() => {
  cleanup()
})

function renderOverlay(overrides: Partial<Parameters<typeof WorkspaceAuthOverlay>[0]> = {}) {
  return render(
    <WorkspaceAuthOverlay
      infoOpen={true}
      activeTab="login"
      onCloseInfo={vi.fn()}
      onOpenInfo={vi.fn()}
      onChangeTab={vi.fn()}
      {...overrides}
    />,
  )
}

describe('WorkspaceAuthOverlay', () => {
  it('renders context panel and triggers close callback', () => {
    const onCloseInfo = vi.fn()
    renderOverlay({ onCloseInfo })

    expect(screen.queryByText('Session Context')).not.toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Hide context panel' }))
    expect(onCloseInfo).toHaveBeenCalledTimes(1)
  })

  it('shows help button when context panel is hidden', () => {
    const onOpenInfo = vi.fn()
    renderOverlay({ infoOpen: false, onOpenInfo })

    expect(screen.queryByRole('button', { name: 'Hide context panel' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Show context panel' }))
    expect(onOpenInfo).toHaveBeenCalledTimes(1)
  })

  it('switches tabs and shows the display name field only when registering', () => {
    const onChangeTab = vi.fn()
    renderOverlay({ activeTab: 'register', onChangeTab })

    expect(screen.queryByLabelText('Display name')).not.toBeNull()
    fireEvent.click(screen.getByRole('button', { name: /^Log in$/ }))
    expect(onChangeTab).toHaveBeenCalledWith('login')
  })

  it('logs in with the entered credentials', async () => {
    login.mockResolvedValue(user)
    const onAuthenticated = vi.fn()
    renderOverlay({ onAuthenticated })

    fireEvent.change(screen.getByLabelText('Email'), { target: { value: ' ana@example.com ' } })
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'Secret123' } })
    fireEvent.submit(screen.getByLabelText('Password').closest('form')!)

    await waitFor(() => expect(onAuthenticated).toHaveBeenCalledWith(user))
    expect(login).toHaveBeenCalledWith({ email: 'ana@example.com', password: 'Secret123' })
  })

  it('shows field errors from a ProblemDetails response', async () => {
    register.mockRejectedValue(
      new ApiError(409, {
        status: 409,
        detail: 'An account with this email already exists.',
        errors: { email: ['An account with this email already exists.'] },
      }),
    )
    renderOverlay({ activeTab: 'register' })

    fireEvent.change(screen.getByLabelText('Display name'), { target: { value: 'Ana' } })
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'ana@example.com' } })
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'Secret123' } })
    fireEvent.click(screen.getByRole('button', { name: 'Create account' }))

    await waitFor(() =>
      expect(screen.queryByText('An account with this email already exists.')).not.toBeNull(),
    )
    expect(screen.getByRole('alert').textContent).toContain('Please fix the highlighted fields.')
  })

  it('shows the server message for failed logins', async () => {
    login.mockRejectedValue(new ApiError(401, { status: 401, detail: 'Invalid email or password.' }))
    renderOverlay()

    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'ana@example.com' } })
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'wrong' } })
    fireEvent.submit(screen.getByLabelText('Password').closest('form')!)

    await waitFor(() =>
      expect(screen.getByRole('alert').textContent).toContain('Invalid email or password.'),
    )
  })
})
