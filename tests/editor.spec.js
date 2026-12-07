import { test, expect } from "@playwright/test";

// Exercise the real editor and its keyboard/pointer handlers with an isolated IPC store.
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    window.__TAURI_INTERNALS__ = {
      metadata: {
        currentWindow: { label: "main" },
        currentWebview: { label: "main" },
      },
      transformCallback: () => 1,
      invoke: async (cmd, args) => {
        const docs = JSON.parse(localStorage.testDocs || "[]");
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

        if (cmd === "vault_path")
          return {
            root: "/cloud/Folio",
            cloud: "/cloud/Folio",
            available: true,
            paths: [],
          };
        if (cmd === "entries")
          return {
            notes: docs.filter((d) => (d.title + d.plain).includes(args.query)),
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
  await expect(page.locator("#app")).not.toHaveAttribute("inert", "");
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
  await page
    .locator("#file")
    .setInputFiles({
      name: name.trim() + ".md",
      mimeType: "text/markdown",
      buffer: Buffer.from("## Путевые заметки\n\nЛес у реки."),
    });
  await expect(page.locator(".tiptap h2")).toHaveText("Путевые заметки");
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
