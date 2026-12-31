//! Every number the owner may turn while people play: `/admin`. One list, one live value each; what has been changed is kept in
//! `tuning.json` beside the profiles. A number that is not in here is not meant to be turned.
use std::collections::BTreeMap;
use std::path::PathBuf;
use std::sync::atomic::{AtomicU32, Ordering::Relaxed};
use std::sync::{LazyLock, Mutex, OnceLock};

use serde::Serialize;

use crate::combat::WEAPONS;
use crate::constants::*;
use crate::design::DESIGN;
use crate::enemies::haunt::archetype;
use crate::protocol::EnemyKind;

#[derive(Debug, Clone, Serialize)]
pub struct Knob {
    pub key: String,
    /// Page and card it stands on.
    pub group: &'static str,
    pub card: String,
    pub label: String,
    pub help: String,
    pub unit: &'static str,
    pub default: f32,
    pub min: f32,
    pub max: f32,
    pub step: f32,
    /// When a change is felt.
    pub live: &'static str,
}

const NOW: &str = "right away";
const NEXT: &str = "next one that appears";
const ROUND: &str = "next round";
const REFILL: &str = "next ammo refill";

macro_rules! knobs {
    ($($id:ident $key:literal $group:literal $card:literal $label:literal $unit:literal $def:expr, $min:literal, $max:literal, $step:literal, $live:ident $help:literal;)*) => {
        #[derive(Debug, Clone, Copy, PartialEq, Eq)]
        #[repr(usize)]
        pub enum T { $($id),* }
        const FIXED: usize = [$(T::$id),*].len();
        fn fixed() -> Vec<Knob> {
            vec![$(Knob { key: $key.into(), group: $group, card: $card.into(), label: $label.into(), help: $help.into(), unit: $unit, default: $def, min: $min, max: $max, step: $step, live: $live }),*]
        }
    };
}

knobs! {
    HurtAll "player.hurt_all" "Players" "Damage players take" "All damage" "×" 1.0, 0.0, 5.0, 0.05, NOW "Everything that hurts a player except teammates. 0 = nobody can be hurt.";
    HurtMonsters "player.hurt_monsters" "Players" "Damage players take" "From ordinary monsters" "×" 1.0, 0.0, 5.0, 0.05, NOW "Shriekers, lurkers, mimics and brutes. Multiplies with All damage.";
    HurtHaunters "player.hurt_haunters" "Players" "Damage players take" "From the six haunters" "×" 1.0, 0.0, 5.0, 0.05, NOW "The ones that cannot be killed. Multiplies with All damage.";
    HurtBosses "player.hurt_bosses" "Players" "Damage players take" "From bosses" "×" 1.0, 0.0, 5.0, 0.05, NOW "The Matriarch and the Abomination. Multiplies with All damage.";
    FriendlyFire "player.friendly_fire" "Players" "Damage players take" "From teammates" "×" FRIENDLY_FIRE_SCALE, 0.0, 2.0, 0.05, NOW "Share of a weapon's damage a teammate takes. 0 = friendly fire off.";
    TrapDamage "player.trap" "Players" "Damage players take" "Bear trap" "HP" 20.0, 0.0, 100.0, 1.0, NOW "A player has 100 HP. Hurts monsters just as much.";
    MercyDamage "player.mercy" "Players" "Gentle start" "Monster damage at the start" "×" 0.5, 0.0, 1.0, 0.05, NOW "How hard monsters hit in the first minute of a match.";
    MercyUntil "player.mercy_until" "Players" "Gentle start" "Stays gentle for" "s" 60.0, 0.0, 600.0, 5.0, NOW "Seconds from the start of the match.";
    MercyRamp "player.mercy_ramp" "Players" "Gentle start" "Then rises to full within" "s" 120.0, 1.0, 900.0, 5.0, NOW "Seconds until monsters hit with all they have.";
    ReviveHp "player.revive_hp" "Players" "Down and back up" "Health after a revive" "HP" REVIVE_HP, 5.0, 100.0, 5.0, NOW "What somebody stands up with.";
    ReviveTime "player.revive_time" "Players" "Down and back up" "Time to revive" "×" 1.0, 0.1, 4.0, 0.05, NOW "Longer = the helper kneels longer.";
    Bleedout "player.bleedout" "Players" "Down and back up" "Time before a downed player dies" "s" BLEEDOUT_SEC, 5.0, 180.0, 1.0, NOW "Counted from the moment they fall.";
    MoveSpeed "player.speed" "Players" "Body and torch" "Movement speed" "×" 1.0, 0.5, 1.6, 0.05, NOW "Walking, sprinting and crouching alike.";
    Stamina "player.stamina" "Players" "Body and torch" "Running tires you" "×" 1.0, 0.0, 5.0, 0.05, NOW "1 = under four seconds from fresh to out of breath. 0 = nobody ever tires.";
    InjectHp "player.inject_hp" "Players" "Alone" "Health after the injector" "HP" 55.0, 5.0, 100.0, 5.0, NOW "Only somebody who plays alone has one.";
    InjectTime "player.inject_time" "Players" "Alone" "Time to use the injector" "s" 12.0, 3.0, 120.0, 1.0, NOW "Counted from the moment they fall.";
    StepWalk "noise.walk" "Players" "How far they are heard" "Walking" "m" 3.0, 0.0, 60.0, 0.5, NOW "Crouching is never heard.";
    StepRun "noise.run" "Players" "How far they are heard" "Running" "m" 42.0, 0.0, 80.0, 1.0, NOW "A heavy run carries across the whole wood. Every monster in this circle comes to look.";
    StepRoll "noise.roll" "Players" "How far they are heard" "Rolling" "m" 12.0, 0.0, 60.0, 0.5, NOW "A body hitting the ground.";
    StepPant "noise.pant" "Players" "How far they are heard" "Panting" "m" 14.0, 0.0, 60.0, 0.5, NOW "Out of breath, standing still or not.";
    CanNoise "noise.cans" "Players" "How far they are heard" "Cans on a string" "m" 24.0, 0.0, 80.0, 1.0, NOW "Whoever walks into them, monsters too.";
    TapeNoise "noise.tape" "Players" "How far they are heard" "Tape recorder" "m" 22.0, 0.0, 80.0, 1.0, NOW "Every second while it plays.";
    ToyNoise "noise.toys" "Players" "How far they are heard" "Ducks, cushions and the fish" "m" 18.0, 0.0, 80.0, 1.0, NOW "Funny once.";
    TorchLife "player.torch_life" "Players" "Body and torch" "Torch battery lasts" "s" 200.0, 20.0, 1800.0, 10.0, NOW "Seconds of light from a full charge.";
    TorchCrank "player.torch_crank" "Players" "Body and torch" "Cranking it full takes" "s" 4.0, 0.5, 20.0, 0.5, NOW "Holding T from empty to full.";
    Breath "player.breath" "Players" "Body and torch" "Holding your breath lasts" "s" 9.0, 2.0, 60.0, 1.0, NOW "Then comes a gasp that everything near hears.";

    Headshot "gun.headshot" "Guns" "All guns" "Headshot damage" "×" 1.0, 0.0, 5.0, 0.05, NOW "On top of what each monster's head already takes.";
    JamCalm "gun.jam_calm" "Guns" "Pistol jams" "Chance per calm shot" "%" 5.0, 0.0, 100.0, 1.0, NOW "When the pistol is fired slowly.";
    JamRush "gun.jam_rush" "Guns" "Pistol jams" "Chance when rushed" "%" 15.0, 0.0, 100.0, 1.0, NOW "When the trigger is hammered.";
    JamTap "gun.jam_tap" "Guns" "Pistol jams" "Each press of R clears" "%" 7.5, 1.0, 100.0, 0.5, NOW "7.5 % means about 14 presses. Higher is easier.";
    FragDamage "gun.frag" "Guns" "Grenade" "Damage" "HP" DESIGN.throwables["frag"].dmg, 0.0, 1000.0, 10.0, NOW "In the middle of the blast; less further out.";
    FragRadius "gun.frag_radius" "Guns" "Grenade" "Blast radius" "m" DESIGN.throwables["frag"].radius, 1.0, 20.0, 0.5, NOW "Nothing beyond this is touched.";

    MobHealth "mob.health" "Monsters" "All monsters" "Health" "×" 1.0, 0.1, 5.0, 0.05, NEXT "Every monster that can be killed, bosses too.";
    MobSpeed "mob.speed" "Monsters" "All monsters" "Speed" "×" 1.0, 0.2, 2.5, 0.05, NOW "Haunters and bosses too.";
    MobSight "mob.sight" "Monsters" "All monsters" "How far they see" "×" 1.0, 0.0, 3.0, 0.05, NOW "0 = blind. The Seamstress always is.";
    MobHearing "mob.hearing" "Monsters" "All monsters" "How well they hear" "×" 1.0, 0.0, 3.0, 0.05, NOW "0 = deaf.";
    MobRest "mob.rest" "Monsters" "All monsters" "Pause between attacks" "×" 1.0, 0.2, 5.0, 0.05, NOW "Higher = more time to get away after a hit.";
    MobCap "mob.cap" "Monsters" "All monsters" "Most at the same time" "" MAX_ENEMIES as f32, 1.0, 35.0, 1.0, NOW "35 is the most the server is built for.";
    Crawlers "mob.crawlers" "Monsters" "All monsters" "How many small crawlers" "×" 0.25, 0.0, 1.0, 0.05, NOW "Of those that would come. 0 = no insects at all.";

    HaunterFew "haunt.few" "Haunters" "How they work" "Fewest per match" "" 2.0, 0.0, 6.0, 1.0, ROUND "How many of the six a match has at least.";
    HaunterMany "haunt.many" "Haunters" "How they work" "Most per match" "" 3.0, 0.0, 6.0, 1.0, ROUND "And at most. 0 in both = none at all.";
    HaunterFirst "haunt.first" "Haunters" "How they work" "First one appears after" "s" 25.0, 0.0, 600.0, 5.0, ROUND "Up to 20 seconds later than this, so nobody can count on it.";
    HaunterHits "haunt.hits" "Haunters" "How they work" "Hits needed to drive them off" "×" 1.0, 0.1, 5.0, 0.05, NOW "Multiplies the number on each card below.";
    HaunterAway "haunt.away" "Haunters" "How they work" "How long they stay away" "×" 1.0, 0.1, 10.0, 0.1, NOW "1 = 20 to 30 seconds.";
    HaunterHunt "haunt.hunt" "Haunters" "How they work" "Longest chase" "s" 32.0, 5.0, 300.0, 1.0, NOW "Then it gives up and vanishes for a while.";
    HaunterStray "haunt.stray" "Haunters" "How they work" "Hunger for whoever is alone" "×" 2.2, 1.0, 10.0, 0.1, NOW "How much likelier they pick a player far from the others.";
    LockerPry "haunt.pry" "Haunters" "Doors and lockers" "Spindle opens a locker in" "s" 2.5, 0.5, 30.0, 0.5, NOW "It rattles for that long first.";
    LockerBash "haunt.bash_locker" "Haunters" "Doors and lockers" "Warden opens a locker in" "s" BASH_SEC, 0.5, 30.0, 0.5, NOW "Only while it hears breathing.";
    DoorBash "haunt.bash_door" "Haunters" "Doors and lockers" "A shut door holds for" "s" BASH_SEC, 0.5, 60.0, 0.5, NOW "Against anything that beats on it. Bosses are three times as fast.";
    AirFirst "haunt.air_first" "Haunters" "Stolen voices" "First after" "s" 15.0, 0.0, 300.0, 5.0, ROUND "Seconds after a death until a monster takes the dead player's voice.";
    AirLong "haunt.air_long" "Haunters" "Stolen voices" "Lasts" "s" 14.0, 0.0, 120.0, 1.0, NOW "How long the dead speak out of a monster.";
    AirGap "haunt.air_gap" "Haunters" "Stolen voices" "Pause in between" "s" 35.0, 1.0, 600.0, 5.0, NOW "Until it can happen again.";

    WidowStep "widow.step" "Haunters" "Widowmaker" "Length of a step" "m" 3.0, 0.0, 12.0, 0.5, NOW "It only moves when somebody is loud: three steps for a shot, two for a scream, one for running or shouting.";
    WidowReach "widow.reach" "Haunters" "Widowmaker" "Grabs within" "m" 5.0, 1.0, 12.0, 0.5, NOW "On the next loud thing.";
    WidowFire "widow.fire" "Haunters" "Widowmaker" "Stays away from fire" "m" 7.0, 0.0, 30.0, 0.5, NOW "Camp fires and burning flares.";
    TapeQuiet "tape.quiet" "Scares" "The tape" "Shortest time between two echoes" "s" 25.0, 3.0, 600.0, 1.0, NOW "The forest plays back shots, screams and voices.";
    TapeScream "tape.scream" "Scares" "The tape" "A scream in a trap is heard" "m" 34.0, 0.0, 120.0, 1.0, NOW "It comes by itself, without a microphone.";
    TapeFirst "tape.first" "Scares" "The tape" "Nothing is played back before" "s" 60.0, 0.0, 600.0, 5.0, NOW "Seconds from the start.";
    BlinkLearn "blink.learn" "Scares" "Torch signals" "It has learnt them after" "×" 3.0, 0.0, 50.0, 1.0, NOW "Two quick presses of the torch say: here. After so many, something in the wood answers as well.";
    BlinkGap "blink.gap" "Scares" "Torch signals" "Shortest time between two false answers" "s" 75.0, 5.0, 900.0, 5.0, NOW "It answers a signal, never by itself.";
    SurvivorAsk "survivor.ask" "Players" "Survivors" "Answers again after" "s" 6.0, 0.0, 120.0, 0.5, NOW "A person tells you the same thing every time.";
    SurvivorAim "survivor.aim" "Players" "Survivors" "Stands still at the end of a gun after" "s" 1.2, 0.1, 10.0, 0.1, NOW "Aim at them, close. F takes them along again.";
    DronePatience "drone.patience" "Scares" "The drone" "Safe to watch for" "s" 12.0, 0.0, 300.0, 1.0, NOW "After that, something near the squad may take it out of the air.";
    DroneReach "drone.reach" "Scares" "The drone" "Something is near within" "m" 26.0, 0.0, 120.0, 1.0, NOW "The picture tears then. It never shows where.";
    DroneDown "drone.down" "Scares" "The drone" "Comes back after" "s" 30.0, 1.0, 300.0, 1.0, NOW "Until then there is the paper map.";
    SenseDark "senses.dark" "Players" "Companions" "See in the dark" "m" 7.0, 1.0, 60.0, 0.5, NOW "They know only what somebody standing there would know.";
    SenseTorch "senses.torch" "Players" "Companions" "See in the beam of a torch" "m" 20.0, 1.0, 60.0, 0.5, NOW "Theirs, or anybody's.";
    SenseLit "senses.lit" "Players" "Companions" "See somebody with a light" "m" 32.0, 1.0, 90.0, 0.5, NOW "A torch gives its owner away.";
    BotSlow "bot.slow" "Players" "Companions" "Slowest reaction" "s" 0.8, 0.1, 5.0, 0.05, NOW "The fastest is a bit less than half of it.";
    BotAim "bot.aim" "Players" "Companions" "How badly they aim" "°" 5.0, 0.0, 30.0, 0.5, NOW "Twice that when they are afraid.";
    BotTalk "bot.talk" "Players" "Companions" "Shortest time between two remarks" "s" 14.0, 2.0, 300.0, 1.0, NOW "They never give places or numbers.";
    BotMap "bot.map" "Players" "Companions" "Looks at the tablet after" "s" 5.0, 1.0, 60.0, 0.5, NOW "Without having seen anybody. It shows a rough place, like yours.";
    BotMapEvery "bot.map_every" "Players" "Companions" "And again every" "s" 3.0, 1.0, 30.0, 0.5, NOW "Rarer = they lose you more easily in the woods.";

    ScareMin "scare.min" "Scares" "Jump scares" "Shortest peace between two" "s" 35.0, 3.0, 600.0, 1.0, NOW "Per player.";
    ScareMax "scare.max" "Scares" "Jump scares" "Longest peace between two" "s" 60.0, 3.0, 900.0, 1.0, NOW "The real pause lies somewhere between the two.";
    ScareChance "scare.chance" "Scares" "Jump scares" "Likelihood" "×" 1.0, 0.0, 4.0, 0.05, NOW "0 = no jump scares. Doors, screens, reloads and sudden turns can all bring one.";
    ScareQuiet "scare.quiet" "Scares" "Jump scares" "Also after this much quiet" "s" 12.0, 1.0, 300.0, 1.0, NOW "Without a shot, a wound or a chase.";
    OddGap "scare.odd" "Scares" "Small things" "Time between them" "×" 1.0, 0.1, 10.0, 0.1, NOW "Extra footsteps, far shots, breath on the lens, held doors. Lower = more of it.";
    PaGap "scare.pa" "Scares" "Small things" "The company speaks at most every" "s" 50.0, 5.0, 600.0, 5.0, NOW "Only while somebody is very afraid.";
    RadioLong "scare.radio" "Scares" "Small things" "The old radio plays for" "s" 52.0, 5.0, 300.0, 1.0, NOW "Nothing comes nearer than 8 metres until it stops.";
    StormGap "scare.lightning" "Scares" "Weather and lamps" "Time between lightning" "×" 1.0, 0.1, 10.0, 0.1, NOW "Lower = more lightning.";
    PingCooldown "scare.ping" "Scares" "Weather and lamps" "The dead may flicker a lamp every" "s" LAMP_PING_CD, 1.0, 300.0, 1.0, NOW "Per dead player.";

    PaceCalm "pace.calm" "Pacing" "Story: rhythm of a stage" "Calm stretches" "×" 1.0, 0.1, 5.0, 0.05, NOW "Longer = more quiet before trouble.";
    PaceBuild "pace.build" "Pacing" "Story: rhythm of a stage" "Build-up" "×" 1.0, 0.1, 5.0, 0.05, NOW "While it gets worse.";
    PacePeak "pace.peak" "Pacing" "Story: rhythm of a stage" "Peaks" "×" 1.0, 0.1, 5.0, 0.05, NOW "When everything comes at once.";
    PaceRelax "pace.relax" "Pacing" "Story: rhythm of a stage" "Breathers" "×" 1.0, 0.1, 5.0, 0.05, NOW "After a peak nothing new appears.";
    PaceBudget "pace.budget" "Pacing" "Story: rhythm of a stage" "Number of monsters" "×" 1.0, 0.0, 5.0, 0.05, NOW "Story chapters only.";
    NightLength "night.length" "Pacing" "Gallows Hill" "Night length" "×" 1.0, 0.1, 4.0, 0.05, ROUND "1 = 195 seconds, every night.";
    DayLength "night.day" "Pacing" "Gallows Hill" "Day length" "×" 1.0, 0.1, 6.0, 0.05, ROUND "1 = 50 seconds, every day.";
    NightBudget "night.budget" "Pacing" "Gallows Hill" "Monsters per night" "×" 1.0, 0.0, 5.0, 0.05, ROUND "Counts from the next dusk.";
    FireHeal "night.heal" "Pacing" "Gallows Hill" "Campfire healing" "×" 1.0, 0.0, 10.0, 0.1, NOW "Once the fire has been fed.";
    StartScrap "night.scrap" "Pacing" "Gallows Hill" "Scrap to begin with" "" DESIGN.survival.start_scrap as f32, 0.0, 99.0, 1.0, ROUND "Per player.";
    ShiftLength "jude.shift" "Pacing" "St. Jude" "Shift length" "s" 1200.0, 60.0, 1800.0, 10.0, ROUND "From midnight to six in the morning. The quick shift takes half of it.";
    PowerDrain "jude.drain" "Pacing" "St. Jude" "Power use" "×" 1.0, 0.0, 5.0, 0.05, NOW "Doors, lights and screens. 0 = the power never runs out.";
    TaskGap "jude.tasks" "Pacing" "St. Jude" "Time between repairs" "×" 1.0, 0.2, 5.0, 0.05, NOW "Lower = something breaks more often.";
    RlRifleTorso "redline.rifle_torso" "Sector-9" "Rifle and pistol" "Rifle, body" "HP" 28.0, 0.0, 500.0, 1.0, NOW "An ordinary one has 90 HP.";
    RlRifleHead "redline.rifle_head" "Sector-9" "Rifle and pistol" "Rifle, head" "HP" 90.0, 0.0, 500.0, 1.0, NOW "90 = the first shot takes it off.";
    RlRifleLeg "redline.rifle_leg" "Sector-9" "Rifle and pistol" "Rifle, leg" "HP" 24.0, 0.0, 500.0, 1.0, NOW "45 % of its health and the leg comes off.";
    RlRifleInterval "redline.rifle_interval" "Sector-9" "Rifle and pistol" "Rifle, time between shots" "s" 0.095, 0.04, 1.0, 0.005, NOW "Full automatic and inside a burst.";
    RlBurstRest "redline.burst_rest" "Sector-9" "Rifle and pistol" "Rifle, rest after a burst" "s" 0.28, 0.0, 2.0, 0.01, NOW "Three rounds, then this.";
    RlRifleMag "redline.rifle_mag" "Sector-9" "Rifle and pistol" "Rifle, magazine" "rounds" 30.0, 1.0, 200.0, 1.0, REFILL "Rounds in a full magazine.";
    RlRifleReserve "redline.rifle_reserve" "Sector-9" "Rifle and pistol" "Rifle, spare ammo" "rounds" 180.0, 0.0, 900.0, 5.0, REFILL "What a crate fills up to.";
    RlRifleReload "redline.rifle_reload" "Sector-9" "Rifle and pistol" "Rifle, reload" "s" 2.1, 0.3, 6.0, 0.1, NOW "From the key to the first shot.";
    RlPistolTorso "redline.pistol_torso" "Sector-9" "Rifle and pistol" "Pistol, body" "HP" 16.0, 0.0, 500.0, 1.0, NOW "It still jams.";
    RlPistolHead "redline.pistol_head" "Sector-9" "Rifle and pistol" "Pistol, head" "HP" 45.0, 0.0, 500.0, 1.0, NOW "45 = two shots.";
    RlPistolLeg "redline.pistol_leg" "Sector-9" "Rifle and pistol" "Pistol, leg" "HP" 14.0, 0.0, 500.0, 1.0, NOW "Three shots take a leg.";
    RlPistolMag "redline.pistol_mag" "Sector-9" "Rifle and pistol" "Pistol, magazine" "rounds" 15.0, 1.0, 100.0, 1.0, REFILL "Rounds in a full magazine.";
    RlPistolReserve "redline.pistol_reserve" "Sector-9" "Rifle and pistol" "Pistol, spare ammo" "rounds" 120.0, 0.0, 900.0, 5.0, REFILL "What a crate fills up to.";
    RlFriendly "redline.friendly" "Sector-9" "Rifle and pistol" "Friendly fire" "×" 0.4, 0.0, 2.0, 0.05, NOW "Share a teammate takes, from claymores and mounted guns too.";
    RlMgTorso "redline.mg_torso" "Sector-9" "Outposts" "Mounted gun, body" "HP" 45.0, 0.0, 500.0, 1.0, NOW "Goes through one body into the next.";
    RlMgHead "redline.mg_head" "Sector-9" "Outposts" "Mounted gun, head" "HP" 100.0, 0.0, 500.0, 1.0, NOW "Per round.";
    RlMgInterval "redline.mg_interval" "Sector-9" "Outposts" "Mounted gun, time between rounds" "s" 0.07, 0.03, 1.0, 0.005, NOW "Lower = faster, and hotter sooner.";
    RlMgHeat "redline.mg_heat" "Sector-9" "Outposts" "Mounted gun, heat per round" "" 3.2, 0.0, 50.0, 0.1, NOW "At 100 it steams.";
    RlMgCool "redline.mg_cool" "Sector-9" "Outposts" "Mounted gun, cooling" "per s" 18.0, 0.0, 200.0, 1.0, NOW "While nobody pulls the trigger.";
    RlMgSteam "redline.mg_steam" "Sector-9" "Outposts" "Mounted gun, too hot for" "s" 4.5, 0.0, 30.0, 0.5, NOW "Nobody shoots while it steams.";
    RlClayDamage "redline.clay_damage" "Sector-9" "Outposts" "Claymore damage" "HP" 180.0, 0.0, 1000.0, 10.0, NOW "Up to eight at once.";
    RlClayRange "redline.clay_range" "Sector-9" "Outposts" "Claymore reach" "m" 6.5, 1.0, 20.0, 0.5, NOW "A quarter circle towards the trench.";
    RlClayRest "redline.clay_rest" "Sector-9" "Outposts" "Claymore, until the next" "s" 45.0, 0.0, 300.0, 5.0, NOW "Counted from the blast.";
    RlFlood "redline.flood" "Sector-9" "Outposts" "Floodlight burns" "s" 45.0, 0.0, 600.0, 5.0, NOW "From the switch on.";
    RlFloodRest "redline.flood_rest" "Sector-9" "Outposts" "Floodlight rests" "s" 60.0, 0.0, 600.0, 5.0, NOW "After it has gone out.";
    RlMedRest "redline.med_rest" "Sector-9" "Outposts" "Med station, until the next" "s" 30.0, 0.0, 300.0, 5.0, NOW "For each station.";
    RlAmmoRest "redline.ammo_rest" "Sector-9" "Outposts" "Ammo crate, until the next" "s" 45.0, 0.0, 300.0, 5.0, NOW "For each player.";
    RlAmmoTime "redline.ammo_time" "Sector-9" "Outposts" "Ammo crate, holding" "s" 2.0, 0.1, 10.0, 0.1, NOW "F has to be held this long.";
    RlHealth "redline.health" "Sector-9" "The horde" "Health" "HP" 90.0, 1.0, 3000.0, 5.0, NEXT "Of an ordinary one.";
    RlSpeed "redline.speed" "Sector-9" "The horde" "Running speed" "m/s" 4.3, 0.5, 12.0, 0.1, NOW "A player sprints at about 6 m/s.";
    RlRageSpeed "redline.rage_speed" "Sector-9" "The horde" "Speed when enraged" "m/s" 5.4, 0.5, 12.0, 0.1, NOW "By noise, or through a breach.";
    RlCrawlSpeed "redline.crawl_speed" "Sector-9" "The horde" "Speed without legs" "m/s" 2.4, 0.1, 12.0, 0.1, NOW "Low and easy to miss.";
    RlSwipe "redline.swipe" "Sector-9" "The horde" "Damage of a blow" "HP" 12.0, 0.0, 100.0, 1.0, NOW "From those around the one that bites.";
    RlStart "redline.start" "Sector-9" "The horde" "How many at the beginning" "" 10.0, 0.0, 35.0, 1.0, NOW "For three and more. Alone it is about half.";
    RlGrowth "redline.growth" "Sector-9" "The horde" "How many more each minute" "" 1.5, 0.0, 20.0, 0.5, NOW "Until the most is reached.";
    RlCap "redline.cap" "Sector-9" "The horde" "The most at once" "" 35.0, 1.0, 35.0, 1.0, NOW "Never more than 35.";
    RlEvery "redline.every" "Sector-9" "The horde" "Time between two of them" "s" 1.2, 0.1, 30.0, 0.1, NOW "While there are fewer than there should be.";
    RlRush "redline.rush" "Sector-9" "The horde" "Faster during an overrun" "×" 2.2, 0.1, 10.0, 0.1, NOW "They come through the ground, close by.";
    RlDoor "redline.door" "Sector-9" "The horde" "A blast door holds" "s" 6.0, 0.5, 120.0, 0.5, NOW "Whoever and however many hit it.";
    RlBite "redline.bite" "Sector-9" "Bite and fever" "Damage of a bite" "HP" 30.0, 0.0, 100.0, 1.0, NOW "When the teeth go in.";
    RlTear "redline.tear" "Sector-9" "Bite and fever" "Damage if nobody gets it off" "HP" 25.0, 0.0, 100.0, 1.0, NOW "On top of the bite.";
    RlBiteTime "redline.bite_time" "Sector-9" "Bite and fever" "Time to shove it off" "s" 2.2, 0.3, 10.0, 0.1, NOW "Three presses of F alone, four in a squad.";
    RlBiteRest "redline.bite_rest" "Sector-9" "Bite and fever" "Until the same one bites again" "s" 3.5, 0.0, 60.0, 0.5, NOW "Others may be quicker.";
    RlMinute "redline.minute" "Sector-9" "Bite and fever" "Time until somebody turns" "s" 60.0, 3.0, 600.0, 5.0, NOW "From the first bite.";
    RlBiteCut "redline.bite_cut" "Sector-9" "Bite and fever" "Every further bite takes" "s" 20.0, 0.0, 120.0, 1.0, NOW "Never below three seconds.";
    RlCureHp "redline.cure_hp" "Sector-9" "Bite and fever" "Health from a cure" "HP" 20.0, 0.0, 100.0, 5.0, NOW "Med station and syringe.";
    RlSyringeTime "redline.syringe_time" "Sector-9" "Bite and fever" "Syringe, holding" "s" 3.0, 0.1, 15.0, 0.1, NOW "Both may walk meanwhile.";
    RlBleedout "redline.bleedout" "Sector-9" "Bite and fever" "Time before a downed player dies" "s" 25.0, 5.0, 180.0, 1.0, NOW "Whoever is infected gets up as something else.";
    RlTurnedHealth "redline.turned_health" "Sector-9" "Bite and fever" "Health of a turned teammate" "HP" 225.0, 1.0, 3000.0, 5.0, NEXT "In their clothes, with their lamp.";
    RlTurnedSpeed "redline.turned_speed" "Sector-9" "Bite and fever" "Speed of a turned teammate" "m/s" 5.6, 0.5, 12.0, 0.1, NOW "Straight at the nearest friend.";
    RlHeatOn "redline.heat_on" "Sector-9" "Noise and ground" "Noise that enrages them" "" 65.0, 1.0, 100.0, 1.0, NOW "Of 100.";
    RlHeatOff "redline.heat_off" "Sector-9" "Noise and ground" "Noise that lets them calm down" "" 45.0, 0.0, 100.0, 1.0, NOW "Has to be lower than the one above.";
    RlHeatRifle "redline.heat_rifle" "Sector-9" "Noise and ground" "Noise of a rifle shot" "" 2.2, 0.0, 50.0, 0.1, NOW "Bursts keep it low.";
    RlHeatPistol "redline.heat_pistol" "Sector-9" "Noise and ground" "Noise of a pistol shot" "" 3.5, 0.0, 50.0, 0.1, NOW "Here it has no suppressor.";
    RlHeatMg "redline.heat_mg" "Sector-9" "Noise and ground" "Noise of a mounted round" "" 3.8, 0.0, 50.0, 0.1, NOW "Two seconds of it and all of them know.";
    RlHeatClay "redline.heat_clay" "Sector-9" "Noise and ground" "Noise of a claymore" "" 40.0, 0.0, 100.0, 1.0, NOW "Once per blast.";
    RlHeatFlare "redline.heat_flare" "Sector-9" "Noise and ground" "Noise of a flare" "" 8.0, 0.0, 100.0, 1.0, NOW "Draws them to where it was thrown.";
    RlHeatCool "redline.heat_cool" "Sector-9" "Noise and ground" "Noise fades" "per s" 4.5, 0.0, 100.0, 0.5, NOW "A third of it while there is still shooting.";
    RlPressHub "redline.press_hub" "Sector-9" "Noise and ground" "Unrest in the bunker" "per s" 1.6, 0.0, 50.0, 0.1, NOW "At 95 they come through the vents.";
    RlPressPost "redline.press_post" "Sector-9" "Noise and ground" "Unrest in an outpost" "per s" 1.25, 0.0, 50.0, 0.05, NOW "At 95 they come out of the ground.";
    RlEase "redline.ease" "Sector-9" "Noise and ground" "Unrest settles" "per s" 1.8, 0.0, 50.0, 0.1, NOW "While nobody is there. It ends at 35.";
    JudeCrowd "jude.crowd" "Pacing" "St. Jude" "Number of monsters" "×" 1.0, 0.0, 5.0, 0.05, NOW "How fast they come out of the walls.";
    Handover "jude.handover" "Pacing" "St. Jude: events" "Time at the desk before a swap" "×" 1.0, 0.1, 10.0, 0.1, NOW "1 = 150 seconds, 180 for two. Nobody alone has to.";
    GuardGap "jude.guard" "Pacing" "St. Jude: events" "The night guard looks in every" "s" 90.0, 10.0, 900.0, 5.0, NOW "Then somebody has 8 seconds to find him on a screen.";
    BedGap "jude.beds" "Pacing" "St. Jude: events" "Time between bed calls" "×" 1.0, 0.1, 10.0, 0.1, NOW "1 = 120 to 160 seconds.";
    BedReal "jude.bed_real" "Pacing" "St. Jude: events" "Calls worth answering" "%" 33.0, 0.0, 100.0, 1.0, NOW "The others are traps.";
    PoleFlood "pole.flood" "Pacing" "Camera poles" "Floodlight burns for" "s" FLOOD_SEC, 1.0, 60.0, 1.0, NOW "On Gallows Hill, from the desk in the chapel.";
    PoleRest "pole.rest" "Pacing" "Camera poles" "Ready again after" "s" FLOOD_CD, 1.0, 120.0, 1.0, NOW "Counted from the moment it goes on.";
    PoleFix "pole.fix" "Pacing" "Camera poles" "Repair takes" "s" POLE_FIX_SEC, 0.5, 30.0, 0.5, NOW "Holding F at a broken pole.";
}

/// One of these per gun.
#[derive(Debug, Clone, Copy)]
#[repr(usize)]
pub enum G {
    Damage,
    Boss,
    Drive,
    Interval,
    Spread,
    Reserve,
}
const PER_GUN: usize = 6;
/// One of these per monster. `Health` of a haunter is the number of hits that drive it off.
#[derive(Debug, Clone, Copy)]
#[repr(usize)]
pub enum M {
    Health,
    Damage,
    Speed,
}
const PER_MOB: usize = 3;

/// Bosses take what a rifle does once and a half and more: one shot in 0.65 s has to count.
const ON_BOSS: [f32; 4] = [1.8, 1.0, 1.0, 1.0];

fn guns() -> Vec<Knob> {
    let mut list = vec![];
    for (w, name) in WEAPONS.iter().zip(["Rifle", "Pistol", "Pipe", "Shotgun"]) {
        let k = w.slot as usize - 1;
        let mut add = |key: &str, label: &str, unit, default, min, max, step, live, help: &str| {
            list.push(Knob { key: format!("gun.{}.{key}", name.to_lowercase()), group: "Guns", card: name.into(), label: label.into(), help: help.into(), unit, default, min, max, step, live });
        };
        add("damage", "Damage", "HP", w.dmg, 0.0, 300.0, 1.0, NOW, if w.pellets > 1 { "Per pellet, and there are eight." } else { "Per hit on the body." });
        add("boss", "Against bosses", "×", ON_BOSS[k], 0.0, 10.0, 0.1, NOW, "Multiplies the damage on the Matriarch and the Abomination.");
        add("drive", "Drives haunters off", "×", 1.0, 0.0, 10.0, 0.1, NOW, "How much one hit counts against the six that cannot be killed.");
        add("interval", "Time between two shots", "s", w.interval, 0.05, 3.0, 0.01, NOW, "Lower = faster.");
        add("spread", "Spread", "°", w.spread, 0.0, 20.0, 0.1, NOW, "From the hip. Aiming narrows it. 0 = every shot goes where you point.");
        add("reserve", "Spare ammo", "rounds", w.reserve as f32, 0.0, 500.0, 1.0, REFILL, "What a full load carries besides the magazine.");
    }
    list
}

fn mobs() -> Vec<Knob> {
    let mut list = vec![];
    for (kind, d) in &DESIGN.enemies {
        let id = serde_json::to_value(kind).unwrap().as_str().unwrap().to_owned();
        let boss = matches!(kind, EnemyKind::Matriarch | EnemyKind::Abomination);
        let haunter = archetype(*kind);
        let group = if boss { "Bosses" } else if haunter.is_some() { "Haunters" } else { "Monsters" };
        let mut add = |key: &str, label: &str, help: &str, unit, default: f32, min, max, step, live| {
            list.push(Knob { key: format!("mob.{id}.{key}"), group, card: d.name.clone(), label: label.into(), help: help.into(), unit, default, min, max, step, live });
        };
        match haunter {
            Some(a) => add("hits", "Hits to drive it off", "In rifle shots to the body. A headshot is worth almost two.", "", DESIGN.archetypes[&a].stagger_threshold, 0.5, 50.0, 0.5, NOW),
            None => add("health", "Health", "For a squad of three. Smaller squads meet weaker ones, larger squads stronger ones.", "HP", d.hp, 1.0, if boss { 20000.0 } else { 3000.0 }, if boss { 50.0 } else { 1.0 }, NEXT),
        }
        add("damage", "Damage per hit", "A player has 100 HP.", "HP", d.dmg, 0.0, 200.0, 1.0, NOW);
        add("speed", "Running speed", "A player runs at about 4 m/s, and not for long.", "m/s", d.speed, 0.5, 15.0, 0.1, NOW);
    }
    list
}

pub static KNOBS: LazyLock<Vec<Knob>> = LazyLock::new(|| {
    let mut list = fixed();
    list.extend(guns());
    list.extend(mobs());
    list
});
static LIVE: LazyLock<Vec<AtomicU32>> = LazyLock::new(|| KNOBS.iter().map(|k| AtomicU32::new(k.default.to_bits())).collect());
static FILE: OnceLock<PathBuf> = OnceLock::new();
/// Counts the changes, so that a room knows when to tell its players.
static TURN: AtomicU32 = AtomicU32::new(0);
/// One change at a time, so that the file is never older than the values.
static WRITE: Mutex<()> = Mutex::new(());

fn at(i: usize) -> f32 {
    f32::from_bits(LIVE[i].load(Relaxed))
}
pub fn get(t: T) -> f32 {
    at(t as usize)
}
/// `w` is the index in WEAPONS.
pub fn gun(w: usize, what: G) -> f32 {
    at(FIXED + w * PER_GUN + what as usize)
}
pub fn reserve(w: usize) -> u16 {
    gun(w, G::Reserve) as u16
}
fn mob_index(kind: EnemyKind, what: M) -> usize {
    let k = DESIGN.enemies.keys().position(|k| *k == kind).expect("every monster is in the design");
    FIXED + WEAPONS.len() * PER_GUN + k * PER_MOB + what as usize
}
pub fn mob(kind: EnemyKind, what: M) -> f32 {
    at(mob_index(kind, what))
}
/// The same as a share of what the design says, for everything that is derived from it.
pub fn mob_share(kind: EnemyKind, what: M) -> f32 {
    let i = mob_index(kind, what);
    at(i) / KNOBS[i].default.max(1e-3)
}
/// Somewhere between two of them, whichever way round they were set.
pub fn between(rng: &mut crate::world::Rng, a: T, b: T) -> f32 {
    let (a, b) = (get(a), get(b));
    rng.range(a.min(b), a.max(b))
}

pub fn turn() -> u32 {
    TURN.load(Relaxed)
}
/// What a client has to know to move and shoot in step with the server. sector: as it is in Sector-9.
pub fn told(sector: bool) -> crate::protocol::ServerMsg<'static> {
    crate::protocol::ServerMsg::Tuning {
        speed: get(T::MoveSpeed),
        stamina: get(T::Stamina),
        bleedout: get(if sector { T::RlBleedout } else { T::Bleedout }),
        intervals: std::array::from_fn(|w| if sector && w == 0 { get(T::RlRifleInterval) } else { gun(w, G::Interval) }),
        burst_rest: get(T::RlBurstRest),
        reload: get(T::RlRifleReload),
    }
}

/// What differs from the design, by name.
pub fn changed() -> BTreeMap<&'static str, f32> {
    KNOBS.iter().enumerate().filter(|(i, k)| at(*i) != k.default).map(|(i, k)| (k.key.as_str(), at(i))).collect()
}

/// Sets what is known, inside its limits, and tells how many that were. `whole`: everything that is not named goes back to the design.
pub fn set(values: &BTreeMap<String, f32>, whole: bool) -> Result<usize, String> {
    let _one = WRITE.lock().unwrap_or_else(|e| e.into_inner());
    let mut n = 0;
    for (i, k) in KNOBS.iter().enumerate() {
        let v = match values.get(&k.key) {
            Some(v) if v.is_finite() => { n += 1; v.clamp(k.min, k.max) }
            None if whole => k.default,
            _ => continue,
        };
        LIVE[i].store(v.to_bits(), Relaxed);
    }
    TURN.fetch_add(1, Relaxed);
    save().map(|()| n)
}

fn save() -> Result<(), String> {
    let Some(path) = FILE.get() else { return Ok(()) };
    let text = serde_json::to_string_pretty(&changed()).map_err(|e| e.to_string())?;
    let part = path.with_extension("json.part");
    std::fs::write(&part, text).and_then(|_| std::fs::rename(&part, path)).map_err(|e| format!("not saved: {e}"))
}

/// At the start of the server: what was set last time, and where changes go from now on.
pub fn open(path: PathBuf) {
    if let Ok(text) = std::fs::read_to_string(&path) {
        match serde_json::from_str::<BTreeMap<String, f32>>(&text) {
            Ok(v) => match set(&v, true) {
                Ok(n) => tracing::info!(n, "tuning loaded"),
                Err(e) => tracing::warn!("tuning: {e}"),
            },
            // Left as it is: whoever wrote it by hand wants to find it again.
            Err(e) => return tracing::warn!(file = %path.display(), "tuning is not readable and stays untouched: {e}"),
        }
    }
    let _ = FILE.set(path);
}
