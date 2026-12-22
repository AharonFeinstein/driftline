# Story plan: wingmen and dialog in Flight school (saved 2026-12-22, NOT built)

Owner: "lets add wingmates to the first training mission, and write some dialog to get the story started and start adding some depth to player
character". Then, on this plan: "its ok, lets save it for now". Not approved in detail: ask before building.
Settled since (in the intro now): the nation is the **Caldan Republic**; Kestrel hoped for one of the new battle carriers and was posted to the old Halcyon, in a
quiet asteroid belt. Work that into the lines here: the disappointment is Kestrel's starting point, and the Cinderfall's arrival ends the quiet.

## Characters
- **Kestrel** (player): grew up on the ore haulers that fly the Thessaly run, so Ore Lane is personal. Wears a used callsign: the last Kestrel was
  shot down by Vesk, which gives Vesk's Ore Lane line ("Let us see how you fly, Kestrel") a second meaning unchanged.
- **Lark**: warm, talks too much. **Vane**: dry, guarded, flew with the last Kestrel. **Venn**: cleared the last Kestrel too soon.

## Draft script (Venn's teaching lines stay)
- Launch, before marker 1. Venn: "Halcyon flight school. Class size: one. Good morning, Kestrel." Lark: "Lark, on your left. The quiet one on your
  right is Vane." Vane: "I'm not quiet. You just never stop."
- Boost. Lark: "Race you there!"
- After the two dodges. Vane: "Roll toward me again and I'm billing you for the paint."
- Flying to marker 4. Lark: "So where did they find you, Kestrel?" Kestrel: "Ore haulers. My family flies the Thessaly run."
- Stopped on marker 4. Vane: "This is where we lost the last Kestrel. Vesk, the Reach's ace." Kestrel: "Nobody told me the name was used."
  Vane: "Now somebody has." Venn: "I cleared that pilot after four days. You get every hour I can find."
- After landing. Vane: "Not bad, for a hauler." Halcyon Control: "All flights: the Reach destroyer Cinderfall has crossed the border, heading for
  the ore lane." Venn: "Then we're out of time. Live rounds next, Kestrel."

## Build notes
1. Lark and Vane start on your wing, in formation. Tested: they can't keep up with a player flat out (566 m/s against their 340 cruise) and trail
   1-3 km behind. Let wingmen in formation match the leader's speed (every mission), then rerun `npm run balance`.
2. Legs last 7-14 s flat out and Venn's lines fill 4-9 s, so at most one quip a leg; real talk only at launch, stopped on marker 4, and on landing.
3. Never make the pilot wait: chat left over when the next step starts is dropped, so it can't talk over an instruction.
4. Record the new lines (CLAUDE.md "Voice lines"). Tests: the chat fits its step; the wingmen stay close.
5. Afterwards, a few lines each in Live fire and Capital ships to carry it on.

## Questions for the owner
- Keep both the hauler family and the inherited callsign, or one of them?
- Does Kestrel speak out loud (a few short lines), and in a man's or a woman's voice? Or stay silent, with the others hinting?
