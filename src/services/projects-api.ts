import { ApiError, apiRequest } from './api-client'

// The UI still talks in "projects" with path-based files; the backend has rooms with an
// id-based folder tree (/api/rooms, see ssd-backend). This module keeps the UI-facing shapes
// and translates them onto the rooms API.

// ---------------------------------------------------------------------------------------------
// Backend shapes
// ---------------------------------------------------------------------------------------------

export type RoomRole = 'viewer' | 'editor' | 'owner'
export type RoomVisibility = 'private' | 'public'

export interface LanguageInfo {
  id: number
  key: string
  name: string
  monacoId: string
  fileExtension: string
}

export interface TemplateInfo {
  id: number
  name: string
  description: string | null
  files: string[]
}

export interface LanguageWithTemplates extends LanguageInfo {
  templates: TemplateInfo[]
}

interface RoomSummary {
  id: string
  name: string
  description: string | null
  visibility: RoomVisibility
  language: LanguageInfo | null
  owner: { id: string; displayName: string }
  myRole: RoomRole
  isMember: boolean
  memberCount: number
  createdAt: string
  updatedAt: string
}

interface FolderItem {
  id: string
  parentId: string | null
  name: string
  path: string
}

interface FileItem {
  id: string
  folderId: string | null
  name: string
  path: string
  language: string
  size: number
  updatedAt: string
}

interface FileContent {
  id: string
  folderId: string | null
  name: string
  path: string
  language: string
  content: string
  updatedAt: string
}

interface RoomTree {
  folders: FolderItem[]
  files: FileItem[]
}

interface RoomMemberInfo {
  userId: string
  displayName: string
  email: string
  avatarUrl: string | null
  role: RoomRole
  joinedAt: string
}

// ---------------------------------------------------------------------------------------------
// UI-facing shapes
// ---------------------------------------------------------------------------------------------

export interface ProjectDto {
  id: string
  name: string
  /** User id of the room owner. */
  ownerSubject: string | null
  ownerName: string
  description: string | null
  visibility: RoomVisibility
  language: LanguageInfo | null
  myRole: RoomRole
  memberCount: number
  createdAt: string
  updatedAt: string
}

export interface FileDto {
  id: string
  projectId: string
  path: string
  content: string
  ownerSubject: string | null
  createdAt: string
  updatedAt: string
}

export interface FolderDto {
  path: string
}

export interface ImportedFileInputDto {
  path: string
  content: string
}

export interface FileImportSkippedDto {
  path: string
  reason: string
}

export interface FileImportFailedDto {
  path: string
  reason: string
}

export interface FileImportResultDto {
  imported: FileDto[]
  skipped: FileImportSkippedDto[]
  failed: FileImportFailedDto[]
}

export interface ProjectInviteDto {
  id: string
  projectId: string
  role: 'editor'
  createdBySubject: string
  expiresAt: string
  consumedAt: string | null
  consumedBySubject: string | null
  revokedAt: string | null
  createdAt: string
  inviteToken?: string
}

export interface ProjectCollaboratorDto {
  subject: string | null
  displayName: string | null
  email: string | null
  role: RoomRole
  addedBySubject: string | null
  createdAt: string
}

export interface ProjectDashboardDto {
  project: ProjectDto
  actorRole: RoomRole
  collaborators: ProjectCollaboratorDto[]
  activeInvites: ProjectInviteDto[]
}

export interface ActiveProjectInviteDto {
  id: string
  projectId: string
  role: 'editor'
  createdBySubject: string
  expiresAt: string
  createdAt: string
}

export interface ProjectMemberDto {
  subject: string
  displayName: string | null
  email: string | null
  role: string
}

export interface InvitePreviewDto {
  projectId: string
  projectName: string
  role: 'editor'
  expiresAt: string
  isExpired: boolean
  isConsumed: boolean
  isRevoked: boolean
}

export interface ProjectHistoryEntryDto {
  id: string
  fileId: string
  filePath: string
  historyEntryId: string
  source: 'snapshot' | 'update'
  sequence: number
  createdAt: string
}

export interface FileHistoryEntryDto {
  id: string
  source: 'snapshot' | 'update'
  sequence: number
  createdAt: string
  fileId: string
  filePath: string
}

export interface FileHistoryPreviewDto {
  id: string
  fileId: string
  source: 'snapshot' | 'update'
  sequence: number
  content: string
}

export interface FileHistoryRestoreDto {
  file: FileDto
  restoredFrom: {
    historyEntryId: string
    source: 'snapshot' | 'update'
    sequence: number
  }
}

export interface ProjectHistoryRestoreDto {
  file: FileDto
  restoredFrom: {
    fileId: string
    historyEntryId: string
    source: 'snapshot' | 'update'
    sequence: number
  }
}

// ---------------------------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------------------------

type Token = string | null | undefined

const room = (projectId: string) => `/api/rooms/${encodeURIComponent(projectId)}`

/** Error for features the backend does not offer yet. Shaped like a backend error. */
function notAvailable(message: string): ApiError {
  return new ApiError(501, {
    title: 'Not available yet',
    status: 501,
    detail: message,
  })
}

function toProject(summary: RoomSummary): ProjectDto {
  return {
    id: summary.id,
    name: summary.name,
    ownerSubject: summary.owner.id,
    ownerName: summary.owner.displayName,
    description: summary.description,
    visibility: summary.visibility,
    language: summary.language,
    myRole: summary.myRole,
    memberCount: summary.memberCount,
    createdAt: summary.createdAt,
    updatedAt: summary.updatedAt,
  }
}

// File endpoints are nested under the room, but the UI addresses files by id only.
// Every file the UI can see went through listFiles/createFile, which record its room here.
const roomIdByFileId = new Map<string, string>()

function toFile(projectId: string, file: FileContent): FileDto {
  roomIdByFileId.set(file.id, projectId)
  return {
    id: file.id,
    projectId,
    path: file.path,
    content: file.content,
    ownerSubject: null,
    createdAt: file.updatedAt,
    updatedAt: file.updatedAt,
  }
}

/** Records the room of a file the UI learned about from a live event. */
export function rememberFileRoom(fileId: string, projectId: string) {
  roomIdByFileId.set(fileId, projectId)
}

function roomOfFile(fileId: string): string {
  const projectId = roomIdByFileId.get(fileId)
  if (!projectId) {
    throw new Error('Unknown file. Reload the project and try again.')
  }
  return projectId
}

function normalizePath(path: string): string {
  return path
    .split('/')
    .map((segment) => segment.trim())
    .filter((segment) => segment.length > 0)
    .join('/')
}

function splitPath(path: string): { parent: string; name: string } {
  const normalized = normalizePath(path)
  const index = normalized.lastIndexOf('/')
  return index < 0
    ? { parent: '', name: normalized }
    : { parent: normalized.slice(0, index), name: normalized.slice(index + 1) }
}

function getTree(projectId: string, accessToken: Token) {
  return apiRequest<RoomTree>(`${room(projectId)}/tree`, { accessToken })
}

function findFolder(tree: RoomTree, path: string): FolderItem | undefined {
  const normalized = normalizePath(path)
  return tree.folders.find((folder) => folder.path === normalized)
}

/** Returns the id of the folder at `path` ('' = top level → null), creating missing folders. */
async function ensureFolder(projectId: string, path: string, tree: RoomTree, accessToken: Token) {
  const segments = normalizePath(path).split('/').filter(Boolean)
  let parentId: string | null = null
  let currentPath = ''

  for (const segment of segments) {
    currentPath = currentPath ? `${currentPath}/${segment}` : segment
    const existing = tree.folders.find(
      (folder) => folder.path.toLowerCase() === currentPath.toLowerCase(),
    )

    if (existing) {
      parentId = existing.id
      continue
    }

    const created: FolderItem = await apiRequest<FolderItem>(`${room(projectId)}/folders`, {
      method: 'POST',
      body: { parentId, name: segment },
      accessToken,
    })
    tree.folders.push(created)
    parentId = created.id
  }

  return parentId
}

async function mapWithConcurrency<TItem, TResult>(
  items: TItem[],
  limit: number,
  fn: (item: TItem) => Promise<TResult>,
) {
  const results: TResult[] = new Array(items.length)
  let next = 0
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const index = next++
      results[index] = await fn(items[index])
    }
  })
  await Promise.all(workers)
  return results
}

// ---------------------------------------------------------------------------------------------
// Projects (rooms)
// ---------------------------------------------------------------------------------------------

export function listLanguages() {
  return apiRequest<LanguageWithTemplates[]>('/api/languages')
}

export async function listProjects(accessToken?: Token) {
  const rooms = await apiRequest<RoomSummary[]>('/api/rooms', { accessToken })
  return rooms.map(toProject)
}

export async function createProject(
  name: string,
  accessToken?: Token,
  options: {
    description?: string
    visibility?: RoomVisibility
    languageKey?: string
    templateId?: number
  } = {},
) {
  const created = await apiRequest<RoomSummary>('/api/rooms', {
    method: 'POST',
    body: { name, ...options },
    accessToken,
  })
  return toProject(created)
}

export async function getProject(projectId: string, accessToken?: Token) {
  return toProject(await apiRequest<RoomSummary>(room(projectId), { accessToken }))
}

export async function getProjectDashboard(projectId: string, accessToken?: Token): Promise<ProjectDashboardDto> {
  const [project, members] = await Promise.all([
    getProject(projectId, accessToken),
    apiRequest<RoomMemberInfo[]>(`${room(projectId)}/members`, { accessToken }),
  ])

  return {
    project,
    actorRole: project.myRole,
    collaborators: members.map((member) => ({
      subject: member.userId,
      displayName: member.displayName,
      email: member.email,
      role: member.role,
      addedBySubject: null,
      createdAt: member.joinedAt,
    })),
    activeInvites: [],
  }
}

export async function updateProject(
  projectId: string,
  input: { name?: string; description?: string; visibility?: RoomVisibility; languageKey?: string },
  accessToken?: Token,
) {
  const updated = await apiRequest<RoomSummary>(room(projectId), {
    method: 'PATCH',
    body: input,
    accessToken,
  })
  return toProject(updated)
}

export async function deleteProject(projectId: string, accessToken?: Token) {
  await apiRequest<void>(room(projectId), { method: 'DELETE', accessToken })
  return { deleted: true }
}

// ---------------------------------------------------------------------------------------------
// Files and folders
// ---------------------------------------------------------------------------------------------

export async function listFiles(projectId: string, accessToken?: Token) {
  const tree = await getTree(projectId, accessToken)
  const files = await mapWithConcurrency(tree.files, 6, (file) =>
    apiRequest<FileContent>(`${room(projectId)}/files/${file.id}`, { accessToken }),
  )
  return files.map((file) => toFile(projectId, file))
}

export async function createFile(
  input: { projectId: string; path: string; content: string },
  accessToken?: Token,
) {
  const { parent, name } = splitPath(input.path)
  const tree = await getTree(input.projectId, accessToken)
  const folderId = await ensureFolder(input.projectId, parent, tree, accessToken)

  const created = await apiRequest<FileContent>(`${room(input.projectId)}/files`, {
    method: 'POST',
    body: { folderId, name, content: input.content },
    accessToken,
  })
  return toFile(input.projectId, created)
}

/** Changes a file's path (rename and/or move) and/or its content. */
export async function updateFile(
  fileId: string,
  input: { path?: string; content?: string },
  accessToken?: Token,
) {
  const projectId = roomOfFile(fileId)
  const fileUrl = `${room(projectId)}/files/${fileId}`
  let result: FileContent | null = null

  if (input.path !== undefined) {
    const current = await apiRequest<FileContent>(fileUrl, { accessToken })
    const target = splitPath(input.path)
    const currentParent = splitPath(current.path).parent

    if (target.parent.toLowerCase() !== currentParent.toLowerCase()) {
      const tree = await getTree(projectId, accessToken)
      const folderId = await ensureFolder(projectId, target.parent, tree, accessToken)
      result = await apiRequest<FileContent>(`${fileUrl}/move`, {
        method: 'POST',
        body: { folderId },
        accessToken,
      })
    }

    if (target.name !== current.name) {
      result = await apiRequest<FileContent>(fileUrl, {
        method: 'PATCH',
        body: { name: target.name },
        accessToken,
      })
    }

    result ??= current
  }

  if (input.content !== undefined) {
    result = await apiRequest<FileContent>(`${fileUrl}/content`, {
      method: 'PUT',
      body: { content: input.content },
      accessToken,
    })
  }

  result ??= await apiRequest<FileContent>(fileUrl, { accessToken })
  return toFile(projectId, result)
}

export async function deleteFile(fileId: string, accessToken?: Token) {
  const projectId = roomOfFile(fileId)
  await apiRequest<void>(`${room(projectId)}/files/${fileId}`, { method: 'DELETE', accessToken })
  roomIdByFileId.delete(fileId)
  return { deleted: true }
}

export async function listFolders(projectId: string, accessToken?: Token): Promise<FolderDto[]> {
  const tree = await getTree(projectId, accessToken)
  return tree.folders.map((folder) => ({ path: folder.path }))
}

export async function createFolder(input: { projectId: string; path: string }, accessToken?: Token) {
  const tree = await getTree(input.projectId, accessToken)
  await ensureFolder(input.projectId, input.path, tree, accessToken)
  return { path: normalizePath(input.path) }
}

export async function renameFolder(
  input: { projectId: string; fromPath: string; toPath: string },
  accessToken?: Token,
) {
  const tree = await getTree(input.projectId, accessToken)
  const folder = findFolder(tree, input.fromPath)
  if (!folder) {
    throw new Error(`Folder "${input.fromPath}" was not found.`)
  }

  const folderUrl = `${room(input.projectId)}/folders/${folder.id}`
  const from = splitPath(input.fromPath)
  const to = splitPath(input.toPath)

  if (to.parent.toLowerCase() !== from.parent.toLowerCase()) {
    const parentId = await ensureFolder(input.projectId, to.parent, tree, accessToken)
    await apiRequest<FolderItem>(`${folderUrl}/move`, {
      method: 'POST',
      body: { parentId },
      accessToken,
    })
  }

  if (to.name !== from.name) {
    await apiRequest<FolderItem>(folderUrl, {
      method: 'PATCH',
      body: { name: to.name },
      accessToken,
    })
  }

  return { renamed: true }
}

export async function deleteFolder(input: { projectId: string; path: string }, accessToken?: Token) {
  const tree = await getTree(input.projectId, accessToken)
  const folder = findFolder(tree, input.path)
  if (!folder) {
    throw new Error(`Folder "${input.path}" was not found.`)
  }

  await apiRequest<void>(`${room(input.projectId)}/folders/${folder.id}`, {
    method: 'DELETE',
    accessToken,
  })
  return { deleted: true }
}

export async function importLocalFiles(
  input: { projectId: string; files: ImportedFileInputDto[] },
  accessToken?: Token,
): Promise<FileImportResultDto> {
  const result: FileImportResultDto = { imported: [], skipped: [], failed: [] }
  const tree = await getTree(input.projectId, accessToken)
  const existing = new Set(tree.files.map((file) => file.path.toLowerCase()))

  // Sequential: files in the same new folder must not race to create it.
  for (const entry of input.files) {
    const path = normalizePath(entry.path)
    if (!path) {
      continue
    }

    if (existing.has(path.toLowerCase())) {
      result.skipped.push({ path, reason: 'A file with this path already exists.' })
      continue
    }

    try {
      const { parent, name } = splitPath(path)
      const folderId = await ensureFolder(input.projectId, parent, tree, accessToken)
      const created = await apiRequest<FileContent>(`${room(input.projectId)}/files`, {
        method: 'POST',
        body: { folderId, name, content: entry.content },
        accessToken,
      })
      existing.add(path.toLowerCase())
      result.imported.push(toFile(input.projectId, created))
    } catch (error) {
      const fieldError = error instanceof ApiError ? Object.values(error.fieldErrors)[0]?.[0] : undefined
      result.failed.push({ path, reason: fieldError ?? (error instanceof Error ? error.message : 'Upload failed.') })
    }
  }

  return result
}

export function importGithubProject(
  _input: { projectId: string; repositoryUrl: string; branch?: string },
  _accessToken?: Token,
): Promise<FileImportResultDto> {
  return Promise.reject(notAvailable('Importing from GitHub is not available yet.'))
}

// ---------------------------------------------------------------------------------------------
// History: replaced by snapshots, which the backend does not have yet.
// ---------------------------------------------------------------------------------------------

export function listProjectHistory(_projectId: string, _accessToken?: Token, _limit = 50) {
  return Promise.resolve<ProjectHistoryEntryDto[]>([])
}

export function restoreProjectHistoryEntry(
  _eventId: string,
  _input: { projectId: string },
  _accessToken?: Token,
): Promise<ProjectHistoryRestoreDto> {
  return Promise.reject(notAvailable('History is not available yet.'))
}

export function listFileHistory(_projectId: string, _fileId: string, _accessToken?: Token, _limit = 50) {
  return Promise.resolve<FileHistoryEntryDto[]>([])
}

export function getFileHistoryVersion(
  _projectId: string,
  _fileId: string,
  _historyEntryId: string,
  _accessToken?: Token,
): Promise<FileHistoryPreviewDto> {
  return Promise.reject(notAvailable('History is not available yet.'))
}

export function restoreFileHistoryEntry(
  _projectId: string,
  _fileId: string,
  _historyEntryId: string,
  _accessToken?: Token,
): Promise<FileHistoryRestoreDto> {
  return Promise.reject(notAvailable('History is not available yet.'))
}

// ---------------------------------------------------------------------------------------------
// Members and invitations
// ---------------------------------------------------------------------------------------------

export async function listProjectMembers(projectId: string, accessToken?: Token): Promise<ProjectMemberDto[]> {
  const members = await apiRequest<RoomMemberInfo[]>(`${room(projectId)}/members`, { accessToken })
  return members.map((member) => ({
    subject: member.userId,
    displayName: member.displayName,
    email: member.email,
    role: member.role,
  }))
}

/** Display names are per account now, so this updates the user's profile. */
export async function updateMyProjectMemberProfile(
  _projectId: string,
  input: { displayName: string; email?: string },
  accessToken?: Token,
) {
  await apiRequest('/api/users/me', {
    method: 'PATCH',
    body: { displayName: input.displayName },
    accessToken,
  })
  return { updated: true }
}

export function createProjectInvite(_projectId: string, _accessToken?: Token): Promise<ProjectInviteDto> {
  return Promise.reject(notAvailable('Invitations are not available yet.'))
}

export function listProjectInvites(_projectId: string, _accessToken?: Token) {
  return Promise.resolve<ActiveProjectInviteDto[]>([])
}

export function revokeProjectInvite(
  _projectId: string,
  _input: { inviteId: string },
  _accessToken?: Token,
): Promise<{ revoked: boolean }> {
  return Promise.reject(notAvailable('Invitations are not available yet.'))
}

export function removeProjectMember(
  _projectId: string,
  _input: { subject: string },
  _accessToken?: Token,
): Promise<{ removed: boolean }> {
  return Promise.reject(notAvailable('Removing members is not available yet.'))
}

export function removeProjectCollaborator(
  _projectId: string,
  _subject: string,
  _accessToken?: Token,
): Promise<{ removed: boolean }> {
  return Promise.reject(notAvailable('Removing members is not available yet.'))
}

export function getInvitePreview(_token: string, _accessToken?: Token): Promise<InvitePreviewDto> {
  return Promise.reject(notAvailable('Invitations are not available yet.'))
}

export function acceptInvite(_token: string, _accessToken?: Token): Promise<ProjectDto> {
  return Promise.reject(notAvailable('Invitations are not available yet.'))
}
