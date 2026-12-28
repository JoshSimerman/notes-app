import {
  test,
  expect,
  type APIRequestContext,
  type BrowserContext,
  type Page,
} from "@playwright/test";
import { makeNote, type Note } from "../shared/notes";
import { contentSecurityPolicy } from "../worker/security";

// These run against the production build, the only one with a service worker.
const origin = "http://127.0.0.1:5175";
test.use({ baseURL: origin, viewport: { width: 390, height: 844 } });

async function save(request: APIRequestContext, note: Note): Promise<Note> {
  const response = await request.put(`/api/notes/${note.id}`, {
    headers: { Origin: origin, "X-Keep-Request": "1" },
    data: { note, mutationId: crypto.randomUUID() },
  });
  expect(response.ok()).toBeTruthy();
  return (await response.json()).note;
}
async function serverNotes(request: APIRequestContext): Promise<Note[]> {
  return (await (await request.get("/api/notes")).json()).notes;
}
const listNote = (title: string, items: string[]): Note => ({
  ...makeNote(),
  title: `${title} ${crypto.randomUUID().slice(0, 8)}`,
  items: items.map((text) => ({ id: crypto.randomUUID(), text, done: false })),
});
const card = (page: Page, note: Note) =>
  page.locator("article").filter({ hasText: note.title });
const status = (page: Page, name: string) =>
  page.locator(".app-header").getByRole("status", { name, exact: true });
// Opens the app online until its files and the notes are on the device.
async function openOnline(page: Page) {
  await page.goto("/");
  await expect(status(page, "All saved")).toBeVisible();
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => {}));
  await expect
    .poll(() => page.evaluate(() => caches.has("keep.notes.v1")))
    .toBe(true);
}
// Like a phone shutting the app down and the owner opening it again.
async function reopen(context: BrowserContext, page: Page) {
  await page.close();
  const next = await context.newPage();
  await next.goto("/");
  return next;
}

test("opens offline with the last notes, and syncs offline changes later", async ({
  page,
  context,
  request,
}) => {
  const trip = await save(request, listNote("Trip", ["Passport", "Rail pass"]));
  await openOnline(page);
  await expect(card(page, trip)).toBeVisible();
  await context.setOffline(true);

  let app = await reopen(context, page);
  await expect(card(app, trip)).toContainText("Rail pass");
  await expect(status(app, "Offline")).toBeVisible();
  await expect(
    app.getByText(/You're offline\. Showing notes from/),
  ).toBeVisible();
  await app.screenshot({ path: "test-results/offline-mobile.png" });

  await card(app, trip).getByRole("checkbox", { name: "Passport" }).click();
  await app.getByRole("button", { name: "New note", exact: true }).click();
  const editor = app.getByRole("dialog");
  const title = `Made offline ${trip.id.slice(0, 8)}`;
  await editor.getByLabel("Note title").fill(title);
  await editor.getByRole("button", { name: "List item", exact: true }).click();
  await editor.getByLabel("List item").fill("Ramen place");
  await expect(editor.getByRole("status")).toHaveText("Saved offline");
  await app.screenshot({ path: "test-results/offline-editor.png" });
  await editor.getByRole("button", { name: "Close", exact: true }).click();
  await expect(app.getByText(/Changes to 2 notes will sync/)).toBeVisible();

  // The changes outlast the app being shut down before it reconnects.
  app = await reopen(context, app);
  await expect(app.locator("article").filter({ hasText: title })).toContainText(
    "Ramen place",
  );
  await expect(
    card(app, trip).getByRole("checkbox", { name: "Passport" }),
  ).toBeChecked();
  await expect(app.getByText(/Changes to 2 notes will sync/)).toBeVisible();

  await context.setOffline(false);
  await expect(status(app, "All saved")).toBeVisible();
  await expect(app.getByText(/You're offline/)).toBeHidden();
  const notes = await serverNotes(request);
  expect(notes.find((n) => n.id === trip.id)!.items[0].done).toBe(true);
  expect(notes.filter((n) => n.title === title)).toHaveLength(1);
  expect(
    await app.evaluate(() =>
      Object.keys(localStorage).filter((k) => k.startsWith("keep.pending")),
    ),
  ).toEqual([]);
});

test("works under the production content security policy", async ({
  page,
  context,
  request,
}) => {
  const note = await save(request, {
    ...listNote("Policy", ["One", "Two"]),
    color: "#403923",
  });
  const errors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  // The local server's own policy is looser, for Vite's development tools.
  await context.route(`${origin}/`, async (route) => {
    const response = await route.fetch();
    await route.fulfill({
      response,
      headers: {
        ...response.headers(),
        "content-security-policy": contentSecurityPolicy(false),
      },
    });
  });
  await openOnline(page);
  await expect(card(page, note)).toHaveCSS(
    "background-color",
    "rgb(64, 57, 35)",
  );
  await page.getByRole("button", { name: note.title, exact: true }).click();
  const editor = page.getByRole("dialog");
  await expect(editor.locator(".editor-surface")).toHaveCSS(
    "background-color",
    "rgb(64, 57, 35)",
  );
  await editor.getByLabel("Note color", { exact: true }).click();
  await expect(editor.getByRole("button", { name: "Ochre" })).toHaveCSS(
    "background-color",
    "rgb(64, 57, 35)",
  );
  expect(errors).toEqual([]);
});

test("opens right away when connected but nothing loads", async ({
  page,
  context,
  request,
}) => {
  const note = await save(request, listNote("Hotel", ["Check in at 3"]));
  await openOnline(page);
  await expect(card(page, note)).toBeVisible();
  // Requests that never answer, as on a weak signal.
  await context.route("**/api/**", () => {});
  const app = await reopen(context, page);
  await expect(card(app, note)).toContainText("Check in at 3", {
    timeout: 3000,
  });
  await card(app, note)
    .getByRole("checkbox", { name: "Check in at 3" })
    .click();
  await expect(
    card(app, note).getByRole("checkbox", { name: "Check in at 3" }),
  ).toBeChecked();
});

test("edits left by a tab that closes are taken over right away", async ({
  page,
  context,
  request,
}) => {
  const note = await save(request, listNote("Two tabs", ["Tickets"]));
  await openOnline(page);
  await page.route("**/api/notes/*", (route) => route.abort());
  await card(page, note).getByRole("checkbox", { name: "Tickets" }).click();
  await expect(page.getByText(/Changes to 1 note will sync/)).toBeVisible();
  const other = await context.newPage();
  await openOnline(other);
  const checkbox = card(other, note).getByRole("checkbox", { name: "Tickets" });
  await expect(checkbox).not.toBeChecked();
  await page.close();
  await expect(checkbox).toBeChecked();
  await expect
    .poll(async () => {
      const notes = await serverNotes(request);
      return notes.find((n) => n.id === note.id)!.items[0].done;
    })
    .toBe(true);
});

test("an offline change merges with changes from another device", async ({
  page,
  context,
  request,
}) => {
  const note = await save(request, listNote("Groceries", ["Milk", "Eggs"]));
  await openOnline(page);
  await context.setOffline(true);
  await card(page, note).getByRole("checkbox", { name: "Milk" }).click();
  await expect(page.getByText(/Changes to 1 note will sync/)).toBeVisible();
  const bread = { id: crypto.randomUUID(), text: "Bread", done: false };
  await save(request, { ...note, items: [...note.items, bread] });
  await context.setOffline(false);
  await expect(status(page, "All saved")).toBeVisible();
  await expect(card(page, note)).toContainText("Bread");
  const titled = (await serverNotes(request)).filter((n) =>
    n.title.startsWith(note.title),
  );
  expect(titled).toHaveLength(1);
  expect(titled[0].items.map((i) => [i.text, i.done])).toEqual([
    ["Milk", true],
    ["Eggs", false],
    ["Bread", false],
  ]);
});

test("notes stay readable when the Access session expires, until signing in", async ({
  page,
  context,
  request,
}) => {
  const note = await save(request, listNote("Addresses", ["Kyoto hotel"]));
  await openOnline(page);
  await context.route("**/api/**", (route) =>
    route.fulfill({
      status: 302,
      headers: {
        Location: "https://team.cloudflareaccess.com/cdn-cgi/access/login",
      },
    }),
  );
  const app = await reopen(context, page);
  await expect(
    app.getByText("Your Cloudflare Access session has expired."),
  ).toBeVisible();
  await card(app, note).getByRole("checkbox", { name: "Kyoto hotel" }).click();
  await expect(status(app, "Sign in to sync")).toBeVisible();
  // Signing in must reach the network, where Access shows its login, rather
  // than reopen the copy of the app on the device.
  let reachedNetwork = false;
  app.on("response", (response) => {
    if (new URL(response.url()).pathname === "/signin")
      reachedNetwork = !response.fromServiceWorker();
  });
  await context.unrouteAll();
  await app.getByRole("button", { name: "Sign in again", exact: true }).click();
  await expect(status(app, "All saved")).toBeVisible();
  expect(reachedNetwork).toBe(true);
  expect(new URL(app.url()).pathname).toBe("/");
  expect(
    (await serverNotes(request)).find((n) => n.id === note.id)!.items[0].done,
  ).toBe(true);
});

test("sign out waits for a connection, then removes notes from the device", async ({
  page,
  context,
  request,
}) => {
  const note = await save(request, listNote("Private", ["Secret"]));
  await openOnline(page);
  const signOut = async () => {
    await page.getByRole("button", { name: "Menu", exact: true }).click();
    await page.getByRole("button", { name: "Sign out", exact: true }).click();
  };
  await context.setOffline(true);
  await signOut();
  await expect(
    page.getByText("You're offline. Sign out once you're connected."),
  ).toBeVisible();
  await expect(card(page, note)).toBeVisible();
  await context.setOffline(false);
  await expect(status(page, "All saved")).toBeVisible();
  await context.route("**/cdn-cgi/access/logout", (route) =>
    route.fulfill({ contentType: "text/html", body: "Signed out of Access" }),
  );
  await signOut();
  await expect(page.getByText("Signed out of Access")).toBeVisible();
  expect(
    await page.evaluate(async () => ({
      caches: await caches.keys(),
      workers: (await navigator.serviceWorker.getRegistrations()).length,
    })),
  ).toEqual({ caches: [], workers: 0 });
});

test("signing out covers other open tabs and waits for their edits", async ({
  page,
  context,
  request,
}) => {
  const note = await save(request, listNote("Shared computer", ["Secret"]));
  await openOnline(page);
  const other = await context.newPage();
  await openOnline(other);
  await context.route("**/cdn-cgi/access/logout", (route) =>
    route.fulfill({ contentType: "text/html", body: "Signed out of Access" }),
  );
  // The other tab has an edit it can't send yet, and a refresh whose answer
  // arrives only after signing out.
  await other.route("**/api/notes/*", (route) => route.abort());
  await card(other, note).getByRole("checkbox", { name: "Secret" }).click();
  await expect(other.getByText(/Changes to 1 note will sync/)).toBeVisible();
  await page.getByRole("button", { name: "Menu", exact: true }).click();
  await page.getByRole("button", { name: "Sign out", exact: true }).click();
  await page.waitForTimeout(1000);
  await expect(page.getByText("Signed out of Access")).toBeHidden();
  await expect(card(other, note)).toBeVisible();

  let release: () => void = () => {};
  const gate = new Promise<void>((resolve) => (release = resolve));
  let held = false;
  await other.route("**/api/notes", async (route) => {
    const response = await route.fetch();
    held = true;
    await gate;
    await route.fulfill({ response }).catch(() => {});
  });
  await other.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect.poll(() => held).toBe(true);
  await other.unroute("**/api/notes/*");

  await expect(page.getByText("Signed out of Access")).toBeVisible({
    timeout: 15000,
  });
  expect(
    (await serverNotes(request)).find((n) => n.id === note.id)!.items[0].done,
  ).toBe(true);
  await expect(other.getByText("You signed out in another tab.")).toBeVisible();
  await expect(card(other, note)).toHaveCount(0);
  release();
  await other.waitForTimeout(500);
  expect(
    await other.evaluate(async () => ({
      caches: await caches.keys(),
      edits: Object.keys(localStorage).filter((k) =>
        k.startsWith("keep.pending"),
      ),
    })),
  ).toEqual({ caches: [], edits: [] });
});

for (const refused of ["sign-out marker", "app files", "file list"])
  test(`sign out still removes notes and warns if the browser refuses the ${refused}`, async ({
    page,
    context,
    request,
  }) => {
    await save(request, listNote("Private", ["Secret"]));
    await openOnline(page);
    await context.route("**/cdn-cgi/access/logout", (route) =>
      route.fulfill({ contentType: "text/html", body: "Signed out of Access" }),
    );
    await page.evaluate((refused) => {
      if (refused === "sign-out marker") {
        const setItem = Storage.prototype.setItem;
        Storage.prototype.setItem = function (name, value) {
          if (name === "keep.signout") throw new Error("Refused");
          setItem.call(this, name, value);
        };
      } else if (refused === "file list") {
        CacheStorage.prototype.keys = () =>
          Promise.reject(new Error("Refused"));
      } else {
        const remove = CacheStorage.prototype.delete;
        CacheStorage.prototype.delete = function (name) {
          return name.startsWith("keep.app.")
            ? Promise.reject(new Error("Refused"))
            : remove.call(this, name);
        };
      }
    }, refused);
    let warning = "";
    page.on("dialog", (dialog) => {
      warning = dialog.message();
      void dialog.accept();
    });
    await page.getByRole("button", { name: "Menu", exact: true }).click();
    await page.getByRole("button", { name: "Sign out", exact: true }).click();
    await expect(page.getByText("Signed out of Access")).toBeVisible();
    expect(warning).toContain("may still be stored on this device");
    const left = await page.evaluate(async () => ({
      notes: await caches.has("keep.notes.v1"),
      workers: (await navigator.serviceWorker.getRegistrations()).length,
    }));
    expect(left).toEqual({ notes: false, workers: 0 });
  });
