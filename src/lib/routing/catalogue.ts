import type { Category } from "@/lib/domain";

export type Authority = {
  id: string;
  name: string;
  city: string;
  state: string;
  category: Category;
  scope: string;
  limitations: string;
  source: string;
  coverageSource?: string;
  features?: readonly string[];
  districts?: readonly string[];
};

export const verifiedOn = "2026-11-29";

export const authorities: readonly Authority[] = [
  {
    id: "blr-bwssb", name: "Bangalore Water Supply and Sewerage Board", city: "Bengaluru", state: "Karnataka",
    category: "Water supply", scope: "BWSSB drinking-water network and connections",
    limitations: "Confirm the pipe or connection is on the board network. Private lines, borewells and other networks require review.",
    source: "https://mybwssb.org/content/about-bwssb-0",
  },
  {
    id: "blr-bescom", name: "Bangalore Electricity Supply Company Limited", city: "Bengaluru", state: "Karnataka",
    category: "Electricity", scope: "BESCOM licensed electricity distribution and service connections",
    limitations: "Verify the service distributor and asset. Municipal streetlights, transmission assets and private wiring require review.",
    source: "https://kla.kar.nic.in/council/house/Paperlaid/146/69.pdf",
  },
  {
    id: "blr-bmtc", name: "Bangalore Metropolitan Transport Corporation", city: "Bengaluru", state: "Karnataka",
    category: "Public transport", scope: "BMTC-operated bus services",
    limitations: "Verify the operator and the asset. Stationary bus-stop structures, intercity buses and other operators require review.",
    source: "https://saiindia.gov.in/webroot/uploads/download_audit_report/2024/BMTC-CAG-Report-English-0675eb03cefc943.49495445.pdf",
  },
  {
    id: "blr-bmrcl", name: "Bangalore Metro Rail Corporation Limited", city: "Bengaluru", state: "Karnataka",
    category: "Metro", scope: "Namma Metro facilities at selected Jayanagar and Indiranagar stations",
    limitations: "A verified station feature is required for a proposal. Adjacent streets and facilities require ownership checks.",
    source: "https://english.bmrc.co.in/pd/StandeesRatecard2025.pdf",
    coverageSource: "https://english.bmrc.co.in/schematic-route-map/",
    features: ["Jayanagar Metro Station", "Jayanagar Metro", "Indiranagar Metro Station", "Indiranagar Metro"],
    districts: ["Bengaluru Urban", "Bangalore Urban", "Bengaluru", "Bangalore"],
  },
  {
    id: "hyd-hmwssb", name: "Hyderabad Metropolitan Water Supply and Sewerage Board", city: "Hyderabad", state: "Telangana",
    category: "Water supply", scope: "HMWSSB drinking-water services in its notified service area",
    limitations: "Check the board's service or connection record. Do not infer network coverage from GHMC limits or a Hyderabad address.",
    source: "https://www.indiacode.nic.in/indiacode/handle/123456789/8475?view_type=browse",
    coverageSource: "https://www.telangana.gov.in/departments/municipal-administration-urban-development/",
  },
  {
    id: "hyd-ghmc", name: "Greater Hyderabad Municipal Corporation", city: "Hyderabad", state: "Telangana",
    category: "Sanitation", scope: "GHMC municipal solid-waste and public-cleaning services",
    limitations: "Confirm the current GHMC circle and service responsibility. Sewers, private premises and other municipalities require review.",
    source: "https://www.ghmc.gov.in/CitizenCharter/CitizenCharter-19.06.pdf",
    coverageSource: "https://www.ghmc.gov.in/",
  },
  {
    id: "hyd-metro-phase1", name: "L&T Metro Rail (Hyderabad) Limited", city: "Hyderabad", state: "Telangana",
    category: "Metro", scope: "Operating company for selected Phase I facilities at Ameerpet",
    limitations: "Confirm the station asset and check ownership or operational changes after the state acquisition. Other lines and nearby streets require review.",
    source: "https://www.ltmetro.in/contact-us",
    coverageSource: "https://hmrl.co.in/train-timings/",
    features: ["Ameerpet Metro Station", "Ameerpet Metro"],
    districts: ["Hyderabad", "Hyderabad District"],
  },
  {
    id: "mum-bmc", name: "Brihanmumbai Municipal Corporation — Hydraulic Engineer", city: "Mumbai", state: "Maharashtra",
    category: "Water supply", scope: "BMC municipal water-distribution infrastructure in Greater Mumbai",
    limitations: "Confirm BMC owns the main or connection. Private networks, sewers and neighbouring municipal corporations require review.",
    source: "https://www.mcgm.gov.in/irj/go/km/docs/documents/Contact%20Information%20for%20MCGM/About%20Us/Administrative%20Wing/water.html",
  },
  {
    id: "mum-bmc-roads", name: "Brihanmumbai Municipal Corporation — Roads Department", city: "Mumbai", state: "Maharashtra",
    category: "Roads", scope: "Municipal roads maintained by BMC",
    limitations: "Verify handover and ownership. Highways and roads controlled by PWD, Railways, MMRDA, MHADA or the port require review.",
    source: "https://www.mcgm.gov.in/irj/go/km/docs/documents/HomePage%20Data/FAQ/SANKALAN%20FAQ%20-ENGLISH%20COPY-%20MCGM%20MUMBAI.pdf",
  },
  {
    id: "mum-best", name: "Brihanmumbai Electric Supply and Transport Undertaking", city: "Mumbai", state: "Maharashtra",
    category: "Public transport", scope: "BEST-operated bus services",
    limitations: "Check the bus operator and asset. Other operators, station assets and bus-stop structures require review.",
    source: "https://www.mcgm.gov.in/irj/go/km/docs/documents/HomePage%20Data/Year%20Book%202015/English%20Year%20Book%202015%20%28PART%20II%29.pdf",
  },
  {
    id: "mum-mmmocl", name: "Maha Mumbai Metro Operation Corporation Limited", city: "Mumbai", state: "Maharashtra",
    category: "Metro", scope: "Selected Line 2A facilities at Andheri West and Lower Malad",
    limitations: "Check the named station and line. Other Metro lines, interchanges and adjacent assets may have different operators.",
    source: "https://mmrda.maharashtra.gov.in/en/division/mmmocl/overview",
    coverageSource: "https://mmrda.maharashtra.gov.in/en/transportmetroline2a/present-status",
    features: ["Andheri West Metro Station", "Lower Malad Metro Station", "Lower Malad Metro"],
    districts: ["Mumbai Suburban", "Mumbai Suburban District"],
  },
  {
    id: "del-djb", name: "Delhi Jal Board", city: "Delhi", state: "Delhi",
    category: "Water supply", scope: "DJB's own retail water-distribution network",
    limitations: "Confirm network ownership. Bulk supply to NDMC and Delhi Cantonment does not prove responsibility for retail faults in those areas.",
    source: "https://delhijalboard.delhi.gov.in/jalboard/about-us",
  },
  {
    id: "del-ndmc", name: "New Delhi Municipal Council — Water Supply", city: "Delhi", state: "Delhi",
    category: "Water supply", scope: "NDMC distribution within its own municipal area",
    limitations: "Confirm NDMC's connection or asset. Neither a New Delhi postal address nor a Delhi district name proves NDMC coverage.",
    source: "https://www.ndmc.gov.in/Departments/civil_water_supply.aspx",
  },
  {
    id: "del-pwd", name: "Public Works Department, Government of NCT of Delhi", city: "Delhi", state: "Delhi",
    category: "Roads", scope: "Road segments in the Delhi PWD road inventory",
    limitations: "Check the segment in the current inventory. Municipal, cantonment, national highway and private roads require ownership review.",
    source: "https://pwd.delhi.gov.in/pwd/roads-pwd",
  },
  {
    id: "del-dmrc", name: "Delhi Metro Rail Corporation", city: "Delhi", state: "Delhi",
    category: "Metro", scope: "Selected DMRC facilities at Rajiv Chowk and Patel Chowk",
    limitations: "A verified station feature is required. Other NCR operators, railway stations and surrounding streets require ownership checks.",
    source: "https://backend.delhimetrorail.com/documents/5357/1_Policy_Document.pdf",
    coverageSource: "https://new.delhimetrorail.com/en/network_map",
    features: ["Rajiv Chowk Metro Station", "Rajiv Chowk Metro", "Patel Chowk Metro Station", "Patel Chowk Metro"],
    districts: ["New Delhi", "Central Delhi", "Central"],
  },
  {
    id: "che-cmwssb", name: "Chennai Metropolitan Water Supply and Sewerage Board", city: "Chennai", state: "Tamil Nadu",
    category: "Water supply", scope: "Chennai Metro Water network and drinking-water connections",
    limitations: "Confirm the service connection or network. Private systems and areas outside the service network require review.",
    source: "https://tnsfc.tn.gov.in/assets/pdf/reports/en/sixth/SixthStateFin-MainReport-TEXT-English.pdf",
    coverageSource: "https://chennai.nic.in/service/pay-your-metro-water-tax/",
  },
  {
    id: "che-gcc", name: "Greater Chennai Corporation — Storm Water Drain Department", city: "Chennai", state: "Tamil Nadu",
    category: "Drainage", scope: "Municipal storm-water drains within GCC jurisdiction",
    limitations: "Check ownership and that the asset is a storm-water drain. Sewage, state waterways and drains on other agencies' roads require review.",
    source: "https://www.chennaicorporation.gov.in/gcc/department/storm-water/",
  },
  {
    id: "che-gcc-lights", name: "Greater Chennai Corporation — Electrical Department", city: "Chennai", state: "Tamil Nadu",
    category: "Streetlights", scope: "Streetlights maintained by GCC in its municipal jurisdiction",
    limitations: "Check the municipal pole or lighting asset. Power distribution faults and lights on third-party or private assets require review.",
    source: "https://www.chennaicorporation.gov.in/gcc/department/electrical/",
  },
  {
    id: "che-cmrl", name: "Chennai Metro Rail Limited", city: "Chennai", state: "Tamil Nadu",
    category: "Metro", scope: "Selected operational Chennai Metro facilities at Alandur and Egmore",
    limitations: "Use the verified Metro station, excluding adjacent suburban rail or railway property and proposed stations.",
    source: "https://chennaimetrorail.org/wp-content/uploads/2026/11/Phase-I-II-Updated-Map_Name-change-28.07.2026.pdf",
    features: ["Alandur Metro Station", "Arignar Anna Alandur Metro", "Egmore Metro Station", "Egmore Metro"],
    districts: ["Chennai", "Chennai District"],
  },
  {
    id: "gnd-gmc", name: "Gandhinagar Municipal Corporation — Sanitation and Environment", city: "Gandhinagar", state: "Gujarat",
    category: "Sanitation", scope: "GMC municipal solid waste and cleaning within its jurisdiction",
    limitations: "Confirm the municipal ward and service. Do not extrapolate to all of Gandhinagar district, other local bodies or sewerage.",
    source: "https://gandhinagarmunicipal.com/solid-waste-management/",
  },
  {
    id: "gnd-gmrc", name: "Gujarat Metro Rail Corporation Limited", city: "Gandhinagar", state: "Gujarat",
    category: "Metro", scope: "Selected operational Phase II facilities at Infocity and Sector-1",
    limitations: "Check the station is operational, the asset belongs to GMRC and the location is within the applicable corridor.",
    source: "https://www.gujaratmetrorail.com/wp-content/uploads/2026/05/Annual-Report-for-FY-2024-2025.pdf",
    coverageSource: "https://www.gujaratmetrorail.com/ahmedabad/route-and-fares/",
    features: ["Infocity Metro Station", "Infocity Metro", "Sector 1 Metro Station", "Sector 1 Metro"],
    districts: ["Gandhinagar", "Gandhinagar District"],
  },
  {
    id: "blr-bswml", name: "Bengaluru Solid Waste Management Limited", city: "Bengaluru", state: "Karnataka",
    category: "Sanitation", scope: "Municipal solid-waste services documented by BSWML",
    limitations: "Verify the municipal service and local operating arrangement. Private waste and other local bodies need review.",
    source: "https://bbmp.gov.in/notifications/public%20notice%20dated%2022.08.2024.pdf",
  },
  {
    id: "hyd-tgsrtc", name: "Telangana State Road Transport Corporation", city: "Hyderabad", state: "Telangana",
    category: "Public transport", scope: "TGSRTC-operated bus services",
    limitations: "Verify the bus operator. Other operators, stop infrastructure and public roads need separate ownership checks.",
    source: "https://www.tgsrtc.telangana.gov.in/contact-us",
  },
  {
    id: "mum-bmc-drains", name: "Brihanmumbai Municipal Corporation — Storm Water Drains", city: "Mumbai", state: "Maharashtra",
    category: "Drainage", scope: "BMC storm-water assets in Greater Mumbai",
    limitations: "Check BMC maintenance responsibility. Sewers and third-party watercourses or road assets require separate review.",
    source: "https://portal.mcgm.gov.in/irj/go/km/docs/documents/HomePage%20Data/FAQ/SANKALAN%20FAQ%20-ENGLISH%20COPY-%20MCGM%20MUMBAI.pdf",
  },
  ...(["Electricity", "Streetlights"] as const).map((category) => ({
    id: category === "Electricity" ? "del-ndmc-electric" : "del-ndmc-lights",
    name: "New Delhi Municipal Council — Electrical Department", city: "Delhi", state: "Delhi",
    category, scope: category === "Electricity" ? "NDMC distribution within its licensed area" : "NDMC-managed public lighting",
    limitations: "Confirm the NDMC connection or maintained pole. A New Delhi postal address does not establish the service boundary.",
    source: "https://www.ndmc.gov.in/departments/electricity_i.aspx",
  })),
  {
    id: "del-dtc", name: "Delhi Transport Corporation", city: "Delhi", state: "Delhi",
    category: "Public transport", scope: "DTC-operated bus services",
    limitations: "Verify the operator. Other bus services and street-side infrastructure may be managed separately.",
    source: "https://dtc.delhi.gov.in/dtc/services-and-time-table",
  },
  {
    id: "che-gcc-road", name: "Greater Chennai Corporation — Roads", city: "Chennai", state: "Tamil Nadu",
    category: "Roads", scope: "GCC-maintained municipal roads",
    limitations: "Check the road segment and owning agency. State and national roads, and private premises, need separate review.",
    source: "https://www.chennaicorporation.gov.in/gcc/rules-and-procedure/road-maintenance/",
  },
  {
    id: "che-gcc-waste", name: "Greater Chennai Corporation — Solid Waste Management", city: "Chennai", state: "Tamil Nadu",
    category: "Sanitation", scope: "GCC municipal solid-waste services",
    limitations: "Confirm municipal coverage and who operates the service for the ward. Sewerage and private sites need review.",
    source: "https://www.chennaicorporation.gov.in/gcc/rules-and-procedure/solid-waste-management/",
  },
  {
    id: "gnd-gmc-citybus", name: "Gandhinagar Municipal Corporation — City Bus Service", city: "Gandhinagar", state: "Gujarat",
    category: "Public transport", scope: "City bus services listed by the municipal corporation",
    limitations: "Use the municipal schedule to verify the service. GSRTC, intercity operators and individual stop assets need separate review.",
    source: "https://gandhinagarmunicipal.com/buses-schedule-2/",
    coverageSource: "https://gscdlwebportal.gandhinagarsmartcity.in/BusTiming/ViewBusTiming",
  },
];
