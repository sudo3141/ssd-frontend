import * as signalR from '@microsoft/signalr'
import * as Y from 'yjs'
import {
  Awareness,
  applyAwarenessUpdate,
  encodeAwarenessUpdate,
  removeAwarenessStates,
} from 'y-protocols/awareness'
import { apiConfig } from './api-config'

// Client for the backend's SignalR RoomHub (/hubs/room). The protocol is described in
// ssd-backend/docs/realtime-protocol.md. One connection per client; it joins one room at a
// time and opens one Y.Doc per file that is being edited.

type TokenProvider = () => Promise<string | null>

// ---------------------------------------------------------------------------------------------
// Hub payloads
// ---------------------------------------------------------------------------------------------

export type RoomRole = 'viewer' | 'editor' | 'owner'

export interface Participant {
  connectionId: string
  userId: string
  displayName: string
  role: RoomRole
  activeFileId: string | null
}

interface JoinRoomResult {
  roomId: string
  role: RoomRole
  participants: Participant[]
}

interface OpenedDocument {
  fileId: string
  generation: number
  content: string
  /** base64 Yjs updates, oldest first */
  updates: string[]
  lastSeq: number
}

interface HubFileItem {
  id: string
  folderId: string | null
  name: string
  path: string
  language: string
  size: number
  updatedAt: string
}

interface HubFolderItem {
  id: string
  parentId: string | null
  name: string
  path: string
}

export interface RoomSettingsPayload {
  id: string
  name: string
  description: string | null
  visibility: 'private' | 'public'
}

// ---------------------------------------------------------------------------------------------
// UI-facing payloads
// ---------------------------------------------------------------------------------------------

export interface CollabDocTimelineEntry {
  sequence: number
  kind: 'snapshot' | 'update'
  createdAt: string
}

export interface CollabDocRewindEdge {
  appliedSequence: number
  targetSequence: number
  previousHeadSequence: number
  createdAt: string
}

export interface CollabDocTimelineResponse {
  projectId: string
  fileId: string
  headSequence: number
  entries: CollabDocTimelineEntry[]
  rewindEdges: CollabDocRewindEdge[]
}

export interface CollabDocRewindResult {
  projectId: string
  fileId: string
  previousHeadSequence: number
  targetSequence: number
  appliedSequence: number
}

export interface CollabDocSnapshotPreview {
  projectId: string
  fileId: string
  sequence: number
  content: string
  headSequence: number
}

export interface CollabFileCreatedPayload {
  id: string
  projectId: string
  path: string
  createdAt: string
  updatedAt: string
}

export interface CollabFileUpdatedPayload {
  id: string
  projectId: string
  path: string
  createdAt: string
  updatedAt: string
}

export interface CollabFileDeletedPayload {
  id: string
  projectId: string
  path: string
  deletedAt: string
}

export interface CollabDocDirtyStatePayload {
  projectId: string
  fileId: string
  isDirty: boolean
  updatedAt: string
}

export interface CollabCursorPosition {
  lineNumber: number
  column: number
  selectionStartLineNumber?: number
  selectionStartColumn?: number
  selectionEndLineNumber?: number
  selectionEndColumn?: number
}

export interface CollabDocCursorPayload extends CollabCursorPosition {
  projectId: string
  fileId: string
  /** The other client's hub connection id. */
  socketId: string
  /** The other client's user id. */
  subject: string
  displayName?: string
  updatedAt: string
  cleared?: boolean
}

export interface CollabProjectActivityPayload {
  projectId: string
  fileId: string | null
  socketId: string
  subject: string
  updatedAt: string
  cleared?: boolean
}

export type WatchProjectCallbacks = {
  onFileCreated?: (payload: CollabFileCreatedPayload) => void
  onFileUpdated?: (payload: CollabFileUpdatedPayload) => void
  onFileDeleted?: (payload: CollabFileDeletedPayload) => void
  /** A folder was created, renamed, moved or deleted (paths of files inside may have changed). */
  onFoldersChanged?: () => void
  onDirtyStateChanged?: (payload: CollabDocDirtyStatePayload) => void
  onDocCursorChanged?: (payload: CollabDocCursorPayload) => void
  onProjectActivityChanged?: (payload: CollabProjectActivityPayload) => void
  onPresenceChanged?: (participants: Participant[]) => void
  onRoomUpdated?: (settings: RoomSettingsPayload) => void
  onRoomDeleted?: (projectId: string) => void
}

export interface CollabTerminalDescriptor {
  ownerSubject: string
  activeControllerSubject: string
  pendingRequestCount: number
}

export interface CollabTerminalListPayload {
  projectId: string
  terminals: CollabTerminalDescriptor[]
}

export interface CollabTerminalStatePayload {
  projectId: string
  ownerSubject: string
  activeControllerSubject: string
  isSessionOpen: boolean
  pendingRequests: Array<{
    requesterSubject: string
    requestedAt: string
  }>
}

export interface CollabTerminalOutputPayload {
  projectId: string
  ownerSubject: string
  stream: 'stdout' | 'stderr' | 'system'
  chunk: string
  timestamp: string
}

export interface CollabTerminalAccessRequestedPayload {
  projectId: string
  ownerSubject: string
  requesterSubject: string
  requestedAt: string
}

export interface CollabTerminalAccessDecisionPayload {
  projectId: string
  ownerSubject: string
  requesterSubject: string
  status: 'approved' | 'rejected' | 'revoked'
}

export type WatchTerminalCallbacks = {
  onTerminalList?: (payload: CollabTerminalListPayload) => void
  onTerminalState?: (payload: CollabTerminalStatePayload) => void
  onTerminalOutput?: (payload: CollabTerminalOutputPayload) => void
  onTerminalAccessRequested?: (payload: CollabTerminalAccessRequestedPayload) => void
  onTerminalAccessDecision?: (payload: CollabTerminalAccessDecisionPayload) => void
  onError?: (message: string) => void
}

export interface CollabDocSession {
  doc: Y.Doc
  destroy: () => void
}

export interface JoinDocumentOptions {
  /**
   * The document was replaced (REST save, restore) or our generation went stale: the session is
   * dead, destroy it and join the file again.
   */
  onReset?: () => void
}

export interface CollabStatus {
  state: 'idle' | 'connecting' | 'synced' | 'disconnected' | 'error'
  message?: string
  role?: RoomRole | null
}

interface CollabClientOptions {
  getToken: TokenProvider
  onStatus?: (status: CollabStatus) => void
}

// ---------------------------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------------------------

export function toBase64(bytes: Uint8Array): string {
  let binary = ''
  const chunk = 0x8000
  for (let index = 0; index < bytes.length; index += chunk) {
    binary += String.fromCharCode(...bytes.subarray(index, index + chunk))
  }
  return btoa(binary)
}

export function fromBase64(encoded: string): Uint8Array {
  const binary = atob(encoded)
  const bytes = new Uint8Array(binary.length)
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index)
  }
  return bytes
}

/**
 * The update that seeds a never-edited document from its stored text. Every client builds the
 * same bytes (fixed client id 0), so two clients seeding at once insert the text only once.
 */
export function seedUpdate(text: string): Uint8Array {
  const seed = new Y.Doc()
  seed.clientID = 0
  seed.getText('content').insert(0, text)
  const update = Y.encodeStateAsUpdate(seed)
  seed.destroy()
  return update
}

/** Strips the transport prefix from a HubException ("… HubException: <reason>"). */
function hubErrorMessage(error: unknown, fallback: string): string {
  const message = error instanceof Error ? error.message : String(error ?? '')
  const marker = 'HubException: '
  const index = message.lastIndexOf(marker)
  if (index >= 0) {
    return message.slice(index + marker.length).trim() || fallback
  }
  return message.trim() || fallback
}

function notAvailable(feature: string) {
  return new Error(`${feature} is not available yet.`)
}

const REMOTE = 'remote'
const EMPTY_UPDATE_LENGTH = 2

interface AwarenessUserState {
  connectionId: string
  userId: string
  displayName: string
  cursor: CollabCursorPosition | null
}

// ---------------------------------------------------------------------------------------------
// One open file
// ---------------------------------------------------------------------------------------------

class DocumentSession {
  readonly doc = new Y.Doc()
  readonly awareness: Awareness
  private generation = 0
  private maxSeq = 0
  private needsResync = false
  private closed = false
  private readonly connectionIdByClientId = new Map<number, string>()

  constructor(
    private readonly client: CollabClient,
    readonly projectId: string,
    readonly fileId: string,
    private readonly options: JoinDocumentOptions,
  ) {
    this.awareness = new Awareness(this.doc)
    this.doc.on('update', this.onLocalUpdate)
    this.awareness.on('update', this.onAwarenessUpdate)
    this.awareness.on('change', this.onAwarenessChange)
  }

  /** First load: rebuild the document from the server's log (and seed it if never edited). */
  load(opened: OpenedDocument) {
    if (this.closed) {
      return
    }
    this.generation = opened.generation
    this.maxSeq = opened.lastSeq
    for (const update of opened.updates) {
      Y.applyUpdate(this.doc, fromBase64(update), REMOTE)
    }

    if (opened.updates.length === 0 && opened.content) {
      // Goes through onLocalUpdate, so it is sent to the server like any edit.
      Y.applyUpdate(this.doc, seedUpdate(opened.content), 'seed')
    }

    this.publishLocalUser()
  }

  /** After a reconnect: catch up with the server and send whatever it missed. */
  async resync() {
    if (this.closed) {
      return
    }

    const opened = await this.client.invoke<OpenedDocument>('OpenFile', this.fileId)
    if (this.isClosed()) {
      return
    }

    if (opened.generation !== this.generation) {
      this.reset()
      return
    }

    const server = new Y.Doc()
    for (const update of opened.updates) {
      const bytes = fromBase64(update)
      Y.applyUpdate(server, bytes)
      Y.applyUpdate(this.doc, bytes, REMOTE)
    }
    if (opened.updates.length === 0 && opened.content) {
      Y.applyUpdate(server, seedUpdate(opened.content))
      Y.applyUpdate(this.doc, seedUpdate(opened.content), REMOTE)
    }
    this.maxSeq = Math.max(this.maxSeq, opened.lastSeq)

    const missing = Y.encodeStateAsUpdate(this.doc, Y.encodeStateVector(server))
    server.destroy()
    this.needsResync = false
    if (missing.length > EMPTY_UPDATE_LENGTH) {
      this.send(missing)
    }

    this.publishLocalUser()
    this.sendLocalAwareness()
  }

  onRemoteUpdate(generation: number, seq: number, update: string) {
    if (generation !== this.generation) {
      return
    }
    Y.applyUpdate(this.doc, fromBase64(update), REMOTE)
    this.maxSeq = Math.max(this.maxSeq, seq)
  }

  onRemoteAwareness(connectionId: string, update: string) {
    applyAwarenessUpdate(this.awareness, fromBase64(update), connectionId)
  }

  onReset(generation: number) {
    if (generation !== this.generation) {
      this.reset()
    }
  }

  /** Removes the cursors of connections that left the room. */
  pruneAwareness(connectedIds: Set<string>) {
    const gone = [...this.connectionIdByClientId.entries()]
      .filter(([, connectionId]) => !connectedIds.has(connectionId))
      .map(([clientId]) => clientId)
    if (gone.length > 0) {
      removeAwarenessStates(this.awareness, gone, REMOTE)
    }
  }

  setCursor(cursor: CollabCursorPosition | null) {
    this.awareness.setLocalStateField('cursor', cursor)
  }

  /** Saves the live text to the database now (instead of waiting for the next compaction). */
  async compact(): Promise<boolean> {
    if (this.closed || !this.client.canEdit() || this.maxSeq <= 0) {
      return false
    }

    try {
      return await this.client.invoke<boolean>(
        'CompactDoc',
        this.fileId,
        this.generation,
        this.maxSeq,
        toBase64(Y.encodeStateAsUpdate(this.doc)),
        this.doc.getText('content').toString(),
      )
    } catch {
      return false
    }
  }

  onRequestCompaction(generation: number) {
    if (generation === this.generation) {
      void this.compact()
    }
  }

  close() {
    if (this.closed) {
      return
    }
    // Tell the others our cursor is gone before leaving the file.
    this.awareness.setLocalState(null)
    this.closed = true
    this.doc.off('update', this.onLocalUpdate)
    this.awareness.off('update', this.onAwarenessUpdate)
    this.awareness.off('change', this.onAwarenessChange)
    this.awareness.destroy()
    this.doc.destroy()
  }

  /** A method, so TypeScript does not assume the flag is unchanged across an await. */
  private isClosed() {
    return this.closed
  }

  private reset() {
    if (this.closed) {
      return
    }
    this.options.onReset?.()
  }

  private publishLocalUser() {
    const self = this.client.self()
    const current = this.awareness.getLocalState() as Partial<AwarenessUserState> | null
    this.awareness.setLocalState({
      connectionId: this.client.connectionId() ?? '',
      userId: self?.userId ?? '',
      displayName: self?.displayName ?? '',
      cursor: current?.cursor ?? null,
    } satisfies AwarenessUserState)
  }

  private send(update: Uint8Array) {
    if (!this.client.canEdit()) {
      return
    }
    if (!this.client.isConnected()) {
      this.needsResync = true
      return
    }

    this.client
      .invoke<number | null>('SendDocUpdate', this.fileId, this.generation, toBase64(update))
      .then((seq) => {
        if (seq === null) {
          this.reset()
          return
        }
        this.maxSeq = Math.max(this.maxSeq, seq)
      })
      .catch(() => {
        // Lost on the way (disconnect): the resync after reconnecting sends it again.
        this.needsResync = true
      })
  }

  private readonly onLocalUpdate = (update: Uint8Array, origin: unknown) => {
    if (origin === REMOTE || this.closed || !this.client.canEdit()) {
      return
    }
    this.send(update)
  }

  private sendLocalAwareness() {
    if (this.closed || !this.client.isConnected()) {
      return
    }
    const update = encodeAwarenessUpdate(this.awareness, [this.doc.clientID])
    void this.client.invoke('SendAwareness', this.fileId, toBase64(update)).catch(() => undefined)
  }

  private readonly onAwarenessUpdate = (
    changes: { added: number[]; updated: number[]; removed: number[] },
    origin: unknown,
  ) => {
    const isRemote = typeof origin === 'string' && origin !== 'local'
    if (!isRemote) {
      // Our own state changed (or was renewed, every 15 s): send it.
      this.sendLocalAwareness()
      return
    }

    // Someone new: send our state so they see our cursor straight away.
    if (changes.added.some((clientId) => clientId !== this.doc.clientID)) {
      this.sendLocalAwareness()
    }
  }

  private readonly onAwarenessChange = (changes: {
    added: number[]
    updated: number[]
    removed: number[]
  }) => {
    const now = new Date().toISOString()
    const states = this.awareness.getStates()

    for (const clientId of [...changes.added, ...changes.updated]) {
      if (clientId === this.doc.clientID) {
        continue
      }
      const state = states.get(clientId) as AwarenessUserState | undefined
      if (!state?.connectionId) {
        continue
      }
      this.connectionIdByClientId.set(clientId, state.connectionId)
      this.client.emitCursor({
        projectId: this.projectId,
        fileId: this.fileId,
        socketId: state.connectionId,
        subject: state.userId,
        displayName: state.displayName,
        updatedAt: now,
        lineNumber: state.cursor?.lineNumber ?? 1,
        column: state.cursor?.column ?? 1,
        selectionStartLineNumber: state.cursor?.selectionStartLineNumber,
        selectionStartColumn: state.cursor?.selectionStartColumn,
        selectionEndLineNumber: state.cursor?.selectionEndLineNumber,
        selectionEndColumn: state.cursor?.selectionEndColumn,
        cleared: !state.cursor,
      })
    }

    for (const clientId of changes.removed) {
      const connectionId = this.connectionIdByClientId.get(clientId)
      this.connectionIdByClientId.delete(clientId)
      if (!connectionId) {
        continue
      }
      this.client.emitCursor({
        projectId: this.projectId,
        fileId: this.fileId,
        socketId: connectionId,
        subject: '',
        updatedAt: now,
        lineNumber: 1,
        column: 1,
        cleared: true,
      })
    }
  }

  /** True if local edits may not have reached the server (they are resent after reconnecting). */
  get hasUnsentChanges() {
    return this.needsResync
  }
}

// ---------------------------------------------------------------------------------------------
// The client
// ---------------------------------------------------------------------------------------------

export class CollabClient {
  private readonly getToken: TokenProvider
  private readonly onStatus: ((status: CollabStatus) => void) | undefined
  private connection: signalR.HubConnection | null = null
  private startPromise: Promise<signalR.HubConnection> | null = null

  private roomId: string | null = null
  private roomPromise: Promise<void> | null = null
  private role: RoomRole | null = null
  private participants: Participant[] = []
  private readonly watchers = new Set<{ projectId: string; callbacks: WatchProjectCallbacks }>()
  private readonly sessions = new Map<string, DocumentSession>()
  private knownActivitySubjects = new Set<string>()
  /** Bumped by disconnect(): late failures of an abandoned connection must not touch the status. */
  private epoch = 0

  constructor(options: CollabClientOptions) {
    this.getToken = options.getToken
    this.onStatus = options.onStatus
  }

  // ---- connection ----

  async connect(): Promise<signalR.HubConnection> {
    if (this.connection?.state === signalR.HubConnectionState.Connected) {
      return this.connection
    }
    if (this.startPromise) {
      return this.startPromise
    }

    this.startPromise = this.start()
    try {
      return await this.startPromise
    } finally {
      this.startPromise = null
    }
  }

  private async start() {
    if (!this.connection) {
      this.connection = this.buildConnection()
    }

    const connection = this.connection
    if (connection.state === signalR.HubConnectionState.Connected) {
      return connection
    }

    if (connection.state === signalR.HubConnectionState.Disconnected) {
      const epoch = this.epoch
      this.status({ state: 'connecting' })
      try {
        await connection.start()
      } catch (error) {
        if (epoch === this.epoch) {
          this.status({ state: 'error', message: hubErrorMessage(error, 'Could not connect to the live server.') })
        }
        throw error
      }
      return connection
    }

    // Connecting or reconnecting: wait for it.
    await new Promise<void>((resolve, reject) => {
      const timer = window.setInterval(() => {
        if (connection.state === signalR.HubConnectionState.Connected) {
          window.clearInterval(timer)
          resolve()
        } else if (connection.state === signalR.HubConnectionState.Disconnected) {
          window.clearInterval(timer)
          reject(new Error('Could not connect to the live server.'))
        }
      }, 200)
    })
    return connection
  }

  private buildConnection() {
    const connection = new signalR.HubConnectionBuilder()
      .withUrl(`${apiConfig.baseUrl}/hubs/room`, {
        accessTokenFactory: async () => (await this.getToken()) ?? '',
      })
      // Keep retrying (up to every 10 s) instead of giving up after four attempts.
      .withAutomaticReconnect({
        nextRetryDelayInMilliseconds: (context) =>
          Math.min(10_000, [0, 1000, 2000, 5000][context.previousRetryCount] ?? 10_000),
      })
      .configureLogging(signalR.LogLevel.Warning)
      .build()

    connection.on('PresenceChanged', (participants: Participant[]) => this.onPresence(participants))
    connection.on('DocUpdate', (fileId: string, generation: number, seq: number, update: string) => {
      this.sessions.get(fileId)?.onRemoteUpdate(generation, seq, update)
    })
    connection.on('Awareness', (fileId: string, connectionId: string, update: string) => {
      this.sessions.get(fileId)?.onRemoteAwareness(connectionId, update)
    })
    connection.on('RequestCompaction', (fileId: string, generation: number) => {
      this.sessions.get(fileId)?.onRequestCompaction(generation)
    })
    connection.on('DocReset', (fileId: string, generation: number) => {
      this.sessions.get(fileId)?.onReset(generation)
    })
    connection.on('FileCreated', (file: HubFileItem) => {
      this.forWatchers((projectId, callbacks) =>
        callbacks.onFileCreated?.({
          id: file.id,
          projectId,
          path: file.path,
          createdAt: file.updatedAt,
          updatedAt: file.updatedAt,
        }),
      )
    })
    connection.on('FileUpdated', (file: HubFileItem) => {
      this.forWatchers((projectId, callbacks) =>
        callbacks.onFileUpdated?.({
          id: file.id,
          projectId,
          path: file.path,
          createdAt: file.updatedAt,
          updatedAt: file.updatedAt,
        }),
      )
    })
    connection.on('FileDeleted', (fileId: string) => {
      const deletedAt = new Date().toISOString()
      this.forWatchers((projectId, callbacks) =>
        callbacks.onFileDeleted?.({ id: fileId, projectId, path: '', deletedAt }),
      )
    })
    const onFolders = (_folder?: HubFolderItem | string) => {
      this.forWatchers((_projectId, callbacks) => callbacks.onFoldersChanged?.())
    }
    connection.on('FolderCreated', onFolders)
    connection.on('FolderUpdated', onFolders)
    connection.on('FolderDeleted', onFolders)
    connection.on('RoomUpdated', (settings: RoomSettingsPayload) => {
      this.forWatchers((_projectId, callbacks) => callbacks.onRoomUpdated?.(settings))
    })
    connection.on('RoomDeleted', (roomId: string) => {
      this.forWatchers((_projectId, callbacks) => callbacks.onRoomDeleted?.(roomId))
    })

    connection.onreconnecting(() => {
      this.status({ state: 'disconnected', message: 'Connection lost, reconnecting…' })
    })
    connection.onreconnected(() => {
      void this.afterReconnect()
    })
    connection.onclose(() => {
      if (this.roomId) {
        this.status({ state: 'error', message: 'Disconnected from the live server.' })
      }
    })

    return connection
  }

  /** The server forgot this connection: join the room and reopen the files again. */
  private async afterReconnect() {
    const roomId = this.roomId
    if (!roomId) {
      return
    }

    try {
      this.roomId = null
      await this.ensureRoom(roomId)
      await Promise.all([...this.sessions.values()].map((session) => session.resync()))
      this.status({ state: 'synced' })
    } catch (error) {
      this.status({ state: 'error', message: hubErrorMessage(error, 'Could not rejoin the room.') })
    }
  }

  invoke<T = void>(method: string, ...args: unknown[]): Promise<T> {
    if (!this.connection) {
      return Promise.reject(new Error('Not connected.'))
    }
    return this.connection.invoke<T>(method, ...args)
  }

  isConnected() {
    return this.connection?.state === signalR.HubConnectionState.Connected
  }

  connectionId() {
    return this.connection?.connectionId ?? null
  }

  self(): Participant | null {
    const id = this.connectionId()
    return this.participants.find((participant) => participant.connectionId === id) ?? null
  }

  canEdit() {
    return this.role === 'editor' || this.role === 'owner'
  }

  getRole() {
    return this.role
  }

  private status(status: CollabStatus) {
    this.onStatus?.({ ...status, role: this.role })
  }

  private forWatchers(fn: (projectId: string, callbacks: WatchProjectCallbacks) => void) {
    for (const watcher of this.watchers) {
      if (watcher.projectId === this.roomId) {
        fn(watcher.projectId, watcher.callbacks)
      }
    }
  }

  // ---- room ----

  private async ensureRoom(projectId: string) {
    await this.connect()
    if (this.roomId === projectId) {
      return
    }
    if (this.roomPromise) {
      await this.roomPromise.catch(() => undefined)
      if (this.roomId === projectId) {
        return
      }
    }

    this.roomPromise = (async () => {
      // Files of another room cannot stay open.
      for (const session of this.sessions.values()) {
        if (session.projectId !== projectId) {
          session.close()
          this.sessions.delete(session.fileId)
        }
      }

      const result = await this.invoke<JoinRoomResult>('JoinRoom', projectId)
      this.roomId = projectId
      this.role = result.role
      this.onPresence(result.participants)
    })()

    try {
      await this.roomPromise
    } catch (error) {
      throw new Error(hubErrorMessage(error, 'Could not join the room.'))
    } finally {
      this.roomPromise = null
    }
  }

  private async leaveRoomIfUnused(projectId: string) {
    if (this.roomId !== projectId) {
      return
    }
    const watched = [...this.watchers].some((watcher) => watcher.projectId === projectId)
    if (watched || this.sessions.size > 0) {
      return
    }

    this.roomId = null
    this.role = null
    this.participants = []
    this.knownActivitySubjects.clear()
    if (this.isConnected()) {
      await this.invoke('LeaveRoom').catch(() => undefined)
    }
  }

  private onPresence(participants: Participant[]) {
    this.participants = participants
    const ownConnectionId = this.connectionId()
    const connected = new Set(participants.map((participant) => participant.connectionId))
    for (const session of this.sessions.values()) {
      session.pruneAwareness(connected)
    }

    // Replay presence as per-user "activity" (which file each collaborator is looking at).
    const now = new Date().toISOString()
    const others = participants.filter((participant) => participant.connectionId !== ownConnectionId)
    const present = new Set(others.map((participant) => participant.userId))

    this.forWatchers((projectId, callbacks) => {
      callbacks.onPresenceChanged?.(participants)
      for (const subject of this.knownActivitySubjects) {
        if (!present.has(subject)) {
          callbacks.onProjectActivityChanged?.({
            projectId,
            fileId: null,
            socketId: '',
            subject,
            updatedAt: now,
            cleared: true,
          })
        }
      }
      for (const participant of others) {
        callbacks.onProjectActivityChanged?.({
          projectId,
          fileId: participant.activeFileId,
          socketId: participant.connectionId,
          subject: participant.userId,
          updatedAt: now,
          cleared: participant.activeFileId === null,
        })
      }
    })
    this.knownActivitySubjects = present
  }

  emitCursor(payload: CollabDocCursorPayload) {
    this.forWatchers((_projectId, callbacks) => callbacks.onDocCursorChanged?.(payload))
  }

  async watchProject(projectId: string, callbacks: WatchProjectCallbacks): Promise<() => void> {
    const watcher = { projectId, callbacks }
    const epoch = this.epoch
    this.watchers.add(watcher)

    try {
      await this.ensureRoom(projectId)
    } catch (error) {
      this.watchers.delete(watcher)
      if (epoch === this.epoch) {
        this.status({ state: 'error', message: error instanceof Error ? error.message : 'Could not join the room.' })
      }
      throw error
    }

    if (this.roomId === projectId) {
      callbacks.onPresenceChanged?.(this.participants)
    }

    return () => {
      this.watchers.delete(watcher)
      void this.leaveRoomIfUnused(projectId)
    }
  }

  // ---- documents ----

  async joinDocument(
    projectId: string,
    fileId: string,
    options: JoinDocumentOptions = {},
  ): Promise<CollabDocSession> {
    const epoch = this.epoch
    this.status({ state: 'connecting' })

    let session: DocumentSession | null = null
    try {
      await this.ensureRoom(projectId)

      // Only one session per file.
      this.sessions.get(fileId)?.close()
      session = new DocumentSession(this, projectId, fileId, options)
      this.sessions.set(fileId, session)

      const opened = await this.invoke<OpenedDocument>('OpenFile', fileId)
      session.load(opened)
    } catch (error) {
      if (session) {
        session.close()
        if (this.sessions.get(fileId) === session) {
          this.sessions.delete(fileId)
        }
      }
      const message = hubErrorMessage(error, 'Could not open the file for live editing.')
      if (epoch === this.epoch) {
        this.status({ state: 'error', message })
      }
      throw new Error(message)
    }

    this.status({ state: 'synced' })
    const opened = session

    return {
      doc: opened.doc,
      destroy: () => {
        opened.close()
        if (this.sessions.get(fileId) !== opened) {
          return
        }
        this.sessions.delete(fileId)
        if (this.isConnected() && this.roomId === projectId) {
          void this.invoke('CloseFile', fileId).catch(() => undefined)
        }
        void this.leaveRoomIfUnused(projectId)
      },
    }
  }

  /** Writes the live text of an open file to the database now. Resolves false if nothing was saved. */
  async saveDocument(fileId: string) {
    return (await this.sessions.get(fileId)?.compact()) ?? false
  }

  async sendDocCursor(_projectId: string, fileId: string, payload: CollabCursorPosition) {
    this.sessions.get(fileId)?.setCursor(payload)
  }

  /** Presence comes from OpenFile / CloseFile now; kept for the hook's call sites. */
  async sendProjectActivity(_projectId: string, _fileId: string | null) {
    return undefined
  }

  getCurrentSubject() {
    return this.self()?.userId ?? null
  }

  getCurrentSocketId() {
    return this.connectionId()
  }

  /** Saving happens live; kept for the hook's call sites. */
  async markDocumentSaved(_projectId: string, _fileId: string) {
    return undefined
  }

  // ---- history (snapshots are not implemented on the backend yet) ----

  getDocumentTimeline(
    projectId: string,
    fileId: string,
    _options?: { limit?: number; beforeSequence?: number },
  ): Promise<CollabDocTimelineResponse> {
    return Promise.resolve({ projectId, fileId, headSequence: 0, entries: [], rewindEdges: [] })
  }

  rewindDocument(
    _projectId: string,
    _fileId: string,
    _targetSequence: number,
    _expectedHeadSequence?: number,
  ): Promise<CollabDocRewindResult> {
    return Promise.reject(notAvailable('History'))
  }

  getSnapshotPreview(_projectId: string, _fileId: string, _sequence: number): Promise<CollabDocSnapshotPreview> {
    return Promise.reject(notAvailable('History'))
  }

  // ---- terminal (future work on the backend) ----

  watchTerminals(_projectId: string, callbacks: WatchTerminalCallbacks): Promise<() => void> {
    callbacks.onError?.('The shared terminal is not available yet.')
    return Promise.resolve(() => undefined)
  }

  async joinTerminal(_projectId: string, _ownerSubject: string) {
    return undefined
  }

  async leaveTerminal(_projectId: string, _ownerSubject: string) {
    return undefined
  }

  async sendTerminalInput(_projectId: string, _ownerSubject: string, _input: string) {
    return undefined
  }

  async openTerminal(_projectId: string, _ownerSubject: string, _size?: { cols: number; rows: number }) {
    return undefined
  }

  async resizeTerminal(_projectId: string, _ownerSubject: string, _size: { cols: number; rows: number }) {
    return undefined
  }

  async closeTerminal(_projectId: string, _ownerSubject: string) {
    return undefined
  }

  async requestTerminalAccess(_projectId: string, _ownerSubject: string) {
    return undefined
  }

  async decideTerminalAccess(
    _projectId: string,
    _ownerSubject: string,
    _requesterSubject: string,
    _approve: boolean,
  ) {
    return undefined
  }

  async revokeTerminalControl(_projectId: string, _ownerSubject: string) {
    return undefined
  }

  // ---- teardown ----

  disconnect() {
    this.epoch += 1
    for (const session of this.sessions.values()) {
      session.close()
    }
    this.sessions.clear()
    this.watchers.clear()
    this.roomId = null
    this.role = null
    this.participants = []
    this.knownActivitySubjects.clear()

    const connection = this.connection
    this.connection = null
    if (connection) {
      void connection.stop().catch(() => undefined)
    }
    this.onStatus?.({ state: 'idle', role: null })
  }
}
