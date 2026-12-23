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
