// The story so far: the intro shown before the first mission (and from the menu). Narrated, not over the
// radio. Lines are recorded like the radio lines (tests/voice.test.ts lists them for scripts/voice.py).
export const NARRATOR = 'Narrator';

export const INTRO: { title: string; text: string }[] = [
  { title: 'The driftlines', text: 'Between the stars run the driftlines: currents in space that a ship can ride from one system to the next. Only a jump gate can open one.' },
  { title: 'Thessaly', text: 'Every gate burns driftstone. The richest seam ever found lies in the rings of Thessaly, a blue ice giant at the edge of the Compact.' },
  { title: 'The Ashen Reach', text: 'Three years ago the gates of the Ashen Reach went dark, one after another, and their worlds were cut off. Since then they have taken driftstone wherever they can find it. Now they have come for Thessaly.' },
  { title: 'The Halcyon', text: 'The Compact has one carrier on this frontier: the Halcyon. An old ship, a squadron short of pilots, and too many convoys to protect.' },
  { title: 'Kestrel', text: 'You are Kestrel, fresh from the academy. Lark and Vane will fly on your wing. Instructor Venn has a few days to make you ready. The Reach will not wait that long.' },
  { title: 'One more thing', text: "And deep in Thessaly's rings, something has started to answer the gates." },
];
