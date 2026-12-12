export const cities = ["Irvine", "Santa Ana", "Anaheim"] as const;
export type City = (typeof cities)[number];
export const desks = {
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
