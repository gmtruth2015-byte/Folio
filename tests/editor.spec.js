import { test, expect } from "@playwright/test";

// Exercise the real editor and its keyboard/pointer handlers with an isolated IPC store.
test.beforeEach(async ({ page }, testInfo) => {
  await page.addInitScript(() => {
    window.__TAURI_INTERNALS__ = {
      metadata: {
        currentWindow: { label: "main" },
        currentWebview: { label: "main" },
      },
      transformCallback: () => 1,
      invoke: async (cmd, args) => {
        const docs = JSON.parse(localStorage.testDocs || "[]");
        if (cmd === "set_ui_language") {
          sessionStorage.nativeLanguage = args.language;
          return;
        }
        if (cmd === "write_clipboard") {
          sessionStorage.testClipboard = JSON.stringify([args.text, args.html]);
          return;
        }
        if (cmd === "read_clipboard")
          return JSON.parse(sessionStorage.testClipboard || '["",null]');
        if (cmd === "versions") return [];
        if (cmd === "export_html") {
          sessionStorage.testExport = args.html;
          return true;
        }
        if (cmd === "favorite") {
          docs.find((d) => d.id === args.id).favorite = args.value;
          localStorage.testDocs = JSON.stringify(docs);
          return;
        }

        if (cmd === "vault_path") {
          const root = localStorage.testRoot || "/cloud/Folio";
          return {
            root,
            cloud: "/cloud/Folio",
            available: !sessionStorage.testOffline || root !== "/cloud/Folio",
            paths: JSON.parse(localStorage.testPaths || "[]"),
          };
        }
        if (cmd === "choose_vault") {
          const result = sessionStorage.testPick;
          if (result === "error") throw "Папка недоступна";
          if (!result) return null;
          localStorage.testRoot = result;
          localStorage.testPaths = JSON.stringify([
            ...new Set([...JSON.parse(localStorage.testPaths || "[]"), result]),
          ]);
          return result;
        }
        if (cmd === "switch_vault") {
          localStorage.testRoot = args.path;
          return;
        }
        if (cmd === "trash_note" || cmd === "restore_note") {
          const doc = docs.find((d) => d.id === Number(args.id ?? args.key));
          doc.trashed = cmd === "trash_note";
          localStorage.testDocs = JSON.stringify(docs);
          return doc.relative;
        }
        if (cmd === "list_trash")
          return docs
            .filter((d) => d.trashed)
            .map((d) => ({ key: String(d.id), relative: d.relative }));
        if (cmd === "entries")
          return {
            notes: docs.filter(
              (d) => !d.trashed && (d.title + d.plain).includes(args.query),
            ),
            folders: JSON.parse(localStorage.testFolders || "[]"),
          };
        if (cmd === "new_folder") {
          const folders = JSON.parse(localStorage.testFolders || "[]");
          folders.push([args.parent, args.name].filter(Boolean).join("/"));
          localStorage.testFolders = JSON.stringify(folders);
          return;
        }
        if (cmd === "move_note") {
          const doc = docs.find((d) => d.id === args.id);
          doc.folder = args.folder;
          doc.relative = [args.folder, doc.title + ".md"]
            .filter(Boolean)
            .join("/");
          localStorage.testDocs = JSON.stringify(docs);
          return;
        }
        if (cmd === "create_note") {
          const id = docs.length + 1;
          docs.push({
            ...args,
            id,
            relative: [args.folder, (args.title || "Без названия") + ".md"]
              .filter(Boolean)
              .join("/"),
          });
          localStorage.testDocs = JSON.stringify(docs);
          return id;
        }
        if (cmd === "read_note") {
          const d = docs.find((d) => d.id === args.id);
          return [d.title, d.content];
        }
        if (cmd === "save_note") {
          Object.assign(
            docs.find((d) => d.id === args.id),
            args,
          );
          localStorage.testDocs = JSON.stringify(docs);
          return { title: args.title, conflict: false };
        }
        return null;
      },
    };
  });
  await page.goto("/");
  await expect(page.locator("#error")).toHaveText("");
  await expect(page.locator("#welcome")).toBeVisible();
  if (!testInfo.tags.includes("@welcome")) {
    await page.locator("#finishWelcome").click();
    await expect(page.locator("#app")).not.toHaveAttribute("inert", "");
  }
});
test("table creation, Tab, row operations, resizing and persistence", async ({
  page,
}) => {
  await page.locator("#new").click();
  await expect(page.locator("#error")).toHaveText("");
  await expect(page.locator(".note")).toHaveCount(2);
  await page.locator("#title").fill("Рабочая таблица");
  await page.getByRole("button", { name: "Вставить таблицу" }).click();
  await page.getByRole("button", { name: "2 × 3", exact: true }).click();
  const table = page.locator(".tiptap table");
  await expect(table.locator("tr")).toHaveCount(3);
  const cell = table.locator("td").first();
  await cell.click();
  await page.keyboard.insertText("Первый абзац");
  await page.keyboard.press("Tab");
  await page.keyboard.insertText("Второй абзац");
  await expect(table.locator("td").nth(1)).toHaveText("Второй абзац");
  await page.getByRole("button", { name: "Действия с таблицей" }).click();
  await page.getByRole("button", { name: "Строка ниже", exact: true }).click();
  await expect(table.locator("tr")).toHaveCount(4);
  const rect = await cell.boundingBox();
  await page.mouse.move(rect.x + rect.width - 1, rect.y + 9);
  await page.mouse.down();
  await page.mouse.move(rect.x + rect.width - 56, rect.y + 9, { steps: 10 });
  await page.mouse.up();
  await expect
    .poll(() => cell.evaluate((el) => el.getBoundingClientRect().width))
    .toBeLessThan(rect.width - 25);
  await page.reload();
  await expect(page.locator("#title")).toHaveValue("Рабочая таблица");
  await expect(table.locator("tr")).toHaveCount(4);
  await expect(cell).toHaveText("Первый абзац");
  await expect
    .poll(() => cell.evaluate((el) => el.getBoundingClientRect().width))
    .toBeLessThan(rect.width - 25);
});
test("plain text spreadsheet paste fills adjacent cells", async ({ page }) => {
  await page.locator(".tiptap td").first().click();
  await page.locator(".tiptap").evaluate((el) => {
    const data = new DataTransfer();
    data.setData("text/plain", "Лес\tForest\nРека\tRiver");
    el.dispatchEvent(
      new ClipboardEvent("paste", {
        clipboardData: data,
        bubbles: true,
        cancelable: true,
      }),
    );
  });
  await expect(page.locator(".tiptap td").nth(1)).toHaveText("Forest");
  await expect(page.locator(".tiptap td").nth(3)).toHaveText("River");
});
test("theme persists and source mode preserves Obsidian properties and links", async ({
  page,
}) => {
  await page.locator("#settingsBtn").click();
  await page.locator("#theme").selectOption("dark");
  await page.locator("#closeSettings").click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  const raw = "---\ntags: [проект]\n---\n\n# Глава\n\n[[Лето]]\n";
  await page.locator("#sourceToggle").click();
  await page.locator("#source").fill(raw);
  await page.reload();
  await expect(page.locator("#source")).toHaveValue(raw);
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
});
test("style presets and independent typeface survive restart", async ({
  page,
}) => {
  await page.locator("#settingsBtn").click();
  await page.getByRole("button", { name: "Синие чернила" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-palette", "ink");
  await page.locator("#family").selectOption("mono");
  await page.locator("#closeSettings").click();
  await page.reload();
  await expect(page.locator(".tiptap")).toHaveCSS("font-family", /"PT Mono"/);
  await expect(page.locator("html")).toHaveAttribute("data-palette", "ink");
  await page.locator("#settingsBtn").click();
  await page.locator("#restoreStyle").click();
  await expect(page.locator("html")).toHaveAttribute(
    "data-palette",
    "typewriter",
  );
});
test("tabs keep edits, restore the session and reopen closed documents", async ({
  page,
}) => {
  const mod = (await page.evaluate(() => /mac/i.test(navigator.platform)))
    ? "Meta"
    : "Control";
  await page.keyboard.press(mod + "+t");
  await expect(page.locator("#startPage")).toBeVisible();
  await page.locator("#blankDoc").click();
  await page.locator("#title").fill("Вторая глава");
  await page.locator(".tiptap").click();
  await page.keyboard.insertText("Кот и ёж");
  await expect(page.locator("#words")).toContainText("Символов · 8");
  await page.keyboard.press(mod + "+1");
  await expect(page.locator("#title")).toHaveValue("Дом у воды");
  await page.reload();
  await expect(page.getByRole("tab")).toHaveCount(2);
  await page.keyboard.press("Control+Tab");
  await expect(page.locator(".tiptap")).toHaveText("Кот и ёж");
  await page.getByRole("button", { name: "Закрыть: Вторая глава" }).click();
  await expect(page.getByRole("tab")).toHaveCount(1);
  await page.keyboard.press(mod + "+Shift+t");
  await expect(page.locator("#title")).toHaveValue("Вторая глава");
  await page.keyboard.press(mod + "+Comma");
  await page.getByRole("button", { name: "Редактор", exact: true }).click();
  await page.locator("#countSpaces").uncheck();
  await page.locator("#showWords").uncheck();
  await page.locator("#closeSettings").click();
  await expect(page.locator("#words")).toHaveText("Символов · 6");
});
test("folder tree, sized panels and command palette", async ({ page }) => {
  await page.locator("#newFolder").click();
  await page.locator("#folderName").fill("Роман");
  await page.getByRole("button", { name: "Создать", exact: true }).click();
  await page.locator("#new").click();
  await expect
    .poll(() =>
      page.evaluate(() => JSON.parse(localStorage.testDocs).at(-1).folder),
    )
    .toBe("Роман");
  await page.locator("#compact").click();
  await page.locator("#divider").focus();
  await page.keyboard.press("ArrowLeft");
  await page.reload();
  await expect(page.locator("#compact")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(page.locator("#divider")).toHaveAttribute(
    "aria-valuenow",
    "234",
  );
  const mod = (await page.evaluate(() => /mac/i.test(navigator.platform)))
    ? "Meta"
    : "Control";
  await page.keyboard.press(mod + "+p");
  await page.locator("#pickQuery").fill("Компактные");
  await page.keyboard.press("Enter");
  await expect(page.locator("#compact")).toHaveAttribute(
    "aria-pressed",
    "false",
  );
});
for (const [width, height, theme] of [
  [760, 520, "dark"],
  [1200, 800, "light"],
]) {
  test(`window controls, dialogs and empty tab at ${width} × ${height} (${theme})`, async ({
    page,
  }, info) => {
    await page.setViewportSize({ width, height });
    const errors = [];
    page.on("pageerror", (err) => errors.push(err.message));
    const toggle = page.locator("#focus"),
      settings = page.locator("#settingsBtn");
    async function reachable(locator) {
      await expect(locator).toBeVisible();
      expect(
        await locator.evaluate((el) => {
          const r = el.getBoundingClientRect();
          return (
            r.left >= 0 &&
            r.right <= innerWidth + 1 &&
            r.top >= 0 &&
            r.bottom <= innerHeight + 1 &&
            el.contains(
              document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2),
            )
          );
        }),
      ).toBe(true);
    }
    await reachable(toggle);
    await reachable(settings);
    await settings.click();
    await page.selectOption("#theme", theme);
    await page.getByRole("button", { name: "Редактор", exact: true }).click();
    await page
      .locator("#hotkeyList")
      .getByRole("button", { name: "Восстановить сочетания" })
      .scrollIntoViewIfNeeded();
    await reachable(page.locator("#closeSettings"));
    await page.getByRole("button", { name: "Хранилища", exact: true }).click();
    await expect(page.locator("#vaultSelect")).toBeVisible();
    await page.locator("#closeSettings").click();
    await page.locator("#newFolder").click();
    await reachable(page.locator("#folderForm [data-dismiss]"));
    await page.locator("#folderForm [data-dismiss]").click();
    await page.locator(".noteline").first().hover();
    await page.locator(".moveFile").first().click();
    await reachable(page.locator("#moveFolder"));
    await page.locator("#moveForm [data-dismiss]").click();
    await page.locator("#sourceToggle").click();
    await expect(page.locator("#source")).toBeVisible();
    await page.locator("#sourceToggle").click();
    await page.locator("#history").click();
    await reachable(page.locator("#closeDialog"));
    await page.locator("#closeDialog").click();
    await page.locator("#addTab").click();
    await page
      .getByRole("button", { name: "Свернуть меню", exact: true })
      .click();
    await expect(page.locator("#library")).toBeHidden();
    await page.reload();
    await reachable(settings);
    await expect(toggle).toHaveText("Показать меню");
    await expect(page.locator("#library")).toBeHidden();
    const open = page.locator("#pickDoc"),
      create = page.locator("#blankDoc");
    await reachable(open);
    await reachable(create);
    if (process.env.FOLIO_CAPTURE_UI)
      await page.screenshot({
        path: process.env.FOLIO_CAPTURE_UI + "/blank-" + width + ".png",
      });
    await open.click();
    await page.locator("#pickResults button").first().click();
    await expect(page.locator(".tiptap")).toBeVisible();
    await toggle.click();
    await expect(page.locator("#library")).toBeVisible();
    if (process.env.FOLIO_CAPTURE_UI)
      await page.screenshot({
        path: process.env.FOLIO_CAPTURE_UI + "/editor-" + width + ".png",
      });
    expect(errors).toEqual([]);
    await expect(page.locator("#error")).toBeHidden();
  });
}
test("import, search, favorites and export remain usable in the smallest window", async ({
  page,
}) => {
  await page.setViewportSize({ width: 760, height: 520 });
  const name = "Глава " + "о путешествии ".repeat(12);
  await page.locator("#file").setInputFiles({
    name: name.trim() + ".md",
    mimeType: "text/markdown",
    buffer: Buffer.from("## Путевые заметки\n\nЛес у реки."),
  });
  await expect(page.locator(".tiptap h2")).toHaveText(["Путевые заметки"]);
  await page.locator("#star").click();
  await page.locator("#stars").click();
  await expect(page.locator(".note")).toHaveCount(1);
  await page.locator("#all").click();
  await page.locator("#query").fill("Лес у реки");
  await expect(page.locator(".note")).toHaveCount(1);
  await page.locator("#export").click();
  await expect
    .poll(() => page.evaluate(() => sessionStorage.testExport))
    .toContain("Путевые заметки");
  for (const palette of ["Синие чернила", "Машинопись", "Шалфей", "Графит"]) {
    await page.locator("#settingsBtn").click();
    await page.getByRole("button", { name: palette, exact: true }).click();
    for (const theme of ["light", "dark"]) {
      await page.selectOption("#theme", theme);
      await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
    }
    await page.locator("#closeSettings").click();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await expect(page.locator("#focus")).toBeInViewport();
    await expect(page.locator("#settingsBtn")).toBeInViewport();
  }
});

const menuItem = (page, name) =>
  page
    .getByRole("menuitem", { name, exact: true })
    .or(page.getByRole("menuitemcheckbox", { name, exact: true }));
async function contextAction(page, target, group, name) {
  await target.click({ button: "right", position: { x: 6, y: 6 } });
  if (group) await menuItem(page, group).click();
  await menuItem(page, name).click();
}
test("switches the live interface and native menu language without editing the manuscript", async ({
  page,
}) => {
  const original = await page.locator(".tiptap").innerHTML();
  await page.locator("#settingsBtn").click();
  await page
    .locator("#settings")
    .getByLabel("Язык интерфейса")
    .selectOption("en");
  await expect(page.getByRole("heading", { name: "Settings" })).toBeVisible();
  for (const name of ["Editor", "Vaults", "Appearance"])
    await page.getByRole("button", { name, exact: true }).click();
  await page.getByRole("button", { name: "Done", exact: true }).click();
  await expect(page.locator("#focus")).toContainText("Hide sidebar");
  await expect(page.locator("#words")).toContainText("Characters");
  await expect(page.locator(".directory").first()).toHaveText("Root");
  await expect(page.locator("#title")).toHaveValue("Дом у воды");
  expect(await page.locator(".tiptap").innerHTML()).toBe(original);
  await page.reload();
  await expect(page.locator("#settingsBtn")).toHaveAccessibleName("Settings");
  expect(await page.evaluate(() => sessionStorage.nativeLanguage)).toBe("en");
  await contextAction(
    page,
    page.locator(".note").first(),
    null,
    "Add to favorites",
  );
  await expect(page.locator("#star")).toHaveAttribute("aria-pressed", "true");
  await contextAction(
    page,
    page.locator(".note").first(),
    null,
    "Move to folder…",
  );
  await expect(page.locator("#moveForm")).toContainText("Vault root");
  await page.locator("#moveForm [data-dismiss]").click();
  await contextAction(
    page,
    page.locator(".directory").first(),
    null,
    "New subfolder",
  );
  await page.locator("#folderName").fill("Draft");
  await page.getByRole("button", { name: "Create", exact: true }).click();
  await contextAction(
    page,
    page.locator(".directory").filter({ hasText: "Draft" }),
    null,
    "New document in folder",
  );
  await expect(page.locator("#title")).toHaveValue("Untitled");
  await contextAction(page, page.locator(".docTab.current"), null, "Close tab");
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page
    .locator("#settings")
    .getByLabel("Interface language")
    .selectOption("ru");
  await expect(page.getByRole("heading", { name: "Настройки" })).toBeVisible();
});

test("right-click text formatting, undo, redo, clipboard and Markdown persistence", async ({
  page,
}) => {
  await page.locator("#new").click();
  const body = page.locator(".tiptap");
  await body.click();
  await page.keyboard.insertText("First second");
  await page.keyboard.press("Home");
  const point = await body.locator("p").evaluate((el) => {
    const range = document.createRange();
    range.setStart(el.firstChild, 0);
    range.setEnd(el.firstChild, 5);
    const selection = window.getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
    const r = range.getBoundingClientRect();
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
  });
  const clickAt = async (group, name) => {
    await page.mouse.click(point.x, point.y, { button: "right" });
    if (group) await menuItem(page, group).click();
    await menuItem(page, name).click();
  };
  for (const [name, tag] of [
    ["Полужирный", "strong"],
    ["Курсив", "em"],
    ["Подчёркнутый", "u"],
    ["Зачёркнутый", "s"],
  ]) {
    await clickAt("Текст", name);
    await expect(body.locator(tag)).toHaveText("First");
  }
  await clickAt(null, "Копировать");
  expect(
    JSON.parse(await page.evaluate(() => sessionStorage.testClipboard))[0],
  ).toBe("First");
  await clickAt(null, "Вырезать");
  await expect(body).toHaveText(" second");
  await body.focus();
  await page.keyboard.press("Shift+F10");
  await menuItem(page, "Вставить").click();
  await expect(body.locator("strong")).toHaveText("First");
  await clickAt(null, "Отменить");
  await clickAt(null, "Повторить");
  await expect(body).toHaveText("First second");
  await expect
    .poll(() =>
      page.evaluate(() => JSON.parse(localStorage.testDocs).at(-1).content),
    )
    .toContain("<u>");
  await page.reload();
  await expect(body.locator("u")).toHaveText("First");
  for (const [name, tag] of [
    ["Заголовок 1", "h1"],
    ["Заголовок 2", "h2"],
    ["Заголовок 3", "h3"],
    ["Абзац", "p"],
    ["Маркированный список", "ul"],
    ["Нумерованный список", "ol"],
    ["Цитата", "blockquote"],
  ]) {
    await contextAction(page, body.locator("strong").first(), "Текст", name);
    await expect(body.locator(tag).first()).toBeVisible();
    if (tag === "ol")
      await contextAction(page, body.locator("strong").first(), "Текст", name);
  }
});
test("right-click table commands use the clicked cell and preserve multi-cell selection", async ({
  page,
}) => {
  await page.locator("#new").click();
  const body = page.locator(".tiptap"),
    table = body.locator("table");
  await contextAction(page, body.locator("p"), "Вставить таблицу", "2 × 3");
  const cell = (r, c) => table.locator("tr").nth(r).locator("td,th").nth(c);
  const act = (r, c, name) => contextAction(page, cell(r, c), "Таблица", name);
  await cell(1, 0).click();
  await page.keyboard.insertText("A");
  await cell(2, 1).click();
  await page.keyboard.insertText("B");
  await act(1, 0, "Строку вверх");
  await expect(cell(0, 0)).toHaveText("A");
  await act(0, 0, "Строку вниз");
  await expect(cell(1, 0)).toHaveText("A");
  await act(1, 0, "Столбец вправо");
  await expect(cell(1, 1)).toHaveText("A");
  await act(1, 1, "Столбец влево");
  await expect(cell(1, 0)).toHaveText("A");
  await act(0, 0, "Строка выше");
  await act(1, 0, "Строка ниже");
  await expect(table.locator("tr")).toHaveCount(5);
  await act(0, 0, "Столбец слева");
  await act(0, 1, "Столбец справа");
  await expect(table.locator("tr").first().locator("td,th")).toHaveCount(4);
  await act(0, 0, "Удалить строку");
  await act(0, 0, "Удалить столбец");
  await act(0, 0, "Заголовок строки");
  await expect(table.locator("tr").first().locator("th")).toHaveCount(0);
  await act(1, 0, "Выбрать строку");
  await expect(table.locator(".selectedCell")).toHaveCount(3);
  await act(1, 1, "Объединить ячейки");
  await expect(cell(1, 0)).toHaveAttribute("colspan", "3");
  await act(1, 0, "Разделить ячейку");
  await expect(table.locator("tr").nth(1).locator("td,th")).toHaveCount(3);
  await act(1, 1, "Выбрать столбец");
  await expect(table.locator(".selectedCell")).toHaveCount(4);
  await act(2, 2, "Выбрать таблицу");
  await expect(table.locator(".selectedCell")).toHaveCount(12);
  await cell(0, 0).click();
  await cell(0, 0).click({ button: "right" });
  await menuItem(page, "Таблица").click();
  for (const name of [
    "Объединить ячейки",
    "Разделить ячейку",
    "Строку вверх",
    "Столбец влево",
  ])
    await expect(menuItem(page, name)).toBeDisabled();
  await page.keyboard.press("Escape");
  await act(1, 1, "Удалить таблицу");
  await expect(table).toHaveCount(0);
});
test("plain input and spreadsheet paste through context menus", async ({
  page,
}) => {
  await page.evaluate(
    () =>
      (sessionStorage.testClipboard = JSON.stringify([
        "One\tTwo\nThree\tFour",
        null,
      ])),
  );
  await contextAction(
    page,
    page.locator(".tiptap td").first(),
    null,
    "Вставить",
  );
  await expect(page.locator(".tiptap td").nth(3)).toHaveText("Four");
  await page.locator("#sourceToggle").click();
  const field = page.locator("#source");
  await field.fill("abc xyz");
  await field.focus();
  await field.evaluate((el) => el.setSelectionRange(0, 3));
  await page.keyboard.press("Shift+F10");
  await menuItem(page, "Вырезать").click();
  await expect(field).toHaveValue(" xyz");
  await page.keyboard.press("Shift+F10");
  await menuItem(page, "Вставить").click();
  await expect(field).toHaveValue("abc xyz");
});

test("every table and text context command has an English label, and copied cells keep their columns", async ({
  page,
}) => {
  const labels = await import("../src/en.json", { with: { type: "json" } });
  const table = page.locator(".tiptap table"),
    first = table.locator("td").first();
  const readGroup = async (group) => {
    await first.click({ button: "right" });
    await menuItem(page, group).click();
    const names = await page
      .locator(".context-menu button")
      .evaluateAll((nodes) => nodes.map((b) => b.ariaLabel));
    await page.keyboard.press("Escape");
    return names;
  };
  const tableRu = await readGroup("Таблица"),
    textRu = await readGroup("Текст");
  await page.locator("#settingsBtn").click();
  await page
    .locator("#settings")
    .getByLabel("Язык интерфейса")
    .selectOption("en");
  await page.locator("#closeSettings").click();
  expect(await readGroup("Table")).toEqual(
    tableRu.map((s) => labels.default[s]),
  );
  expect(await readGroup("Text")).toEqual(textRu.map((s) => labels.default[s]));
  await contextAction(page, first, "Table", "Select row");
  const original = await table
    .locator("tr")
    .nth(1)
    .locator("td")
    .allTextContents();
  await contextAction(page, first, null, "Cut");
  await expect(first).toHaveText("");
  const [plain, html] = await page.evaluate(() =>
    JSON.parse(sessionStorage.testClipboard),
  );
  expect(plain).toBe(original.join("\t"));
  expect(html).toContain("<td");
  await contextAction(page, first, null, "Paste");
  await expect(table.locator("tr").nth(1).locator("td")).toHaveText(original);
});

test(
  "welcome configures the live writing sample, saves preferences and opens the editor",
  { tag: "@welcome" },
  async ({ page }) => {
    const welcome = page.locator("#welcome");
    await expect(welcome).toHaveAccessibleName("Добро пожаловать");
    await expect(page.locator("#welcomeVault")).toHaveValue("/cloud/Folio");
    expect(await page.evaluate(() => localStorage.testDocs)).toBeUndefined();
    await page.setViewportSize({ width: 760, height: 520 });
    await expect(page.locator("#finishWelcome")).toBeInViewport();
    await welcome.getByLabel("Язык интерфейса").selectOption("en");
    await expect(welcome).toHaveAccessibleName("Welcome to Folio");
    await expect(welcome.locator(".specimen p")).toContainText("By evening");
    await expect(page.locator("#welcomeChoose")).toHaveAccessibleName(
      "Choose folder…",
    );
    await welcome.getByLabel("Theme", { exact: true }).selectOption("dark");
    await welcome.getByRole("button", { name: "Blue ink" }).click();
    await welcome.getByLabel("Writing font").selectOption("plex");
    await expect(welcome.locator(".specimen p")).toHaveCSS(
      "font-family",
      /"IBM Plex Mono"/,
    );
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    await expect(page.locator("#finishWelcome")).toBeInViewport();
    if (process.env.FOLIO_CAPTURE_WELCOME)
      await page.screenshot({
        path: process.env.FOLIO_CAPTURE_WELCOME + "/welcome-small.png",
      });
    await welcome.getByRole("button", { name: "Open editor" }).click();
    await expect(page.locator("#app")).not.toHaveAttribute("inert", "");
    await page.reload();
    await expect(page.locator("#app")).not.toHaveAttribute("inert", "");
    await expect(welcome).toBeHidden();
    await page.locator("#settingsBtn").click();
    await expect(page.locator("#family")).toHaveValue("plex");
    await expect(page.locator("#theme")).toHaveValue("dark");
    await page.getByRole("button", { name: "Open welcome screen" }).click();
    await expect(
      welcome.getByRole("button", { name: "Blue ink" }),
    ).toHaveAttribute("aria-pressed", "true");
    await page.keyboard.press("Escape");
    await expect(welcome).toBeHidden();
    await expect(page.locator("#title")).toHaveValue("Дом у воды");
  },
);

test(
  "welcome handles vault picker cancellation, failure, offline iCloud and an Obsidian folder",
  { tag: "@welcome" },
  async ({ page }) => {
    await page.evaluate(() => (sessionStorage.testOffline = "yes"));
    await page.reload();
    await expect(page.locator("#welcomeVaultHint")).toContainText(
      "Папка недоступна",
    );
    const pick = page.locator("#welcomeChoose");
    await pick.click();
    await expect(page.locator("#finishWelcome")).toBeEnabled();
    await expect(page.locator("#welcomeVault")).toHaveValue("/cloud/Folio");
    await page.evaluate(() => (sessionStorage.testPick = "error"));
    await pick.click();
    await expect(page.locator("#welcomeError")).toHaveText("Папка недоступна");
    await page.evaluate(() => (sessionStorage.testPick = "/local/Рукописи"));
    await pick.click();
    await expect(page.locator("#welcomeVault")).toHaveValue("/local/Рукописи");
    await expect(page.locator("#welcomeError")).toBeHidden();
    await page.locator("#finishWelcome").click();
    await expect(page.locator("#app")).not.toHaveAttribute("inert", "");
    await expect(page.locator("#vaultName")).toHaveText("Рукописи");
    await expect(page.locator("#startPage")).toBeVisible();
    expect(await page.evaluate(() => localStorage.testDocs)).toBeUndefined();
  },
);

test(
  "an existing writer sees their vault, language and appearance on upgrade and keeps the open manuscript",
  { tag: "@welcome" },
  async ({ page }) => {
    await page.evaluate(() => {
      localStorage.testRoot = "/local/Notes";
      localStorage.testPaths = JSON.stringify(["/local/Notes"]);
      localStorage.testDocs = JSON.stringify([
        {
          id: 7,
          title: "Draft",
          content: "My existing manuscript.",
          plain: "My existing manuscript.",
          relative: "Draft.md",
        },
      ]);
      localStorage.setItem(
        "folio.settings",
        JSON.stringify({
          palette: "graphite",
          family: "serif",
          theme: "light",
        }),
      );
      localStorage.setItem("folio.language", "en");
      localStorage.setItem("folio.current", "7");
      localStorage.setItem(
        "folio.tabs./local/Notes",
        JSON.stringify({ ids: [7], active: 7 }),
      );
    });
    await page.reload();
    await expect(page.locator("#welcome")).toHaveAccessibleName(
      "Welcome to Folio",
    );
    await expect(page.locator("#welcomeVault")).toHaveValue("/local/Notes");
    await expect(page.locator("#welcomeFamily")).toHaveValue("serif");
    await expect(
      page.locator("#welcome").getByRole("button", { name: "Graphite" }),
    ).toHaveAttribute("aria-pressed", "true");
    await page.locator("#finishWelcome").click();
    await expect(page.locator(".tiptap")).toHaveText("My existing manuscript.");
    await expect(page.getByRole("tab", { name: "Draft" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
  },
);

test(
  "first-run welcome fits a Mac desktop window",
  { tag: "@welcome" },
  async ({ page }) => {
    await page.setViewportSize({ width: 1200, height: 800 });
    await page.evaluate(() => document.fonts.ready);
    await expect(page.locator("#finishWelcome")).toBeInViewport();
    if (process.env.FOLIO_CAPTURE_WELCOME)
      await page.screenshot({
        path: process.env.FOLIO_CAPTURE_WELCOME + "/welcome.png",
      });
    await page.keyboard.press("Escape");
    await expect(page.locator("#app")).not.toHaveAttribute("inert", "");
    await expect(page.locator("#title")).toHaveValue("Дом у воды");
  },
);

test("document find crosses inline formatting, searches table cells and preserves Markdown", async ({
  page,
}) => {
  const raw =
    "Синий **берег**. СИНИЙ БЕРЕГ.\n\n| Место | Перевод |\n| --- | --- |\n| синий берег | shore |\n";
  await page.locator("#file").setInputFiles({
    name: "Поиск.md",
    mimeType: "text/markdown",
    buffer: Buffer.from(raw),
  });
  await expect(page.locator("#title")).toHaveValue("Поиск");
  const mod = await page.evaluate(() =>
    /mac/i.test(navigator.platform) ? "Meta" : "Control",
  );
  await page.keyboard.press(mod + "+f");
  const field = page.locator("#findQuery"),
    count = page.locator("#findCount");
  await expect(field).toBeFocused();
  await field.fill("синий берег");
  await expect(count).toHaveText("1 / 3");
  await expect(page.locator(".tiptap strong .find-current")).toHaveText(
    "берег",
  );
  await field.press("Enter");
  await expect(count).toHaveText("2 / 3");
  await page.locator("#findNext").click();
  await expect(page.locator(".tiptap td .find-current")).toHaveText(
    "синий берег",
  );
  await page.locator("#findNext").click();
  await expect(count).toHaveText("1 / 3");
  await field.press("Shift+Enter");
  await expect(count).toHaveText("3 / 3");
  await page.locator("#findCase").click();
  await expect(count).toHaveText("1 / 1");
  await field.fill("берег shore");
  await expect(count).toHaveText("Совпадений нет");
  await expect(page.locator("#findPrev")).toBeDisabled();
  await field.fill(".*");
  await expect(count).toHaveText("Совпадений нет");
  await field.fill("синий берег");
  await field.press("Escape");
  await expect(page.locator("#findBar")).toBeHidden();
  await expect(page.locator(".find-hit")).toHaveCount(0);
  expect(await page.evaluate(() => getSelection().toString())).toBe(
    "синий берег",
  );
  await page.locator("#export").click();
  expect(await page.evaluate(() => sessionStorage.testExport)).not.toContain(
    "find-current",
  );
  expect(
    await page.evaluate(() => JSON.parse(localStorage.testDocs).at(-1).content),
  ).toBe(raw);
});
test("find in Markdown source scrolls to wrapped results, updates after typing and returns selection", async ({
  page,
}) => {
  const raw =
    "---\ntags: [проект]\n---\n\n[[Лето]]\n\n" +
    "длинная строка ".repeat(600) +
    "[конец] и [КОНЕЦ]";
  await page.locator("#file").setInputFiles({
    name: "Source.md",
    mimeType: "text/markdown",
    buffer: Buffer.from(raw),
  });
  const source = page.locator("#source");
  await expect(source).toBeVisible();
  await page.locator("#findButton").click();
  const field = page.locator("#findQuery");
  await field.fill("[конец]");
  await expect(page.locator("#findCount")).toHaveText("1 / 2");
  await expect(page.locator("#findMirror mark")).toHaveCount(2);
  await expect
    .poll(() => source.evaluate((s) => s.scrollTop))
    .toBeGreaterThan(200);
  await field.press("Enter");
  await field.press("Escape");
  await expect(source).toBeFocused();
  expect(
    await source.evaluate((s) =>
      s.value.slice(s.selectionStart, s.selectionEnd),
    ),
  ).toBe("[КОНЕЦ]");
  await page.locator("#findButton").click();
  await expect(field).toHaveValue("[КОНЕЦ]");
  await expect(page.locator("#findCount")).toHaveText("2 / 2");
  await source.fill(raw + " [конец]");
  await expect(page.locator("#findCount")).toHaveText("2 / 3");
  await field.fill("---");
  await expect(page.locator("#findCount")).toHaveText("1 / 2");
  await page.locator("#sourceToggle").click();
  await expect(page.locator("#findCount")).toHaveText("Совпадений нет");
});
test("live document find follows tabs, edits, localization and empty tabs", async ({
  page,
}) => {
  await page.locator("#findButton").click();
  const field = page.locator("#findQuery");
  await field.fill("калитка");
  await expect(page.locator("#findCount")).toHaveText("1 / 1");
  await page.locator("#new").click();
  await expect(page.locator("#findCount")).toHaveText("Совпадений нет");
  await page.locator(".tiptap").click();
  await page.keyboard.insertText("Калитка, калитка");
  await expect(page.locator("#findCount")).toHaveText("1 / 2");
  await page.getByRole("tab", { name: "Дом у воды" }).click();
  await expect(page.locator("#findCount")).toHaveText("1 / 1");
  await field.fill("xyz");
  await page.locator("#settingsBtn").click();
  await page.locator("#language").selectOption("en");
  await page.locator("#closeSettings").click();
  await expect(page.locator("#findCount")).toHaveText("No matches");
  await expect(page.locator("#findButton")).toHaveAccessibleName(
    "Find in text",
  );
  await page.locator("#addTab").click();
  await expect(page.locator("#findBar")).toBeHidden();
  await expect(page.locator("#findButton")).toBeDisabled();
});

async function importManuscript(page, name, markdown) {
  await page.locator("#file").setInputFiles({
    name: name + ".md",
    mimeType: "text/markdown",
    buffer: Buffer.from(markdown),
  });
  await expect(page.locator("#title")).toHaveValue(name);
}
test("column replacement skips adjacent and merged cells, preserves marks and undoes as one edit", async ({
  page,
}) => {
  const raw =
    "Слово\n\n<table><tr><th>A</th><th>B</th></tr><tr><td>слово</td><td><strong>Слово</strong></td></tr><tr><td colspan='2'>слово</td></tr><tr><td>слово</td><td>слово</td></tr></table>\n\n| C | D |\n| --- | --- |\n| слово | слово |";
  await importManuscript(page, "Columns", raw);
  const first = page.locator(".tiptap table").first(),
    row = first.locator("tr").nth(1);
  await contextAction(
    page,
    row.locator("td").nth(1),
    "Таблица",
    "Заменить в этом столбце…",
  );
  await expect(page.locator("#replaceScope")).toHaveValue("column");
  await page.locator("#findQuery").fill("слово");
  await expect(page.locator("#findCount")).toHaveText("1 / 2");
  await page.locator("#replacement").fill("термин");
  await page.locator("#replaceAll").click();
  await expect(row.locator("strong")).toHaveText("термин");
  await expect(row.locator("td").first()).toHaveText("слово");
  await expect(first.locator("td[colspan='2']")).toHaveText("слово");
  await expect(page.locator(".tiptap table").nth(1)).toContainText("слово");
  await expect(page.locator("#replaceStatus")).toHaveText("Заменено: 2");
  await page.locator("#findClose").click();
  await page
    .locator("#toolbar button")
    .filter({ has: page.locator("svg") })
    .first()
    .click();
  await expect(row.locator("strong")).toHaveText("Слово");
  await expect(first).not.toContainText("термин");
});
test("visual and Markdown replacements respect selection and literal replacement characters", async ({
  page,
}) => {
  await importManuscript(page, "Text", "лес лес лес");
  const body = page.locator(".tiptap");
  await body.focus();
  await body.locator("p").evaluate((p) => {
    const r = document.createRange();
    r.setStart(p.firstChild, 4);
    r.setEnd(p.firstChild, 7);
    const sel = getSelection();
    sel.removeAllRanges();
    sel.addRange(r);
  });
  await page.keyboard.press(
    (await page.evaluate(() => /mac/i.test(navigator.platform)))
      ? "Meta+Alt+f"
      : "Control+h",
  );
  await page.locator("#replaceScope").selectOption("selection");
  await page.locator("#findQuery").fill("лес");
  await expect(page.locator("#findCount")).toHaveText("1 / 1");
  await page.locator("#replacement").fill("$1");
  await page.locator("#replaceOne").click();
  await expect(body).toHaveText("лес $1 лес");
  await page.locator("#sourceToggle").click();
  const s = page.locator("#source");
  await s.fill("лес лес лес [[x]]");
  await s.focus();
  await s.evaluate((e) => e.setSelectionRange(0, 7));
  await page.locator("#replaceToggle").click();
  await page.locator("#replaceScope").selectOption("selection");
  await page.locator("#findQuery").fill("лес");
  await page.locator("#replacement").fill("луг");
  await page.locator("#replaceAll").click();
  await expect(s).toHaveValue("луг луг лес [[x]]");
  await s.focus();
  await page.keyboard.press(
    (await page.evaluate(() => /mac/i.test(navigator.platform)))
      ? "Meta+z"
      : "Control+z",
  );
  await expect(s).toHaveValue("лес лес лес [[x]]");
  await page.locator("#replaceToggle").click();
  await page.locator("#replacement").fill("");
  await page.locator("#replaceAll").click();
  await expect(s).toHaveValue("   [[x]]");
});
test("outline opens repeated headings in rich text and Markdown, skipping YAML and code fences", async ({
  page,
}) => {
  const raw =
    "---\ntags: [проект]\n---\n\n# **Начало**\n\n> - #### Вложенный\n\n```md\n# Пример\n```\n\n" +
    "Абзац\n\n".repeat(90) +
    "Сцена\n-----\n\n### Сцена\n\n[[Лето]]";
  await importManuscript(page, "Outline", raw);
  await page.locator("#outlineButton").click();
  const list = page.locator("#outlineList");
  await expect(list.locator("button")).toHaveText([
    "Начало",
    "Вложенный",
    "Сцена",
    "Сцена",
  ]);
  await list.getByRole("button", { name: "Сцена" }).last().click();
  expect(
    await page
      .locator("#source")
      .evaluate((s) => s.value.slice(s.selectionStart, s.selectionStart + 3)),
  ).toBe("###");
  expect(
    await page.locator("#source").evaluate((s) => s.scrollTop),
  ).toBeGreaterThan(0);
  await page.locator("#sourceToggle").click();
  await page.locator("#outlineButton").click();
  await list.getByRole("button", { name: "Сцена" }).last().click();
  expect(
    await page.evaluate(
      () => getSelection().anchorNode.parentElement.closest("h3")?.textContent,
    ),
  ).toBe("Сцена");
});
test("header follows vertical scroll and the editor preference persists", async ({
  page,
}) => {
  await importManuscript(
    page,
    "Table",
    "| A | B |\n| --- | --- |\n" +
      Array.from({ length: 60 }, (_, i) => "| " + i + " | text |").join("\n"),
  );
  const c = page.locator("#scroll"),
    th = page.locator(".tiptap th").first();
  await c.evaluate((el) => (el.scrollTop = 650));
  const distance = () =>
    th.evaluate((el) =>
      Math.abs(
        el.getBoundingClientRect().top -
          document.querySelector("#scroll").getBoundingClientRect().top,
      ),
    );
  await expect.poll(distance).toBeLessThan(3);
  await page.locator("#settingsBtn").click();
  await page.locator('[data-pane="workspacePane"]').click();
  await page.locator("#pinHeaders").uncheck();
  await page.locator("#closeSettings").click();
  await expect.poll(distance).toBeGreaterThan(100);
  await page.reload();
  await c.evaluate((el) => (el.scrollTop = 650));
  await expect.poll(distance).toBeGreaterThan(100);
});
test("trash closes the removed tab and restores a manuscript with its pending edit", async ({
  page,
}) => {
  await importManuscript(page, "Delete me", "before");
  await page.locator(".tiptap p").click();
  await page.keyboard.press("End");
  await page.keyboard.insertText("!");
  await contextAction(
    page,
    page.locator(".note").filter({ hasText: "Delete me" }),
    null,
    "В корзину",
  );
  await expect(page.getByRole("tab", { name: "Delete me" })).toHaveCount(0);
  await expect(
    page.locator(".note").filter({ hasText: "Delete me" }),
  ).toHaveCount(0);
  await page.locator("#trashButton").click();
  await expect(page.locator("#trashList")).toContainText("Delete me.md");
  await page.getByRole("button", { name: "Восстановить", exact: true }).click();
  await expect(page.locator("#trashList")).toHaveText("Корзина пуста.");
  await page.locator("#trashDialog [data-dismiss]").click();
  await page.locator(".note").filter({ hasText: "Delete me" }).click();
  await expect(page.locator(".tiptap")).toHaveText("before!");
});

test("translated paragraphs stay level after editing, resizing and reopening Markdown", async ({
  page,
}) => {
  const long = "One much longer paragraph with words that wrap. ".repeat(9);
  const raw =
    "<table><tr><td><p><strong>Original</strong></p><p>Second</p><p>Extra</p></td>" +
    "<td><p>" +
    long +
    "</p><p>Translation</p></td></tr></table>\n\n| A | B |\n| --- | --- |\n| X | Y |";
  await importManuscript(page, "Parallel", raw);
  const table = page.locator(".tiptap table").first();
  const next = table.locator("td:first-child > p").nth(1);
  const firstTranslation = table.locator("td:nth-child(2) > p").first();
  const difference = () =>
    table.evaluate((el) => {
      const top = (p) => {
        const r = document.createRange();
        r.selectNodeContents(p);
        return r.getBoundingClientRect().top;
      };
      return Math.abs(
        top(el.rows[0].cells[0].children[1]) -
          top(el.rows[0].cells[1].children[1]),
      );
    });
  await next.click();
  const gap = page.getByRole("combobox", {
    name: "Интервал между абзацами в таблице",
  });
  await gap.selectOption("16");
  await expect(next).toHaveCSS("margin-top", "16px");
  const align = page.getByRole("button", {
    name: "Выровнять абзацы по столбцам",
  });
  await expect.poll(difference).toBeGreaterThan(15);
  await align.click();
  await expect(align).toHaveAttribute("aria-pressed", "true");
  await expect.poll(difference).toBeLessThan(1);
  await page.setViewportSize({ width: 820, height: 840 });
  await expect.poll(difference).toBeLessThan(1);
  await firstTranslation.click();
  await page.keyboard.insertText(long);
  expect((await firstTranslation.textContent()).length).toBeGreaterThan(
    long.length * 1.9,
  );
  await expect.poll(difference).toBeLessThan(1);
  await expect(table.locator("td:first-child > p")).toHaveCount(3);
  await expect(table.locator("strong")).toHaveText("Original");
  await expect(page.locator(".tiptap table").nth(1)).not.toHaveAttribute(
    "data-folio-align",
    "true",
  );
  await page.locator("#sourceToggle").click();
  const source = await page.locator("#source").inputValue();
  expect(source).toContain('data-folio-gap="16"');
  expect(source).toContain('data-folio-align="true"');
  expect(source).not.toContain("data-folio-layout");
  await page.locator("#sourceToggle").click();
  await expect.poll(difference).toBeLessThan(1);
  await expect
    .poll(() =>
      page.evaluate(() => JSON.parse(localStorage.testDocs).at(-1).content),
    )
    .toContain('data-folio-gap="16"');
  await page.reload();
  await next.click();
  await expect(gap).toHaveValue("16");
  await expect(align).toHaveAttribute("aria-pressed", "true");
  await expect.poll(difference).toBeLessThan(1);
  await align.click();
  await expect.poll(difference).toBeGreaterThan(15);
});

test("table layout context controls use English and restore ordinary pipe Markdown", async ({
  page,
}) => {
  await importManuscript(
    page,
    "Simple grid",
    "| A | B |\n| --- | --- |\n| X | Y |",
  );
  await page.locator("#settingsBtn").click();
  await page.locator("#language").selectOption("en");
  await page.locator("#closeSettings").click();
  const cell = page.locator(".tiptap td").first();
  await contextAction(page, cell, "Table", "Paragraph spacing in table");
  await menuItem(page, "No spacing").click();
  const table = page.locator(".tiptap table");
  await expect(table).toHaveAttribute("data-folio-gap", "0");
  await contextAction(page, cell, "Table", "Align paragraphs across columns");
  const align = page.getByRole("button", {
    name: "Align paragraphs across columns",
  });
  await expect(align).toHaveAttribute("aria-pressed", "true");
  await align.click();
  await page
    .getByRole("combobox", { name: "Paragraph spacing in table" })
    .selectOption("");
  await page.locator("#sourceToggle").click();
  const raw = await page.locator("#source").inputValue();
  expect(raw).toMatch(/\|\s*A\s*\|\s*B\s*\|/);
  expect(raw).not.toContain("<table");
});
