import type { User } from '@supabase/supabase-js'

export type Role = 'admin' | 'commissioner'

function hasRole(user: Pick<User, 'app_metadata'> | null, role: Role): boolean {
  const roles = (user?.app_metadata as { roles?: string[] } | undefined)?.roles
  return Array.isArray(roles) && roles.includes(role)
}

export function isCommissioner(user: Pick<User, 'app_metadata'> | null): boolean {
  return hasRole(user, 'commissioner')
}

// The `admin` role is what every league member's account carries (it gates /admin, and the poll
// and awards RLS policies check it), despite the name.
export function isAdmin(user: Pick<User, 'app_metadata'> | null): boolean {
  return hasRole(user, 'admin')
}
