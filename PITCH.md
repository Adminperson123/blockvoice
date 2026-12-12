# BlockVoice | City Hall Decoded

## 60-second demo

Before recording, sign up as a reporter on the phone you will use and allow location. Stand at a real problem, or have one photo ready and type its address. Rehearse once with the Claude and Tavily keys set.

### 0–12 seconds · Open the feed. Point at the oldest open report.

You walk around the same pothole every morning. You know exactly where it is. Why should you also have to know which city office handles it, and why does nobody know how long it has been there? BlockVoice gives residents a voice on their own block.

### 12–30 seconds · Tap Take a photo. Take one picture. Do nothing else.

One photo is the whole report. The phone adds the location. Claude looks at the picture and names the problem. Tavily reads the city's own website for how that city wants it reported.

### 30–45 seconds · Show the result: the problem, the street address, the email to the city.

BlockVoice wrote the email to the city's 311 desk, with the address, a map link and the photo. The address it sends to comes from a fixed list of inboxes the cities publish themselves. Nothing in a photo can change where it goes.

### 45–60 seconds · Scroll the public feed. Tap Still there on an old report.

Every report is public: the photo, the place, how long it has been open and when a reporter last checked it. The longest open sits at the top. Reporters earn points for each report and each check, and a sponsor can turn those points into rewards.

## Submission description

BlockVoice lets a resident report a street problem with one photo. Claude names the problem from the picture, Tavily finds the city's own reporting instructions, and the app writes the email to the city's 311 desk and files the photo and location in a shared public database. The public feed shows every report, how long it has been open and when a volunteer reporter last checked it, with the longest open first, and reporters earn points for reporting and checking.

## What is true today

- Los Angeles is the only city here with a published email desk (311@lacity.org). Reports in other cities are tracked in the feed and link to the city's own form.
- Emails to the city stay off until `CITY_EMAIL_LIVE=1` is set. Until then each email is written and shown, and goes to the test inbox when one is set.
- A report shows as fixed only when the person who reported it says so, or two different reporters do. One "still there" reopens it.
- A check on someone else's report earns 2 points, once per report per day. Checking your own report earns nothing.
- Red, yellow and green use the goal the city publishes: Los Angeles potholes within the next business day (StreetsLA, "How do we fix potholes"; one news report says the city has since dropped that line) and graffiti within a week (Office of Community Beautification). Every other kind and city has no published goal we found and is measured against 7 days, and the screen says so.
- The eight reports by "BlockVoice demo" are examples, marked Demo on the screen. Their photos are from Wikimedia Commons and are not of the places named.
- The live site runs on Claude. Claude names the problem from the photo and reads a described place, and uses Tavily search and extract to read the city's own reporting page. The OpenAI path stays in the code as a spare and has no key on the live site.
- A place given as a description gets an approximate map pin, and the report says so.
- A report can be sent in words with no photo. It earns 5 points and shows a question mark in the feed. The first reporter to add the photo earns 15 points, or 5 if it is their own report. The added photo is not checked against the report yet.
- The email to the city does not name the reporter.
- The council letter opens in the resident's own email app with no address filled in. The app does not look up council members yet.
- Sign-up asks for a mobile phone and a home address, one reporter per phone and per address. Only a keyed fingerprint of each is stored. The phone is not confirmed by a text code yet and the address is not checked against a map.
- No sponsor has signed on. Points have no cash value.
