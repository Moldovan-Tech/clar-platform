import { expect, test, type Page } from '@playwright/test';
import {
  ADMIN_EMAIL,
  deleteDocument,
  expectNoHorizontalOverflow,
  patchDocument,
  readDocument,
  signInWithGoogle,
  uidOf,
  uniqueEmail
} from './helpers';

// Pasa por una Cloud Function del emulador: con la suite en paralelo su arranque puede tardar
const SERVER_CALL = { timeout: 30_000 };
// Una hora más: el reloj de la pantalla avanza por minutos, y justo en el límite aún no habría pasado el último día
const daysAgo = (days: number) => new Date(Date.now() - days * 86_400_000 - 3_600_000).toISOString();

const openAdmin = async (page: Page) => {
  await page.goto('/');
  await signInWithGoogle(page, ADMIN_EMAIL, 'Administración', { approve: false });
  await page.getByRole('button', { name: /^Administración/ }).click();
  await expect(page.getByRole('heading', { name: 'Administración' })).toBeVisible();
};

test('the admin sees when each account last used the app, with its color', async ({ page, browser }) => {
  // Dos inicios de sesión y la espera antes de apuntar el uso
  test.slow();
  const email = uniqueEmail();
  const userContext = await browser.newContext();
  const userPage = await userContext.newPage();
  await userPage.goto('/');
  await signInWithGoogle(userPage, email);
  // Unos segundos después de abrir la app, el servidor lo apunta
  const path = `activity/${await uidOf(email)}`;
  await expect.poll(async () => (await readDocument(path))?.lastUsedAt, SERVER_CALL).toBeTruthy();
  await userContext.close();

  await openAdmin(page);
  const entry = page
    .getByRole('region', { name: /^Con acceso/ })
    .getByRole('listitem', { name: new RegExp(email.replace(/[.+]/g, '\\$&')) });
  await expect(entry).toContainText('Último uso: hace menos de una hora');
  await expect(entry.locator('[data-activity="recent"]')).toBeVisible();

  // En vivo: hace tres días, hace diez y sin datos
  await patchDocument(path, { lastUsedAt: { stringValue: daysAgo(3) } });
  await expect(entry).toContainText('Último uso: hace 3 días');
  await expect(entry.locator('[data-activity="week"]')).toBeVisible();
  await patchDocument(path, { lastUsedAt: { stringValue: daysAgo(10) } });
  await expect(entry).toContainText('Último uso: hace 10 días');
  await expect(entry.locator('[data-activity="older"]')).toBeVisible();
  await deleteDocument(path);
  await expect(entry).toContainText('Sin datos de uso');
});

test('the admin sees how many accounts use the app by day, week, month and year', async ({ page }) => {
  // Un año sin uso real en la gráfica: no depende de las demás pruebas, que también cuentan
  const year = String(new Date().getFullYear() - 2);
  await patchDocument(`usage/year-${year}`, { accounts: { integerValue: '7' } });
  await openAdmin(page);
  await page.getByRole('button', { name: 'Uso', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Uso de CLAR' })).toBeVisible();
  for (const [name, caption] of [
    ['Semanas', 'Cuentas por semana, últimas 12 semanas'],
    ['Meses', 'Cuentas por mes, últimos 12 meses'],
    ['Días', 'Cuentas por día, últimos 30 días'],
    ['Años', 'Cuentas por año, últimos 5 años']
  ]) {
    await page.getByRole('button', { name, exact: true }).click();
    await expect(page.getByRole('figure', { name: caption })).toBeVisible();
  }
  await page.getByText('Ver los datos en una tabla').click();
  await expect(page.getByRole('row', { name: `${year} 7` })).toBeVisible();

  await page.setViewportSize({ width: 360, height: 740 });
  await expectNoHorizontalOverflow(page, 'uso de CLAR en el móvil');
  // El dato de una barra del centro, al señalarla, tampoco se sale
  await page.getByRole('button', { name: 'Semanas', exact: true }).click();
  const bar = page.locator('[data-usage-chart] .group').nth(5);
  await bar.hover();
  await expect(bar.getByText(/Semana del/)).toBeInViewport({ ratio: 1 });
  await expectNoHorizontalOverflow(page, 'uso de CLAR en el móvil, con el dato de una barra');
});

test('without connection, the usage says so instead of showing zeros', async ({ page, context }) => {
  await openAdmin(page);
  await context.setOffline(true);
  await page.getByRole('button', { name: 'Uso', exact: true }).click();
  await expect(page.getByText('Sin conexión: no hay datos de uso guardados en este dispositivo.')).toBeVisible(
    SERVER_CALL
  );
  await expect(page.getByRole('figure')).toHaveCount(0);
  await context.setOffline(false);
  await expect(page.getByRole('figure', { name: 'Cuentas por día, últimos 30 días' })).toBeVisible(SERVER_CALL);
});
