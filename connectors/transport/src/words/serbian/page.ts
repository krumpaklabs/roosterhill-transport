import type { Words } from "@roosterhill/connector/words";

/** The page, its map and windows */
export const page = {
  // load.ts
  "Your stop": "Tvoja stanica",
  // look/actions.ts
  "Look at the departures again.": "Pogledaj polaske ponovo.",
  "Add a destination first.": "Prvo dodaj odredište.",
  "The journey planner can't be reached right now.": "Planer putovanja trenutno nije dostupan.",
  "Choose a country from the list.": "Izaberi zemlju sa spiska.",
  "That isn't something to be told of.": "Za to nema obaveštenja.",
  // look/bits.ts
  "Where I am": "Moja lokacija",
  Cancel: "Otkaži",
  "Back to More": "Nazad na Više",
  "Track {track}": "Kolosek {track}",
  "Platform {track}": "Peron {track}",
  Direct: "Direktno",
  "{n} changes": { one: "{n} presedanje", few: "{n} presedanja", other: "{n} presedanja" },
  "{n} stops": { one: "{n} stanica", few: "{n} stanice", other: "{n} stanica" },
  // look/doing.ts
  "Search for the stop again.": "Potraži stanicu ponovo.",
  "Stop or station": "Stanica ili stajalište",
  // look/fields.ts
  "Choose a time.": "Izaberi vreme.",
  "The time there can't be looked up right now. Try again in a moment.":
    "Tamošnje vreme trenutno ne može da se proveri. Pokušaj ponovo za koji trenutak.",
  "{label} is empty.": "{label}: polje je prazno.",
  "{label} is too long.": "{label}: tekst je predugačak.",
  // look/glance.ts
  "To {end}, there at {clock}": "Do: {end}, dolazak u {clock}",
  "Continue the journey": "Nastavi putovanje",
  "{n} destinations": { one: "{n} odredište", few: "{n} odredišta", other: "{n} odredišta" },
  // look/home.ts
  "There at {clock}": "Dolazak u {clock}",
  "on foot": "peške",
  "Leave {leave}": "Polazak {leave}",
  "Leave at {clock} {leave}": "Polazak {leave} u {clock}",
  Continue: "Nastavi",
  Open: "Otvori",
  "for your train": "na voz",
  "for your metro": "na metro",
  "for your tram": "na tramvaj",
  "for your ferry": "na trajekt",
  "for your bus": "na autobus",
  // look/main-page.ts
  "No live times now. These are from the timetable.":
    "Trenutno nema podataka uživo. Ovo je prema redu vožnje.",
  "No new times now. These are from {clock}.": "Trenutno nema novih polazaka. Ovi su od {clock}.",
  Departure: "Polazak",
  "No times right now. Try again in a moment.":
    "Trenutno nema vremena polaska. Pokušaj ponovo za koji trenutak.",
  Disruptions: "Smetnje",
  "On the way to your destinations": "Na putu do sačuvanih odredišta",
  "Close to you": "U blizini",
  "Stops you can walk to": "Stanice do kojih se stiže peške",
  "Set up": "Podešavanje",
  Country: "Zemlja",
  "Not chosen": "Nije izabrano",
  "How you travel": "Način putovanja",
  "A journey you follow": "Putovanje koje se prati",
  "What to be told on the way": "O čemu stižu obaveštenja usput",
  "Data: ": "Podaci: ",
  "Map: {source}.": "Mapa: {source}.",
  Transport: "Prevoz",
  // stations/lines.ts
  Metro: "Metro",
  Tram: "Tramvaj",
  Trolleybus: "Trolejbus",
  Coach: "Međugradski autobus",
  Other: "Drugo",
  Ride: "Vožnja",
  // stations/station.ts
  Track: "Kolosek",
  "Next stop {stop}": "Sledeća stanica {stop}",
  Platform: "Peron",
  "To {headsign}": "Do: {headsign}",
  Departures: "Polasci",
} as const satisfies Words;
