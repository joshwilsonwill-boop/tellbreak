import { expect, test } from '@playwright/test'

test.use({ hasTouch: true })

test.beforeEach(async ({ page }) => {
  await page.clock.install({ time: new Date('2026-12-16T17:00:00') })
  await page.goto('/')
  await expect(page.getByText('Unauthorized', { exact: true })).toHaveCount(0)
})

test('plays the full challenge with keyboard, pointer, and touch input, claims the seat, and reloads the champion', async ({ page }, testInfo) => {
  await expect(page.getByRole('heading', { name: /Your seat/ })).toBeVisible()
  await expect(page.getByText('SEAT OPEN')).toBeVisible()
  await expect(page.getByText('DEMO RUN', { exact: true })).toBeVisible()
  await page.screenshot({ path: testInfo.outputPath('attract-screen.png'), fullPage: true })
  await page.getByRole('button', { name: /TAKE THE CHALLENGE/ }).click()
  await expect(page.getByText('3', { exact: true })).toBeVisible()
  await page.clock.runFor(3000)
  await expect(page.getByText('TIME', { exact: true })).toBeVisible()
  await page.clock.runFor(1380)
  await page.keyboard.press('a')
  await expect(page.locator('.live-score-note')).not.toHaveText('WAIT FOR THE SIGNAL')
  await page.screenshot({ path: testInfo.outputPath('gameplay-screen.png'), fullPage: true })
  await page.clock.runFor(1350)
  await page.getByRole('button', { name: /CENTRE/ }).click()
  await page.clock.runFor(1050)
  await page.getByRole('button', { name: /RIGHT/ }).tap()
  await page.clock.runFor(60_000)

  await expect(page.getByRole('heading', { name: /Leave your/ })).toBeVisible()
  await page.getByLabel('ENTER THREE INITIALS').fill('TST')
  await page.getByRole('button', { name: /SAVE RESULT/ }).click()
  await expect(page.getByRole('heading', { name: 'SEAT CLAIMED' })).toBeVisible()
  await expect(page.getByText('FINAL SCORE')).toBeVisible()

  await page.reload()
  await expect(page.getByText('SEAT OCCUPIED')).toBeVisible()
  await expect(page.locator('.champion-name')).toHaveText('TST')
  await expect(page.getByText('CHAMPION REPLAY · TST', { exact: true })).toBeVisible()
})

test('preserves malformed local data, allows unsaved play, and uses GUE after the initials timeout', async ({ page }) => {
  await page.evaluate(() => localStorage.setItem('tellbreak-seat-v1', '{malformed'))
  await page.reload()
  await expect(page.getByText('SEAT DATA UNAVAILABLE')).toBeVisible()

  await page.getByRole('button', { name: /TAKE THE CHALLENGE/ }).click()
  await page.clock.runFor(3000)
  await expect(page.getByText('TIME', { exact: true })).toBeVisible()
  await page.clock.runFor(60_000)
  await expect(page.getByRole('heading', { name: /Leave your/ })).toBeVisible()
  await page.clock.runFor(30_000)

  await expect(page.getByRole('heading', { name: 'RUN COMPLETE' })).toBeVisible()
  await expect(page.getByText(/Not saved/)).toBeVisible()
  expect(await page.evaluate(() => localStorage.getItem('tellbreak-seat-v1'))).toBe('{malformed')
})

test('keeps the challenge controls visible on a portrait viewport and abandons a page-hidden run', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await expect(page.getByRole('heading', { name: /Your seat/ })).toBeVisible()
  await expect(page.getByRole('button', { name: /TAKE THE CHALLENGE/ })).toBeVisible()

  await page.getByRole('button', { name: /TAKE THE CHALLENGE/ }).click()
  await page.clock.runFor(3000)
  await expect(page.getByText('TIME', { exact: true })).toBeVisible()
  await page.evaluate(() => window.dispatchEvent(new Event('pagehide')))

  await expect(page.getByRole('heading', { name: /Run abandoned/ })).toBeVisible()
  await expect(page.getByText(/No score or seat transition was saved/)).toBeVisible()
})

test('falls back to the Canvas renderer when WebGL cannot initialize', async ({ page }) => {
  await page.addInitScript(() => {
    const originalGetContext = HTMLCanvasElement.prototype.getContext
    Object.defineProperty(HTMLCanvasElement.prototype, 'getContext', {
      configurable: true,
      value: function (this: HTMLCanvasElement, contextId: string, ...args: unknown[]) {
        if (contextId.startsWith('webgl')) return null
        return Reflect.apply(originalGetContext, this, [contextId, ...args])
      },
    })
  })
  await page.reload()

  await expect(page.locator('.attract-arena .game-canvas')).toBeVisible()
})

test('renders the normal bloom-enabled attract scene outside WebDriver', async ({ page }, testInfo) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'webdriver', { configurable: true, get: () => false })
  })
  await page.reload()

  await expect(page.getByText('DEMO RUN', { exact: true })).toBeVisible()
  await expect(page.locator('.attract-arena .arena-canvas')).toBeVisible()
  expect(await page.evaluate(() => navigator.webdriver)).toBe(false)
  await page.screenshot({ path: testInfo.outputPath('normal-renderer-attract.png'), fullPage: true })
})