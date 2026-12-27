// Folder traversal & save helpers for AirStream folder sharing

import type { TransferItem } from '../core/webrtc/types'

export interface SendFileEntry {
  file: File
  relativePath?: string
}

/**
 * Extracts the top-level folder name from a relative path like "MyFolder/sub/file.txt".
 */
export function getFolderName(relativePath?: string): string | undefined {
  if (!relativePath) return undefined
  const normalized = relativePath.replace(/\\/g, '/').replace(/^\/+/, '')
  const slashIdx = normalized.indexOf('/')
  if (slashIdx <= 0) return undefined
  return normalized.slice(0, slashIdx)
}

/**
 * Extracts the parent directory path from a relative path like "MyFolder/sub/file.txt" -> "MyFolder/sub".
 */
export function getParentPath(relativePath?: string): string | undefined {
  if (!relativePath) return undefined
  const normalized = relativePath.replace(/\\/g, '/').replace(/^\/+/, '')
  const lastSlash = normalized.lastIndexOf('/')
  if (lastSlash <= 0) return undefined
  return normalized.slice(0, lastSlash)
}

/**
 * Reads all entries from a FileSystemDirectoryEntry reader.
 * Chromium caps each readEntries() batch at 100 entries, so we loop until empty.
 */
async function readAllDirectoryEntries(reader: any): Promise<any[]> {
  const allEntries: any[] = []
  while (true) {
    const batch: any[] = await new Promise((resolve, reject) => {
      reader.readEntries(resolve, reject)
    })
    if (!batch || batch.length === 0) break
    allEntries.push(...batch)
  }
  return allEntries
}

async function traverseEntry(entry: any, parentPath = ''): Promise<SendFileEntry[]> {
  if (entry.isFile) {
    const file: File = await new Promise((resolve, reject) => {
      entry.file(resolve, reject)
    })
    const relativePath = parentPath ? `${parentPath}/${file.name}` : undefined
    return [{ file, relativePath }]
  }

  if (entry.isDirectory) {
    const dirPath = parentPath ? `${parentPath}/${entry.name}` : entry.name
    const reader = entry.createReader()
    const entries = await readAllDirectoryEntries(reader)
    const nested: SendFileEntry[] = []
    for (const child of entries) {
      const childFiles = await traverseEntry(child, dirPath)
      nested.push(...childFiles)
    }
    return nested
  }

  return []
}

/**
 * Extracts files (including recursively nested folder contents) from a drag-and-drop DataTransfer.
 */
export async function extractDroppedEntries(dataTransfer: DataTransfer): Promise<SendFileEntry[]> {
  const items = dataTransfer.items
  if (items && items.length > 0 && typeof items[0].webkitGetAsEntry === 'function') {
    const topEntries: any[] = []
    for (let i = 0; i < items.length; i++) {
      const entry = items[i].webkitGetAsEntry()
      if (entry) topEntries.push(entry)
    }

    if (topEntries.length > 0) {
      const results: SendFileEntry[] = []
      for (const entry of topEntries) {
        const extracted = await traverseEntry(entry, '')
        results.push(...extracted)
      }
      return results
    }
  }

  // Fallback to flat FileList
  return Array.from(dataTransfer.files || []).map((file) => ({
    file,
    relativePath: (file as any).webkitRelativePath || undefined,
  }))
}

export function isDirectoryPickerSupported(): boolean {
  return typeof window !== 'undefined' && 'showDirectoryPicker' in window
}

/**
 * Writes a list of completed received folder items to a user-chosen local directory,
 * preserving their nested folder structure.
 */
export async function saveFolderToDirectory(
  items: TransferItem[],
  folderName: string
): Promise<number> {
  if (!isDirectoryPickerSupported()) {
    throw new Error('Directory saving is not supported in this browser.')
  }

  const rootHandle: any = await (window as any).showDirectoryPicker({ mode: 'readwrite' })
  const targetRoot = await rootHandle.getDirectoryHandle(folderName, { create: true })

  let savedCount = 0
  for (const item of items) {
    if (!item.downloadUrl) continue

    const rawPath = (item.relativePath || `${folderName}/${item.name}`)
      .replace(/\\/g, '/')
      .replace(/^\/+/, '')

    const parts = rawPath.split('/').filter(Boolean)
    // Strip the leading folderName since we already created targetRoot
    if (parts.length > 1 && parts[0] === folderName) {
      parts.shift()
    }

    const fileName = parts.pop() || item.name
    let currentDir = targetRoot
    for (const dirSegment of parts) {
      currentDir = await currentDir.getDirectoryHandle(dirSegment, { create: true })
    }

    const fileHandle = await currentDir.getFileHandle(fileName, { create: true })
    const writable = await fileHandle.createWritable()
    const response = await fetch(item.downloadUrl)
    await writable.write(await response.blob())
    await writable.close()
    savedCount++
  }

  return savedCount
}
