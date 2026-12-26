import type { Words } from "../words";

/** Sharing, invitations, the AI without an answer, lights, and the card that asks first. */
export const shared = {
  // Sharing.
  "RoosterHill couldn't check who has a sign-in, so nobody was added. Try again.":
    "Provera pristupa nije uspela, pa niko nije dodat. Pokušaj ponovo.",
  "{emails} can't sign in to RoosterHill, so can't {what}. An Operator can invite them first.":
    "Bez pristupa: {emails}. Operater prvo treba da pošalje poziv.",
  "What {name} may do": "Šta sme: {name}",
  "Can change": "Sme da menja",
  "Can look": "Samo gleda",
  Leave: "Napusti",
  You: "Ti",
  Owner: "Vlasnik",
  Joined: "Učestvuje",
  "Take back": "Povuci",
  "Add someone on RoosterHill": "Dodaj nekoga sa RoosterHilla",
  "Their email": "Imejl te osobe",
  Invitations: "Pozivi",
  Decline: "Odbij",
  Join: "Pridruži se",
  "{who} invited you: {name}": "{who} te poziva: {name}",
  Answer: "Odgovori",
  "Invite {name}": "Pozovi: {name}",
  "That invitation isn't there any more.": "Taj poziv više ne važi.",
  // The AI without an answer.
  "This is switched off now.": "Ovo je sada isključeno.",
  "No answer came back": "Odgovor nije stigao",
  "What you filled in is still here.": "Sve popunjeno je i dalje tu.",
  Back: "Nazad",
  "Try again": "Pokušaj ponovo",
  "That was the last one for today": "To je bilo poslednje za danas",
  "You can make new ones tomorrow.": "Nova mogu od sutra.",
  "Not available until {date}": "Ponovo od {date}",
  // Picking together.
  Done: "Gotovo",
  In: "Tu je",
  Answering: "Odgovara",
  Ready: "Čeka",
  Left: "Više nije tu",
  "{voted} of {total}": "{voted} od {total}",
  // A button of a page.
  "That button isn't known.": "To dugme nije poznato.",
  // Restoring.
  "Something with that name is there now. Rename or delete it first, then restore this.":
    "Već postoji nešto sa tim imenom. Prvo to preimenuj ili obriši, pa vrati ovo.",
  "What this belongs to was deleted too. Restore that first.":
    "Obrisano je i ono čemu ovo pripada. Prvo vrati to.",
  "That can't be restored any more.": "To više ne može da se vrati.",
  // The card that asks first.
  "You can undo it for 7 days": "Može da se vrati u narednih 7 dana",
  "Allow, delete it": "Dozvoli, obriši",
  "No, keep it": "Ne, neka ostane",
  "{name} is deleted": "Obrisano: {name}",
  "{name} stays": "Ostaje: {name}",
  "Allow, delete {n}": "Dozvoli, obriši {n}",
  "They are deleted": "Sve je obrisano",
  "They stay": "Sve ostaje",
  // The colours of a light.
  "Candle white": "Bela kao sveća",
  "Warm white": "Topla bela",
  "Neutral white": "Neutralna bela",
  Daylight: "Dnevna svetlost",
  White: "Bela",
  Red: "Crvena",
  Orange: "Narandžasta",
  "Warm amber": "Topla ćilibarna",
  Yellow: "Žuta",
  Lime: "Limeta",
  Green: "Zelena",
  "Sea green": "Morski zelena",
  Turquoise: "Tirkizna",
  Blue: "Plava",
  Purple: "Ljubičasta",
  Pink: "Ružičasta",
  "Pale {colour}": "Bledo {colour}",
  "Anything others can see": "Sve što drugi mogu da vide",
  Delete: "Obriši",
  "Delete|what an assistant may": "Briše",
} as const satisfies Words;
