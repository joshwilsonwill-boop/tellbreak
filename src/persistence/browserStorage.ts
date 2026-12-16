import type { StoragePort } from './seatStorage'

export function createBrowserStoragePort(): StoragePort | undefined {
  try {
    const storage = globalThis.localStorage
    return Object.freeze({
      getItem: (key: string) => storage.getItem(key),
      setItem: (key: string, value: string) => storage.setItem(key, value),
    })
  } catch {
    return undefined
  }
}