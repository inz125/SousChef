import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { InventoryItem } from '../domain/inventory'
import { FakeInventoryRepository } from '../inventory/FakeInventoryRepository'
import { FakeShoppingRepository } from '../shopping/FakeShoppingRepository'
import { categoryIllustration, illustrationFor } from '../illustrations/illustrations'
import { memoryStore, type KeyValueStore } from '../offline/offlineCache'
import { FakeRecipesRepository } from '../recipes/FakeRecipesRepository'
import { FakeMealsApi, SAMPLE_SUGGESTIONS } from './FakeMealsApi'
import { saveLastSuggestions } from './lastSuggestions'
import { MealPlanner } from './mealPlanner'
import { outlineOf, type MealConditions } from './MealsApi'
import { MealsScreen } from './MealsScreen'

const item = (name: string, expiresOn: string | null): InventoryItem => ({
  id: crypto.randomUUID(),
  name,
  category: 'meat',
  location: 'fridge',
  quantity: 'enough',
  expiresOn,
  expiresOnEstimated: false,
  thawedOn: null,
})

function setup(
  api = new FakeMealsApi(),
  store: KeyValueStore = memoryStore(),
  inventory = new FakeInventoryRepository([
    item('キャベツ', '2026-11-03'),
    item('鶏もも肉', '2026-10-26'),
  ]),
  recipes = new FakeRecipesRepository(),
  // 同じ planner で描き直すとタブの移動、新しく作るとアプリの開き直し（D-63）
  planner = new MealPlanner(api, store),
) {
  const view = render(
    <MealsScreen
      planner={planner}
      inventory={inventory}
      recipes={recipes}
      shopping={new FakeShoppingRepository()}
      today="2026-10-25"
    />,
  )
  return { api, inventory, recipes, store, planner, view, user: userEvent.setup() }
}

const FIRST = '鶏の照り焼き・キャベツの浅漬け・わかめの味噌汁'

type User = ReturnType<typeof userEvent.setup>

type Answers = {
  minutes?: string
  shopping?: string
  rice?: string
  noodle?: string
  mustUse?: string[]
  soup?: string
  sideDish?: string
  side?: string
  mood?: string
}

const heading = (name: string) => screen.findByRole('heading', { name })
/** 確認画面の答えの行（D-53） */
const row = (label: string) => screen.getByRole('button', { name: new RegExp(`^${label}`) })
const radio = (name: string) => screen.getByRole('radio', { name })

/** インタビューに答えて確認まで進む（D-53）。指定しない質問は選ばれている答えのまま進む */
async function answer(user: User, a: Answers = {}) {
  await heading('調理時間はどのくらい？')
  await user.click(a.minutes ? radio(a.minutes) : checkedRadio())
  await heading('食材を買い足してもいい？')
  await user.click(a.shopping ? radio(a.shopping) : checkedRadio())
  await heading('ご飯は炊いてある？')
  await user.click(a.rice ? radio(a.rice) : checkedRadio())
  if (a.noodle) {
    await heading('主食の麺はどれにする？')
    await user.click(radio(a.noodle))
  }
  const next = await screen.findByRole('heading', { name: /使いたい食材はある？|汁物はつける？/ })
  if (next.textContent === '使いたい食材はある？') {
    for (const name of a.mustUse ?? []) {
      await user.click(screen.getByRole('checkbox', { name }))
    }
    await user.click(screen.getByRole('button', { name: '次へ' }))
  }
  await heading('汁物はつける？')
  await user.click(a.soup ? radio(a.soup) : checkedRadio())
  if (a.noodle) {
    await heading('副菜はつける？')
    await user.click(a.sideDish ? radio(a.sideDish) : checkedRadio())
  }
  if (a.sideDish !== 'なし') {
    await heading('副菜はレンジで作る？')
    await user.click(a.side ? radio(a.side) : checkedRadio())
  }
  await heading('気分やリクエストはある？')
  if (a.mood)
    await user.type(screen.getByRole('textbox', { name: '気分やリクエストはある？' }), a.mood)
  await user.click(screen.getByRole('button', { name: '次へ' }))
  await heading('この条件で提案します')
}

function checkedRadio() {
  const checked = screen.getAllByRole('radio').find((r) => (r as HTMLInputElement).checked)
  if (!checked) throw new Error('選ばれている答えがありません')
  return checked
}

/** インタビューに答えて提案してもらう */
async function suggest(user: User, a: Answers = {}) {
  await answer(user, a)
  await user.click(screen.getByRole('button', { name: '献立を提案してもらう' }))
}

describe('MealsScreen インタビュー（D-53）', () => {
  it('前回の結果がなければ質問 1 から始まり、何問目かが分かる', async () => {
    setup()
    expect(await heading('調理時間はどのくらい？')).toBeInTheDocument()
    expect(screen.getByText('1 / 9')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '戻る' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'やめる' })).not.toBeInTheDocument()
  })

  it('既定は 30 分・在庫のみ・汁物あり・どちらでも。答えた条件で提案を依頼する', async () => {
    const { api, user } = setup()
    await heading('調理時間はどのくらい？')
    expect(radio('30 分')).toBeChecked()
    await user.click(radio('指定なし'))
    expect(radio('在庫のみ')).toBeChecked()
    await user.click(radio('買い足し OK'))
    expect(radio('炊いてある')).toBeChecked()
    await user.click(radio('炊いてある'))
    await heading('使いたい食材はある？')
    expect(screen.getByText('5 / 9')).toBeInTheDocument()
    await user.click(screen.getByRole('checkbox', { name: '鶏もも肉' }))
    await user.click(screen.getByRole('button', { name: '次へ' }))
    expect(radio('あり')).toBeChecked()
    await user.click(radio('なし'))
    expect(radio('どちらでも')).toBeChecked()
    await user.click(radio('どちらでも'))
    await user.type(
      screen.getByRole('textbox', { name: '気分やリクエストはある？' }),
      '和食でさっぱり',
    )
    await user.click(screen.getByRole('button', { name: '次へ' }))

    const confirm = (await heading('この条件で提案します')).closest('section')!
    expect(
      within(confirm)
        .getAllByRole('button', { name: /^(調理時間|食材|ご飯|使いたい食材|汁物|副菜|気分)/ })
        .map((b) => b.textContent),
    ).toEqual([
      '調理時間指定なし',
      '食材買い足し OK',
      'ご飯炊いてある',
      '使いたい食材鶏もも肉',
      '汁物なし',
      '副菜どちらでも',
      '気分和食でさっぱり',
    ])
    await user.click(screen.getByRole('button', { name: '献立を提案してもらう' }))

    expect(api.calls).toEqual([
      {
        maxMinutes: null,
        allowShopping: true,
        riceCooked: true,
        noodle: null,
        soup: false,
        sideDish: true,
        sideMicrowave: false,
        mood: '和食でさっぱり',
        mustUse: ['鶏もも肉'],
      },
    ])
    expect(await screen.findAllByRole('article')).toHaveLength(3)
    expect(screen.queryByRole('heading', { name: 'この条件で提案します' })).not.toBeInTheDocument()
  })

  it('使いたい食材・気分を指定しなければ確認に「なし」と出す', async () => {
    const { user } = setup()
    await answer(user)
    expect(screen.getByRole('button', { name: /^使いたい食材/ })).toHaveTextContent(
      '使いたい食材なし',
    )
    expect(screen.getByRole('button', { name: /^気分/ })).toHaveTextContent('気分なし')
  })

  it('使いたい食材は期限が近い順に、残り日数と色つきで並べ、最初は何も選ばない', async () => {
    const inventory = new FakeInventoryRepository([
      item('豆腐', '2026-10-30'),
      item('ツナ缶', null),
      { ...item('牛乳', '2026-10-27'), expiresOnEstimated: true },
      item('鶏むね肉', '2026-10-25'),
      item('ひき肉', '2026-10-24'),
    ])
    const { user } = setup(undefined, undefined, inventory)
    await user.click(radio('30 分'))
    await user.click(radio('在庫のみ'))
    await user.click(radio('炊いてある'))
    await heading('使いたい食材はある？')

    const boxes = screen.getAllByRole('checkbox')
    expect(boxes.map((b) => [b.getAttribute('name'), (b as HTMLInputElement).checked])).toEqual([
      ['ひき肉', false],
      ['鶏むね肉', false],
      ['牛乳', false],
      ['豆腐', false],
      ['ツナ缶', false],
    ])
    expect(boxes.map((b) => b.closest('label')!.querySelector('.days-left')?.textContent)).toEqual([
      '1 日過ぎ',
      '今日まで',
      'あと 2 日・目安',
      'あと 5 日',
      undefined,
    ])
    expect(boxes.map((b) => b.closest('label')!.dataset.expiry)).toEqual([
      'expired',
      'soon',
      'soon',
      'ok',
      'unknown',
    ])
    expect(screen.getByRole('checkbox', { name: '牛乳' })).toHaveAccessibleDescription(
      'あと 2 日・目安',
    )
  })

  it('使いたい食材はイラストつきでホーム画面風に並べ、期限のバッジと「少ない」は出さない（D-57）', async () => {
    const inventory = new FakeInventoryRepository([
      { ...item('牛乳', '2026-10-24'), quantity: 'low' },
      item('ちくわ', null),
    ])
    const { user } = setup(undefined, undefined, inventory)
    await user.click(radio('30 分'))
    await user.click(radio('在庫のみ'))
    await user.click(radio('炊いてある'))
    await heading('使いたい食材はある？')

    const milk = screen.getByRole('checkbox', { name: '牛乳' }).closest('label')!
    expect(milk.closest('.food-grid')).not.toBeNull()
    expect(milk.querySelector('img')).toHaveAttribute('src', illustrationFor('牛乳'))
    expect(milk.querySelector('.expiry-badge')).toBeNull()
    expect(milk).not.toHaveTextContent('少ない')
    const chikuwa = screen.getByRole('checkbox', { name: 'ちくわ' }).closest('label')!
    // 対応表にない食材はカテゴリの絵（D-80）
    expect(chikuwa).not.toHaveTextContent('作成中')
    expect(chikuwa.querySelector('img')).toHaveAttribute('src', categoryIllustration('meat'))

    await user.click(milk)
    expect(screen.getByRole('checkbox', { name: '牛乳' })).toBeChecked()
    await user.click(milk)
    expect(screen.getByRole('checkbox', { name: '牛乳' })).not.toBeChecked()
  })

  it('同じ名前の食材は 1 つだけ、期限が近い方で表示する', async () => {
    const inventory = new FakeInventoryRepository([
      { ...item('鶏もも肉', '2026-11-20'), location: 'freezer' },
      item('鶏もも肉', '2026-10-26'),
    ])
    const { user } = setup(undefined, undefined, inventory)
    await user.click(radio('30 分'))
    await user.click(radio('在庫のみ'))
    await user.click(radio('炊いてある'))
    await heading('使いたい食材はある？')
    expect(screen.getAllByRole('checkbox')).toHaveLength(1)
    expect(screen.getByRole('checkbox', { name: '鶏もも肉' })).toHaveAccessibleDescription(
      'あと 1 日',
    )
  })

  it('在庫が空なら使いたい食材を飛ばし（戻るときも）、何問目かはそのまま', async () => {
    const { api, user } = setup(undefined, undefined, new FakeInventoryRepository([]))
    await user.click(radio('30 分'))
    await user.click(radio('在庫のみ'))
    await user.click(radio('炊いてある'))
    await heading('汁物はつける？')
    expect(screen.getByText('6 / 9')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: '戻る' }))
    expect(await heading('ご飯は炊いてある？')).toBeInTheDocument()
    await user.click(radio('炊いてある'))
    await user.click(radio('あり'))
    await user.click(radio('どちらでも'))
    await user.click(screen.getByRole('button', { name: '次へ' }))
    expect(screen.getByRole('button', { name: /^使いたい食材/ })).toHaveTextContent(
      '使いたい食材なし',
    )
    await user.click(screen.getByRole('button', { name: '献立を提案してもらう' }))
    expect(api.calls[0].mustUse).toEqual([])
  })

  it('「戻る」で 1 つ前の質問に戻り、答えは残っている', async () => {
    const { user } = setup()
    await user.click(radio('15 分'))
    await user.click(radio('買い足し OK'))
    await user.click(radio('炊いてある'))
    await heading('使いたい食材はある？')
    await user.click(screen.getByRole('checkbox', { name: 'キャベツ' }))
    await user.click(screen.getByRole('button', { name: '戻る' }))
    expect(await heading('ご飯は炊いてある？')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: '戻る' }))
    expect(await heading('食材を買い足してもいい？')).toBeInTheDocument()
    expect(radio('買い足し OK')).toBeChecked()
    await user.click(screen.getByRole('button', { name: '戻る' }))
    expect(radio('15 分')).toBeChecked()
    await user.click(radio('15 分'))
    await user.click(radio('買い足し OK'))
    await user.click(radio('炊いてある'))
    expect(await screen.findByRole('checkbox', { name: 'キャベツ' })).toBeChecked()
  })

  it('確認で答えの行をタップするとその質問を開き、答えると確認へ戻る（D-77）', async () => {
    const { api, user } = setup()
    await answer(user, { mood: '和食' })
    await user.click(screen.getByRole('button', { name: /^汁物/ }))
    expect(await heading('汁物はつける？')).toBeInTheDocument()
    await user.click(radio('なし'))
    await heading('この条件で提案します')
    expect(screen.getByRole('button', { name: /^汁物/ })).toHaveTextContent('汁物なし')
    await user.click(screen.getByRole('button', { name: '献立を提案してもらう' }))
    expect(api.calls[0]).toMatchObject({ soup: false, mood: '和食' })
  })

  it('提案に失敗したら確認に留まり、答えは残る', async () => {
    const api = new FakeMealsApi()
    api.error = '今日の提案回数の上限に達しました。明日また使えます'
    const { user } = setup(api)
    await answer(user, { mood: '和食' })
    await user.click(screen.getByRole('button', { name: '献立を提案してもらう' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('今日の提案回数の上限に達しました')
    expect(screen.getByRole('heading', { name: 'この条件で提案します' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /^気分/ })).toHaveTextContent('気分和食')
  })
})

const staple = (name: string): InventoryItem => ({ ...item(name, null), category: 'staple' })

/** 前回の条件を保存した端末で開く */
function setupWithLast(conditions: Partial<MealConditions>, stock: InventoryItem[]) {
  const store = memoryStore()
  saveLastSuggestions(store, {
    conditions: {
      maxMinutes: 30,
      allowShopping: false,
      riceCooked: true,
      noodle: null,
      soup: true,
      sideDish: true,
      sideMicrowave: false,
      mood: '',
      mustUse: [],
      ...conditions,
    },
    plans: SAMPLE_SUGGESTIONS.map((s) => ({ outline: outlineOf(s), recipe: s })),
  })
  return setup(undefined, store, new FakeInventoryRepository(stock))
}

const radioNames = () => screen.getAllByRole('radio').map((r) => r.closest('label')!.textContent)

describe('MealsScreen ご飯と麺（D-54）', () => {
  it('ご飯は質問 3。初回は「炊いてある」で、炊いてあれば麺と副菜の有無を聞かずに提案する', async () => {
    const { api, user } = setup()
    await user.click(radio('30 分'))
    await user.click(radio('在庫のみ'))
    expect(await heading('ご飯は炊いてある？')).toBeInTheDocument()
    expect(screen.getByText('3 / 9')).toBeInTheDocument()
    expect(radio('炊いてある')).toBeChecked()
    await user.click(radio('炊いてある'))
    expect(await heading('使いたい食材はある？')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: '次へ' }))
    await user.click(radio('あり'))
    expect(await heading('副菜はレンジで作る？')).toBeInTheDocument()
    await user.click(radio('どちらでも'))
    await user.click(screen.getByRole('button', { name: '次へ' }))
    expect(screen.getByRole('button', { name: /^ご飯/ })).toHaveTextContent('ご飯炊いてある')
    expect(screen.queryByRole('button', { name: /^副菜の有無/ })).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: '献立を提案してもらう' }))
    expect(api.calls[0]).toMatchObject({ riceCooked: true, noodle: null, sideDish: true })
  })

  it('炊いてなくて買い足し OK なら麺を 3 つから選び、副菜の有無も聞く', async () => {
    const { api, user } = setup()
    await user.click(radio('30 分'))
    await user.click(radio('買い足し OK'))
    await user.click(radio('炊いてない'))
    expect(await heading('主食の麺はどれにする？')).toBeInTheDocument()
    expect(screen.getByText('4 / 9')).toBeInTheDocument()
    expect(radioNames()).toEqual(['うどん', 'パスタ', 'そば'])
    expect(screen.queryByRole('radio', { checked: true })).not.toBeInTheDocument()
    await user.click(radio('うどん'))
    await heading('使いたい食材はある？')
    await user.click(screen.getByRole('button', { name: '次へ' }))
    await user.click(radio('なし'))
    expect(await heading('副菜はつける？')).toBeInTheDocument()
    expect(screen.getByText('7 / 9')).toBeInTheDocument()
    expect(radio('あり')).toBeChecked()
    await user.click(radio('あり'))
    expect(await heading('副菜はレンジで作る？')).toBeInTheDocument()
    await user.click(radio('どちらでも'))
    await user.click(screen.getByRole('button', { name: '次へ' }))
    expect(screen.getByRole('button', { name: /^ご飯/ })).toHaveTextContent(
      'ご飯炊いてない（うどん）',
    )
    expect(screen.getByRole('button', { name: /^副菜の有無/ })).toHaveTextContent('副菜の有無あり')
    await user.click(screen.getByRole('button', { name: '献立を提案してもらう' }))
    expect(api.calls[0]).toMatchObject({ riceCooked: false, noodle: 'udon', sideDish: true })
  })

  it('副菜なしなら副菜のレンジを飛ばす（戻るときも）', async () => {
    const { api, user } = setup()
    await answer(user, {
      shopping: '買い足し OK',
      rice: '炊いてない',
      noodle: 'パスタ',
      sideDish: 'なし',
    })
    expect(screen.getByRole('button', { name: /^副菜の有無/ })).toHaveTextContent('副菜の有無なし')
    expect(
      screen.queryByRole('button', { name: /^副菜$|^副菜(どちらでも|レンジで)/ }),
    ).not.toBeInTheDocument()
    // 確認画面から開いた質問の「戻る」は確認画面へ戻る（D-77）
    await user.click(screen.getByRole('button', { name: /^気分/ }))
    await heading('気分やリクエストはある？')
    await user.click(screen.getByRole('button', { name: '戻る' }))
    await heading('この条件で提案します')
    await user.click(screen.getByRole('button', { name: /^副菜の有無/ }))
    await user.click(radio('なし'))
    await heading('この条件で提案します')
    await user.click(screen.getByRole('button', { name: '献立を提案してもらう' }))
    expect(api.calls[0]).toMatchObject({ riceCooked: false, noodle: 'pasta', sideDish: false })
  })

  it('在庫のみなら在庫にある麺だけを出す（焼きそばはそばにしない）', async () => {
    const { user } = setup(
      undefined,
      undefined,
      new FakeInventoryRepository([staple('冷凍うどん'), staple('焼きそば麺')]),
    )
    await user.click(radio('30 分'))
    await user.click(radio('在庫のみ'))
    await user.click(radio('炊いてない'))
    await heading('主食の麺はどれにする？')
    expect(radioNames()).toEqual(['うどん'])
  })

  it('在庫を読み込むまでは麺を判定せず「読み込んでいます」と表示する', async () => {
    const inventory = new FakeInventoryRepository([staple('冷凍うどん')])
    let release = () => {}
    const loaded = inventory.list.bind(inventory)
    inventory.list = () => new Promise((resolve) => (release = () => resolve(loaded())))
    const { user } = setup(undefined, undefined, inventory)
    await user.click(radio('30 分'))
    await user.click(radio('在庫のみ'))
    await user.click(radio('炊いてない'))
    await heading('主食の麺はどれにする？')
    expect(screen.getByText('在庫を読み込んでいます…')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '次へ' })).not.toBeInTheDocument()
    await act(async () => release())
    expect(await screen.findByRole('radio', { name: 'うどん' })).toBeInTheDocument()
  })

  it('在庫のみで麺がなければ「主食なし」と知らせ、「次へ」で進み、副菜の有無は聞かない', async () => {
    const { api, user } = setup()
    await user.click(radio('30 分'))
    await user.click(radio('在庫のみ'))
    await user.click(radio('炊いてない'))
    await heading('主食の麺はどれにする？')
    expect(screen.getByText('在庫に麺がありません。主食なしで提案します')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: '次へ' }))
    await heading('使いたい食材はある？')
    await user.click(screen.getByRole('button', { name: '次へ' }))
    await user.click(radio('あり'))
    expect(await heading('副菜はレンジで作る？')).toBeInTheDocument()
    await user.click(radio('どちらでも'))
    await user.click(screen.getByRole('button', { name: '次へ' }))
    expect(screen.getByRole('button', { name: /^ご飯/ })).toHaveTextContent(
      'ご飯炊いてない（主食なし）',
    )
    await user.click(screen.getByRole('button', { name: '献立を提案してもらう' }))
    expect(api.calls[0]).toMatchObject({ riceCooked: false, noodle: null, sideDish: true })
  })

  it('前回「炊いてない・パスタ・副菜なし」なら、その答えを選んでおく', async () => {
    const { user } = setupWithLast(
      { allowShopping: true, riceCooked: false, noodle: 'pasta', sideDish: false },
      [],
    )
    await user.click(screen.getByRole('button', { name: '新規で提案' }))
    await heading('この条件で提案します')
    expect(row('ご飯')).toHaveTextContent('炊いてない（パスタ）')
    expect(row('副菜の有無')).toHaveTextContent('なし')
    // 麺は「ご飯」の行から開いて聞き直す（D-77）
    await user.click(row('ご飯'))
    expect(radio('炊いてない')).toBeChecked()
    await user.click(radio('炊いてない'))
    expect(radio('パスタ')).toBeChecked()
    await user.click(radio('パスタ'))
    expect(radio('なし')).toBeChecked()
  })

  it('在庫のみで前回の麺が在庫になければ、どれも選ばない', async () => {
    const { user } = setupWithLast({ riceCooked: false, noodle: 'pasta' }, [staple('ゆでうどん')])
    await user.click(screen.getByRole('button', { name: '新規で提案' }))
    await user.click(row('ご飯'))
    await user.click(radio('炊いてない'))
    await heading('主食の麺はどれにする？')
    expect(radioNames()).toEqual(['うどん'])
    expect(radio('うどん')).not.toBeChecked()
  })

  it('戻って「炊いてある」に変えたら、麺と副菜の答えは外す', async () => {
    const { api, user } = setup()
    await answer(user, {
      shopping: '買い足し OK',
      rice: '炊いてない',
      noodle: 'そば',
      sideDish: 'なし',
    })
    // 確認画面の行から開いた質問は、答えると続きの質問（副菜のレンジ）だけ聞いて確認画面に戻る（D-77）
    await user.click(row('ご飯'))
    await user.click(radio('炊いてある'))
    expect(await heading('副菜はレンジで作る？')).toBeInTheDocument()
    await user.click(radio('どちらでも'))
    await heading('この条件で提案します')
    await user.click(screen.getByRole('button', { name: '献立を提案してもらう' }))
    expect(api.calls[0]).toMatchObject({ riceCooked: true, noodle: null, sideDish: true })
  })

  it('戻って「在庫のみ」に変えたら、在庫にない麺の答えは外す', async () => {
    const { api, user } = setup()
    await answer(user, {
      shopping: '買い足し OK',
      rice: '炊いてない',
      noodle: 'そば',
      sideDish: 'なし',
    })
    await user.click(screen.getByRole('button', { name: /^食材/ }))
    await user.click(radio('在庫のみ'))
    await heading('この条件で提案します')
    expect(screen.getByRole('button', { name: /^ご飯/ })).toHaveTextContent(
      '炊いてない（主食なし）',
    )
    await user.click(screen.getByRole('button', { name: /^ご飯/ }))
    await user.click(radio('炊いてない'))
    expect(
      await screen.findByText('在庫に麺がありません。主食なしで提案します'),
    ).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: '次へ' }))
    await heading('副菜はレンジで作る？')
    await user.click(radio('どちらでも'))
    await heading('この条件で提案します')
    await user.click(screen.getByRole('button', { name: '献立を提案してもらう' }))
    expect(api.calls[0]).toMatchObject({ allowShopping: false, noodle: null, sideDish: true })
  })

  it('副菜も汁物もない案は主菜だけを表示し、レシピに段取りのコツを出さない', async () => {
    const api = new FakeMealsApi()
    api.result = SAMPLE_SUGGESTIONS.map((s) => ({ ...s, side: null, soup: null }))
    const { user } = setup(api)
    await suggest(user, {
      shopping: '買い足し OK',
      rice: '炊いてない',
      noodle: 'うどん',
      soup: 'なし',
      sideDish: 'なし',
    })
    const card = await screen.findByRole('article', { name: '鶏の照り焼き' })
    expect(card).not.toHaveTextContent('＋')
    await user.click(within(card).getByRole('button', { name: /のレシピを見る$/ }))
    const dialog = screen.getByRole('dialog', { name: '鶏の照り焼き' })
    expect(within(dialog).queryByRole('region', { name: /^副菜/ })).not.toBeInTheDocument()
    expect(dialog).not.toHaveTextContent('段取り')
    await user.click(within(dialog).getByRole('button', { name: '作った' }))
    expect(await screen.findByRole('dialog', { name: '使った食材' })).toBeInTheDocument()
  })

  it('副菜なし・汁物ありの案は主菜と汁物を表示する', async () => {
    const api = new FakeMealsApi()
    api.result = SAMPLE_SUGGESTIONS.map((s) => ({ ...s, side: null }))
    const { user } = setup(api)
    await suggest(user, {
      shopping: '買い足し OK',
      rice: '炊いてない',
      noodle: 'うどん',
      sideDish: 'なし',
    })
    const card = await screen.findByRole('article', { name: '鶏の照り焼き・わかめの味噌汁' })
    expect(card).toHaveTextContent('＋ わかめの味噌汁')
    await user.click(within(card).getByRole('button', { name: /のレシピを見る$/ }))
    expect(screen.getByRole('dialog', { name: '鶏の照り焼き' })).toHaveTextContent('段取り')
  })
})

describe('MealsScreen 前回の結果があるとき（D-53）', () => {
  async function withLast() {
    const store = memoryStore()
    const first = setup(undefined, store)
    await suggest(first.user, {
      minutes: '15 分',
      shopping: '買い足し OK',
      mustUse: ['キャベツ'],
      soup: 'なし',
      side: 'レンジで',
      mood: '和食',
    })
    await screen.findAllByRole('article')
    first.view.unmount()
    return setup(undefined, store)
  }

  it('結果と「新規で提案」を出し、インタビューは出さない', async () => {
    await withLast()
    expect(screen.getAllByRole('article')).toHaveLength(3)
    expect(screen.getByRole('button', { name: '新規で提案' })).toBeInTheDocument()
    expect(
      screen.queryByRole('heading', { name: '調理時間はどのくらい？' }),
    ).not.toBeInTheDocument()
  })

  it('「新規で提案」で確認画面から始め、前回の答えのまま提案できる。使いたい食材と気分は空（D-77）', async () => {
    const { api, user } = await withLast()
    // 要約は表示中の案を提案したときの条件（D-86）
    expect(screen.getByTestId('conditions-summary')).toHaveTextContent(
      '15 分・買い足し OK・ご飯あり・使う: キャベツ・汁物なし・副菜はレンジで・気分: 和食',
    )
    await user.click(screen.getByRole('button', { name: '新規で提案' }))
    expect(screen.queryAllByRole('article')).toHaveLength(0)
    expect(await heading('この条件で提案します')).toBeInTheDocument()
    expect(row('調理時間')).toHaveTextContent('15 分')
    expect(row('使いたい食材')).toHaveTextContent('なし')
    expect(row('気分')).toHaveTextContent('なし')
    expect(
      within(screen.getByRole('region', { name: '献立の条件' }))
        .getAllByRole('button')
        .filter((b) => !b.closest('li'))
        .map((b) => b.textContent),
    ).toEqual(['やめる', '献立を提案してもらう'])

    await user.click(screen.getByRole('button', { name: '献立を提案してもらう' }))
    expect(api.calls[0]).toEqual({
      maxMinutes: 15,
      allowShopping: true,
      riceCooked: true,
      noodle: null,
      soup: false,
      sideDish: true,
      sideMicrowave: true,
      mood: '',
      mustUse: [],
    })
    // 新しい条件で提案したら要約も変わる（D-86）
    await screen.findAllByRole('article')
    expect(screen.getByTestId('conditions-summary')).toHaveTextContent(
      /^15 分・買い足し OK・ご飯あり・汁物なし・副菜はレンジで$/,
    )
  })

  it('確認画面の行から開いた質問は、答えると確認画面に戻る（D-77）', async () => {
    const { user } = await withLast()
    await user.click(screen.getByRole('button', { name: '新規で提案' }))
    await user.click(row('調理時間'))
    await heading('調理時間はどのくらい？')
    await user.click(radio('30 分'))
    await heading('この条件で提案します')
    expect(row('調理時間')).toHaveTextContent('30 分')

    await user.click(row('使いたい食材'))
    await user.click(screen.getByRole('checkbox', { name: 'キャベツ' }))
    await user.click(screen.getByRole('button', { name: '次へ' }))
    await heading('この条件で提案します')
    expect(row('使いたい食材')).toHaveTextContent('キャベツ')

    await user.click(row('気分'))
    await user.type(screen.getByRole('textbox', { name: '気分やリクエストはある？' }), '中華')
    await user.click(screen.getByRole('button', { name: '次へ' }))
    expect(row('気分')).toHaveTextContent('中華')
  })

  it('確認画面から開いた質問の「戻る」は、答えを変えずに確認画面へ戻る（D-77）', async () => {
    const { user } = await withLast()
    await user.click(screen.getByRole('button', { name: '新規で提案' }))
    await user.click(row('使いたい食材'))
    await user.click(screen.getByRole('checkbox', { name: 'キャベツ' }))
    await user.click(screen.getByRole('button', { name: '戻る' }))
    await heading('この条件で提案します')
    expect(row('使いたい食材')).toHaveTextContent('なし')
  })

  it('ご飯を「炊いてない」に変えると、麺 → 副菜の有無 → 副菜のレンジを聞いて確認画面に戻る（D-77）', async () => {
    const { user } = await withLast()
    await user.click(screen.getByRole('button', { name: '新規で提案' }))
    await user.click(row('ご飯'))
    await user.click(radio('炊いてない'))
    await heading('主食の麺はどれにする？')
    await user.click(radio('パスタ'))
    await heading('副菜はつける？')
    await user.click(radio('あり'))
    await heading('副菜はレンジで作る？')
    await user.click(radio('どちらでも'))
    await heading('この条件で提案します')
    expect(row('ご飯')).toHaveTextContent('炊いてない（パスタ）')
    expect(row('副菜の有無')).toHaveTextContent('あり')
  })

  it('「やめる」で前回の結果に戻り、保存した条件は変えない', async () => {
    const { api, user } = await withLast()
    await user.click(screen.getByRole('button', { name: '新規で提案' }))
    await user.click(row('調理時間'))
    await user.click(radio('45 分'))
    await user.click(screen.getByRole('button', { name: 'やめる' }))
    expect(screen.getAllByRole('article')).toHaveLength(3)

    await user.click(screen.getByRole('button', { name: '同条件でもう一度' }))
    expect(api.calls[0]).toMatchObject({ maxMinutes: 15, mood: '和食', mustUse: ['キャベツ'] })

    await screen.findAllByRole('article')
    await user.click(screen.getByRole('button', { name: '新規で提案' }))
    expect(row('調理時間')).toHaveTextContent('15 分')
    await user.click(row('調理時間'))
    await user.click(screen.getByRole('button', { name: 'やめる' }))
    expect(screen.getAllByRole('article')).toHaveLength(3)
  })
})

describe('MealsScreen 結果', () => {
  it('3 案を主菜・副菜・汁物・合計時間・期限が近い食材・買い足しの数とともに表示する', async () => {
    // 2 案目の材料（豆腐・もやし）も在庫に置き、買い足しがない案を作る（D-69）
    const { user } = setup(
      undefined,
      undefined,
      new FakeInventoryRepository([
        item('キャベツ', '2026-11-03'),
        item('鶏もも肉', '2026-10-26'),
        item('豆腐', null),
        item('もやし', null),
      ]),
    )
    await suggest(user)

    const cards = await screen.findAllByRole('article')
    expect(cards.map((c) => c.getAttribute('aria-label'))).toEqual([
      FIRST,
      '豆腐ステーキ・もやしのナムル・みそ汁',
      '野菜炒め・冷奴・かき玉汁',
    ])
    expect(cards[0]).toHaveTextContent('＋ キャベツの浅漬け')
    expect(cards[0]).toHaveTextContent('＋ わかめの味噌汁')
    expect(cards[0]).toHaveTextContent('合計 25 分')
    expect(cards[0]).toHaveTextContent('期限が近い: 鶏もも肉')
    expect(cards[0]).toHaveTextContent('買い足し 2 品')
    expect(cards[1]).not.toHaveTextContent('買い足し')
  })

  it('提案を待つ間は「考えています」と表示し、ボタンを押せない', async () => {
    const api = new FakeMealsApi()
    api.hold = true
    const { user } = setup(api)
    await suggest(user)

    expect(screen.getByRole('status')).toHaveTextContent('考えています')
    expect(screen.getByRole('button', { name: '献立を提案してもらう' })).toBeDisabled()
    await act(async () => api.release())
    expect(await screen.findAllByRole('article')).toHaveLength(3)
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
  })

  it('3 案の上に「新規で提案」（左）と「同条件でもう一度」（右）を並べ、下にはボタンを出さない（D-86）', async () => {
    const { user } = setup()
    await suggest(user)
    const cards = await screen.findAllByRole('article')
    const actions = screen.getByRole('group', { name: '次の提案' })
    expect(
      within(actions)
        .getAllByRole('button')
        .map((b) => b.textContent),
    ).toEqual(['新規で提案', '同条件でもう一度'])
    // アイコンは読み上げない
    for (const b of within(actions).getAllByRole('button'))
      expect(b.querySelector('svg')).toHaveAttribute('aria-hidden', 'true')
    // ボタンは 3 案の前にだけある
    for (const card of cards)
      expect(card.compareDocumentPosition(actions) & Node.DOCUMENT_POSITION_PRECEDING).toBeTruthy()
    expect(screen.getAllByRole('button', { name: '新規で提案' })).toHaveLength(1)
    // 古い名前（D-78）のボタンはない
    expect(screen.queryByRole('button', { name: '条件を変えて提案' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '同じ条件で別の案' })).not.toBeInTheDocument()
  })

  it('ボタンの上に、表示中の案を提案したときの条件の要約を出す（D-86）', async () => {
    const { user } = setup()
    await suggest(user, { minutes: '15 分', soup: 'なし' })
    const summary = await screen.findByTestId('conditions-summary')
    expect(summary).toHaveTextContent(/^15 分・在庫のみ・ご飯あり・汁物なし・副菜/)
    const actions = screen.getByRole('group', { name: '次の提案' })
    expect(summary.compareDocumentPosition(actions) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('案のカードのどこをタップしてもレシピが開き、「レシピを見る」ボタンの代わりに「›」を出す（D-78）', async () => {
    const { user } = setup()
    await suggest(user)
    const card = await screen.findByRole('article', { name: FIRST })
    expect(within(card).queryByText('レシピを見る')).not.toBeInTheDocument()
    const open = within(card).getByRole('button', { name: '鶏の照り焼きのレシピを見る' })
    expect(open).toHaveTextContent('›')

    await user.click(within(card).getByText('＋ キャベツの浅漬け'))
    expect(screen.getByRole('dialog', { name: '鶏の照り焼き' })).toBeInTheDocument()
  })

  it('「同条件でもう一度」で同じ条件のまま提案し直す', async () => {
    const { api, user } = setup()
    await suggest(user)
    await user.click(await screen.findByRole('button', { name: '同条件でもう一度' }))
    expect(api.calls).toHaveLength(2)
    expect(api.calls[1]).toEqual(api.calls[0])
  })
})

describe('MealsScreen レシピ', () => {
  it('材料（在庫・常備・買い足しの印つき）、手順、段取りのコツを表示し、閉じられる', async () => {
    const { user } = setup()
    await suggest(user)
    const card = await screen.findByRole('article', { name: FIRST })
    await user.click(within(card).getByRole('button', { name: /のレシピを見る$/ }))

    const dialog = screen.getByRole('dialog', { name: '鶏の照り焼き' })
    const main = within(dialog).getByRole('region', { name: '主菜 鶏の照り焼き' })
    const rows = within(main).getAllByRole('listitem')
    expect(rows[0]).toHaveTextContent('鶏もも肉300g在庫')
    expect(rows[1]).toHaveTextContent('醤油大さじ2常備')
    expect(rows[2]).toHaveTextContent('しょうが1 かけ買い足し')
    expect(within(main).getByRole('list', { name: '手順' })).toHaveTextContent('鶏肉を焼く')
    expect(
      within(dialog).getByRole('region', { name: '副菜 キャベツの浅漬け' }),
    ).toBeInTheDocument()
    expect(within(dialog).getByRole('region', { name: '汁物 わかめの味噌汁' })).toBeInTheDocument()
    expect(within(dialog).getByRole('button', { name: 'わかめの味噌汁を保存' })).toBeInTheDocument()
    expect(dialog).toHaveTextContent('段取り: 漬けている間に焼く')

    await user.click(within(dialog).getByRole('button', { name: '閉じる' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })
})

describe('MealsScreen 材料の印の見直し（D-69）', () => {
  it('「在庫」の印でも今の在庫にない材料は、レシピでも案の数でも「買い足し」として扱う', async () => {
    // 鶏もも肉（在庫の印）を在庫に置かない
    const { user } = setup(
      undefined,
      undefined,
      new FakeInventoryRepository([item('キャベツ', '2026-11-03')]),
    )
    await suggest(user)
    const card = await screen.findByRole('article', { name: FIRST })
    // しょうが・乾燥わかめ ＋ 鶏もも肉
    expect(card).toHaveTextContent('買い足し 3 品')

    await user.click(within(card).getByRole('button', { name: /のレシピを見る$/ }))
    const dialog = screen.getByRole('dialog', { name: '鶏の照り焼き' })
    const main = within(dialog).getByRole('region', { name: '主菜 鶏の照り焼き' })
    expect(within(main).getAllByRole('listitem')[0]).toHaveTextContent('鶏もも肉300g買い足し')
    const side = within(dialog).getByRole('region', { name: '副菜 キャベツの浅漬け' })
    expect(within(side).getAllByRole('listitem')[0]).toHaveTextContent('キャベツ1/4 個在庫')
  })
})

describe('MealsScreen ★保存（D-36）', () => {
  it('レシピの料理ごとに★で保存・解除できる', async () => {
    const { recipes, user } = setup()
    await suggest(user)
    const card = await screen.findByRole('article', { name: FIRST })
    await user.click(within(card).getByRole('button', { name: /のレシピを見る$/ }))
    const dialog = screen.getByRole('dialog', { name: '鶏の照り焼き' })

    const star = within(dialog).getByRole('button', { name: '鶏の照り焼きを保存' })
    expect(star).toHaveAttribute('aria-pressed', 'false')
    await user.click(star)
    expect(star).toHaveAttribute('aria-pressed', 'true')
    expect(recipes.saved.map((d) => d.name)).toEqual(['鶏の照り焼き'])

    await user.click(within(dialog).getByRole('button', { name: 'キャベツの浅漬けを保存' }))
    expect(recipes.saved.map((d) => d.name)).toEqual(['キャベツの浅漬け', '鶏の照り焼き'])

    await user.click(star)
    expect(star).toHaveAttribute('aria-pressed', 'false')
    expect(recipes.saved.map((d) => d.name)).toEqual(['キャベツの浅漬け'])
  })
})

describe('MealsScreen 作った（D-37）', () => {
  it('レシピから「作った」で使った食材を確認し、記録すると閉じてお知らせする', async () => {
    const { inventory, recipes, user } = setup()
    await suggest(user)
    const card = await screen.findByRole('article', { name: FIRST })
    await user.click(within(card).getByRole('button', { name: /のレシピを見る$/ }))
    await user.click(screen.getByRole('button', { name: '作った' }))

    const chicken = await screen.findByRole('group', { name: '鶏もも肉' })
    await user.click(within(chicken).getByRole('radio', { name: '使い切った' }))
    await user.click(screen.getByRole('button', { name: '在庫を更新して記録する' }))

    expect(await screen.findByRole('status')).toHaveTextContent('記録しました')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(inventory.items.map((i) => i.name)).toEqual(['キャベツ'])
    expect(recipes.records[0].dishNames).toEqual([
      '鶏の照り焼き',
      'キャベツの浅漬け',
      'わかめの味噌汁',
    ])
    expect(recipes.records[0].dishes?.map((d) => d.steps)).toEqual([
      ['鶏肉を焼く', 'たれをからめる'],
      ['切る', '揉む'],
      ['湯を沸かす', '味噌を溶く'],
    ])
    // 作ったあとも提案は残る（D-43）
    expect(screen.getAllByRole('article')).toHaveLength(3)
  })
})

describe('MealsScreen 提案の保持（D-43）', () => {
  it('画面を離れて戻っても、前の提案と条件が残り、レシピを開ける', async () => {
    const { store, view, user } = setup()
    await suggest(user, { minutes: '15 分' })
    await screen.findAllByRole('article')
    view.unmount()

    setup(new FakeMealsApi(), store)
    expect(screen.getAllByRole('article')).toHaveLength(3)
    await user.click(screen.getByRole('button', { name: '新規で提案' }))
    expect(row('調理時間')).toHaveTextContent('15 分')
    await user.click(screen.getByRole('button', { name: 'やめる' }))
    await user.click(
      within(screen.getByRole('article', { name: FIRST })).getByRole('button', {
        name: /のレシピを見る$/,
      }),
    )
    expect(screen.getByRole('dialog', { name: '鶏の照り焼き' })).toBeInTheDocument()
  })

  it('提案に失敗しても前の提案は残る', async () => {
    const api = new FakeMealsApi()
    const { user } = setup(api)
    await suggest(user)
    await screen.findAllByRole('article')
    api.error = '献立の提案に失敗しました'
    await user.click(screen.getByRole('button', { name: '同条件でもう一度' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('失敗しました')
    expect(screen.getAllByRole('article')).toHaveLength(3)
  })
})

describe('MealsScreen 冷凍の肉（D-49）', () => {
  const frozenChicken = (): InventoryItem => ({
    ...item('鶏もも肉', '2026-11-20'),
    id: 'f',
    location: 'freezer',
  })
  const withFrozen = () =>
    new FakeInventoryRepository([item('キャベツ', '2026-11-03'), frozenChicken()])

  it('冷凍の肉を使う案とレシピの材料に「冷凍・要解凍」の印を付ける', async () => {
    const { user } = setup(undefined, undefined, withFrozen())
    await suggest(user)

    const card = await screen.findByRole('article', { name: FIRST })
    expect(card).toHaveTextContent('冷凍・要解凍: 鶏もも肉')
    await user.click(within(card).getByRole('button', { name: /のレシピを見る$/ }))
    const dialog = screen.getByRole('dialog', { name: '鶏の照り焼き' })
    const chicken = within(dialog)
      .getAllByRole('listitem')
      .find((li) => li.textContent?.startsWith('鶏もも肉'))
    expect(chicken).toHaveTextContent('冷凍・要解凍')
  })

  it('レシピに解凍の案内を出し、その場で解凍すると印と案内が消える', async () => {
    const { user, inventory } = setup(undefined, undefined, withFrozen())
    await suggest(user)
    const card = await screen.findByRole('article', { name: FIRST })
    await user.click(within(card).getByRole('button', { name: /のレシピを見る$/ }))

    const dialog = screen.getByRole('dialog', { name: '鶏の照り焼き' })
    const notice = await within(dialog).findByRole('region', { name: '解凍の案内' })
    expect(notice).toHaveTextContent(
      '冷凍の 鶏もも肉 を使います。明日作るなら今のうちに冷蔵へ移しましょう',
    )
    await user.click(within(notice).getByRole('button', { name: '鶏もも肉を解凍' }))
    const sheet = screen.getByRole('dialog', { name: '鶏もも肉を解凍' })
    await user.click(within(sheet).getByRole('button', { name: '全部' }))
    await user.click(within(sheet).getByRole('button', { name: '解凍する' }))

    expect(inventory.items.find((i) => i.id === 'f')).toMatchObject({
      location: 'fridge',
      thawedOn: '2026-10-25',
    })
    await waitFor(() =>
      expect(within(dialog).queryByRole('region', { name: '解凍の案内' })).not.toBeInTheDocument(),
    )
    expect(dialog).not.toHaveTextContent('冷凍・要解凍')
    expect(card).not.toHaveTextContent('冷凍・要解凍')
  })

  it('冷蔵の肉なら印も案内も出さない', async () => {
    const { user } = setup()
    await suggest(user)
    const card = await screen.findByRole('article', { name: FIRST })
    expect(card).not.toHaveTextContent('冷凍・要解凍')
    await user.click(within(card).getByRole('button', { name: /のレシピを見る$/ }))
    expect(screen.queryByRole('region', { name: '解凍の案内' })).not.toBeInTheDocument()
  })
})

describe('MealsScreen 副菜をレンジで（D-50）', () => {
  /** 「レンジ」の印が付いている料理名 */
  const microwaveNames = (container: HTMLElement) =>
    within(container)
      .queryAllByText('レンジ')
      .map((badge) => badge.parentElement!.textContent!.replace(/^＋ /, '').split(/レンジ| /)[0])

  it('「レンジで」を選ぶと、その条件で提案を依頼し、案とレシピの副菜にだけ印を付ける', async () => {
    const { api, user } = setup()
    await suggest(user, { side: 'レンジで' })
    expect(api.calls[0].sideMicrowave).toBe(true)

    const card = await screen.findByRole('article', { name: FIRST })
    expect(microwaveNames(card)).toEqual(['キャベツの浅漬け'])

    await user.click(within(card).getByRole('button', { name: /のレシピを見る$/ }))
    const dialog = screen.getByRole('dialog', { name: '鶏の照り焼き' })
    expect(
      within(within(dialog).getByRole('region', { name: '副菜 キャベツの浅漬け' })).getByRole(
        'heading',
      ),
    ).toHaveTextContent('レンジ')
    expect(within(dialog).getByRole('region', { name: '主菜 鶏の照り焼き' })).not.toHaveTextContent(
      'レンジ',
    )
    expect(
      within(dialog).getByRole('region', { name: '汁物 わかめの味噌汁' }),
    ).not.toHaveTextContent('レンジ')
  })

  it('「どちらでも」なら印を付けない', async () => {
    const { user } = setup()
    await suggest(user)
    const card = await screen.findByRole('article', { name: FIRST })
    expect(microwaveNames(card)).toEqual([])
  })

  it('提案のあとでインタビューで「どちらでも」を選んでやめても、表示中の案の印は消えない', async () => {
    const { user } = setup()
    await suggest(user, { side: 'レンジで' })
    await screen.findByRole('article', { name: FIRST })
    await user.click(screen.getByRole('button', { name: '新規で提案' }))
    await user.click(row('副菜'))
    await user.click(radio('どちらでも'))
    await heading('この条件で提案します')
    await user.click(screen.getByRole('button', { name: 'やめる' }))
    expect(microwaveNames(screen.getByRole('article', { name: FIRST }))).toEqual([
      'キャベツの浅漬け',
    ])
  })

  it('画面を離れて戻っても「レンジで」の条件と印が残る（D-43）', async () => {
    const store = memoryStore()
    const first = setup(undefined, store)
    await suggest(first.user, { side: 'レンジで' })
    await screen.findByRole('article', { name: FIRST })
    first.view.unmount()

    const { user } = setup(undefined, store)
    expect(microwaveNames(screen.getByRole('article', { name: FIRST }))).toEqual([
      'キャベツの浅漬け',
    ])
    await user.click(screen.getByRole('button', { name: '新規で提案' }))
    expect(row('副菜')).toHaveTextContent('レンジで')
    await user.click(row('副菜'))
    expect(radio('レンジで')).toBeChecked()
  })

  it('印の付いた料理を★保存すると「レンジで作る料理」として保存し、印がなければそうしない', async () => {
    const { recipes, user } = setup()
    await suggest(user, { side: 'レンジで' })
    const card = await screen.findByRole('article', { name: FIRST })
    await user.click(within(card).getByRole('button', { name: /のレシピを見る$/ }))
    const dialog = screen.getByRole('dialog', { name: '鶏の照り焼き' })
    await user.click(within(dialog).getByRole('button', { name: 'キャベツの浅漬けを保存' }))
    await user.click(within(dialog).getByRole('button', { name: '鶏の照り焼きを保存' }))

    expect(recipes.saved.map((d) => [d.name, d.microwave])).toEqual([
      ['鶏の照り焼き', false],
      ['キャベツの浅漬け', true],
    ])
  })

  it('「レンジで作る料理」として★保存した料理は、「どちらでも」で提案しても主菜・副菜・汁物のどれでも印を付ける', async () => {
    const recipes = new FakeRecipesRepository([
      { ...SAMPLE_SUGGESTIONS[0].main, microwave: true },
      { ...SAMPLE_SUGGESTIONS[0].soup!, microwave: false },
    ])
    const { user } = setup(undefined, undefined, undefined, recipes)
    await suggest(user)
    const card = await screen.findByRole('article', { name: FIRST })
    await waitFor(() => expect(microwaveNames(card)).toEqual(['鶏の照り焼き']))

    // ★を外すと記録も印も消えるので、もう一度保存すると「レンジで作る料理」ではなくなる
    await user.click(within(card).getByRole('button', { name: /のレシピを見る$/ }))
    const dialog = screen.getByRole('dialog', { name: '鶏の照り焼き' })
    const star = within(dialog).getByRole('button', { name: '鶏の照り焼きを保存' })
    await user.click(star)
    expect(recipes.saved.map((d) => d.name)).not.toContain('鶏の照り焼き')
    expect(microwaveNames(card)).toEqual([])
    await user.click(star)
    expect(recipes.saved.find((d) => d.name === '鶏の照り焼き')?.microwave).toBe(false)
  })
})

describe('MealsScreen インタビューのイラスト（D-62）', () => {
  /** 見出しの上のイラストの名前 */
  const questionIllustration = () =>
    document.querySelector('.question-illustration')?.getAttribute('data-illustration')
  /** 選択肢のタイルのイラストの名前（選択肢の並び順） */
  const choiceIllustrations = () =>
    screen
      .getAllByRole('radio')
      .map((r) => [
        r.closest('label')!.textContent,
        r.closest('label')!.querySelector('img')?.getAttribute('data-illustration'),
      ])

  it('各質問の見出しの上と選択肢のタイルに、その質問・答えのイラストを出す', async () => {
    const { user } = setup()
    await heading('調理時間はどのくらい？')
    expect(questionIllustration()).toBe('clock')
    expect(choiceIllustrations()).toEqual([
      ['15 分', 'timer-15'],
      ['30 分', 'timer-30'],
      ['45 分', 'timer-45'],
      ['指定なし', 'yunomi'],
    ])
    await user.click(radio('30 分'))
    await heading('食材を買い足してもいい？')
    expect(questionIllustration()).toBe('basket')
    expect(choiceIllustrations()).toEqual([
      ['在庫のみ', 'fridge'],
      ['買い足し OK', 'basket-veg'],
    ])
    await user.click(radio('買い足し OK'))
    await heading('ご飯は炊いてある？')
    expect(questionIllustration()).toBe('rice-bowl')
    expect(choiceIllustrations()).toEqual([
      ['炊いてある', 'rice-steam'],
      ['炊いてない', 'rice-bag'],
    ])
    await user.click(radio('炊いてない'))
    await heading('主食の麺はどれにする？')
    expect(questionIllustration()).toBe('noodle-bowl')
    expect(choiceIllustrations()).toEqual([
      ['うどん', 'udon-bowl'],
      ['パスタ', 'pasta-plate'],
      ['そば', 'zaru-soba'],
    ])
    await user.click(radio('うどん'))
    await heading('使いたい食材はある？')
    expect(questionIllustration()).toBe('fridge-open')
    await user.click(screen.getByRole('button', { name: '次へ' }))
    await heading('汁物はつける？')
    expect(questionIllustration()).toBe('soup-bowl')
    expect(choiceIllustrations()).toEqual([
      ['あり', 'soup-steam'],
      ['なし', 'soup-empty'],
    ])
    await user.click(radio('あり'))
    await heading('副菜はつける？')
    expect(questionIllustration()).toBe('kobachi')
    expect(choiceIllustrations()).toEqual([
      ['あり', 'kobachi-full'],
      ['なし', 'kobachi-empty'],
    ])
    await user.click(radio('あり'))
    await heading('副菜はレンジで作る？')
    expect(questionIllustration()).toBe('microwave')
    expect(choiceIllustrations()).toEqual([
      ['どちらでも', 'pan-microwave'],
      ['レンジで', 'microwave'],
    ])
    await user.click(radio('レンジで'))
    await heading('気分やリクエストはある？')
    expect(questionIllustration()).toBe('speech')
    expect(screen.getByRole('textbox', { name: '気分やリクエストはある？' })).toBeInTheDocument()
  })

  it('在庫に麺がなくて「主食なし」のときも麺のイラストを出す', async () => {
    const { user } = setup(undefined, undefined, new FakeInventoryRepository([]))
    await user.click(radio('30 分'))
    await user.click(radio('在庫のみ'))
    await user.click(radio('炊いてない'))
    await screen.findByText('在庫に麺がありません。主食なしで提案します')
    expect(questionIllustration()).toBe('noodle-bowl')
  })

  it('今選ばれている答えのタイルだけに緑のチェックを付ける', async () => {
    setup()
    await heading('調理時間はどのくらい？')
    expect(
      screen
        .getAllByRole('radio')
        .filter((r) => r.closest('label')!.querySelector('.check-badge'))
        .map((r) => r.closest('label')!.textContent),
    ).toEqual(['30 分'])
  })

  it('イラストは飾りなので読み上げない', async () => {
    const { user } = setup()
    await heading('調理時間はどのくらい？')
    const images = [...document.querySelectorAll('.interview img')]
    expect(images.length).toBeGreaterThan(0)
    for (const img of images) expect(img).toHaveAttribute('alt', '')
    expect(screen.getByRole('radio', { name: '15 分' })).toBeInTheDocument()
    await answer(user)
    for (const img of document.querySelectorAll('.interview img'))
      expect(img).toHaveAttribute('alt', '')
  })

  it('確認画面の各行の左に、その行の質問のイラストを小さく出す', async () => {
    const { user } = setup()
    await answer(user, { shopping: '買い足し OK', rice: '炊いてない', noodle: 'そば' })
    expect(
      screen
        .getAllByRole('listitem')
        .map((li) => li.querySelector('.answer-illustration')?.getAttribute('data-illustration')),
    ).toEqual([
      'clock',
      'basket',
      'rice-bowl',
      'fridge-open',
      'soup-bowl',
      'kobachi',
      'microwave',
      'speech',
    ])
    // 行の名前は今のまま（イラストは名前に入らない）
    expect(screen.getByRole('button', { name: /^調理時間/ })).toHaveTextContent('調理時間30 分')
    await user.click(screen.getByRole('button', { name: /^汁物/ }))
    expect(await heading('汁物はつける？')).toBeInTheDocument()
  })
})

describe('MealsScreen 2 段階の提案（D-63）', () => {
  const card = () => screen.findByRole('article', { name: FIRST })
  const open = async (user: User) => {
    await user.click(within(await card()).getByRole('button', { name: /のレシピを見る$/ }))
    return screen.getByRole('dialog', { name: '鶏の照り焼き' })
  }

  it('案を受け取ったらレシピより先に一覧を出し、3 案のレシピを同時に依頼する', async () => {
    const api = new FakeMealsApi()
    api.holdRecipes = true
    const { user } = setup(api)
    await suggest(user)

    expect(await screen.findAllByRole('article')).toHaveLength(3)
    expect(await card()).toHaveTextContent('合計 25 分')
    expect(await card()).toHaveTextContent('買い足し 2 品')
    expect(await card()).toHaveTextContent('レシピを作っています…')
    expect(api.recipeCalls.map((c) => c.outline.main.name)).toEqual([
      '鶏の照り焼き',
      '豆腐ステーキ',
      '野菜炒め',
    ])
    expect(api.recipeCalls[0].conditions).toEqual(api.calls[0])
    expect(api.recipeCalls[0].outline.main).not.toHaveProperty('steps')

    await act(async () => api.releaseRecipes())
    expect(await card()).not.toHaveTextContent('レシピを作っています…')
  })

  it('レシピがまだの案も開け、料理名と材料名を出し、できたら開いたまま分量・手順が出て★と「作った」が使える', async () => {
    const api = new FakeMealsApi()
    api.holdRecipes = true
    const { user } = setup(api)
    await suggest(user)
    const dialog = await open(user)

    expect(dialog).toHaveTextContent('レシピを作っています…')
    const main = within(dialog).getByRole('region', { name: '主菜 鶏の照り焼き' })
    expect(within(main).getAllByRole('listitem')[2]).toHaveTextContent('しょうが買い足し')
    expect(within(main).queryByRole('list', { name: '手順' })).not.toBeInTheDocument()
    expect(within(dialog).getByRole('button', { name: '鶏の照り焼きを保存' })).toBeDisabled()
    expect(within(dialog).queryByRole('button', { name: '作った' })).not.toBeInTheDocument()

    await act(async () => api.releaseRecipes())
    expect(await within(main).findByRole('list', { name: '手順' })).toHaveTextContent('鶏肉を焼く')
    expect(within(main).getAllByRole('listitem')[2]).toHaveTextContent('しょうが1 かけ買い足し')
    expect(dialog).toHaveTextContent('段取り: 漬けている間に焼く')
    expect(dialog).not.toHaveTextContent('レシピを作っています…')
    expect(within(dialog).getByRole('button', { name: '鶏の照り焼きを保存' })).toBeEnabled()
    expect(within(dialog).getByRole('button', { name: '作った' })).toBeInTheDocument()
  })

  it('レシピ作りが失敗した案には理由と「レシピを作る」を出し、押すとその案だけ作り直す', async () => {
    const api = new FakeMealsApi()
    api.recipeErrors['鶏の照り焼き'] = 'レシピを作れませんでした。もう一度お試しください'
    const { user } = setup(api)
    await suggest(user)

    const first = await card()
    expect(await within(first).findByText(/レシピを作れませんでした/)).toBeInTheDocument()
    expect(screen.getAllByRole('button', { name: 'レシピを作る' })).toHaveLength(1)
    const dialog = await open(user)
    expect(dialog).toHaveTextContent('レシピを作れませんでした')

    delete api.recipeErrors['鶏の照り焼き']
    await user.click(within(dialog).getByRole('button', { name: 'レシピを作る' }))
    expect(await within(dialog).findAllByRole('list', { name: '手順' })).toHaveLength(3)
    expect(api.recipeCalls).toHaveLength(4)
    expect(api.recipeCalls[3].outline).toEqual(api.recipeCalls[0].outline)
    expect(within(dialog).getByRole('region', { name: '主菜 鶏の照り焼き' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'レシピを作る' })).not.toBeInTheDocument()
  })

  it('レシピを作っている途中で閉じて開き直すと、案は残り、レシピのない案に「レシピを作る」を出す（自動では作らない）', async () => {
    const api = new FakeMealsApi()
    api.holdRecipes = true
    const { store, view, user } = setup(api)
    await suggest(user)
    await screen.findAllByRole('article')
    view.unmount()

    const again = new FakeMealsApi()
    setup(again, store)
    expect(screen.getAllByRole('article')).toHaveLength(3)
    expect(screen.getAllByRole('button', { name: 'レシピを作る' })).toHaveLength(3)
    expect(again.recipeCalls).toEqual([])

    const first = screen.getByRole('article', { name: FIRST })
    await user.click(within(first).getByRole('button', { name: 'レシピを作る' }))
    expect(again.recipeCalls.map((c) => c.outline.main.name)).toEqual(['鶏の照り焼き'])
    // カードの中の「レシピを作る」は作り直すだけで、レシピは開かない（D-78）
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    await waitFor(() =>
      expect(screen.getAllByRole('button', { name: 'レシピを作る' })).toHaveLength(2),
    )
  })

  it('レシピを作っている途中でタブを移っても作り続け、戻るとできている', async () => {
    const api = new FakeMealsApi()
    api.holdRecipes = true
    const { store, planner, view, user } = setup(api)
    await suggest(user)
    await screen.findAllByRole('article')
    view.unmount()

    await act(async () => api.releaseRecipes())
    setup(api, store, undefined, undefined, planner)
    expect(screen.getAllByRole('article')).toHaveLength(3)
    expect(screen.queryByRole('button', { name: 'レシピを作る' })).not.toBeInTheDocument()
    expect(screen.getAllByRole('article')[0]).not.toHaveTextContent('レシピを作っています…')
  })

  it('「同条件でもう一度」をしたら、前の提案のレシピが後から届いても使わない', async () => {
    const api = new FakeMealsApi()
    api.holdRecipes = true
    const { user } = setup(api)
    await suggest(user)
    await screen.findAllByRole('article')
    api.result = SAMPLE_SUGGESTIONS.slice(1)
    await user.click(screen.getByRole('button', { name: '同条件でもう一度' }))
    await waitFor(() => expect(screen.getAllByRole('article')).toHaveLength(2))

    // 前の提案の 3 案のレシピだけが届く
    await act(async () => api.releaseRecipes(3))
    expect(screen.queryByRole('article', { name: FIRST })).not.toBeInTheDocument()
    const cards = screen.getAllByRole('article')
    expect(cards.map((c) => c.getAttribute('aria-label'))).toEqual([
      '豆腐ステーキ・もやしのナムル・みそ汁',
      '野菜炒め・冷奴・かき玉汁',
    ])
    expect(cards[0]).toHaveTextContent('レシピを作っています…')
    expect(cards[1]).toHaveTextContent('レシピを作っています…')
  })
})

describe('MealsScreen レシピの修正（D-64）', () => {
  const [first] = SAMPLE_SUGGESTIONS
  const half = {
    ...first.main,
    name: '鶏の照り焼き（半分）',
    ingredients: [{ ...first.main.ingredients[0], amount: '150g' }],
  }

  async function opened(api = new FakeMealsApi(), store: KeyValueStore = memoryStore()) {
    const ctx = setup(api, store)
    await suggest(ctx.user, { side: 'レンジで' })
    const card = await screen.findByRole('article', { name: FIRST })
    await waitFor(() => expect(card).not.toHaveTextContent('レシピを作っています…'))
    await ctx.user.click(within(card).getByRole('button', { name: /のレシピを見る$/ }))
    return { ...ctx, dialog: screen.getByRole('dialog', { name: '鶏の照り焼き' }) }
  }

  const region = (dialog: HTMLElement, name: string) => within(dialog).getByRole('region', { name })

  async function revise(user: User, dish: HTMLElement, name: string, text: string) {
    await user.click(within(dish).getByRole('button', { name: `${name}を修正` }))
    await user.type(within(dish).getByRole('textbox', { name: 'どう直しますか？' }), text)
    await user.click(within(dish).getByRole('button', { name: '修正する' }))
  }

  it('料理ごとに「修正」があり、頼み方の入力欄は空欄では送れず、キャンセルで閉じる', async () => {
    const { dialog, user } = await opened()
    for (const name of ['鶏の照り焼き', 'キャベツの浅漬け', 'わかめの味噌汁']) {
      expect(within(dialog).getByRole('button', { name: `${name}を修正` })).toBeInTheDocument()
    }
    const main = region(dialog, '主菜 鶏の照り焼き')
    await user.click(within(main).getByRole('button', { name: '鶏の照り焼きを修正' }))
    const box = within(main).getByRole('textbox', { name: 'どう直しますか？' })
    expect(box).toHaveAttribute('placeholder', '例: じゃがいもを1個にして全体を調整して')
    expect(box).toHaveAttribute('maxlength', '200')
    const submit = within(main).getByRole('button', { name: '修正する' })
    expect(submit).toBeDisabled()
    await user.type(box, '   ')
    expect(submit).toBeDisabled()
    await user.click(within(main).getByRole('button', { name: 'キャンセル' }))
    expect(within(main).queryByRole('textbox')).not.toBeInTheDocument()
  })

  it('レシピがまだの案・オフラインでは「修正」を出さない', async () => {
    const api = new FakeMealsApi()
    api.holdRecipes = true
    const { user } = setup(api)
    await suggest(user)
    const card = await screen.findByRole('article', { name: FIRST })
    await user.click(within(card).getByRole('button', { name: /のレシピを見る$/ }))
    expect(screen.queryByRole('button', { name: '鶏の照り焼きを修正' })).not.toBeInTheDocument()
    await act(async () => api.releaseRecipes())
    expect(await screen.findByRole('button', { name: '鶏の照り焼きを修正' })).toBeInTheDocument()

    const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
    try {
      act(() => void window.dispatchEvent(new Event('offline')))
      expect(screen.queryByRole('button', { name: '鶏の照り焼きを修正' })).not.toBeInTheDocument()
    } finally {
      online.mockRestore()
    }
  })

  it('直している間は押せず、終わったらその料理だけ置き換わり、★保存・「作った」も修正後になる', async () => {
    const api = new FakeMealsApi()
    api.revised = half
    api.holdRevisions = true
    const { dialog, recipes, user } = await opened(api)
    await revise(user, region(dialog, '主菜 鶏の照り焼き'), '鶏の照り焼き', '鶏肉を半分に')

    expect(api.reviseCalls).toEqual([
      { course: 'main', dish: first.main, instruction: '鶏肉を半分に', microwave: false },
    ])
    const main = region(dialog, '主菜 鶏の照り焼き')
    expect(main).toHaveTextContent('修正しています…')
    expect(within(main).getByRole('button', { name: '修正する' })).toBeDisabled()
    expect(within(main).getByRole('button', { name: '鶏の照り焼きを保存' })).toBeDisabled()
    expect(within(dialog).getByRole('button', { name: '作った' })).toBeDisabled()

    await act(async () => api.releaseRevisions())
    const revised = region(dialog, '主菜 鶏の照り焼き（半分）')
    expect(revised).toHaveTextContent('150g')
    expect(within(revised).queryByRole('textbox')).not.toBeInTheDocument()
    expect(region(dialog, '副菜 キャベツの浅漬け')).toHaveTextContent('1/4 個')
    expect(dialog).toHaveTextContent('段取り: 漬けている間に焼く')

    await user.click(within(revised).getByRole('button', { name: '鶏の照り焼き（半分）を保存' }))
    expect(recipes.saved.map((d) => d.name)).toEqual(['鶏の照り焼き（半分）'])
    expect(recipes.saved[0].steps).toEqual(half.steps)

    await user.click(within(dialog).getByRole('button', { name: '作った' }))
    expect(await screen.findByRole('group', { name: '鶏もも肉' })).toBeInTheDocument()
  })

  it('「レンジ」の印が付いた副菜は印を伝えて直し、名前が変わっても印は残る（D-50）', async () => {
    const api = new FakeMealsApi()
    const { dialog, user } = await opened(api)
    await revise(user, region(dialog, '副菜 キャベツの浅漬け'), 'キャベツの浅漬け', '甘めに')
    expect(api.reviseCalls[0]).toMatchObject({ course: 'side', microwave: true })
    const side = await within(dialog).findByRole('region', {
      name: '副菜 キャベツの浅漬け（修正）',
    })
    expect(side).toHaveTextContent('レンジ')
  })

  it('修正した料理だけ「元に戻す」があり、何度直しても提案されたときのレシピに戻る。開き直しても残る', async () => {
    const api = new FakeMealsApi()
    const store = memoryStore()
    const { dialog, user, view } = await opened(api, store)
    expect(within(dialog).queryByRole('button', { name: /を元に戻す$/ })).not.toBeInTheDocument()
    await revise(user, region(dialog, '主菜 鶏の照り焼き'), '鶏の照り焼き', 'a')
    const once = await within(dialog).findByRole('region', { name: '主菜 鶏の照り焼き（修正）' })
    await revise(user, once, '鶏の照り焼き（修正）', 'b')
    await within(dialog).findByRole('region', { name: '主菜 鶏の照り焼き（修正）（修正）' })
    view.unmount()

    // 開き直し（D-43）
    setup(new FakeMealsApi(), store)
    await user.click(
      within(
        screen.getByRole('article', {
          name: '鶏の照り焼き（修正）（修正）・キャベツの浅漬け・わかめの味噌汁',
        }),
      ).getByRole('button', { name: /のレシピを見る$/ }),
    )
    const reopened = screen.getByRole('dialog', { name: '鶏の照り焼き（修正）（修正）' })
    expect(within(reopened).getAllByRole('button', { name: /を元に戻す$/ })).toHaveLength(1)
    await user.click(
      within(reopened).getByRole('button', { name: '鶏の照り焼き（修正）（修正）を元に戻す' }),
    )
    const main = within(reopened).getByRole('region', { name: '主菜 鶏の照り焼き' })
    expect(main).toHaveTextContent('300g')
    expect(within(reopened).queryByRole('button', { name: /を元に戻す$/ })).not.toBeInTheDocument()
  })

  it('失敗したら理由を出し、レシピは修正前のまま入力した文字も残す', async () => {
    const api = new FakeMealsApi()
    api.reviseError = '修正できませんでした。もう一度お試しください'
    const { dialog, user } = await opened(api)
    const main = region(dialog, '主菜 鶏の照り焼き')
    await revise(user, main, '鶏の照り焼き', '辛く')
    expect(await within(main).findByRole('alert')).toHaveTextContent(
      '修正できませんでした。もう一度お試しください',
    )
    expect(within(main).getByRole('textbox', { name: 'どう直しますか？' })).toHaveValue('辛く')
    expect(main).toHaveTextContent('300g')
  })

  it('回数上限に達していたら、その理由を出す（D-21）', async () => {
    const api = new FakeMealsApi()
    api.reviseError = '今日の提案回数の上限に達しました。明日また使えます'
    const { dialog, user } = await opened(api)
    const main = region(dialog, '主菜 鶏の照り焼き')
    await revise(user, main, '鶏の照り焼き', '辛く')
    expect(await within(main).findByRole('alert')).toHaveTextContent(
      '今日の提案回数の上限に達しました',
    )
  })
})

describe('MealsScreen 修正ボタンの場所（D-65）', () => {
  async function opened(api = new FakeMealsApi()) {
    const ctx = setup(api)
    await suggest(ctx.user)
    const card = await screen.findByRole('article', { name: FIRST })
    await waitFor(() => expect(card).not.toHaveTextContent('レシピを作っています…'))
    await ctx.user.click(within(card).getByRole('button', { name: /のレシピを見る$/ }))
    const dialog = screen.getByRole('dialog', { name: '鶏の照り焼き' })
    return { ...ctx, main: within(dialog).getByRole('region', { name: '主菜 鶏の照り焼き' }) }
  }

  const before = (a: Element, b: Element) =>
    Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING)

  it('「修正」は料理名の行の★の左に、読み上げない鉛筆のアイコンと並べて出す', async () => {
    const { main } = await opened()
    const button = within(main).getByRole('button', { name: '鶏の照り焼きを修正' })
    const heading = within(main).getByRole('heading', { level: 2 })
    expect(heading).toContainElement(button)
    expect(button).toHaveTextContent('修正')
    expect(button.querySelector('svg')).toHaveAttribute('aria-hidden', 'true')
    expect(before(button, within(main).getByRole('button', { name: '鶏の照り焼きを保存' }))).toBe(
      true,
    )
    // 手順の下には出さない
    expect(within(main).getAllByRole('button', { name: /を修正$/ })).toHaveLength(1)
  })

  it('入力欄は料理名のすぐ下（材料の上）に出し、出している間は「修正」を押せない', async () => {
    const { main, user } = await opened()
    const button = within(main).getByRole('button', { name: '鶏の照り焼きを修正' })
    await user.click(button)
    const box = within(main).getByRole('textbox', { name: 'どう直しますか？' })
    expect(before(within(main).getByRole('heading', { level: 2 }), box)).toBe(true)
    expect(before(box, within(main).getAllByRole('list')[0])).toBe(true)
    expect(button).toBeDisabled()
    await user.click(within(main).getByRole('button', { name: 'キャンセル' }))
    expect(button).toBeEnabled()
  })

  it('修正した料理だけ、料理名のすぐ下に「修正しました」と「元に戻す」を出す', async () => {
    const { main, user } = await opened()
    expect(main).not.toHaveTextContent('修正しました')
    await user.click(within(main).getByRole('button', { name: '鶏の照り焼きを修正' }))
    await user.type(within(main).getByRole('textbox', { name: 'どう直しますか？' }), '辛く')
    await user.click(within(main).getByRole('button', { name: '修正する' }))

    const revised = await screen.findByRole('region', { name: '主菜 鶏の照り焼き（修正）' })
    expect(revised).toHaveTextContent('修正しました')
    const undo = within(revised).getByRole('button', { name: '鶏の照り焼き（修正）を元に戻す' })
    expect(before(undo, within(revised).getAllByRole('list')[0])).toBe(true)
    expect(screen.getByRole('region', { name: '副菜 キャベツの浅漬け' })).not.toHaveTextContent(
      '修正しました',
    )
  })
})

describe('MealsScreen 期限が近い食材から始める（D-76）', () => {
  const stock = () =>
    new FakeInventoryRepository([
      item('鶏もも肉', '2026-10-25'),
      item('鮭', '2026-10-26'),
      item('キャベツ', '2026-11-03'),
    ])

  function renderWithStart(
    store: KeyValueStore,
    planner = new MealPlanner(new FakeMealsApi(), store),
  ) {
    const onStarted = vi.fn()
    render(
      <MealsScreen
        planner={planner}
        inventory={stock()}
        recipes={new FakeRecipesRepository()}
        shopping={new FakeShoppingRepository()}
        today="2026-10-25"
        start={{ mustUse: ['鶏もも肉', '鮭'] }}
        onStarted={onStarted}
      />,
    )
    return { onStarted, planner, user: userEvent.setup() }
  }

  it('前回の条件があれば、その条件に帯の食材を入れた確認画面を出し、そのまま提案できる', async () => {
    const store = memoryStore()
    const first = setup(undefined, store, stock())
    await suggest(first.user, { minutes: '30 分', shopping: '在庫のみ', mood: 'さっぱり' })
    await screen.findAllByRole('article')
    first.view.unmount()

    const api = new FakeMealsApi()
    const { onStarted, user } = renderWithStart(store, new MealPlanner(api, store))
    expect(await heading('この条件で提案します')).toBeInTheDocument()
    expect(onStarted).toHaveBeenCalled()
    expect(row('調理時間')).toHaveTextContent('30 分')
    expect(row('食材')).toHaveTextContent('在庫のみ')
    expect(row('使いたい食材')).toHaveTextContent('鶏もも肉、鮭')
    expect(row('気分')).toHaveTextContent('なし')

    await user.click(screen.getByRole('button', { name: '献立を提案してもらう' }))
    expect(api.calls[0]).toMatchObject({
      maxMinutes: 30,
      allowShopping: false,
      mustUse: ['鶏もも肉', '鮭'],
      mood: '',
    })
  })

  it('前回の条件がなければ 1 問目から始め、使いたい食材は帯の食材を選んでおく', async () => {
    const { user } = renderWithStart(memoryStore())
    expect(await heading('調理時間はどのくらい？')).toBeInTheDocument()
    await user.click(radio('30 分'))
    await user.click(radio('在庫のみ'))
    await user.click(radio('炊いてある'))
    await heading('使いたい食材はある？')
    expect(screen.getByRole('checkbox', { name: '鶏もも肉' })).toBeChecked()
    expect(screen.getByRole('checkbox', { name: '鮭' })).toBeChecked()
    expect(screen.getByRole('checkbox', { name: 'キャベツ' })).not.toBeChecked()
  })

  it('提案を待っている間なら、質問を始めない', async () => {
    const store = memoryStore()
    const first = setup(undefined, store, stock())
    await suggest(first.user)
    await screen.findAllByRole('article')
    first.view.unmount()

    const api = new FakeMealsApi()
    api.hold = true
    const planner = new MealPlanner(api, store)
    void planner.suggest(planner.getSnapshot()!.conditions)
    const { onStarted } = renderWithStart(store, planner)
    expect(onStarted).toHaveBeenCalled()
    expect(screen.queryByRole('heading', { name: 'この条件で提案します' })).not.toBeInTheDocument()
    await act(async () => api.release())
  })
})

describe('MealsScreen 提案中のタブ移動（D-88）', () => {
  /** 同じ planner で描き直す（タブを移って戻る） */
  function comeBack(first: ReturnType<typeof setup>) {
    first.view.unmount()
    return setup(first.api, first.store, first.inventory, first.recipes, first.planner)
  }

  it('初めての提案を待っている間にタブを移って戻っても、考えています…を出し、終わったら案を出す', async () => {
    const api = new FakeMealsApi()
    api.hold = true
    const first = setup(api)
    await suggest(first.user)
    await screen.findByText(/考えています/)

    const back = comeBack(first)

    expect(screen.getByText(/考えています/)).toBeInTheDocument()
    expect(
      screen.queryByRole('heading', { name: '調理時間はどのくらい？' }),
    ).not.toBeInTheDocument()
    await act(async () => back.api.release())
    expect(await screen.findAllByRole('article')).toHaveLength(3)
    expect(screen.queryByText(/考えています/)).not.toBeInTheDocument()
    expect(
      screen.queryByRole('heading', { name: '調理時間はどのくらい？' }),
    ).not.toBeInTheDocument()
  })

  it('同条件でもう一度を待っている間に戻ると、前の案と次の提案のボタンを出さない', async () => {
    const api = new FakeMealsApi()
    const first = setup(api)
    await suggest(first.user)
    await screen.findAllByRole('article')
    api.hold = true
    await first.user.click(screen.getByRole('button', { name: '同条件でもう一度' }))
    await screen.findByText(/考えています/)

    comeBack(first)

    expect(screen.getByText(/考えています/)).toBeInTheDocument()
    expect(screen.queryByRole('article')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '新規で提案' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '同条件でもう一度' })).not.toBeInTheDocument()
    await act(async () => api.release())
    expect(await screen.findAllByRole('article')).toHaveLength(3)
    expect(screen.getByRole('button', { name: '同条件でもう一度' })).toBeInTheDocument()
  })

  it('戻ってから失敗したら、理由を出す', async () => {
    const api = new FakeMealsApi()
    api.hold = true
    api.error = '本日の提案の上限に達しました'
    const first = setup(api)
    await suggest(first.user)
    await screen.findByText(/考えています/)
    comeBack(first)

    await act(async () => api.release())

    expect(await screen.findByRole('alert')).toHaveTextContent('本日の提案の上限に達しました')
    expect(screen.queryByText(/考えています/)).not.toBeInTheDocument()
  })

  it('別のタブにいる間に失敗したら、戻ると 1 問目を出す', async () => {
    const api = new FakeMealsApi()
    api.hold = true
    api.error = '本日の提案の上限に達しました'
    const first = setup(api)
    await suggest(first.user)
    await screen.findByText(/考えています/)
    first.view.unmount()
    await act(async () => api.release())

    setup(api, first.store, first.inventory, first.recipes, first.planner)

    expect(await heading('調理時間はどのくらい？')).toBeInTheDocument()
  })
})

describe('MealsScreen 提案を待つ間のシェフ（D-89）', () => {
  const chef = () => screen.queryByTestId('thinking-chef')

  function comeBack(first: ReturnType<typeof setup>) {
    first.view.unmount()
    return setup(first.api, first.store, first.inventory, first.recipes, first.planner)
  }

  it('待っていなければ出さない', async () => {
    setup()
    await heading('調理時間はどのくらい？')
    expect(chef()).not.toBeInTheDocument()
  })

  it('待っている間は「考えています…」の上に出し、絵の中に吹き出しと 4 つの料理がある。読み上げない', async () => {
    const api = new FakeMealsApi()
    api.hold = true
    const { user } = setup(api)
    await suggest(user)

    const status = await screen.findByRole('status')
    const el = within(status).getByTestId('thinking-chef')
    expect(el).toHaveAttribute('aria-hidden', 'true')
    expect(el.compareDocumentPosition(within(status).getByText(/考えています/))).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    )
    expect(el.querySelector('.thinking-bubble')).not.toBeNull()
    expect(el.querySelectorAll('.thinking-dish')).toHaveLength(4)
    expect(status).toHaveTextContent('考えています…（15 秒ほどかかります）')
  })

  it('提案が終わったら消え、案の一覧が出る', async () => {
    const api = new FakeMealsApi()
    api.hold = true
    const { user } = setup(api)
    await suggest(user)
    expect(await screen.findByTestId('thinking-chef')).toBeInTheDocument()

    await act(async () => api.release())

    expect(await screen.findAllByRole('article')).toHaveLength(3)
    expect(chef()).not.toBeInTheDocument()
  })

  it('提案が失敗したら消え、失敗の知らせが出る', async () => {
    const api = new FakeMealsApi()
    api.hold = true
    api.error = '本日の提案の上限に達しました'
    const { user } = setup(api)
    await suggest(user)
    expect(await screen.findByTestId('thinking-chef')).toBeInTheDocument()

    await act(async () => api.release())

    expect(await screen.findByRole('alert')).toBeInTheDocument()
    expect(chef()).not.toBeInTheDocument()
  })

  it('「同条件でもう一度」を待っている間も出る', async () => {
    const api = new FakeMealsApi()
    const { user } = setup(api)
    await suggest(user)
    await screen.findAllByRole('article')
    api.hold = true
    await user.click(screen.getByRole('button', { name: '同条件でもう一度' }))

    expect(await screen.findByTestId('thinking-chef')).toBeInTheDocument()
    await act(async () => api.release())
    await screen.findAllByRole('article')
    expect(chef()).not.toBeInTheDocument()
  })

  it('レシピを作っている間は、案の一覧にもダイアログにも出さず、「レシピを作っています…」だけを出す', async () => {
    const api = new FakeMealsApi()
    api.holdRecipes = true
    const { user } = setup(api)
    await suggest(user)
    const card = (await screen.findAllByRole('article'))[0]
    expect(card).toHaveTextContent('レシピを作っています…')
    await user.click(within(card).getByRole('button', { name: /のレシピを見る$/ }))
    const dialog = await screen.findByRole('dialog')

    expect(dialog).toHaveTextContent('レシピを作っています…')
    expect(chef()).not.toBeInTheDocument()
  })

  it('タブを移って戻っても、まだ待っていれば出ている', async () => {
    const api = new FakeMealsApi()
    api.hold = true
    const first = setup(api)
    await suggest(first.user)
    await screen.findByTestId('thinking-chef')

    comeBack(first)

    expect(screen.getByTestId('thinking-chef')).toBeInTheDocument()
    await act(async () => api.release())
    await screen.findAllByRole('article')
    expect(chef()).not.toBeInTheDocument()
  })
})
