//! What a gun has on it, the shotgun nobody starts with, and where all of it lies. Walk over a part and it is on the
//! first gun it fits.
use crate::combat::WEAPONS;
use crate::design::{AttachmentDef, DESIGN};
use crate::director::{Loot, leave};
use crate::protocol::PickupKind;
use crate::sim::{PlayerState, Sim};
use crate::tune::{self, T};

/// Index in `WEAPONS`.
pub const SHOTGUN: usize = 3;
/// Bit order of `PlayerSnap.atts`; mirrors ATT in shared/protocol.ts.
pub const PARTS: [(&str, PickupKind); 4] = [("suppressor", PickupKind::AttSuppressor), ("extmag", PickupKind::AttExtmag), ("reddot", PickupKind::AttReddot), ("torch", PickupKind::AttTorch)];

/// The product of one property over everything on the gun.
pub fn mult(atts: u8, of: impl Fn(&AttachmentDef) -> f32) -> f32 {
    PARTS.iter().enumerate().filter(|(k, _)| atts & (1 << k) != 0).map(|(_, (key, _))| of(&DESIGN.attachments[*key])).product()
}

fn fits(part: u8, weapon: usize) -> bool {
    DESIGN.attachments[PARTS[part as usize].0].fits.iter().any(|f| f == WEAPONS[weapon].key)
}

impl PlayerState {
    /// Rounds in a full magazine of this gun, as it is now.
    pub fn cap(&self, w: usize) -> u16 {
        let mag = match w {
            0 if self.sector => tune::get(T::RlRifleMag),
            1 if self.sector => tune::get(T::RlPistolMag),
            _ => WEAPONS[w].mag as f32,
        };
        (mag * mult(self.atts[w], |a| a.mag)).round() as u16
    }
    pub fn owns(&self, w: usize) -> bool {
        w != SHOTGUN || self.has_shotgun
    }
    /// The gun this part would go on: the one in hand first.
    fn mount(&self, part: u8) -> Option<usize> {
        [self.weapon, 0, 1, SHOTGUN].into_iter().find(|&w| self.owns(w) && self.atts[w] & (1 << part) == 0 && fits(part, w))
    }
    /// Is there a use for it?
    pub fn wants(&self, what: Loot) -> bool {
        match what {
            Loot::Shotgun => !self.has_shotgun || self.reserve[SHOTGUN] < crate::tune::reserve(SHOTGUN),
            Loot::Part(k) => self.mount(k).is_some(),
            Loot::Recorder => self.tape == 0,
            _ => true,
        }
    }
    pub fn take_gun(&mut self) {
        let def = &WEAPONS[SHOTGUN];
        if self.has_shotgun {
            self.reserve[SHOTGUN] = (self.reserve[SHOTGUN] + def.mag).min(crate::tune::reserve(SHOTGUN));
        } else {
            self.has_shotgun = true;
            self.mag[SHOTGUN] = def.mag;
            self.reserve[SHOTGUN] = def.mag * 2;
        }
    }
    pub fn fit(&mut self, part: u8) {
        if let Some(w) = self.mount(part) {
            self.atts[w] |= 1 << part;
        }
    }
}

/// Lays out what this map has, once per match.
pub fn stock(sim: &mut Sim) {
    for (at, what) in sim.data.arms.clone() {
        leave(sim, at.into(), what);
    }
}
