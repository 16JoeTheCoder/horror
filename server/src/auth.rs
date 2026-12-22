//! Identity seam. v0.1 trusts a client-generated UUID; v0.2 swaps in a Google JWT verifier
//! that returns the token's `sub` as `auth_id`. Nothing outside this file changes.

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Identity {
    /// Stable private key for reconnects. Never broadcast to other players.
    pub auth_id: String,
    pub name: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum AuthError {
    BadCredential,
    BadName,
}

pub trait AuthAdapter: Send + Sync + 'static {
    /// `credential` is the wire field `auth_id`: a UUID today, a signed JWT in v0.2.
    fn verify(&self, credential: &str, name: &str) -> Result<Identity, AuthError>;
}

#[derive(Debug, Default)]
pub struct DevAuth;

impl AuthAdapter for DevAuth {
    fn verify(&self, credential: &str, name: &str) -> Result<Identity, AuthError> {
        let ok = (8..=64).contains(&credential.len())
            && credential.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_');
        if !ok {
            return Err(AuthError::BadCredential);
        }
        Ok(Identity { auth_id: credential.to_owned(), name: clean_name(name)? })
    }
}

pub fn clean_name(name: &str) -> Result<String, AuthError> {
    let kept: String = name.chars().filter(|c| !c.is_control()).collect();
    let clean: String = kept.trim().chars().take(16).collect();
    let clean = clean.trim_end().to_owned();
    if clean.is_empty() { Err(AuthError::BadName) } else { Ok(clean) }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn dev_auth_validates_id_and_name() {
        let a = DevAuth;
        let id = a.verify("0b9f1c1e-aaaa-bbbb", "  Tactical\u{7} Paul  ").unwrap();
        assert_eq!(id.name, "Tactical Paul");
        assert_eq!(a.verify("short", "x"), Err(AuthError::BadCredential));
        assert_eq!(a.verify("<script>alert(1)</script>", "x"), Err(AuthError::BadCredential));
        assert_eq!(a.verify("0b9f1c1e-aaaa", " \n "), Err(AuthError::BadName));
    }
}
