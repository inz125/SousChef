/**
 * 在庫などのデータ（/rest/v1）と提案（/functions/v1）は、ログインしたメンバーだけが読める（RLS）。
 * supabase-js はログインの更新が通信の失敗で終わると匿名の鍵で送り、空の一覧が返って
 * 端末に残した最後の内容を上書きしてしまう。そのときは送らずに通信の失敗として扱い、
 * 最後の内容を出し続ける（D-17・D-87）
 */
export function requireSignedIn(inner: typeof fetch, anonKey: string): typeof fetch {
  return async (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    if (/\/(rest|functions)\/v1\//.test(url)) {
      const auth = new Headers(init?.headers).get('Authorization')
      if (!auth || auth === `Bearer ${anonKey}`) {
        throw new TypeError('ログインを確かめられないため送りませんでした')
      }
    }
    return inner(input, init)
  }
}
