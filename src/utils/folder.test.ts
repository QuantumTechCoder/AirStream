import { describe, it, expect } from 'vitest'
import { getFolderName, getParentPath, extractDroppedEntries } from './folder'

describe('Folder Sharing Utilities', () => {
  it('extracts top-level folder name from relative paths', () => {
    expect(getFolderName('MyProject/src/index.ts')).toBe('MyProject')
    expect(getFolderName('/MyProject/README.md')).toBe('MyProject')
    expect(getFolderName('Photos\\2026\\pic.jpg')).toBe('Photos')
    expect(getFolderName('single-file.txt')).toBeUndefined()
    expect(getFolderName(undefined)).toBeUndefined()
  })

  it('extracts parent path from relative paths', () => {
    expect(getParentPath('MyProject/src/utils/a.ts')).toBe('MyProject/src/utils')
    expect(getParentPath('MyProject/README.md')).toBe('MyProject')
    expect(getParentPath('standalone.txt')).toBeUndefined()
    expect(getParentPath(undefined)).toBeUndefined()
  })

  it('recursively extracts nested files and handles multi-batch readEntries()', async () => {
    const fileA = new File(['hello'], 'a.txt', { type: 'text/plain' })
    const fileB = new File(['world'], 'b.txt', { type: 'text/plain' })

    const makeFileEntry = (file: File) => ({
      isFile: true,
      isDirectory: false,
      name: file.name,
      file: (cb: (f: File) => void) => cb(file),
    })

    const subDirEntry = {
      isFile: false,
      isDirectory: true,
      name: 'sub',
      createReader: () => {
        let called = false
        return {
          readEntries: (cb: (entries: any[]) => void) => {
            if (!called) {
              called = true
              cb([makeFileEntry(fileB)])
            } else {
              cb([])
            }
          },
        }
      },
    }

    const rootDirEntry = {
      isFile: false,
      isDirectory: true,
      name: 'DemoFolder',
      createReader: () => {
        let step = 0
        return {
          readEntries: (cb: (entries: any[]) => void) => {
            // Simulate Chromium returning multiple batches
            if (step === 0) {
              step++
              cb([makeFileEntry(fileA)])
            } else if (step === 1) {
              step++
              cb([subDirEntry])
            } else {
              cb([])
            }
          },
        }
      },
    }

    const mockDataTransfer = {
      items: [{ webkitGetAsEntry: () => rootDirEntry }],
      files: [],
    } as unknown as DataTransfer

    const result = await extractDroppedEntries(mockDataTransfer)
    expect(result).toHaveLength(2)
    expect(result[0]).toEqual({ file: fileA, relativePath: 'DemoFolder/a.txt' })
    expect(result[1]).toEqual({ file: fileB, relativePath: 'DemoFolder/sub/b.txt' })
  })
})
