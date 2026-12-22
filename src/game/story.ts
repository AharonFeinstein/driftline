// The story so far: the intro shown before the first mission (and from the menu). Narrated, not over the
// radio. Lines are recorded like the radio lines (tests/voice.test.ts lists them for scripts/voice.py).
export const NARRATOR = 'Narrator';

export const INTRO: { title: string; text: string }[] = [
  { title: 'The driftlines', text: 'Between the stars run the driftlines: currents that carry a ship from one system to the next. We built the jump gates to open the way in.' },
  { title: 'Thessaly', text: 'Every gate burns driftstone, and the richest seam ever found lies in the rings of Thessaly. The planet belongs to your nation, the Compact.' },
  { title: 'The Ashen Reach', text: 'Across the border lies a rival nation, the Ashen Reach. Three years ago, after a border war, the Compact stopped selling it driftstone, and one by one its gates went dark. Now its fleet is spending its last fuel on raids, and it has come for Thessaly.' },
  { title: 'The Halcyon', text: 'One ship guards this frontier: the Halcyon, an old Compact carrier. She is short of pilots, and has too many convoys to protect.' },
  { title: 'Kestrel', text: "You are Kestrel, the newest fighter pilot aboard the Halcyon. Your wingmen, Lark and Vane, will fly beside you and follow your lead. Instructor Venn has a few days to make you ready, if the Reach gives you that long." },
  { title: 'One more thing', text: "And deep in Thessaly's rings, a giant driftstone crystal has begun to pulse. It seems to be sending a signal. But to where, or to whom, nobody knows." },
];
