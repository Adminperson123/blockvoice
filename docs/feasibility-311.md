# Feasibility: automated 311 filing across US cities

Checked 2026-12-12 with 12 web searches plus direct page reads. "Not confirmed" means I could not verify it. Bracketed numbers point to Sources.

## Summary

Fully automated filing by a third-party app works in only a small minority of big US cities. Of 18 cities sampled, two (San Francisco, Boston) have a documented, live Open311 write endpoint, and both require a city-approved write key. Three more (Chicago, Philadelphia, Washington DC) have Open311 history, but I could not confirm a working write path today. Most cities offer only their own app, a web form and a phone line, and some ban automated access in their terms. Only Houston prints a 311 email address. The realistic design is three tiers: API where a key is granted, email where an address is published, and a resident-sent message everywhere else. Open data allows status checks in several cities without the city's help.

## Cities

| City | Channel a third-party app could use | Case number back automatically | Src |
|---|---|---|---|
| New York | App, web, phone, text. Public API serves site content only. Write API not confirmed. | Residents get an SR Number. Third party: no. | 6, 7 |
| Los Angeles | MyLA311 app, web, phone. No developer API found. | Not confirmed | 8 |
| Chicago | Open311 docs exist but would not load. Write access not confirmed. | Not confirmed | 5 |
| Houston | Web portal, SeeClickFix-built app, phone, published email 311@houstontx.gov. | Portal has case lookup. By email: not confirmed. | 9 |
| Phoenix | myPHX311 portal and app, phone. No API mentioned. | Not confirmed | 10 |
| Philadelphia | Open311 discovery file answers, dated 2014. Live write not confirmed. | Not confirmed | 4 |
| San Antonio | Portal, app, phone. No email printed. No API mentioned. | Not confirmed | 11 |
| San Diego | Get It Done app and web. Terms forbid automated devices. No API. | Not confirmed | 12 |
| Dallas | Not confirmed (city page did not render). | Not confirmed | 15 |
| San Jose | Not confirmed (portal did not render). | Not confirmed | 16 |
| San Francisco | Open311 POST. Approved write key required. | Yes. Token, then permanent ID. | 2, 3 |
| Boston | Open311 POST. Approved write key required. | Yes. Token, then permanent ID. | 1 |
| Seattle | Find It, Fix It app. Not confirmed (page blocked). | Not confirmed | 17 |
| Washington DC | Web portal. Older XML Open311 endpoint in secondary sources, status not confirmed. | Portal gives a confirmation number. | 18, 19 |
| Denver | Not confirmed (pages returned 404). | Not confirmed | none |
| Irvine | Access Irvine, built on SeeClickFix (CivicPlus). Irvine endpoint not confirmed. | Not confirmed | 20 |
| Santa Ana | mySantaAna app by Rattle Tech. No public API found. | Not confirmed | 21 |
| Anaheim | Not confirmed (site blocked). | Not confirmed | none |

## Intake channels

- **Open311 GeoReport v2.** San Francisco and Boston document POST with an approved write key. Reads need no key, at 10 requests per minute [1][2]. The official server list would not load [22].
- **SeeClickFix (CivicPlus).** Creating an issue needs an authenticated user. Partner cities also get an Open311-compatible endpoint (from a search summary; the developer site blocked a direct read) [23]. A Data License applies; I could not read it.
- **Salesforce, Motorola and similar portals.** Web form only. No write API found. Vendor per city mostly not confirmed.
- **Email.** Only Houston's address was found in print [9].
- **Phone.** Universal, not automatable.

## Targets and open data

- New York lists open datasets for service requests and for Service Level Agreements [6].
- Dallas: routine pothole 3 business days, hazardous 1 calendar day [15] (search snippet).
- Philadelphia: pothole within 3 business days [24] (search snippet).
- San Diego publishes reports as CSV [13]. Its auditor found target times are not told to residents consistently [14].
- San Francisco and Boston allow keyless status reads by request ID [1][2].
- Without a case number, matching by place, type and date is a guess. Label it so.

## Recommended tiers

| Tier | Who | Rough share of big cities |
|---|---|---|
| 1. API filing | San Francisco, Boston. Possibly Chicago, Philadelphia, DC, SeeClickFix cities. | 10% confirmed, 30% at best |
| 2. Email filing | Cities that print a 311 address (Houston). | 5 to 10% |
| 3. Resident-sent email or printed letter to their representative, plus a link to the city form | Everyone else. | 60 to 80% |

Shares are estimates from this 18-city sample, not a census.

## Risks

- **Key approval.** Write keys are per city and can be slow or paused. Austin says new production keys are on hold [25]. Demo on a test endpoint.
- **Terms of use.** San Diego bans automated devices, impersonation and commercial use [12]. Do not script city web forms.
- **Spam filtering.** Bulk email from an app domain may be filtered and returns no case number. Send from the resident's own mail app.
- **Duplicates.** Check for an existing nearby case before filing.
- **Public records.** Reports and reporter details can be disclosed [12].
- **Wrong owner.** State roads, county land and private property are not the city's.

## Sources

1. https://311.boston.gov/open311/docs
2. https://mobile311.sfgov.org/open311/docs
3. https://mobile311.sfgov.org/open311
4. https://api.phila.gov/open311/v2/discovery.json
5. http://dev.cityofchicago.org/docs/open311/ (would not load)
6. https://portal.311.nyc.gov/about-nyc-311/
7. https://api-portal.nyc.gov/
8. https://lacity.gov/myla311
9. https://311.houstontx.gov/
10. https://myphx311.phoenix.gov/
11. https://www.sa.gov/Directory/Departments/311
12. https://www.sandiego.gov/get-it-done/terms
13. https://data.sandiego.gov/datasets/get-it-done-311/
14. https://www.sandiego.gov/sites/default/files/23-004_get_it_done_application_and_service_requests_management.pdf
15. https://dallascityhall.com/departments/auditor/DCH%20Documents/Audit%20of%20Communications%20Customer%20Experience%20311%20Service%20Level%20Agreements.pdf
16. https://311.sanjoseca.gov/
17. https://www.seattle.gov/customer-service-bureau/find-it-fix-it-mobile-app (blocked)
18. https://ouc.dc.gov/node/110182
19. https://npmjs.org/package/open311
20. https://cityofirvine.gov/index.php/node/2936
21. https://apps.apple.com/us/app/mysantaana/id387199351
22. https://wiki.open311.org/GeoReport_v2/Servers (would not load)
23. https://dev.seeclickfix.com
24. https://philly-stat-360.phila.gov/pages/f06e6c9593314969ac5f13ff556aec0d
25. https://www.austintexas.gov/node/27676
