import type { Locator, Page } from '@playwright/test'

export async function choose(page: Page, trigger: Locator, option: string | number) {
  await trigger.click()
  const item =
    typeof option === 'number'
      ? page.getByRole('option').nth(option)
      : page.getByRole('option', { name: option, exact: true })
  await item.click()
}
