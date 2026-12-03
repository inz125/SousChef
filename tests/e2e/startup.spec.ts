import { expect, test, type Page } from '@playwright/test'
import { loginAsNewMember } from './helpers'

/** 食材を 1 つ追加し、在庫を端末に保存させる（D-17） */
async function addAndSync(page: Page) {
  await loginAsNewMember(page)
  const name = `起動確認${Date.now()}`
  await page.getByRole('button', { name: '食材を追加' }).first().click()
  await page.getByLabel('食材名').fill(name)
  await page.getByLabel('カテゴリ').selectOption({ label: '乳製品' })
  await page.getByRole('button', { name: '追加する' }).click()
  await expect(page.getByRole('listitem', { name })).toBeVisible()
  await page.reload()
  await expect(page.getByRole('listitem', { name })).toBeVisible()
  return name
}

/** 最後に使ってから 1 時間以上たった状態にする（端末に残ったログインの期限を切らす） */
async function expireStoredLogin(page: Page) {
  await page.evaluate(() => {
    const key = Object.keys(localStorage).find((k) => /^sb-.+-auth-token$/.test(k))!
    const session = JSON.parse(localStorage.getItem(key)!)
    session.expires_at = Math.floor(Date.now() / 1000) - 3600
    localStorage.setItem(key, JSON.stringify(session))
  })
}

test('ログインの更新を待たずに、最後に同期した在庫を出す（D-87）', async ({ page, context }) => {
  const name = await addAndSync(page)
  await expireStoredLogin(page)

  // ログインの更新の返事を止めておく（本番では朝の起動で約 1.6 秒かかっていた）
  let release = () => {}
  const held = new Promise<void>((resolve) => (release = resolve))
  await context.route('**/auth/v1/token**', async (route) => {
    await held
    await route.continue()
  })

  await page.reload()
  await expect(page.getByRole('heading', { level: 1, name: '在庫' })).toBeVisible({
    timeout: 2000,
  })
  await expect(page.getByRole('listitem', { name })).toBeVisible({ timeout: 2000 })

  // 更新が終わってもログイン画面にならず、そのまま使える
  release()
  await page.getByRole('link', { name: '設定' }).click()
  await page.getByRole('link', { name: '在庫' }).click()
  await expect(page.getByRole('listitem', { name })).toBeVisible()
  await expect(page.getByLabel('メールアドレス')).toHaveCount(0)
  await context.unroute('**/auth/v1/token**')
})

test('ログインの更新が通信の失敗で終わっても、ログイン画面にしない（D-87）', async ({
  page,
  context,
}) => {
  // supabase-js は通信の失敗を約 25 秒再試行してから諦める
  test.setTimeout(120_000)
  const name = await addAndSync(page)
  await expireStoredLogin(page)

  let attempts = 0
  await context.route('**/auth/v1/token**', async (route) => {
    attempts++
    await route.abort('internetdisconnected')
  })

  await page.reload()
  await expect(page.getByRole('listitem', { name })).toBeVisible({ timeout: 2000 })

  // 再試行が終わる（再試行の間隔は最大で約 13 秒なので、15 秒新しい試行が来ない）まで待ってから確かめる
  await expect
    .poll(
      async () => {
        const before = attempts
        await page.waitForTimeout(15_000)
        return attempts > 0 && attempts === before
      },
      { timeout: 80_000, intervals: [0] },
    )
    .toBe(true)
  await expect(page.getByLabel('メールアドレス')).toHaveCount(0)
  await expect(page.getByRole('listitem', { name })).toBeVisible()
  await context.unroute('**/auth/v1/token**')
})
