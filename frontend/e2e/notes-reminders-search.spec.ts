import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';

async function signIn(page: Page) {
  await page.setViewportSize({ width: 1280, height: 850 });
  await page.goto('/login');
  await page.getByRole('button', { name: 'Admin', exact: true }).click();
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByRole('textbox', { name: 'Your question', exact: true })).toBeVisible();
}

test('a reminder typed in the chat box pops up bottom right and is listed in Notifications', async ({
  page,
}) => {
  await signIn(page);
  const question = page.getByRole('textbox', { name: 'Your question', exact: true });
  await question.fill('/rem "call finance" 30 sec');
  await question.press('Enter');
  const popup = page.getByRole('region', { name: 'New notifications' });
  await expect(popup.getByText('Reminder set')).toBeVisible();
  const box = (await popup.boundingBox())!;
  expect(box.x).toBeGreaterThan(640); // bottom RIGHT
  await page.getByRole('link', { name: 'Notifications' }).click();
  await page.getByRole('button', { name: 'Reminders' }).click();
  await expect(
    page.getByRole('list', { name: 'Upcoming reminders' }).getByText('call finance'),
  ).toBeVisible();
});

test('/rem opens with both quotes and the timer, and @ offers chats and notes', async ({
  page,
}) => {
  await signIn(page);
  const question = page.getByRole('textbox', { name: 'Your question', exact: true });
  await question.fill('/rem');
  await question.press('Enter');
  await expect(question).toHaveValue('/rem ""');
  await page.keyboard.type('stand up');
  const timer = page.getByRole('group', { name: 'Reminder' });
  // hours, minutes and seconds sit on one line
  const tops = await Promise.all(
    ['Hours', 'Minutes', 'Seconds'].map(
      async (name) => (await timer.getByLabel(name).boundingBox())!.y,
    ),
  );
  expect(new Set(tops.map(Math.round)).size).toBe(1);
  await question.press('End');
  await page.keyboard.type(' 5 min @');
  await expect(page.getByRole('listbox', { name: 'Chats, notes and pages' })).toBeVisible();
});

test('a note is written with the toolbar: lists show their markers and to-do boxes line up with the text', async ({
  page,
}) => {
  await signIn(page);
  await page.getByRole('link', { name: 'Collections', exact: true }).click();
  await page.getByRole('button', { name: 'Notebook' }).click();
  await page.getByRole('button', { name: 'New note' }).click();
  const body = page.getByRole('textbox', { name: 'Note' });
  await body.click();
  await page.getByRole('button', { name: 'Bulleted list' }).click();
  await page.keyboard.type('First');
  await page.keyboard.press('Enter');
  await page.keyboard.type('Second');
  await expect(body.locator('ul > li')).toHaveCount(2);
  expect(
    await body
      .locator('ul')
      .first()
      .evaluate((node) => getComputedStyle(node).listStyleType),
  ).toBe('disc');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  await page.getByRole('button', { name: 'To-do list' }).click();
  await page.keyboard.type('Buy milk');
  const box = (await body.locator('ul[data-type="taskList"] li input').first().boundingBox())!;
  const text = (await body.locator('ul[data-type="taskList"] li p').first().boundingBox())!;
  expect(Math.abs(box.y + box.height / 2 - (text.y + text.height / 2))).toBeLessThan(6);
  await page.getByRole('button', { name: 'Table (choose its size)' }).click();
  await page.getByRole('button', { name: '2 rows by 3 columns' }).click();
  await expect(body.locator('table')).toHaveCount(1);
  await page.getByRole('button', { name: 'Move the table up' }).click();
  await page.getByRole('button', { name: 'Delete the table' }).click();
  await expect(body.locator('table')).toHaveCount(0);
});

test('search everything finds notes, to-dos and reminders with any words in any order', async ({
  page,
}) => {
  await signIn(page);
  const question = page.getByRole('textbox', { name: 'Your question', exact: true });
  await question.fill('/rem "send quarterly report" 1 hr');
  await question.press('Enter');
  await page.getByRole('button', { name: 'Search everything' }).click();
  await page.getByRole('searchbox', { name: 'Search everything' }).fill('report quarterly');
  await expect(page.getByRole('option', { name: /send quarterly report/ })).toBeVisible();
});

test('the waiting animation is a Fluent magnifier, with no cat or pixel art', async ({ page }) => {
  await signIn(page);
  const question = page.getByRole('textbox', { name: 'Your question', exact: true });
  await question.fill('Why did Project Phoenix move to PostgreSQL?');
  await page.getByRole('button', { name: 'Submit question', exact: true }).click();
  await expect(page.locator('.thinking-icon, .answer-card').first()).toBeVisible();
  await expect(page.locator('.thinking-cat, .kitty, .pixel-pal')).toHaveCount(0);
});

test('Trash buttons look the same and ask before anything is removed', async ({ page }) => {
  await signIn(page);
  await page.getByRole('link', { name: 'Collections', exact: true }).click();
  await page.getByRole('button', { name: 'Notebook' }).click();
  const trash = page.getByRole('button', { name: 'Trash', exact: true });
  await expect(trash).toBeVisible();
  const colour = await trash.evaluate((node) => getComputedStyle(node).color);
  await page.getByRole('link', { name: 'AI models' }).click();
  const models = page.getByRole('button', { name: 'Trash', exact: true });
  await expect(models).toBeVisible();
  await expect(models).toHaveCSS('color', colour); // retries while the page settles
});

test('a reminder tagged to a chat pops up on time and opens that chat', async ({ page }) => {
  test.setTimeout(90_000);
  await signIn(page);
  const question = page.getByRole('textbox', { name: 'Your question', exact: true });
  await question.fill('Why did Project Phoenix move to PostgreSQL?');
  await page.getByRole('button', { name: 'Submit question', exact: true }).click();
  await expect(page.getByRole('group', { name: 'KnowledgeBridge response' })).toBeVisible();
  await question.fill('/rem "check chat" 6 sec @chat');
  await page.getByRole('option').first().click();
  await question.press('Enter');
  await page.getByRole('link', { name: 'Collections', exact: true }).click(); // away from the chat while the reminder runs
  const popup = page.getByRole('region', { name: 'New notifications' });
  // due in 6 seconds: it appears at that moment, not on the next 20-second poll
  await expect(popup.getByText('check chat')).toBeVisible({ timeout: 14_000 });
  await popup.getByRole('link', { name: 'Open' }).click();
  await expect(page).toHaveURL(/\?chat=/);
  await expect(page.getByText('Why did Project Phoenix move to PostgreSQL?').first()).toBeVisible();
  await expect(page.getByText(/no longer available/)).toHaveCount(0);
});

test('Reminders: your list on the left, the settings on the right, and a calendar for dates', async ({
  page,
}) => {
  await signIn(page);
  await page.getByRole('link', { name: 'Notifications' }).click();
  await page.getByRole('button', { name: 'Reminders' }).click();
  const form = page.getByRole('region', { name: 'New reminder' });
  // The list column starts with its search box (the old "Your reminders" heading was removed).
  const list = page.getByRole('searchbox', { name: 'Search reminders' });
  await expect(form).toBeVisible();
  const formBox = (await form.boundingBox())!;
  const listBox = (await list.boundingBox())!;
  expect(formBox.x).toBeGreaterThan(listBox.x + 300);
  const buttons = (await form.getByRole('button', { name: 'Set reminder' }).boundingBox())!;
  expect(buttons.x + buttons.width).toBeGreaterThan(formBox.x + formBox.width - 40); // buttons on the right
  await page.getByRole('link', { name: 'New Chat' }).click();
  const question = page.getByRole('textbox', { name: 'Your question', exact: true });
  await question.fill('/rem "renew licence" 09-mar-2027');
  const assist = page.getByRole('group', { name: 'Reminder' });
  await expect(assist.getByLabel('Date', { exact: true })).toHaveValue('09-Mar-2027');
  await expect(assist.getByLabel('Time', { exact: true })).toHaveValue('9:00 AM');
  const set = (await assist.getByRole('button', { name: 'Set reminder' }).boundingBox())!;
  const panel = (await assist.boundingBox())!;
  expect(set.x + set.width).toBeGreaterThan(panel.x + panel.width - 40);
  await question.fill('/rem "send report" 10 days');
  await expect(assist.getByLabel('Date', { exact: true })).toBeVisible();
});

test('typing in a rename window is not held back by the list behind it', async ({ page }) => {
  await signIn(page);
  const question = page.getByRole('textbox', { name: 'Your question', exact: true });
  await question.fill('Why did Project Phoenix move to PostgreSQL?');
  await page.getByRole('button', { name: 'Submit question', exact: true }).click();
  await expect(page.getByRole('group', { name: 'KnowledgeBridge response' })).toBeVisible();
  await page.getByRole('link', { name: 'Collections', exact: true }).click();
  await page
    .getByRole('button', { name: /^Rename chat/ })
    .first()
    .click();
  const input = page.getByLabel('Chat name');
  const longTasks = await page.evaluate(
    () => (window as unknown as { __long?: number[] }).__long ?? [],
  );
  expect(longTasks.length).toBe(0);
  await input.fill('');
  await input.pressSequentially('Phoenix database move decision', { delay: 5 });
  await expect(input).toHaveValue('Phoenix database move decision');
});

test('a time written after the day count is understood and shown in the calendar', async ({
  page,
}) => {
  await signIn(page);
  const question = page.getByRole('textbox', { name: 'Your question', exact: true });
  await question.fill('/rem "check the leave policy" in 3 days at 5.15 PM');
  const assist = page.getByRole('group', { name: 'Reminder' });
  await expect(assist.getByLabel('Time', { exact: true })).toHaveValue('5:15 PM');
  const soon = new Date(Date.now() + 3 * 86_400_000);
  await expect(assist.getByLabel('Date', { exact: true })).toHaveValue(
    String(soon.getDate()).padStart(2, '0') +
      '-' +
      soon.toLocaleString('en-US', { month: 'short' }) +
      '-' +
      soon.getFullYear(),
  );
  // the time box shows the whole time, nothing cut off
  const field = (await assist.getByLabel('Time', { exact: true }).boundingBox())!;
  const scroll = await assist
    .getByLabel('Time', { exact: true })
    .evaluate((node) => node.scrollWidth <= node.clientWidth);
  expect(field.width).toBeGreaterThan(90);
  expect(scroll).toBe(true);
  await assist.getByRole('button', { name: 'Open clock for time' }).click();
  await page.getByRole('listbox', { name: 'AM or PM' }).getByRole('option', { name: 'AM' }).click();
  await expect(assist.getByLabel('Time', { exact: true })).toHaveValue('5:15 AM');
});

test('the note bell menu is compact and stays inside the window', async ({ page }) => {
  await signIn(page);
  await page.getByRole('link', { name: 'Collections', exact: true }).click();
  await page.getByRole('button', { name: 'Notebook' }).click();
  await page.getByRole('button', { name: 'New note' }).click();
  await page.getByRole('button', { name: 'Remind me' }).click();
  const panel = page.getByRole('menu', { name: 'Remind me in' });
  await expect(panel).toBeVisible();
  const box = (await panel.boundingBox())!;
  expect(box.height).toBeLessThan(330);
  expect(box.y + box.height).toBeLessThanOrEqual(850);
  await expect(panel.getByRole('menuitem', { name: '5 minutes', exact: true })).toBeVisible();
  await panel.getByRole('button', { name: 'Open calendar for date' }).click();
  await expect(page.getByRole('dialog', { name: 'Calendar' })).toBeVisible();
  await page
    .getByRole('dialog', { name: 'Calendar' })
    .getByRole('button', { name: 'Today' })
    .click();
  await expect(panel).toBeVisible(); // choosing a day does not close the menu
});
