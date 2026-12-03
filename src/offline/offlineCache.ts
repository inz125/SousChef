// オフライン時の閲覧（D-17）。最後に取得した在庫・補完候補・★保存したレシピを端末に保存し、
// 取得できないときはそれを返す。編集は元の保存先にそのまま渡す（オフラインでは失敗する）
import type { InventoryItem } from '../domain/inventory'
import type { ShoppingItem } from '../domain/shopping'
import type { InventoryRepository } from '../inventory/InventoryRepository'
import type { RecipesRepository } from '../recipes/RecipesRepository'
import type { ShoppingRepository } from '../shopping/ShoppingRepository'

export type KeyValueStore = {
  get(key: string): string | null
  set(key: string, value: string): void
}

export function memoryStore(): KeyValueStore {
  const map = new Map<string, string>()
  return { get: (k) => map.get(k) ?? null, set: (k, v) => void map.set(k, v) }
}

/** 端末の localStorage。使えない環境（プライベートブラウズなど）では何も保存しない */
export function localStore(): KeyValueStore {
  return {
    get(key) {
      try {
        return localStorage.getItem(key)
      } catch {
        return null
      }
    },
    set(key, value) {
      try {
        localStorage.setItem(key, value)
      } catch {
        // 保存できなくてもオンライン時の動作には影響しない
      }
    },
  }
}

export type IsOnline = () => boolean

const KEYS = {
  inventory: 'souschef:inventory',
  catalog: 'souschef:catalog',
  savedDishes: 'souschef:saved-dishes',
  shopping: 'souschef:shopping',
  stocked: 'souschef:stocked-foods',
} as const

/** 端末に保存した値。ない・壊れているときは null */
function readSaved<T>(store: KeyValueStore, key: string): T | null {
  const saved = store.get(key)
  if (saved === null) return null
  try {
    return JSON.parse(saved) as T
  } catch {
    return null
  }
}

/** 最後に同期した在庫。起動時に通信を待たずに出す（D-87） */
export const savedInventory = (store: KeyValueStore) =>
  readSaved<InventoryItem[]>(store, KEYS.inventory)

/** 最後に同期した買い物リスト（D-87） */
export const savedShopping = (store: KeyValueStore) =>
  readSaved<ShoppingItem[]>(store, KEYS.shopping)

/** 最後に同期した常備食品の名前（D-87） */
export const savedStocked = (store: KeyValueStore) => readSaved<string[]>(store, KEYS.stocked)

const browserOnline: IsOnline = () => typeof navigator === 'undefined' || navigator.onLine

/**
 * 取得できたら保存し、失敗したら最後に保存した値を返す。
 * 端末がオフラインと分かっているときは通信しない（supabase-js は失敗すると再試行し、表示まで数秒かかるため）
 */
function cached<T>(store: KeyValueStore, key: string, load: () => Promise<T>, isOnline: IsOnline) {
  const fromStore = () => readSaved<T>(store, key)

  return async (): Promise<T> => {
    if (!isOnline()) {
      const saved = fromStore()
      if (saved !== null) return saved
    }
    try {
      const value = await load()
      store.set(key, JSON.stringify(value))
      return value
    } catch (error) {
      const saved = fromStore()
      if (saved === null) throw error
      return saved
    }
  }
}

export function cachedInventoryRepository(
  repo: InventoryRepository,
  store: KeyValueStore,
  isOnline: IsOnline = browserOnline,
): InventoryRepository {
  return {
    ...bindAll(repo),
    list: cached(store, KEYS.inventory, () => repo.list(), isOnline),
    catalog: cached(store, KEYS.catalog, () => repo.catalog(), isOnline),
  }
}

export function cachedRecipesRepository(
  repo: RecipesRepository,
  store: KeyValueStore,
  isOnline: IsOnline = browserOnline,
): RecipesRepository {
  return {
    ...bindAll(repo),
    savedDishes: cached(store, KEYS.savedDishes, () => repo.savedDishes(), isOnline),
  }
}

/** 買い物リストもオフラインで見られるようにする（D-72。店で電波が弱いとき） */
export function cachedShoppingRepository(
  repo: ShoppingRepository,
  store: KeyValueStore,
  isOnline: IsOnline = browserOnline,
): ShoppingRepository {
  return {
    ...bindAll(repo),
    list: cached(store, KEYS.shopping, () => repo.list(), isOnline),
    stocked: cached(store, KEYS.stocked, () => repo.stocked(), isOnline),
  }
}

/** クラスのインスタンスでもメソッドを分割代入で渡せるよう、this を固定したコピーを作る */
function bindAll<T extends object>(obj: T): T {
  const proto = Object.getPrototypeOf(obj)
  const names = new Set([
    ...Object.keys(obj),
    ...(proto === Object.prototype ? [] : Object.getOwnPropertyNames(proto)),
  ])
  const bound: Record<string, unknown> = {}
  for (const name of names) {
    if (name === 'constructor') continue
    const value = (obj as Record<string, unknown>)[name]
    bound[name] = typeof value === 'function' ? value.bind(obj) : value
  }
  return bound as T
}
