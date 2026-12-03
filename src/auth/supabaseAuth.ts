import {
  isAuthApiError,
  isAuthRetryableFetchError,
  type Session as SupabaseSession,
  type SupabaseClient,
} from '@supabase/supabase-js'
import { SignInError, type AuthApi, type Session } from './AuthApi'

const toSession = (s: SupabaseSession | null): Session | null =>
  s?.user.email ? { email: s.user.email } : null

/** fetch 自体の失敗（電波が弱い・オフライン）。サーバがログインを無効と返したのとは分ける */
const isNetworkError = (error: unknown) =>
  isAuthRetryableFetchError(error) || error instanceof TypeError

/** Supabase の失敗を理由ごとに分ける。分からないものは元のメッセージを残す */
export function toSignInError(error: unknown): SignInError {
  const message = error instanceof Error ? error.message : String(error)
  if (isAuthApiError(error)) {
    if (error.code === 'invalid_credentials') return new SignInError('invalid_credentials', message)
    if (error.code === 'email_not_confirmed') return new SignInError('email_not_confirmed', message)
  } else if (isNetworkError(error)) {
    // fetch 自体の失敗（Safari は "Load failed"、Chrome は "Failed to fetch"）
    return new SignInError('network', message)
  }
  return new SignInError('unknown', message)
}

/** supabase-js がログインを保存している localStorage のキー（`sb-<プロジェクト>-auth-token`） */
const storageKeyOf = (client: SupabaseClient) =>
  (client.auth as unknown as { storageKey: string }).storageKey

export function createSupabaseAuth(client: SupabaseClient): AuthApi {
  return {
    storedSession() {
      try {
        const saved = localStorage.getItem(storageKeyOf(client))
        return saved ? toSession(JSON.parse(saved) as SupabaseSession) : null
      } catch {
        return null
      }
    },
    async getSession() {
      // 期限が切れていると、更新の通信が終わるまで返らない（通信の失敗は約 25 秒再試行する）
      const { data, error } = await client.auth.getSession()
      if (!data.session && error && isNetworkError(error)) throw error
      return toSession(data.session)
    },
    onSessionChange(listener) {
      const { data } = client.auth.onAuthStateChange((event, s) => {
        // 起動時の通知は getSession と同じ内容で、通信の失敗でも null が届くので伝えない（D-87）
        if (event === 'INITIAL_SESSION') return
        listener(toSession(s))
      })
      return () => data.subscription.unsubscribe()
    },
    async signIn(email, password) {
      // ユーザーは管理者が事前に登録する（サインアップは無効。D-16）
      const { error } = await client.auth
        .signInWithPassword({ email, password })
        .catch((e: unknown) => ({ error: e }))
      if (error) throw toSignInError(error)
    },
    async signOut() {
      const { error } = await client.auth.signOut()
      if (error) throw error
    },
  }
}
