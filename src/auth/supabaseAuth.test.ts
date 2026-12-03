import { AuthApiError, AuthRetryableFetchError, type SupabaseClient } from '@supabase/supabase-js'
import { createSupabaseAuth, toSignInError } from './supabaseAuth'

describe('toSignInError（Supabase の失敗をログイン画面の理由に分ける）', () => {
  it.each([
    [
      new AuthApiError('Invalid login credentials', 400, 'invalid_credentials'),
      'invalid_credentials',
    ],
    [new AuthApiError('Email not confirmed', 400, 'email_not_confirmed'), 'email_not_confirmed'],
    [new AuthRetryableFetchError('Failed to fetch', 0), 'network'],
    [new TypeError('Load failed'), 'network'],
    [new AuthApiError('Invalid API key', 401, undefined), 'unknown'],
  ])('%s → %s', (error, reason) => {
    expect(toSignInError(error)).toMatchObject({ reason })
  })

  it('想定外の失敗は元のメッセージを持つ', () => {
    expect(toSignInError(new AuthApiError('Invalid API key', 401, undefined)).message).toBe(
      'Invalid API key',
    )
  })
})

/** 通信しない supabase-js の代わり。getSession の結果と onAuthStateChange の通知を差し替える */
function stubClient({
  storageKey = 'sb-test-auth-token',
  getSession = async () => ({ data: { session: null }, error: null }) as unknown,
}: { storageKey?: string; getSession?: () => Promise<unknown> } = {}) {
  let notify: (event: string, session: unknown) => void = () => {}
  const client = {
    auth: {
      storageKey,
      getSession,
      onAuthStateChange(cb: (event: string, session: unknown) => void) {
        notify = cb
        return { data: { subscription: { unsubscribe() {} } } }
      },
    },
  } as unknown as SupabaseClient
  return { client, notify: (event: string, session: unknown) => notify(event, session) }
}

const supabaseSession = (email: string) => ({
  access_token: 'a',
  refresh_token: 'r',
  expires_at: 0,
  user: { email },
})

describe('createSupabaseAuth の起動時の確認（D-87）', () => {
  afterEach(() => localStorage.clear())

  it('通信せずに、supabase-js が端末に保存したログインを返す', () => {
    const { client } = stubClient()
    localStorage.setItem('sb-test-auth-token', JSON.stringify(supabaseSession('me@example.com')))
    expect(createSupabaseAuth(client).storedSession()).toEqual({ email: 'me@example.com' })
  })

  it('保存がない・壊れているときは null', () => {
    const { client } = stubClient()
    expect(createSupabaseAuth(client).storedSession()).toBeNull()
    localStorage.setItem('sb-test-auth-token', '{broken')
    expect(createSupabaseAuth(client).storedSession()).toBeNull()
  })

  it('ログインの更新が通信の失敗で終わったら、ログアウト扱いにせず失敗を投げる', async () => {
    const { client } = stubClient({
      getSession: async () => ({
        data: { session: null },
        error: new AuthRetryableFetchError('Failed to fetch', 0),
      }),
    })
    await expect(createSupabaseAuth(client).getSession()).rejects.toThrow()
  })

  it('サーバがログインを無効と返したら null', async () => {
    const { client } = stubClient({
      getSession: async () => ({
        data: { session: null },
        error: new AuthApiError('Invalid Refresh Token', 400, 'refresh_token_not_found'),
      }),
    })
    expect(await createSupabaseAuth(client).getSession()).toBeNull()
  })

  it('起動時の通知（INITIAL_SESSION）は伝えず、ログアウトなどの変化だけを伝える', () => {
    const { client, notify } = stubClient()
    const listener = vi.fn()
    createSupabaseAuth(client).onSessionChange(listener)

    notify('INITIAL_SESSION', null)
    expect(listener).not.toHaveBeenCalled()

    notify('TOKEN_REFRESHED', supabaseSession('me@example.com'))
    expect(listener).toHaveBeenLastCalledWith({ email: 'me@example.com' })
    notify('SIGNED_OUT', null)
    expect(listener).toHaveBeenLastCalledWith(null)
  })
})
