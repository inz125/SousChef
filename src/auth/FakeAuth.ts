import { SignInError, type AuthApi, type Session } from './AuthApi'

/** 起動時のログインの確認の結果。'network' は通信の失敗（ログアウトではない。D-87） */
type SessionCheckResult = Session | null | 'network'

/** テスト用のインメモリ認証 */
export class FakeAuth implements AuthApi {
  private session: Session | null
  private readonly users: Record<string, string>
  private readonly listeners = new Set<(s: Session | null) => void>()
  private nextFailure: SignInError | null = null
  private readonly sessionCheck: 'immediate' | 'pending'
  private finishCheck: ((result: SessionCheckResult) => void) | null = null

  /**
   * sessionCheck: 'pending' なら getSession は finishSessionCheck を呼ぶまで返らない
   * （ログインの更新に時間がかかる・通信が失敗する起動の再現用。D-87）
   */
  constructor(
    opts: {
      signedInAs?: string
      users?: Record<string, string>
      sessionCheck?: 'immediate' | 'pending'
    } = {},
  ) {
    this.session = opts.signedInAs ? { email: opts.signedInAs } : null
    this.users = opts.users ?? {}
    this.sessionCheck = opts.sessionCheck ?? 'immediate'
  }

  storedSession() {
    return this.session
  }

  async getSession() {
    if (this.sessionCheck === 'immediate') return this.session
    const result = await new Promise<SessionCheckResult>((resolve) => (this.finishCheck = resolve))
    if (result === 'network') throw new Error('Failed to fetch')
    this.session = result
    return result
  }

  /** 'pending' の getSession を終わらせる */
  finishSessionCheck(result: SessionCheckResult) {
    this.finishCheck?.(result)
  }

  onSessionChange(listener: (s: Session | null) => void) {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  /** 次のログインを指定の理由で失敗させる（パスワード違い以外の失敗の再現用） */
  failNextSignIn(error: SignInError) {
    this.nextFailure = error
  }

  async signIn(email: string, password: string) {
    const failure = this.nextFailure
    this.nextFailure = null
    if (failure) throw failure
    if (this.users[email] !== password)
      throw new SignInError('invalid_credentials', 'Invalid login credentials')
    this.setSession({ email })
  }

  async signOut() {
    this.setSession(null)
  }

  private setSession(session: Session | null) {
    this.session = session
    this.listeners.forEach((l) => l(session))
  }
}
