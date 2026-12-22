import { realtimeFrames } from 'shared'

// RT-001/002/003: a single shared WebSocket to the server. Views subscribe
// to channels and receive events; the socket auto-reconnects. The Admin and
// a package's page each make one (#1672).

export interface RealtimeEvent {
  channel: string
  event: string
  payload?: unknown
}

export type RealtimeHandler = (e: RealtimeEvent) => void

export class RealtimeClient {
  /** `signedIn`: whether a socket is worth opening, and reopening once it drops. */
  constructor(private readonly signedIn: () => boolean) {}

  private socket: WebSocket | null = null
  private handlers = new Set<RealtimeHandler>()
  // Channel -> how many live subscriptions want it. A channel leaves when its
  // last subscriber does, so a long-lived page re-sends only what it still
  // watches on reconnect, not every row it ever opened.
  private channels = new Map<string, number>()
  // Channels the server has acknowledged registering. `channels` is what we
  // have *asked* for; this is what is actually live.
  private live = new Set<string>()
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null

  // #224: mirror the live set onto the document element so it is observable
  // from outside the bundle. Nothing in the UI reads it — it exists so a
  // test can wait for "B is really subscribed" instead of sleeping a second
  // and hoping. Written as JSON because channel names contain both ':' and
  // spaces (`list:Sales Order`), so no separator is safe.
  private mirrorLiveChannels() {
    document.documentElement.dataset.realtimeChannels = JSON.stringify([...this.live])
  }

  private connect() {
    if (!this.signedIn()) return
    const proto = location.protocol === 'https:' ? 'wss' : 'ws'
    // #173: no token in the URL — the handshake is same-origin, so the
    // HttpOnly `sid` cookie rides along and is what the server authenticates.
    const socket = new WebSocket(`${proto}://${location.host}/ws`)
    this.socket = socket
    socket.onopen = () => {
      this.send('subscribe', [...this.channels.keys()])
    }
    socket.onmessage = (ev) => {
      try {
        const msg = JSON.parse(ev.data) as RealtimeEvent
        if (msg.channel === 'system' && msg.event === 'subscribed') {
          for (const ch of (msg.payload as { channels?: string[] } | undefined)?.channels ?? [])
            this.live.add(ch)
          this.mirrorLiveChannels()
        }
        for (const h of this.handlers) h(msg)
      } catch {
        // ignore malformed frames
      }
    }
    socket.onclose = () => {
      this.socket = null
      // Nothing is live across a dropped socket; the channels are re-sent on
      // reconnect and re-acked from scratch.
      this.live.clear()
      this.mirrorLiveChannels()
      // Reconnect while still signed in.
      if (this.signedIn() && !this.reconnectTimer)
        this.reconnectTimer = setTimeout(() => {
          this.reconnectTimer = null
          this.connect()
        }, 1000)
    }
    socket.onerror = () => socket.close()
  }

  private ensure() {
    if (!this.socket || this.socket.readyState > 1) this.connect()
  }

  // Frames stay under the server's size limit however many channels there
  // are: one oversized frame is refused, and a refused re-subscribe would be
  // retried identically on every reconnect (#444 review).
  private send(op: 'subscribe' | 'unsubscribe', channels: string[]) {
    const socket = this.socket
    if (!channels.length || socket?.readyState !== WebSocket.OPEN) return
    for (const frame of realtimeFrames(op, channels)) socket.send(frame)
  }

  subscribe(channels: string[], handler: RealtimeHandler): () => void {
    this.handlers.add(handler)
    const mine = [...new Set(channels)]
    const added: string[] = []
    for (const ch of mine) {
      const count = this.channels.get(ch) ?? 0
      this.channels.set(ch, count + 1)
      if (count === 0) added.push(ch)
    }
    // Watching nothing needs no connection.
    if (mine.length) this.ensure()
    this.send('subscribe', added)
    let active = true
    return () => {
      if (!active) return
      active = false
      this.handlers.delete(handler)
      const removed: string[] = []
      for (const ch of mine) {
        const count = (this.channels.get(ch) ?? 1) - 1
        if (count > 0) this.channels.set(ch, count)
        else {
          this.channels.delete(ch)
          this.live.delete(ch)
          removed.push(ch)
        }
      }
      if (removed.length) {
        this.mirrorLiveChannels()
        this.send('unsubscribe', removed)
      }
    }
  }
}
