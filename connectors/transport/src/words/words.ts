import { wordsOf } from "@roosterhill/connector/words";
import { answers } from "./serbian/answers";
import { follow } from "./serbian/follow";
import { page } from "./serbian/page";
import { plan } from "./serbian/plan";
import { saved } from "./serbian/saved";

/** What Transport says (docs/languages.md). */
export const { say, many } = wordsOf({ ...follow, ...answers, ...page, ...plan, ...saved });
