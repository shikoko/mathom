//! The server AI apps talk to. Apps that speak the Model Context Protocol
//! (MCP), like Claude, Cursor or VS Code, start `mathom mcp` and talk to it
//! over its standard input and output, so they can look things up in the
//! library: what the person owns, where it is, and when warranties end.
//!
//! Looking things up opens the library read-only, so it sees what the app
//! has just saved and can't change it, and nothing is answered until sharing
//! with AI apps is turned on in Settings. Changing the library takes a
//! second switch there, Changes (see `changes`): then apps can add things,
//! move them, fix their details and add renewals, but never delete.

mod args;
mod changes;
mod edit;
mod views;

use std::path::PathBuf;

use chrono::{Days, Local, NaiveDate};
use mathom_core::{ItemFilter, PlaceKind, Store};
use rmcp::handler::server::router::tool::ToolRouter;
use rmcp::handler::server::wrapper::Parameters;
use rmcp::model::{Implementation, ServerCapabilities, ServerConfig};
use rmcp::{Json, ServerHandler, ServiceExt, tool, tool_handler, tool_router};
use schemars::JsonSchema;
use serde::Deserialize;

pub use args::price;
pub use changes::{CHANGES_OFF, Changed, app_name};
use views::money;
pub use views::*;

/// What an AI app is told the server is for, once, as it connects.
const INSTRUCTIONS: &str = "MATHOM is the user's home inventory: the things they own, \
where each one is kept (floors, rooms and the parts of open-plan rooms, furniture, and the \
boxes inside them), and details \
like prices, purchase dates, shops, serial numbers, notes and warranty dates. \
Use `search` to find things or places by words, `get_item` for everything about one thing, \
`list_places` for the layout of the home, `list_items` for what's in a place, `warranties` \
for warranty dates and `overview` for totals. Once the user has turned on Changes in MATHOM, \
`add_item`, `move_item`, `edit_item` and `add_renewal` change the library when the user asks: \
take ids from the other tools, don't guess a place (ask, or leave it out), and give each change \
a short `why`, which the user sees beside it in MATHOM and can undo. Nothing can be deleted: \
tell the user to do that in MATHOM.";

/// The answer to every call while sharing is off.
pub const OFF: &str = "MATHOM isn't sharing this library with AI apps. The user can turn \
it on in MATHOM, in Settings › AI assistant, under \"AI apps\".";

/// How far ahead `overview` and `warranties` look by default.
const SOON_DAYS: u64 = 90;
const LIST_LIMIT: usize = 100;
const LIST_MAX: usize = 500;

/// A library, served to one AI app.
#[derive(Clone)]
pub struct Library {
    dir: PathBuf,
    /// Fixed in tests; otherwise the day on this computer.
    today: Option<NaiveDate>,
}

impl Library {
    pub fn new(dir: impl Into<PathBuf>) -> Self {
        Library {
            dir: dir.into(),
            today: None,
        }
    }

    /// Every tool: those that look things up, and those that change things.
    fn tools() -> ToolRouter<Library> {
        Self::tool_router() + Self::change_router()
    }

    /// The same library, on a day of one's choosing.
    pub fn on(mut self, today: NaiveDate) -> Self {
        self.today = Some(today);
        self
    }

    fn today(&self) -> NaiveDate {
        self.today.unwrap_or_else(|| Local::now().date_naive())
    }

    /// Opens the library read-only and runs `read` on it, away from the
    /// threads that answer the AI app. A library that isn't shared, or can't
    /// be opened, comes back as a message for the AI app to pass on.
    async fn read<T: Send + 'static>(
        &self,
        read: impl FnOnce(&Store) -> mathom_core::Result<T> + Send + 'static,
    ) -> Result<T, String> {
        let dir = self.dir.clone();
        tokio::task::spawn_blocking(move || {
            let store = Store::open_read_only(&dir).map_err(|e| e.to_string())?;
            if !store.shares_with_ai_apps().map_err(|e| e.to_string())? {
                return Err(OFF.to_string());
            }
            read(&store).map_err(|e| e.to_string())
        })
        .await
        .map_err(|e| format!("MATHOM couldn't read the library: {e}"))?
    }
}

#[derive(Debug, Deserialize, JsonSchema)]
pub struct SearchArgs {
    /// A few words, like "drill" or "passport" or "winter coat".
    pub query: String,
}

#[derive(Debug, Deserialize, JsonSchema)]
pub struct ItemArgs {
    /// The item's id, from `search`, `list_items`, `warranties` or `overview`.
    pub id: String,
}

#[derive(Debug, Deserialize, JsonSchema)]
pub struct ListItemsArgs {
    /// Only what's in this place or anywhere inside it, from `list_places`
    /// or `search`. Leave it out for everything.
    #[serde(default)]
    pub place_id: Option<String>,
    /// The most items to return, 100 unless set. At most 500.
    #[serde(default)]
    pub limit: Option<u32>,
}

#[derive(Debug, Deserialize, JsonSchema)]
pub struct WarrantyArgs {
    /// The first day to look at, YYYY-MM-DD. Today unless set; set it in the
    /// past to find warranties that have already ended.
    #[serde(default)]
    pub from: Option<String>,
    /// The last day to look at, YYYY-MM-DD. 90 days from today unless set.
    #[serde(default)]
    pub to: Option<String>,
}

#[tool_router]
impl Library {
    #[tool(
        description = "Find things the user owns, and places in their home, by words. It matches \
names, tags, rooms and furniture, notes, serial numbers, shops and the user's own fields. Every \
word must match the start of a word, so \"cam bag\" finds a camera bag. Use one or two plain \
words, and try another word if nothing comes back.",
        annotations(
            title = "Search the inventory",
            read_only_hint = true,
            open_world_hint = false
        )
    )]
    async fn search(&self, args: Parameters<SearchArgs>) -> Result<Json<Found>, String> {
        let query = args.0.query;
        self.read(move |store| {
            let currency = store.currency()?;
            let results = store.search(&query)?;
            Ok(Json(Found {
                items: results
                    .items
                    .iter()
                    .map(|i| ItemBrief::new(i, &currency))
                    .collect(),
                places: results.places.iter().map(PlaceBrief::new).collect(),
            }))
        })
        .await
    }

    #[tool(
        description = "Everything about one thing the user owns: where it's kept, price, \
purchase date and shop, serial number, warranty, tags, notes, the user's own fields, and the \
photos and files kept with it, like receipts and manuals.",
        annotations(title = "Get an item", read_only_hint = true, open_world_hint = false)
    )]
    async fn get_item(&self, args: Parameters<ItemArgs>) -> Result<Json<ItemDetails>, String> {
        let id = args.0.id;
        self.read(move |store| {
            let currency = store.currency()?;
            Ok(Json(ItemDetails::new(&store.item(&id)?, &currency)))
        })
        .await
    }

    #[tool(
        description = "The things in one place in the home and everywhere inside it (a room \
includes its zones, furniture and their boxes), or every thing the user owns. Alphabetical.",
        annotations(title = "List items", read_only_hint = true, open_world_hint = false)
    )]
    async fn list_items(&self, args: Parameters<ListItemsArgs>) -> Result<Json<ItemList>, String> {
        let ListItemsArgs { place_id, limit } = args.0;
        let limit = limit.map_or(LIST_LIMIT, |l| (l as usize).clamp(1, LIST_MAX));
        self.read(move |store| {
            let currency = store.currency()?;
            let place = match &place_id {
                Some(id) => Some(PlaceBrief::new(&store.place(id)?).path),
                None => None,
            };
            let items = store.items(&ItemFilter { place_id })?;
            Ok(Json(ItemList {
                place,
                total: items.len(),
                items: items
                    .iter()
                    .take(limit)
                    .map(|i| ItemBrief::new(i, &currency))
                    .collect(),
            }))
        })
        .await
    }

    #[tool(
        description = "The layout of the user's home: its floors, rooms, zones (parts of \
open-plan rooms), furniture and the containers in them, in order, each with where it is and \
how many things it holds.",
        annotations(title = "List places", read_only_hint = true, open_world_hint = false)
    )]
    async fn list_places(&self) -> Result<Json<Places>, String> {
        self.read(|store| {
            let places = store.places()?;
            Ok(Json(Places {
                home: places
                    .iter()
                    .find(|p| p.kind == PlaceKind::Home)
                    .map(|p| p.name.clone())
                    .unwrap_or_default(),
                places: places
                    .iter()
                    .filter(|p| p.kind != PlaceKind::Home)
                    .map(PlaceBrief::new)
                    .collect(),
            }))
        })
        .await
    }

    #[tool(
        description = "Things whose warranty ends between two days, soonest first: from today \
to 90 days from now unless the days are given. Start in the past to find warranties that have \
already ended.",
        annotations(title = "Warranties", read_only_hint = true, open_world_hint = false)
    )]
    async fn warranties(&self, args: Parameters<WarrantyArgs>) -> Result<Json<Warranties>, String> {
        let today = self.today();
        let from = day(args.0.from.as_deref(), today)?;
        let to = day(args.0.to.as_deref(), soon(from.max(today)))?;
        if to < from {
            return Err("The last day comes before the first.".into());
        }
        self.read(move |store| {
            let currency = store.currency()?;
            Ok(Json(Warranties {
                today: iso(today),
                from: iso(from),
                to: iso(to),
                items: store
                    .warranties_ending(from, to)?
                    .iter()
                    .map(|i| ItemBrief::new(i, &currency))
                    .collect(),
            }))
        })
        .await
    }

    #[tool(
        description = "Totals for the user's inventory: how many things and rooms, what it's \
all worth, warranties ending in the next 90 days, and what was added lately. Also says what \
day it is for the user.",
        annotations(title = "Overview", read_only_hint = true, open_world_hint = false)
    )]
    async fn overview(&self) -> Result<Json<Overview>, String> {
        let today = self.today();
        self.read(move |store| {
            let o = store.overview(today)?;
            let ending = store.warranties_ending(today, soon(today))?;
            Ok(Json(Overview {
                today: iso(today),
                items: o.item_count,
                rooms: o.room_count,
                total_value: money(o.total_value_cents, &o.currency),
                warranties_ending_soon: ending
                    .iter()
                    .map(|i| ItemBrief::new(i, &o.currency))
                    .collect(),
                recently_added: o
                    .recent
                    .iter()
                    .map(|i| ItemBrief::new(i, &o.currency))
                    .collect(),
            }))
        })
        .await
    }
}

#[tool_handler(router = Self::tools())]
impl ServerHandler for Library {
    fn get_info(&self) -> ServerConfig {
        ServerConfig::new(ServerCapabilities::builder().enable_tools().build())
            .with_server_info(
                Implementation::new("mathom", env!("CARGO_PKG_VERSION"))
                    .with_title("MATHOM")
                    .with_description(
                        "Your things, where they are, and their warranties, from MATHOM.",
                    )
                    .with_website_url("https://github.com/shikoko/mathom"),
            )
            .with_instructions(INSTRUCTIONS)
    }
}

/// Serves the library in `dir` on standard input and output, until the AI
/// app that started it hangs up.
pub fn serve_stdio(dir: PathBuf) -> Result<(), Box<dyn std::error::Error>> {
    let runtime = tokio::runtime::Builder::new_current_thread()
        .enable_all()
        .build()?;
    runtime.block_on(async {
        let running = Library::new(dir)
            .serve(rmcp::transport::stdio_pipes())
            .await?;
        running.waiting().await?;
        Ok(())
    })
}

fn soon(from: NaiveDate) -> NaiveDate {
    from.checked_add_days(Days::new(SOON_DAYS)).unwrap_or(from)
}

/// A day the AI app gave, or `default` when it gave none.
fn day(value: Option<&str>, default: NaiveDate) -> Result<NaiveDate, String> {
    match value.map(str::trim).filter(|v| !v.is_empty()) {
        None => Ok(default),
        Some(v) => NaiveDate::parse_from_str(v, "%Y-%m-%d")
            .map_err(|_| format!("\"{v}\" isn't a day. Days are YYYY-MM-DD, like 2027-03-31.")),
    }
}

fn iso(day: NaiveDate) -> String {
    day.format("%Y-%m-%d").to_string()
}
