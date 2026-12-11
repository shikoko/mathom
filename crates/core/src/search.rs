use rusqlite::{Connection, OptionalExtension, params};
use unicode_normalization::UnicodeNormalization;

use crate::places::{build_place, direct_counts};
use crate::store::PlaceIndex;
use crate::types::{PlaceKind, SearchResults};
use crate::{Result, Store};

const ITEM_LIMIT: i64 = 50;
const PLACE_LIMIT: usize = 20;

impl Store {
    /// Live search over item names, tags, places, notes, serial numbers and
    /// shops, plus place names. Every word must match the start of a word, so
    /// "cam bag" finds the camera in the camera bag.
    pub fn search(&self, query: &str) -> Result<SearchResults> {
        let mut results = SearchResults {
            query: query.to_string(),
            items: Vec::new(),
            places: Vec::new(),
        };
        let terms = words(query);
        if terms.is_empty() {
            return Ok(results);
        }
        let index = self.place_index()?;
        let fts = terms
            .iter()
            .map(|term| format!("\"{term}\"*"))
            .collect::<Vec<_>>()
            .join(" ");
        // Name matches count most, then tags, then where it is, then the rest.
        results.items = self.query_summaries(
            &index,
            "JOIN item_search ON item_search.item_id = i.id
             WHERE item_search MATCH ?1
             ORDER BY bm25(item_search, 0.0, 10.0, 5.0, 3.0, 1.0), i.name COLLATE NOCASE
             LIMIT ?2",
            params![fts, ITEM_LIMIT],
        )?;

        let counts = direct_counts(&self.conn)?;
        results.places = index
            .tree_order()
            .iter()
            .filter(|id| place_matches(&index, id, &terms))
            .take(PLACE_LIMIT)
            .map(|id| build_place(&index, &counts, id))
            .collect();
        Ok(results)
    }
}

/// A place matches when every term starts a word somewhere on its path and at
/// least one starts a word of its own name. "office desk" finds the desk in the
/// office, not every place in the office.
fn place_matches(index: &PlaceIndex, id: &str, terms: &[String]) -> bool {
    let Some(row) = index.get(id) else {
        return false;
    };
    if row.kind == PlaceKind::Home {
        return false;
    }
    let own = words(&row.name);
    let path: Vec<String> = index
        .path(id)
        .iter()
        .filter(|crumb| crumb.kind != PlaceKind::Home)
        .flat_map(|crumb| words(&crumb.name))
        .collect();
    terms
        .iter()
        .all(|t| path.iter().any(|w| w.starts_with(t.as_str())))
        && terms
            .iter()
            .any(|t| own.iter().any(|w| w.starts_with(t.as_str())))
}

/// Lower-case words without accents, so "Cafe" finds "Café".
pub(crate) fn words(text: &str) -> Vec<String> {
    let folded: String = text
        .nfd()
        .filter(|c| !unicode_normalization::char::is_combining_mark(*c))
        .collect::<String>()
        .to_lowercase();
    folded
        .split(|c: char| !c.is_alphanumeric())
        .filter(|w| !w.is_empty())
        .map(str::to_string)
        .collect()
}

/// Rewrites an item's row in the full-text index.
pub(crate) fn reindex_item(conn: &Connection, index: &PlaceIndex, item_id: &str) -> Result<()> {
    conn.execute("DELETE FROM item_search WHERE item_id = ?1", [item_id])?;
    let row: Option<(String, Option<String>, String, Option<String>)> = conn
        .query_row(
            "SELECT name, place_id,
                    concat_ws(' ', notes, serial, purchased_from,
                              iif(warranty_until IS NULL, NULL, 'warranty'),
                              (SELECT group_concat(label || ' ' || value, ' ')
                               FROM item_fields WHERE item_id = items.id)),
                    (SELECT group_concat(tag, ' ') FROM item_tags WHERE item_id = items.id)
             FROM items WHERE id = ?1",
            [item_id],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)),
        )
        .optional()?;
    if let Some((name, place_id, details, tags)) = row {
        conn.execute(
            "INSERT INTO item_search (item_id, name, tags, place, details) VALUES (?1, ?2, ?3, ?4, ?5)",
            params![
                item_id,
                name,
                tags.unwrap_or_default(),
                index.search_text(place_id.as_deref()),
                details
            ],
        )?;
    }
    Ok(())
}

/// Reindexes every item stored in one of `place_ids`, after places were
/// renamed or moved.
pub(crate) fn reindex_items_in(
    conn: &Connection,
    index: &PlaceIndex,
    place_ids: &[String],
) -> Result<()> {
    let ids: Vec<String> = {
        let mut stmt = conn
            .prepare("SELECT id FROM items WHERE place_id IN (SELECT value FROM json_each(?1))")?;
        stmt.query_map([serde_json::to_string(place_ids)?], |r| r.get(0))?
            .collect::<rusqlite::Result<_>>()?
    };
    for id in ids {
        reindex_item(conn, index, &id)?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::words;

    #[test]
    fn splits_and_folds_words() {
        assert_eq!(words("Café  crème"), ["cafe", "creme"]);
        assert_eq!(words("SN-4821-XK"), ["sn", "4821", "xk"]);
        assert_eq!(words("HDMI cables (4)"), ["hdmi", "cables", "4"]);
        assert!(words(" \"* ").is_empty());
    }
}
