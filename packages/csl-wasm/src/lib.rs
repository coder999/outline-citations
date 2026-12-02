//! Thin wrapper around Hayagriva's CSL engine for Outline.
//!
//! In:  a CSL style (XML), CSL-JSON items, and the document's citation
//!      clusters in reading order.
//! Out: each cluster and each bibliography entry as formatting runs, so the
//!      editor and the .docx writer can apply formatting without parsing HTML.

use std::collections::HashMap;
use std::str::FromStr;

use hayagriva::citationberg::json::Item;
use hayagriva::citationberg::taxonomy::Locator;
use hayagriva::citationberg::{
    Locale, LocaleFile, FontStyle, FontVariant, FontWeight, IndependentStyle, Style, TextDecoration,
    VerticalAlign,
};
use hayagriva::{
    BibliographyDriver, BibliographyRequest, CitationItem, CitationRequest,
    ElemChild, ElemChildren, LocatorPayload, SpecificLocator,
};
use serde::{Deserialize, Serialize};
use wasm_bindgen::prelude::*;

/// One reference inside a cluster, e.g. `[@smith2020, p. 4]`.
#[derive(Deserialize)]
pub struct Cite {
    pub id: String,
    /// CSL locator term ("page", "chapter", ...). Defaults to "page".
    #[serde(default)]
    pub label: Option<String>,
    #[serde(default)]
    pub locator: Option<String>,
}

#[derive(Serialize, Default, Debug, PartialEq)]
pub struct Run {
    pub text: String,
    #[serde(skip_serializing_if = "is_false")]
    pub italic: bool,
    #[serde(skip_serializing_if = "is_false")]
    pub bold: bool,
    #[serde(skip_serializing_if = "is_false")]
    pub sup: bool,
    #[serde(skip_serializing_if = "is_false")]
    pub sub: bool,
    #[serde(rename = "smallCaps", skip_serializing_if = "is_false")]
    pub small_caps: bool,
    #[serde(skip_serializing_if = "is_false")]
    pub underline: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub link: Option<String>,
}

fn is_false(b: &bool) -> bool {
    !*b
}

#[derive(Serialize, Debug)]
pub struct BibEntry {
    pub id: String,
    /// The label column (e.g. "1." or "[1]") for styles with second-field-align.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub first: Option<Vec<Run>>,
    pub runs: Vec<Run>,
}

#[derive(Serialize, Debug)]
pub struct Output {
    pub clusters: Vec<Vec<Run>>,
    pub bibliography: Vec<BibEntry>,
    #[serde(rename = "hangingIndent")]
    pub hanging_indent: bool,
}

fn runs(children: &ElemChildren, out: &mut Vec<Run>) {
    for child in &children.0 {
        match child {
            ElemChild::Text(f) => out.push(run(&f.text, &f.formatting, None)),
            ElemChild::Link { text, url } => {
                out.push(run(&text.text, &text.formatting, Some(url.clone())))
            }
            ElemChild::Elem(e) => runs(&e.children, out),
            ElemChild::Markup(s) => out.push(Run { text: s.clone(), ..Run::default() }),
            ElemChild::Transparent { .. } => {}
        }
    }
}

fn run(text: &str, f: &hayagriva::Formatting, link: Option<String>) -> Run {
    Run {
        text: text.to_owned(),
        italic: f.font_style == FontStyle::Italic,
        bold: f.font_weight == FontWeight::Bold,
        sup: f.vertical_align == VerticalAlign::Sup,
        sub: f.vertical_align == VerticalAlign::Sub,
        small_caps: f.font_variant == FontVariant::SmallCaps,
        underline: f.text_decoration == TextDecoration::Underline,
        link,
    }
}

fn to_runs(children: &ElemChildren) -> Vec<Run> {
    let mut out = Vec::new();
    runs(children, &mut out);
    out
}

pub fn render_native(
    style_xml: &str,
    locale_xml: &str,
    items_json: &str,
    clusters_json: &str,
) -> Result<Output, String> {
    let locales: Vec<Locale> = if locale_xml.is_empty() {
        Vec::new()
    } else {
        vec![LocaleFile::from_xml(locale_xml).map_err(|e| format!("locale: {e}"))?.into()]
    };
    let style = match Style::from_xml(style_xml).map_err(|e| format!("style: {e}"))? {
        Style::Independent(s) => s,
        Style::Dependent(d) => {
            // The caller fetches the parent and calls again with it.
            return Err(format!("dependent style; parent: {}", d.parent_link.href));
        }
    };
    let items: Vec<Item> =
        serde_json::from_str(items_json).map_err(|e| format!("items: {e}"))?;
    let clusters: Vec<Vec<Cite>> =
        serde_json::from_str(clusters_json).map_err(|e| format!("clusters: {e}"))?;
    render_with(&style, &locales, &items, &clusters)
}

fn render_with(
    style: &IndependentStyle,
    locales: &[Locale],
    items: &[Item],
    clusters: &[Vec<Cite>],
) -> Result<Output, String> {
    let by_id: HashMap<String, &Item> =
        items.iter().filter_map(|i| Some((i.id()?.into_owned(), i))).collect();

    let mut driver = BibliographyDriver::new();
    for cluster in clusters {
        let mut cites = Vec::with_capacity(cluster.len());
        for c in cluster {
            let entry = by_id.get(&c.id).ok_or_else(|| format!("unknown item {}", c.id))?;
            let locator = match c.locator.as_deref() {
                Some(text) if !text.is_empty() => {
                    let label = c.label.as_deref().unwrap_or("page");
                    let kind = Locator::from_str(label)
                        .map_err(|_| format!("unknown locator label {label}"))?;
                    Some(SpecificLocator(kind, LocatorPayload::Str(text)))
                }
                _ => None,
            };
            cites.push(CitationItem::with_locator(*entry, locator));
        }
        driver.citation(CitationRequest::from_items(cites, style, locales));
    }

    let rendered = driver.finish(BibliographyRequest::new(style, None, locales));
    let (bibliography, hanging_indent) = match rendered.bibliography {
        Some(b) => (
            b.items
                .iter()
                .map(|i| BibEntry {
                    id: i.key.clone(),
                    first: i.first_field.as_ref().map(|f| {
                        let mut out = Vec::new();
                        runs(&ElemChildren(vec![f.clone()]), &mut out);
                        out
                    }),
                    runs: to_runs(&i.content),
                })
                .collect(),
            b.hanging_indent,
        ),
        None => (Vec::new(), false),
    };
    Ok(Output {
        clusters: rendered.citations.iter().map(|c| to_runs(&c.citation)).collect(),
        bibliography,
        hanging_indent,
    })
}

/// JSON in, JSON out: `render(styleXml, localeXml, itemsJson, clustersJson)`.
/// `localeXml` is a CSL locale file (e.g. locales-en-US.xml), or "" for none.
#[wasm_bindgen]
pub fn render(
    style_xml: &str,
    locale_xml: &str,
    items_json: &str,
    clusters_json: &str,
) -> Result<String, JsError> {
    let out = render_native(style_xml, locale_xml, items_json, clusters_json).map_err(|e| JsError::new(&e))?;
    serde_json::to_string(&out).map_err(|e| JsError::new(&e.to_string()))
}

#[cfg(test)]
mod tests {
    use super::*;

    const ITEMS: &str = r#"[
      {"id":"a","type":"article-journal","title":"Alpha","container-title":"J Test","author":[{"family":"Smith","given":"Ann"}],"issued":{"date-parts":[[2020]]}},
      {"id":"b","type":"article-journal","title":"Beta","container-title":"J Test","author":[{"family":"Jones","given":"Bo"}],"issued":{"date-parts":[[2021]]}},
      {"id":"c","type":"article-journal","title":"Gamma","container-title":"J Test","author":[{"family":"Lee","given":"Cy"}],"issued":{"date-parts":[[2022]]}},
      {"id":"d","type":"article-journal","title":"Delta","container-title":"J Test","author":[{"family":"Kim","given":"Di"}],"issued":{"date-parts":[[2023]]}}
    ]"#;

    fn en_us() -> String {
        std::fs::read_to_string("../../plugins/citations/shared/csl/locales-en-US.xml").unwrap()
    }

    fn text(r: &[Run]) -> String {
        r.iter().map(|r| r.text.as_str()).collect()
    }

    #[test]
    fn numeric_superscript_groups_and_compresses() {
        let ama = std::fs::read_to_string("../../plugins/citations/shared/csl/american-medical-association.csl").unwrap();
        let out = render_native(
            &ama,
            &en_us(),
            ITEMS,
            r#"[[{"id":"a"},{"id":"b"},{"id":"c"}],[{"id":"d","locator":"4"}],[{"id":"a"}]]"#,
        )
        .unwrap();
        assert_eq!(text(&out.clusters[0]), "1–3"); // en dash, per AMA
        assert!(out.clusters[0].iter().all(|r| r.sup));
        assert_eq!(text(&out.clusters[2]), "1");
        assert_eq!(out.bibliography.len(), 4);
        assert_eq!(out.bibliography[0].id, "a");
        assert!(out.bibliography.iter().any(|b| b.runs.iter().any(|r| r.italic)));
    }

    #[test]
    fn unknown_item_is_an_error() {
        let ama = std::fs::read_to_string("../../plugins/citations/shared/csl/american-medical-association.csl").unwrap();
        assert!(render_native(&ama, &en_us(), ITEMS, r#"[[{"id":"zz"}]]"#).is_err());
    }
}
