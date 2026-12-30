// The People dialog: who can sign in and what each may do. It only edits a copy; "Save changes" sends the whole list
// to the timeline API, which checks it again (src/core/access.ts) and writes content/access.json.

import { ApiError, type Api, type Me, type People, type Waiting } from "../api/client";
import { handleApiError } from "../api/errors";
import { PERMISSIONS, type Permission } from "../core/access";
import { h } from "../shared/dom";
import { buildDialog, openDialog } from "./dialog";
import { showSnackbar } from "./snackbar";

const LABELS: Record<Permission, [string, string]> = {
  edit: ["Edit", "Create and edit timelines"],
  delete: ["Delete", "Delete timelines"],
  users: ["People", "Manage people"],
};

interface Row {
  id: number;
  login: string;
  permissions: Set<Permission>;
}

/** `onSignedOut`: the session ended; the dialog closes and the page shows the signed-out message. */
export function peopleDialog(api: Api, me: Me, onSignedOut: () => void): void {
  const { dlg, body, foot } = buildDialog("People", true);
  const error = h("p", { class: "error small", role: "alert" });
  const save = h("button", { type: "button", disabled: true }, "Save changes");
  foot.append(h("button", { type: "button", class: "text", onclick: () => dlg.close("") }, "Cancel"), save);
  body.append(h("p", { class: "small" }, "Loading…"));
  openDialog(dlg, () => {});

  const mine = new Set<Permission>(me.owner ? PERMISSIONS : me.permissions);
  let rows: Row[] = [];
  let waiting: Waiting[] = [];
  let sha: string | null = null;
  let owner = 0;
  let busy = false;

  const fail = (e: unknown) =>
    handleApiError(
      e,
      {
        signedOut: () => {
          dlg.close("");
          onSignedOut();
        },
        show: (m) => (error.textContent = m),
      },
      (x) => (x instanceof ApiError ? x.message : "That didn't work. Try again."),
    );

  /** Why this row can't be changed by the person signed in, or "" when it can. The API enforces the same rules. */
  const locked = (r: Row): string => {
    if (me.owner) return "";
    if (r.id === owner) return "Only the owner can change this";
    if (r.id === me.id) return "You can't change your own entry";
    return [...r.permissions].every((p) => mine.has(p)) ? "" : "You can't change them: they have a permission you don't";
  };

  function personRow(r: Row): HTMLElement {
    const why = locked(r);
    return h(
      "li",
      { title: why || undefined },
      h("span", { class: "who" }, r.login),
      ...PERMISSIONS.map((p) =>
        h(
          "label",
          { class: "check", title: LABELS[p][1] },
          h("input", {
            type: "checkbox",
            checked: r.permissions.has(p),
            disabled: !!why || !mine.has(p),
            onchange: (e: Event) => {
              if ((e.target as HTMLInputElement).checked) r.permissions.add(p);
              else r.permissions.delete(p);
              touched();
            },
          }),
          LABELS[p][0],
        ),
      ),
      h(
        "button",
        {
          type: "button",
          class: "ghost danger",
          disabled: !!why,
          "aria-label": `Remove ${r.login}`,
          onclick: () => {
            rows = rows.filter((x) => x !== r);
            touched();
            render();
          },
        },
        "Remove",
      ),
    );
  }

  function add(account: { id: number; login: string }): void {
    if (rows.some((r) => r.id === account.id)) return void (error.textContent = `${account.login} is already on the list.`);
    if (account.id === owner) return void (error.textContent = `${account.login} is the owner and can already do everything.`);
    rows.push({ id: account.id, login: account.login, permissions: new Set<Permission>(mine.has("edit") ? ["edit"] : []) });
    waiting = waiting.filter((w) => w.id !== account.id);
    touched();
    render();
  }

  function touched(): void {
    error.textContent = "";
    save.disabled = false;
  }

  function render(): void {
    const name = h("input", { type: "text", name: "login", autocomplete: "off", spellcheck: false, placeholder: "GitHub username" });
    const addButton = h("button", { type: "button", class: "ghost" }, "Add person");
    const lookUp = async () => {
      const login = name.value.trim().replace(/^@/, "");
      if (!login || busy) return;
      busy = true;
      addButton.disabled = true;
      error.textContent = "";
      try {
        add(await api.lookup(login));
      } catch (e) {
        fail(e);
      } finally {
        busy = false;
        addButton.disabled = false;
      }
    };
    addButton.addEventListener("click", () => void lookUp());
    name.addEventListener("keydown", (e) => {
      if (e.key !== "Enter") return;
      e.preventDefault();
      void lookUp();
    });

    body.replaceChildren(
      rows.length
        ? h("ul", { class: "people" }, ...rows.map(personRow))
        : h("div", { class: "empty" }, h("p", null, "No one added yet. The owner can always do everything.")),
      waiting.length
        ? h(
            "div",
            { class: "people-asked" },
            h("h3", null, "Asked for access"),
            h(
              "ul",
              { class: "people" },
              ...waiting.map((w) =>
                h(
                  "li",
                  null,
                  h("span", { class: "who" }, w.login),
                  h("button", { type: "button", class: "ghost", onclick: () => add(w) }, "Add"),
                  h(
                    "button",
                    {
                      type: "button",
                      class: "text",
                      onclick: async (e: Event) => {
                        if (busy) return;
                        const btn = e.currentTarget as HTMLButtonElement;
                        busy = true;
                        btn.disabled = true;
                        error.textContent = "";
                        try {
                          await api.dismissWaiting(w.id);
                          waiting = waiting.filter((x) => x !== w);
                          render();
                        } catch (err) {
                          fail(err);
                        } finally {
                          busy = false;
                          btn.disabled = false;
                        }
                      },
                    },
                    "Dismiss",
                  ),
                ),
              ),
            ),
          )
        : "",
      h("div", { class: "add-row" }, h("label", null, "Add by GitHub username", name), addButton),
      error,
    );
  }

  function adopt(p: People): void {
    rows = p.users.map((u) => ({ id: u.id, login: u.login, permissions: new Set(u.permissions) }));
    sha = p.sha;
    owner = p.owner;
  }

  save.addEventListener("click", async () => {
    if (busy) return;
    busy = true;
    save.disabled = true;
    error.textContent = "";
    try {
      await api.savePeople(
        rows.map((r) => ({ id: r.id, permissions: PERMISSIONS.filter((p) => r.permissions.has(p)) })),
        sha,
      );
      dlg.close("");
      showSnackbar("Access saved");
    } catch (e) {
      fail(e);
      save.disabled = false;
    } finally {
      busy = false;
    }
  });

  void Promise.all([api.people(), api.waiting().catch(() => [] as Waiting[])]).then(
    ([p, w]) => {
      adopt(p);
      waiting = w.filter((x) => x.id !== owner && !rows.some((r) => r.id === x.id));
      render();
    },
    (e) => {
      body.replaceChildren(error);
      fail(e);
    },
  );
}
