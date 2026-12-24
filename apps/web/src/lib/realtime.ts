import { useEffect, useRef } from 'react'
import { RealtimeClient as KitRealtimeClient, type RealtimeEvent } from '@featherbase/ui-kit/realtime'
import { getToken } from './api'

// The Admin's socket: open while someone is signed in. getToken() is only the "am I signed in?" gate; the HttpOnly
// `sid` cookie is what the server authenticates.
export class RealtimeClient extends KitRealtimeClient {
  constructor() {
    super(() => !!getToken())
  }
}

const realtime = new RealtimeClient()

/** #1672: the Admin's socket, for the kit's live reads (lib/api.ts hands it to the kit). */
export const listen = (channels: string[], heard: (e: RealtimeEvent) => void): (() => void) => realtime.subscribe(channels, heard)

// Subscribe to realtime channels for the lifetime of a component. The
// latest handler is always invoked (kept in a ref to dodge stale closures).
export function useRealtime(channels: string[], handler: (e: RealtimeEvent) => void): void {
  const key = channels.join('|')
  const ref = useRef(handler)
  ref.current = handler
  useEffect(() => {
    const unsub = realtime.subscribe(channels, (e) => ref.current(e))
    return unsub
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])
}
