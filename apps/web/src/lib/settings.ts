import { useQuery } from '@tanstack/react-query'
import { DISPLAY_DEFAULTS } from 'shared'
import { api } from './api'
import type { DisplaySettings } from '@featherbase/ui-kit'

// SET-004: global display settings drive how Date and Currency/Float values
// render across every list and form. Fetched once and cached; the Admin reads
// it through useSettings().

export type Settings = DisplaySettings

// The same defaults /api/settings falls back to (packages/shared display-settings).
export const DEFAULT_SETTINGS: Settings = { ...DISPLAY_DEFAULTS }

export function useSettings() {
  const q = useQuery({
    queryKey: ['settings'],
    queryFn: () => api.get<Settings>('/api/settings'),
    staleTime: 30_000,
  })
  return q.data ?? DEFAULT_SETTINGS
}

export { formatCurrency, formatDate, formatDateTime, formatNumber, formatValue } from '@featherbase/ui-kit'
