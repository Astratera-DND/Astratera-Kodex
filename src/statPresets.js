/**
 * Stat block presets (5e rules, 2024 layout). Each preset is built from a short definition: hit points come from the hit dice and
 * Constitution, attack lines from `attackEntry` (ability modifier + proficiency bonus of the CR), the passive Perception from Wisdom / the Perception skill.
 *
 * LICENCE – read before adding a preset. Every preset has a `source`:
 *   "srd"      Humanoids, Beasts, Monsters, Undead: creatures that appear in the System Reference Document 5.2 / 5.1 by Wizards of the Coast LLC,
 *              licensed CC-BY 4.0 (https://creativecommons.org/licenses/by/4.0/legalcode). The attribution lives in THIRD-PARTY-LICENSES.md, the
 *              README and the preset picker (`ATTRIBUTION`). Only creatures that are in the SRD may be in these groups – NOT the Monster Manual.
 *   "original" the Sci-fi group is written for Kodex (balanced with the same CR table) and is MIT like the rest of the code.
 * Pure data, CommonJS.
 */
const SB = require("./statblock");

const A = (...a) => ({ str: a[0], dex: a[1], con: a[2], int: a[3], wis: a[4], cha: a[5] });
/** An attack: { atk: { name, kind, ability, dice, type, reach, range, extra } } – bonus and damage come from the abilities and the CR. */
const atk = (o) => ({ atk: o });
/** A free entry: [name, text]. */
const e = (name, text) => ({ n: name, t: text });

function build(id, group, d) {
  const abilities = d.ab; const con = SB.abilityMod(abilities.con); const [n, die] = d.hd;
  const hp = Math.floor(n * (die + 1) / 2) + n * con;
  const hpFormula = n + "d" + die + (con ? " " + (con > 0 ? "+" : "−") + " " + Math.abs(n * con) : "");
  const base = { name: d.name, size: d.size, type: d.type, tags: d.tags || "", alignment: d.align, ac: d.ac, acNote: d.acNote || "", hp, hpFormula, speed: d.speed || "30 ft.", abilities, saveProf: d.saves || [], skills: d.skills || "", resist: d.resist || "", vulnerable: d.vuln || "", immune: d.immune || "", condImmune: d.condImmune || "", gear: d.gear || "", languages: d.lang || "None", cr: d.cr, initiative: d.init == null ? null : d.init };
  const perc = /Perception \+(\d+)/.exec(base.skills); const pp = 10 + (perc ? Number(perc[1]) : SB.abilityMod(abilities.wis));
  base.senses = [d.senses, "Passive Perception " + pp].filter(Boolean).join(", ");
  const toEntry = (x) => (x.atk ? withExtra(SB.attackEntry({ abilities, cr: d.cr }, x.atk), x.atk.extra) : { name: x.n, text: x.t });
  base.traits = (d.traits || []).map(toEntry); base.actions = (d.actions || []).map(toEntry); base.bonusActions = (d.bonus || []).map(toEntry); base.reactions = (d.react || []).map(toEntry);
  base.legendary = []; base.note = d.note || "";
  return { id, group, source: group === "Sci-fi" ? "original" : "srd", data: SB.normalize(base) };
}
const withExtra = (entry, extra) => (extra ? { name: entry.name, text: entry.text + " " + extra } : entry);

const H = "Humanoids", B = "Beasts", M = "Monsters", U = "Undead", S = "Sci-fi";
const DEFS = [
  // ------------------------------------------------------------------------------------------------ humanoids
  [ "guard", H, { name: "Guard", size: "Medium", type: "Humanoid", tags: "Any", align: "Neutral", ac: 16, acNote: "chain shirt, shield", hd: [2, 8], ab: A(13, 12, 12, 10, 11, 10), skills: "Perception +2", lang: "Common plus one other language", cr: "1/8",
    actions: [e("Spear", "Melee or Ranged Attack Roll: +3, reach 5 ft. or range 20/60 ft. Hit: 4 (1d6 + 1) Piercing damage.")] } ],
  [ "bandit", H, { name: "Bandit", size: "Medium", type: "Humanoid", tags: "Any", align: "Any Non-Lawful", ac: 12, acNote: "leather armor", hd: [2, 8], ab: A(11, 12, 12, 10, 10, 10), lang: "Common plus one other language", cr: "1/8",
    actions: [atk({ name: "Scimitar", ability: "dex", dice: "1d6", type: "Slashing" }), atk({ name: "Light Crossbow", kind: "ranged", ability: "dex", dice: "1d8", type: "Piercing", range: "80/320" })] } ],
  [ "bandit-captain", H, { name: "Bandit Captain", size: "Medium", type: "Humanoid", tags: "Any", align: "Any Non-Lawful", ac: 15, acNote: "studded leather armor", hd: [8, 8], ab: A(15, 16, 14, 14, 11, 14), saves: ["str", "dex", "wis"], skills: "Athletics +4, Deception +4", lang: "Common plus two other languages", cr: "2",
    actions: [e("Multiattack", "The bandit makes two Scimitar attacks and uses Dagger once."), atk({ name: "Scimitar", ability: "dex", dice: "1d6", type: "Slashing" }), atk({ name: "Dagger", kind: "both", ability: "dex", dice: "1d4", type: "Piercing" })],
    react: [e("Parry", "Trigger: The bandit is hit by a melee attack roll while holding a weapon. Response: The bandit adds 2 to its AC against that attack, possibly causing it to miss.")] } ],
  [ "scout", H, { name: "Scout", size: "Medium", type: "Humanoid", tags: "Any", align: "Any", ac: 13, acNote: "leather armor", hd: [3, 8], ab: A(11, 14, 12, 11, 13, 11), skills: "Nature +4, Perception +5, Stealth +6, Survival +5", lang: "Common plus one other language", cr: "1/2",
    traits: [e("Keen Hearing and Sight", "The scout has Advantage on Wisdom (Perception) checks that rely on hearing or sight.")],
    actions: [e("Multiattack", "The scout makes two attacks, using Shortsword or Longbow in any combination."), atk({ name: "Shortsword", ability: "dex", dice: "1d6", type: "Piercing" }), atk({ name: "Longbow", kind: "ranged", ability: "dex", dice: "1d8", type: "Piercing", range: "150/600" })] } ],
  [ "thug", H, { name: "Thug", size: "Medium", type: "Humanoid", tags: "Any", align: "Any Non-Good", ac: 11, acNote: "leather armor", hd: [5, 8], ab: A(15, 11, 14, 10, 10, 11), skills: "Intimidation +2", lang: "Common plus one other language", cr: "1/2",
    traits: [e("Pack Tactics", "The thug has Advantage on an attack roll against a creature if at least one of the thug's allies is within 5 feet of the creature and the ally doesn't have the Incapacitated condition.")],
    actions: [e("Multiattack", "The thug makes two Mace attacks."), atk({ name: "Mace", ability: "str", dice: "1d6", type: "Bludgeoning" }), atk({ name: "Heavy Crossbow", kind: "ranged", ability: "dex", dice: "1d10", type: "Piercing", range: "100/400" })] } ],
  [ "cultist", H, { name: "Cultist", size: "Medium", type: "Humanoid", tags: "Any", align: "Any Non-Good", ac: 12, acNote: "leather armor", hd: [2, 8], ab: A(11, 12, 10, 10, 11, 10), skills: "Deception +2, Religion +2", lang: "Common plus one other language", cr: "1/8",
    actions: [atk({ name: "Ritual Sickle", ability: "dex", dice: "1d4", type: "Slashing" })],
    bonus: [e("Fanatic Fervor (1/Day)", "The cultist has Advantage on its next attack roll this turn.")] } ],
  [ "cult-fanatic", H, { name: "Cult Fanatic", size: "Medium", type: "Humanoid", tags: "Any", align: "Any Non-Good", ac: 13, acNote: "leather armor", hd: [8, 8], ab: A(11, 14, 12, 10, 13, 14), saves: ["wis", "cha"], skills: "Deception +4, Persuasion +4, Religion +2", lang: "Common plus one other language", cr: "2",
    traits: [e("Spellcasting", "The fanatic casts spells using Wisdom (spell save DC 11, +3 to hit with spell attacks). At Will: Light, Sacred Flame, Thaumaturgy. 1/Day Each: Command, Hold Person, Spiritual Weapon.")],
    actions: [e("Multiattack", "The fanatic makes two Dagger attacks."), atk({ name: "Dagger", kind: "both", ability: "dex", dice: "1d4", type: "Piercing" })],
    bonus: [e("Dark Devotion", "The fanatic has Advantage on saving throws against the Charmed and Frightened conditions.")] } ],
  [ "noble", H, { name: "Noble", size: "Medium", type: "Humanoid", tags: "Any", align: "Any", ac: 15, acNote: "breastplate", hd: [2, 8], ab: A(11, 12, 11, 12, 14, 16), skills: "Deception +5, Insight +4, Persuasion +5", lang: "Common plus two other languages", cr: "1/8",
    actions: [atk({ name: "Rapier", ability: "dex", dice: "1d8", type: "Piercing" })],
    react: [e("Parry", "Trigger: The noble is hit by a melee attack roll while holding a weapon. Response: The noble adds 2 to its AC against that attack, possibly causing it to miss.")] } ],
  [ "spy", H, { name: "Spy", size: "Medium", type: "Humanoid", tags: "Any", align: "Any", ac: 12, acNote: "", hd: [6, 8], ab: A(10, 15, 10, 12, 14, 16), skills: "Deception +5, Insight +4, Investigation +5, Perception +6, Persuasion +5, Sleight of Hand +4, Stealth +4", lang: "Common plus two other languages", cr: "1",
    traits: [e("Sneak Attack (1/Turn)", "The spy deals an extra 7 (2d6) damage when it hits a target with an attack roll and has Advantage on the roll, or when the target is within 5 feet of an ally of the spy that isn't Incapacitated and the spy doesn't have Disadvantage.")],
    actions: [e("Multiattack", "The spy makes two Shortsword attacks."), atk({ name: "Shortsword", ability: "dex", dice: "1d6", type: "Piercing" }), atk({ name: "Hand Crossbow", kind: "ranged", ability: "dex", dice: "1d6", type: "Piercing", range: "30/120" })],
    bonus: [e("Cunning Action", "The spy takes the Dash, Disengage, or Hide action.")] } ],
  [ "priest", H, { name: "Priest", size: "Medium", type: "Humanoid", tags: "Any", align: "Any", ac: 13, acNote: "chain shirt", hd: [7, 8], ab: A(10, 10, 12, 13, 16, 13), saves: ["wis", "cha"], skills: "Medicine +7, Persuasion +3, Religion +5", lang: "Common plus two other languages", cr: "2",
    traits: [e("Spellcasting", "The priest casts spells using Wisdom (spell save DC 13, +5 to hit with spell attacks). At Will: Light, Thaumaturgy. 2/Day Each: Bless, Cure Wounds, Lesser Restoration. 1/Day Each: Spirit Guardians, Dispel Magic.")],
    actions: [e("Mace", "Melee Attack Roll: +2, reach 5 ft. Hit: 3 (1d6) Bludgeoning damage plus 5 (2d4) Radiant damage."), e("Radiant Flame", "Dexterity Saving Throw: DC 13, one creature the priest can see within 60 feet. Failure: 9 (2d8) Radiant damage. Success: Half damage.")] } ],
  [ "veteran", H, { name: "Veteran", size: "Medium", type: "Humanoid", tags: "Any", align: "Any", ac: 17, acNote: "splint armor", hd: [9, 8], ab: A(16, 13, 14, 10, 11, 10), skills: "Athletics +5, Perception +2", lang: "Common plus one other language", cr: "3",
    actions: [e("Multiattack", "The veteran makes two Longsword attacks and one Shortsword attack."), atk({ name: "Longsword", ability: "str", dice: "1d8", type: "Slashing" }), atk({ name: "Shortsword", ability: "str", dice: "1d6", type: "Piercing" }), atk({ name: "Heavy Crossbow", kind: "ranged", ability: "dex", dice: "1d10", type: "Piercing", range: "100/400" })] } ],
  [ "knight", H, { name: "Knight", size: "Medium", type: "Humanoid", tags: "Any", align: "Any", ac: 18, acNote: "plate armor", hd: [8, 8], ab: A(16, 11, 14, 11, 11, 15), saves: ["con", "wis"], skills: "Athletics +5, Perception +2", lang: "Common plus one other language", cr: "3",
    actions: [e("Multiattack", "The knight makes two Greatsword attacks."), atk({ name: "Greatsword", ability: "str", dice: "2d6", type: "Slashing" }), atk({ name: "Heavy Crossbow", kind: "ranged", ability: "dex", dice: "1d10", type: "Piercing", range: "100/400" }), e("Leadership (Recharges after a Short or Long Rest)", "For 1 minute, the knight can utter a special command or warning whenever a nonhostile creature it can see within 30 feet makes an attack roll or a saving throw. The creature adds a d4 to its roll provided it can hear and understand the knight.")],
    react: [e("Parry", "Trigger: The knight is hit by a melee attack roll while holding a weapon. Response: The knight adds 2 to its AC against that attack, possibly causing it to miss.")] } ],
  [ "gladiator", H, { name: "Gladiator", size: "Medium", type: "Humanoid", tags: "Any", align: "Any", ac: 16, acNote: "studded leather armor, shield", hd: [15, 8], ab: A(18, 15, 16, 10, 12, 15), saves: ["str", "dex", "con"], skills: "Athletics +10, Intimidation +5", lang: "Common plus one other language", cr: "5",
    traits: [e("Brave", "The gladiator has Advantage on saving throws against the Frightened condition."), e("Brute", "A melee weapon deals one extra die of its damage when the gladiator hits with it (included in the attacks below).")],
    actions: [e("Multiattack", "The gladiator makes three Spear attacks or two Shield Bash attacks."), atk({ name: "Spear", kind: "both", ability: "str", dice: "2d6", type: "Piercing" }), e("Shield Bash", "Melee Attack Roll: +7, reach 5 ft. Hit: 9 (2d4 + 4) Bludgeoning damage. If the target is a Medium or smaller creature, it has the Prone condition.")],
    react: [e("Parry", "Trigger: The gladiator is hit by a melee attack roll while holding a weapon. Response: The gladiator adds 3 to its AC against that attack, possibly causing it to miss.")] } ],
  [ "mage", H, { name: "Mage", size: "Medium", type: "Humanoid", tags: "Any", align: "Any", ac: 15, acNote: "Mage Armor", hd: [18, 8], ab: A(9, 14, 11, 17, 12, 11), saves: ["int", "wis"], skills: "Arcana +6, History +6", lang: "Common plus three other languages", cr: "6",
    traits: [e("Spellcasting", "The mage casts spells using Intelligence (spell save DC 14, +6 to hit with spell attacks). At Will: Detect Magic, Light, Mage Hand, Prestidigitation. 2/Day Each: Fireball, Fly, Invisibility. 1/Day Each: Cone of Cold, Misty Step.")],
    actions: [e("Multiattack", "The mage makes three Arcane Burst attacks."), e("Arcane Burst", "Melee or Ranged Attack Roll: +6, reach 5 ft. or range 120 ft. Hit: 16 (3d8 + 3) Force damage.")],
    react: [e("Counterspell", "Trigger: The mage sees a creature within 60 feet casting a spell. Response: The mage casts Counterspell (Intelligence-based) without needing a spell slot, no more than once per Long Rest.")] } ],
  [ "assassin", H, { name: "Assassin", size: "Medium", type: "Humanoid", tags: "Any", align: "Any Non-Good", ac: 16, acNote: "studded leather armor", hd: [15, 8], ab: A(11, 16, 14, 13, 11, 10), saves: ["dex", "int"], skills: "Acrobatics +6, Perception +3, Stealth +9", resist: "Poison", lang: "Common plus two other languages", cr: "8",
    traits: [e("Evasion", "If the assassin is subjected to an effect that allows it to make a Dexterity saving throw to take only half damage, it instead takes no damage if it succeeds and only half if it fails."), e("Sneak Attack (1/Turn)", "The assassin deals an extra 17 (5d6) Poison damage when it hits with an attack roll and has Advantage on the roll, or when the target is within 5 feet of an ally of the assassin that isn't Incapacitated."), e("Assassinate", "During the first round of combat, the assassin has Advantage on attack rolls against any creature that hasn't taken a turn, and any hit it scores against a surprised creature is a Critical Hit.")],
    actions: [e("Multiattack", "The assassin makes two Shortsword attacks."), atk({ name: "Shortsword", ability: "dex", dice: "1d6", type: "Piercing" }), atk({ name: "Light Crossbow", kind: "ranged", ability: "dex", dice: "1d8", type: "Piercing", range: "80/320" })],
    bonus: [e("Cunning Action", "The assassin takes the Dash, Disengage, or Hide action.")] } ],
  // ------------------------------------------------------------------------------------------------ beasts
  [ "wolf", B, { name: "Wolf", size: "Medium", type: "Beast", align: "Unaligned", ac: 13, acNote: "natural armor", hd: [2, 8], ab: A(14, 15, 12, 3, 12, 6), skills: "Perception +3, Stealth +4", speed: "40 ft.", cr: "1/4",
    traits: [e("Pack Tactics", "The wolf has Advantage on an attack roll against a creature if at least one of the wolf's allies is within 5 feet of the creature and the ally doesn't have the Incapacitated condition.")],
    actions: [atk({ name: "Bite", ability: "str", dice: "2d4", type: "Piercing", extra: "If the target is a Large or smaller creature, it has the Prone condition." })] } ],
  [ "brown-bear", B, { name: "Brown Bear", size: "Large", type: "Beast", align: "Unaligned", ac: 11, acNote: "natural armor", hd: [3, 10], ab: A(17, 8, 15, 2, 13, 7), skills: "Perception +3", speed: "40 ft., Climb 30 ft.", cr: "1",
    traits: [e("Keen Smell", "The bear has Advantage on Wisdom (Perception) checks that rely on smell.")],
    actions: [e("Multiattack", "The bear makes one Bite attack and one Claw attack."), atk({ name: "Bite", ability: "str", dice: "1d8", type: "Piercing" }), atk({ name: "Claw", ability: "str", dice: "2d4", type: "Slashing" })] } ],
  [ "giant-spider", B, { name: "Giant Spider", size: "Large", type: "Beast", align: "Unaligned", ac: 14, acNote: "natural armor", hd: [4, 10], ab: A(14, 16, 12, 2, 11, 4), skills: "Stealth +7", speed: "30 ft., Climb 30 ft.", senses: "Blindsight 10 ft., Darkvision 60 ft.", cr: "1",
    traits: [e("Spider Climb", "The spider can climb difficult surfaces, including along ceilings, without needing to make an ability check."), e("Web Sense", "While in contact with a web, the spider knows the exact location of any other creature in contact with that web."), e("Web Walker", "The spider ignores movement restrictions caused by webs.")],
    actions: [e("Bite", "Melee Attack Roll: +5, reach 5 ft. Hit: 7 (1d8 + 3) Piercing damage, and the target must make a DC 11 Constitution saving throw, taking 9 (2d8) Poison damage on a failed save or half as much on a success. If the Poison damage reduces the target to 0 Hit Points, it has the Stable and Poisoned conditions for 1 hour."), e("Web (Recharge 5–6)", "Ranged Attack Roll: +5, range 30/60 ft. Hit: The target has the Restrained condition until it escapes. A creature can use an action to make a DC 12 Strength (Athletics) check to free it.")] } ],
  [ "riding-horse", B, { name: "Riding Horse", size: "Large", type: "Beast", align: "Unaligned", ac: 11, hd: [2, 10], ab: A(16, 10, 12, 2, 11, 7), speed: "60 ft.", cr: "1/4",
    actions: [atk({ name: "Hooves", ability: "str", dice: "2d4", type: "Bludgeoning" })] } ],
  // ------------------------------------------------------------------------------------------------ monsters
  [ "goblin", M, { name: "Goblin Warrior", size: "Small", type: "Fey", tags: "Goblinoid", align: "Chaotic Neutral", ac: 15, acNote: "leather armor, shield", hd: [3, 6], ab: A(8, 15, 10, 10, 8, 8), skills: "Stealth +6", senses: "Darkvision 60 ft.", lang: "Common, Goblin", cr: "1/4",
    actions: [atk({ name: "Scimitar", ability: "dex", dice: "1d6", type: "Slashing" }), atk({ name: "Shortbow", kind: "ranged", ability: "dex", dice: "1d6", type: "Piercing", range: "80/320" })],
    bonus: [e("Nimble Escape", "The goblin takes the Disengage or Hide action.")] } ],
  [ "ogre", M, { name: "Ogre", size: "Large", type: "Giant", align: "Chaotic Evil", ac: 11, acNote: "hide armor", hd: [8, 10], ab: A(19, 8, 16, 5, 7, 7), senses: "Darkvision 60 ft.", lang: "Common, Giant", cr: "2",
    actions: [atk({ name: "Greatclub", ability: "str", dice: "2d8", type: "Bludgeoning" }), atk({ name: "Javelin", kind: "both", ability: "str", dice: "2d6", type: "Piercing", range: "30/120" })] } ],
  [ "owlbear", M, { name: "Owlbear", size: "Large", type: "Monstrosity", align: "Unaligned", ac: 13, acNote: "natural armor", hd: [7, 10], ab: A(20, 12, 17, 3, 12, 7), skills: "Perception +3", speed: "40 ft., Climb 40 ft.", senses: "Darkvision 60 ft.", cr: "3",
    actions: [e("Multiattack", "The owlbear makes two Rend attacks."), atk({ name: "Rend", ability: "str", dice: "2d6", type: "Slashing" })] } ],
  [ "troll", M, { name: "Troll", size: "Large", type: "Giant", align: "Chaotic Evil", ac: 15, acNote: "natural armor", hd: [9, 10], ab: A(18, 13, 20, 7, 9, 7), skills: "Perception +5", senses: "Darkvision 60 ft.", lang: "Giant", cr: "5",
    traits: [e("Regeneration", "The troll regains 10 Hit Points at the start of each of its turns. If it takes Acid or Fire damage, this trait doesn't function at the start of its next turn. The troll dies only if it starts its turn with 0 Hit Points and doesn't regenerate.")],
    actions: [e("Multiattack", "The troll makes three Rend attacks."), atk({ name: "Rend", ability: "str", dice: "2d6", type: "Slashing" })] } ],
  // ------------------------------------------------------------------------------------------------ undead
  [ "zombie", U, { name: "Zombie", size: "Medium", type: "Undead", align: "Neutral Evil", ac: 8, hd: [3, 8], ab: A(13, 6, 16, 3, 6, 5), saves: ["wis"], immune: "Poison", condImmune: "Poisoned", speed: "20 ft.", senses: "Darkvision 60 ft.", lang: "Understands the languages it knew in life but can't speak", cr: "1/4",
    traits: [e("Undead Fortitude", "If damage reduces the zombie to 0 Hit Points, it makes a Constitution saving throw (DC 5 plus the damage taken) unless the damage is Radiant or a Critical Hit. On a success, it drops to 1 Hit Point instead.")],
    actions: [atk({ name: "Slam", ability: "str", dice: "1d8", type: "Bludgeoning" })] } ],
  [ "skeleton", U, { name: "Skeleton", size: "Medium", type: "Undead", align: "Lawful Evil", ac: 14, acNote: "armor scraps", hd: [2, 8], ab: A(10, 16, 15, 6, 8, 5), vuln: "Bludgeoning", immune: "Poison", condImmune: "Exhaustion, Poisoned", senses: "Darkvision 60 ft.", lang: "Understands the languages it knew in life but can't speak", cr: "1/4",
    actions: [atk({ name: "Shortsword", ability: "dex", dice: "1d6", type: "Piercing" }), atk({ name: "Shortbow", kind: "ranged", ability: "dex", dice: "1d6", type: "Piercing", range: "80/320" })] } ],
  [ "ghoul", U, { name: "Ghoul", size: "Medium", type: "Undead", align: "Chaotic Evil", ac: 12, hd: [5, 8], ab: A(13, 15, 10, 7, 10, 6), immune: "Poison", condImmune: "Charmed, Exhaustion, Poisoned", senses: "Darkvision 60 ft.", lang: "Common", cr: "1",
    actions: [atk({ name: "Bite", ability: "dex", dice: "2d6", type: "Piercing" }), atk({ name: "Claw", ability: "dex", dice: "2d4", type: "Slashing", extra: "The target must succeed on a DC 10 Constitution saving throw or have the Paralyzed condition until the end of its next turn." })] } ],
  // ------------------------------------------------------------------------------------------------ sci-fi (original)
  [ "security-drone", S, { name: "Security Drone", size: "Small", type: "Construct", align: "Unaligned", ac: 14, acNote: "alloy plating", hd: [5, 6], ab: A(8, 16, 12, 6, 14, 4), immune: "Poison, Psychic", condImmune: "Charmed, Exhaustion, Frightened, Paralyzed, Poisoned", speed: "Fly 40 ft. (hover)", senses: "Darkvision 60 ft.", lang: "Understands Common and Galactic but can't speak", cr: "1/2",
    traits: [e("Overload", "When the drone is reduced to 0 Hit Points, it explodes. Each creature within 5 feet of it makes a DC 11 Dexterity saving throw, taking 7 (2d6) Fire damage on a failed save or half as much on a success.")],
    actions: [atk({ name: "Shock Probe", ability: "dex", dice: "1d6", type: "Lightning", extra: "The target has Disadvantage on its next attack roll before the end of its next turn." }), atk({ name: "Pulse Pistol", kind: "ranged", ability: "dex", dice: "1d6", type: "Fire", range: "60/180" })] } ],
  [ "trooper", S, { name: "Mercenary Trooper", size: "Medium", type: "Humanoid", tags: "Any", align: "Any Non-Good", ac: 16, acNote: "combat armor", hd: [4, 8], ab: A(13, 14, 12, 10, 11, 9), skills: "Athletics +3, Perception +2", gear: "Pulse rifle, vibro-knife, frag grenade", lang: "Common, Galactic", cr: "1/2",
    actions: [e("Multiattack", "The trooper makes two Pulse Rifle attacks."), atk({ name: "Pulse Rifle", kind: "ranged", ability: "dex", dice: "1d8", type: "Fire", range: "100/300" }), atk({ name: "Vibro-Knife", ability: "str", dice: "1d4", type: "Slashing" })],
    bonus: [e("Frag Grenade (1/Day)", "Ranged, range 30 ft. Each creature in a 10-foot-radius Sphere makes a DC 12 Dexterity saving throw, taking 10 (3d6) Piercing damage on a failed save or half as much on a success.")] } ],
  [ "hacker", S, { name: "Slicer", size: "Medium", type: "Humanoid", tags: "Any", align: "Any", ac: 12, acNote: "light weave", hd: [5, 8], ab: A(8, 14, 12, 16, 12, 12), skills: "Investigation +5, Sleight of Hand +4", gear: "Deck, stun pistol", lang: "Common, Galactic, Machine Code", cr: "1",
    actions: [atk({ name: "Stun Pistol", kind: "ranged", ability: "dex", dice: "1d6", type: "Lightning", range: "40/120" }), e("Hack (Recharge 5–6)", "Intelligence Saving Throw: DC 13, one creature within 60 feet that wears or carries electronics. Failure: 14 (4d6) Psychic damage, and the target has the Incapacitated condition until the end of its next turn. Success: Half damage only.")],
    bonus: [e("Cunning Action", "The slicer takes the Dash, Disengage, or Hide action.")] } ],
  [ "alien-stalker", S, { name: "Alien Stalker", size: "Large", type: "Monstrosity", align: "Unaligned", ac: 14, acNote: "natural armor", hd: [9, 10], ab: A(17, 17, 14, 5, 14, 6), skills: "Perception +6, Stealth +7", speed: "50 ft., Climb 30 ft.", senses: "Darkvision 60 ft.", cr: "3",
    traits: [e("Chameleon Hide", "The stalker has Advantage on Dexterity (Stealth) checks, and it can take the Hide action as a Bonus Action even when only lightly obscured."), e("Pounce", "If the stalker moves at least 20 feet in a straight line toward a creature and hits it with a Claw attack on the same turn, the target must succeed on a DC 13 Strength saving throw or have the Prone condition. If it does, the stalker can make one Bite attack against it as a Bonus Action.")],
    actions: [e("Multiattack", "The stalker makes one Claw attack and one Bite attack."), atk({ name: "Claw", ability: "str", dice: "2d6", type: "Slashing" }), atk({ name: "Bite", ability: "str", dice: "1d10", type: "Piercing" })] } ],
  [ "heavy-turret", S, { name: "Heavy Turret", size: "Large", type: "Construct", align: "Unaligned", ac: 17, acNote: "armor plating", hd: [6, 10], ab: A(10, 14, 15, 3, 10, 1), immune: "Poison, Psychic", condImmune: "Charmed, Exhaustion, Frightened, Paralyzed, Poisoned", speed: "0 ft.", senses: "Blindsight 60 ft.", lang: "None", cr: "2",
    actions: [e("Multiattack", "The turret makes two Auto-Cannon attacks."), atk({ name: "Auto-Cannon", kind: "ranged", ability: "dex", dice: "2d6", type: "Piercing", range: "120/360" })] } ],
  [ "cyborg-operative", S, { name: "Cyborg Operative", size: "Medium", type: "Humanoid", tags: "Cyborg", align: "Any", ac: 16, acNote: "subdermal plating", hd: [10, 8], ab: A(17, 16, 18, 12, 13, 10), saves: ["str", "dex"], skills: "Athletics +6, Perception +4, Stealth +6", gear: "Mono-blade, arm cannon", lang: "Common, Galactic", cr: "5",
    traits: [e("Servo Reflexes", "The operative has Advantage on Initiative rolls and can't be surprised while it isn't Incapacitated.")],
    actions: [e("Multiattack", "The operative makes three Mono-Blade attacks, or two Mono-Blade attacks and one Arm Cannon attack."), atk({ name: "Mono-Blade", ability: "str", dice: "2d6", type: "Slashing" }), atk({ name: "Arm Cannon", kind: "ranged", ability: "dex", dice: "2d8", type: "Fire", range: "60/180" })],
    bonus: [e("Overclock (Recharge 5–6)", "The operative takes the Dash action and makes one Mono-Blade attack.")] } ],
  [ "android-infiltrator", S, { name: "Android Infiltrator", size: "Medium", type: "Construct", align: "Any", ac: 16, acNote: "synthetic skin over plating", hd: [12, 8], ab: A(12, 18, 14, 14, 12, 14), saves: ["dex", "int"], skills: "Deception +5, Stealth +7", immune: "Poison", condImmune: "Exhaustion, Poisoned", senses: "Darkvision 60 ft.", lang: "Common, Galactic", cr: "4",
    traits: [e("Mimic Form", "As a Bonus Action, the android changes its appearance to that of a Medium humanoid it has studied for at least 1 minute. It reverts when it drops to 0 Hit Points. A creature can see through it with a DC 15 Intelligence (Investigation) check."), e("Sneak Attack (1/Turn)", "The android deals an extra 10 (3d6) damage when it hits with an attack roll and has Advantage on the roll.")],
    actions: [e("Multiattack", "The android makes two Mono-Knife attacks."), atk({ name: "Mono-Knife", ability: "dex", dice: "1d6", type: "Slashing" })] } ],
  [ "sentry-mech", S, { name: "Sentry Mech", size: "Huge", type: "Construct", align: "Unaligned", ac: 18, acNote: "armor plating", hd: [14, 12], ab: A(22, 9, 15, 6, 10, 5), immune: "Poison, Psychic", condImmune: "Charmed, Exhaustion, Frightened, Paralyzed, Poisoned", speed: "40 ft.", senses: "Darkvision 120 ft.", lang: "Understands Common and Galactic but can't speak", cr: "8",
    traits: [e("Siege Frame", "The mech deals double damage to objects and structures.")],
    actions: [e("Multiattack", "The mech makes two Piston Fist attacks."), atk({ name: "Piston Fist", ability: "str", dice: "4d8", type: "Bludgeoning", reach: "10" }), e("Plasma Cannon (Recharge 5–6)", "Dexterity Saving Throw: DC 15, each creature in a 60-foot-long, 5-foot-wide Line. Failure: 45 (10d8) Fire damage. Success: Half damage.")] } ],
];

const PRESETS = DEFS.map(([id, group, d]) => build(id, group, d));
const GROUPS = [H, B, M, U, S];
const preset = (id) => PRESETS.find((p) => p.id === id) || null;
/** A fresh copy of a preset's stat block (the caller may rename it). */
const presetData = (id) => { const p = preset(id); return p ? JSON.parse(JSON.stringify(p.data)) : null; };
/** One line for a list: "Medium Humanoid (Any) · CR 1/8". */
const blurb = (p) => SB.subtitle(p.data).replace(/,\s*[^,]*$/, "") + " · CR " + p.data.cr;

/** The attribution CC-BY 4.0 asks for (SRD 5.2 wording; the 5.1 creatures are covered by the same licence). */
const ATTRIBUTION = "Humanoid, beast, monster and undead presets include material from the System Reference Document 5.2 (“SRD 5.2”) by Wizards of the Coast LLC, available at https://www.dndbeyond.com/srd, licensed under the Creative Commons Attribution 4.0 International License (https://creativecommons.org/licenses/by/4.0/legalcode). Sci-fi presets are original.";
const SRD_NAMES = PRESETS.filter((p) => p.source === "srd").map((p) => p.data.name);

module.exports = { PRESETS, GROUPS, preset, presetData, blurb, ATTRIBUTION, SRD_NAMES };
