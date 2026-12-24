# Story plan: wingmen and dialog in Flight school (BUILT 2026-12-23)

**Approved by the owner and built, 2026-12-23** (Kestrel speaks, a man's voice). How it plays: HISTORY "Flight school story". Still to do: note 6 below.

Owner: "lets add wingmates to the first training mission, and write some dialog to get the story started and start adding some depth to player
character". Then, on this plan: "its ok, lets save it for now". Not approved in detail: ask before building.
Settled since (in the intro now): the nation is the **Caldan Republic**; Kestrel hoped for one of the new battle carriers and was posted to the old Halcyon, in a
quiet asteroid belt. Work that into the lines here: the disappointment is Kestrel's starting point, and the Cinderfall's arrival ends the quiet.

## Characters
- **Kestrel** (player): grew up on the ore haulers of the Thessaly run and joined up to get away from it. Asked for the Resolute three times; got posted
  straight back home.
- No used callsign / "last Kestrel" (owner, 2026-12-23: "forget the used callsign part").
- **Lark**: warm, talks too much. **Vane**: dry, guarded, has served in louder places. **Venn**: calm, knows quiet never lasts.
- Thread: everybody calls Thessaly quiet; Vane says you'll miss it; the Cinderfall ends it. Kestrel goes from "anywhere else" to "how soon can I fly?".

## Script, second draft ((*) = Venn's existing recorded lines, unchanged)
**Launch** (~19 s)
- Venn: Good morning, Kestrel. I hear you asked for a battle carrier.
- Kestrel: I asked for the Resolute. Three times.
- Lark: Everybody asks for the Resolute! I'm Lark, on your left. That's Vane, on your right.
- Vane: And you got the Halcyon. She's older than all of us put together.
- Venn (*): Welcome to flight school, Kestrel. {move} to fly. Head for the blue marker.

**To marker 2, turning**
- Venn (*): Good. The next marker is behind you. {aim} to bring the nose round.
- Lark: The Halcyon's not so bad! The coffee is terrible, but the gravity works. Mostly!

**To marker 3, boosting**
- Venn (*): A long leg now. Hold {boost} to burn most of the way.
- Lark: Race you there, Kestrel! Loser cleans the launch deck!
- Vane: Nobody has ever cleaned that launch deck.

**Dodging**
- Venn (*): {dodge} throws you sideways out of trouble. It costs a little boost fuel. Dodge twice.
- Vane, after the second: Roll toward me again and I'm sending you the bill for the paint.

**To marker 4**: no chat, Venn's line is long
- Venn (*): Your ship keeps its momentum. {brake} and the retro thrusters brake you. Fly to the marker and come to a stop inside it.

**Stopped on marker 4** (~17 s, the heart of it)
- Lark: Nice stop! That's the ore lane out there. Quietest run in the Republic!
- Kestrel: My family flies those haulers. I joined up to see anywhere else.
- Vane: I've seen anywhere else. You'll miss the quiet.
- Venn: Quiet never lasts, Kestrel. That's why you're here.
- Venn (changed, needs recording): Last one: land on the Halcyon. Fly over her runway and come to a stop on it. That is where you repair and rearm in a fight.

**Landed** (~25 s)
- Venn (*): Clean landing. That is flight school done, Kestrel.
- Vane: Not bad at all, for a hauler kid.
- Halcyon Control: All pilots, the Reach destroyer Cinderfall has crossed the border. She is heading for the ore lane.
- Lark: So much for the quietest run in the Republic!
- Kestrel: My family is out on that lane. How soon can I fly?
- Venn: As soon as you can shoot. Live fire is next.

## Build notes
1. Lark and Vane start on your wing, in formation. Tested: they can't keep up with a player flat out (566 m/s against their 340 cruise) and trail
   1-3 km behind. Let wingmen in formation match the leader's speed (every mission), then rerun `npm run balance`.
2. Legs last 7-14 s flat out and Venn's lines fill 4-9 s, so at most one quip a leg (two on the long boost leg); real talk only at launch, stopped on marker 4, and on landing.
3. Never make the pilot wait: chat left over when the next step starts is dropped, so it can't talk over an instruction.
   At launch and on marker 4 the next marker and the control hint show at once; flying off cuts the chat and brings Venn's teaching line straight away. After
   landing the debrief must be skippable while they talk. The radio holds only 2 waiting lines (`RADIO.queue`), so space scenes out with `say` delays.
4. Record the new lines (CLAUDE.md "Voice lines"). Lark and Vane are acted now (Chatterbox, ~10-15 min per 30 lines; owner wanted more emotion: Lark
   excitable, Vane dry); very short lines don't hold their voice, so give them a few words more. Tests: the chat fits its step; the wingmen stay close.
5. Since the draft: wingmen go round the player (`CLEAR`, 90 m in formation) and the phone stick holds a set speed, so recheck how far they trail.
6. Afterwards, a few lines each in Live fire and Capital ships to carry it on.

# Live fire (BUILT 2026-12-24)

**Approved by the owner and built.** The wingmen hold formation in the dogfight (owner); how it plays: HISTORY "Live fire story". Still to do: lines for the Oriel in Ore Lane.

Second draft. Owner on the first: "How do we stop a destroyer? (no context?). also right click is only desktop and mobile currently has the aim ahead circle disabled". So Venn's three teaching
lines are rewritten per device (whole phrases through `ui/prompts.ts`) and re-recorded; only the win line (*) is kept. Idea: the Cinderfall is on her way, so this is taught in a hurry. Lark and Vane watch from the launch deck, then launch to join you.

**Launch** (~12 s)
- Venn: You wanted to fly, Kestrel. Now show me you can shoot.
- Kestrel: How long until that destroyer reaches the ore lane? My family is out there.
- Venn: Long enough to teach you this once. Not twice.
- Venn, desktop and controller: Three drones ahead. Bolts take time to arrive, so aim at the small circle ahead of a moving target. Left click (R2) to shoot.
- Venn, phone: Three drones ahead. Point the stick at one and your nose lines up the shot. When its bracket turns white, hold Guns.

**First drone down**
- Lark: That's one! We're watching from the launch deck. Vane's pretending not to care!
- Vane: I'm not pretending.

**Heavy drone**
- Venn, desktop and controller: Heavy drone, further out and tougher. Missiles: keep it ahead of you until you see Locked, then hold right click (R1).
- Venn, phone: Heavy drone, further out and tougher. Tap Missile, then keep the drone ahead of you. It launches by itself once it locks.
- Vane: Give it time to lock. I've flown with people who didn't.

**Forming up** (NEW step: a marker ~4 km off where Lark and Vane join you; ~18 s, the heart of it)
- Venn: Good kill. Lark and Vane are launching. Join them at the marker.
- Vane: Which hauler is your family's?
- Kestrel: The Oriel. My mother's ship. She has never missed a run.
- Lark: Then she won't miss this one! We'll be right there with you!
- Vane: I flew escort on the border once. We lost the convoy. I'm not losing another.

**Dogfight** (no chat: Venn's line is long; under half hull the wing comes in: Lark's recorded "We've got your back, Kestrel!")
- Venn, desktop: These two shoot back. Keep your guns on them and slide out of their fire with A and D. Lark and Vane are with you: press C to send them after your target. If a missile comes at you, press X to drop flares.
- Venn, phone: These two shoot back. When they fire at you, tap Dodge to jump clear. Lark and Vane are with you: tap Wing, then Attack my target. If a missile comes at you, your flares drop by themselves.
- Venn, controller: as desktop, with "with the left stick", L3 and Square.

**Won** (~24 s, fire skips it)
- Venn (*): Both down. Good shooting. That is live fire done.
- Lark: Did you see that, Vane? I said Kestrel could shoot!
- Vane: You said it after the fight.
- Halcyon Control: All pilots, the destroyer Cinderfall has parked across the ore lane. Her beam cannon can cut a hauler in half.
- Lark: And there are three haulers due through there!
- Kestrel: The Oriel is one of them. Can fighters even stop a ship that size?
- Venn: Yes, if you take her apart, piece by piece. We have an old destroyer out here to practise on. That's next.

Notes: Hauler Oriel is already in Ore Lane (last of the three, a woman's voice). If she's Kestrel's mother, Ore Lane needs a line or two of its own: one from her, and one if she is lost.
Capital ships has the same trouble on phones: "Tapping a part cycles through her parts". Fix it with that script.
