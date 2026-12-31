// What an expense looks like: a car for an Uber, a bed for the Airbnb. Guessed
// from its name alone, so every phone in a group shows the same one.

import type { IconName } from "../components/Icon";

export interface ExpenseKind {
  icon: IconName;
  /** What the button says, and what it's called if nobody types a name. */
  label: string;
  /** What someone might type instead. */
  hint: string;
}

/** The buttons under a group, most used first. */
export const QUICK_KINDS: ExpenseKind[] = [
  { icon: "car", label: "Ride", hint: "Uber to the airport" },
  { icon: "food", label: "Food", hint: "Tacos on 6th" },
  { icon: "bed", label: "Stay", hint: "Airbnb" },
  { icon: "cart", label: "Groceries", hint: "Snacks for the drive" },
  { icon: "beer", label: "Drinks", hint: "Round two" },
  { icon: "gas", label: "Gas", hint: "Filling up" },
  { icon: "ticket", label: "Tickets", hint: "The show" },
];

/** First match wins, so the surer ones come first: a "gas station snack" is gas,
 *  and "bar" on its own is drinks while a "barbecue" is food. */
const WORDS: [IconName, RegExp][] = [
  ["gas", /\b(gas|fuel|petrol|shell|chevron|exxon|buc-?ee'?s)\b/],
  ["plane", /\b(flights?|planes?|airfare|airlines?|delta|southwest)\b/],
  ["car", /\b(ride|rides|uber|ubers|lyft|lyfts|taxi|cab|parking|tolls?|rental car|car|bus|train|metro|scooters?)\b/],
  ["boat", /\b(boat|ferry|kayaks?|cruise|jet ?skis?|tubing)\b/],
  ["bed", /\b(stay|airbnb|vrbo|hotel|motel|hostel|cabin|room|lodge|campsite)\b/],
  ["house", /\b(rent|utilities|electric(ity)?|water bill|wi-?fi|internet|house|apartment|cleaning)\b/],
  ["cart", /\b(grocer(y|ies)|supermarket|h-?e-?b|walmart|target|costco|trader joe'?s|supplies)\b/],
  ["ticket", /\b(tickets?|show|concert|movies?|museum|game|entry|cover|passes|festival)\b/],
  ["gift", /\b(gifts?|presents?|flowers|birthday)\b/],
  ["coffee", /\b(coffees?|starbucks|cafe|café|latte)\b/],
  ["beer", /\b(drinks?|bar|beers?|wine|cocktails?|rounds?|shots|liquor|brewery|pub)\b/],
  ["food", /\b(food|meals?|breakfast|brunch|lunch|dinner|pizza|tacos?|burgers?|sushi|bbq|barbecue|snacks?|restaurant|ice cream|takeout|doordash|chipotle|whataburger)\b/],
];

export function expenseIcon(description: string): IconName {
  const text = description.toLowerCase();
  return WORDS.find(([, words]) => words.test(text))?.[0] ?? "receipt";
}
