// A small hash router: the app has a handful of screens and no server, so
// "#/items?place=…" is all the addressing it needs.

export type Route =
  | { name: "home" }
  | { name: "items"; placeId: string | null }
  | { name: "item"; id: string }
  | { name: "search"; query: string }
  | { name: "places" }
  | { name: "renewals" };

export function parse(hash: string): Route {
  const [path, query = ""] = hash.replace(/^#\/?/, "").split("?");
  const [screen, id] = path.split("/");
  const params = new URLSearchParams(query);
  switch (screen) {
    case "items":
      return { name: "items", placeId: params.get("place") };
    case "item":
      return id ? { name: "item", id: decodeURIComponent(id) } : { name: "items", placeId: null };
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
      this.current = parse(location.hash);
    });
  }
}

export const router = new Router();

export const paths = {
  home: () => "#/",
  items: (placeId?: string | null) => (placeId ? `#/items?place=${encodeURIComponent(placeId)}` : "#/items"),
  item: (id: string) => `#/item/${encodeURIComponent(id)}`,
  search: (query = "") => (query ? `#/search?q=${encodeURIComponent(query)}` : "#/search"),
  places: () => "#/places",
  renewals: () => "#/renewals",
};

export function go(href: string) {
  location.hash = href.replace(/^#/, "");
}

/** Updates the address bar without a new history step or a re-render. */
export function replaceQuietly(href: string) {
  history.replaceState(history.state, "", href);
}
