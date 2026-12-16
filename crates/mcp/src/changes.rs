//! The tools that change the library, once the user has turned on Changes
//! in MATHOM: adding things, moving them, fixing their details and adding
//! renewals. Nothing can be deleted, and the vault is out of reach. Every
//! change is made at once and kept with what it replaced, so the user can
//! see it and undo it in MATHOM.

use mathom_core::{
    AiChange, Asked, ChangeKind, Every, EveryUnit, ItemInput, RenewalInput, RenewalKind,
    RenewalVerb, Store,
};

use crate::args::{
    AddItemArgs, AddRenewalArgs, EditItemArgs, Kind, MoveItemArgs, Unit, Verb, price,
};
use rmcp::handler::server::wrapper::Parameters;
use rmcp::model::Implementation;
use rmcp::service::RequestContext;
use rmcp::{Json, RoleServer, tool, tool_router};
use schemars::JsonSchema;
use serde::Serialize;

use crate::{Library, OFF};

/// The answer while reading is on but changing isn't.
pub const CHANGES_OFF: &str = "MATHOM isn't letting AI apps change this library. The user can \
turn on Changes in MATHOM, in Settings › AI assistant, under \"AI apps\". Until then, tell the \
user what to change.";

/// A change, as the AI app is told it went.
#[derive(Debug, Serialize, JsonSchema)]
pub struct Changed {
    /// What happened, in a sentence to pass on.
    pub said: String,
    /// The thing or renewal added or changed.
    pub id: String,
    pub name: String,
    /// Each field it set or changed.
    pub fields: Vec<FieldChanged>,
}

#[derive(Debug, Serialize, JsonSchema)]
pub struct FieldChanged {
    pub label: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub before: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub after: Option<String>,
}

impl Changed {
    fn new(change: AiChange) -> Self {
        let said = match change.kind {
            ChangeKind::AddItem => format!("Added {} to MATHOM.", change.name),
            ChangeKind::MoveItem => format!(
                "Moved {} to {}.",
                change.name,
                change.fields[0].after.as_deref().unwrap_or("no place")
            ),
            ChangeKind::EditItem => format!("Changed {} in MATHOM.", change.name),
            ChangeKind::AddRenewal => format!("Added the renewal {} to MATHOM.", change.name),
        };
        Changed {
            said: format!("{said} The user can undo it in MATHOM."),
            id: change.target_id,
            name: change.name,
            fields: change
                .fields
                .into_iter()
                .map(|f| FieldChanged {
                    label: f.label,
                    before: f.before,
                    after: f.after,
                })
                .collect(),
        }
    }
}

#[tool_router(router = change_router, vis = "pub(crate)")]
impl Library {
    #[tool(
        description = "Add a thing the user owns to MATHOM, when they ask you to: its name, and \
where it's kept, what it cost, when and where it was bought, serial, warranty, tags and notes if \
they said. Only works once the user has turned on Changes in MATHOM. The user sees the change \
with your `why` and can undo it.",
        annotations(
            title = "Add an item",
            read_only_hint = false,
            destructive_hint = false,
            idempotent_hint = false,
            open_world_hint = false
        )
    )]
    async fn add_item(
        &self,
        ctx: RequestContext<RoleServer>,
        args: Parameters<AddItemArgs>,
    ) -> Result<Json<Changed>, String> {
        let a = args.0;
        let input = ItemInput {
            name: a.name,
            place_id: a.place_id,
            price_cents: price(a.price.as_deref())?,
            currency: a.currency,
            purchased_on: a.bought_on,
            purchased_from: a.bought_from,
            serial: a.serial,
            warranty_until: a.warranty_until,
            notes: a.notes,
            tags: a.tags,
            fields: Vec::new(),
        };
        self.change(&ctx, a.why, |_| Ok(Asked::AddItem(input)))
            .await
    }

    #[tool(
        description = "Move a thing to another place in the user's home, when they say they \
moved it. Only works once the user has turned on Changes in MATHOM; they can undo it there.",
        annotations(
            title = "Move an item",
            read_only_hint = false,
            destructive_hint = true,
            idempotent_hint = true,
            open_world_hint = false
        )
    )]
    async fn move_item(
        &self,
        ctx: RequestContext<RoleServer>,
        args: Parameters<MoveItemArgs>,
    ) -> Result<Json<Changed>, String> {
        let MoveItemArgs { id, place_id, why } = args.0;
        self.change(&ctx, why, move |store| {
            let mut input = crate::edit::input_of(&store.item(&id)?);
            input.place_id = Some(place_id);
            Ok(Asked::ChangeItem { id, input })
        })
        .await
    }

    #[tool(
        description = "Fix or fill in a thing's details, like its warranty date, serial number, \
price, tags or notes, when the user asks. Give only what changes. Only works once the user has \
turned on Changes in MATHOM; they can undo it there.",
        annotations(
            title = "Edit an item",
            read_only_hint = false,
            destructive_hint = true,
            idempotent_hint = true,
            open_world_hint = false
        )
    )]
    async fn edit_item(
        &self,
        ctx: RequestContext<RoleServer>,
        args: Parameters<EditItemArgs>,
    ) -> Result<Json<Changed>, String> {
        let a = args.0;
        let why = a.why.clone();
        self.change(&ctx, why, move |store| {
            let id = a.id.clone();
            let input = crate::edit::apply(crate::edit::input_of(&store.item(&id)?), a)?;
            Ok(Asked::ChangeItem { id, input })
        })
        .await
    }

    #[tool(
        description = "Add a renewal: something that ends, renews by itself or falls due on a \
date, like a passport, an insurance policy, a subscription or a boiler service. MATHOM reminds \
the user before the date. Warranties belong on their item: use `edit_item`. Only works once the \
user has turned on Changes in MATHOM; they can undo it there.",
        annotations(
            title = "Add a renewal",
            read_only_hint = false,
            destructive_hint = false,
            idempotent_hint = false,
            open_world_hint = false
        )
    )]
    async fn add_renewal(
        &self,
        ctx: RequestContext<RoleServer>,
        args: Parameters<AddRenewalArgs>,
    ) -> Result<Json<Changed>, String> {
        let a = args.0;
        let every = match (a.every_n, a.every_unit) {
            (None, None) => None,
            (Some(n), Some(unit)) => Some(Every {
                n,
                unit: match unit {
                    Unit::Month => EveryUnit::Month,
                    Unit::Year => EveryUnit::Year,
                },
            }),
            _ => return Err("Give both every_n and every_unit, or neither.".into()),
        };
        let input = RenewalInput {
            name: a.name,
            kind: match a.kind {
                Kind::Documents => RenewalKind::Documents,
                Kind::Insurance => RenewalKind::Insurance,
                Kind::Subscriptions => RenewalKind::Subscriptions,
                Kind::Car => RenewalKind::Car,
                Kind::Home => RenewalKind::Home,
            },
            date: a.date,
            verb: match a.verb {
                Verb::Ends => RenewalVerb::Ends,
                Verb::Renews => RenewalVerb::Renews,
                Verb::Due => RenewalVerb::Due,
            },
            every,
            remind_days: a.remind_days.unwrap_or(30),
            place_id: a.place_id,
            item_id: a.item_id,
            note: a.note,
        };
        self.change(&ctx, a.why, |_| Ok(Asked::AddRenewal(input)))
            .await
    }
}

impl Library {
    /// Opens the library to change it and makes the change `ask` works out,
    /// away from the threads that answer the AI app. Refused, with a message
    /// to pass on, while sharing or changing is off.
    async fn change(
        &self,
        ctx: &RequestContext<RoleServer>,
        why: String,
        ask: impl FnOnce(&Store) -> mathom_core::Result<Asked> + Send + 'static,
    ) -> Result<Json<Changed>, String> {
        let app = app_name(ctx.client_info());
        let dir = self.dir.clone();
        let today = self.today();
        tokio::task::spawn_blocking(move || {
            let mut store = Store::open_existing(&dir).map_err(|e| e.to_string())?;
            if !store.shares_with_ai_apps().map_err(|e| e.to_string())? {
                return Err(OFF.to_string());
            }
            if !store.lets_ai_apps_change().map_err(|e| e.to_string())? {
                return Err(CHANGES_OFF.to_string());
            }
            let asked = ask(&store).map_err(|e| e.to_string())?;
            let change = store
                .make_ai_change(&app, &why, asked, today)
                .map_err(|e| e.to_string())?;
            Ok(Json(Changed::new(change)))
        })
        .await
        .map_err(|e| format!("MATHOM couldn't change the library: {e}"))?
    }
}

/// The app's name for people, from what it says about itself.
pub fn app_name(info: Option<Implementation>) -> String {
    let Some(info) = info else {
        return "An AI app".to_string();
    };
    let known = match info.name.to_lowercase().as_str() {
        "claude-ai" | "claude" => Some("Claude"),
        "claude-code" => Some("Claude Code"),
        "cursor" | "cursor-vscode" => Some("Cursor"),
        "visual studio code" | "vscode" => Some("VS Code"),
        _ => None,
    };
    let name = known
        .map(str::to_string)
        .or(info.title)
        .unwrap_or(info.name);
    let name: String = name.trim().chars().take(40).collect();
    if name.is_empty() {
        "An AI app".to_string()
    } else {
        name
    }
}
