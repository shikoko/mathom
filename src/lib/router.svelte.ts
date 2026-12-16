// A small hash router: the app has a handful of screens and no server, so
// "#/items?place=…" is all the addressing it needs.

import { changeScreen } from "./motion";

export type Route =
  | { name: "home" }
  | { name: "items"; placeId: string | null }
  | { name: "item"; id: string }
  | { name: "add"; placeId: string | null }
  | { name: "edit"; id: string }
  | { name: "search"; query: string }
  | { name: "renewals"; id: string | null }
  | { name: "papers"; id: string | null; query: string; fileId: string | null; page: number | null }
  | { name: "places"; addTo: string | null }
  | { name: "settings"; page: string | null }
  | { name: "inbox"; scanId: string | null }
  | { name: "activity" }
  | { name: "theme"; id: string | null; from: string | null }
  | { name: "vault"; move: string | null }
  | { name: "vault-item"; id: string }
  | { name: "vault-add"; placeId: string | null }
  | { name: "vault-edit"; id: string };

export function parse(hash: string): Route {
  const [path, query = ""] = hash.replace(/^#\/?/, "").split("?");
  const [screen, id, action] = path.split("/");
  const params = new URLSearchParams(query);
  switch (screen) {
    case "vault": {
      // #/vault, #/vault/add, #/vault/item/<id> and #/vault/item/<id>/edit
      const edit = path.split("/")[3] === "edit";
      if (id === "add") return { name: "vault-add", placeId: params.get("place") };
      if (id === "item" && action) {
        const itemId = decodeURIComponent(action);
        return edit ? { name: "vault-edit", id: itemId } : { name: "vault-item", id: itemId };
      }
      return { name: "vault", move: params.get("move") };
    }
    case "items":
      return { name: "items", placeId: params.get("place") };
    case "item":
      if (!id) return { name: "items", placeId: null };
      return action === "edit" ? { name: "edit", id: decodeURIComponent(id) } : { name: "item", id: decodeURIComponent(id) };
    case "add":
      return { name: "add", placeId: params.get("place") };
    case "search":
      return { name: "search", query: params.get("q") ?? "" };
    case "places":
      return { name: "places", addTo: params.get("add") };
    case "renewals":
      return { name: "renewals", id: id ? decodeURIComponent(id) : null };
    case "papers": {
      const page = Number(params.get("page"));
      return {
        name: "papers",
        id: id ? decodeURIComponent(id) : null,
        query: params.get("q") ?? "",
        fileId: params.get("file"),
        page: Number.isInteger(page) && page > 0 ? page : null,
      };
    }
    case "settings":
      return { name: "settings", page: id ? decodeURIComponent(id) : null };
    case "inbox":
      return { name: "inbox", scanId: id ? decodeURIComponent(id) : null };
    case "activity":
      return { name: "activity" };
    case "theme":
      return { name: "theme", id: id && id !== "new" ? decodeURIComponent(id) : null, from: params.get("from") };
    default:
      return { name: "home" };
  }
}

const inSettings = (route: Route) => route.name === "settings" || route.name === "theme";

class Router {
  current = $state<Route>(parse(location.hash));
  /**
   * The last screen you were on before Settings, where closing it goes. Making
   * a theme happens on the way from Settings and back, so it doesn't count.
   */
  beforeSettings = inSettings(this.current) ? "#/" : location.hash || "#/";

  constructor() {
    window.addEventListener("hashchange", (event) => {
      const next = parse(location.hash);
      if (!inSettings(next)) this.beforeSettings = location.hash || "#/";
      changeScreen(this.current, next, new URL(event.oldURL).hash, () => (this.current = next));
    });
  }
}

export const router = new Router();

export const paths = {
  home: () => "#/",
  items: (placeId?: string | null) => (placeId ? `#/items?place=${encodeURIComponent(placeId)}` : "#/items"),
  item: (id: string) => `#/item/${encodeURIComponent(id)}`,
  add: (placeId?: string | null) => (placeId ? `#/add?place=${encodeURIComponent(placeId)}` : "#/add"),
  edit: (id: string) => `#/item/${encodeURIComponent(id)}/edit`,
  search: (query = "") => (query ? `#/search?q=${encodeURIComponent(query)}` : "#/search"),
  /** The renewals board; with an id, that renewal open beside it. */
  renewals: (id?: string | null) => (id ? `#/renewals/${encodeURIComponent(id)}` : "#/renewals"),
  /**
   * Papers; with an id, that paper open beside them. With `find`, the words
   * looked for, and the page of a file to open on.
   */
  papers: (id?: string | null, find?: { query: string; fileId?: string | null; page?: number | null }) => {
    const base = id ? `#/papers/${encodeURIComponent(id)}` : "#/papers";
    if (!find?.query) return base;
    const params = new URLSearchParams({ q: find.query });
    if (find.fileId && find.page) {
      params.set("file", find.fileId);
      params.set("page", String(find.page));
    }
    return `${base}?${params}`;
  },
  /** With a place, opens the form for adding a place inside it. */
  places: (addTo?: string | null) => (addTo ? `#/places?add=${encodeURIComponent(addTo)}` : "#/places"),
  settings: (page?: string) => (page ? `#/settings/${encodeURIComponent(page)}` : "#/settings"),
  inbox: (scanId?: string | null) => (scanId ? `#/inbox/${encodeURIComponent(scanId)}` : "#/inbox"),
  /** What AI apps changed, to undo. */
  activity: () => "#/activity",
  /** Changes a theme you made, or makes a new one starting from another theme. */
  theme: (id: string | null, from?: string | null) =>
    id ? `#/theme/${encodeURIComponent(id)}` : from ? `#/theme/new?from=${encodeURIComponent(from)}` : "#/theme/new",
  /** The vault; with `move`, an item from the library to move into it once it's open. */
  vault: (move?: string | null) => (move ? `#/vault?move=${encodeURIComponent(move)}` : "#/vault"),
  vaultItem: (id: string) => `#/vault/item/${encodeURIComponent(id)}`,
  vaultAdd: (placeId?: string | null) => (placeId ? `#/vault/add?place=${encodeURIComponent(placeId)}` : "#/vault/add"),
  vaultEdit: (id: string) => `#/vault/item/${encodeURIComponent(id)}/edit`,
};

export function go(href: string) {
  location.hash = href.replace(/^#/, "");
}

/** Goes to `href` in place of the current screen, so Back skips it. */
export function swap(href: string) {
  location.replace(href);
}

/** Updates the address bar without a new history step or a re-render. */
export function replaceQuietly(href: string) {
  history.replaceState(history.state, "", href);
}
