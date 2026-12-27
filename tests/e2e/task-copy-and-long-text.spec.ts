import { expect, test } from '@playwright/test';
import {
  fillAndSaveTask,
  listDocuments,
  localDateFromToday,
  openTaskActions,
  patchDocument,
  signInWithGoogle,
  uidOf
} from './helpers';

const unique = () => Date.now().toString(36);
// Los campos de fecha muestran dd/mm/aaaa
const shown = (iso: string) => iso.split('-').reverse().join('/');

test('duplicates a task from «⋯»: the form opens with a copy and saving creates a second task', async ({ page }) => {
  await page.goto('/');
  const email = await signInWithGoogle(page);
  await page.getByRole('button', { name: 'Listas', exact: true }).click();

  const title = `Llamar al fontanero ${unique()}`;
  const description = 'Preguntar por la caldera y pedir presupuesto';
  const dueDate = localDateFromToday(5);
  await page.getByRole('button', { name: 'Añadir la primera tarea' }).click();
  await fillAndSaveTask(page, { title, description, dueDate, priority: 'HIGH' });

  // La original está en progreso y tiene una nota: la copia no se lleva ni lo uno ni lo otro
  await openTaskActions(page, title);
  await page.getByLabel(`Estado de «${title}»`).selectOption('IN_PROGRESS');
  const uid = await uidOf(email);
  const tasksPath = `users/${uid}/tasks`;
  const [original] = await listDocuments(tasksPath);
  await patchDocument(`${tasksPath}/${original.id}`, {
    observations: {
      arrayValue: {
        values: [
          {
            mapValue: {
              fields: {
                id: { stringValue: 'obs-1' },
                type: { stringValue: 'note' },
                text: { stringValue: 'Nota de la original' },
                createdAt: { stringValue: new Date().toISOString() }
              }
            }
          }
        ]
      }
    }
  });

  await openTaskActions(page, title);
  await page.getByRole('button', { name: `Duplicar «${title}»` }).click();

  // Se abre como tarea nueva, con los datos de la original
  const form = page.getByRole('dialog', { name: 'Duplicar la tarea' });
  await expect(form.getByLabel(/^Tarea/)).toHaveValue(title);
  await expect(form.getByLabel(/^Prioridad/)).toHaveValue('HIGH');
  await expect(form.getByLabel('Fecha límite', { exact: true })).toHaveValue(shown(dueDate));
  await expect(form.getByPlaceholder(/^Detalla el resultado esperado/)).toHaveValue(description);
  await expect(form.getByText('Nota de la original')).toHaveCount(0);

  const copy = `${title} (segunda visita)`;
  await form.getByLabel(/^Tarea/).fill(copy);
  await form.getByRole('button', { name: 'Guardar la tarea' }).click();
  await expect(form).toBeHidden();

  // Las dos están en la lista; la copia es otra tarea, pendiente y sin notas, y la original no ha cambiado
  await expect(page.getByRole('button', { name: `Editar «${title}»`, exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: `Editar «${copy}»`, exact: true })).toBeVisible();
  await expect.poll(async () => (await listDocuments(tasksPath)).length).toBe(2);
  const docs = await listDocuments(tasksPath);
  const orig = docs.find((t) => t.title === title)!;
  const dup = docs.find((t) => t.title === copy)!;
  expect(dup.id).not.toBe(orig.id);
  expect(dup.status).toBe('PENDING');
  expect(dup.observations).toEqual({});
  expect([dup.priority, dup.description, dup.dueDate]).toEqual(['HIGH', description, dueDate]);
  expect(orig.status).toBe('IN_PROGRESS');
  expect([orig.priority, orig.description, orig.dueDate]).toEqual(['HIGH', description, dueDate]);
  expect((orig.observations as { values: unknown[] }).values).toHaveLength(1);
});

test('a copy of a repeating task whose repetition is overdue starts at the next one, not in the past', async ({
  page
}) => {
  await page.goto('/');
  await signInWithGoogle(page);
  await page.getByRole('button', { name: 'Listas', exact: true }).click();

  const title = `Regar las plantas ${unique()}`;
  const until = localDateFromToday(60);
  await page.getByRole('button', { name: 'Añadir la primera tarea' }).click();
  await fillAndSaveTask(page, {
    title,
    startDate: localDateFromToday(-3),
    dueDate: until,
    repeat: { frequency: 'DAILY' }
  });

  await openTaskActions(page, title);
  await page.getByRole('button', { name: `Duplicar «${title}»` }).click();
  const form = page.getByRole('dialog', { name: 'Duplicar la tarea' });
  // Diaria y sin hora: la siguiente que aún no ha vencido es hoy. Conserva la repetición y su fin
  await expect(form.getByLabel('Fecha de inicio', { exact: true })).toHaveValue(shown(localDateFromToday(0)));
  await expect(form.getByLabel('Repetir')).toHaveValue('DAILY');
  await expect(form.getByLabel('Fecha límite', { exact: true })).toHaveValue(shown(until));
});

test('closing an unchanged copy does not leave a draft or a task', async ({ page }) => {
  await page.goto('/');
  await signInWithGoogle(page);
  await page.getByRole('button', { name: 'Listas', exact: true }).click();

  const title = `Enviar la factura ${unique()}`;
  await page.getByRole('button', { name: 'Añadir la primera tarea' }).click();
  await fillAndSaveTask(page, { title });

  await openTaskActions(page, title);
  await page.getByRole('button', { name: `Duplicar «${title}»` }).click();
  const form = page.getByRole('dialog', { name: 'Duplicar la tarea' });
  await expect(form.getByLabel(/^Tarea/)).toHaveValue(title);
  await page.keyboard.press('Escape');
  await expect(form).toBeHidden();

  await expect(page.getByRole('button', { name: `Editar «${title}»`, exact: true })).toHaveCount(1);

  // Con un cambio, cerrarla sí la guarda como borrador: si el primer cierre hubiera dejado otro, habría dos
  await openTaskActions(page, title);
  await page.getByRole('button', { name: `Duplicar «${title}»` }).click();
  await form.getByLabel(/^Tarea/).fill(`${title} bis`);
  await page.keyboard.press('Escape');
  await expect(form).toBeHidden();
  await page.getByRole('button', { name: /^Borradores/ }).click();
  await expect(page.getByRole('dialog', { name: 'Borradores de tareas (1)' })).toBeVisible();
});

test('on a 360px phone a long title is shown whole in the form, and Enter still saves', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto('/');
  await signInWithGoogle(page);
  await page.getByRole('button', { name: 'Listas', exact: true }).click();

  const title = `Llamar al proveedor de material de oficina para acordar el plazo de entrega ${unique()}`;
  await page.getByRole('button', { name: 'Añadir la primera tarea' }).click();
  const field = page.getByRole('dialog').getByLabel(/^Tarea/);
  // Un salto de línea pegado pasa a ser un espacio: el título sigue siendo una sola línea de texto
  await field.fill(title.replace('para acordar', 'para\nacordar'));
  await expect(field).toHaveValue(title);

  // El campo crece hacia abajo: todo el texto cabe sin desplazarse dentro de él
  const fits = await field.evaluate((el) => el.scrollHeight <= el.clientHeight + 1 && el.clientHeight > 40);
  expect(fits, 'el título se ve entero en varias líneas').toBe(true);

  await field.press('Enter');
  await expect(page.getByRole('dialog')).toBeHidden();

  // Al volver a abrirla, el título se ve entero también
  await page.getByRole('button', { name: `Editar «${title}»`, exact: true }).click();
  const edit = page.getByRole('dialog', { name: 'Editar la tarea' }).getByLabel(/^Tarea/);
  await expect(edit).toHaveValue(title);
  expect(await edit.evaluate((el) => el.scrollHeight <= el.clientHeight + 1)).toBe(true);
});

test('a long description shows «Ver más» on the card and unfolds whole', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto('/');
  await signInWithGoogle(page);
  await page.getByRole('button', { name: 'Listas', exact: true }).click();

  const title = `Preparar la reunión ${unique()}`;
  const description =
    'Revisar el presupuesto del trimestre, preparar las diapositivas con las cifras de ventas, ' +
    'enviar el orden del día a todo el equipo y reservar la sala grande con proyector para el jueves';
  await page.getByRole('button', { name: 'Añadir la primera tarea' }).click();
  await fillAndSaveTask(page, { title, description });

  const more = page.getByRole('button', { name: 'Ver más' });
  await expect(more).toHaveAttribute('aria-expanded', 'false');
  await more.click();
  const less = page.getByRole('button', { name: 'Ver menos' });
  await expect(less).toHaveAttribute('aria-expanded', 'true');
  const text = page.getByText(description);
  expect(await text.evaluate((el) => el.scrollHeight <= el.clientHeight + 1)).toBe(true);

  // «Ver menos» la vuelve a cortar
  await less.click();
  await expect(more).toHaveAttribute('aria-expanded', 'false');
  expect(await text.evaluate((el) => el.scrollHeight > el.clientHeight + 1)).toBe(true);

  // Una descripción corta no lleva el botón
  const short = `Enviar el acta ${unique()}`;
  await page.getByRole('button', { name: 'Añadir tarea', exact: true }).click();
  await fillAndSaveTask(page, { title: short, description: 'Antes del viernes' });
  await expect(page.getByText('Antes del viernes')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Ver más' })).toHaveCount(1);
});
