//! Server copy of the perks in `shared/characters.ts` that affect the simulation.
//! Client-only perks (flashlight range, recoil kick) are applied in the client.
use serde::Serialize;

#[derive(Debug, Clone, Copy, Serialize)]
pub struct CharacterDef {
    pub char_id: u8,
    pub key: &'static str,
    pub name: &'static str,
    pub role: &'static str,
    pub jam_clear_speed: f32,
    pub revive_speed: f32,
    pub melee_speed: f32,
    pub melee_knockback: f32,
    pub bleedout_mult: f32,
    pub roll_distance: f32,
    pub roll_cooldown: f32,
}

const BASE: CharacterDef = CharacterDef {
    char_id: 0,
    key: "mallcop",
    name: "Tactical Paul",
    role: "Mall cop",
    jam_clear_speed: 1.0,
    revive_speed: 1.0,
    melee_speed: 1.0,
    melee_knockback: 1.0,
    bleedout_mult: 1.0,
    roll_distance: 1.0,
    roll_cooldown: 1.0,
};

pub const CHARACTERS: [CharacterDef; 6] = [
    BASE,
    CharacterDef { char_id: 1, key: "nightshift", name: "Kyle", role: "Night-shift crew", jam_clear_speed: 1.35, ..BASE },
    CharacterDef { char_id: 2, key: "ranger", name: "Toby", role: "Park ranger", revive_speed: 1.25, ..BASE },
    CharacterDef { char_id: 3, key: "chef", name: "Marco", role: "Line chef", melee_speed: 1.3, melee_knockback: 1.3, bleedout_mult: 1.15, ..BASE },
    CharacterDef { char_id: 4, key: "exec", name: "Chad", role: "Executive", roll_distance: 1.2, roll_cooldown: 1.0 / 1.2, ..BASE },
    CharacterDef { char_id: 5, key: "courier", name: "Dee", role: "Parcel courier", jam_clear_speed: 1.15, revive_speed: 1.1, ..BASE },
];

pub fn def(char_id: u8) -> &'static CharacterDef {
    &CHARACTERS[(char_id as usize).min(CHARACTERS.len() - 1)]
}
