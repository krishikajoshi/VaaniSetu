import type { Category } from "@/lib/domain";
import type { LocationRecord } from "@/lib/location/model";
import { cityKey, normalizedName, stateKey } from "@/lib/location/names";
import type { Findings } from "@/lib/verify/model";
import { authorities } from "./catalogue";

export type LocationProof = { source: "Geoapify"; feature: string; type: string };
export type RouteFlag = "institution" | "jurisdiction" | "address" | "asset" | "gps" | "photo" | "vision" | "clarify" | "citizen";
export type Direction = { proposed: string | null; options: string[]; flags: RouteFlag[] };
export type RouteRequest = { choice: string; reason: string };

export function evidenceFlags(findings: Findings | null, evidenceRequired = true): RouteFlag[] {
  if (!findings) return evidenceRequired ? ["photo"] : [];
  const result: RouteFlag[] = [];
  if (findings.exactDuplicate || findings.visuallySimilar || findings.photoLocation === "possible_mismatch") result.push("photo");
  const vision = findings.assessment;
  if (findings.vision === "pending" || findings.vision === "unavailable" || (vision &&
    (vision.relevance !== "related" || vision.categoryMatch !== "consistent" ||
     vision.watermark === "possible_indicator" || vision.safety === "possible_hazard" ||
     [vision.manipulation, vision.generated, vision.reuse].includes("possible_indicators")))) result.push("vision");
  return result;
}

const bangalore = ["bengaluru urban", "bangalore urban", "bengaluru", "bangalore"];
const hyderabad = ["hyderabad", "hyderabad district"];
const mumbai = ["mumbai", "mumbai city", "mumbai suburban", "mumbai suburban district"];
const chennai = ["chennai", "chennai district"];
const delhi = ["new delhi", "central delhi", "central"];
const gandhinagar = ["gandhinagar", "gandhinagar district"];
const gcc = /\b(?:gcc|greater chennai corporation)\b/u;
const ndmc = /\b(?:ndmc|new delhi municipal council)\b/u;
const bmc = /\b(?:bmc|mcgm|brihanmumbai municipal corporation)\b/u;
const serviceScopes: Record<string, [RegExp, string[]]> = {
  "blr-bwssb": [/\bbwssb\b/u, bangalore],
  "blr-bescom": [/\bbescom\b/u, bangalore],
  "blr-bmtc": [/\bbmtc\b/u, bangalore],
  "blr-bswml": [/\b(?:bswml|bengaluru solid waste management limited)\b/u, bangalore],
  "hyd-hmwssb": [/\bhmwssb\b/u, hyderabad],
  "hyd-ghmc": [/\b(?:ghmc|greater hyderabad municipal corporation)\b/u, hyderabad],
  "hyd-tgsrtc": [/\b(?:tgsrtc|telangana state road transport corporation)\b/u, hyderabad],
  "mum-bmc": [bmc, mumbai], "mum-bmc-roads": [bmc, mumbai], "mum-bmc-drains": [bmc, mumbai],
  "mum-best": [/\b(?:best bus|best route|brihanmumbai electric supply and transport)\b/u, mumbai],
  "del-djb": [/\b(?:djb|delhi jal board)\b/u, delhi],
  "del-ndmc": [ndmc, delhi], "del-ndmc-electric": [ndmc, delhi], "del-ndmc-lights": [ndmc, delhi],
  "del-dtc": [/\b(?:dtc|delhi transport corporation)\b/u, delhi],
  "che-cmwssb": [/\b(?:cmwssb|chennai metro water)\b/u, chennai],
  "che-gcc": [gcc, chennai], "che-gcc-lights": [gcc, chennai], "che-gcc-road": [gcc, chennai], "che-gcc-waste": [gcc, chennai],
  "gnd-gmc": [/\bgandhinagar municipal corporation\b/u, gandhinagar],
  "gnd-gmc-citybus": [/\b(?:gandhinagar municipal corporation city bus|gandhinagar municipal city bus)\b/u, gandhinagar],
};

export function proposeRoute(place: LocationRecord, category: Category | null, proof: LocationProof | null, issues: readonly RouteFlag[], reported = ""): Direction {
  const eligible = authorities.filter((entry) => entry.category === category &&
    cityKey(entry.city) === cityKey(place.city) && stateKey(entry.state) === stateKey(place.state));
  const feature = proof && place.pin && ["amenity", "building"].includes(proof.type) ? normalizedName(proof.feature) : "";
  const district = normalizedName(place.district);
  const service = normalizedName(reported);
  const scoped = eligible.filter((entry) => {
    if (feature && entry.features?.some((name) => normalizedName(name) === feature) &&
      entry.districts?.some((name) => normalizedName(name) === district)) return true;
    const match = serviceScopes[entry.id];
    return Boolean(match && proof && place.pin && ["street", "amenity", "building"].includes(proof.type) &&
      match[1].includes(district) && match[0].test(service));
  });
  const flags = new Set(issues);
  if (!eligible.length) flags.add("jurisdiction");
  if (/\b(?:campus|college building|private property|hostel grounds)\b|క్యాంపస్|కాలేజీ భవనం|कॉलेज परिसर|ಕ್ಯಾಂಪಸ್/u.test(service + " " + normalizedName(place.address ?? ""))) flags.add("institution");
  if (!proof || !place.pin) flags.add("address");
  if (eligible.length && scoped.length !== 1) flags.add("asset");
  if (place.gps.status === "mismatch" || place.gps.status === "inaccurate") flags.add("gps");
  const proposed = flags.size === 0 && scoped.length === 1 ? scoped[0].id : null;
  return { proposed, options: eligible.map((entry) => entry.id), flags: [...flags] };
}

export const routingReasons: Record<RouteFlag, string> = {
  institution: "This may be college, institutional or private infrastructure. Confirm who owns the asset before routing.",
  jurisdiction: "No source-backed mapping for this category and jurisdiction.",
  address: "Address and pin have no matching precise geocoder receipt.",
  asset: "The owning department or service boundary still needs confirmation.",
  gps: "Device GPS disagrees with the pin or lacks sufficient accuracy.",
  photo: "Check for reused, similar, withdrawn or location-mismatched evidence.",
  vision: "Photo assessment is unresolved or produced an advisory flag.",
  clarify: "The complaint or location still needs clarification.",
  citizen: "A citizen requested an authority correction or chose another department.",
};
