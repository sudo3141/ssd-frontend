import UserInfo from '../auth/UserInfo'

interface ProfileButtonProps {
  compact?: boolean
  onLogout?: () => void
}

export default function ProfileButton({ compact, onLogout }: ProfileButtonProps) {
  return <UserInfo compact={compact} onLogout={onLogout} />
}
