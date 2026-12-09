use serde::{Serialize, Serializer};

/// Everything that can go wrong in the core. The desktop shell sends these to
/// the UI as plain messages, so `Display` is written for people.
#[derive(Debug, thiserror::Error)]
pub enum Error {
    #[error("Database error: {0}")]
    Db(#[from] rusqlite::Error),
    #[error("File error: {0}")]
    Io(#[from] std::io::Error),
    #[error("Couldn't read the sample data: {0}")]
    Seed(#[from] serde_json::Error),
    #[error("That {0} doesn't exist any more.")]
    NotFound(&'static str),
    #[error("{0}")]
    Invalid(String),
    #[error("This data was saved by a newer version of Mathom. Update the app to open it.")]
    TooNew,
    #[error("This library was made by an older version of MATHOM. Open MATHOM once to update it.")]
    TooOld,
    #[error("There's no MATHOM library here yet. Open MATHOM once to make one.")]
    NoLibrary,
}

impl Error {
    pub(crate) fn invalid(message: impl Into<String>) -> Self {
        Error::Invalid(message.into())
    }
}

impl Serialize for Error {
    fn serialize<S: Serializer>(&self, serializer: S) -> std::result::Result<S::Ok, S::Error> {
        serializer.serialize_str(&self.to_string())
    }
}

pub type Result<T> = std::result::Result<T, Error>;
