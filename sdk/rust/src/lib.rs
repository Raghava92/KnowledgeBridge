//! KnowledgeBridge SDK for Rust: a small blocking client for the REST API in `docs/api/openapi.yaml`.
//!
//! Every call acts as the owner of the personal access token and sees only what that person can read in the app.
//! Read the token from an environment variable; never hard-code it.
//!
//! ```no_run
//! use knowledgebridge::KnowledgeBridge;
//!
//! let token = std::env::var("KB_TOKEN").expect("set KB_TOKEN");
//! let kb = KnowledgeBridge::new("https://kb.example.com", &token).expect("valid settings");
//! let answer = kb.ask("How many days of annual leave do new employees get?").expect("answer");
//! println!("{} ({} citations)", answer.answer, answer.citations.len());
//! ```

use serde::de::DeserializeOwned;
use serde::{Deserialize, Serialize};
use std::fmt;
use std::time::Duration;

/// A refused or failed call.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Error {
    /// The base address or token was empty or the address was not http(s).
    InvalidSettings(&'static str),
    /// The API refused the call: HTTP status, the API's error code and, for 429, the seconds to wait.
    Api { status: u16, code: String, retry_after: Option<u64> },
    /// The server could not be reached or did not answer in time.
    Transport(String),
    /// The server answered with JSON this SDK could not read.
    Decode(String),
}

impl fmt::Display for Error {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Error::InvalidSettings(what) => write!(f, "invalid settings: {what}"),
            Error::Api { status, code, .. } => write!(f, "KnowledgeBridge API error {status}: {code}"),
            Error::Transport(reason) => write!(f, "could not reach KnowledgeBridge: {reason}"),
            Error::Decode(reason) => write!(f, "unreadable KnowledgeBridge response: {reason}"),
        }
    }
}

impl std::error::Error for Error {}

/// One quote that supports an answer.
#[derive(Debug, Clone, PartialEq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Citation {
    pub item_id: String,
    #[serde(default)]
    pub title: String,
    pub quote: String,
    #[serde(default)]
    pub locator: Option<String>,
}

/// A cited answer. `kind` is `answer`, `gap` (the knowledge base does not answer it) or `reply` (conversation).
#[derive(Debug, Clone, PartialEq, Deserialize)]
pub struct Answer {
    pub kind: String,
    #[serde(default)]
    pub answer: String,
    #[serde(default)]
    pub citations: Vec<Citation>,
}

/// An item whose passages match a search, best first.
#[derive(Debug, Clone, PartialEq, Deserialize)]
pub struct SearchHit {
    pub id: String,
    pub title: String,
    #[serde(default)]
    pub passages: Vec<String>,
}

/// One item as Markdown; `truncated` is true when the server shortened a very long item.
#[derive(Debug, Clone, PartialEq, Deserialize)]
pub struct Item {
    pub id: String,
    pub title: String,
    pub markdown: String,
    #[serde(default)]
    pub truncated: bool,
}

/// A folder that holds knowledge the token owner can read.
#[derive(Debug, Clone, PartialEq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Folder {
    pub id: String,
    pub name: String,
    pub items: u64,
    #[serde(default)]
    pub parent_id: Option<String>,
}

/// The person the token acts as.
#[derive(Debug, Clone, PartialEq, Deserialize)]
pub struct Owner {
    pub id: i64,
    pub name: String,
    pub email: String,
    pub role: String,
}

#[derive(Deserialize)]
struct SearchResults {
    #[serde(default)]
    results: Vec<SearchHit>,
}

#[derive(Deserialize)]
struct Folders {
    #[serde(default)]
    folders: Vec<Folder>,
}

#[derive(Serialize)]
struct Question<'a> {
    question: &'a str,
}

#[derive(Deserialize)]
struct ApiError {
    error: Option<String>,
}

/// Client for one KnowledgeBridge server.
pub struct KnowledgeBridge {
    base: String,
    token: String,
    agent: ureq::Agent,
}

impl fmt::Debug for KnowledgeBridge {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("KnowledgeBridge").field("base", &self.base).field("token", &"<hidden>").finish()
    }
}

impl KnowledgeBridge {
    /// A client with a 60-second limit per call.
    pub fn new(base_url: &str, token: &str) -> Result<Self, Error> {
        Self::with_timeout(base_url, token, Duration::from_secs(60))
    }

    /// A client with its own limit per call.
    pub fn with_timeout(base_url: &str, token: &str, timeout: Duration) -> Result<Self, Error> {
        let base = base_url.trim().trim_end_matches('/');
        if base.is_empty() || !(base.starts_with("https://") || base.starts_with("http://")) {
            return Err(Error::InvalidSettings("base_url must start with https:// or http://"));
        }
        if token.trim().is_empty() {
            return Err(Error::InvalidSettings("token is required"));
        }
        let agent: ureq::Agent = ureq::Agent::config_builder()
            .http_status_as_error(false)
            .timeout_global(Some(timeout))
            .build()
            .into();
        Ok(Self { base: base.to_owned(), token: token.trim().to_owned(), agent })
    }

    /// A cited answer to `question`.
    pub fn ask(&self, question: &str) -> Result<Answer, Error> {
        // A sized body (not a chunked stream), which every proxy in front of the server accepts.
        let body = serde_json::to_string(&Question { question }).map_err(|e| Error::Decode(e.to_string()))?;
        let request = self
            .agent
            .post(self.url("/api/v1/ask"))
            .header("Authorization", self.bearer())
            .header("Content-Type", "application/json");
        Self::read(request.send(body))
    }

    /// Items whose passages answer `query`, best first; `limit` is kept between 1 and 10.
    pub fn search(&self, query: &str, limit: u8) -> Result<Vec<SearchHit>, Error> {
        let request = self
            .agent
            .get(self.url("/api/v1/search"))
            .query("q", query)
            .query("limit", limit.clamp(1, 10).to_string())
            .header("Authorization", self.bearer());
        Ok(Self::read::<SearchResults>(request.call())?.results)
    }

    /// One item as Markdown.
    pub fn item(&self, item_id: &str) -> Result<Item, Error> {
        if item_id.is_empty() || !item_id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-') {
            return Err(Error::InvalidSettings("item_id must be an item's id"));
        }
        let request = self.agent.get(self.url(&format!("/api/v1/items/{item_id}"))).header("Authorization", self.bearer());
        Self::read(request.call())
    }

    /// Folders that hold knowledge the token owner can read.
    pub fn folders(&self) -> Result<Vec<Folder>, Error> {
        let request = self.agent.get(self.url("/api/v1/folders")).header("Authorization", self.bearer());
        Ok(Self::read::<Folders>(request.call())?.folders)
    }

    /// The token's owner: a quick way to check that the address and token work.
    pub fn me(&self) -> Result<Owner, Error> {
        let request = self.agent.get(self.url("/api/v1/me")).header("Authorization", self.bearer());
        Self::read(request.call())
    }

    fn url(&self, path: &str) -> String {
        format!("{}{}", self.base, path)
    }

    fn bearer(&self) -> String {
        format!("Bearer {}", self.token)
    }

    fn read<T: DeserializeOwned>(sent: Result<ureq::http::Response<ureq::Body>, ureq::Error>) -> Result<T, Error> {
        let mut response = sent.map_err(|e| Error::Transport(e.to_string()))?;
        let status = response.status().as_u16();
        let retry_after = response
            .headers()
            .get("Retry-After")
            .and_then(|value| value.to_str().ok())
            .and_then(|value| value.trim().parse().ok());
        let text = response.body_mut().read_to_string().map_err(|e| Error::Transport(e.to_string()))?;
        if !(200..300).contains(&status) {
            let code = serde_json::from_str::<ApiError>(&text).ok().and_then(|e| e.error).unwrap_or_else(|| "error".into());
            return Err(Error::Api { status, code, retry_after });
        }
        serde_json::from_str(&text).map_err(|e| Error::Decode(e.to_string()))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::{BufRead, BufReader, Read, Write};
    use std::net::TcpListener;
    use std::thread;

    /// Serves one canned response and returns the request line and headers it received.
    fn serve(status: &str, extra: &str, body: &str) -> (String, thread::JoinHandle<String>) {
        let listener = TcpListener::bind("127.0.0.1:0").expect("bind");
        let address = format!("http://{}", listener.local_addr().expect("address"));
        let reply = format!(
            "HTTP/1.1 {status}\r\nContent-Type: application/json\r\nContent-Length: {}\r\n{extra}Connection: close\r\n\r\n{body}",
            body.len()
        );
        let handle = thread::spawn(move || {
            let (mut stream, _) = listener.accept().expect("accept");
            let mut reader = BufReader::new(stream.try_clone().expect("clone"));
            let mut head = String::new();
            let mut length = 0usize;
            loop {
                let mut line = String::new();
                reader.read_line(&mut line).expect("read");
                if let Some(value) = line.to_ascii_lowercase().strip_prefix("content-length:") {
                    length = value.trim().parse().unwrap_or(0);
                }
                if line == "\r\n" || line.is_empty() {
                    break;
                }
                head.push_str(&line);
            }
            let mut body = vec![0u8; length];
            reader.read_exact(&mut body).expect("body");
            stream.write_all(reply.as_bytes()).expect("write");
            head + &String::from_utf8_lossy(&body)
        });
        (address, handle)
    }

    #[test]
    fn ask_sends_the_question_with_the_token_and_reads_citations() {
        let body = r#"{"kind":"answer","answer":"25 days","citations":[{"itemId":"a1","title":"Leave","quote":"25 days"}]}"#;
        let (base, server) = serve("200 OK", "", body);
        let kb = KnowledgeBridge::new(&base, "kbp_test").expect("client");
        let answer = kb.ask("How much leave?").expect("answer");
        let request = server.join().expect("server");
        assert!(request.starts_with("POST /api/v1/ask "));
        assert!(request.contains("authorization: Bearer kbp_test") || request.contains("Authorization: Bearer kbp_test"));
        assert!(request.contains(r#"{"question":"How much leave?"}"#));
        assert_eq!(answer.kind, "answer");
        assert_eq!(answer.citations[0].item_id, "a1");
        assert_eq!(answer.citations[0].locator, None);
    }

    #[test]
    fn search_clamps_the_limit_and_encodes_the_query() {
        let (base, server) = serve("200 OK", "", r#"{"results":[{"id":"b2","title":"Brief","passages":["p"]}]}"#);
        let kb = KnowledgeBridge::new(&base, "kbp_test").expect("client");
        let hits = kb.search("support portal", 50).expect("hits");
        let request = server.join().expect("server");
        assert!(request.starts_with("GET /api/v1/search?q=support%20portal&limit=10 ") || request.contains("q=support+portal&limit=10"));
        assert_eq!(hits[0].title, "Brief");
    }

    #[test]
    fn rate_limit_reports_code_and_retry_after() {
        let (base, server) = serve("429 Too Many Requests", "Retry-After: 30\r\n", r#"{"error":"rate-limited"}"#);
        let kb = KnowledgeBridge::new(&base, "kbp_test").expect("client");
        let refused = kb.me().expect_err("refused");
        server.join().expect("server");
        assert_eq!(refused, Error::Api { status: 429, code: "rate-limited".into(), retry_after: Some(30) });
    }

    #[test]
    fn settings_are_checked_before_any_call() {
        assert!(matches!(KnowledgeBridge::new("", "t"), Err(Error::InvalidSettings(_))));
        assert!(matches!(KnowledgeBridge::new("ftp://x", "t"), Err(Error::InvalidSettings(_))));
        assert!(matches!(KnowledgeBridge::new("https://x", " "), Err(Error::InvalidSettings(_))));
        let kb = KnowledgeBridge::new("https://x/", "secret").expect("client");
        assert!(!format!("{kb:?}").contains("secret"));
        assert!(matches!(kb.item("../admin"), Err(Error::InvalidSettings(_))));
    }
}
