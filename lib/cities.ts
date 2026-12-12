export const cities = ["Los Angeles", "Irvine", "Santa Ana", "Anaheim"] as const;
export type City = (typeof cities)[number];
export const desks = {
  "Los Angeles": {
    domain: "lacity.gov",
    name: "MyLA311",
    url: "https://lacity.gov/myla311",
  },
  Irvine: {
    domain: "cityofirvine.gov",
    name: "Irvine service requests",
    url: "https://www.cityofirvine.gov/public-works-sustainability-department/how-can-we-help",
  },
  "Santa Ana": {
    domain: "santa-ana.gov",
    name: "Santa Ana issue reporting",
    url: "https://santa-ana.gov/report-issue/",
  },
  Anaheim: {
    domain: "anaheim.net",
    name: "Anaheim Anytime",
    url: "https://www.anaheim.net/2128/Anaheim-Anytime",
  },
};
// Email desks a city publishes itself. A city without one is never emailed.
export const inboxes: Partial<Record<City, { email: string; source: string }>> = {
  "Los Angeles": {
    email: "311@lacity.org",
    source: "https://lacity.gov/myla311/myla311-frequently-asked-questions",
  },
};
// How long the city itself says a fix takes. A problem with no published goal
// is measured against DEFAULT_GOAL_DAYS, and the screen says so.
export const goals: Partial<Record<City, Partial<Record<Issue, { days: number; says: string; source: string }>>>> = {
  "Los Angeles": {
    Pothole: { days: 1, says: "within the next business day", source: "https://www.streetsla.lacity.org/how-do-we-fix-potholes" },
    Graffiti: { days: 7, says: "within a week", source: "https://laocb.org/programs/graffiti-abatement/" },
  },
};
export const DEFAULT_GOAL_DAYS = 7;
export const goal = (city: string, kind: string) => goals[city as City]?.[kind as Issue];
/** Green: within the goal. Yellow: more than half of it used. Red: past it. */
export function standing(openDays: number, goalDays: number): "green" | "yellow" | "red" {
  return openDays > goalDays ? "red" : openDays > goalDays / 2 ? "yellow" : "green";
}
export const kinds = [
  "Pothole",
  "Graffiti",
  "Illegal dumping",
  "Broken sidewalk",
  "Streetlight",
  "Other",
] as const;
export type Issue = (typeof kinds)[number];
export type Report = {
  city: City;
  kind: Issue;
  location: string;
  description: string;
  image: string;
  id: string;
  reference: string;
  source?: string;
  guidance?: string;
};
export function reportText(r: Report) {
  return [
    r.kind + " in " + r.city + ", CA",
    "Location: " + r.location,
    r.description,
    "Please inspect this location and let me know the service request number.",
  ].join("\n");
}

type Destination = {
  name: string;
  url: string;
  source?: string;
  instructions?: string;
  phone?: string;
  office?: string;
};

// Only use published intake links. Model output cannot set the destination URL.
export function destination(city: City, kind: Issue): Destination {
  if (city === "Santa Ana" && kind === "Graffiti") {
    return {
      name: "Santa Ana graffiti removal",
      url: "https://santaana.civitaapp.com/Report/issue?id=557B9EC9-328F-453C-9AC7-CC3E280C75A0&type=279&disclaimer=true",
      source: "https://santa-ana.gov/graffiti-program/",
      instructions: "Use the removal form for public sidewalks and walls facing the public right of way. For private property, call Code Enforcement.",
      office: "Code Enforcement",
      phone: "714-667-2780",
    };
  }
  if (city === "Santa Ana" && (kind === "Pothole" || kind === "Broken sidewalk")) {
    return {
      ...desks[city],
      source: "https://santa-ana.gov/street-and-sidewalk-repairs/",
      instructions: "You can also report street or sidewalk damage by phone.",
      office: "Public Works",
      phone: "714-647-3380",
    };
  }
  if (city === "Irvine" && kind === "Streetlight") {
    return {
      name: "Southern California Edison",
      url: "https://www.sce.com/outage-center/report-street-light-outage",
      source: desks.Irvine.url,
      instructions: "Irvine directs streetlight problems to Southern California Edison.",
      office: "Southern California Edison",
      phone: "800-611-1911",
    };
  }
  return desks[city];
}
