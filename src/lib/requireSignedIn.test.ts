import { requireSignedIn } from './requireSignedIn'

const URL_BASE = 'https://example.supabase.co'
const ANON = 'anon-key'

function setup() {
  const inner = vi.fn(async () => new Response('[]'))
  return { inner, guarded: requireSignedIn(inner, ANON) }
}

const withAuth = (bearer?: string) => ({
  headers: new Headers(
    bearer ? { Authorization: `Bearer ${bearer}`, apikey: ANON } : { apikey: ANON },
  ),
})

describe('requireSignedIn（D-87: ログインを確かめられないまま在庫などを取りに行かない）', () => {
  it.each([`${URL_BASE}/rest/v1/inventory_items`, `${URL_BASE}/functions/v1/suggest-meals`])(
    'ログインなし（匿名の鍵）で %s を呼ぶと通信の失敗として扱い、送らない',
    async (url) => {
      const { inner, guarded } = setup()
      await expect(guarded(url, withAuth(ANON))).rejects.toBeInstanceOf(TypeError)
      await expect(guarded(url, withAuth())).rejects.toBeInstanceOf(TypeError)
      expect(inner).not.toHaveBeenCalled()
    },
  )

  it('ログイン中ならそのまま送る', async () => {
    const { inner, guarded } = setup()
    await guarded(`${URL_BASE}/rest/v1/inventory_items`, withAuth('user-jwt'))
    expect(inner).toHaveBeenCalledTimes(1)
  })

  it('ログイン（/auth/v1）は匿名の鍵でも送る', async () => {
    const { inner, guarded } = setup()
    await guarded(`${URL_BASE}/auth/v1/token?grant_type=password`, withAuth(ANON))
    expect(inner).toHaveBeenCalledTimes(1)
  })
})
