// A small hash router: the app has a handful of screens and no server, so
// "#/items?place=…" is all the addressing it needs.

import { movesAroundSearch, withTransition } from "./motion";

export type Route =
  | { name: "home" }
  | { name: "items"; placeId: string | null }
  | { name: "item"; id: string }
  | { name: "add"; placeId: string | null }
  | { name: "edit"; id: string }
  | { name: "search"; query: string }
  | { name: "places" }
  | { name: "renewals" };

export function parse(hash: string): Route {
  const [path, query = ""] = hash.replace(/^#\/?/, "").split("?");
  const [screen, id, action] = path.split("/");
  const params = new URLSearchParams(query);
  switch (screen) {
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
      return { name: "places" };
    case "renewals":
      return { name: "renewals" };
    default:
      return { name: "home" };
  }
}

class Router {
  current = $state<Route>(parse(location.hash));

  constructor() {
    window.addEventListener("hashchange", () => {
      const next = parse(location.hash);
      if (movesAroundSearch(this.current, next)) withTransition(() => (this.current = next));
      else this.current = next;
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
  places: () => "#/places",
  renewals: () => "#/renewals",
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
