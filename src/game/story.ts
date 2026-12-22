// The story so far: the intro shown before the first mission (and from the menu). Narrated, not over the
// radio. Lines are recorded like the radio lines (tests/voice.test.ts lists them for scripts/voice.py).
export const NARRATOR = 'Narrator';

export const INTRO: { title: string; text: string }[] = [
  { title: 'The driftlines', text: 'Between the stars run the driftlines: currents that carry a ship from one system to the next. We built the jump gates to open the way in.' },
  { title: 'The Caldan Republic', text: 'Every gate burns driftstone. Your nation, the Caldan Republic, mines enough of it to light gates across two hundred star systems.' },
  { title: 'The Ashen Reach', text: 'Across the border lies a rival nation, the Ashen Reach. Three years ago, after a border war, the Republic stopped selling it driftstone, and one by one its gates went dark. Now its fleet is spending its last fuel on raids, and the whole border is burning.' },
  { title: 'Your posting', text: "The Republic's newest battle carriers hold the front line. Every new pilot hopes to be sent to one, and so did you. Instead, you got the Halcyon: an old carrier, guarding ore haulers in the asteroid belt around Thessaly. It is the quietest posting in the Republic." },
  { title: 'Kestrel', text: "You are Kestrel, the newest fighter pilot aboard the Halcyon. Your wingmen, Lark and Vane, will fly beside you and follow your lead. Instructor Venn will finish your training. Out here, there should be plenty of time." },
  { title: 'One more thing', text: "But deep in Thessaly's rings, a giant driftstone crystal has begun to pulse. It seems to be sending a signal. But to where, or to whom, nobody knows." },
];
