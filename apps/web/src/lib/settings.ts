import { useQuery } from '@tanstack/react-query'
import { api } from './api'
import { DEFAULT_SETTINGS, type DisplaySettings } from '@featherbase/ui-kit'

// SET-004: global display settings drive how Date and Currency/Float values
// render across every list and form. Fetched once and cached; the Admin reads
// it through useSettings().

/** The Admin's name for the kit's display settings. */
export type Settings = DisplaySettings

export function useSettings() {
  const q = useQuery({
    queryKey: ['settings'],
    queryFn: () => api.get<Settings>('/api/settings'),
    staleTime: 30_000,
  })
  return q.data ?? DEFAULT_SETTINGS
}
