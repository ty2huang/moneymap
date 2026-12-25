import { inWords } from "@moneymap/client/lib/words";
import { WithTip } from "../ui/Tip";
import { Avatar } from "./Avatar";
import { firstName, peopleIn, useOthers } from "./useOthers";

const MOST_SHOWN = 4;

export function OthersHere() {
  const people = peopleIn(useOthers());
  if (!people.length) return null;
  const shown = people.slice(0, people.length > MOST_SHOWN ? MOST_SHOWN - 1 : MOST_SHOWN);
  const text = `${inWords(people.map(firstName))} ${people.length === 1 ? "is" : "are"} also here`;
  return (
    <WithTip className="others-here" label={text} tip={text}>
      {shown.map((person) => (
        <Avatar key={person.userId} person={person} size={28} />
      ))}
      {people.length > shown.length && (
        <span className="avatar avatar-joint" aria-hidden="true">
          +{people.length - shown.length}
        </span>
      )}
    </WithTip>
  );
}
