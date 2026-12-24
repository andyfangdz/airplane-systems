/** What the finished cabin covers: closed footwells and rear wall, and the systems behind trim. Shapes are illustrative. */
import { concealBehindTrim } from "@/lib/cabin-trim";
import { CAT } from "./catalogue";

concealBehindTrim(CAT, ["CAPS activation cable", "Aft CAPS bulkhead fitting", "Turnbuckle", "Receiver-drier"]);
